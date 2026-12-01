/* osu!standard 模式适配器：解析、难度参数、场景、推进、布局与统计。 */
var SLIDE_LOOP_GAIN = 0.18;
var SLIDE_WHISTLE_GAIN = 0.12;   // 带 whistle 的滑条，滑行时叠一层
function configureOsuMap(map) {
    const ar = map.difficulty.ApproachRate ?? 5;
    const od = map.difficulty.OverallDifficulty ?? 5;
    const cs = map.difficulty.CircleSize ?? 5;
    approachTime = ar < 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    win300 = 79.5 - 6 * od;
    win100 = 139.5 - 8 * od;
    win50 = 199.5 - 10 * od;
    radius = 54.4 - 4.48 * cs;
    comboColors = (map.colours && map.colours.length)
        ? map.colours
        : DEFAULT_COMBO_COLORS.slice();
    initCoordinateSystem();
}

function osuStats(map) {
    const objects = map.hitObjects || [];
    const sliders = objects.filter(o => o.kind === 'slider').length;
    const spinners = objects.filter(o => o.kind === 'spinner').length;
    const d = map.difficulty || {};
    return {
        objects: objects.length,
        sliders: sliders,
        spinners: spinners,
        difficultyLabel: 'AR / OD / CS / HP',
        difficultyText: `${d.ApproachRate ?? '-'} / ${d.OverallDifficulty ?? '-'} / ${d.CircleSize ?? '-'} / ${d.HPDrainRate ?? '-'}`,
        objectTypesLabel: '滑条 / 转盘',
        starRating: map.starRating || 0
    };
}

function osuComboOf(map) {
    // osu! 的连击：圆 1；滑条 = 头 1 + 每 tick 1 + 每次折返 1 + 尾 1
    return (map.hitObjects || []).reduce(function (total, obj) {
        if (obj.kind !== 'slider') return total + 1;
        return total + (obj.repeat || 1) + 1 + osuBuildSliderTicks(obj).length;
    }, 0);
}

function osuColorOf(obj) {
    if (!comboColors.length) return '#ffffff';
    const n = comboColors.length, i = obj.comboIndex || 0;
    return comboColors[((i % n) + n) % n];
}

function layoutOsuMode(width, height) {
    layoutPixi(width, height);
    initCoordinateSystem();
}

function resetOsuModeState(map) {
    stopSpinWind();
    if (typeof SFX !== 'undefined' && SFX.stopAllLoops) SFX.stopAllLoops();
    apTarget = null;
    apCursorX = 256;
    apCursorY = 192;
    apSpinAngle = 0;
    hitObjects = map.hitObjects.map(function (obj) {
        return { ...obj, _tickTimes: null, _nextTick: 0, _comboTick: 0, status: 'active', fadeOutStartTime: 0, hitSoundPlayed: false, soundQueued: false, sliderStarted: false, currentTick: -1, lastTickIdx: -1 };
    });
    breaks = map.breaks || [];
}

function passOsuObject(object, now) {
    object.status = 'hit';
    object.fadeOutStartTime = now;
    if (!object.soundQueued) playHitFeedbackSound(object.hitSound);
    combo++;
    comboPopAt = now;
    addHitBurstAnimation(object.x || 256, object.y || 192, osuColorOf(object), now);
}

function updateOsuFrame(now, dt) {
// 打击音：提前一小段把即将发生的音排进音频时间线（而不是等“该响”的那一帧才发声），
// 消掉 0~16ms 的帧对齐误差；超出窗口的旧物件只作废，不补放，避免卡顿后一次性倾倒。
            if (audioCompMs > 1 && audioCtx) {
                const due = now + audioCompMs;                 // 已经“该发声”的谱面时刻
                const horizon = due + 60;                      // 向前看 60ms，留出调度余量
                for (let i = 0; i < hitObjects.length; i++) {
                    const c = hitObjects[i];
                    if (c.timeMs > horizon) break;             // 时间有序
                    if (c.soundQueued || c.status !== 'active') continue;
                    if (c.timeMs < due - 400) { c.soundQueued = true; continue; }
                    if (c.kind === 'spinner') continue;        // 转盘有独立的发声时机
                    const leadMs = c.timeMs - due;             // 距“应发声”还有多久
                    const when = audioCtx.currentTime + leadMs / (1000 * playRate);
                    playHitFeedbackSound(c.hitSound, Math.max(audioCtx.currentTime, when));
                    c.soundQueued = true;
                }
            }

            if (!apTarget) {
                apTarget = hitObjects.find(c => c.status === 'active' && now <= (c.endTime || c.timeMs) + win50) || null;
                if (apTarget && apTarget.kind === 'spinner') apSpinAngle = 0;
            }

            if (apTarget) {
                if (apTarget.kind === 'circle') {
                    if (now >= apTarget.timeMs - 100) {
                        apCursorX = smooth(apCursorX, apTarget.x, 0.6, dt);
                        apCursorY = smooth(apCursorY, apTarget.y, 0.6, dt);
                    }
                    if (now >= apTarget.timeMs) {
                        passOsuObject(apTarget, now);
                        apTarget = null;
                    } else if (now > apTarget.timeMs + win50) {
                        passOsuObject(apTarget, now);
                        apTarget = null;
                    }
                } else if (apTarget.kind === 'slider') {
                    if (now < apTarget.timeMs) {
                        apCursorX = smooth(apCursorX, apTarget.x, 0.6, dt);
                        apCursorY = smooth(apCursorY, apTarget.y, 0.6, dt);
                    } else if (now <= apTarget.endTime) {
                        const pos = getSliderInterpolatedPos(apTarget, getSliderPingPongRatio(apTarget, now));
                        apCursorX = pos.x; apCursorY = pos.y;

                        if (!apTarget.hitSoundPlayed) {
// 头音已由预播管线送出，这里只补标记
                            if (!apTarget.soundQueued) playHitFeedbackSound(apTarget.hitSound);
                            apTarget.hitSoundPlayed = true;
                            apTarget.currentTick = 0;
                            combo++; comboPopAt = now;      // 滑条头计连击
                        }
                        const elapsed = now - apTarget.timeMs;
                        const nextTick = Math.floor(elapsed / apTarget.duration);
                        if (nextTick > apTarget.currentTick) {
                            if (nextTick < apTarget.repeat) {
                                playHitFeedbackSound(); // 折返点音效
                                combo++; comboPopAt = now;      // 每次折返计一次连击
                            }
                            apTarget.currentTick = nextTick;
                        }
// 段内 tick：位置按「每段从路径起点算」预生成，与 osu! 的 tick 生成一致
                        osuPumpSliderTicks(apTarget, now);
                        // 滑行音：整条滑条持续低音量循环，结束/折返不打断
                        if (typeof SFX !== 'undefined' && SFX.startLoop) {
                            SFX.startLoop('normal-sliderslide', { gain: SLIDE_LOOP_GAIN });
                            // 谱面在这个滑条上标了 whistle（hitsound 位 2）时再叠一层
                            if (apTarget.hitSound & 2) {
                                SFX.startLoop('normal-sliderwhistle', { gain: SLIDE_WHISTLE_GAIN });
                            } else if (SFX.stopLoop) {
                                SFX.stopLoop('normal-sliderwhistle');
                            }
                        }
                    } else {
                        playSliderTail();
                        if (typeof SFX !== 'undefined' && SFX.stopLoop) {
                            SFX.stopLoop('normal-sliderslide');
                            SFX.stopLoop('normal-sliderwhistle');
                        }
                        passOsuObject(apTarget, now);
                        apTarget = null;
                    }
                } else if (apTarget.kind === 'spinner') {
                    const dur = apTarget.endTime - apTarget.timeMs;
                    if (now < apTarget.timeMs) {
                        apCursorX = smooth(apCursorX, OSU_W/2, 0.6, dt); apCursorY = smooth(apCursorY, OSU_H/2, 0.6, dt);
                    } else if (now <= apTarget.endTime) {
                        // 角度由绝对时间决定，与帧率无关；进度环与光标同步
                        const p = (now - apTarget.timeMs) / dur;
                        // 固定转速自转：1.5 圈/秒，不再按 BPM 凑圈数狂转
                        apSpinAngle = ((now - apTarget.timeMs) / 1000) * CFG.spinRps * Math.PI * 2;
                        const r = 135;
                        apCursorX = OSU_W/2 + Math.cos(apSpinAngle) * r;
                        apCursorY = OSU_H/2 + Math.sin(apSpinAngle) * r;
                        if (!apTarget.hitSoundPlayed) { playHitFeedbackSound(); apTarget.hitSoundPlayed = true; }
// 风声随进度渐强
                        if (!spinWind) startSpinWind();
                        if (spinWind) spinWind.gain.gain.setTargetAtTime(0.06 + 0.08 * p, audioCtx.currentTime, 0.25);
                    } else {
                        passOsuObject(apTarget, now);
                        apTarget = null;
                    }
                }
            } else {
                apCursorX = smooth(apCursorX, OSU_W/2, 0.05, dt); apCursorY = smooth(apCursorY, OSU_H/2, 0.05, dt);
            }

// 非转盘段淡出风声
            if (!(apTarget && apTarget.kind === 'spinner' && now >= apTarget.timeMs)) stopSpinWind();

            hitObjects.forEach(c => {
                if (c.status !== 'active') return;
                if (c === apTarget) return;
                if (now > (c.endTime || c.timeMs) + win50) {
                    passOsuObject(c, now);
                }
            });


}

// 生成滑条的 tick 时间表：每段都从路径起点按 tickDistance 打点，
// 靠近末端 velocity*10 的距离内不出 tick，折返段的路径进度要镜像。
function osuBuildSliderTicks(slider) {
    if (slider._tickTimes) return slider._tickTimes;

    const sm = (currentMap && currentMap.sliderMultiplier) || 1.4;
    const tickRate = (currentMap && currentMap.difficulty && currentMap.difficulty.SliderTickRate) || 1;
    const sv = (Number.isFinite(slider._sv) && slider._sv > 0) ? slider._sv : 1;
    const length = Math.max(1, Math.min(100000, slider.pixelLength || 0));
    const spanCount = Math.max(1, slider.repeat || 1);
    const spanDuration = slider.duration || (slider.endTime - slider.timeMs) / spanCount;

    const velocity = 100 * sm * sv / (slider._beatLen || 500);   // px/ms
    const tickDistance = Math.max(0, Math.min(length, 100 * sm * sv / tickRate));
    const minFromEnd = velocity * 10;                            // 末段 10ms 内不打点

    const times = [];
    if (tickDistance > 0) {
        for (let span = 0; span < spanCount; span++) {
            const reversed = span % 2 === 1;
            const spanStart = slider.timeMs + span * spanDuration;
            for (let d = tickDistance; d <= length; d += tickDistance) {
                if (d >= length - minFromEnd) break;
                const pathProgress = d / length;                  // 每段都从起点量
                const timeProgress = reversed ? 1 - pathProgress : pathProgress;
                times.push(spanStart + timeProgress * spanDuration);
            }
        }
    }
    times.sort((a, b) => a - b);
    slider._tickTimes = times;
    return times;
}

// 提前 60ms 把 tick 排进 audioCtx 时间线，避免落在帧边界上产生抖动
function osuPumpSliderTicks(slider, now) {
    const times = osuBuildSliderTicks(slider);
    if (!times.length) return;
    if (slider._nextTick === undefined) slider._nextTick = 0;
    if (slider._comboTick === undefined) slider._comboTick = 0;

    // 跳转后快速对齐到当前时刻
    while (slider._nextTick < times.length && times[slider._nextTick] < now - 300) slider._nextTick++;

    const horizon = now + audioCompMs + 60;
    while (slider._nextTick < times.length && times[slider._nextTick] <= horizon) {
        osuScheduleTick(times[slider._nextTick], now);
        slider._nextTick++;
    }

    // 连击在 tick 到点的帧才加（最多滞后一个预排窗口，听感无差别）
    while (slider._comboTick < times.length && times[slider._comboTick] <= now) {
        combo++;
        comboPopAt = now;
        slider._comboTick++;
    }
}

function osuScheduleTick(atMs, now) {
    if (isDraggingProgress || !audioCtx || !effectNode) return;
    const due = now + audioCompMs;
    const when = audioCtx.currentTime + (atMs - due) / (1000 * playRate);
    const at = Math.max(audioCtx.currentTime, when);
    if (typeof SFX !== 'undefined' && SFX.play('normal-slidertick', { at: at, jitter: true })) return;
    playSliderTick();
}

// 滑条 tick 间隔：osu! 的 tick 间距换算成时间就是 beatLength / SliderTickRate
function osuSliderTickMs(slider) {
    const rate = (currentMap && currentMap.difficulty && currentMap.difficulty.SliderTickRate) || 1;
    const beat = slider._beatLen || (currentMap && currentMap.bpm ? 60000 / currentMap.bpm : 500);
    return Math.max(30, beat / rate);
}

// 拖动进度条：滑行音不能延续到新位置
function beginOsuSeek() {
    if (typeof SFX !== 'undefined' && SFX.stopAllLoops) SFX.stopAllLoops();
    // tick 游标作废，由 osuPumpSliderTicks 在新位置附近重新对齐
    for (let i = 0; i < hitObjects.length; i++) {
        const o = hitObjects[i];
        if (o.kind === 'slider') { o._nextTick = 0; o._comboTick = 0; }
    }
}

registerMode({
    id: 0,
    key: 'osu',
    label: 'osu!standard',
    parse: parseOsuStandardText,
    configure: configureOsuMap,
    resetState: resetOsuModeState,
    beginSeek: beginOsuSeek,
    buildScene: buildOsuScene,
    update: updateOsuFrame,
    render: renderOsuScene,
    layout: layoutOsuMode,
    comboOf: osuComboOf,
    colorOf: osuColorOf,
    stats: osuStats
});
