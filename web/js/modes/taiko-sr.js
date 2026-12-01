/* osu!taiko 星级：移植自 ppy/osu TaikoDifficultyCalculator (Version 20260706) 及 Colour/Rhythm 预处理、5 个技能。
   https://github.com/ppy/osu  MIT Licence。无 mod、clockRate = 1、非 convert。 */
var TAIKO_SR_SECTION = 400;
function taikoDifficultyRange(v, min, mid, max) {
    if (v > 5) return mid + (max - mid) * (v - 5) / 5;
    if (v < 5) return mid + (mid - min) * (v - 5) / 5;
    return mid;
}
var TAIKO_SR_WEIGHT = 0.9;

function taikoSrLogistic(x, midpointOffset, multiplier, maxValue) {
    if (maxValue === undefined) maxValue = 1;
    return maxValue / (1 + Math.exp(multiplier * (midpointOffset - x)));
}
function taikoSrReverseLerp(x, start, end) {
    return Math.max(0, Math.min(1, (x - start) / (end - start)));
}
function taikoSrNorm(p) {
    var sum = 0;
    for (var i = 1; i < arguments.length; i++) sum += Math.pow(Math.max(0, arguments[i]), p);
    return Math.pow(sum, 1 / p);
}
function taikoSrTimeAt(map, ms) {
    var beat = 500, sv = 1;
    for (var i = 0; i < (map.timingPoints || []).length; i++) {
        var tp = map.timingPoints[i];
        if (tp.time <= ms) beat = tp.beatLength; else break;
    }
    for (var j = 0; j < (map.svChanges || []).length; j++) {
        var sc = map.svChanges[j];
        if (sc.time <= ms) sv = sc.multiplier; else break;
    }
    return { beat: beat, sv: sv };
}

function taikoStarRating(map) {
    var objs = map.hitObjects || [];
    if (objs.length < 3) return 0;

    var od = map.difficulty && Number.isFinite(map.difficulty.OverallDifficulty) ? map.difficulty.OverallDifficulty : 5;
    var greatRaw = Math.floor(taikoDifficultyRange(od, 50, 35, 20)) - 0.5;
    var hitWindowGreat = 2 * greatRaw;

    // ---------- TaikoDifficultyHitObject ----------
    var dhos = [];
    var centre = [], rim = [], notes = [];
    for (var i = 2; i < objs.length; i++) {
        var o = objs[i], prev = objs[i - 1];
        var isRoll = o.kind === 'drumroll' || o.kind === 'swell';
        var isRim = o.kind === 'kat' || o.kind === 'bigKat';
        var isBig = o.kind === 'bigDon' || o.kind === 'bigKat';
        var tp = taikoSrTimeAt(map, o.timeMs);
        var globalSV = Number.isFinite(map.sliderMultiplier) ? map.sliderMultiplier : 1.4;
        var dho = {
            index: dhos.length, start: o.timeMs, end: o.endTime || o.timeMs,
            delta: o.timeMs - prev.timeMs, isHit: !isRoll, rim: isRim, big: isBig,
            effectiveBPM: (60000 / tp.beat) * tp.sv * globalSV,
            hitWindowGreat: hitWindowGreat,
            rhythm: {}, colour: {},
            prev: null, monoIndex: -1, noteIndex: -1,
            prevMonoList: null, monoList: null, noteList: null, noteIndex: 0
        };
        if (!isRoll) {
            dho.monoList = isRim ? rim : centre;
            dho.monoIndex = dho.monoList.length;
            dho.monoList.push(dho);
            dho.noteIndex = notes.length;
            dho.noteList = notes;
            notes.push(dho);
        } else {
            dho.noteList = notes;
        }
        dho.prev = dhos.length ? dhos[dhos.length - 1] : null;
        dhos.push(dho);
    }
    function previousNote(dho, back) {
        var idx = dho.isHit ? dho.noteIndex : 0;   // 非 Hit 的 NoteIndex 保持默认 0
        var n = idx - (back + 1);
        return n >= 0 && n < notes.length ? notes[n] : null;
    }
    function previousMono(dho, back) {
        if (!dho.monoList || dho.monoIndex < 0) return null;
        var n = dho.monoIndex - (back + 1);
        return n >= 0 && n < dho.monoList.length ? dho.monoList[n] : null;
    }

    // ---------- 颜色编码 ----------
    var monoStreaks = [], currentStreak = null;
    for (var a = 0; a < dhos.length; a++) {
        var cur = dhos[a], pn = previousNote(cur, 0);
        var curRim = cur.isHit ? cur.rim : null;
        var prevRim = pn && pn.isHit ? pn.rim : null;
        if (!currentStreak || !pn || curRim !== prevRim) {
            currentStreak = { hitObjects: [], index: 0, parent: null };
            monoStreaks.push(currentStreak);
        }
        currentStreak.hitObjects.push(cur);
    }
    var alternating = [], currentAlt = null;
    for (var b = 0; b < monoStreaks.length; b++) {
        if (!currentAlt || monoStreaks[b].hitObjects.length !== monoStreaks[b - 1].hitObjects.length) {
            currentAlt = { monoStreaks: [], index: 0, parent: null };
            alternating.push(currentAlt);
        }
        currentAlt.monoStreaks.push(monoStreaks[b]);
        monoStreaks[b].parent = currentAlt;
    }
    for (var c = 0; c < alternating.length; c++) {
        for (var d = 0; d < alternating[c].monoStreaks.length; d++) {
            alternating[c].monoStreaks[d].index = d;
        }
    }

    function altFirst(alt) { return alt.monoStreaks[0].hitObjects[0]; }
    function altLast(alt) { var m = alt.monoStreaks[alt.monoStreaks.length - 1]; return m.hitObjects[m.hitObjects.length - 1]; }
    function altIsRepetition(a1, a2) {
        return a1.monoStreaks[0].hitObjects.length === a2.monoStreaks[0].hitObjects.length &&
            a1.monoStreaks.length === a2.monoStreaks.length;
    }

    var patterns = [];
    for (var e = 0; e < alternating.length; e++) {
        var pattern = { alternating: [], prev: patterns.length ? patterns[patterns.length - 1] : null, repetitionInterval: 17 };
        var coupled = e < alternating.length - 2 && altIsRepetition(alternating[e], alternating[e + 2]);
        if (!coupled) {
            pattern.alternating.push(alternating[e]);
        } else {
            while (coupled) {
                pattern.alternating.push(alternating[e]);
                e++;
                coupled = e < alternating.length - 2 && altIsRepetition(alternating[e], alternating[e + 2]);
            }
            pattern.alternating.push(alternating[e]);
            pattern.alternating.push(alternating[e + 1]);
            e++;
        }
        patterns.push(pattern);
    }
    function patternIsRepetition(p1, p2) {
        if (p1.alternating.length !== p2.alternating.length) return false;
        for (var k = 0; k < Math.min(p1.alternating.length, 2); k++) {
            if (p1.alternating[k].monoStreaks[0].hitObjects.length !== p2.alternating[k].monoStreaks[0].hitObjects.length) return false;
        }
        return true;
    }
    for (var f = 0; f < patterns.length; f++) {
        if (!patterns[f].prev) { patterns[f].repetitionInterval = 17; continue; }
        var other = patterns[f].prev, interval = 1, found = false;
        while (interval < 16 && other) {
            if (patternIsRepetition(other, patterns[f])) { patterns[f].repetitionInterval = Math.min(interval, 16); found = true; break; }
            other = other.prev; interval++;
        }
        if (!found) patterns[f].repetitionInterval = 17;
    }
    // 分配 colourData 层级
    for (var g = 0; g < patterns.length; g++) {
        for (var h = 0; h < patterns[g].alternating.length; h++) {
            var alt = patterns[g].alternating[h];
            alt.index = h; alt.parent = patterns[g];
            for (var m = 0; m < alt.monoStreaks.length; m++) {
                var streak = alt.monoStreaks[m];
                streak.parent = alt; streak.index = m;
                for (var n = 0; n < streak.hitObjects.length; n++) {
                    streak.hitObjects[n].colour.mono = streak;
                    streak.hitObjects[n].colour.alt = alt;
                    streak.hitObjects[n].colour.pattern = patterns[g];
                }
            }
        }
    }
    function streakFirst(s) { return s.hitObjects[0]; }
    function streakLast(s) { return s.hitObjects[s.hitObjects.length - 1]; }
    function previousColourChange(dho) {
        var ms = dho.colour.mono;
        if (!ms) return null;
        return previousNote(ms.hitObjects[0], 0);
    }
    function nextColourChange(dho) {
        var ms = dho.colour.mono;
        if (!ms) return null;
        var last = ms.hitObjects[ms.hitObjects.length - 1];
        var idx = last.noteIndex + 1;
        return idx < notes.length ? notes[idx] : null;
    }

    // ---------- 节奏分组（只用 note） ----------
    var MARGIN = 5;
    function almostEqual(a, b, margin) { return Math.abs(a - b) <= margin; }
    function groupByInterval(list, getInterval) {
        var groups = [], i = 0;
        while (i < list.length) {
            var grouped = [list[i]]; i++;
            var changed = false;
            for (; i < list.length - 1; i++) {
                if (!almostEqual(getInterval(list[i]), getInterval(list[i + 1]), MARGIN)) {
                    if (getInterval(list[i + 1]) > getInterval(list[i]) + MARGIN) { grouped.push(list[i]); i++; }
                    changed = true;
                    break;
                }
                grouped.push(list[i]);
            }
            if (!changed && list.length > 2 && i < list.length &&
                almostEqual(getInterval(list[list.length - 1]), getInterval(list[list.length - 2]), MARGIN)) {
                grouped.push(list[i]); i++;
            }
            groups.push(grouped);
        }
        return groups;
    }

    function normaliseDeltaTimes(list) {
        var uniq = [];
        for (var i = 0; i < list.length; i++) if (uniq.indexOf(list[i].delta) < 0) uniq.push(list[i].delta);
        uniq.sort(function (x, y) { return x - y; });
        var sets = [], curSet = null;
        uniq.forEach(function (v) {
            if (curSet && Math.abs(v - curSet[0]) <= MARGIN) { curSet.push(v); return; }
            curSet = [v]; sets.push(curSet);
        });
        var medians = {};
        sets.forEach(function (set) {
            var mid = Math.floor(set.length / 2);
            var med = set.length % 2 ? set[mid] : (set[mid - 1] + set[mid]) / 2;
            set.forEach(function (v) { medians[v] = med; });
        });
        return list.map(function (h) { return medians[h.delta] !== undefined ? medians[h.delta] : h.delta; });
    }

    var rhythmGroups = [];
    var rawRhythmGroups = groupByInterval(notes, function (h) { return h.delta; });
    rawRhythmGroups.forEach(function (group, gi) {
        var prevGroup = gi > 0 ? rhythmGroups[gi - 1] : null;
        var normalised = normaliseDeltaTimes(group);
        var deltas = normalised.slice(1);
        var modal = deltas.length ? Math.round(deltas[0]) : 0;
        var interval = null;
        if (deltas.length) {
            interval = (prevGroup && prevGroup.hitObjectInterval !== null && Math.abs(modal - prevGroup.hitObjectInterval) <= MARGIN)
                ? prevGroup.hitObjectInterval : modal;
        }
        var intervalRatio = (prevGroup && prevGroup.hitObjectInterval !== null && interval !== null)
            ? interval / prevGroup.hitObjectInterval : 1;
        var start = group[0].start;
        var gapInterval = Infinity;
        if (prevGroup) gapInterval = Math.abs(start - prevGroup.startTime) <= MARGIN ? 0 : start - prevGroup.startTime;
        rhythmGroups.push({
            hitObjects: group, prev: prevGroup, startTime: start,
            duration: group[group.length - 1].start - group[0].start,
            hitObjectInterval: interval, hitObjectIntervalRatio: intervalRatio,
            interval: prevGroup ? gapInterval : Infinity
        });
        group.forEach(function (h) { h.rhythm.sameRhythm = rhythmGroups[gi]; });
    });

    var patternGroups = [];
    var rawPatternGroups = groupByInterval(rhythmGroups, function (g) { return g.interval; });
    rawPatternGroups.forEach(function (groups, gi) {
        var prev = gi > 0 ? patternGroups[gi - 1] : null;
        var groupInterval = groups.length > 1 ? groups[1].interval : groups[0].interval;
        var intervalRatio = prev ? groupInterval / prev.groupInterval : 1;
        patternGroups.push({ groups: groups, prev: prev, groupInterval: groupInterval, intervalRatio: intervalRatio });
        groups.forEach(function (grp) { grp.hitObjects.forEach(function (h) { h.rhythm.samePattern = patternGroups[gi]; }); });
    });

    // ---------- 评估器 ----------
    function rhythmRatioOf(dho) {
        if (!dho.prev) return 1;
        var actual = dho.delta / dho.prev.delta;
        var ratios = [1, 2, 1 / 2, 3, 1 / 3, 3 / 2, 2 / 3, 5 / 4, 4 / 5];
        var best = ratios[0];
        for (var i = 1; i < ratios.length; i++) if (Math.abs(ratios[i] - actual) < Math.abs(best - actual)) best = ratios[i];
        return best;
    }
    dhos.forEach(function (h) { h.rhythm.ratio = rhythmRatioOf(h); });

    function ratioDifficulty(ratio, terms) {
        terms = terms || 8;
        if (!Number.isFinite(ratio) || ratio === 0) ratio = 0;
        var diff = 0;
        for (var i = 1; i <= terms; i++) diff += -1 * Math.pow(Math.cos(i * Math.PI * ratio), 4);
        diff += terms / (1 + ratio);
        diff += Math.exp(Math.E * -(Math.pow(ratio - 1, 2) / Math.pow(0.5, 2)));
        diff -= Math.exp(Math.E * -(Math.pow(ratio - 1, 2) / Math.pow(0.3, 2)));
        return Math.max(diff, 0) / Math.sqrt(8);
    }
    function repeatedIntervalPenalty(group, hitWindow) {
        function sameInterval(startObject, count) {
            var intervals = [], cur = startObject;
            for (var i = 0; i < count && cur; i++) { intervals.push(cur.hitObjectInterval); cur = cur.prev; }
            intervals = intervals.filter(function (v) { return v !== null && v !== undefined; });
            if (intervals.length < count) return 1;
            for (var a = 0; a < intervals.length; a++) for (var b = a + 1; b < intervals.length; b++) {
                if (Math.abs(1 - intervals[a] / intervals[b]) <= 0.1) return 0.8;
            }
            return 1;
        }
        var longPenalty = sameInterval(group, 3);
        var shortPenalty = group.hitObjects.length < 6 ? sameInterval(group, 4) : 1;
        var durationPenalty = Math.max(1 - group.duration * 2 / hitWindow, 0.5);
        return Math.min(longPenalty, shortPenalty) * durationPenalty;
    }
    function longGapPenalty(prev) {
        if (!prev) return 1;
        var gapInterval = prev.hitObjects[0].delta;
        var rhythmInterval = prev.hitObjectInterval !== null ? prev.hitObjectInterval : gapInterval;
        var gapRatio = gapInterval / Math.max(rhythmInterval, 1);
        var gapFactor = taikoSrLogistic(gapRatio, 1.75, 20);
        var lengthFactor = taikoSrReverseLerp(prev.hitObjects.length, 8, 2);
        return 1 - 0.75 * gapFactor * lengthFactor;
    }
    function rhythmValue(dho) {
        if (!dho.isHit) return 0;
        var rhythm = dho.rhythm, sameRhythm = 0, samePattern = 0, intervalPenalty = 0, gapPenalty = 0;
        var hw = dho.hitWindowGreat;
        if (rhythm.sameRhythm && rhythm.sameRhythm.hitObjects[0] === dho) {
            var group = rhythm.sameRhythm;
            var intervalDiff = ratioDifficulty(group.hitObjectIntervalRatio);
            intervalDiff *= repeatedIntervalPenalty(group, hw);
            var prevInterval = group.prev ? group.prev.hitObjectInterval : null;
            if (prevInterval !== null && group.hitObjects.length > 1) {
                var expected = prevInterval * group.hitObjects.length;
                var difference = group.duration - expected;
                if (difference > 0) intervalDiff *= taikoSrLogistic(difference / hw, 0.35, 2);
            }
            intervalDiff *= taikoSrLogistic(group.duration / hw, 0.3, 2);
            sameRhythm = 10 * Math.pow(intervalDiff, 0.75);
            intervalPenalty = repeatedIntervalPenalty(group, hw);
            gapPenalty = longGapPenalty(group.prev);
        }
        if (rhythm.samePattern && rhythm.samePattern.groups[0].hitObjects[0] === dho) {
            samePattern = 1.15 * ratioDifficulty(rhythm.samePattern.intervalRatio);
        }
        return Math.max(sameRhythm, samePattern) * intervalPenalty * gapPenalty;
    }
    function colourValue(dho) {
        var cd = dho.colour, diff = 0;
        function patternDifficulty(p) { return 2 * (1 - taikoSrLogistic(p.repetitionInterval * Math.E, 2 * Math.E, 1)); }
        function altDifficulty(alt) { return taikoSrLogistic(alt.index * Math.E, 2 * Math.E, 1) * patternDifficulty(alt.parent); }
        function monoDifficulty(ms) { return taikoSrLogistic(ms.index * Math.E, 2 * Math.E, 1) * altDifficulty(ms.parent) * 0.5; }
        if (cd.mono && cd.mono.hitObjects[0] === dho) diff += monoDifficulty(cd.mono);
        if (cd.alt && altFirst(cd.alt) === dho) diff += altDifficulty(cd.alt);
        if (cd.pattern && cd.pattern.alternating[0] && altFirst(cd.pattern.alternating[0]) === dho) diff += patternDifficulty(cd.pattern);

        // consistency ratio penalty
        var consistent = 0, totalRatio = 0, recent = [], cur = dho;
        var prevH = dho.index >= 2 ? dhos[dho.index - 2] : null;
        for (var i = 0; i < 64; i++) {
            if (!prevH || cur.index <= 1) break;
            var curRatio = cur.rhythm.ratio, prevRatio = prevH.rhythm.ratio;
            recent.push(curRatio);
            if (Math.abs(1 - curRatio / prevRatio) <= 0.01) { consistent++; totalRatio += curRatio; break; }
            cur = prevH;   // 源码没有更新 previousHitObject，保持一致
        }
        var penalty;
        if (consistent > 0) penalty = 1 - totalRatio / (consistent + 1) * 0.8;
        else if (recent.length <= 1) penalty = 1;
        else {
            var avg = recent.reduce(function (s, v) { return s + v; }, 0) / recent.length;
            var maxDev = Math.max.apply(null, recent.map(function (r) { return Math.abs(r - avg); }));
            penalty = 0.7 + 0.3 * (function (x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); })(maxDev);
        }
        return diff * penalty;
    }
    function staminaValue(dho) {
        if (!dho.isHit) return 0;
        var base = 0.5;
        var prev = dho.index >= 2 ? dhos[dho.index - 2] : null;
        if (!prev) return base;
        var available = (function () {
            var pc = previousColourChange(dho), nc = nextColourChange(dho);
            if (pc && dho.start - pc.start < 300) return 2;
            if (nc && nc.start - dho.start < 300) return 2;
            return 8;
        })();
        var prevMono = previousMono(dho, available - 1);
        if (prevMono) base += 20 / Math.max(dho.start - prevMono.start, 1) + 0.5 * 20 / Math.max(dho.start - prev.start, 1);
        return base;
    }
    function readingValue(dho) {
        if (!dho.isHit) return 0;
        var bpm = Math.max(1, dho.effectiveBPM);
        var mid = 0.5 * taikoSrLogistic(bpm, 420, 1 / 12);
        var expectedDelta = 21000 / bpm;
        var density = expectedDelta / Math.max(1, dho.delta);
        var densityPenalty = taikoSrLogistic(density, 0.925, 15);
        var high = (1 - 0.33 * densityPenalty) * taikoSrLogistic(bpm, 560 + 8 * densityPenalty, (1 + 0.5 * densityPenalty) / 16);
        return mid + high;
    }

    // ---------- 技能 ----------
    function makeDecaySkill(decayBase, multiplier, valueFn) {
        var state = { current: 0, peaks: [], peak: 0, sectionEnd: 0, objects: [] };
        return {
            state: state,
            process: function (dho) {
                if (dho.index === 0) state.sectionEnd = Math.ceil(dho.start / TAIKO_SR_SECTION) * TAIKO_SR_SECTION;
                while (dho.start > state.sectionEnd) {
                    state.peaks.push(state.peak);
                    var p = dho.prev;
                    state.peak = p ? state.current * Math.pow(decayBase, (state.sectionEnd - p.start) / 1000) : 0;
                    state.sectionEnd += TAIKO_SR_SECTION;
                }
                state.current *= Math.pow(decayBase, dho.delta / 1000);
                state.current += valueFn(dho) * multiplier;
                state.peak = Math.max(state.peak, state.current);
                state.objects.push(state.current);
                return state.current;
            }
        };
    }
    function makeStamina(single) {
        var state = { current: 0, peaks: [], peak: 0, sectionEnd: 0, objects: [] };
        return {
            state: state,
            process: function (dho) {
                if (dho.index === 0) state.sectionEnd = Math.ceil(dho.start / TAIKO_SR_SECTION) * TAIKO_SR_SECTION;
                while (dho.start > state.sectionEnd) {
                    state.peaks.push(state.peak);
                    var p = dho.prev;
                    state.peak = (!single && p) ? state.current * Math.pow(0.4, (state.sectionEnd - p.start) / 1000) : 0;
                    state.sectionEnd += TAIKO_SR_SECTION;
                }
                state.current *= Math.pow(0.4, dho.delta / 1000);
                var val = staminaValue(dho) * 1.1;
                if (dho.index < 3000) { makeStamina.valSum = (makeStamina.valSum || 0) + staminaValue(dho); makeStamina.valN = (makeStamina.valN || 0) + 1; }
                var index = dho.colour.mono ? dho.colour.mono.hitObjects.indexOf(dho) : 0;
                if (!single) val *= 1 + 0.5 * taikoSrReverseLerp(index, 5, 20);
                state.current += val;
                var out = single ? (state.current / (1 + Math.exp(-(index - 10) / 2))) : state.current;
                state.peak = Math.max(state.peak, out);
                state.objects.push(out);
                return out;
            }
        };
    }

    var rhythmSkill = makeDecaySkill(0.4, 1, function (dho) {
        var diff = rhythmValue(dho);
        return diff * taikoSrLogistic(staminaValue(dho) - 0.5, 1 / 15, 50);
    });
    var readingSkill = (function () {
        var st = { base: 0, own: 0, peaks: [], peak: 0, sectionEnd: 0, objects: [] };
        return {
            state: st,
            process: function (dho) {
                if (dho.index === 0) st.sectionEnd = Math.ceil(dho.start / TAIKO_SR_SECTION) * TAIKO_SR_SECTION;
                while (dho.start > st.sectionEnd) {
                    st.peaks.push(st.peak);
                    var p = dho.prev;
                    st.peak = p ? st.base * Math.pow(0.4, (st.sectionEnd - p.start) / 1000) : 0;
                    st.sectionEnd += TAIKO_SR_SECTION;
                }
                st.base *= Math.pow(0.4, dho.delta / 1000);
                var index = dho.colour.mono ? dho.colour.mono.hitObjects.indexOf(dho) : 0;
                st.own *= taikoSrLogistic(index, 4, -1 / 25, 0.5) + 0.5;
                st.own *= 0.4;
                st.own += readingValue(dho) * 1;
                st.base += st.own;
                st.peak = Math.max(st.peak, st.base);
                st.objects.push(st.base);
            }
        };
    })();
    var colourSkill = makeDecaySkill(0.8, 0.12, colourValue);
    var staminaSkill = makeStamina(false);
    var monoStaminaSkill = makeStamina(true);

    dhos.forEach(function (dho) {
        rhythmSkill.process(dho);
        readingSkill.process(dho);
        colourSkill.process(dho);
        staminaSkill.process(dho);
        monoStaminaSkill.process(dho);
    });
    function finalise(state) {
        var peaks = state.peaks.concat([state.peak]).filter(function (p) { return p > 0; }).sort(function (a, b) { return b - a; });
        var diff = 0, w = 1;
        for (var i = 0; i < peaks.length; i++) { diff += peaks[i] * w; w *= 0.9; }
        return diff;
    }
    var rhythmDiff = finalise(rhythmSkill.state);
    var readingDiff = finalise(readingSkill.state);
    var colourDiff = finalise(colourSkill.state);
    var staminaDiff = finalise(staminaSkill.state);
    var monoDiff = finalise(monoStaminaSkill.state);

    var dm = 0.084375;
    var rhythmSkillValue = rhythmDiff * (0.770 * dm);
    var readingSkillValue = readingDiff * (0.100 * dm);
    var colourSkillValue = colourDiff * (0.375 * dm);
    var staminaSkillValue = staminaDiff * (0.445 * dm);
    var monoSkillValue = monoDiff * (0.445 * dm);
    var monoFactor = staminaSkillValue === 0 ? 1 : Math.pow(monoSkillValue / staminaSkillValue, 5);
    var patternMultiplier = Math.pow(staminaSkillValue * colourSkillValue, 0.10);

    var topWeighted = (function () {
        var objects = staminaSkill.state.objects;
        if (!objects.length) return 0;
        var consistentTop = staminaDiff * 0.1;
        if (!consistentTop) return objects.length;
        return objects.reduce(function (s, v) { return s + taikoSrLogistic(v / consistentTop, 0.88, 10, 1.1); }, 0);
    })();
    var strainLengthBonus = 1 + 0.15 * taikoSrReverseLerp(topWeighted, 1000, 1555);

    function withCurrent(skill) { return skill.state.peaks.concat([skill.state.peak]); }
    var rhythmPeaks = withCurrent(rhythmSkill);
    var readingPeaks = withCurrent(readingSkill);
    var colourPeaks = withCurrent(colourSkill);
    var staminaPeaks = withCurrent(staminaSkill);
    var peaksCount = Math.min(rhythmPeaks.length, readingPeaks.length, colourPeaks.length, staminaPeaks.length);
    var combined = [];
    for (var s = 0; s < peaksCount; s++) {
        var rhythmPeak = rhythmPeaks[s] * (0.770 * dm) * patternMultiplier;
        var readingPeak = readingPeaks[s] * (0.100 * dm);
        var colourPeak = colourPeaks[s] * (0.375 * dm);
        var staminaPeak = staminaPeaks[s] * (0.445 * dm) * strainLengthBonus;
        var peak = taikoSrNorm(2, taikoSrNorm(1.5, colourPeak, staminaPeak), rhythmPeak, readingPeak);
        if (peak > 0) combined.push(peak);
    }
    combined.sort(function (a, b) { return b - a; });
    var difficulty = 0, weight = 1;
    for (var t = 0; t < combined.length; t++) { difficulty += combined[t] * weight; weight *= 0.9; }
    var dbgStreaks = monoStreaks.map(function (ms) { return ms.hitObjects.length; });
    var dbgAvail2 = 0, dbgHits = 0;
    dhos.forEach(function (h) {
        if (!h.isHit) return;
        dbgHits++;
        var pc = previousColourChange(h), nc = nextColourChange(h);
        if ((pc && h.start - pc.start < 300) || (nc && nc.start - h.start < 300)) dbgAvail2++;
    });
    var dbgObjs = staminaSkill.state.objects;
    var dbgAvg = dbgObjs.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, dbgObjs.length);
    taikoStarRating.last = { avgVal: makeStamina.valSum / makeStamina.valN, avgStrain: dbgAvg, maxStrain: Math.max.apply(null, dbgObjs), topWeighted: topWeighted, strainBonus: strainLengthBonus, avgMono: dbgStreaks.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, dbgStreaks.length), monoStreaks: dbgStreaks.length, avail2Ratio: dbgAvail2 / Math.max(1, dbgHits),
        rhythmDiff: rhythmDiff, readingDiff: readingDiff, colourDiff: colourDiff, staminaDiff: staminaDiff, patternMultiplier: patternMultiplier, strainLengthBonus: strainLengthBonus, combined: difficulty, peaks: combined.length, bpm: dhos[0] && dhos[0].effectiveBPM };
    var sr = difficulty * 1.4;
    if (sr <= 0) return 0;
    return 10.43 * Math.log(sr / 8 + 1);
}
