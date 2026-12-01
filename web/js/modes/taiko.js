/* osu!taiko 模式：横向滚动自动演示，无实时判定。
 *
 * 设计约定（重写版，2026-12-01）：
 *   1. 一个音符只有「一个节点、一套动画」：位置完全由物件自身状态（status / fadeOutStartTime）
 *      推出来，轨道上的位置和命中后的抛物线是同一个函数的两个分支，不再维护第二份特效列表。
 *      这样拖动进度条时只要物件状态被重置，画面自动跟着回去，不会有残留的抛物线。
 *   2. 运行期只看时间窗口：update 用游标推进，render 用二分定位窗口，与谱面总长度无关。
 *   3. 节点走对象池，按形状复用；全部挂在 taikoView.fxLayer 下（不能挂 pixiBurstLayer，
 *      那一层会被 clearHitBursts() 整层销毁）。
 *   4. 连击 / 进度条 / 性能角标交给 render.js 的 drawSharedOverlay()。
 */
var TAIKO = {
    BASE_W: 512,
    BASE_H: 384,
    LANE_Y: 192,
    HIT_X: 104,
    TRACK_LEFT: 28,
    TRACK_RIGHT: 484,
    PREEMPT_MS: 1200,     // 仅在没有时间点时兜底
    PX_PER_BEAT: 112,     // 每拍滚动像素：tick 密度与原版接近（BPM180 时约 1.2s 领航）
    PX_PER_MS: 0.28,
    FLYOUT_MS: 700,
    FLYOUT_DX: 190,
    FLYOUT_DY: 145,
    FLYOUT_G: 65,
    HIT_FADE_MS: 150,
    BAR_FADE_MS: 200,
    ROLL_MIN_TICK_MS: 110,
    ROLL_TICK_DIVISOR: 2,
    LOOKBACK_MS: 600,
    LOOKAHEAD_MS: 400
};

var taikoView = {
    fieldW: TAIKO.BASE_W,
    trackLeft: TAIKO.TRACK_LEFT,
    trackRight: TAIKO.TRACK_RIGHT,
    hitX: TAIKO.HIT_X,
    pxPerMs: TAIKO.PX_PER_MS,
    preemptMs: TAIKO.PREEMPT_MS,
    flyoutMs: TAIKO.FLYOUT_MS,
    nodes: [],          // index -> 节点（只保存正在显示的）
    live: [],
    pool: Object.create(null),
    fxLayer: null,
    flash: null,
    flashAt: -Infinity,
    minSpeed: TAIKO.PX_PER_MS,
    longestBarMs: 0,
    cursor: 0,
    lastError: ''
};

/* ---------- 解析 ---------- */

function taikoNoteKind(hitSound) {
    var kat = !!(hitSound & (2 | 8));
    var big = !!(hitSound & 4);
    return big ? (kat ? 'bigKat' : 'bigDon') : (kat ? 'kat' : 'don');
}

function parseTaikoText(text) {
    var map = parseBeatmapDocument(text);
    if (map.mode !== 1) return { unsupported: true, mode: map.mode };

    var comboIndex = -1;
    for (var raw of map.rawHitObjects) {
        var type = raw.type || 0;
        var parts = raw.parts;
        if (type & 4) comboIndex++;
        var obj = {
            x: raw.x, y: raw.y, timeMs: raw.timeMs, type: type,
            hitSound: raw.hitSound, normalSet: raw.normalSet, additionSet: raw.additionSet, comboIndex: comboIndex,
            status: 'active', fadeOutStartTime: 0, soundQueued: false
        };

        if (type & 1) {
            obj.kind = taikoNoteKind(raw.hitSound);
            obj.endTime = raw.timeMs;
        } else if (type & 2) {
            if (parts.length < 8) {
                obj.kind = taikoNoteKind(raw.hitSound);
                obj.endTime = raw.timeMs;
            } else {
                obj.kind = 'drumroll';
                obj.repeat = safeSliderRepeat(parts[6]);
                obj.pixelLength = safeSliderLength(parts[7]);
                obj.endTime = raw.timeMs;      // applySliderTiming 会按 SV 重算
            }
        } else if (type & 8) {
            obj.kind = 'swell';
            obj.endTime = safeSpinnerEnd(parts[5], raw.timeMs);
        } else {
            continue;
        }
        map.hitObjects.push(obj);
    }

    map.hitObjects.sort(function (a, b) { return a.timeMs - b.timeMs; });
    applySliderTiming(map);
    try { map.starRating = Math.max(0, Math.round(taikoStarRating(map) * 100) / 100); }
    catch (e) { map.starRating = 0; }
    delete map.rawHitObjects;
    return map;
}

/* ---------- 时间点 ---------- */

// 返回某个时刻的拍长与 SV（绿线），与 applySliderTiming 的查表规则一致
function taikoTimingAt(map, ms) {
    var beatLength = 500, sv = 1;
    var tps = (map && map.timingPoints) || [];
    for (var i = 0; i < tps.length; i++) {
        if (tps[i].time <= ms) beatLength = tps[i].beatLength; else break;
    }
    var svs = (map && map.svChanges) || [];
    for (var j = 0; j < svs.length; j++) {
        if (svs[j].time <= ms) sv = svs[j].multiplier; else break;
    }
    if (!(beatLength > 0)) beatLength = 500;
    if (!(sv > 0)) sv = 1;
    return { beatLength: beatLength, sv: sv };
}

// 每拍的像素固定，BPM 越高滚得越快；SV 变速段跟着绿线走
function taikoScrollFor(map, ms) {
    var tp = taikoTimingAt(map, ms);
    var speed = TAIKO.PX_PER_BEAT * tp.sv / tp.beatLength;
    return speed > 0 ? speed : TAIKO.PX_PER_MS;
}

function taikoScrollOf(obj) {
    return obj && obj.scroll > 0 ? obj.scroll : taikoView.pxPerMs;
}

/* ---------- 配置 / 状态 ---------- */

function configureTaikoMap(map) {
    var ar = map.difficulty && Number.isFinite(map.difficulty.ApproachRate) ? map.difficulty.ApproachRate : 5;
    ar = Math.max(0, Math.min(10, ar));
    taikoView.preemptMs = ar < 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    taikoView.flashAt = -Infinity;
    if (pixiApp) layoutTaikoMode(pixiApp.renderer.width, pixiApp.renderer.height);
    else layoutTaikoMode(els.canvas.width || 800, els.canvas.height || 600);
}

function resetTaikoModeState(map) {
    taikoResetScene();
    hitObjects = (map.hitObjects || []).map(function (obj) {
        return {
            x: obj.x, y: obj.y, timeMs: obj.timeMs, endTime: obj.endTime,
            kind: obj.kind, hitSound: obj.hitSound, comboIndex: obj.comboIndex,
            pixelLength: obj.pixelLength, repeat: obj.repeat, _beatLen: obj._beatLen,
            scroll: taikoScrollFor(map, obj.timeMs),
            status: 'active', fadeOutStartTime: 0, soundQueued: false,
            nextRollSoundIndex: 1, nextRollComboIndex: 1
        };
    });
    breaks = map.breaks || [];
    var minSpeed = Infinity;
    for (var k = 0; k < hitObjects.length; k++) {
        var sp = hitObjects[k].scroll;
        if (sp > 0 && sp < minSpeed) minSpeed = sp;
    }
    taikoView.minSpeed = Number.isFinite(minSpeed) && minSpeed > 0 ? minSpeed : TAIKO.PX_PER_MS;
    var longestBar = 0;
    for (var b = 0; b < hitObjects.length; b++) {
        var bo = hitObjects[b];
        if (bo.kind === 'drumroll' || bo.kind === 'swell') {
            var d = (bo.endTime || bo.timeMs) - bo.timeMs;
            if (d > longestBar) longestBar = d;
        }
    }
    taikoView.longestBarMs = longestBar;
    taikoView.cursor = 0;
    taikoView.lastError = '';
}

// 跳转只重置「推进位置」和闪光，不动场景：
// 画面完全由物件状态推出，进度条拖回来时抛物线会自己消失。
function beginTaikoSeek() {
    taikoView.cursor = 0;
    taikoView.flashAt = -Infinity;
    taikoReleaseAllNodes();
}

function seekTaikoObject(obj, targetMs) {
    obj.fadeOutStartTime = 0;
    if (obj.kind === 'drumroll') {
        var interval = taikoRollInterval(obj);
        var elapsed = targetMs - obj.timeMs;
        var nextTick = elapsed <= 0 ? 1 : Math.max(1, Math.ceil(elapsed / interval));
        obj.nextRollComboIndex = nextTick;
        obj.nextRollSoundIndex = nextTick;
    } else if (obj.kind === 'swell' && obj.status === 'active' && targetMs <= obj.endTime) {
        obj.soundQueued = false;
    }
}

/* ---------- 统计 ---------- */

function taikoRollInterval(obj) {
    var beat = obj._beatLen || (currentMap && currentMap.bpm ? 60000 / currentMap.bpm : 500);
    return Math.max(TAIKO.ROLL_MIN_TICK_MS, beat / TAIKO.ROLL_TICK_DIVISOR);
}

function taikoRollTicks(obj) {
    var span = Math.max(0, (obj.endTime || obj.timeMs) - obj.timeMs);
    return Math.floor(span / taikoRollInterval(obj));
}

function taikoComboOf(map) {
    return (map.hitObjects || []).reduce(function (sum, obj) {
        return sum + (obj.kind === 'drumroll' ? taikoRollTicks(obj) : 1);
    }, 0);
}

function taikoColorOf(obj) {
    if (obj.kind === 'don' || obj.kind === 'bigDon') return '#ff4556';
    if (obj.kind === 'kat' || obj.kind === 'bigKat') return '#4f8cff';
    if (obj.kind === 'drumroll') return '#ff9e45';
    return '#ffd166';
}

function taikoStats(map) {
    var objects = map.hitObjects || [];
    var rolls = 0, swells = 0;
    for (var o of objects) {
        if (o.kind === 'drumroll') rolls++;
        else if (o.kind === 'swell') swells++;
    }
    var d = map.difficulty || {};
    return {
        objects: objects.length,
        sliders: rolls,
        spinners: swells,
        difficultyLabel: 'AR / OD / HP',
        difficultyText: `${d.ApproachRate ?? '-'} / ${d.OverallDifficulty ?? '-'} / ${d.HPDrainRate ?? '-'}`,
        objectTypesLabel: '滚奏 / 气球',
        starRating: map.starRating || 0
    };
}

/* ---------- 布局 ---------- */

function layoutTaikoMode(width, height) {
    layoutPixi(width, height);
    var margin = Math.max(8, Math.min(width, height) * 0.035);
    var availableW = Math.max(1, width - margin * 2);
    var availableH = Math.max(1, height - margin * 2);
    var scaleByHeight = availableH / TAIKO.BASE_H;
    var fittedFieldW = availableW / scaleByHeight;

    if (fittedFieldW >= TAIKO.BASE_W) {
        taikoView.fieldW = fittedFieldW;
        viewScale = scaleByHeight;
    } else {
        taikoView.fieldW = TAIKO.BASE_W;
        viewScale = Math.min(availableW / TAIKO.BASE_W, scaleByHeight);
    }

    var ratio = taikoView.fieldW / TAIKO.BASE_W;
    taikoView.trackLeft = TAIKO.TRACK_LEFT * ratio;
    taikoView.trackRight = TAIKO.TRACK_RIGHT * ratio;
    taikoView.hitX = TAIKO.HIT_X * ratio;
    viewOffsetX = (width - taikoView.fieldW * viewScale) / 2;
    viewOffsetY = (height - TAIKO.BASE_H * viewScale) / 2;

    // 兜底速度：没有时间点信息时退回按 PREEMPT 估算；有的话按首拍算
    taikoView.pxPerMs = currentMap ? taikoScrollFor(currentMap, 0)
        : (taikoView.trackRight + 24 - taikoView.hitX) / TAIKO.PREEMPT_MS;
    taikoView.flyoutMs = Math.max(320, Math.min(1100, TAIKO.FLYOUT_DX / taikoView.pxPerMs));

    if (currentMap && currentMap.mode === 1 && pixiSceneMap === currentMap) buildTaikoScene();
}

/* ---------- 节点 ---------- */

function taikoPoolKeyForKind(kind) {
    return kind === 'drumroll' ? 'bar' : kind === 'swell' ? 'swell' : 'note-' + kind;
}

function taikoNodeKey(node) {
    return node.bar ? (node.kind === 'swell' ? 'swell' : 'bar') : 'note-' + node.kind;
}

function taikoNoteRadius(kind) {
    return (kind === 'bigDon' || kind === 'bigKat') ? 31 : 24;
}

function taikoMakeNoteNode(kind) {
    var isKat = kind === 'kat' || kind === 'bigKat';
    var isBig = kind === 'bigDon' || kind === 'bigKat';
    var radius = taikoNoteRadius(kind);
    var color = isKat ? 0x4f8cff : 0xff4556;
    var cont = new PIXI.Container();
    var g = new PIXI.Graphics();
    g.beginFill(0x08090d, 0.65).drawCircle(2, 3, radius + 3).endFill();
    g.beginFill(color, 1).drawCircle(0, 0, radius).endFill();
    g.lineStyle(4, 0xffffff, 0.94).drawCircle(0, 0, radius - 1);
    g.lineStyle(3, 0x171923, 0.95).drawCircle(0, 0, radius - 7);
    if (isBig) g.lineStyle(3, 0xffe5a1, 0.95).drawCircle(0, 0, radius + 5);
    g.beginFill(0xffffff, 0.92).drawCircle(0, 0, isBig ? 6 : 4).endFill();
    cont.addChild(g);
    cont.visible = false;
    return { cont: cont, shape: g, progress: null, kind: kind, bar: false, radius: radius, barWidth: 0, obj: null };
}

function taikoMakeBarNode(kind) {
    var cont = new PIXI.Container();
    var shape = new PIXI.Graphics();
    var progress = new PIXI.Graphics();
    cont.addChild(shape, progress);
    cont.visible = false;
    return { cont: cont, shape: shape, progress: progress, kind: kind, bar: true, radius: 0, barWidth: 0, obj: null };
}

// 长条宽度取决于时长与滚动速度，取到节点后按当前物件重画一次
function taikoDrawBar(node, obj) {
    var isSwell = obj.kind === 'swell';
    var color = isSwell ? 0xffc857 : 0xff9847;
    var barWidth = Math.max(44, Math.max(0, obj.endTime - obj.timeMs) * taikoScrollOf(obj));
    node.barWidth = barWidth;

    var shape = node.shape;
    shape.clear();
    shape.beginFill(0x11131b, 0.96).drawRoundedRect(0, -19, barWidth, 38, 18).endFill();
    shape.lineStyle(3, color, 1).drawRoundedRect(0, -19, barWidth, 38, 18);
    shape.beginFill(color, 0.2).drawRoundedRect(3, -16, Math.max(0, barWidth - 6), 32, 15).endFill();

    if (!isSwell) {
        var interval = taikoRollInterval(obj);
        var marks = Math.min(24, Math.floor(Math.max(0, obj.endTime - obj.timeMs) / interval));
        for (var i = 1; i <= marks; i++) {
            var x = Math.min(barWidth - 10, i * interval * taikoScrollOf(obj));
            shape.lineStyle(2, 0xffd2a0, 0.75).moveTo(x, -11).lineTo(x, 11);
        }
    } else {
        shape.beginFill(color, 1).drawCircle(Math.max(10, barWidth - 16), 0, 8).endFill();
    }
    node.progress.clear();
}

function taikoAcquireNode(obj) {
    var key = taikoPoolKeyForKind(obj.kind);
    var pool = taikoView.pool[key] || (taikoView.pool[key] = []);
    var node = pool.pop();
    if (!node) node = obj.kind === 'drumroll' || obj.kind === 'swell' ? taikoMakeBarNode(obj.kind) : taikoMakeNoteNode(obj.kind);
    node.obj = obj;
    node.cont.visible = true;
    node.cont.alpha = 1;
    node.cont.rotation = 0;
    node.cont.scale.set(1);
    if (node.bar) taikoDrawBar(node, obj);
    if (taikoView.fxLayer && node.cont.parent !== taikoView.fxLayer) taikoView.fxLayer.addChild(node.cont);
    return node;
}

function taikoReleaseNode(node) {
    if (!node || !node.cont || node.cont.destroyed) return;
    node.obj = null;
    node.cont.visible = false;
    if (node.cont.parent) node.cont.parent.removeChild(node.cont);
    var key = taikoNodeKey(node);
    var pool = taikoView.pool[key] || (taikoView.pool[key] = []);
    if (pool.length < 64) pool.push(node);
    else node.cont.destroy({ children: true });
}

function taikoReleaseAllNodes() {
    for (var i = 0; i < taikoView.live.length; i++) {
        var idx = taikoView.live[i];
        var node = taikoView.nodes[idx];
        if (node) taikoReleaseNode(node);
        taikoView.nodes[idx] = null;
    }
    taikoView.live = [];
}

function taikoResetScene() {
    taikoReleaseAllNodes();
    taikoView.nodes = [];
    taikoView.flash = null;
    taikoView.flashAt = -Infinity;
    if (taikoView.fxLayer) {
        if (taikoView.fxLayer.parent) taikoView.fxLayer.parent.removeChild(taikoView.fxLayer);
        if (!taikoView.fxLayer.destroyed) { try { taikoView.fxLayer.destroy({ children: true }); } catch (e) {} }
        taikoView.fxLayer = null;
    }
}

function taikoDropPools() {
    for (var key in taikoView.pool) {
        var list = taikoView.pool[key];
        for (var i = 0; i < list.length; i++) {
            if (list[i].cont && !list[i].cont.destroyed) { try { list[i].cont.destroy({ children: true }); } catch (e) {} }
        }
    }
    taikoView.pool = Object.create(null);
}

// 切到别的模式时收掉特效层（registry 调用）
function resetTaikoFxLayer() {
    taikoResetScene();
}

function taikoEnsureFxLayer() {
    if (taikoView.fxLayer && !taikoView.fxLayer.destroyed) return;
    if (!pixiWorld || typeof PIXI === 'undefined') return;
    taikoView.fxLayer = new PIXI.Container();
    pixiWorld.addChild(taikoView.fxLayer);
    taikoView.flash = new PIXI.Graphics();
    taikoView.fxLayer.addChild(taikoView.flash);
}

/* ---------- 声音 ---------- */

// 与 osu! 皮肤规范对齐：don=hitnormal、kat=hitclap、大 don=hitfinish、大 kat=hitwhistle
// 与 osu! 皮肤规范对齐：don=hitnormal、kat=hitclap；大音符用派生的专用键
function taikoSfxKey(obj) {
    if (obj.kind === 'bigDon') return 'taiko-big-hitnormal';
    if (obj.kind === 'bigKat') return 'taiko-big-hitclap';
    if (obj.kind === 'kat') return 'taiko-normal-hitclap';
    return 'taiko-normal-hitnormal';
}

function taikoScheduleSound(mask, atMs, now, key, normalSet, additionSet) {
    if (!audioCtx || !effectNode || isDraggingProgress) return;
    var due = now + audioCompMs;
    if (atMs < due - 400) return;
    var when = audioCtx.currentTime + (atMs - due) / (1000 * playRate);
    playHitFeedbackSound(mask, Math.max(audioCtx.currentTime, when), key, normalSet, additionSet);
}

/* ---------- 推进 ---------- */

function taikoMarkHit(obj, now) {
    obj.status = 'hit';
    obj.fadeOutStartTime = now;      // 抛物线从这一帧开始算，seek 后被重置成 0，自然消失
    combo++;
    comboPopAt = now;
    taikoView.flashAt = now;
}

function taikoAdvanceCursor(now) {
    var total = hitObjects.length;
    while (taikoView.cursor < total) {
        var obj = hitObjects[taikoView.cursor];
        var end = obj.endTime || obj.timeMs;
        if (end > now - TAIKO.LOOKBACK_MS || obj.status === 'active') break;
        var node = taikoView.nodes[taikoView.cursor];
        if (node) {
            taikoReleaseNode(node);
            taikoView.nodes[taikoView.cursor] = null;
            var at = taikoView.live.indexOf(taikoView.cursor);
            if (at >= 0) taikoView.live.splice(at, 1);
        }
        taikoView.cursor++;
    }
}

function updateTaikoFrame(now, dt) {
    taikoAdvanceCursor(now);

    var due = now + audioCompMs;
    var horizon = due + 60;
    var total = hitObjects.length;

    for (var i = taikoView.cursor; i < total; i++) {
        var obj = hitObjects[i];
        if (obj.timeMs > now + taikoView.preemptMs + TAIKO.LOOKAHEAD_MS) break;
        if (obj.status !== 'active') continue;

        if (obj.kind === 'drumroll') {
            var interval = taikoRollInterval(obj);
            var tickCount = taikoRollTicks(obj);
            while (obj.nextRollSoundIndex <= tickCount) {
                var soundTime = obj.timeMs + obj.nextRollSoundIndex * interval;
                if (soundTime > horizon) break;
                taikoScheduleSound(obj.hitSound || 1, soundTime, now, 'taiko-normal-hitnormal', obj.normalSet, obj.additionSet);
                obj.nextRollSoundIndex++;
            }
            while (obj.nextRollComboIndex <= tickCount) {
                var comboTime = obj.timeMs + obj.nextRollComboIndex * interval;
                if (comboTime > now) break;
                combo++;
                comboPopAt = now;
                taikoView.flashAt = comboTime;
                obj.nextRollComboIndex++;
            }
            if (now >= obj.endTime) {
                obj.status = 'hit';
                obj.fadeOutStartTime = now;
            }
        } else if (obj.kind === 'swell') {
            if (!obj.soundQueued && obj.endTime <= horizon) {
                taikoScheduleSound(obj.hitSound || 4, obj.endTime, now, 'taiko-normal-hitfinish', obj.normalSet, obj.additionSet);
                obj.soundQueued = true;
            }
            if (now >= obj.endTime) taikoMarkHit(obj, now);
        } else {
            if (!obj.soundQueued && obj.timeMs <= horizon) {
                taikoScheduleSound(obj.hitSound || 1, obj.timeMs, now, taikoSfxKey(obj), obj.normalSet, obj.additionSet);
                obj.soundQueued = true;
            }
            if (now >= obj.timeMs) taikoMarkHit(obj, now);
        }
    }
}

/* ---------- 绘制 ---------- */

function taikoBuildTrack() {
    pixiFollow.clear();
    var left = taikoView.trackLeft, right = taikoView.trackRight, hitX = taikoView.hitX;
    pixiFollow.beginFill(0x0b0d13, 0.88).drawRoundedRect(left, TAIKO.LANE_Y - 34, right - left, 68, 12).endFill();
    pixiFollow.lineStyle(2, 0x757c8c, 0.7).drawRoundedRect(left, TAIKO.LANE_Y - 34, right - left, 68, 12);
    pixiFollow.lineStyle(2, 0xced4df, 0.28).moveTo(left + 8, TAIKO.LANE_Y).lineTo(right - 8, TAIKO.LANE_Y);
    pixiFollow.beginFill(0xffffff, 0.12).drawCircle(hitX, TAIKO.LANE_Y, 37).endFill();
    pixiFollow.lineStyle(4, 0xfff4df, 0.96).drawCircle(hitX, TAIKO.LANE_Y, 30);
    pixiFollow.beginFill(0x141720, 1).drawCircle(hitX, TAIKO.LANE_Y, 21).endFill();
}

function buildTaikoScene() {
    if (!currentMap || !pixiObjLayer || !pixiFollow) return;
    taikoResetScene();
    pixiObjLayer.removeChildren().forEach(function (child) { try { child.destroy({ children: true }); } catch (e) {} });
    taikoDropPools();

    taikoEnsureFxLayer();
    taikoBuildTrack();

    pixiNodes = [];
    pixiSceneMap = currentMap;
    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    if (pixiKiai) pixiKiai.visible = false;
}

function taikoTimeIndex(target, inclusive) {
    var lo = 0, hi = hitObjects.length;
    while (lo < hi) {
        var mid = (lo + hi) >> 1;
        var before = inclusive ? hitObjects[mid].timeMs <= target : hitObjects[mid].timeMs < target;
        if (before) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

// 唯一的位置来源：活跃音符在轨道上，命中后沿抛物线飞出；两者是同一函数的分支。
function taikoNoteOnScreen(obj, now) {
    if (obj.status === 'active') {
        var x = taikoView.hitX + (obj.timeMs - now) * taikoScrollOf(obj);
        return x >= taikoView.trackLeft - 40 && x <= taikoView.trackRight + 40;
    }
    var age = now - obj.fadeOutStartTime;
    return !!obj.fadeOutStartTime && age >= 0 && age <= taikoView.flyoutMs;
}

function taikoBarOnScreen(obj, now) {
    if (obj.status !== 'active') {
        var age = now - obj.fadeOutStartTime;
        if (!obj.fadeOutStartTime || age < 0 || age > TAIKO.BAR_FADE_MS) return false;
    }
    var spd = taikoScrollOf(obj);
    var startX = taikoView.hitX + (obj.timeMs - now) * spd;
    var endX = taikoView.hitX + ((obj.endTime || obj.timeMs) - now) * spd;
    return endX >= taikoView.trackLeft - 20 && startX <= taikoView.trackRight + 20;
}

function taikoPlaceNote(node, obj, now) {
    if (obj.status === 'active') {
        node.cont.position.set(taikoView.hitX + (obj.timeMs - now) * taikoScrollOf(obj), TAIKO.LANE_Y);
        node.cont.alpha = 1;
        node.cont.rotation = 0;
        node.cont.scale.set(1);
        return;
    }
    var p = Math.max(0, Math.min(1, (now - obj.fadeOutStartTime) / taikoView.flyoutMs));
    node.cont.position.set(
        taikoView.hitX - TAIKO.FLYOUT_DX * p,
        TAIKO.LANE_Y - TAIKO.FLYOUT_DY * p + TAIKO.FLYOUT_G * p * p
    );
    node.cont.rotation = -0.65 * p;
    node.cont.scale.set(1 - 0.18 * p);
    node.cont.alpha = 1 - p;
}

function taikoPlaceBar(node, obj, now) {
    var speed = taikoScrollOf(obj);
    var startX = taikoView.hitX + (obj.timeMs - now) * speed;
    node.cont.position.set(startX, TAIKO.LANE_Y);

    var span = Math.max(1, obj.endTime - obj.timeMs);
    var p = Math.max(0, Math.min(1, (now - obj.timeMs) / span));
    node.progress.clear();
    if (p > 0) {
        var fill = Math.max(0, (node.barWidth - 6) * p);
        node.progress.beginFill(obj.kind === 'swell' ? 0xffdf80 : 0xffb56d, 0.9)
            .drawRoundedRect(3, -15, fill, 30, 14).endFill();
    }

    if (obj.status === 'active') node.cont.alpha = 1;
    else {
        var age = now - obj.fadeOutStartTime;
        node.cont.alpha = !obj.fadeOutStartTime || age < 0 ? 1 : Math.max(0, 1 - age / TAIKO.BAR_FADE_MS);
    }
}

function renderTaikoScene(now) {
    if (!pixiApp) return;
    try { taikoDrawFrame(now); }
    catch (err) {
        if (!taikoView.lastError) {
            taikoView.lastError = String((err && err.message) || err);
            console.error('[taiko] frame error:', err);
        }
        try { pixiApp.render(); } catch (e) {}
    }
}

function taikoDrawFrame(now) {
    var width = pixiApp.renderer.width, height = pixiApp.renderer.height;
    renderPixiBackground(width, height);
    taikoEnsureFxLayer();

    pixiWorld.visible = true;
    pixiScreen.visible = true;
    pixiWorld.position.set(viewOffsetX, viewOffsetY);
    pixiWorld.scale.set(viewScale);

    if (pixiSceneMap !== currentMap) buildTaikoScene();
    if (!taikoView.fxLayer) return;

    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    if (pixiKiai) pixiKiai.visible = false;
    if (pixiCursor) pixiCursor.visible = false;
    var kiaiBadge = document.getElementById('kiai-badge');
    if (kiaiBadge) kiaiBadge.style.display = 'none';

    // 当前时刻的滚动速度：抛物线时长跟着它走
    taikoView.pxPerMs = taikoScrollFor(currentMap, now);
    taikoView.flyoutMs = Math.max(320, Math.min(1100, TAIKO.FLYOUT_DX / taikoView.pxPerMs));

    // 窗口必须按「全图最慢的滚动」来算：高速段里如果按当前速度裁，
    // 慢速段的音符（时间上还很远、其实还在屏幕上）会被裁掉，看起来就是闪一下消失。
    var minSpd = taikoView.minSpeed > 0 ? Math.min(taikoView.minSpeed, taikoView.pxPerMs) : taikoView.pxPerMs;
    // 长条（滚奏/气球）的「尾巴」会比头部先进入屏幕：
    // 窗口必须往前让出「最长长条的时长」，否则它的尾巴已经出现在屏幕上，
    // 头部时间却还在窗口之外，整条长条就会凭空消失。
    var fromMs = Math.min(
        now - (taikoView.hitX - taikoView.trackLeft + 40) / minSpd - taikoView.longestBarMs,
        now - taikoView.flyoutMs - 250
    );
    var toMs = now + (taikoView.trackRight + 40 - taikoView.hitX) / minSpd;
    var first = taikoTimeIndex(fromMs, false);
    var after = taikoTimeIndex(toMs, true);

    var keep = [];
    for (var i = first; i < after; i++) {
        var obj = hitObjects[i];
        if (!obj) continue;
        var isBar = obj.kind === 'drumroll' || obj.kind === 'swell';
        var node = taikoView.nodes[i];

        // 先按物件自己的速度判可见，再决定要不要占用一个节点
        if (!(isBar ? taikoBarOnScreen(obj, now) : taikoNoteOnScreen(obj, now))) {
            if (node) { taikoReleaseNode(node); taikoView.nodes[i] = null; }
            continue;
        }
        if (!node) {
            node = taikoAcquireNode(obj);
            taikoView.nodes[i] = node;
        }
        if (isBar) taikoPlaceBar(node, obj, now);
        else taikoPlaceNote(node, obj, now);
        keep.push(i);
    }

    for (var j = 0; j < taikoView.live.length; j++) {
        var oldIndex = taikoView.live[j];
        if (keep.indexOf(oldIndex) >= 0) continue;
        var oldNode = taikoView.nodes[oldIndex];
        if (oldNode) {
            taikoReleaseNode(oldNode);
            taikoView.nodes[oldIndex] = null;
        }
    }
    taikoView.live = keep;

    if (taikoView.flash && !taikoView.flash.destroyed) {
        taikoView.flash.clear();
        var age = now - taikoView.flashAt;
        if (age >= 0 && age < 220) {
            var f = age / 220;
            taikoView.flash.lineStyle(4 * (1 - f) + 1, 0xfff4df, 0.85 * (1 - f))
                .drawCircle(taikoView.hitX, TAIKO.LANE_Y, 31 + f * 25);
        }
    }

    drawSharedOverlay(now, width, height);
    pixiApp.render();
}

registerMode({
    id: 1,
    key: 'taiko',
    label: 'osu!taiko',
    parse: parseTaikoText,
    configure: configureTaikoMap,
    resetState: resetTaikoModeState,
    beginSeek: beginTaikoSeek,
    seekObject: seekTaikoObject,
    buildScene: buildTaikoScene,
    update: updateTaikoFrame,
    render: renderTaikoScene,
    layout: layoutTaikoMode,
    comboOf: taikoComboOf,
    colorOf: taikoColorOf,
    stats: taikoStats
});
