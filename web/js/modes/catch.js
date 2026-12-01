/* osu!catch 模式：水果下落、自动接盘，无交互判定。 */
var CATCH_FIELD_W = 512;
var CATCH_FIELD_H = 384;
var CATCH_LINE_Y = 350;
var CATCH_FALL_MS = 900;
var CATCH_MAX_SPEED = 2600;        // 世界坐标每秒，够跟上快速折返
var CATCH_AIM_WINDOW_MS = 170;

var catchCatcherX = 256;
var catchCatcherHalf = 56;
var catchCS = 5;
var catchStartIndex = 0;
var catchNodes = [];

function catchColorHex(obj) {
    var cols = (comboColors && comboColors.length) ? comboColors : DEFAULT_COMBO_COLORS;
    var raw = cols[((obj.comboIndex || 0) % cols.length + cols.length) % cols.length];
    if (typeof raw === 'number') return raw;
    var s = String(raw);
    var m = /rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/.exec(s);
    if (m) return (parseInt(m[1], 10) << 16) | (parseInt(m[2], 10) << 8) | parseInt(m[3], 10);
    if (s[0] === '#') {
        var hex = parseInt(s.slice(1), 16);
        if (Number.isFinite(hex)) return hex;
    }
    return 0xff66aa;
}

function catchPathAt(points, t) {
    var n = points.length - 1;
    if (n <= 0) return { x: points[0].x, y: points[0].y };
    var f = Math.max(0, Math.min(1, t)) * n;
    var i = Math.min(n - 1, Math.floor(f));
    var u = f - i;
    return {
        x: points[i].x + (points[i + 1].x - points[i].x) * u,
        y: points[i].y + (points[i + 1].y - points[i].y) * u
    };
}

function catchSliderRatio(obj, atMs) {
    var span = obj.duration || (obj.endTime - obj.timeMs);
    if (!(span > 0)) return 0;
    var elapsed = atMs - obj.timeMs;
    if (elapsed <= 0) return 0;
    var idx = Math.floor(elapsed / span);
    if (idx >= (obj.repeat || 1)) return (obj.repeat % 2 === 0) ? 0 : 1;
    var prog = (elapsed % span) / span;
    return (idx % 2 === 0) ? prog : 1 - prog;
}

function catchBananaX(seed) {
    // 简单整数散列，保证每次加载的香蕉位置一致
    var n = (seed * 2654435761) >>> 0;
    return 40 + (n % 433);
}

function parseCatchText(text) {
    var map = parseBeatmapDocument(text);
    if (map.mode !== 2) return { unsupported: true, mode: map.mode };

    var comboIndex = -1;
    for (var raw of map.rawHitObjects) {
        var type = raw.type || 0;
        var parts = raw.parts;
        if (type & 4) comboIndex++;
        var obj = {
            x: raw.x, y: raw.y, timeMs: raw.timeMs, type: type,
            hitSound: raw.hitSound, normalSet: raw.normalSet, additionSet: raw.additionSet, comboIndex: comboIndex, status: 'active'
        };
        if (type & 1) {
            obj.kind = 'fruit';
            obj.endTime = raw.timeMs;
        } else if (type & 2) {
            if (parts.length < 8) {
                obj.kind = 'fruit';
                obj.endTime = raw.timeMs;
            } else {
                obj.kind = 'slider';
                obj.points = buildSliderPoints({ x: raw.x, y: raw.y }, parts[5]);
                obj.repeat = safeSliderRepeat(parts[6]);
                obj.pixelLength = safeSliderLength(parts[7]);
                obj.endTime = raw.timeMs;
            }
        } else if (type & 8) {
            obj.kind = 'spinner';
            obj.endTime = safeSpinnerEnd(parts[5], raw.timeMs);
        } else {
            continue;
        }
        map.hitObjects.push(obj);
    }

    map.hitObjects.sort(function (a, b) { return a.timeMs - b.timeMs; });
    applySliderTiming(map);   // 复用 standard 的 SV / 时长计算
    try { map.starRating = Math.max(0, Math.round(catchStarRating(map) * 100) / 100); }
    catch (e) { map.starRating = 0; }

    // 展开成水果、汁滴、香蕉；运行期只做位置插值，不再算路径
    var out = [];
    for (var o of map.hitObjects) {
        if (o.kind === 'slider' && o.points && o.points.length > 1) {
            var total = o.totalDuration || (o.endTime - o.timeMs);
            if (!(total > 0)) continue;
            out.push({
                x: o.x, timeMs: o.timeMs, kind: 'fruit',
                comboIndex: o.comboIndex, hitSound: o.hitSound, normalSet: o.normalSet, additionSet: o.additionSet, status: 'active'
            });
            var count = Math.max(1, Math.min(40, Math.ceil(total / 110)));
            for (var k = 1; k <= count; k++) {
                var t = o.timeMs + total * k / (count + 1);
                var ratio = catchSliderRatio(o, t);
                var p = catchPathAt(o.points, ratio);
                out.push({
                    x: p.x, timeMs: t, kind: 'droplet',
                    comboIndex: o.comboIndex, hitSound: 0, normalSet: o.normalSet, additionSet: o.additionSet, status: 'active'
                });
            }
        } else if (o.kind === 'spinner') {
            var span = (o.endTime || o.timeMs) - o.timeMs;
            var n = 0;
            for (var at = o.timeMs + 100; at < o.endTime - 80; at += 145, n++) {
                out.push({
                    x: catchBananaX(o.timeMs + n * 977), timeMs: at, kind: 'banana',
                    comboIndex: o.comboIndex, hitSound: 1, normalSet: o.normalSet, additionSet: o.additionSet, status: 'active'
                });
            }
        } else if (o.kind === 'fruit') {
            out.push({
                x: o.x, timeMs: o.timeMs, kind: 'fruit',
                comboIndex: o.comboIndex, hitSound: o.hitSound, normalSet: o.normalSet, additionSet: o.additionSet, status: 'active'
            });
        }
    }

    out.sort(function (a, b) {
        if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
        var order = { fruit: 0, droplet: 1, banana: 2 };
        return order[a.kind] - order[b.kind];
    });
    map.hitObjects = out;
    delete map.rawHitObjects;
    return map;
}

function configureCatchMap(map) {
    var ar = map.difficulty && Number.isFinite(map.difficulty.ApproachRate) ? map.difficulty.ApproachRate : 5;
    ar = Math.max(0, Math.min(10, ar));
    CATCH_FALL_MS = ar < 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    catchCS = Math.max(0, Math.min(10, Number(map.difficulty && map.difficulty.CircleSize) || 5));
    catchCatcherHalf = 56 * (1 - 0.018 * (catchCS - 5));
    comboColors = (map.colours && map.colours.length) ? map.colours : DEFAULT_COMBO_COLORS.slice();
    catchCatcherX = CATCH_FIELD_W / 2;
    if (pixiApp) layoutCatchMode(pixiApp.renderer.width, pixiApp.renderer.height);
}

function resetCatchModeState(map) {
    catchStartIndex = 0;
    catchCatcherX = CATCH_FIELD_W / 2;
    hitObjects = (map.hitObjects || []).map(function (obj) {
        return Object.assign({}, obj, { status: 'active' });
    });
    breaks = map.breaks || [];
}

function beginCatchSeek() {
    catchStartIndex = 0;
    catchCatcherX = CATCH_FIELD_W / 2;
    clearHitBursts();
    for (var i = 0; i < catchNodes.length; i++) {
        var n = catchNodes[i];
        if (n && n.cont) n.cont.visible = false;
    }
}

function seekCatchObject(obj, targetMs) {
    if (obj.timeMs < targetMs) obj.status = 'hit';
}

function catchStats(map) {
    var objects = map.hitObjects || [];
    var fruits = 0, droplets = 0, bananas = 0;
    for (var o of objects) {
        if (o.kind === 'fruit') fruits++;
        else if (o.kind === 'droplet') droplets++;
        else if (o.kind === 'banana') bananas++;
    }
    var d = map.difficulty || {};
    return {
        objects: fruits,
        sliders: droplets,
        spinners: bananas,
        difficultyLabel: 'AR / OD / CS / HP',
        difficultyText: `${d.ApproachRate ?? '-'} / ${d.OverallDifficulty ?? '-'} / ${d.CircleSize ?? '-'} / ${d.HPDrainRate ?? '-'}`,
        objectTypesLabel: '水果 / 汁滴',
        starRating: map.starRating || 0
    };
}

function catchComboOf(map) {
    return (map.hitObjects || []).reduce(function (total, obj) {
        return total + (obj.kind === 'banana' ? 0 : 1);
    }, 0);
}

function catchColorOf(obj) {
    return catchColorHex(obj);
}

function layoutCatchMode(width, height) {
    layoutPixi(width, height);
    var pad = Math.max(8, Math.round(Math.min(width, height) * 0.03));
    var availW = Math.max(1, width - pad * 2);
    var availH = Math.max(1, height - pad * 2);
    viewScale = Math.min(availW / CATCH_FIELD_W, availH / CATCH_FIELD_H);
    viewOffsetX = (width - CATCH_FIELD_W * viewScale) / 2;
    viewOffsetY = (height - CATCH_FIELD_H * viewScale) / 2;
    if (currentMap && currentMap.mode === 2 && pixiSceneMap === currentMap && pixiObjLayer && pixiFollow) buildCatchScene();
}

function makeCatchNode(obj) {
    var cont = new PIXI.Container();
    var g = new PIXI.Graphics();
    var radius = obj.kind === 'droplet' ? 9 : 16;
    if (obj.kind === 'banana') {
        g.beginFill(0xffd34d, 1);
        g.drawCircle(-5, 0, 12);
        g.drawCircle(5, 0, 12);
        g.endFill();
        g.beginFill(0x0d0d11, 1);
        g.drawCircle(-5, -2, 10);
        g.drawCircle(5, -2, 10);
        g.endFill();
        g.lineStyle(2.5, 0xb07a12, 0.9);
        g.arc(0, -2, 11, Math.PI * 0.15, Math.PI * 0.85);
    } else {
        var color = catchColorHex(obj);
        g.beginFill(0x000000, 0.35).drawCircle(2, 3, radius + 2).endFill();
        g.beginFill(color, 1).drawCircle(0, 0, radius).endFill();
        g.lineStyle(2.5, 0x14161f, 0.9).drawCircle(0, 0, radius);
        g.beginFill(0xffffff, 0.55).drawCircle(-radius * 0.35, -radius * 0.4, radius * 0.28).endFill();
    }
    cont.addChild(g);
    cont.visible = false;
    return { cont: cont, obj: obj, radius: radius };
}


function hideCatchNode(index) {
    var node = catchNodes[index];
    if (!node) return;
    node.cont.visible = false;
    if (node.cont.parent) node.cont.parent.removeChild(node.cont);
    node.cont.destroy({ children: true });
    catchNodes[index] = null;
}

function buildCatchScene() {
    if (!currentMap || !pixiObjLayer || !pixiFollow) return;
    clearHitBursts();
    for (var i = 0; i < catchNodes.length; i++) {
        if (catchNodes[i]) hideCatchNode(i);
    }
    catchNodes = [];
    pixiObjLayer.removeChildren().forEach(function (child) { try { child.destroy({ children: true }); } catch (e) {} });
    pixiBurstLayer.removeChildren().forEach(function (child) { try { child.destroy({ children: true }); } catch (e) {} });
    pixiFollow.clear();
    catchStartIndex = 0;
    catchCatcherX = CATCH_FIELD_W / 2;
    pixiNodes = [];
    pixiSceneMap = currentMap;
    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    if (pixiKiai) pixiKiai.visible = false;
}

function catchTolerance(obj) {
    return catchCatcherHalf + (obj.kind === 'banana' ? 20 : 26);
}

function drawCatchCatcher(now) {
    var line = CATCH_LINE_Y;
    pixiFollow.clear();
    pixiFollow.beginFill(0x11131b, 0.92).drawRect(0, line + 18, CATCH_FIELD_W, CATCH_FIELD_H - line - 18).endFill();
    pixiFollow.lineStyle(1, 0xffffff, 0.08).moveTo(0, line + 18).lineTo(CATCH_FIELD_W, line + 18);
    pixiFollow.lineStyle(2, 0xffffff, 0.12).moveTo(6, line).lineTo(CATCH_FIELD_W - 6, line);

    var half = catchCatcherHalf;
    var x = Math.max(half, Math.min(CATCH_FIELD_W - half, catchCatcherX));
    var rimY = line + 8;

    pixiFollow.beginFill(0x2a2f3d, 0.9).drawRoundedRect(x - half - 3, rimY - 3, half * 2 + 6, 22, 11).endFill();
    pixiFollow.beginFill(0xf4f5fa, 1).drawRoundedRect(x - half, rimY, half * 2, 16, 8).endFill();
    pixiFollow.lineStyle(2.5, 0x181a22, 1).drawRoundedRect(x - half, rimY, half * 2, 16, 8);
    pixiFollow.beginFill(0xff7aa8, 0.9).drawRoundedRect(x - half + 5, rimY + 4, half * 2 - 10, 5, 3).endFill();

    // 两只眼睛，让接盘朝向能看出来
    pixiFollow.beginFill(0x1a1c25, 1).drawCircle(x - 13, rimY - 13, 4.5).endFill();
    pixiFollow.beginFill(0x1a1c25, 1).drawCircle(x + 13, rimY - 13, 4.5).endFill();
    pixiFollow.beginFill(0xffffff, 0.9).drawCircle(x - 14.5, rimY - 14.5, 1.5).endFill();
    pixiFollow.beginFill(0xffffff, 0.9).drawCircle(x + 11.5, rimY - 14.5, 1.5).endFill();
    pixiFollow.beginFill(0xffffff, 0.35).drawCircle(x, rimY - 5, 2.5).endFill();
}

function updateCatchFrame(now, dt) {
    var len = hitObjects.length;

    // 推进游标，清掉早就不在窗口里的旧物件
    while (catchStartIndex < len) {
        var old = hitObjects[catchStartIndex];
        if (old.status === 'active' || old.timeMs > now - 400) break;
        hideCatchNode(catchStartIndex);
        catchStartIndex++;
    }

    // 接盘目标：取即将到达的一小段里物件的加权平均，避免密集汁滴来回抽
    var wsum = 0, xsum = 0;
    for (var j = catchStartIndex; j < len; j++) {
        var ahead = hitObjects[j];
        if (ahead.timeMs > now + CATCH_AIM_WINDOW_MS) break;
        if (ahead.status !== 'active') continue;
        if (ahead.timeMs < now - 60) continue;
        var w = 1 / (1 + Math.max(0, ahead.timeMs - now) / 55);
        wsum += w;
        xsum += ahead.x * w;
    }
    var targetX = wsum > 0 ? xsum / wsum : CATCH_FIELD_W / 2;
    var maxStep = CATCH_MAX_SPEED * Math.max(0, dt) / 1000;
    var dx = targetX - catchCatcherX;
    catchCatcherX += Math.max(-maxStep, Math.min(maxStep, dx));
    catchCatcherX = Math.max(catchCatcherHalf, Math.min(CATCH_FIELD_W - catchCatcherHalf, catchCatcherX));

    var spawnLead = CATCH_FALL_MS;
    for (var i = catchStartIndex; i < len; i++) {
        var obj = hitObjects[i];
        if (obj.timeMs > now + spawnLead + 250) break;
        if (obj.status !== 'active') {
            if (catchNodes[i]) { catchNodes[i].cont.visible = false; }
            continue;
        }
        if (now < obj.timeMs - spawnLead) continue;

        var node = catchNodes[i];
        if (!node) {
            if (!pixiObjLayer) continue;
            node = makeCatchNode(obj);
            catchNodes[i] = node;
            pixiObjLayer.addChild(node.cont);
        }

        var progress = (now - (obj.timeMs - spawnLead)) / spawnLead;
        progress = Math.max(0, Math.min(1, progress));
        var y = -node.radius + progress * (CATCH_LINE_Y + node.radius);
        node.cont.visible = true;
        node.cont.alpha = progress > 0.93 ? Math.max(0.25, (1 - progress) / 0.07) : 1;
        node.cont.position.set(obj.x, y);
        if (obj.kind === 'banana') node.cont.rotation = (now - obj.timeMs) / 900;

        if (now >= obj.timeMs) {
            var dist = Math.abs(obj.x - catchCatcherX);
            if (dist <= catchTolerance(obj)) {
                obj.status = 'hit';
                hideCatchNode(i);
                addHitBurstAnimation(obj.x, CATCH_LINE_Y, 0xffffff, now);
                if (obj.kind === 'droplet') {
                    playSliderTick(obj.normalSet);
                } else if (obj.kind === 'banana') {
                    synthTone({ type: 'triangle', from: 520, to: 320, gain: 0.16, dur: 0.07, stop: 0.09 });
                } else {
                    playHitFeedbackSound(obj.hitSound || 1, null, null, obj.normalSet, obj.additionSet);
                }
                if (obj.kind !== 'banana') { combo++; comboPopAt = now; }
            } else {
                obj.status = 'miss';
                hideCatchNode(i);
                combo = 0;
            }
        }
    }
}

function renderCatchScene(now) {
    if (!pixiApp) return;
    var w = pixiApp.renderer.width, h = pixiApp.renderer.height;
    renderPixiBackground(w, h);

    pixiWorld.visible = true;
    pixiScreen.visible = true;
    pixiWorld.position.set(viewOffsetX, viewOffsetY);
    pixiWorld.scale.set(viewScale);

    if (pixiSceneMap !== currentMap) buildCatchScene();
    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    if (pixiKiai) pixiKiai.visible = false;
    if (pixiCursor) pixiCursor.visible = false;

    drawCatchCatcher(now);

    renderHitBursts(now);

    pixiCombo.visible = combo >= 2 && !pureMode;
    if (pixiCombo.visible) {
        var fs = Math.round(Math.min(h * 0.085, w * 0.065));
        if (pixiComboNum.style.fontSize !== fs) {
            pixiComboNum.style.fontSize = fs;
            pixiComboNum.style.strokeThickness = Math.max(3, fs * 0.14);
            var fs2 = Math.round(fs * 0.52);
            pixiComboX.style.fontSize = fs2;
            pixiComboX.style.strokeThickness = Math.max(2, fs2 * 0.14);
        }
        pixiComboNum.text = String(combo);
        pixiComboX.position.set(pixiComboNum.width + fs * 0.04, 0);
        var pad = Math.round(Math.min(w, h) * 0.016);
        pixiCombo.position.set(pad, h - pad);
        var age = Math.max(0, now - comboPopAt);
        var popOn = !els.comboPop || els.comboPop.checked;
        pixiCombo.scale.set(popOn ? 1 + 0.22 * Math.exp(-age / 140) : 1);
    }

    pixiProgress.clear();
    if (audio && audio.duration) {
        var p = audio.currentTime / audio.duration;
        pixiProgress.beginFill(0xffffff, 0.1).drawRect(0, 0, w, 3).endFill();
        pixiProgress.beginFill(0xff66aa, 1).drawRect(0, 0, w * p, 3).endFill();
    }

    pixiPerf.visible = showPerf;
    if (showPerf) {
        pixiPerf.text = `${displayFps}fps  ${displayMs.toFixed(2)}ms`;
        pixiPerf.position.set(w - 15, h - 12);
    }

    pixiApp.render();
}

registerMode({
    id: 2,
    key: 'catch',
    label: 'osu!catch',
    parse: parseCatchText,
    configure: configureCatchMap,
    resetState: resetCatchModeState,
    beginSeek: beginCatchSeek,
    seekObject: seekCatchObject,
    buildScene: buildCatchScene,
    update: updateCatchFrame,
    render: renderCatchScene,
    layout: layoutCatchMode,
    comboOf: catchComboOf,
    colorOf: catchColorOf,
    stats: catchStats
});
