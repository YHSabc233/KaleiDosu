/* osu!mania 星级：移植自 ppy/osu ManiaDifficultyCalculator (Version 20241007)
   https://github.com/ppy/osu  MIT Licence。无 mod、clockRate = 1。 */
function maniaStarRating(objects, totalColumns) {
    if (!objects || objects.length < 2 || totalColumns < 1) return 0;

    var SECTION = 400, DECAY_WEIGHT = 0.9;
    var individual = new Array(totalColumns);
    for (var c = 0; c < totalColumns; c++) individual[c] = 0;
    var highestIndividual = 0, overall = 1, currentStrain = 0;
    var currentPeak = 0, sectionEnd = 0, peaks = [];

    function decay(value, ms, base) { return value * Math.pow(base, ms / 1000); }
    function bigger(a, b) { return a - 1 > b; }   // Precision.DefinitelyBigger(a, b, 1)

    // 复用 ppy 的 DifficultyHitObject 序列：跳过第一个物件，逐个记录同列上一个物件
    var dhos = [], perColumnLast = new Array(totalColumns), prevArray = new Array(totalColumns);
    for (var k = 0; k < totalColumns; k++) { perColumnLast[k] = null; prevArray[k] = null; }

    for (var i = 1; i < objects.length; i++) {
        var o = objects[i], prevNote = objects[i - 1];
        var prevCol = perColumnLast[o.column];
        var dho = {
            index: i - 1,
            start: o.timeMs,
            end: o.endTime,
            delta: o.timeMs - prevNote.timeMs,
            column: o.column,
            columnStrainTime: prevCol === null ? o.timeMs : o.timeMs - prevCol.timeMs,
            prev: null,
            prevByColumn: prevArray.slice()
        };
        var prevDho = dhos.length ? dhos[dhos.length - 1] : null;
        if (prevDho) {
            dho.prev = prevDho;
            dho.prevByColumn[prevDho.column] = prevDho;
        }
        prevArray = dho.prevByColumn;
        perColumnLast[o.column] = o;
        dhos.push(dho);
    }

    function individualStrainOf(dho) {
        var holdFactor = 1;
        for (var j = 0; j < dho.prevByColumn.length; j++) {
            var p = dho.prevByColumn[j];
            if (!p) continue;
            if (bigger(p.end, dho.end) && bigger(dho.start, p.start)) { holdFactor = 1.25; break; }
        }
        return 2 * holdFactor;
    }

    function overallStrainOf(dho) {
        var closestEnd = Math.abs(dho.end - dho.start);
        var isOverlapping = false, holdFactor = 1, holdAddition = 0;
        for (var j = 0; j < dho.prevByColumn.length; j++) {
            var p = dho.prevByColumn[j];
            if (!p) continue;
            isOverlapping = isOverlapping ||
                (bigger(p.end, dho.start) && bigger(dho.end, p.end) && bigger(dho.start, p.start));
            if (bigger(p.end, dho.end) && bigger(dho.start, p.start)) holdFactor = 1.25;
            closestEnd = Math.min(closestEnd, Math.abs(dho.end - p.end));
        }
        if (isOverlapping) {
            // DiffUtils.Logistic(x, midpointOffset: 30, multiplier: 0.27)
            holdAddition = 1 / (1 + Math.exp(0.27 * (30 - closestEnd)));
        }
        return (1 + holdAddition) * holdFactor;
    }

    function initialStrain(time, dho) {
        var dt = time - (dho.prev ? dho.prev.start : dho.start);
        return decay(highestIndividual, dt, 0.125) + decay(overall, dt, 0.30);
    }

    for (var n = 0; n < dhos.length; n++) {
        var cur = dhos[n];
        if (cur.index === 0) sectionEnd = Math.ceil(cur.start / SECTION) * SECTION;

        while (cur.start > sectionEnd) {
            peaks.push(currentPeak);
            currentPeak = initialStrain(sectionEnd, cur);
            sectionEnd += SECTION;
        }

        individual[cur.column] = decay(individual[cur.column], cur.columnStrainTime, 0.125);
        individual[cur.column] += individualStrainOf(cur);

        if (cur.delta <= 1) highestIndividual = Math.max(highestIndividual, individual[cur.column]);
        else highestIndividual = individual[cur.column];

        overall = decay(overall, cur.delta, 0.30) + overallStrainOf(cur);

        // Mania 的 StrainDecayBase 是 1，所以 CurrentStrain 不随 DeltaTime 衰减
        currentStrain += highestIndividual + overall - currentStrain;
        currentPeak = Math.max(currentStrain, currentPeak);
    }
    peaks.push(currentPeak);

    var positive = peaks.filter(function (p) { return p > 0; });
    positive.sort(function (a, b) { return b - a; });
    var difficulty = 0, weight = 1;
    for (var q = 0; q < positive.length; q++) {
        difficulty += positive[q] * weight;
        weight *= DECAY_WEIGHT;
    }
    return difficulty * 0.018;
}
