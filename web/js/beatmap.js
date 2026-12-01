/* 谱面：滑条曲线、难度计算、.osu 解析、加载与状态 */
        // ================== 滑条曲线（L / P / B / C） ==================
        function arcLengthOf(p) {
            let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i].x - p[i-1].x, p[i].y - p[i-1].y);
            return s;
        }
// 按弧长等距重采样
        function resamplePath(p, n) {
            const total = arcLengthOf(p);
            if (total < 1 || p.length < 2) return [p[0], { x: p[0].x + 1, y: p[0].y }];
            const out = [p[0]]; let seg = 1, acc = 0;
            for (let k = 1; k < n; k++) {
                const target = total * k / n;
                while (seg < p.length) {
                    const d = Math.hypot(p[seg].x - p[seg-1].x, p[seg].y - p[seg-1].y);
                    if (acc + d >= target) {
                        const f = d ? (target - acc) / d : 0;
                        out.push({ x: p[seg-1].x + (p[seg].x - p[seg-1].x) * f, y: p[seg-1].y + (p[seg].y - p[seg-1].y) * f });
                        break;
                    }
                    acc += d; seg++;
                }
            }
            out.push(p[p.length - 1]);
            return out;
        }
        // de Casteljau：任意阶贝塞尔求值
        function bezierAt(pts, t) {
            const a = pts.map(p => ({ x: p.x, y: p.y }));
            for (let k = 1; k < a.length; k++)
                for (let i = 0; i < a.length - k; i++) {
                    a[i].x += (a[i+1].x - a[i].x) * t; a[i].y += (a[i+1].y - a[i].y) * t;
                }
            return a[0];
        }
        // osu! B 型：重复控制点为分段边界
        function bezierSegments(pts, samples) {
            const segs = []; let cur = [pts[0]];
            for (let i = 1; i < pts.length; i++) {
                cur.push(pts[i]);
                const nx = pts[i+1];
                if (nx && pts[i].x === nx.x && pts[i].y === nx.y) { segs.push(cur); cur = [pts[i]]; i++; }
            }
            if (cur.length > 1) segs.push(cur);
            const out = [], per = Math.max(12, Math.round(samples / Math.max(1, segs.length)));
            for (const s of segs) for (let j = 1; j <= per; j++) out.push(bezierAt(s, j / per));
            return out.length ? out : null;
        }
        function catmullAt(pts, t) {
            const n = pts.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i;
            const p0 = pts[Math.max(0, i-1)], p1 = pts[i], p2 = pts[i+1], p3 = pts[Math.min(n, i+2)];
            const f2 = f * f, f3 = f2 * f;
            const c = (a, b, cc, d) => 0.5 * (2*b + (-a+cc)*f + (2*a-5*b+4*cc-d)*f2 + (-a+3*b-3*cc+d)*f3);
            return { x: c(p0.x, p1.x, p2.x, p3.x), y: c(p0.y, p1.y, p2.y, p3.y) };
        }
        // osu! P 型：三点定圆弧（共线时返回 null 交给上层回退）
        function arcPoints(a, b, c, steps) {
            const d = 2 * (a.x*(b.y-c.y) + b.x*(c.y-a.y) + c.x*(a.y-b.y));
            if (Math.abs(d) < 1e-6) return null;
            const s = p => p.x*p.x + p.y*p.y;
            const ux = (s(a)*(b.y-c.y) + s(b)*(c.y-a.y) + s(c)*(a.y-b.y)) / d;
            const uy = (s(a)*(c.x-b.x) + s(b)*(a.x-c.x) + s(c)*(b.x-a.x)) / d;
            const r = Math.hypot(a.x-ux, a.y-uy);
            const a0 = Math.atan2(a.y-uy, a.x-ux), a1 = Math.atan2(b.y-uy, b.x-ux), a2 = Math.atan2(c.y-uy, c.x-ux);
            const norm = v => (v % (2*Math.PI) + 2*Math.PI) % (2*Math.PI);
            let sweep = norm(a2 - a0);
            if (norm(a1 - a0) > sweep) sweep -= 2 * Math.PI;
            const out = [];
            for (let i = 1; i <= steps; i++) {
                const ang = a0 + sweep * (i / steps);
                out.push({ x: ux + Math.cos(ang)*r, y: uy + Math.sin(ang)*r });
            }
            return out;
        }
        function buildSliderPoints(start, raw) {
            const info = raw.split('|'), type = (info[0] || 'L').toUpperCase();
            const ctrl = [{ x: start.x, y: start.y }];
            for (let i = 1; i < info.length; i++) {
                const p = info[i].split(':');
                if (p.length === 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) && Math.abs(+p[0]) <= OSU_MAX_COORD && Math.abs(+p[1]) <= OSU_MAX_COORD) ctrl.push({ x: +p[0], y: +p[1] });
            }
            if (ctrl.length < 2) return [ctrl[0], { x: ctrl[0].x + 1, y: ctrl[0].y }];
            let approx = 0; for (let i = 1; i < ctrl.length; i++) approx += Math.hypot(ctrl[i].x-ctrl[i-1].x, ctrl[i].y-ctrl[i-1].y);
            const samples = Math.max(24, Math.min(360, Math.round(approx / 3)));
            let dense = null;
            if (type === 'P' && ctrl.length >= 3) dense = arcPoints(ctrl[0], ctrl[1], ctrl[ctrl.length-1], samples);
            if (!dense && type === 'B') dense = bezierSegments(ctrl, samples);
            if (!dense && type !== 'L') {
                dense = []; for (let i = 1; i <= samples; i++) dense.push(catmullAt(ctrl, i / samples));
            }
            if (!dense) { // L：线性插值
                dense = [];
                for (let i = 1; i <= samples; i++) {
                    const t = (i / samples) * (ctrl.length - 1), k = Math.min(ctrl.length - 2, Math.floor(t)), f = t - k;
                    dense.push({ x: ctrl[k].x + (ctrl[k+1].x-ctrl[k].x)*f, y: ctrl[k].y + (ctrl[k+1].y-ctrl[k].y)*f });
                }
            }
            const path = [ctrl[0], ...dense];
            return resamplePath(path, Math.max(24, Math.min(360, Math.round(arcLengthOf(path) / 4))));
        }

        // ================== 难度计算（移植自 ppy/osu，MIT Licence） ==================
        // 源: github.com/ppy/osu  commit 169c0208  OsuDifficultyCalculator.Version = 20260706
        // 移植 Aim(snap/agility/flow) / Speed(+rhythm) / Reading 三条技能线，仅输出 star rating
        const calcStarRating = (() => {
            'use strict';

// ---------- 数学 ----------
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoothstep = (x, s, e) => { x = clamp((x - s) / (e - s), 0, 1); return x * x * (3 - 2 * x); };
const smootherstep = (x, s, e) => { x = clamp((x - s) / (e - s), 0, 1); return x * x * x * (x * (6 * x - 15) + 10); };
const reverseLerp = (x, s, e) => clamp((x - s) / (e - s), 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const logi = (x, mid, mult, max = 1) => max / (1 + Math.exp(mult * (mid - x)));
const logi1 = (e, max = 1) => max / (1 + Math.exp(e));
const norm = (p, ...v) => Math.pow(v.reduce((s, x) => s + Math.pow(x, p), 0), 1 / p);
const bell = x => { x = 0.5 - Math.abs(x - 0.5); x = clamp(x * 2, 0, 1); return x * x * (3 - 2 * x); };
const D2R = d => d * Math.PI / 180;

const NR = 50, ND = 100, MIN_DT = 25, MAX_SLIDER_R = 120, ASSUMED_SLIDER_R = 90;
const TAIL_LENIENCY = 36;

const difficultyRange = (v, min, mid, max) =>
    v > 5 ? mid + (max - mid) * (v - 5) / 5
        : v < 5 ? mid + (min - mid) * (5 - v) / 5
            : mid;

// ---------- 几何 ----------
function pathAt(points, t) {
    const n = points.length - 1;
    if (n <= 0) return { x: points[0].x, y: points[0].y };
    const f = clamp(t, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(f));
    const u = f - i;
    return { x: points[i].x + (points[i + 1].x - points[i].x) * u, y: points[i].y + (points[i + 1].y - points[i].y) * u };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function endPoint(o) {
    if (o.kind === 'slider' && o.points && o.points.length) {
        const p = o.points[o.points.length - 1];
        return { x: p.x, y: p.y };
    }
    return { x: o.x, y: o.y };
}

// ---------- 预处理 ----------
function preprocess(map, clockRate) {
    clockRate = clockRate || 1;
    const H = map.hitObjects;
    const diff = map.difficulty || {};
    const cs = diff.CircleSize ?? 5, od = diff.OverallDifficulty ?? 5, ar = diff.ApproachRate ?? 5;

    const radius = 54.4 - 4.48 * cs;
    // HitWindowGreat = 2 * (floor(win300) - 0.5) / clockRate
    const hitWindowGreat = 2 * (Math.floor(difficultyRange(od, 80, 50, 20)) - 0.5) / clockRate;
    const preemptBase = difficultyRange(ar, 1800, 1200, 450);
    const scale = radius / 64;

    // 滑条时长重算（考虑 SV 继承点与 sliderMultiplier）
    const timing = map.timingPoints || [];
    const svs = map.svChanges || [];
    const sm = map.sliderMultiplier || 1.4;
    for (const o of H) {
        if (o.kind !== 'slider' || !o.points || o.points.length < 2) continue;
        let beatLen = 500, sv = 1;
        for (const tp of timing) { if (tp.time <= o.timeMs) beatLen = tp.beatLength; else break; }
        for (const s of svs) { if (s.time <= o.timeMs) sv = s.multiplier; else break; }
        const velocity = 100 * sm * sv / beatLen;
        o._beatLen = beatLen;
        o._tickRate = diff.SliderTickRate ?? 1;
        o._calcDuration = o.pixelLength / velocity;
        o._calcTotal = o._calcDuration * o.repeat;
        // 写回播放用的时长：解析阶段只算了 sliderMultiplier，没算 SV，
        // 有 SV 加速点的谱面会被拖慢近一倍，压到后面的滑条上。
        o.duration = o._calcDuration;
        o.totalDuration = o._calcTotal;
        o.endTime = o.timeMs + o._calcTotal;
    }

    // Stack（简化版：circle→circle 与 slider→尾 两种判定）
    const stackThreshold = preemptBase * (map.stackLeniency ?? 0.7);
    for (let i = 0; i < H.length; i++) {
        const cur = H[i];
        if (cur._stack) continue;
        let sliderStack = 0;
        for (let j = i - 1; j >= 0; j--) {
            const prev = H[j];
            if (cur.timeMs - prev.timeMs > stackThreshold) break;
            if (dist(endPoint(prev), { x: cur.x, y: cur.y }) < 3) {
                cur._stack = (prev._stack || 0) + 1;
                break;
            } else if (prev.kind === 'slider' && dist(endPoint(prev), endPoint(cur)) < 3) {
                sliderStack++;
                cur._stack = Math.max(cur._stack || 0, sliderStack + (prev._stack || 0));
            }
        }
    }
    const stackPos = o => ({ x: o.x + (o._stack || 0) * -6.4 * scale, y: o.y + (o._stack || 0) * -6.4 * scale });

    // 构造 DifficultyHitObject
    const objs = [];
    const total = H.length;
    for (let i = 1; i < total; i++) {
        const o = H[i], last = H[i - 1];
        const d = {
            base: o, last, index: i - 1, clockRate, radius, hitWindowGreat,
            startTime: o.timeMs / clockRate,
            endTime: (o.endTime ?? o.timeMs) / clockRate,
            deltaTime: (o.timeMs - last.timeMs) / clockRate,
            preempt: preemptBase / clockRate,
            preemptBase,
            stacked: stackPos(o),
            prev: k => { const j = d.index - (k + 1); return j >= 0 ? objs[j] : null; },
            next: k => { const j = d.index + (k + 1); return j < objs.length ? objs[j] : null; },
            jumpDistance: 0, lazyJumpDistance: 0, minimumJumpDistance: 0, minimumJumpTime: 0,
            travelDistance: 0, travelTime: 0,
            lazyEndPosition: null, lazyTravelDistance: 0, lazyTravelTime: 0,
            angle: null, vectorAngle: null
        };
        d.adjustedDeltaTime = Math.max(d.deltaTime, MIN_DT);
        const p = d.prev(0);
        d.lastObjectEndDeltaTime = p ? Math.max(d.startTime - p.endTime, MIN_DT) : d.adjustedDeltaTime;
        d.smallCircleBonus = Math.max(1, 1 + (30 - radius) / 70);
        d.overallDifficulty = (79.5 - hitWindowGreat / 2) / 6;
        objs.push(d);
    }

    // 逐对象算滑条光标路径与距离（顺序依赖前一个对象）
    for (const d of objs) {
        computeSliderCursor(d, clockRate, preemptBase);
        setDistances(d);
    }

    return { objs, radius, hitWindowGreat, preemptBase };
}

function computeSliderCursor(d, clockRate, preemptBase) {
    const s = d.base;
    if (s.kind !== 'slider' || !s.points || s.points.length < 2) return;
    if (d.lazyEndPosition !== null) return;

    const span = s._calcDuration || s.duration;
    const totalDur = s._calcTotal || s.totalDuration || span;
    const trackingEndTime = d.startTime + Math.max(totalDur + TAIL_LENIENCY, totalDur / 2);

    d.lazyTravelTime = trackingEndTime - d.startTime;

    let endTimeMin = d.lazyTravelTime / span;
    if (endTimeMin % 2 >= 1) endTimeMin = 1 - endTimeMin % 1;
    else endTimeMin %= 1;

    const head = pathAt(s.points, 0);
    const headPos = { x: head.x + (s._stack || 0) * -6.4 * (d.radius / 64), y: head.y + (s._stack || 0) * -6.4 * (d.radius / 64) };
    const lazyStart = pathAt(s.points, endTimeMin);
    d.lazyEndPosition = { x: lazyStart.x + (headPos.x - head.x), y: lazyStart.y + (headPos.y - head.y) };

    // 嵌套对象：head / ticks / repeats / tail
    const tickRate = s._tickRate || 1;
    const tickInterval = (s._beatLen || 500) / tickRate;
    const nested = [{ p: headPos }];
    const offset = { x: headPos.x - head.x, y: headPos.y - head.y };
    const at = t => { const q = pathAt(s.points, t); return { x: q.x + offset.x, y: q.y + offset.y }; };
    for (let k = 0; k < s.repeat; k++) {
        for (let t = tickInterval; t < span - 0.5; t += tickInterval) {
            nested.push({ p: at(k % 2 === 0 ? t / span : 1 - t / span) });
        }
        nested.push({ p: at(k % 2 === 0 ? 1 : 0) });
    }

    let cursor = { x: headPos.x, y: headPos.y };
    const sf = NR / d.radius;
    for (let i = 1; i < nested.length; i++) {
        const obj = nested[i];
        let movement = { x: obj.p.x - cursor.x, y: obj.p.y - cursor.y };
        let len = sf * Math.hypot(movement.x, movement.y);
        let required = ASSUMED_SLIDER_R;
        if (i === nested.length - 1) {
            const lazyMove = { x: d.lazyEndPosition.x - cursor.x, y: d.lazyEndPosition.y - cursor.y };
            if (Math.hypot(lazyMove.x, lazyMove.y) < Math.hypot(movement.x, movement.y)) movement = lazyMove;
            len = sf * Math.hypot(movement.x, movement.y);
        }
        if (len > required) {
            const k = (len - required) / len;
            cursor = { x: cursor.x + movement.x * k, y: cursor.y + movement.y * k };
            len *= k;
            d.lazyTravelDistance += len;
        }
        if (i === nested.length - 1) d.lazyEndPosition = cursor;
    }
}

function setDistances(d) {
    const o = d.base, last = d.last, cs = d.radius / 64;
    if (o.kind === 'slider') {
        d.travelDistance = d.lazyTravelDistance * Math.max(1, Math.pow(o.repeat, 0.3));
        d.travelTime = Math.max(d.lazyTravelTime / d.clockRate, MIN_DT);
    }
    d.minimumJumpTime = d.adjustedDeltaTime;

    if (o.kind === 'spinner' || last.kind === 'spinner') return;

    const sf = NR / d.radius;
    const prev = d.prev(0);
    const prevPrev = d.prev(1);

    let lastCursor = prev && prev.lazyEndPosition ? prev.lazyEndPosition : stackPosOf(last, d);

    d.jumpDistance = dist(stackPosOf(last, d), d.stacked) * sf;
    d.lazyJumpDistance = dist(d.stacked, lastCursor) * sf;
    d.minimumJumpDistance = d.lazyJumpDistance;

    if (last.kind === 'slider' && prev) {
        const lastTravelTime = Math.max(prev.lazyTravelTime / d.clockRate, MIN_DT);
        d.minimumJumpTime = Math.max(d.adjustedDeltaTime - lastTravelTime, MIN_DT);
        const tail = endPoint(last);
        const tailPos = { x: tail.x + (last._stack || 0) * -6.4 * cs, y: tail.y + (last._stack || 0) * -6.4 * cs };
        const tailJump = dist(tailPos, d.stacked) * sf;
        d.minimumJumpDistance = Math.max(0, Math.min(d.lazyJumpDistance - (MAX_SLIDER_R - ASSUMED_SLIDER_R), tailJump - MAX_SLIDER_R));
    }

    if (prevPrev && prevPrev.base.kind !== 'spinner') {
        if (prev.base.kind === 'slider' && prev.travelDistance > 0) lastCursor = stackPosOf(prev.base, d);
        const prevPrevCursor = prevPrev.lazyEndPosition || stackPosOf(prevPrev.base, d);

        const ang = calcAngle(d.stacked, lastCursor, prevPrevCursor);
        const sliderAng = calcSliderAngle(prev, prevPrevCursor, d);

        d.vectorAngle = Math.atan2(Math.abs(d.stacked.y - lastCursor.y), Math.abs(d.stacked.x - lastCursor.x));
        d.angle = Math.min(ang, sliderAng);
    }
}

function stackPosOf(o, d) {
    const cs = d.radius / 64;
    return { x: o.x + (o._stack || 0) * -6.4 * cs, y: o.y + (o._stack || 0) * -6.4 * cs };
}

function calcSliderAngle(prev, prevPrevCursor, d) {
    const cs = d.radius / 64;
    let lastCursor = prev.lazyEndPosition || stackPosOf(prev.base, d);
    let lastPrevCursor = prevPrevCursor;
    if (prev.base.kind === 'slider' && prev.travelDistance > 0) {
        const s = prev.base;
        const n = s.points.length;
        if (n >= 2) {
            const p = s.points[n - 2];
            const off = { x: (s._stack || 0) * -6.4 * cs, y: (s._stack || 0) * -6.4 * cs };
            lastPrevCursor = { x: p.x + off.x, y: p.y + off.y };
        }
    }
    return calcAngle(d.stacked, lastCursor, lastPrevCursor);
}

function calcAngle(cur, last, lastLast) {
    const v1 = { x: lastLast.x - last.x, y: lastLast.y - last.y };
    const v2 = { x: cur.x - last.x, y: cur.y - last.y };
    const dot = v1.x * v2.x + v1.y * v2.y;
    const det = v1.x * v2.y - v1.y * v2.x;
    return Math.abs(Math.atan2(det, dot));
}

// ---------- Aim ----------
class AimSkill {
    constructor() {
        this.currentStrain = 0;
        this.DecayWeight = 0.9;
        this.MaxSectionLength = 400;
        this.maxStoredLength = 11 / (1 - this.DecayWeight);
        this.sectionPeak = 0; this.sectionBegin = 0; this.sectionEnd = 0;
        this.peaks = []; this.totalLength = 0; this.queue = []; this.finalPeak = null;
    }
    strainDecay(ms) { return Math.pow(0.2, ms / 1000); }
    initialStrain(time, cur) { return this.currentStrain * this.strainDecay(time - cur.prev(0).startTime); }

    valueAt(cur) {
        const decay = this.strainDecay(cur.adjustedDeltaTime);
        this.currentStrain *= decay;
        this.currentStrain += this.adjustedDifficulty(cur) * (1 - decay);
        return this.currentStrain;
    }

    adjustedDifficulty(cur) {
        const snap = snapAim(cur) * 70.9;
        const agility = agilityEval(cur) * 2.35;
        const flow = flowAim(cur) * 242.0;

        // 概率混合 snap / flow
        const combinedSnap = norm(1.2, snap, agility);
        const ratio = flow / combinedSnap;
        let pSnap;
        if (ratio === 0) pSnap = 0;
        else if (Number.isNaN(ratio)) pSnap = 1;
        else pSnap = logi1(-7.27 * Math.log(ratio));
        const pFlow = 1 - pSnap;

        const total = (combinedSnap * pSnap + flow * pFlow) * 1.12;
        return total * (0.985 + Math.pow(Math.max(0, cur.overallDifficulty), 2) / 4000);
    }

    process(cur) {
        if (cur.index === 0) {
            this.sectionBegin = cur.startTime;
            this.sectionEnd = this.sectionBegin + this.MaxSectionLength;
            this.sectionPeak = this.valueAt(cur);
            return;
        }
        this.backfill(cur);
        const strain = this.valueAt(cur);
        if (strain > this.sectionPeak) {
            this.queue.length = 0;
            this.savePeak(cur.startTime - this.sectionBegin);
            this.sectionBegin = cur.startTime;
            this.sectionEnd = this.sectionBegin + this.MaxSectionLength;
            this.sectionPeak = strain;
        } else {
            while (this.queue.length && this.queue[this.queue.length - 1].strain < strain) this.queue.pop();
            this.queue.push({ strain, start: cur.startTime });
        }
    }

    backfill(cur) {
        while (cur.startTime > this.sectionEnd) {
            this.savePeak(this.sectionEnd - this.sectionBegin);
            this.sectionBegin = this.sectionEnd;
            if (this.queue.length) {
                const q = this.queue.shift();
                this.sectionEnd = q.start + this.MaxSectionLength;
                this.sectionPeak = this.initialStrain(this.sectionBegin, cur);
                this.sectionPeak = Math.max(this.sectionPeak, q.strain);
            } else {
                this.sectionEnd = this.sectionBegin + this.MaxSectionLength;
                this.sectionPeak = this.initialStrain(this.sectionBegin, cur);
            }
        }
    }

    savePeak(len) {
        if (this.finalPeak !== null) {
            const i = this.peaks.indexOf(this.finalPeak);
            if (i >= 0) this.peaks.splice(i, 1);
            this.finalPeak = null;
        }
        const peak = { value: this.sectionPeak, len: Math.round(len) };
        insertSorted(this.peaks, peak);
        this.totalLength += len;
        while (this.totalLength > this.maxStoredLength * this.MaxSectionLength) {
            const last = this.peaks.pop();
            this.totalLength -= last.len;
        }
    }

    peaksForDifficulty() {
        if (this.finalPeak === null) {
            this.finalPeak = { value: this.sectionPeak, len: Math.round(this.sectionEnd - this.sectionBegin) };
            insertSorted(this.peaks, this.finalPeak);
        }
        return this.peaks;
    }

    difficultyValue() {
        const all = this.peaksForDifficulty().filter(p => p.value > 0);
        const strains = all.slice();
        let time = 0, skip = 0;
        while (strains.length > skip && time < 4000) {
            const st = strains[skip];
            for (let added = 0; added < st.len; added += 20) {
                const scale = Math.log10(lerp(1, 10, clamp((time + added) / 4000, 0, 1)));
                strains.push({ value: st.value * lerp(0.727, 1.0, scale), len: Math.min(20, st.len - added) });
            }
            time += st.len;
            skip++;
        }
        const rest = strains.slice(skip).sort((a, b) => b.value - a.value);
        let diff = 0;
        time = 0;
        for (const p of rest) {
            const start = time, end = time + p.len / this.MaxSectionLength;
            diff += p.value * (Math.pow(0.9, start) - Math.pow(0.9, end));
            time = end;
        }
        return diff / (1 - 0.9);
    }
}

function insertSorted(arr, peak) {
    let i = 0;
    while (i < arr.length && arr[i].value >= peak.value) i++;
    arr.splice(i, 0, peak);
}

function snapAim(cur) {
    const last = cur.prev(0);
    if (cur.base.kind === 'spinner' || cur.index <= 1 || last.base.kind === 'spinner') return 0;

    const curDist = cur.lazyJumpDistance, prevDist = last.lazyJumpDistance;
    let curVel = curDist / cur.adjustedDeltaTime;
    if (last.base.kind === 'slider') {
        const sliderDist = last.lazyTravelDistance + cur.lazyJumpDistance;
        curVel = Math.max(curVel, sliderDist / cur.adjustedDeltaTime);
    }
    const prevVel = prevDist / last.adjustedDeltaTime;

    let snap = curVel;
    snap *= vectorAngleRepetition(cur, last);

    if (cur.angle !== null && last.angle !== null) {
        const curAngle = cur.angle, lastAngle = last.angle;
        const velInfluence = Math.min(curVel, prevVel);
        let acute = 0;
        if (Math.max(cur.adjustedDeltaTime, last.adjustedDeltaTime) < 1.25 * Math.min(cur.adjustedDeltaTime, last.adjustedDeltaTime)) {
            acute = calcAcuteness(curAngle);
            acute *= 0.08 + 0.92 * (1 - Math.min(acute, Math.pow(calcAcuteness(lastAngle), 3)));
            acute *= velInfluence * smootherstep(60000 / (cur.adjustedDeltaTime * 2), 300, 400) * smootherstep(curDist, 0, ND * 2);
        }

        let wide = calcWideness(curAngle);
        wide *= 0.25 + 0.75 * (1 - Math.min(wide, Math.pow(calcWideness(lastAngle), 3)));

        let wideCur = curDist / Math.pow(cur.adjustedDeltaTime, 1.45);
        let widePrev = prevDist / Math.pow(last.adjustedDeltaTime, 1.45);
        if (last.base.kind === 'slider') {
            const sliderDist = last.lazyTravelDistance + cur.lazyJumpDistance;
            wideCur = Math.max(wideCur, sliderDist / Math.pow(cur.adjustedDeltaTime, 1.45));
        }
        wide *= Math.min(wideCur, widePrev);

        const last2 = cur.prev(2);
        if (last2) {
            const d2 = dist(stackPosOf(last2.base, cur), stackPosOf(last.base, cur));
            if (d2 < 1) wide *= 1 - 0.55 * (1 - d2);
        }

        snap += Math.max(acute * 2.41, wide * 9.67);

        const wiggle = velInfluence
            * smootherstep(curDist, NR, ND)
            * Math.pow(reverseLerp(curDist, ND * 3, ND), 1.8)
            * smootherstep(curAngle, D2R(110), D2R(60))
            * smootherstep(prevDist, NR, ND)
            * Math.pow(reverseLerp(prevDist, ND * 3, ND), 1.8)
            * smootherstep(lastAngle, D2R(110), D2R(60));
        snap += wiggle * 1.02;
    }

    if (Math.max(prevVel, curVel) !== 0) {
        const currOnly = curDist / cur.adjustedDeltaTime;
        const ratio = smoothstep(Math.abs(prevVel - currOnly) / Math.max(prevVel, currOnly), 0, 1);
        const overlapBuff = Math.min(ND * 1.25 / Math.min(cur.adjustedDeltaTime, last.adjustedDeltaTime), Math.abs(prevVel - currOnly));
        let velChange = overlapBuff * ratio;
        velChange *= Math.pow(Math.min(cur.adjustedDeltaTime, last.adjustedDeltaTime) / Math.max(cur.adjustedDeltaTime, last.adjustedDeltaTime), 2);
        snap += velChange * 0.9;
    }

    if (cur.base.kind === 'slider') {
        const sb = cur.travelDistance / cur.travelTime;
        snap += (sb < 1 ? sb : Math.pow(sb, 0.75)) * 1.5;
    }

    snap *= cur.smallCircleBonus;
    snap *= 1 / (1 - Math.pow(0.03, Math.pow(cur.adjustedDeltaTime / 1000, 0.65)));
    return snap;
}

function vectorAngleRepetition(cur, prev) {
    if (cur.angle === null || prev.angle === null) return 1;
    let count = 0;
    for (let i = 0; i < 6; i++) {
        const p = cur.prev(i);
        if (!p) break;
        if (Math.max(cur.adjustedDeltaTime, p.adjustedDeltaTime) > 1.1 * Math.min(cur.adjustedDeltaTime, p.adjustedDeltaTime)) break;
        if (p.vectorAngle !== null && cur.vectorAngle !== null) {
            const diff = Math.abs(cur.vectorAngle - p.vectorAngle);
            count += Math.cos(8 * Math.min(D2R(11.25), diff));
        }
    }
    const rep = Math.pow(Math.min(0.5 / count, 1), 2);
    const stackF = smootherstep(cur.lazyJumpDistance, 0, ND);
    const angleDiff = Math.cos(2 * Math.min(D2R(45), Math.abs(cur.angle - prev.angle) * stackF));
    const baseNerf = 1 - 0.15 * calcAcuteness(prev.angle) * angleDiff;
    return Math.pow(baseNerf + (1 - baseNerf) * rep * 0.5 * stackF, 2);
}

const calcWideness = a => smoothstep(a, D2R(40), D2R(140));
const calcAcuteness = a => smoothstep(a, D2R(140), D2R(40));

function agilityEval(cur) {
    if (cur.base.kind === 'spinner') return 0;
    const cap = ND * 1.2;
    const prev = cur.prev(0);
    const travel = prev ? prev.lazyTravelDistance : 0;
    const d = Math.min(travel + cur.lazyJumpDistance, cap) / cap;
    let agility = d * 1000 / cur.adjustedDeltaTime;
    agility *= Math.pow(cur.smallCircleBonus, 1.5);
    agility *= 1 / (1 - Math.pow(0.2, cur.adjustedDeltaTime / 1000));
    return agility;
}

function flowAim(cur) {
    const last = cur.prev(0);
    if (cur.base.kind === 'spinner' || cur.index <= 1 || last.base.kind === 'spinner') return 0;

    const last2 = cur.prev(1);
    const curDist = cur.lazyJumpDistance, prevDist = last.lazyJumpDistance;
    let curVel = curDist / cur.adjustedDeltaTime;
    if (last.base.kind === 'slider') {
        const sliderDist = last.lazyTravelDistance + cur.lazyJumpDistance;
        curVel = Math.max(curVel, sliderDist / cur.adjustedDeltaTime);
    }
    const prevVel = prevDist / last.adjustedDeltaTime;

    let flow = curVel;
    flow *= Math.sqrt(cur.smallCircleBonus);
    flow *= 1 + Math.min(0.25, Math.pow((Math.max(cur.adjustedDeltaTime, last.adjustedDeltaTime) - Math.min(cur.adjustedDeltaTime, last.adjustedDeltaTime)) / 50, 4));

    if (cur.angle !== null && last.angle !== null) {
        const diff = Math.abs(cur.angle - last.angle);
        const adj = Math.sin(diff / 2) * 180;
        const angVel = adj / (cur.adjustedDeltaTime * 0.1);
        flow *= 0.8 + Math.sqrt(angVel / 270);
    }

    let overlapW = 1;
    if (cur.index > 2 && last2) {
        const o1 = overlapFactor(cur, last), o2 = overlapFactor(cur, last2), o3 = overlapFactor(last, last2);
        overlapW = 1 - o1 * o2 * o3;
    }

    if (cur.angle !== null) flow += curVel * calcAcuteness(cur.angle) * overlapW;

    if (Math.max(prevVel, curVel) !== 0) {
        const currOnly = curDist / cur.adjustedDeltaTime;
        const ratio = smoothstep(Math.abs(prevVel - currOnly) / Math.max(prevVel, currOnly), 0, 1);
        const buff = Math.min(ND * 1.25 / Math.min(cur.adjustedDeltaTime, last.adjustedDeltaTime), Math.abs(prevVel - currOnly));
        flow += buff * ratio * overlapW * 0.52;
    }

    if (cur.base.kind === 'slider') flow += cur.travelDistance / cur.travelTime;

    flow = Math.pow(flow, 1.45);
    return flow * smootherstep(curDist, 0, NR);
}

function overlapFactor(a, b) {
    const r = a.radius;
    const d = dist(stackPosOf(a.base, a), stackPosOf(b.base, a));
    return clamp(1 - Math.pow(Math.max(d - r, 0) / r, 2), 0, 1);
}

// ---------- Speed ----------
class SpeedSkill {
    constructor() { this.strain = 0; this.diffs = []; }
    process(cur) { this.diffs.push(this.objectDifficulty(cur)); }
    objectDifficulty(cur) {
        if (cur.base.kind === 'spinner') return 0;
        const decay = Math.pow(0.3, cur.adjustedDeltaTime / 1000);
        this.strain *= decay;
        this.strain += this.evaluate(cur) * (1 - decay) * 1.16;
        return this.strain * rhythmEval(cur);
    }
    evaluate(cur) {
        if (cur.base.kind === 'spinner') return 0;
        let strainTime = cur.adjustedDeltaTime;
        const dtFeasibility = 1 - doubleTapFeasibility(cur, cur.next(0));
        strainTime /= clamp((strainTime / cur.hitWindowGreat) / 0.93, 0.92, 1);
        let bonus = 0;
        if (60000 / (strainTime * 4) > 200) bonus = 0.75 * Math.pow((75 - strainTime) / 40, 2);
        let d = (1 + bonus) * 1000 / strainTime;
        d *= 1 / (1 - Math.pow(0.3, cur.adjustedDeltaTime / 1000));
        return d * dtFeasibility;
    }
    difficultyValue() {
        const list = this.diffs.slice().sort((a, b) => b - a).filter(v => v > 0);
        let sum = 0, diff = 0;
        for (let i = 0; i < list.length; i++) {
            const w = (1 + (20 / (1 + i))) / (Math.pow(i, 0.9) + 1 + (20 / (1 + i)));
            sum += w;
            diff += list[i] * w;
        }
        return diff;
    }
}

function doubleTapFeasibility(cur, next) {
    if (!next) return 0;
    const curr = Math.max(1, cur.deltaTime);
    const nextD = Math.max(1, next.deltaTime);
    const diff = Math.abs(nextD - curr);
    const speedRatio = curr / Math.max(curr, diff);
    const windowRatio = Math.pow(Math.min(1, curr / cur.hitWindowGreat), 5);
    const distFactor = Math.pow(reverseLerp(cur.lazyJumpDistance, ND, NR), 2);
    return 1 - Math.pow(speedRatio, distFactor * (1 - windowRatio));
}

function rhythmEval(cur) {
    if (cur.base.kind === 'spinner') return 0;
    const historyMax = 5000, histCount = Math.min(cur.index, 32);
    const eps = cur.hitWindowGreat * 0.3;
    let sum = 0;
    let island = new Island(2147483647), prevIsland = new Island(2147483647);
    const islands = [];
    let startDiff = 0, firstSwitch = false, rhythmStart = 0;

    while (rhythmStart < histCount - 2 && cur.startTime - cur.prev(rhythmStart).startTime < historyMax) rhythmStart++;

    let prevObj = cur.prev(rhythmStart);
    let prevPrevObj = cur.prev(rhythmStart + 1);

    for (let i = rhythmStart; i > 0; i--) {
        const currObj = cur.prev(i - 1);
        if (!currObj || currObj.base.kind === 'spinner') continue;

        const timeDecay = (historyMax - (cur.startTime - currObj.startTime)) / historyMax;
        const noteDecay = (histCount - i) / histCount;
        const histDecay = Math.min(noteDecay, timeDecay);

        const currDelta = Math.max(currObj.deltaTime, 1e-7);
        const prevDelta = Math.max(prevObj.deltaTime, 1e-7);
        const deltaDiff = Math.abs(prevDelta - currDelta);

        if (island.delta === 2147483647) island = new Island(currDelta);

        const ratio = Math.max(prevDelta, currDelta) / Math.min(prevDelta, currDelta);
        const diffMult = clamp(2 - ratio / 8, 0, 1);
        const windowPenalty = clamp((deltaDiff - eps) / eps, 0, 1);
        let eff = effectiveDiff(ratio) * windowPenalty * diffMult;

        if (prevObj.base.kind === 'slider') {
            const lazy = currObj.minimumJumpTime;
            const lazyRatio = Math.max(lazy, currDelta) / Math.min(lazy, currDelta);
            const real = currObj.lastObjectEndDeltaTime;
            const realRatio = Math.max(real, currDelta) / Math.min(real, currDelta);
            eff = Math.min(Math.min(effectiveDiff(lazyRatio), effectiveDiff(realRatio)), eff);
        }

        if (deltaDiff < eps) island.addDelta(currDelta);

        if (firstSwitch) {
            if (deltaDiff > eps) {
                if (currObj.base.kind === 'slider') eff *= 0.5;
                if (island.isSimilarPolarity(prevIsland, eps)) eff *= 0.5;
                if (Math.max(prevPrevObj.deltaTime, 1e-7) > prevDelta + eps && prevDelta > currDelta + eps) eff *= 0.125;
                if (prevIsland.deltaCount === island.deltaCount) eff *= 0.5;
                if (prevDelta > currDelta + eps) eff *= 0.65;

                let found = false;
                for (const ex of islands) {
                    if (ex.almostEquals(island, eps)) {
                        if (prevIsland.almostEquals(island, eps)) ex.occurrences++;
                        const power = logi(island.delta, 58.33, 0.24, 2.75);
                        eff *= Math.min(3 / ex.occurrences, Math.pow(1 / ex.occurrences, power));
                        found = true;
                        break;
                    }
                }
                if (!found && island.deltaCount > 0) islands.push(island);

                eff *= 1 - doubleTapFeasibility(prevObj, currObj) * 0.75;

                if (island.deltaCount > 1) sum += Math.sqrt(eff * startDiff) * histDecay;
                else sum += 0.7 * histDecay;

                startDiff = eff;
                if (prevDelta + eps < currDelta) firstSwitch = false;
                prevIsland = island;
                island = new Island(currDelta);
            }
        } else if (prevDelta > currDelta + eps) {
            firstSwitch = true;
            if (currObj.base.kind === 'slider') eff *= 0.6;
            if (prevObj.base.kind === 'slider') eff *= 0.6;
            startDiff = eff;
            island = new Island(currDelta);
        }

        prevPrevObj = prevObj;
        prevObj = currObj;
    }

    sum *= reverseLerp(island.deltaCount, 22, 3);
    return Math.sqrt(4 + sum * 0.95) / 2;
}

function effectiveDiff(ratio) {
    const frac = ratio - Math.trunc(ratio);
    return 1 + 26 * Math.min(0.5, bell(frac));
}

class Island {
    constructor(delta) { this.delta = Math.max(Math.floor(delta), MIN_DT); this.deltaCount = 1; this.occurrences = 1; }
    addDelta(d) { if (this.delta === 2147483647) this.delta = Math.max(Math.floor(d), MIN_DT); this.deltaCount++; }
    isSimilarPolarity(o, eps) {
        if (this.deltaCount <= 1 || o.deltaCount <= 1) return false;
        return Math.abs(this.delta - o.delta) < eps && this.deltaCount % 2 === o.deltaCount % 2;
    }
    almostEquals(o, eps) { return Math.abs(this.delta - o.delta) < eps && this.deltaCount === o.deltaCount; }
}

// ---------- Reading ----------
class ReadingSkill {
    constructor() { this.strain = 0; this.diffs = []; this.reducedCount = 0; this.reducedDuration = null; }
    process(cur) { this.diffs.push(this.objectDifficulty(cur)); }
    objectDifficulty(cur) {
        if (cur.base.kind === 'spinner' || cur.index === 0) return 0;
        const decay = Math.pow(0.8, cur.deltaTime / 1000);
        this.strain *= decay;
        this.strain += this.evaluate(cur) * (1 - decay) * 2.5;

        if (this.reducedDuration === null) this.reducedDuration = cur.startTime + 60000;
        if (cur.startTime <= this.reducedDuration) this.reducedCount++;
        return this.strain;
    }
    evaluate(cur) {
        if (cur.base.kind === 'spinner' || cur.index === 0) return 0;
        const vel = Math.max(1, cur.lazyJumpDistance / cur.adjustedDeltaTime);
        const density = visibleDensity(cur);
        const past = pastInfluence(cur);
        const angleNerf = constantAngleNerf(cur);
        const next = cur.next(0);

        const noteDensity = calcDensity(next, vel, angleNerf, past, density);
        const preemptDiff = calcPreempt(vel, angleNerf, cur.preempt);
        let d = norm(1.5, preemptDiff, 0, noteDensity);
        d *= 1 / (1 - Math.pow(0.8, cur.adjustedDeltaTime / 1000));
        return d * (0.825 + Math.pow(Math.max(0, cur.overallDifficulty), 2.2) / 1125);
    }
    difficultyValue() {
        const transformed = this.diffs.slice();
        if (this.reducedCount > 0) {
            for (let i = 0; i < Math.min(transformed.length, this.reducedCount); i++) {
                const scale = Math.log10(lerp(1, 10, clamp(i / this.reducedCount, 0, 1)));
                transformed[i] *= lerp(0, 1, scale);
            }
        }
        const list = transformed.filter(v => v > 0).sort((a, b) => b - a);
        let diff = 0;
        for (let i = 0; i < list.length; i++) {
            const w = (1 + (1 / (1 + i))) / (Math.pow(i, 0.9) + 1 + (1 / (1 + i)));
            diff += list[i] * w;
        }
        return diff;
    }
}

function calcDensity(next, vel, angleNerf, past, density) {
    let future = Math.sqrt(density);
    if (next) future *= smootherstep(next.lazyJumpDistance, 15, ND * 1.5);
    let d = Math.pow(past + future, 1.7) * 0.4 * angleNerf * vel;
    d = Math.max(0, d - 2.5);
    return Math.pow(d, 0.45) * 2.4;
}

function calcPreempt(vel, angleNerf, preempt) {
    let d = Math.pow((500 - preempt + Math.abs(preempt - 500)) / 2, 2.5) / 140000;
    d *= angleNerf * vel;
    return d;
}

const timeNerf = dt => clamp(2 - dt / 1500, 0, 1);

function pastInfluence(cur) {
    let sum = 0;
    for (let i = 0; i < cur.index; i++) {
        const o = cur.prev(i);
        if (!o || cur.startTime - o.startTime > 3000 || o.startTime < cur.startTime - cur.preempt) break;
        let w = opacityAt(cur.base, o.startTime, false, cur.preemptBase);
        w *= smootherstep(o.lazyJumpDistance, 15, ND * 1.5);
        w *= timeNerf(cur.startTime - o.startTime);
        sum += w;
    }
    return sum;
}

function visibleDensity(cur) {
    let count = 0, o = cur.next(0);
    while (o) {
        if (o.startTime - cur.startTime > 3000 || cur.startTime < o.startTime - o.preempt) break;
        count += opacityAt(o.base, cur.startTime, false, cur.preemptBase) * timeNerf(o.startTime - cur.startTime);
        o = o.next(0);
    }
    return count;
}

function opacityAt(base, time, hidden, preemptBase) {
    if (time > base.timeMs) return 0;
    const fadeStart = base.timeMs - preemptBase;
    const fadeDur = 400 * Math.min(1, preemptBase / 450);
    return clamp((time - fadeStart) / fadeDur, 0, 1);
}

function constantAngleNerf(cur) {
    let count = 0, index = 0, gap = 0;
    let p0 = cur, p1 = null, p2 = null;
    while (gap < 2000) {
        const o = cur.prev(index);
        if (!o) break;
        const longFactor = 1 - reverseLerp(o.adjustedDeltaTime, 200, 2000);
        if (o.angle !== null && cur.angle !== null) {
            const diff = Math.abs(cur.angle - o.angle);
            let alt = Math.PI;
            if (p0.angle !== null && p1 && p1.angle !== null && p2 && p2.angle !== null) {
                alt = Math.abs(p1.angle - o.angle) + Math.abs(p2.angle - p0.angle);
                let w = 1;
                w *= reverseLerp(Math.min(o.angle, p0.angle) * 180 / Math.PI, 20, 5);
                w *= reverseLerp(Math.max(o.angle, p0.angle) * 180 / Math.PI, 60, 120);
                alt = lerp(Math.PI, 0.1 * alt, w);
            }
            const stackF = smootherstep(o.lazyJumpDistance, 0, NR);
            count += Math.cos(3 * Math.min(D2R(30), Math.min(diff, alt) * stackF)) * longFactor;
        }
        gap = cur.startTime - o.startTime;
        index++;
        p2 = p1; p1 = p0; p0 = o;
    }
    return clamp(2 / count, 0.2, 1);
}

// ---------- 汇总 ----------
function calcStar(map, clockRate) {
    const H = map.hitObjects;
    if (!H || H.length < 2) return { star: 0, aim: 0, speed: 0, reading: 0 };
    const ctx = preprocess(map, clockRate);
    const aim = new AimSkill(), speed = new SpeedSkill(), reading = new ReadingSkill();
    for (const o of ctx.objs) { aim.process(o); speed.process(o); reading.process(o); }

    const aimDV = aim.difficultyValue();
    const speedDV = speed.difficultyValue();
    const readingDV = reading.difficultyValue();
    const aimR = Math.pow(aimDV, 0.63) * 0.02275;
    const speedR = Math.sqrt(speedDV) * 0.0675;
    const readingR = Math.sqrt(readingDV) * 0.0675;

    const aimP = 4 * Math.pow(aimR, 3);
    const speedP = 4 * Math.pow(speedR, 3);
    const readingP = 4 * Math.pow(readingR, 3);
    const perf = norm(1.1, aimP, speedP, readingP);
    return { star: Math.cbrt(perf * 1.12), aim: aimR, speed: speedR, reading: readingR };
}

            return map => calcStar(map).star;
        })();

        // ================== .osu 公共文档解析 ==================
        // 模式无关：读取元数据、难度、事件、TimingPoints、颜色与原始物件字段。
        // 各模式只负责把 rawHitObjects 归一化为自己的物件类型。
        const OSU_MAX_TIME_MS = 24 * 60 * 60 * 1000;
        const OSU_MAX_COORD = 1000000;
        const OSU_MAX_SLIDER_LENGTH = 100000;
        const OSU_MAX_OBJECT_DURATION = 24 * 60 * 60 * 1000;

        function safeSliderRepeat(value) {
            const n = parseInt(value, 10);
            return Number.isInteger(n) && n > 0 && n <= 1000 ? n : 1;
        }

        function safeSliderLength(value) {
            const n = parseFloat(value);
            return Number.isFinite(n) && n > 0 ? Math.min(n, OSU_MAX_SLIDER_LENGTH) : 100;
        }

        function safeSpinnerEnd(value, start) {
            const n = parseFloat(value);
            if (Number.isFinite(n) && n > start && n <= OSU_MAX_TIME_MS) return n;
            return Math.min(start + 2000, OSU_MAX_TIME_MS);
        }

        function parseSampleSet(value) {
            const n = parseInt(value, 10);
            if (n === 1 || n === 2 || n === 3) return n;
            const s = String(value || '').trim().toLowerCase();
            return s === 'normal' ? 1 : s === 'soft' ? 2 : s === 'drum' ? 3 : 0;
        }

        function parseObjectSampleSets(parts, type) {
            let index = 5, offset = 0;
            if (type & 2) index = 10;                 // slider hitSample
            else if (type & 8) index = 6;            // spinner hitSample
            else if (type & 128) offset = 1;         // mania hold: endTime precedes hitSample fields
            const fields = String(parts[index] || '').split(':');
            return { normalSet: parseSampleSet(fields[offset]), additionSet: parseSampleSet(fields[offset + 1]) };
        }

        function parseBeatmapDocument(text) {
            const map = {
                mode: 0, metadata: {}, difficulty: {}, hitObjects: [], breaks: [], bpm: null,
                colours: [], kiai: [], kiaiChanges: [], timingPoints: [], svChanges: [],
                sampleSet: 1, sampleSetChanges: [],
                sliderMultiplier: 1.4, stackLeniency: 0.7
            };
            const rawHitObjects = [];
            const comboSlots = [];
            const timingPoints = [];
            const sampleSetChanges = [];
            let section = '', sliderMultiplier = 1.4;

            for (let line of String(text || '').split(/\r?\n/)) {
                line = line.trim();
                if (!line || line.startsWith('//')) continue;
                if (line.startsWith('[') && line.endsWith(']')) {
                    section = line.slice(1, -1);
                    continue;
                }

                if (section === 'General') {
                    const parts = line.split(':');
                    if (parts.length < 2) continue;
                    const key = parts[0].trim();
                    if (key === 'Mode') {
                        const parsedMode = parseInt(parts.slice(1).join(':').trim(), 10);
                        map.mode = isNaN(parsedMode) ? -1 : parsedMode;
                    }
                    else if (key === 'StackLeniency') {
                        const value = parseFloat(parts.slice(1).join(':').trim());
                        if (Number.isFinite(value) && value >= 0 && value <= 10) map.stackLeniency = value;
                    } else if (key === 'SampleSet') {
                        map.sampleSet = parseSampleSet(parts.slice(1).join(':')) || 1;
                    }
                } else if (section === 'Metadata') {
                    const parts = line.split(':');
                    if (parts.length >= 2) map.metadata[parts[0].trim()] = parts.slice(1).join(':').trim();
                } else if (section === 'Difficulty') {
                    const parts = line.split(':');
                    if (parts.length >= 2) {
                        const key = parts[0].trim();
                        const value = parseFloat(parts.slice(1).join(':').trim());
                        if (Number.isFinite(value)) map.difficulty[key] = value;
                        if (key === 'SliderMultiplier' && Number.isFinite(value) && value >= 0.01 && value <= 100) sliderMultiplier = value;
                    }
                } else if (section === 'Events') {
                    const parts = line.split(',');
                    if ((parts[0] === '2' || parts[0].toLowerCase() === 'break') && parts.length >= 3) {
                        const start = parseFloat(parts[1]), end = parseFloat(parts[2]);
                        if (Number.isFinite(start) && Number.isFinite(end) && start >= -60000 && end >= start && end <= OSU_MAX_TIME_MS) {
                            map.breaks.push({ start: start, end: end });
                        }
                    }
                } else if (section === 'TimingPoints') {
                    const parts = line.split(',');
                    if (parts.length < 2) continue;
                    const time = parseFloat(parts[0]), beatLength = parseFloat(parts[1]);
                    if (!Number.isFinite(time) || time < -60000 || time > OSU_MAX_TIME_MS) continue;
                    sampleSetChanges.push({ time: time, sampleSet: parseSampleSet(parts[3]) });
                    if (Number.isFinite(beatLength) && beatLength >= 1 && beatLength <= 600000) timingPoints.push({ time: time, beatLength: beatLength });
                    else if (Number.isFinite(beatLength) && beatLength < 0) {
                        const multiplier = Math.min(10, Math.max(0.1, -100 / beatLength));
                        if (Number.isFinite(multiplier)) map.svChanges.push({ time: time, multiplier: multiplier });
                    }
                    const effects = parts.length >= 8 ? (parseInt(parts[7], 10) || 0) : 0;
                    map.kiaiChanges.push({ time: time, on: !!(effects & 1) });
                } else if (section === 'Colours') {
                    const parts = line.split(':');
                    if (parts.length < 2) continue;
                    const match = parts[0].trim().match(/^Combo(\d+)$/i);
                    if (match) {
                        const rgb = parts[1].split(',').map(n => parseInt(n.trim(), 10));
                        if (rgb.length >= 3 && rgb.slice(0, 3).every(Number.isFinite)) {
                            const safeRgb = rgb.slice(0, 3).map(n => Math.max(0, Math.min(255, n)));
                            comboSlots[+match[1] - 1] = `rgb(${safeRgb.join(',')})`;
                        }
                    }
                } else if (section === 'HitObjects') {
                    const parts = line.split(',');
                    if (parts.length < 5) continue;
                    const x = parseInt(parts[0], 10), y = parseInt(parts[1], 10);
                    const timeMs = parseFloat(parts[2]), type = parseInt(parts[3], 10);
                    const parsedHitSound = parseInt(parts[4], 10);
                    const sampleSets = parseObjectSampleSets(parts, type);
                    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > OSU_MAX_COORD || Math.abs(y) > OSU_MAX_COORD ||
                        !Number.isFinite(timeMs) || timeMs < -60000 || timeMs > OSU_MAX_TIME_MS ||
                        !Number.isInteger(type) || type < 0 || type > 255) continue;
                    rawHitObjects.push({
                        x: x, y: y, timeMs: timeMs, type: type,
                        hitSound: Number.isInteger(parsedHitSound) && parsedHitSound >= 0 && parsedHitSound <= 255 ? parsedHitSound : 0,
                        normalSet: sampleSets.normalSet, additionSet: sampleSets.additionSet,
                        parts: parts
                    });
                }
            }

            sampleSetChanges.sort((a, b) => a.time - b.time);
            let activeSampleSet = map.sampleSet || 1, sampleSetIndex = 0;
            for (const raw of rawHitObjects.slice().sort((a, b) => a.timeMs - b.timeMs)) {
                while (sampleSetIndex < sampleSetChanges.length && sampleSetChanges[sampleSetIndex].time <= raw.timeMs) {
                    activeSampleSet = sampleSetChanges[sampleSetIndex].sampleSet || map.sampleSet || 1;
                    sampleSetIndex++;
                }
                raw.normalSet = raw.normalSet || activeSampleSet;
                raw.additionSet = raw.additionSet || raw.normalSet;
            }
            map.sampleSetChanges = sampleSetChanges;
            map.colours = comboSlots.filter(Boolean);
            timingPoints.sort((a, b) => a.time - b.time);
            map.timingPoints = timingPoints;
            map.sliderMultiplier = sliderMultiplier;
            map.svChanges = buildSvTimeline(timingPoints, map.svChanges);
            map.bpm = timingPoints.length ? Math.round(60000 / timingPoints[0].beatLength) : null;
            map.rawHitObjects = rawHitObjects;

            map.kiaiChanges.sort((a, b) => a.time - b.time);
            let kiaiOpen = null;
            for (const change of map.kiaiChanges) {
                if (change.on && kiaiOpen === null) kiaiOpen = change.time;
                else if (!change.on && kiaiOpen !== null) {
                    map.kiai.push({ start: kiaiOpen, end: change.time });
                    kiaiOpen = null;
                }
            }
            if (kiaiOpen !== null) map.kiai.push({ start: kiaiOpen, end: Infinity });
            return map;
        }

        // ================== osu!standard 物件解析 ==================
        function parseOsuStandardText(text) {
            const map = parseBeatmapDocument(text);
            if (map.mode !== 0) return { unsupported: true, mode: map.mode };
            let comboCounter = 1, comboIndex = -1;

            for (const raw of map.rawHitObjects) {
                const { x, y, timeMs: time, type, hitSound, normalSet, additionSet, parts } = raw;
                if (type & 4) { comboCounter = 1; comboIndex++; }
                const obj = { x, y, timeMs: time, type, hitSound, normalSet, additionSet, comboIndex, comboNumber: comboCounter,
                    status: 'active', fadeOutStartTime: 0, hitSoundPlayed: false, currentTick: -1 };

                if (type & 1) {
                    obj.kind = 'circle';
                    obj.endTime = time;
                } else if (type & 2) {
                    obj.kind = 'slider';
                    if (parts.length >= 8) {
                        obj.points = buildSliderPoints({ x, y }, parts[5]);
                        obj.repeat = safeSliderRepeat(parts[6]);
                        obj.pixelLength = safeSliderLength(parts[7]);
                        obj.sliderStarted = false;
                        let beatLength = map.timingPoints.length ? map.timingPoints[0].beatLength : 500;
                        for (const point of map.timingPoints) {
                            if (time >= point.time) beatLength = point.beatLength;
                            else break;
                        }
                        obj.duration = (obj.pixelLength / (map.sliderMultiplier * 100)) * beatLength;
                        obj.totalDuration = obj.duration * obj.repeat;
                        obj.endTime = time + obj.totalDuration;
                    } else {
                        obj.kind = 'circle';
                        obj.endTime = time;
                    }
                } else if (type & 8) {
                    obj.kind = 'spinner';
                    obj.endTime = safeSpinnerEnd(parts[5], time);
                } else continue;

                comboCounter += obj.kind === 'slider' ? ((obj.repeat || 1) + 1) : 1;
                map.hitObjects.push(obj);
            }

            map.hitObjects.sort((a, b) => a.timeMs - b.timeMs);
            applySliderTiming(map);
            try { map.starRating = Math.max(0, Math.round(calcStarRating(map) * 100) / 100); }
            catch (e) { map.starRating = 0; }
            delete map.rawHitObjects;
            return map;
        }

        // 红线的 SV 重置为 1，绿线只改 SV；同一时刻绿线覆盖红线
        function buildSvTimeline(reds, greens) {
            const ev = [];
            for (const r of reds) ev.push({ time: r.time, multiplier: 1, red: true });
            for (const g of greens || []) ev.push({ time: g.time, multiplier: g.multiplier, red: false });
            ev.sort((a, b) => (a.time - b.time) || (a.red ? -1 : 1));
            return ev.map(e => ({ time: e.time, multiplier: e.multiplier }));
        }

        // 滑条时长 = 像素长度 / 速度，速度受 sliderMultiplier、红线 beatLength 与 SV 影响。
        // 一律按物件所在时刻查表，不要在解析阶段用未排序的红线或忽略 SV。
        function applySliderTiming(map) {
            const timing = map.timingPoints || [], svs = map.svChanges || [];
            const sm = Number.isFinite(map.sliderMultiplier) && map.sliderMultiplier >= 0.01 && map.sliderMultiplier <= 100
                ? map.sliderMultiplier : 1.4;
            const safeObjects = [];
            for (const o of map.hitObjects || []) {
                if (!Number.isFinite(o.timeMs) || o.timeMs < -60000 || o.timeMs > OSU_MAX_TIME_MS) continue;
                if (o.kind !== 'slider' && o.kind !== 'drumroll') {
                    if (Number.isFinite(o.endTime) && o.endTime >= o.timeMs && o.endTime <= OSU_MAX_TIME_MS) safeObjects.push(o);
                    continue;
                }
                if (!Number.isFinite(o.pixelLength) || o.pixelLength <= 0) continue;
                let beatLen = timing.length ? timing[0].beatLength : 500;
                let sv = 1;
                for (const tp of timing) {
                    if (!Number.isFinite(tp.time) || !Number.isFinite(tp.beatLength) || tp.beatLength < 1) continue;
                    if (tp.time <= o.timeMs) beatLen = tp.beatLength;
                    else break;
                }
                for (const change of svs) {
                    if (!Number.isFinite(change.time) || !Number.isFinite(change.multiplier) || change.multiplier <= 0) continue;
                    if (change.time <= o.timeMs) sv = change.multiplier;
                    else break;
                }
                const velocity = 100 * sm * sv / beatLen;
                const duration = o.pixelLength / velocity;
                const repeat = safeSliderRepeat(o.repeat);
                const totalDuration = duration * repeat;
                const endTime = o.timeMs + totalDuration;
                if (!Number.isFinite(velocity) || velocity <= 0 || !Number.isFinite(duration) || duration <= 0 ||
                    !Number.isFinite(totalDuration) || totalDuration > OSU_MAX_OBJECT_DURATION ||
                    !Number.isFinite(endTime) || endTime > OSU_MAX_TIME_MS) continue;
                o._beatLen = beatLen;
                o._sv = sv;
                o._calcDuration = duration;
                o._calcTotal = totalDuration;
                o.duration = duration;
                o.totalDuration = totalDuration;
                o.repeat = repeat;
                o.endTime = endTime;
                safeObjects.push(o);
            }
            map.hitObjects = safeObjects;
        }

        // ================== 加载与状态 ==================
        async function handleOszUpload(e) {
            const file = (e && e.target && e.target.files) ? e.target.files[0] : e; if (!file) return false;
            updateStatus("正在分析谱面...");
            try {
                const zip = await JSZip.loadAsync(file);
                beatmapFiles = []; bgImage = null;
                if(audioBlobUrl) URL.revokeObjectURL(audioBlobUrl); audioBlobUrl = null;
                if(videoBlobUrl) URL.revokeObjectURL(videoBlobUrl); videoBlobUrl = null;
                els.bgVideo.src = "";
                
                const filesList = [];
                zip.forEach((path, obj) => { if (!obj.dir) filesList.push({ name: path, obj }); });

                const audioCandidates = filesList.filter(f => f.name.match(/\.(mp3|ogg|wav|aac|m4a)$/i))
                    .map(f => { let sc = 0; const low = f.name.toLowerCase(); if (low.includes('audio') || low.includes('track')) sc += 100; if (!low.match(/hit|normal|whistle|clap|soft/)) sc += 50; sc += (f.obj._data?.uncompressedSize || 0) / 100000; return { file: f, score: sc }; })
                    .sort((a, b) => b.score - a.score);
                if (audioCandidates.length) { const blob = await audioCandidates[0].file.obj.async('blob'); audioBlobUrl = URL.createObjectURL(blob); } 
                else throw new Error("未找到音频轨道");

                const videoCandidates = filesList.filter(f => f.name.match(/\.(mp4|m4v|avi|webm|flv|mov|mkv)$/i))
                    .map(f => { let sc = 0; const low = f.name.toLowerCase(); if (low.match(/video|bg|movie/)) sc += 100; if (low === 'video.mp4' || low === 'video.m4v') sc += 200; return { file: f, score: sc }; })
                    .sort((a, b) => b.score - a.score);
                if (videoCandidates.length) {
                    const blob = await videoCandidates[0].file.obj.async('blob');
                    videoBlobUrl = URL.createObjectURL(blob); els.bgVideo.src = videoBlobUrl; els.bgVideo.load();
                    document.querySelector('#video-status span').textContent = "视频就绪"; document.getElementById('video-status').style.color = "#66ffaa";
                } else { document.querySelector('#video-status span').textContent = "无背景视频"; document.getElementById('video-status').style.color = "#ffaa44"; }

                const bgCandidates = filesList.filter(f => f.name.match(/\.(jpg|jpeg|png|webp)$/i))
                    .map(f => { let sc = 0; if (f.name.toLowerCase().match(/bg|background/)) sc += 100; return { file: f, score: sc }; })
                    .sort((a, b) => b.score - a.score);
                if (bgCandidates.length) {
                    const blob = await bgCandidates[0].file.obj.async('blob'); const url = URL.createObjectURL(blob);
                    const img = new Image(); img.src = url; img.onload = () => { bgImage = img; URL.revokeObjectURL(url); };
                }

                let skipped = 0;
                const skippedModes = new Set();
                for (const f of filesList) {
                    if (f.name.endsWith('.osu')) {
                        const text = await f.obj.async('text'); const parsed = parseOsuText(text);
                        if (parsed.unsupported) { skipped++; skippedModes.add(parsed.mode); continue; }
                        if (parsed.hitObjects.length) beatmapFiles.push(parsed);
                    }
                }
                
                if (beatmapFiles.length === 0) { showModal('错误', '压缩包内没有当前已适配模式（osu!standard / taiko / catch / mania）的谱面。', [{ label: '确定' }]); updateStatus("加载失败"); return false; }
                const skippedSummary = skipped ? `；跳过未适配 Mode ${Array.from(skippedModes).join(', ')}` : '';
                
                beatmapFiles.sort((a, b) => (a.mode - b.mode) || ((a.starRating || 0) - (b.starRating || 0)));

                const select = document.getElementById('diffSelect');
                select.innerHTML = '';
                beatmapFiles.forEach((map, idx) => {
                    const opt = document.createElement('option'); opt.value = idx;
                    const rawTitle = map.metadata.TitleUnicode || map.metadata.Title || '未知曲目';
                    const version = map.metadata.Version || '难度';
                    const starText = map.starRating > 0 ? map.starRating.toFixed(2) + '★' : '—';
                    const displayTitle = rawTitle.length > 15 ? rawTitle.substring(0, 15) + '...' : rawTitle;
                    opt.textContent = `${displayTitle} [${version}] ${starText}`;
                    opt.dataset.mode = String(map.mode);
                    opt.dataset.title = `${displayTitle} [${version}]`;
                    opt.dataset.star = starText;
                    select.appendChild(opt);
                });
                select.selectedIndex = 0; updateStatus(`加载成功！共 ${beatmapFiles.length} 个难度${skippedSummary}`);
                document.getElementById('startBtn').disabled = false; document.getElementById('fullscreenBtn').disabled = false;
                loadDifficulty(0);
                await rememberRecentFromLoad();
                return true;
            } catch (err) { updateStatus("解析失败: " + err.message); console.error(err); return false; }
        }
