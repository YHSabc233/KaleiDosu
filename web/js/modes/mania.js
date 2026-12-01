/* osu!mania 模式：多键数、竖向落音符与长条，自动击打演示。 */
var MANIA_FIELD_W = 512;
var MANIA_FIELD_H = 384;
var MANIA_JUDGE_Y = 344;
var MANIA_SCROLL_MS = 820;
var MANIA_NOTE_H = 20;

var maniaKeys = 4;
var maniaLaneW = 64;
var maniaFieldLeft = 128;
var maniaNodes = [];
var maniaStartIndex = 0;

var MANIA_COLORS = [0xffffff, 0x66ccff, 0xffd966, 0xff8fb1, 0x9be7a8, 0xc7a3ff, 0xffb36b, 0x8fd3ff];

function parseManiaText(text) {
    var map = parseBeatmapDocument(text);
    if (map.mode !== 3) return { unsupported: true, mode: map.mode };

    var keys = parseInt(map.difficulty && map.difficulty.CircleSize, 10);
    if (!Number.isInteger(keys) || keys < 1) keys = 4;
    keys = Math.max(1, Math.min(18, keys));

    for (var raw of map.rawHitObjects) {
        var type = raw.type || 0;
        var isHold = !!(type & 128);
        if (!(type & 1) && !isHold) continue;
        var endTime = raw.timeMs;
        if (isHold) {
            var tail = String(raw.parts[5] || '').split(':')[0];
            var parsed = parseInt(tail, 10);
            endTime = (Number.isFinite(parsed) && parsed >= raw.timeMs) ? parsed : raw.timeMs + 200;
        }
        var col = Math.max(0, Math.min(keys - 1, Math.floor(raw.x * keys / 512)));
        map.hitObjects.push({
            x: raw.x, timeMs: raw.timeMs, endTime: endTime, column: col,
            kind: isHold ? 'hold' : 'note', hitSound: raw.hitSound,
            normalSet: raw.normalSet, additionSet: raw.additionSet,
            status: 'active', headHit: false
        });
    }

    map.hitObjects.sort(function (a, b) { return a.timeMs - b.timeMs || a.column - b.column; });
    map.keyCount = keys;
    try { map.starRating = Math.max(0, Math.round(maniaStarRating(map.hitObjects, keys) * 100) / 100); }
    catch (e) { map.starRating = 0; }
    delete map.rawHitObjects;
    return map;
}

function maniaLaneGeometry(keys) {
    var laneW = Math.min(64, Math.floor(400 / Math.max(1, keys)));
    var totalW = laneW * keys;
    return { laneW: laneW, left: (MANIA_FIELD_W - totalW) / 2, totalW: totalW };
}

function configureManiaMap(map) {
    maniaKeys = Math.max(1, Math.min(18, Number(map.keyCount) || 4));
    var geo = maniaLaneGeometry(maniaKeys);
    maniaLaneW = geo.laneW;
    maniaFieldLeft = geo.left;
    if (pixiApp) layoutManiaMode(pixiApp.renderer.width, pixiApp.renderer.height);
}

function resetManiaModeState(map) {
    maniaStartIndex = 0;
    hitObjects = (map.hitObjects || []).map(function (obj) {
        return Object.assign({}, obj, { status: 'active', headHit: false });
    });
    breaks = map.breaks || [];
}

function beginManiaSeek() {
    maniaStartIndex = 0;
    clearHitBursts();
    for (var i = 0; i < maniaNodes.length; i++) {
        if (maniaNodes[i]) maniaNodes[i].cont.visible = false;
    }
}

function seekManiaObject(obj, targetMs) {
    if (obj.endTime < targetMs) {
        obj.status = 'hit';
        obj.headHit = true;
    } else if (obj.timeMs < targetMs) {
        obj.status = 'active';
        obj.headHit = true;
    }
}

function maniaStats(map) {
    var objects = map.hitObjects || [];
    var holds = 0;
    for (var o of objects) if (o.kind === 'hold') holds++;
    var d = map.difficulty || {};
    return {
        objects: objects.length,
        sliders: holds,
        spinners: 0,
        difficultyLabel: '键数 / OD / HP',
        difficultyText: `${map.keyCount || maniaKeys}K / ${d.OverallDifficulty ?? '-'} / ${d.HPDrainRate ?? '-'}`,
        objectTypesLabel: '音符 / 长条',
        starRating: map.starRating || 0
    };
}

function maniaColorOf(obj) {
    return MANIA_COLORS[((obj.column || 0) % MANIA_COLORS.length + MANIA_COLORS.length) % MANIA_COLORS.length];
}

function maniaComboOf(map) {
    return (map.hitObjects || []).length;
}

function layoutManiaMode(width, height) {
    layoutPixi(width, height);
    var pad = Math.max(8, Math.round(Math.min(width, height) * 0.03));
    viewScale = Math.min((width - pad * 2) / MANIA_FIELD_W, (height - pad * 2) / MANIA_FIELD_H);
    viewOffsetX = (width - MANIA_FIELD_W * viewScale) / 2;
    viewOffsetY = (height - MANIA_FIELD_H * viewScale) / 2;
    if (currentMap && currentMap.mode === 3 && pixiSceneMap === currentMap && pixiObjLayer && pixiFollow) buildManiaScene();
}

function drawManiaLanes() {
    pixiFollow.clear();
    var geo = maniaLaneGeometry(maniaKeys);
    maniaLaneW = geo.laneW;
    maniaFieldLeft = geo.left;

    for (var k = 0; k < maniaKeys; k++) {
        var x = maniaFieldLeft + k * maniaLaneW;
        pixiFollow.beginFill(k % 2 ? 0x141824 : 0x10131c, 1).drawRect(x, 0, maniaLaneW, MANIA_JUDGE_Y).endFill();
        pixiFollow.lineStyle(1, 0xffffff, 0.06).moveTo(x, 0).lineTo(x, MANIA_JUDGE_Y);
    }
    pixiFollow.lineStyle(1, 0xffffff, 0.06).moveTo(maniaFieldLeft + geo.totalW, 0).lineTo(maniaFieldLeft + geo.totalW, MANIA_JUDGE_Y);

    pixiFollow.lineStyle(3, 0xffffff, 0.85).moveTo(maniaFieldLeft - 4, MANIA_JUDGE_Y).lineTo(maniaFieldLeft + geo.totalW + 4, MANIA_JUDGE_Y);
    pixiFollow.beginFill(0xffffff, 0.08).drawRect(maniaFieldLeft, MANIA_JUDGE_Y + 2, geo.totalW, 26).endFill();

    for (var j = 0; j < maniaKeys; j++) {
        var kx = maniaFieldLeft + j * maniaLaneW;
        var color = MANIA_COLORS[j % MANIA_COLORS.length];
        pixiFollow.beginFill(color, 0.14).drawRoundedRect(kx + 4, MANIA_JUDGE_Y + 5, maniaLaneW - 8, 18, 4).endFill();
        pixiFollow.lineStyle(2, color, 0.55).drawRoundedRect(kx + 4, MANIA_JUDGE_Y + 5, maniaLaneW - 8, 18, 4);
    }
}

function makeManiaNode(obj) {
    var cont = new PIXI.Container();
    var laneW = maniaLaneW;
    var color = maniaColorOf(obj);
    var noteW = Math.max(10, laneW - 10);
    var head = new PIXI.Graphics();
    head.beginFill(0x000000, 0.4).drawRoundedRect(-noteW / 2 + 2, -MANIA_NOTE_H / 2 + 3, noteW, MANIA_NOTE_H, 5).endFill();
    head.beginFill(color, 1).drawRoundedRect(-noteW / 2, -MANIA_NOTE_H / 2, noteW, MANIA_NOTE_H, 5).endFill();
    head.lineStyle(2, 0x0c0e14, 0.9).drawRoundedRect(-noteW / 2, -MANIA_NOTE_H / 2, noteW, MANIA_NOTE_H, 5);
    head.beginFill(0xffffff, 0.5).drawRoundedRect(-noteW / 2 + 3, -MANIA_NOTE_H / 2 + 3, noteW - 6, 4, 2).endFill();

    var body = null;
    if (obj.kind === 'hold') {
        // 长条按每帧实际长度重画；不能用 scale.y 拉伸，线宽会跟着放大
        body = new PIXI.Graphics();
        cont.addChild(body);
    }
    cont.addChild(head);
    cont.visible = false;
    return { cont: cont, head: head, body: body, obj: obj, noteW: noteW, color: color };
}

function hideManiaNode(index) {
    var node = maniaNodes[index];
    if (!node) return;
    node.cont.visible = false;
    if (node.cont.parent) node.cont.parent.removeChild(node.cont);
    node.cont.destroy({ children: true });
    maniaNodes[index] = null;
}

function buildManiaScene() {
    if (!currentMap || !pixiObjLayer || !pixiFollow) return;
    clearHitBursts();
    for (var i = 0; i < maniaNodes.length; i++) if (maniaNodes[i]) hideManiaNode(i);
    maniaNodes = [];
    pixiObjLayer.removeChildren().forEach(function (child) { try { child.destroy({ children: true }); } catch (e) {} });
    pixiBurstLayer.removeChildren().forEach(function (child) { try { child.destroy({ children: true }); } catch (e) {} });
    maniaStartIndex = 0;
    drawManiaLanes();
    pixiNodes = [];
    pixiSceneMap = currentMap;
    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    if (pixiKiai) pixiKiai.visible = false;
}

function updateManiaFrame(now, dt) {
    var len = hitObjects.length;
    while (maniaStartIndex < len) {
        var old = hitObjects[maniaStartIndex];
        if (old.status === 'active' || old.timeMs > now - 400) break;
        hideManiaNode(maniaStartIndex);
        maniaStartIndex++;
    }

    var judge = MANIA_JUDGE_Y;
    for (var i = maniaStartIndex; i < len; i++) {
        var obj = hitObjects[i];
        if (obj.timeMs > now + MANIA_SCROLL_MS + 250) break;
        if (obj.status !== 'active') { if (maniaNodes[i]) maniaNodes[i].cont.visible = false; continue; }
        if (now < obj.timeMs - MANIA_SCROLL_MS) continue;

        var node = maniaNodes[i];
        if (!node) {
            if (!pixiObjLayer) continue;
            node = makeManiaNode(obj);
            maniaNodes[i] = node;
            pixiObjLayer.addChild(node.cont);
        }

        var headY = judge - ((obj.timeMs - now) / MANIA_SCROLL_MS) * judge;
        var tailY = obj.kind === 'hold' ? judge - ((obj.endTime - now) / MANIA_SCROLL_MS) * judge : headY;
        var bottom = obj.headHit ? judge : Math.min(headY, judge);
        node.cont.visible = true;
        node.cont.position.x = maniaFieldLeft + (obj.column + 0.5) * maniaLaneW;
        node.head.position.y = headY;
        node.head.visible = !obj.headHit;

        if (obj.kind === 'hold' && node.body) {
            var top = Math.max(tailY, -MANIA_NOTE_H);
            var height = Math.max(2, bottom - top);
            var w = node.noteW;
            node.body.clear();
            node.body.beginFill(node.color, 0.32).drawRect(-w / 2 + 5, top, w - 10, height).endFill();
            node.body.lineStyle(2, node.color, 0.85).drawRect(-w / 2 + 4, top, w - 8, height);
            node.body.beginFill(0xffffff, 0.14).drawRect(-w / 2 + 5, top, w - 10, Math.min(4, height)).endFill();
            node.body.visible = true;
        }

        if (!obj.headHit && now >= obj.timeMs) {
            obj.headHit = true;
            node.head.visible = false;
            combo++;
            comboPopAt = now;
            playHitFeedbackSound(obj.hitSound || 1, null, null, obj.normalSet, obj.additionSet);
            addHitBurstAnimation(node.cont.position.x, judge, maniaColorOf(obj), now);
        }
        if (obj.endTime <= now) {
            obj.status = 'hit';
            hideManiaNode(i);
        }
    }
}

function renderManiaScene(now) {
    if (!pixiApp) return;
    var w = pixiApp.renderer.width, h = pixiApp.renderer.height;
    renderPixiBackground(w, h);

    pixiWorld.visible = true;
    pixiScreen.visible = true;
    pixiWorld.position.set(viewOffsetX, viewOffsetY);
    pixiWorld.scale.set(viewScale);

    if (pixiSceneMap !== currentMap) buildManiaScene();
    if (pixiBreak) pixiBreak.visible = false;
    if (pixiBreakDim) pixiBreakDim.visible = false;
    if (pixiKiai) pixiKiai.visible = false;
    if (pixiCursor) pixiCursor.visible = false;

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
    id: 3,
    key: 'mania',
    label: 'osu!mania',
    parse: parseManiaText,
    configure: configureManiaMap,
    resetState: resetManiaModeState,
    beginSeek: beginManiaSeek,
    seekObject: seekManiaObject,
    buildScene: buildManiaScene,
    update: updateManiaFrame,
    render: renderManiaScene,
    layout: layoutManiaMode,
    comboOf: maniaComboOf,
    colorOf: maniaColorOf,
    stats: maniaStats
});
