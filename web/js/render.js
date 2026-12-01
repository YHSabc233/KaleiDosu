/* 渲染：判定特效、音频合成、PixiJS、时钟 */
        // ================== 判定与特效 ==================
        function getSliderPingPongRatio(slider, now) {
            if (now <= slider.timeMs) return 0;
            if (now >= slider.endTime) return slider.repeat % 2 === 1 ? 1 : 0;
            const elapsed = now - slider.timeMs, idx = Math.floor(elapsed / slider.duration), prog = (elapsed % slider.duration) / slider.duration;
            return idx % 2 === 0 ? prog : 1 - prog;
        }
        function getSliderInterpolatedPos(slider, ratio) {
            if (!slider.points || slider.points.length < 2) return { x: slider.x, y: slider.y };
            const segs = slider.points.length - 1, target = Math.min(segs - 1, Math.floor(ratio * segs)), t = ratio * segs - target;
            return { x: slider.points[target].x + (slider.points[target + 1].x - slider.points[target].x) * t, y: slider.points[target].y + (slider.points[target + 1].y - slider.points[target].y) * t };
        }

        // ================== 音频合成 ==================
        // 一个短音：波形 + 起止频率 + 音量包络；打击音和滑条音都走这里
        function synthTone(opt) {
            if (!audioCtx || !effectNode) return;
            // opt.at：绝对 ctx 时刻，用于把音效精确对齐到物件到达，而不是对齐到当前帧
            const t = (opt.at != null && isFinite(opt.at)) ? Math.max(audioCtx.currentTime, opt.at) : audioCtx.currentTime;
            const dur = opt.dur || 0.05;
            const fd = opt.freqDur || dur;
            const o = audioCtx.createOscillator(), g = audioCtx.createGain();
            o.type = opt.type || 'sine';
            o.frequency.setValueAtTime(opt.from, t);
            if (opt.to && opt.to !== opt.from) o.frequency.exponentialRampToValueAtTime(opt.to, t + fd);
            g.gain.setValueAtTime(opt.gain, t);
            g.gain.exponentialRampToValueAtTime(opt.gainEnd != null ? opt.gainEnd : 0.001, t + dur);
            o.connect(g); g.connect(effectNode);
            o.start(t); o.stop(t + (opt.stop || dur + 0.01));
        }

        function sampleSetName(value) {
            return value === 2 ? 'soft' : value === 3 ? 'drum' : 'normal';
        }

        function usesArgonSampleSets() {
            return currentHitSoundType === 'argonpro' || currentHitSoundType === 'argon';
        }

        // hitsound 的基础音使用 normalSet，whistle / finish / clap 使用 additionSet。
        function normalHitKeyForMask(mask, normalSet, additionSet) {
            let suffix = 'hitnormal', set = normalSet;
            if (mask & 4) { suffix = 'hitfinish'; set = additionSet; }
            else if (mask & 8) { suffix = 'hitclap'; set = additionSet; }
            else if (mask & 2) { suffix = 'hitwhistle'; set = additionSet; }
            return sampleSetName(set) + '-' + suffix;
        }

        function resolveMapSoundKey(key, mask, normalSet, additionSet) {
            if (!key) return normalHitKeyForMask(mask, normalSet, additionSet);
            if (key.indexOf('taiko-big-') === 0) return key;
            if (key.indexOf('taiko-normal-') === 0) {
                const suffix = key.slice('taiko-normal-'.length);
                const set = /^(hitnormal)$/.test(suffix) ? normalSet : additionSet;
                return 'taiko-' + sampleSetName(set) + '-' + suffix;
            }
            return key;
        }

        // mask：谱面 hitsound 位（1=normal 2=whistle 4=finish 8=clap）。
        // key：模式专用键；normalSet / additionSet 由 .osu General、TimingPoints、HitObjects 合成。
        function playHitFeedbackSound(mask, at, key, normalSet, additionSet) {
            if (isDraggingProgress || !audioCtx || !effectNode) return;   // 拖动中不发声
            const m = (typeof mask === 'number' && mask > 0) ? mask : 1;
            // at：绝对 ctx 时刻；不传就立即发声（滑动折返、手动触发等路径）
            const base = (at != null && isFinite(at)) ? Math.max(audioCtx.currentTime, at) : audioCtx.currentTime;

            // 采样优先：自定义文件与 maimai 另有分支。
            if (typeof SFX !== 'undefined' && currentHitSoundType !== 'custom') {
                const selectedNormalSet = usesArgonSampleSets() ? normalSet : 1;
                const selectedAdditionSet = usesArgonSampleSets() ? additionSet : 1;
                if ((currentHitSoundType !== 'maimai' || !maimaiHitBuffer) && (usesArgonSampleSets() || currentHitSoundType === 'kaleidosu') && !key) {
                    // osu! 总是播放基础 hitnormal；whistle / finish / clap 按 additionSet 叠加。
                    SFX.play(sampleSetName(selectedNormalSet) + '-hitnormal', { at: base, jitter: true });
                    if (m & 2) SFX.play(sampleSetName(selectedAdditionSet) + '-hitwhistle', { at: base, jitter: true });
                    if (m & 4) SFX.play(sampleSetName(selectedAdditionSet) + '-hitfinish', { at: base, jitter: true });
                    if (m & 8) SFX.play(sampleSetName(selectedAdditionSet) + '-hitclap', { at: base, jitter: true });
                    return;
                }
                const sfxKey = currentHitSoundType === 'click' ? 'click'
                    : resolveMapSoundKey(key, m, selectedNormalSet, selectedAdditionSet);
                if (currentHitSoundType !== 'maimai' || !maimaiHitBuffer) {
                    if (SFX.play(sfxKey, { at: base, jitter: true })) return;
                }
            }

            if (currentHitSoundType === 'custom' && customHitSoundBuffer) {
                const src = audioCtx.createBufferSource(); src.buffer = customHitSoundBuffer; src.connect(effectNode); src.start(base); return;
            } else if (currentHitSoundType === 'custom' && customHitSound) return;

            if (currentHitSoundType === 'maimai') {
                if (maimaiHitBuffer) {
                    const src = audioCtx.createBufferSource(); src.buffer = maimaiHitBuffer; src.connect(effectNode); src.start(base); return;
                }
                loadMaimaiHitSound();
            }

            const now = base;
            try {
                if (currentHitSoundType === 'default' || (currentHitSoundType === 'maimai' && !maimaiHitBuffer)) { // 清脆打击
                    synthTone({ type: 'sine', from: 800, to: 200, gain: 0.86, gainEnd: 0.01, dur: 0.05, stop: 0.06, at: base });
                } else if (currentHitSoundType === 'soft') { // 柔和底鼓
                    synthTone({ type: 'sine', from: 150, to: 50, gain: 0.92, gainEnd: 0.01, dur: 0.1, stop: 0.15, at: base });
                } else if (currentHitSoundType === 'click') { // 机械脆响
                    synthTone({ type: 'square', from: 1200, gain: 0.62, gainEnd: 0.01, dur: 0.02, stop: 0.03, at: base });
                }

// 谱面 hitsound 分层叠加，不覆盖用户选择的音色
                if (m & 2) { // whistle 哨音
                    synthTone({ type: 'sine', from: 1750, gain: 0.32, gainEnd: 0.005, dur: 0.07, stop: 0.08, at: base });
                }
                if (m & 4) { // finish 重音收尾
                    synthTone({ type: 'triangle', from: 115, to: 45, gain: 0.82, gainEnd: 0.005, dur: 0.2, stop: 0.26, at: base });
                }
                if (m & 8) { // clap 拍手：短噪声簇
                    if (!noiseBuffer) {
                        const len = Math.floor(audioCtx.sampleRate * 0.12);
                        noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
                        const d = noiseBuffer.getChannelData(0);
                        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
                    }
                    const src = audioCtx.createBufferSource(), g = audioCtx.createGain();
                    src.buffer = noiseBuffer; g.gain.value = 0.5;
                    src.connect(g); g.connect(effectNode); src.start(now); src.stop(now + 0.12);
                }
            } catch (e) {}
        }

// 滑条 tick 音：音量远低于打击音
        function playSliderTick(sampleSet) {
            if (isDraggingProgress || !audioCtx || !effectNode) return;
            const tickSet = usesArgonSampleSets() ? sampleSetName(sampleSet) : 'normal';
            if (typeof SFX !== 'undefined' && SFX.play(tickSet + '-slidertick', { jitter: true })) return;
            const now = audioCtx.currentTime;
            try {
                synthTone({ type: 'square', from: 1650, to: 1250, gain: 0.05, dur: 0.03, freqDur: 0.018, stop: 0.035 });
            } catch (e) { }
        }

// 滑条尾音
        function playSliderTail(sampleSet, at) {
            if (isDraggingProgress || !audioCtx || !effectNode) return;
            const when = (at != null && isFinite(at)) ? Math.max(audioCtx.currentTime, at) : audioCtx.currentTime;
            // osu! 里滑条尾音是尾部 hitnormal，并沿用该物件的 normal sample set。
            if (typeof SFX !== 'undefined') {
                const tailSet = usesArgonSampleSets() ? sampleSetName(sampleSet) : 'normal';
                const tailKey = currentHitSoundType === 'custom' ? null
                    : currentHitSoundType === 'click' ? 'click' : tailSet + '-hitnormal';
                if (tailKey && SFX.play(tailKey, { at: when, gain: 0.75, jitter: true })) return;
            }
            if (typeof SFX !== 'undefined' && SFX.play('tail', { at: when })) return;
            try {
                synthTone({ type: 'sine', from: 700, to: 330, gain: 0.26, dur: 0.1, freqDur: 0.08, stop: 0.13, at: when });
            } catch (e) { }
        }

// 转盘风声：带通白噪声，音量随进度渐强
        function startSpinWind() {
            if (!audioCtx || !effectNode || spinWind) return;
            try {
                const len = Math.floor(audioCtx.sampleRate * 2);
                const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
                const d = buf.getChannelData(0);
                for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
                const src = audioCtx.createBufferSource(); src.buffer = buf; src.loop = true;
                const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass';
                bp.frequency.value = 620; bp.Q.value = 0.75;
                const g = audioCtx.createGain(); g.gain.value = 0.0001;
                src.connect(bp); bp.connect(g); g.connect(effectNode); src.start();
                g.gain.linearRampToValueAtTime(0.09, audioCtx.currentTime + 0.35);
                spinWind = { src, gain: g, filter: bp };
            } catch (e) { }
        }

        function stopSpinWind() {
            if (!spinWind || !audioCtx) { spinWind = null; return; }
            const s = spinWind; spinWind = null;
            try {
                const t = audioCtx.currentTime;
                s.gain.gain.cancelScheduledValues(t);
                s.gain.gain.setValueAtTime(s.gain.gain.value, t);
                s.gain.gain.linearRampToValueAtTime(0.0001, t + 0.28);
                s.src.stop(t + 0.32);
            } catch (e) { }
        }

        function addHitBurstAnimation(ox, oy, color, now) {
            hitBursts.push({ ox, oy, color, startTime: now });
        }

        // ================== 渲染（PixiJS） ==================
        // 渲染模式开关：?gl=safe 关掉 MSAA、缓冲退回 1x、不要求高性能 GPU
        // 用于排查某些浏览器（Firefox）刷新时 GPU 进程崩溃的问题
        const GL_MODE = (new URLSearchParams(location.search).get('gl') || '').toLowerCase();
        const GL_SAFE = GL_MODE === 'safe';
        const GL_DPR_CAP = GL_SAFE ? 1 : 2;

        let pixiApp = null, pixiBgFill, pixiBgSprite, pixiBgDim, pixiWorld;
        let pixiFollow, pixiObjLayer, pixiBurstLayer, pixiScreen;
        let pixiKiai, pixiCombo, pixiComboNum, pixiComboX, pixiCursor, pixiProgress, pixiPerf;
        let pixiBreak, pixiBreakCount, pixiBreakLine, pixiBreakDim;
        let pixiSceneMap = null, pixiNodes = [], pixiDigitCache = null;
        let sliderAtlas = null;

        function pixiFail(msg) {
            if (document.getElementById('pixi-fail')) return;
            const d = document.createElement('div');
            d.id = 'pixi-fail';
            d.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(10,10,14,.94);color:#e8e9ee;font:14px/1.8 -apple-system,"PingFang SC",sans-serif;text-align:center;padding:24px;pointer-events:none';
            d.innerHTML = '<div style="pointer-events:auto;background:rgba(10,10,14,.96);border:1px solid rgba(255,255,255,.12);border-radius:0;padding:18px 20px;max-width:420px"><b>这台设备没能启动 WebGL 渲染</b><br><span style="color:#9a9aa8">' + msg +
                '<br>请换用较新的浏览器（Chrome / Edge / Safari），或在浏览器设置里确认没有关闭硬件加速。</span></div>';
            document.body.appendChild(d);
        }

        function initPixi() {
            try {
            pixiApp = new PIXI.Application({
                view: els.canvas,
                width: Math.max(2, els.canvas.width || 800),
                height: Math.max(2, els.canvas.height || 600),
                backgroundAlpha: 0,
                antialias: !GL_SAFE && (window.devicePixelRatio || 1) <= 1.25,   // 高 DPR 下 MSAA 显存太贵
                resolution: 1,
                autoStart: false,
                powerPreference: GL_SAFE ? 'default' : 'high-performance',
            });
            if (pixiApp.renderer.events) pixiApp.renderer.events.autoPreventDefault = false;
            try {
                const gl = pixiApp.renderer.gl;
                console.info('[render]', 'gl=' + (gl ? (gl.getParameter(gl.VERSION) || '?') : 'none'),
                    'maxTex=' + (gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : '?'),
                    'dpr=' + (window.devicePixelRatio || 1), 'mode=' + (GL_SAFE ? 'safe' : 'default'));
            } catch (e) {}
            const stage = pixiApp.stage;

            pixiBgFill = new PIXI.Graphics();
            pixiBgFill.beginFill(0x0d0d11, 1).drawRect(0, 0, 800, 600).endFill();
            pixiBgSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
            pixiBgSprite.visible = false;
            pixiBgDim = new PIXI.Graphics();
            pixiBgDim.beginFill(0x000000, 1).drawRect(0, 0, 800, 600).endFill();
            pixiBgDim.alpha = 0;

            pixiWorld = new PIXI.Container();
            pixiFollow = new PIXI.Graphics();
            pixiObjLayer = new PIXI.Container();
            pixiBurstLayer = new PIXI.Container();
            pixiWorld.addChild(pixiFollow, pixiObjLayer, pixiBurstLayer);
            // 注意：BREAK 在 initPixi 里 addChild 到 world，见下方 addChildAt(0)

            pixiBreak = new PIXI.Container();
            const bLabel = new PIXI.Text('B R E A K', {
                fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: '600', fontSize: 11,
                fill: 0xffffff
            });
            bLabel.anchor.set(0.5); bLabel.alpha = 0.55; bLabel.y = -46;
            pixiBreakLine = new PIXI.Graphics();
            pixiBreakCount = new PIXI.Text('', {
                fontFamily: 'JetBrains Mono, monospace', fontWeight: 'bold', fontSize: 30, fill: 0xffffff
            });
            pixiBreakCount.anchor.set(0.5); pixiBreakCount.y = 30;
            pixiBreak.addChild(bLabel, pixiBreakLine, pixiBreakCount);
            pixiBreak.position.set(OSU_W / 2, OSU_H / 2);
            pixiBreak.visible = false;
            pixiWorld.addChildAt(pixiBreak, 0);   // 原版 BREAK 在物件之下

            pixiScreen = new PIXI.Container();
            pixiKiai = new PIXI.Graphics();
            pixiCombo = new PIXI.Container();
            pixiComboNum = new PIXI.Text('', {
                fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: 'bold', fontSize: 48,
                fill: 0xffffff, stroke: 0x000000, strokeThickness: 6, lineJoin: 'round'
            });
            pixiComboNum.anchor.set(0, 1);
            pixiComboX = new PIXI.Text('x', {
                fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: 'bold', fontSize: 24,
                fill: 0xffffff, stroke: 0x000000, strokeThickness: 4, lineJoin: 'round'
            });
            pixiComboX.anchor.set(0, 1);
            pixiComboX.alpha = 0.82;
            pixiCombo.addChild(pixiComboNum, pixiComboX);
            pixiCursor = new PIXI.Graphics();
            pixiCursor.beginFill(0xffffff, 1).lineStyle(1.6, 0x000000, 0.6).drawCircle(0, 0, 6).endFill();
            pixiCursor.lineStyle(1.6, 0xffffff, 0.55).drawCircle(0, 0, 15.5);
            pixiProgress = new PIXI.Graphics();
            pixiPerf = new PIXI.Text('', { fontFamily: 'monospace', fontSize: 12, fill: 0x8ee08e });
            pixiPerf.anchor.set(1, 1);
            pixiBreakDim = new PIXI.Graphics();
            pixiBreakDim.beginFill(0x000000, 1).drawRect(0, 0, 800, 600).endFill();
            pixiBreakDim.alpha = 0; pixiBreakDim.visible = false;
            pixiScreen.addChild(pixiBreakDim, pixiKiai, pixiCursor, pixiCombo, pixiProgress, pixiPerf);

            stage.addChild(pixiBgFill, pixiBgSprite, pixiBgDim, pixiWorld, pixiScreen);
            layoutCurrentMode(pixiApp.renderer.width, pixiApp.renderer.height);
            els.canvas.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
                pixiFail('WebGL 上下文丢失（设备/浏览器不支持或显存不足）');
            });
            } catch (err) {
                pixiFail('初始化失败：' + err.message);
            }
        }

        function layoutPixi(w, h) {
            if (!pixiBgFill) return;
            pixiBgFill.clear(); pixiBgFill.beginFill(0x0d0d11, 1).drawRect(0, 0, w, h).endFill();
            pixiBgDim.clear(); pixiBgDim.beginFill(0x000000, 1).drawRect(0, 0, w, h).endFill();
            if (pixiBreakDim) { pixiBreakDim.clear(); pixiBreakDim.beginFill(0x000000, 1).drawRect(0, 0, w, h).endFill(); }
            pixiPerf.position.set(w - 15, h - 12);
        }

        // 数字贴图集：每个难度只生成一次，避免上千个 Text 纹理
        function digitAtlas(fs) {
            if (pixiDigitCache && pixiDigitCache.fs === fs) return pixiDigitCache;
            const cell = Math.ceil(fs * 0.72), ch = Math.ceil(fs * 1.3);
            const cv = document.createElement('canvas');
            cv.width = cell * 10; cv.height = ch;
            const c = cv.getContext('2d');
            c.font = `bold ${fs}px 'Segoe UI', Arial, sans-serif`;
            c.textAlign = 'center'; c.textBaseline = 'middle';
            c.lineWidth = Math.max(2, fs * 0.16); c.strokeStyle = 'rgba(0,0,0,.68)'; c.fillStyle = '#f2f2f6';
            for (let i = 0; i < 10; i++) {
                const x = i * cell + cell / 2;
                c.strokeText(String(i), x, ch / 2);
                c.fillText(String(i), x, ch / 2);
            }
            const base = PIXI.BaseTexture.from(cv, { resolution: 1 });
            base.update();
            const tex = [];
            for (let i = 0; i < 10; i++) tex.push(new PIXI.Texture(base, new PIXI.Rectangle(i * cell, 0, cell, ch)));
            pixiDigitCache = { fs, cell, h: ch, tex };
            return pixiDigitCache;
        }

        function makeNumber(num, fs) {
            const a = digitAtlas(fs);
            const box = new PIXI.Container();
            const str = String(num == null ? '' : num);
            const step = a.cell * 0.88;
            for (let i = 0; i < str.length; i++) {
                const d = str.charCodeAt(i) - 48;
                if (d < 0 || d > 9) continue;
                const sp = new PIXI.Sprite(a.tex[d]);
                sp.anchor.set(0.5);
                sp.position.set((i - (str.length - 1) / 2) * step, 0);
                box.addChild(sp);
            }
            return box;
        }

        // Pixi 对颜色字符串的解析在部分版本不一致，统一转成数值
        function colNum(c) {
            try { return PIXI.Color.shared.setValue(c).toNumber(); } catch (e) { return 0xffffff; }
        }

        function makeCircleNode(o) {
            const r = radius, col = comboColorOf(o);
            const cont = new PIXI.Container();
            cont.position.set(o.x, o.y);
            const g = new PIXI.Graphics();
            const lw = Math.max(2, r * 0.095);
            const cnum = colNum(col);
            g.lineStyle(lw * 1.9, 0x000000, 0.42).drawCircle(0, 0, r);
            g.beginFill(cnum, 1).drawCircle(0, 0, r).endFill();
            g.lineStyle(lw, 0xffffff, 0.85).drawCircle(0, 0, r);
            const approach = new PIXI.Graphics();
            approach.lineStyle(Math.max(2, r * 0.09), cnum, 1).drawCircle(0, 0, r);
            const num = makeNumber(o.comboNumber, Math.max(8, Math.floor(r * 0.62)));
            cont.addChild(g, num, approach);
            return { cont, approach, num, o };
        }

        function addReverseArrow(parent, end, prev, r, color) {
            const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
            const box = new PIXI.Container();
            box.position.set(end.x, end.y); box.rotation = ang;
            const g = new PIXI.Graphics();
            g.beginFill(color || 0xffffff, 1).lineStyle(2, 0xffffff, 1).drawCircle(0, 0, r * 0.62).endFill();
            g.lineStyle(Math.max(2, r * 0.07), 0xffffff, 1);
            g.moveTo(r * 0.2, -r * 0.25); g.lineTo(-r * 0.15, 0); g.lineTo(r * 0.2, r * 0.25);
            box.addChild(g);
            parent.addChild(box);
        }

        // 把整条滑条烘到一张贴图上：轨道、白边、圆头、箭头一次画完，
        // 淡出时整张图一起变透明，不会出现各层速度不一致的方块感。
        function buildSliderAtlas() {
            if (sliderAtlas && sliderAtlas.base) { try { sliderAtlas.base.destroy(true); } catch (e) {} }
            sliderAtlas = null;
            if (!currentMap) return;
            const sliders = currentMap.hitObjects.filter(o => o.kind === 'slider' && o.points && o.points.length >= 2);
            if (!sliders.length) return;
            const half = (radius * 1.78 + Math.max(3, radius * 0.1)) / 2;
            const margin = half + 4;
            const items = sliders.map(o => {
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                for (const q of o.points) { if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x; if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y; }
                return { o, minX: minX - margin, minY: minY - margin, w: maxX - minX + margin * 2, h: maxY - minY + margin * 2 };
            });
            const SIZE = 2048;
            let S = Math.min(2, Math.max(0.7, viewScale));
            let packed = null;
            for (let attempt = 0; attempt < 7 && !packed; attempt++) {
                const scaled = items.map(it => ({ it, sw: Math.max(1, Math.ceil(it.w * S)), sh: Math.max(1, Math.ceil(it.h * S)) }))
                    .sort((a, b) => b.sh - a.sh);
                let x = 0, y = 0, rowH = 0, ok = true;
                for (const r of scaled) {
                    if (x + r.sw > SIZE) { x = 0; y += rowH; rowH = 0; }
                    if (y + r.sh > SIZE) { ok = false; break; }
                    r.x = x; r.y = y; x += r.sw; rowH = Math.max(rowH, r.sh);
                }
                if (ok) packed = scaled; else S *= 0.8;
            }
            if (!packed) return;

            const cv = document.createElement('canvas'); cv.width = SIZE; cv.height = SIZE;
            const c = cv.getContext('2d');
            const trace = (pts) => {
                c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
                for (let i = 1; i < pts.length - 1; i++) {
                    const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
                    c.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
                }
                const L = pts[pts.length - 1]; c.lineTo(L.x, L.y);
            };
            const drawArrow = (end, prev, rs, color) => {
                const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
                c.save(); c.translate(end.x, end.y); c.rotate(ang);
                c.beginPath(); c.arc(0, 0, rs * 0.62, 0, Math.PI * 2); c.fillStyle = color; c.fill();
                c.strokeStyle = '#fff'; c.lineWidth = 2 / viewScale; c.stroke();
                c.beginPath(); c.moveTo(rs * 0.2, -rs * 0.25); c.lineTo(-rs * 0.15, 0); c.lineTo(rs * 0.2, rs * 0.25);
                c.strokeStyle = '#fff'; c.lineWidth = 3 / viewScale; c.lineCap = 'round'; c.stroke();
                c.restore();
            };

            for (const r of packed) {
                const o = r.it.o, pts = o.points, col = comboColorOf(o);
                c.save();
                c.translate(r.x - r.it.minX * S, r.y - r.it.minY * S);
                c.scale(S, S);
                c.lineCap = 'round'; c.lineJoin = 'round';
                trace(pts);
                c.lineWidth = radius * 1.78 + Math.max(3, radius * 0.1); c.strokeStyle = 'rgba(0,0,0,.35)'; c.stroke();
                c.lineWidth = radius * 1.78; c.strokeStyle = 'rgba(255,255,255,.88)'; c.stroke();
                c.lineWidth = radius * 1.6; c.strokeStyle = col; c.stroke();

                const end = pts[pts.length - 1];
                c.beginPath(); c.arc(end.x, end.y, radius * 0.85, 0, Math.PI * 2);
                c.strokeStyle = 'rgba(255,255,255,.38)'; c.lineWidth = Math.max(1.5, radius * 0.05); c.stroke();

                if (o.repeat > 1) {
                    drawArrow(pts[pts.length - 1], pts[pts.length - 2], radius, col);
                    if (o.repeat > 2) drawArrow(pts[0], pts[1], radius, col);
                }
                c.restore();
            }

            const base = PIXI.BaseTexture.from(cv, { resolution: 1 });
            const entries = new Map();
            for (const r of packed) {
                entries.set(r.it.o, {
                    tex: new PIXI.Texture(base, new PIXI.Rectangle(r.x, r.y, r.sw, r.sh)),
                    x: r.it.minX, y: r.it.minY, w: r.it.w, h: r.it.h
                });
            }
            sliderAtlas = { base, entries, S };
        }

        function makeSliderNode(o) {
            const r = radius, col = comboColorOf(o), pts = o.points || [];
            const cont = new PIXI.Container();
            if (pts.length < 2) return makeCircleNode(o);

            const cnum = colNum(col);
            const entry = sliderAtlas && sliderAtlas.entries.get(o);
            if (entry) {
                const sp = new PIXI.Sprite(entry.tex);
                sp.position.set(entry.x, entry.y);
                sp.width = entry.w; sp.height = entry.h;
                cont.addChild(sp);
            } else {
                cont.addChild(makeCircleNode(o).cont);
            }

            const head = makeCircleNode(o);
            head.cont.visible = false;
            cont.addChild(head.cont);

            const ball = new PIXI.Container();
            const follow = new PIXI.Graphics();
            follow.lineStyle(Math.max(2, r * 0.14), 0xffffff, 0.16).drawCircle(0, 0, r * 2.3);
            const dot = new PIXI.Graphics();
            dot.lineStyle(Math.max(2, r * 0.1) * 1.9, 0x000000, 0.4).drawCircle(0, 0, r * 0.6);
            dot.beginFill(cnum, 1).drawCircle(0, 0, r * 0.6).endFill();
            dot.lineStyle(Math.max(2, r * 0.1), 0xffffff, 0.88).drawCircle(0, 0, r * 0.6);
            ball.addChild(follow, dot);
            ball.visible = false;
            cont.addChild(ball);

            return { cont, head, ball, follow, o };
        }

        function makeSpinnerNode(o) {
            const cont = new PIXI.Container();
            cont.position.set(OSU_W / 2, OSU_H / 2);
            const base = new PIXI.Graphics();
            base.beginFill(0x000000, 0.42).drawCircle(0, 0, 150).endFill();
            base.lineStyle(1, 0xffffff, 0.14);
            for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
                base.moveTo(Math.cos(a) * 138, Math.sin(a) * 138);
                base.lineTo(Math.cos(a) * 150, Math.sin(a) * 150);
            }
            base.lineStyle(5, 0xffffff, 0.18).drawCircle(0, 0, 134);
            const prog = new PIXI.Graphics();
            const spin = new PIXI.Text('SPIN', { fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: 'bold', fontSize: 12, fill: 0xffffff });
            spin.alpha = 0.48; spin.anchor.set(0.5); spin.y = -32;
            const count = new PIXI.Text('', { fontFamily: 'JetBrains Mono, monospace', fontWeight: 'bold', fontSize: 34, fill: 0xffffff });
            count.anchor.set(0.5); count.y = 2;
            for (let q = 0; q < 3; q++) {
                const ang = -Math.PI / 2 + q * (Math.PI * 2 / 3);
                const a = new PIXI.Graphics();
                a.beginFill(0xffffff, 0.4);
                a.moveTo(6.5, 0); a.lineTo(-4, 4.4); a.lineTo(-4, -4.4); a.closePath(); a.endFill();
                a.position.set(Math.cos(ang) * 118, Math.sin(ang) * 118);
                a.rotation = ang + Math.PI / 2;
                cont.addChild(a);
            }
            cont.addChild(base, prog, spin, count);
            return { cont, prog, count, o };
        }

        function buildOsuScene() {
            if (!currentMap || !pixiObjLayer) return;
            // taiko 可能把屏外节点暂时移出 display tree；切回 standard 时也释放这些缓存。
            for (const node of pixiNodes) {
                if (node && node.cont && !node.cont.parent) { try { node.cont.destroy({ children: true }); } catch (e) {} }
            }
            pixiObjLayer.removeChildren().forEach(c => c.destroy({ children: true }));
            pixiBurstLayer.removeChildren().forEach(c => c.destroy());
            clearHitBursts();
            pixiNodes = [];
            pixiSceneMap = currentMap;
            buildSliderAtlas();
            const arr = currentMap.hitObjects || [];
            pixiNodes = new Array(arr.length);
            // 倒序添加：先出现的物件在更上层，和 Canvas2D 的绘制顺序一致
            for (let i = arr.length - 1; i >= 0; i--) {
                const o = arr[i];
                let node;
                try {
                    node = o.kind === 'slider' ? makeSliderNode(o) : o.kind === 'spinner' ? makeSpinnerNode(o) : makeCircleNode(o);
                } catch (e) { node = makeCircleNode(o); }
                pixiNodes[i] = node;
                pixiObjLayer.addChild(node.cont);
            }
        }

        function clearHitBursts() {
            for (const b of hitBursts) { if (b.node) { try { b.node.destroy(); } catch (e) {} b.node = null; } }
            hitBursts = [];
            if (pixiBurstLayer) pixiBurstLayer.removeChildren().forEach(c => { try { c.destroy(); } catch (e) {} });
        }

        function renderHitBursts(now) {
            const dur = 250;
            hitBursts = hitBursts.filter(b => {
                const p = (now - b.startTime) / dur;
                if (p > 1 || p < 0) { if (b.node) { b.node.destroy(); b.node = null; } return false; }
                if (!b.node) {
                    b.node = new PIXI.Graphics();
                    b.node.lineStyle(Math.max(1, radius * 0.2), 0xffffff, 0.85).drawCircle(0, 0, radius);
                    b.node.position.set(b.ox, b.oy);
                    pixiBurstLayer.addChild(b.node);
                }
                b.node.alpha = (1 - p) * 0.85;
                b.node.scale.set(1 + p * 1.7);
                return true;
            });
        }

        function drawFollowPixi(now) {
            pixiFollow.clear();
            if (!hitObjects || hitObjects.length < 2) return;
            const gap = Math.max(42, radius * 2.0);
            const len = Math.max(5.5, radius * 0.30), wid = len * 0.78;
            for (let i = 0; i < hitObjects.length - 1; i++) {
                const b = hitObjects[i + 1];
                const appearAt = b.timeMs - approachTime;
                if (now < appearAt) break;
                if (now > b.timeMs + 90) continue;
                const a = hitObjects[i];
                if (a.kind === 'spinner' || b.kind === 'spinner') continue;
                const pa = (a.kind === 'slider' && a.points && a.points.length) ? a.points[a.points.length - 1] : a;
                const dx = b.x - pa.x, dy = b.y - pa.y, dist = Math.hypot(dx, dy);
                if (dist < gap * 1.2) continue;
                const ang = Math.atan2(dy, dx);
                const n = Math.min(14, Math.floor(dist / gap));
                const alpha = 0.44 * Math.min(1, (now - appearAt) / 320) * Math.min(1, Math.max(0, (b.timeMs + 90 - now) / 160));
                if (alpha <= 0.02) continue;
                const ux = Math.cos(ang), uy = Math.sin(ang);
                for (let k = 1; k <= n; k++) {
                    const t = k / (n + 1);
                    const px = pa.x + dx * t, py = pa.y + dy * t;
                    pixiFollow.beginFill(0xffffff, alpha);
                    pixiFollow.moveTo(px + ux * len * 0.6, py + uy * len * 0.6);
                    pixiFollow.lineTo(px - ux * len * 0.4 - uy * wid * 0.5, py - uy * len * 0.4 + ux * wid * 0.5);
                    pixiFollow.lineTo(px - ux * len * 0.4 + uy * wid * 0.5, py - uy * len * 0.4 - ux * wid * 0.5);
                    pixiFollow.closePath();
                    pixiFollow.endFill();
                }
            }
        }

        function drawKiaiPixi(w, h, now) {
            const beat = (currentMap && currentMap.bpm) ? 60000 / currentMap.bpm : 500;
            const phase = (((now % beat) + beat) % beat) / beat;
            const pulse = Math.pow(1 - phase, 2.4);
            const a = 0.05 + 0.15 * pulse;      // 比之前淡：峰值 0.20（原 0.39）
            const th = Math.max(26, Math.min(w, h) * 0.14);
            const steps = 16;
            pixiKiai.clear();
            for (let s = 0; s < steps; s++) {
                const al = a * (1 - s / steps);
                const y0 = s * th / steps, y1 = (s + 1) * th / steps;
                // 只保留左右两侧光带，上下不画
                pixiKiai.beginFill(0xff66aa, al).drawRect(y0, 0, y1 - y0, h).endFill();
                pixiKiai.beginFill(0xff66aa, al).drawRect(w - y1, 0, y1 - y0, h).endFill();
            }
        }

        function renderPixiBackground(w, h) {
            const showVid = els.videoEnable.checked;
            const dim = parseFloat(els.bgDim.value);
            if (showVid && videoBlobUrl) {
                els.bgVideo.style.opacity = 1 - dim;
                pixiBgFill.visible = false; pixiBgSprite.visible = false;
                pixiBgDim.alpha = dim * 0.5;
            } else if (bgImage) {
                els.bgVideo.style.opacity = 0;
                if (pixiBgSprite.__img !== bgImage) {
                    pixiBgSprite.texture = PIXI.Texture.from(bgImage);
                    pixiBgSprite.__img = bgImage;
                }
                const iw = bgImage.width || w, ih = bgImage.height || h;
                const sc = Math.max(w / iw, h / ih);
                pixiBgSprite.visible = true;
                pixiBgSprite.width = iw * sc; pixiBgSprite.height = ih * sc;
                pixiBgSprite.position.set((w - iw * sc) / 2, (h - ih * sc) / 2);
                pixiBgFill.visible = false;
                pixiBgDim.alpha = dim;
            } else {
                els.bgVideo.style.opacity = 0;
                pixiBgSprite.visible = false; pixiBgFill.visible = true;
                pixiBgDim.alpha = 0;
            }
        }

        function renderOsuScene(now) {
            if (!pixiApp) return;
            const w = pixiApp.renderer.width, h = pixiApp.renderer.height;
            renderPixiBackground(w, h);

            let kiaiNow = false;
            if (currentMap && currentMap.kiai) {
                for (const k of currentMap.kiai) { if (now >= k.start && now < k.end) { kiaiNow = true; break; } }
            }
            const kiaiBadge = document.getElementById('kiai-badge');
            if (kiaiBadge) kiaiBadge.style.display = (kiaiNow && !pureMode) ? 'inline-flex' : 'none';

            pixiWorld.visible = true; pixiScreen.visible = true;
            pixiWorld.position.set(viewOffsetX, viewOffsetY);
            pixiWorld.scale.set(viewScale);

            if (pixiSceneMap !== currentMap || pixiNodes.length !== hitObjects.length) buildPixiScene();

            // BREAK：0.35 遮罩 + 细线 + 倒计时，250ms 淡入淡出
            let breakAlpha = 0, breakRemain = 0, breakLeft = 0;
            for (const b of breaks) {
                if (now >= b.start && now <= b.end) {
                    breakAlpha = Math.min(1, (now - b.start) / 250, (b.end - now) / 250);
                    breakRemain = (b.end - now) / Math.max(1, b.end - b.start);
                    breakLeft = b.end - now;
                    break;
                }
            }
            pixiBreakDim.visible = breakAlpha > 0;
            pixiBreakDim.alpha = 0.35 * breakAlpha;
            pixiBreak.visible = breakAlpha > 0;
            pixiBreak.alpha = breakAlpha;
            if (breakAlpha > 0) {
                pixiBreakLine.clear();
                pixiBreakLine.beginFill(0xffffff, 0.16).drawRect(-75, -11, 150, 2).endFill();
                // 从中间向两侧同时缩短
                const half = 75 * breakRemain;
                pixiBreakLine.beginFill(0xffffff, 0.78).drawRect(-half, -11, half * 2, 2).endFill();
                pixiBreakCount.text = String(Math.ceil(breakLeft / 1000)).padStart(2, '0');
            }

            drawFollowPixi(now);

            for (let i = 0; i < pixiNodes.length; i++) {
                const node = pixiNodes[i], c = hitObjects[i];
                if (!c) continue;
                const spawn = now - (c.timeMs - approachTime);
                if (spawn < 0) { node.cont.visible = false; continue; }
                let alpha = 1; const ani = 150;
                if (c.status === 'active') {
                    if (spawn < ani) alpha = spawn / ani;
                    if (now > (c.endTime || c.timeMs) + win50) { node.cont.visible = false; continue; }
                } else {
                    const fade = now - c.fadeOutStartTime;
                    if (fade > ani || fade < 0) { node.cont.visible = false; continue; }
                    alpha = 1 - fade / ani;
                }
                node.cont.visible = true;
                node.cont.alpha = alpha;
                const dead = c.status !== 'active';
                node.cont.tint = dead ? 0x9a9aa2 : 0xffffff;

                if (c.kind === 'circle') {
                    node.approach.visible = !dead && now <= c.timeMs;
                    if (node.approach.visible) {
                        const ratio = (c.timeMs - now) / approachTime;
                        node.approach.scale.set(1 + ratio * 2);
                    }
                } else if (node.ball) {
                    const headActive = now < c.timeMs;
                    node.head.cont.visible = headActive;
                    if (headActive) {
                        const ratio = (c.timeMs - now) / approachTime;
                        node.head.approach.visible = true;
                        node.head.approach.scale.set(1 + ratio * 2);
                    }
                    node.ball.visible = now >= c.timeMs && now <= c.endTime;
                    if (node.ball.visible && c.points) {
                        const pos = getSliderInterpolatedPos(c, getSliderPingPongRatio(c, now));
                        node.ball.position.set(pos.x, pos.y);
                    }
                } else if (node.prog) {
                    const progress = now < c.timeMs ? 0 : Math.min(1, (now - c.timeMs) / (c.endTime - c.timeMs));
                    node.prog.clear();
                    if (progress > 0.001) {
                        node.prog.lineStyle(5, 0xffffff, 1);
                        node.prog.moveTo(0, -134);
                        node.prog.arc(0, 0, 134, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
                    }
                    node.count.text = String(Math.max(0, Math.ceil(((c.endTime - now) / 1000) * CFG.spinRps)));
                }
            }

            renderHitBursts(now);

            pixiCursor.visible = gameActive;
            pixiCursor.alpha = 1 - breakAlpha;
            if (gameActive) {
                pixiCursor.position.set(viewOffsetX + apCursorX * viewScale, viewOffsetY + apCursorY * viewScale);
            }

            pixiKiai.visible = kiaiNow && !pureMode && !!(els.kiaiFx && els.kiaiFx.checked);
            if (pixiKiai.visible) drawKiaiPixi(w, h, now);

            pixiCombo.visible = combo >= 2 && !pureMode;
            pixiCombo.alpha = 1 - 0.7 * breakAlpha;
            if (pixiCombo.visible) {
                const fs = Math.round(Math.min(h * 0.085, w * 0.065));
                if (pixiComboNum.style.fontSize !== fs) {
                    pixiComboNum.style.fontSize = fs;
                    pixiComboNum.style.strokeThickness = Math.max(3, fs * 0.14);
                    const fs2 = Math.round(fs * 0.52);
                    pixiComboX.style.fontSize = fs2;
                    pixiComboX.style.strokeThickness = Math.max(2, fs2 * 0.14);
                }
                pixiComboNum.text = String(combo);
                pixiComboX.position.set(pixiComboNum.width + fs * 0.04, 0);
                const pad = Math.round(Math.min(w, h) * 0.016);   // 再贴近左下角一点
                pixiCombo.position.set(pad, h - pad);
                const age = Math.max(0, now - comboPopAt);
                const popOn = !els.comboPop || els.comboPop.checked;
                pixiCombo.scale.set(popOn ? 1 + 0.22 * Math.exp(-age / 140) : 1);
            }

            pixiProgress.clear();
            if (audio && audio.duration) {
                const p = audio.currentTime / audio.duration;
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

        function renderStaticBlank() {
            if (!pixiApp) return;
            pixiWorld.visible = false;
            pixiScreen.visible = false;
            pixiBgSprite.visible = false;
            pixiBgDim.alpha = 0;
            pixiBgFill.visible = true;
            pixiApp.render();
        }

        // 刷新时上一个页面的 GL 上下文可能还没回收，直接再建一个容易把 GPU 进程搞崩：
        // 先等 load、再等两帧，同时提供兜底与显式释放。
        let pixiBooted = false;
        function bootPixi() {
            if (pixiBooted) return;
            pixiBooted = true;
            initPixi();
            if (pixiApp) {
                fitCanvas();
                if (currentMap && !pixiSceneMap) { try { buildPixiScene(); } catch (e) {} }
                if (!gameActive) renderStaticBlank();
            }
        }
        function schedulePixiBoot() {
            const go = () => requestAnimationFrame(() => requestAnimationFrame(bootPixi));
            if (document.readyState === 'complete') go();
            else window.addEventListener('load', go, { once: true });
            setTimeout(() => { if (!pixiBooted) bootPixi(); }, 3000);   // 兜底：极端情况下也把画面起来
        }
        schedulePixiBoot();
        window.addEventListener('pagehide', e => {
            if (e.persisted) return;      // bfcache 恢复时别把上下文拆了
            try {
                if (pixiApp) { pixiApp.destroy(true, { children: true, texture: true, baseTexture: true }); }
            } catch (err) {}
            pixiApp = null;
        });

        // ================== 时钟 ==================
        // 默认单一来源：Web Audio 的 ctx 时钟就是音频输出时钟，直接读播放器位置
        // （buffer 偏移 + ctx 差值），不再用 rAF 外推 + 每 500ms 校准。
        // ?clock=legacy 可退回旧实现（外推 + 校准，死区 15ms），便于 A/B。
        const CLOCK_LEGACY = (new URLSearchParams(location.search).get('clock') || '').toLowerCase() === 'legacy';

        function chartTimeNow(timestamp) {
            if (!CLOCK_LEGACY) {
                const pos = audio ? audio.currentTime * 1000 : 0;
                return pos + globalOffset - audioCompMs;
            }
            if (performance.now() >= nextCalibAt && audio.currentTime > 0.03) {
                nextCalibAt = performance.now() + 500;
                const aMs = audio.currentTime * 1000;
                const wallMs = startAudioTime + (timestamp - startTimeStamp) * playRate;
                const err = wallMs - aMs;
                if (!clockAnchored || Math.abs(err) > 15) {
                    startTimeStamp += err / playRate;
                    clockAnchored = true;
                }
            }
            return startAudioTime + (timestamp - startTimeStamp) * playRate + globalOffset - audioCompMs;
        }

        // ================== 四模式共用 HUD ==================
        // 连击、底部进度条、性能角标：各模式 render 里重复过一遍，统一到这里。
        function drawSharedOverlay(now, width, height, opts) {
            const alpha = (opts && opts.comboAlpha != null) ? opts.comboAlpha : 1;
            pixiCombo.visible = combo >= 2 && !pureMode;
            pixiCombo.alpha = alpha;
            if (pixiCombo.visible) {
                const fs = Math.round(Math.min(height * 0.085, width * 0.065));
                if (pixiComboNum.style.fontSize !== fs) {
                    pixiComboNum.style.fontSize = fs;
                    pixiComboNum.style.strokeThickness = Math.max(3, fs * 0.14);
                    const fs2 = Math.round(fs * 0.52);
                    pixiComboX.style.fontSize = fs2;
                    pixiComboX.style.strokeThickness = Math.max(2, fs2 * 0.14);
                }
                pixiComboNum.text = String(combo);
                pixiComboX.position.set(pixiComboNum.width + fs * 0.04, 0);
                const pad = Math.round(Math.min(width, height) * 0.016);
                pixiCombo.position.set(pad, height - pad);
                const age = Math.max(0, now - comboPopAt);
                const popOn = !els.comboPop || els.comboPop.checked;
                pixiCombo.scale.set(popOn ? 1 + 0.22 * Math.exp(-age / 140) : 1);
            }

            pixiProgress.clear();
            if (audio && audio.duration) {
                const p = audio.currentTime / audio.duration;
                pixiProgress.beginFill(0xffffff, 0.1).drawRect(0, 0, width, 3).endFill();
                pixiProgress.beginFill(0xff66aa, 1).drawRect(0, 0, width * p, 3).endFill();
            }

            pixiPerf.visible = showPerf;
            if (showPerf) {
                pixiPerf.text = `${displayFps}fps  ${displayMs.toFixed(2)}ms`;
                pixiPerf.position.set(width - 15, height - 12);
            }
        }

        // ================== 出错可见 ==================
        // 手机上开不了控制台，把致命错误直接摆到画面上，省得只看到黑屏。
        function installErrorOverlay() {
            if (window.__dshErrHooked) return;
            window.__dshErrHooked = true;
            let shown = 0;
            const show = (msg, extra) => {
                if (shown >= 3) return;
                shown++;
                const bar = document.createElement('div');
                bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;background:#3b0d16;border-bottom:2px solid #ff5a6e;color:#ffd9de;font:12px/1.5 ui-monospace,monospace;padding:8px 10px;white-space:pre-wrap;word-break:break-word';
                bar.textContent = '[脚本错误] ' + msg + (extra ? '\n' + extra : '');
                bar.addEventListener('click', () => bar.remove());
                document.body.appendChild(bar);
            };
            window.addEventListener('error', e => {
                if (e && e.message) show(e.message, e.filename ? e.filename.split('/').pop() + ':' + e.lineno : '');
            });
            window.addEventListener('unhandledrejection', e => {
                const r = e && e.reason;
                show(r && r.message ? r.message : String(r));
            });
        }
        installErrorOverlay();
