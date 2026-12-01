/* osu!taiko 模式：共享谱面文档解析，横向自动演示，无实时判定。 */
var TAIKO_BASE_FIELD_W = 512;
var TAIKO_FIELD_W = TAIKO_BASE_FIELD_W;
var TAIKO_FIELD_H = 384;
var TAIKO_TRACK_LEFT = 28;
var TAIKO_TRACK_RIGHT = 484;
var TAIKO_LANE_Y = 192;
var TAIKO_HIT_X = 104;
var TAIKO_PREEMPT_MS = 1200;
var TAIKO_PX_PER_MS = 0.28;
var TAIKO_FLYOUT_DURATION_MS = 700;
var TAIKO_FLYOUT_MAX = 32;
var taikoFlyouts = [];
var taikoActiveNodeIndices = [];
var taikoLongObjectIndices = [];
var TAIKO_ROLL_MIN_TICK_MS = 110;
var TAIKO_ROLL_TICK_DIVISOR = 2;
var taikoHitFlashAt = -Infinity;
var taikoHitFlash = null;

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
            hitSound: raw.hitSound, comboIndex: comboIndex,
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
                obj.duration = 0;
                obj.totalDuration = 0;
                obj.endTime = raw.timeMs;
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

function configureTaikoMap(map) {
    var ar = map.difficulty && Number.isFinite(map.difficulty.ApproachRate) ? map.difficulty.ApproachRate : 5;
    ar = Math.max(0, Math.min(10, ar));
    TAIKO_PREEMPT_MS = ar < 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    clearTaikoFlyouts();
    taikoHitFlashAt = -Infinity;
    if (pixiApp) layoutTaikoMode(pixiApp.renderer.width, pixiApp.renderer.height);
    else layoutTaikoMode(els.canvas.width || 800, els.canvas.height || 600);
}

function resetTaikoModeState(map) {
    clearTaikoFlyouts();
    stopSpinWind();
    apTarget = null;
    apSpinAngle = 0;
    taikoHitFlashAt = -Infinity;
    hitObjects = map.hitObjects.map(function (obj) {
        return {
            ...obj,
            status: 'active',
            fadeOutStartTime: 0,
            soundQueued: false,
            nextRollSoundIndex: 1,
            nextRollComboIndex: 1
        };
    });
    breaks = map.breaks || [];
}

function beginTaikoSeek() {
    clearTaikoFlyouts();
}

function seekTaikoObject(obj, targetMs) {
    if (obj.kind === 'drumroll') {
        var interval = taikoRollInterval(obj);
        var elapsed = targetMs - obj.timeMs;
        var nextTick = elapsed <= 0 ? 1 : Math.max(1, Math.ceil(elapsed / interval));
        obj.nextRollComboIndex = nextTick;
        obj.nextRollSoundIndex = nextTick;
    } else if (obj.kind === 'swell' && obj.status === 'active' && targetMs <= obj.endTime) {
        // 跳入气球中段时略过已过去的头部音，但保留尚未发生（含当前边界）的收尾音。
        obj.soundQueued = false;
    }
}

function taikoStats(map) {
    var objects = map.hitObjects || [];
    var rolls = objects.filter(function (o) { return o.kind === 'drumroll'; }).length;
    var swells = objects.filter(function (o) { return o.kind === 'swell'; }).length;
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

function taikoComboOf(map) {
    return (map.hitObjects || []).reduce(function (sum, obj) {
        if (obj.kind !== 'drumroll') return sum + 1;
        var interval = Math.max(TAIKO_ROLL_MIN_TICK_MS, (obj._beatLen || 500) / TAIKO_ROLL_TICK_DIVISOR);
        return sum + Math.floor(Math.max(0, obj.duration || 0) / interval);
    }, 0);
}

function taikoColorOf(obj) {
    if (obj.kind === 'don' || obj.kind === 'bigDon') return '#ff4556';
    if (obj.kind === 'kat' || obj.kind === 'bigKat') return '#4f8cff';
    if (obj.kind === 'drumroll') return '#ff9e45';
    return '#ffd166';
}

function layoutTaikoMode(width, height) {
    layoutPixi(width, height);
    var margin = Math.max(8, Math.min(width, height) * 0.035);
    var availableW = Math.max(1, width - margin * 2);
    var availableH = Math.max(1, height - margin * 2);
    var scaleByHeight = availableH / TAIKO_FIELD_H;
    var fittedFieldW = availableW / scaleByHeight;
    if (fittedFieldW >= TAIKO_BASE_FIELD_W) {
        TAIKO_FIELD_W = fittedFieldW;
        viewScale = scaleByHeight;
    } else {
        TAIKO_FIELD_W = TAIKO_BASE_FIELD_W;
        viewScale = Math.min(availableW / TAIKO_FIELD_W, scaleByHeight);
    }
    var fieldRatio = TAIKO_FIELD_W / TAIKO_BASE_FIELD_W;
    TAIKO_TRACK_LEFT = 28 * fieldRatio;
    TAIKO_TRACK_RIGHT = 484 * fieldRatio;
    TAIKO_HIT_X = 104 * fieldRatio;
    viewOffsetX = (width - TAIKO_FIELD_W * viewScale) / 2;
    viewOffsetY = (height - TAIKO_FIELD_H * viewScale) / 2;
    TAIKO_PX_PER_MS = (TAIKO_TRACK_RIGHT + 24 - TAIKO_HIT_X) / TAIKO_PREEMPT_MS;
    // 飞行横向位移 190px，时长由同一滚动速度决定，确保飞出速度与 AR 节奏一致。
    TAIKO_FLYOUT_DURATION_MS = 190 / TAIKO_PX_PER_MS;
    if (currentMap && currentMap.mode === 1 && pixiSceneMap === currentMap && pixiObjLayer && pixiFollow) buildTaikoScene();
}

function taikoRollInterval(obj) {
    return Math.max(TAIKO_ROLL_MIN_TICK_MS, (obj._beatLen || (currentMap && currentMap.bpm ? 60000 / currentMap.bpm : 500)) / TAIKO_ROLL_TICK_DIVISOR);
}

function taikoScheduleSound(mask, atMs, now) {
    if (!audioCtx || !effectNode || isDraggingProgress) return;
    var due = now + audioCompMs;
    if (atMs < due - 400) return;
    var when = audioCtx.currentTime + (atMs - due) / (1000 * playRate);
    playHitFeedbackSound(mask, Math.max(audioCtx.currentTime, when));
}

function clearTaikoFlyouts() {
    for (var flyout of taikoFlyouts) {
        if (flyout.cont.parent) flyout.cont.parent.removeChild(flyout.cont);
        flyout.cont.destroy({ children: true });
    }
    taikoFlyouts = [];
}

function spawnTaikoFlyout(obj, atMs) {
    if (!pixiBurstLayer || typeof PIXI === 'undefined' || !['don', 'kat', 'bigDon', 'bigKat'].includes(obj.kind)) return;
    var node = makeTaikoNode(obj);
    node.cont.position.set(TAIKO_HIT_X, TAIKO_LANE_Y);
    node.cont.alpha = 1;
    pixiBurstLayer.addChild(node.cont);
    taikoFlyouts.push({ cont: node.cont, startTime: atMs });
    while (taikoFlyouts.length > TAIKO_FLYOUT_MAX) {
        var oldest = taikoFlyouts.shift();
        if (oldest.cont.parent) oldest.cont.parent.removeChild(oldest.cont);
        oldest.cont.destroy({ children: true });
    }
}

function renderTaikoFlyouts(now) {
    for (var i = taikoFlyouts.length - 1; i >= 0; i--) {
        var flyout = taikoFlyouts[i];
        var progress = (now - flyout.startTime) / TAIKO_FLYOUT_DURATION_MS;
        if (progress < 0) { flyout.cont.visible = false; continue; }
        if (progress >= 1) {
            if (flyout.cont.parent) flyout.cont.parent.removeChild(flyout.cont);
            flyout.cont.destroy({ children: true });
            taikoFlyouts.splice(i, 1);
            continue;
        }
        flyout.cont.visible = true;
        flyout.cont.position.set(
            TAIKO_HIT_X - 190 * progress,
            TAIKO_LANE_Y - 145 * progress + 65 * progress * progress
        );
        flyout.cont.rotation = -0.65 * progress;
        flyout.cont.scale.set(1 - 0.18 * progress);
        flyout.cont.alpha = 1 - progress;
    }
}

function taikoMarkHit(obj, atMs) {
    obj.status = 'hit';
    obj.fadeOutStartTime = atMs;
    combo++;
    comboPopAt = atMs;
    taikoHitFlashAt = atMs;
    spawnTaikoFlyout(obj, atMs);
}

function updateTaikoFrame(now, dt) {
    var due = now + audioCompMs;
    var horizon = due + 60;
    for (var i = 0; i < hitObjects.length; i++) {
        var obj = hitObjects[i];
        if (obj.status !== 'active') continue;

        if (obj.kind === 'drumroll') {
            var interval = taikoRollInterval(obj);
            var tickCount = Math.floor(Math.max(0, obj.duration || 0) / interval);
            while (obj.nextRollSoundIndex <= tickCount) {
                var soundTime = obj.timeMs + obj.nextRollSoundIndex * interval;
                if (soundTime > horizon) break;
                taikoScheduleSound(obj.hitSound || 1, soundTime, now);
                obj.nextRollSoundIndex++;
            }
            while (obj.nextRollComboIndex <= tickCount) {
                var comboTime = obj.timeMs + obj.nextRollComboIndex * interval;
                if (comboTime > now) break;
                combo++;
                comboPopAt = comboTime;
                taikoHitFlashAt = comboTime;
                obj.nextRollComboIndex++;
            }
            if (now >= obj.endTime) {
                obj.status = 'hit';
                obj.fadeOutStartTime = obj.endTime;
            }
        } else if (obj.kind === 'swell') {
            if (!obj.soundQueued && obj.endTime <= horizon) {
                taikoScheduleSound(obj.hitSound || 4, obj.endTime, now);
                obj.soundQueued = true;
            }
            if (now >= obj.endTime) taikoMarkHit(obj, obj.endTime);
        } else {
            if (!obj.soundQueued && obj.timeMs <= horizon) {
                taikoScheduleSound(obj.hitSound || 1, obj.timeMs, now);
                obj.soundQueued = true;
            }
            if (now >= obj.timeMs) taikoMarkHit(obj, obj.timeMs);
        }
    }
}

function makeTaikoNode(obj) {
    var cont = new PIXI.Container();
    var shape = new PIXI.Graphics();
    var progress = new PIXI.Graphics();
    var duration = Math.max(0, (obj.endTime || obj.timeMs) - obj.timeMs);
    var barWidth = Math.max(44, duration * TAIKO_PX_PER_MS);

    if (obj.kind === 'drumroll' || obj.kind === 'swell') {
        var isSwell = obj.kind === 'swell';
        var color = isSwell ? 0xffc857 : 0xff9847;
        shape.beginFill(0x11131b, 0.96).drawRoundedRect(0, -19, barWidth, 38, 18).endFill();
        shape.lineStyle(3, color, 1).drawRoundedRect(0, -19, barWidth, 38, 18);
        shape.beginFill(color, 0.2).drawRoundedRect(3, -16, Math.max(0, barWidth - 6), 32, 15).endFill();
        if (!isSwell) {
            var interval = taikoRollInterval(obj);
            var marks = Math.min(24, Math.floor(duration / interval));
            for (var i = 1; i <= marks; i++) {
                var x = Math.min(barWidth - 10, i * interval * TAIKO_PX_PER_MS);
                shape.lineStyle(2, 0xffd2a0, 0.75).moveTo(x, -11).lineTo(x, 11);
            }
        } else {
            shape.beginFill(color, 1).drawCircle(barWidth - 16, 0, 8).endFill();
        }
        cont.addChild(shape, progress);
        return { cont: cont, shape: shape, progress: progress, obj: obj, barWidth: barWidth };
    }

    var isKat = obj.kind === 'kat' || obj.kind === 'bigKat';
    var isBig = obj.kind === 'bigDon' || obj.kind === 'bigKat';
    var radius = isBig ? 31 : 24;
    var color = isKat ? 0x4f8cff : 0xff4556;
    shape.beginFill(0x08090d, 0.65).drawCircle(2, 3, radius + 3).endFill();
    shape.beginFill(color, 1).drawCircle(0, 0, radius).endFill();
    shape.lineStyle(4, 0xffffff, 0.94).drawCircle(0, 0, radius - 1);
    shape.lineStyle(3, 0x171923, 0.95).drawCircle(0, 0, radius - 7);
    if (isBig) shape.lineStyle(3, 0xffe5a1, 0.95).drawCircle(0, 0, radius + 5);
    shape.beginFill(0xffffff, 0.92).drawCircle(0, 0, isBig ? 6 : 4).endFill();
    cont.addChild(shape);
    return { cont: cont, shape: shape, progress: null, obj: obj, barWidth: 0, radius: radius };
}

function buildTaikoScene() {
    if (!currentMap || !pixiObjLayer || !pixiFollow) return;
    clearTaikoFlyouts();
    for (var oldNode of pixiNodes) {
        if (!oldNode || !oldNode.cont) continue;
        if (oldNode.cont.parent) oldNode.cont.parent.removeChild(oldNode.cont);
        oldNode.cont.destroy({ children: true });
    }
    pixiObjLayer.removeChildren().forEach(function (child) { child.destroy({ children: true }); });
    pixiBurstLayer.removeChildren().forEach(function (child) { child.destroy({ children: true }); });
    pixiFollow.clear();

    pixiFollow.beginFill(0x0b0d13, 0.88).drawRoundedRect(TAIKO_TRACK_LEFT, TAIKO_LANE_Y - 34, TAIKO_TRACK_RIGHT - TAIKO_TRACK_LEFT, 68, 12).endFill();
    pixiFollow.lineStyle(2, 0x757c8c, 0.7).drawRoundedRect(TAIKO_TRACK_LEFT, TAIKO_LANE_Y - 34, TAIKO_TRACK_RIGHT - TAIKO_TRACK_LEFT, 68, 12);
    pixiFollow.lineStyle(2, 0xced4df, 0.28).moveTo(TAIKO_TRACK_LEFT + 8, TAIKO_LANE_Y).lineTo(TAIKO_TRACK_RIGHT - 8, TAIKO_LANE_Y);
    pixiFollow.beginFill(0xffffff, 0.12).drawCircle(TAIKO_HIT_X, TAIKO_LANE_Y, 37).endFill();
    pixiFollow.lineStyle(4, 0xfff4df, 0.96).drawCircle(TAIKO_HIT_X, TAIKO_LANE_Y, 30);
    pixiFollow.beginFill(0x141720, 1).drawCircle(TAIKO_HIT_X, TAIKO_LANE_Y, 21).endFill();

    // 预建节点复用；只有当前轨道附近的节点才挂入 Pixi 显示树，seek 不创建/销毁 Graphics。
    taikoActiveNodeIndices = [];
    taikoLongObjectIndices = [];
    pixiNodes = hitObjects.map(function (obj, index) {
        if (obj.kind === 'drumroll' || obj.kind === 'swell') taikoLongObjectIndices.push(index);
        var node = makeTaikoNode(obj);
        node.cont.visible = false;
        return node;
    });
    taikoHitFlash = new PIXI.Graphics();
    pixiBurstLayer.addChild(taikoHitFlash);
    pixiSceneMap = currentMap;
    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
}

function taikoTimeIndex(target, upper) {
    var lo = 0, hi = hitObjects.length;
    while (lo < hi) {
        var mid = (lo + hi) >> 1;
        var before = upper ? hitObjects[mid].timeMs <= target : hitObjects[mid].timeMs < target;
        if (before) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function updateTaikoNode(node, obj, now, startX) {
    if (node.cont.parent !== pixiObjLayer) pixiObjLayer.addChild(node.cont);
    node.cont.visible = true;
    node.cont.position.set(startX, TAIKO_LANE_Y);
    node.cont.alpha = 1;
    if (node.progress) {
        node.progress.clear();
        var span = Math.max(1, obj.endTime - obj.timeMs);
        var p = Math.max(0, Math.min(1, (now - obj.timeMs) / span));
        if (p > 0) {
            var fill = Math.max(0, (node.barWidth - 6) * p);
            node.progress.beginFill(obj.kind === 'swell' ? 0xffdf80 : 0xffb56d, 0.9)
                .drawRoundedRect(3, -15, fill, 30, 14).endFill();
        }
    }
}

function hideTaikoNode(index) {
    var node = pixiNodes[index];
    if (!node) return;
    node.cont.visible = false;
    if (node.cont.parent === pixiObjLayer) pixiObjLayer.removeChild(node.cont);
}

function renderTaikoScene(now) {
    if (!pixiApp) return;
    var width = pixiApp.renderer.width, height = pixiApp.renderer.height;
    renderPixiBackground(width, height);
    pixiWorld.visible = true;
    pixiScreen.visible = true;
    pixiWorld.position.set(viewOffsetX, viewOffsetY);
    pixiWorld.scale.set(viewScale);
    if (pixiSceneMap !== currentMap || pixiNodes.length !== hitObjects.length) buildTaikoScene();

    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    var kiaiBadge = document.getElementById('kiai-badge');
    if (kiaiBadge) kiaiBadge.style.display = 'none';
    pixiKiai.visible = false;
    pixiCursor.visible = false;

    var nextVisible = [];
    var nextVisibleSet = new Set();
    var first = taikoTimeIndex(now + (TAIKO_TRACK_LEFT - 36 - TAIKO_HIT_X) / TAIKO_PX_PER_MS, false);
    var after = taikoTimeIndex(now + (TAIKO_TRACK_RIGHT + 36 - TAIKO_HIT_X) / TAIKO_PX_PER_MS, true);
    for (var i = first; i < after; i++) {
        var obj = hitObjects[i];
        if (obj.status !== 'active' || obj.kind === 'drumroll' || obj.kind === 'swell') continue;
        var node = pixiNodes[i];
        var startX = TAIKO_HIT_X + (obj.timeMs - now) * TAIKO_PX_PER_MS;
        if (startX < TAIKO_TRACK_LEFT - node.radius || startX > TAIKO_TRACK_RIGHT + node.radius) continue;
        updateTaikoNode(node, obj, now, startX);
        nextVisible.push(i);
        nextVisibleSet.add(i);
    }
    for (var longIndex of taikoLongObjectIndices) {
        var longObj = hitObjects[longIndex], longNode = pixiNodes[longIndex];
        if (longObj.status !== 'active') continue;
        var longStartX = TAIKO_HIT_X + (longObj.timeMs - now) * TAIKO_PX_PER_MS;
        var longEndX = TAIKO_HIT_X + (longObj.endTime - now) * TAIKO_PX_PER_MS;
        if (longEndX < TAIKO_TRACK_LEFT || longStartX > TAIKO_TRACK_RIGHT) continue;
        updateTaikoNode(longNode, longObj, now, longStartX);
        nextVisible.push(longIndex);
        nextVisibleSet.add(longIndex);
    }
    for (var oldIndex of taikoActiveNodeIndices) {
        if (!nextVisibleSet.has(oldIndex)) hideTaikoNode(oldIndex);
    }
    taikoActiveNodeIndices = nextVisible;

    renderTaikoFlyouts(now);

    if (taikoHitFlash) {
        taikoHitFlash.clear();
        var flashAge = now - taikoHitFlashAt;
        if (flashAge >= 0 && flashAge < 220) {
            var flashP = flashAge / 220;
            taikoHitFlash.lineStyle(4 * (1 - flashP) + 1, 0xfff4df, 0.85 * (1 - flashP))
                .drawCircle(TAIKO_HIT_X, TAIKO_LANE_Y, 31 + flashP * 25);
        }
    }

    pixiCombo.visible = combo >= 2 && !pureMode;
    pixiCombo.alpha = 1;
    if (pixiCombo.visible) {
        var fs = Math.round(Math.min(height * 0.085, width * 0.065));
        if (pixiComboNum.style.fontSize !== fs) {
            pixiComboNum.style.fontSize = fs;
            pixiComboNum.style.strokeThickness = Math.max(3, fs * 0.14);
            var fs2 = Math.round(fs * 0.52);
            pixiComboX.style.fontSize = fs2;
            pixiComboX.style.strokeThickness = Math.max(2, fs2 * 0.14);
        }
        pixiComboNum.text = String(combo);
        pixiComboX.position.set(pixiComboNum.width + fs * 0.04, 0);
        var pad = Math.round(Math.min(width, height) * 0.016);
        pixiCombo.position.set(pad, height - pad);
        var age = Math.max(0, now - comboPopAt);
        var popOn = !els.comboPop || els.comboPop.checked;
        pixiCombo.scale.set(popOn ? 1 + 0.22 * Math.exp(-age / 140) : 1);
    }

    pixiProgress.clear();
    if (audio && audio.duration) {
        var progress = audio.currentTime / audio.duration;
        pixiProgress.beginFill(0xffffff, 0.1).drawRect(0, 0, width, 3).endFill();
        pixiProgress.beginFill(0xff66aa, 1).drawRect(0, 0, width * progress, 3).endFill();
    }
    pixiPerf.visible = showPerf;
    if (showPerf) {
        pixiPerf.text = `${displayFps}fps  ${displayMs.toFixed(2)}ms`;
        pixiPerf.position.set(width - 15, height - 12);
    }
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
