/* osu!catch 星级：移植自 ppy/osu CatchDifficultyCalculator (Version 20260706)
   含 CatchBeatmapConverter 的 JuiceStream 展开、CatchBeatmapProcessor 的 hyperdash 初始化与 Movement 技能。 */
var CATCH_SR_NORMALIZED_HALF = 41;
var CATCH_SR_POSITIONING_ERROR = 16;
var CATCH_SR_TAIL_LENIENCY = -36;

function catchDifficultyRangeValue(cs) {
    // IBeatmapDifficultyInfo.DifficultyRange(cs, 0, 5, 10)
    var v = (cs - 5) / 5;
    if (cs > 5) return 5 + 5 * v;
    if (cs < 5) return 5 + 5 * v;
    return 5;
}

function catchCatchWidth(cs) {
    var scale = (1 - 0.7 * ((catchDifficultyRangeValue(cs) - 5) / 5)) / 2;
    return 106.75 * Math.abs(scale * 2) * 0.8;
}

function catchPathX(points, progress) {
    var p = catchPathAt(points, progress);
    return p.x;
}

function catchPalpableObjects(map) {
    var sm = map.sliderMultiplier || 1.4;
    var tickRate = map.difficulty && map.difficulty.SliderTickRate ? map.difficulty.SliderTickRate : 1;
    var out = [];

    function add(time, x) { out.push({ time: +time, x: Math.max(0, Math.min(512, x)), hyperDash: false, distanceToHyperDash: 0 }); }

    for (var o of map.hitObjects) {
        if (o.kind === 'slider' && o.points && o.points.length > 1) {
            var rel = o.points.map(function (p) { return { x: p.x - o.x, y: p.y - o.y }; });
            var length = Math.min(100000, o.pixelLength);
            var sv = (Number.isFinite(o._sv) && o._sv > 0) ? o._sv : 1;
            var beatLen = o._beatLen || 500;
            var velocity = 100 * sm * sv / beatLen;
            var minFromEnd = velocity * 10;
            var tickDistance = Math.max(0, Math.min(length, 100 * sm * sv / tickRate));
            var spanCount = Math.max(1, o.repeat || 1);
            var spanDuration = o.duration || (o.endTime - o.timeMs) / spanCount;
            var reversed;

            add(o.timeMs, o.x + catchPathX(rel, 0));
            for (var span = 0; span < spanCount; span++) {
                var spanStart = o.timeMs + span * spanDuration;
                reversed = span % 2 === 1;
                if (tickDistance > 0) {
                    for (var d = tickDistance; d <= length; d += tickDistance) {
                        if (d >= length - minFromEnd) break;
                        var pathProgress = d / length;
                        var timeProgress = reversed ? 1 - pathProgress : pathProgress;
                        add(spanStart + timeProgress * spanDuration, o.x + catchPathX(rel, pathProgress));
                    }
                }
                if (span < spanCount - 1) {
                    add(spanStart + spanDuration, o.x + catchPathX(rel, (span + 1) % 2));
                }
            }
            add(o.timeMs + spanCount * spanDuration, o.x + catchPathX(rel, spanCount % 2));
        } else if (o.kind === 'spinner') {
            // Banana 不参与星级
        } else if (o.kind === 'fruit' || o.kind === 'note') {
            add(o.timeMs, o.x);
        }
    }

    out.sort(function (a, b) { return a.time - b.time; });
    return out;
}

function catchInitHyperDash(objects, cs) {
    var half = catchCatchWidth(cs) / 2 / 0.8;
    var lastDirection = 0, lastExcess = half;
    for (var i = 0; i < objects.length - 1; i++) {
        var cur = objects[i], next = objects[i + 1];
        cur.distanceToHyperDash = 0;
        cur.hyperDash = false;
        var dir = next.x > cur.x ? 1 : -1;
        var timeToNext = Math.trunc(next.time) - Math.trunc(cur.time) - 1000 / 60 / 4;
        var distanceToNext = Math.abs(next.x - cur.x) - (lastDirection === dir ? lastExcess : half);
        var distanceToHyper = timeToNext - distanceToNext;
        if (distanceToHyper < 0) {
            cur.hyperDash = true;
            lastExcess = half;
        } else {
            cur.distanceToHyperDash = distanceToHyper;
            lastExcess = Math.max(0, Math.min(half, distanceToHyper));
        }
        lastDirection = dir;
    }
}

function catchStarRating(map) {
    var objects = catchPalpableObjects(map);
    if (objects.length < 2) return 0;
    var cs = map.difficulty && Number.isFinite(map.difficulty.CircleSize) ? map.difficulty.CircleSize : 5;
    catchInitHyperDash(objects, cs);

    var halfCatcherWidth = catchCatchWidth(cs) * 0.5;
    halfCatcherWidth *= 1 - (Math.max(0, cs - 5.5) * 0.0625);
    var scalingFactor = 41 / halfCatcherWidth;

    // CatchDifficultyHitObject 序列
    var dhos = [];
    for (var i = 1; i < objects.length; i++) {
        var cur = objects[i], last = objects[i - 1];
        var index = i - 1;
        var normalized = cur.x * scalingFactor;
        var lastNormalized = last.x * scalingFactor;
        var strainTime = Math.max(40, cur.time - last.time);
        var lastPlayer = index === 0 ? lastNormalized : dhos[index - 1].playerPosition;
        var player = Math.max(lastPlayer, normalized - (41 - 16));
        player = Math.min(player, normalized + (41 - 16));
        var distanceMoved = player - lastPlayer;
        var exactDistance = normalized - lastPlayer;
        if (last.hyperDash) player = normalized;
        dhos.push({
            index: index, start: cur.time, delta: cur.time - last.time,
            strainTime: strainTime, distanceMoved: distanceMoved, exactDistance: exactDistance,
            playerPosition: player, lastDistanceToHyperDash: last.distanceToHyperDash,
            lastHyperDash: last.hyperDash
        });
    }

    function movementValue(current) {
        var prev = dhos[current.index - 1];
        var prevPrev = dhos[current.index - 2];
        var weighted = current.strainTime + 13 + 3;
        var sqrtStrain = Math.sqrt(weighted);
        var addition = Math.pow(Math.abs(current.distanceMoved), 1.3) / 510;

        if (Math.abs(current.distanceMoved) > 0.1) {
            if (current.index >= 1 && prev && Math.abs(prev.distanceMoved) > 0.1 &&
                Math.sign(current.distanceMoved) !== Math.sign(prev.distanceMoved)) {
                var bonusFactor = Math.min(50, Math.abs(current.distanceMoved)) / 50;
                var antiflow = Math.max(Math.min(70, Math.abs(prev.distanceMoved)) / 70, 0.38);
                addition += 21 / Math.sqrt(prev.strainTime + 16) * bonusFactor * antiflow *
                    Math.max(1 - Math.pow(weighted / 1000, 3), 0);
            }
            addition += 12.5 * Math.min(Math.abs(current.distanceMoved), 82) / (41 * 6) / sqrtStrain;
        }

        var linearCount = 0;
        for (var k = 0; k < Math.min(current.index, 10); k++) {
            var prevObj = dhos[current.index - k - 1];
            if (!prevObj) break;
            if (Math.sign(current.distanceMoved) !== Math.sign(prevObj.distanceMoved) ||
                current.distanceMoved === 0 || prevObj.distanceMoved === 0) break;
            var currentSpacing = Math.abs(current.distanceMoved / current.strainTime);
            var prevSpacing = Math.abs(prevObj.distanceMoved / prevObj.strainTime);
            var relative = Math.abs(currentSpacing / prevSpacing - 1);
            if (relative > 0.05) break;
            linearCount++;
        }
        addition *= Math.pow(0.7, linearCount);

        if (current.lastDistanceToHyperDash <= 20) {
            var edgeBonus = current.lastHyperDash ? 0 : 5.7;
            addition *= 1 + edgeBonus * ((20 - current.lastDistanceToHyperDash) / 20) *
                Math.pow(Math.min(current.strainTime, 265) / 265, 1.5);
        }

        if (current.index >= 2 && prev && prevPrev &&
            Math.abs(current.exactDistance) <= 82 &&
            current.exactDistance === -prev.exactDistance && prev.exactDistance === -prevPrev.exactDistance &&
            current.strainTime === prev.strainTime && prev.strainTime === prevPrev.strainTime) {
            addition = 0;
        }
        return addition / weighted;
    }

    // Movement 技能：StrainDecaySkill，Section 750，DecayWeight .94，StrainDecayBase .2
    var currentStrain = 0, currentPeak = 0, sectionEnd = 0, peaks = [];
    for (var n = 0; n < dhos.length; n++) {
        var dho = dhos[n];
        if (dho.index === 0) sectionEnd = Math.ceil(dho.start / 750) * 750;
        while (dho.start > sectionEnd) {
            peaks.push(currentPeak);
            var prevDho = dhos[n - 1];
            currentPeak = prevDho ? currentStrain * Math.pow(0.2, (sectionEnd - prevDho.start) / 1000) : 0;
            sectionEnd += 750;
        }
        currentStrain *= Math.pow(0.2, dho.delta / 1000);
        currentStrain += movementValue(dho);
        currentPeak = Math.max(currentPeak, currentStrain);
    }
    peaks.push(currentPeak);

    var positive = peaks.filter(function (p) { return p > 0; });
    positive.sort(function (a, b) { return b - a; });
    var difficulty = 0, weight = 1;
    for (var q = 0; q < positive.length; q++) {
        difficulty += positive[q] * weight;
        weight *= 0.94;
    }
    return Math.sqrt(difficulty) * 4.59;
}
