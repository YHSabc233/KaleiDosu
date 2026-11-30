/* osu!standard 模式适配器：解析、难度参数、场景、推进、布局与统计。 */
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
    return (map.hitObjects || []).reduce(function (total, obj) {
        return total + (obj.kind === 'slider' ? (obj.repeat || 1) + 1 : 1);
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
    apTarget = null;
    apCursorX = 256;
    apCursorY = 192;
    apSpinAngle = 0;
    hitObjects = map.hitObjects.map(function (obj) {
        return { ...obj, status: 'active', fadeOutStartTime: 0, hitSoundPlayed: false, soundQueued: false, sliderStarted: false, currentTick: -1, lastTickIdx: -1 };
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
// 段内 tick：每 110ms 一声，靠近折返点跳过
                        const tickIdx = Math.floor(elapsed / CFG.sliderTickMs);
                        if (tickIdx > (apTarget.lastTickIdx === undefined ? -1 : apTarget.lastTickIdx)) {
                            apTarget.lastTickIdx = tickIdx;
                            const intoSeg = elapsed % apTarget.duration;
                            if (intoSeg > 70 && intoSeg < apTarget.duration - 70) playSliderTick();
                        }
                    } else {
                        playSliderTail();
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

registerMode({
    id: 0,
    key: 'osu',
    label: 'osu!standard',
    parse: parseOsuStandardText,
    configure: configureOsuMap,
    resetState: resetOsuModeState,
    buildScene: buildOsuScene,
    update: updateOsuFrame,
    render: renderOsuScene,
    layout: layoutOsuMode,
    comboOf: osuComboOf,
    colorOf: osuColorOf,
    stats: osuStats
});
