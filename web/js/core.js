/* 核心：DOM 缓存、常量、自定义下拉、全局状态、通用工具 */
const APP_VERSION = '0.10.0';   // 发布时与 index.html 的 ?v= 同步修改
        // ================== DOM 元素缓存 ==================
        const els = {
            canvas: document.getElementById('gameCanvas'),
            progress: document.getElementById('progress-bar'),
            bgVideo: document.getElementById('bgVideo'),
            bgDim: document.getElementById('bgDim'),
            videoEnable: document.getElementById('videoEnable'),
            kiaiFx: document.getElementById('kiaiFx'),
            comboPop: document.getElementById('comboPop'),
            offsetMs: document.getElementById('offsetMs'),
            statusText: document.getElementById('status-text')
        };
        const ctx = null;   // Pixi 版本由 WebGL 渲染，不再使用 Canvas2D

        // ================== 可调参数 ==================
        // 集中放，避免魔法数字散落在各处；单位：毫秒 / 字节
        const CFG = {
            audioCompMs: 60,          // 内置音频输出补偿（可被设备实测覆盖）
            sliderTickMs: 110,        // 滑条滑行时 tick 音的间隔
            spinRps: 1.5,             // 转盘自转速度：圈/秒
            dlConnectMs: 12000,       // 下载：等首个字节的上限
            dlIdleMs: 20000,          // 下载：中途无新数据的上限
            hitSoundMaxBytes: 1024 * 1024,
            recentMax: 10,            // 「最近」列表保留条数
        };

        // ================== 自定义下拉 ==================
// 原生 <select> 只作数据源，界面用自绘触发器；菜单挂到 body 上以避开父级 overflow 裁剪
        const cselAll = [];
        function initCustomSelects() {
            document.querySelectorAll('select').forEach(sel => {
                if (sel.dataset.csel) return;
                sel.dataset.csel = '1';

                const wrap = document.createElement('div');
                wrap.className = 'csel';
                if (sel.id) wrap.dataset.for = sel.id;
                sel.parentNode.insertBefore(wrap, sel);
                wrap.appendChild(sel);

                const btn = document.createElement('button');
                btn.type = 'button'; btn.className = 'csel-btn'; btn.setAttribute('aria-haspopup', 'listbox');
                const txt = document.createElement('span'); txt.className = 'csel-txt';
                const arw = document.createElement('i'); arw.className = 'csel-arw';
                btn.append(txt, arw);
                wrap.appendChild(btn);

                const menu = document.createElement('div');
                menu.className = 'csel-menu'; menu.setAttribute('role', 'listbox'); menu.tabIndex = -1;
                menu.id = 'csel-menu-' + cselAll.length;
                menu.setAttribute('popover', 'auto');   // 进 top layer，开合与 Esc、点外部关闭交给浏览器
                document.body.appendChild(menu);

                const api = { sel, wrap, btn, txt, menu, idx: 0, open: false, anchor: '--csel-a' + cselAll.length };
                btn.setAttribute('popovertarget', menu.id);
                btn.setAttribute('aria-haspopup', 'listbox');
                cselAll.push(api);

                btn.addEventListener('keydown', e => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (!menu.matches(':popover-open')) menu.showPopover();
                    }
                });
                menu.addEventListener('keydown', e => {
                    const opts = Array.from(menu.children);
                    if (!opts.length) return;
                    if (e.key === 'ArrowDown') { e.preventDefault(); api.idx = Math.min(opts.length - 1, api.idx + 1); paintIdx(api); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); api.idx = Math.max(0, api.idx - 1); paintIdx(api); }
                    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (opts[api.idx]) opts[api.idx].click(); }
                });
                menu.addEventListener('click', e => {
                    const o = e.target.closest('.csel-opt');
                    if (o) pickCSel(api, o.dataset.v);
                });

// 打开前重建选项并绑锚点；关闭后同步状态、把焦点还给按钮
                menu.addEventListener('beforetoggle', e => {
                    if (e.newState !== 'open') return;
                    buildCSelOptions(api);
                    btn.style.anchorName = api.anchor;
                    menu.style.positionAnchor = api.anchor;
                    menu.style.maxHeight = Math.round(Math.min(innerHeight * 0.56, 320)) + 'px';
                });
                menu.addEventListener('toggle', e => {
                    api.open = e.newState === 'open';
                    api.wrap.classList.toggle('on', api.open);
                    if (!api.open) return;
                    api.idx = Math.max(0, sel.selectedIndex);
                    paintIdx(api);
                    const cur = menu.children[api.idx];
                    if (cur) menu.scrollTop = Math.max(0, cur.offsetTop - (menu.clientHeight - cur.offsetHeight) / 2);
                    menu.focus();
                });

// 选项重建或 disabled 变化时同步按钮文字
                new MutationObserver(() => syncCSel(sel)).observe(sel, {
                    childList: true, subtree: true, attributes: true, attributeFilter: ['disabled']
                });
                syncCSel(sel);
            });
        }
        const CSEL_MODE_ICON = { 0: 'std', 1: 'taiko', 2: 'catch', 3: 'mania' };
        function cselModeIcon(mode) {
            const key = CSEL_MODE_ICON[mode];
            if (!key) return null;
            const img = document.createElement('img');
            img.className = 'csel-icon';
            img.src = './img/modes/' + key + '.svg';
            img.alt = '';
            img.draggable = false;
            return img;
        }
        function cselModeRow(opt, withVersion) {
            const icon = cselModeIcon(opt.dataset.mode);
            const t = document.createElement('span');
            t.className = 'csel-opt-t';
            t.textContent = opt.dataset.title || opt.textContent.trim();
            const right = document.createElement('span');
            right.className = 'csel-opt-r';
            if (icon) right.appendChild(icon);
            const sc = document.createElement('span');
            sc.className = 'csel-opt-s';
            sc.textContent = opt.dataset.star || '—';
            right.appendChild(sc);
            return [t, right];
        }
        function syncCSel(sel) {
            const api = cselAll.find(a => a.sel === sel); if (!api) return;
            const o = sel.options[sel.selectedIndex];
            api.txt.textContent = '';
            if (o && o.dataset && o.dataset.mode !== undefined && o.dataset.mode !== '') {
                const row = cselModeRow(o);
                api.txt.append(row[0], row[1]);
            } else {
                api.txt.textContent = o ? o.textContent.trim() : '—';
            }
            api.txt.classList.toggle('ph', !sel.value);
            api.btn.disabled = !!sel.disabled;
        }
        function paintIdx(api) {
            Array.from(api.menu.children).forEach((o, i) => o.classList.toggle('hov', i === api.idx));
            const t = api.menu.children[api.idx]; if (t) t.scrollIntoView({ block: 'nearest' });
        }
        function buildCSelOptions(api) {
            api.menu.innerHTML = '';
            Array.from(api.sel.options).forEach((o, i) => {
                const d = document.createElement('div');
                d.className = 'csel-opt' + (i === api.sel.selectedIndex ? ' on' : '');
                d.dataset.v = o.value; d.setAttribute('role', 'option');
                if (o.dataset && o.dataset.mode !== undefined && o.dataset.mode !== '') {
                    const row = cselModeRow(o);
                    d.append(row[0], row[1]);
                } else {
                    const raw = o.textContent.trim();
                    const m = raw.match(/^(.*?)\s*\(([^()]*★)\)$/);   // 末尾的 (x.xx★) 单独成栏、右对齐
                    if (m && m[1]) {
                        const t = document.createElement('span'); t.className = 'csel-opt-t'; t.textContent = m[1];
                        const sc = document.createElement('span'); sc.className = 'csel-opt-s'; sc.textContent = m[2];
                        d.append(t, sc);
                    } else {
                        const t = document.createElement('span'); t.className = 'csel-opt-t'; t.textContent = raw;
                        d.appendChild(t);
                    }
                }
                api.menu.appendChild(d);
            });
        }
        function closeCSel(api) {
            if (api.menu.matches(':popover-open')) api.menu.hidePopover();
            api.open = false; api.wrap.classList.remove('on');
        }
        function pickCSel(api, v) {
            if (String(api.sel.value) !== String(v)) {
                api.sel.value = v;
                api.sel.dispatchEvent(new Event('change', { bubbles: true }));
            }
            syncCSel(api.sel); closeCSel(api);
        }

        // ================== 核心变量 ==================
        let beatmapFiles = [], currentMap = null, hitObjects = [], breaks = [];
        let audioBlobUrl = null, videoBlobUrl = null, audio = null, bgImage = null;
        let customHitSound = null, customHitSoundBuffer = null, currentHitSoundType = 'argonpro';
        let maimaiHitBuffer = null, maimaiHitLoading = false;
        let audioCtx = null, effectNode = null, noiseBuffer = null;
        // 短瞬态打击音与整轨音乐的感知响度差得远，统一在这里补偿；
        // 滑块仍是 0–100%，只是 100% 对应 makeup 倍增益。
        const EFFECT_GAIN_MAKEUP = 1.8;
        
        // 时钟系统
        let gameActive = false, isPaused = false, isDraggingProgress = false;
        let loopGen = 0;   // 每次重开递增，用于让在途的旧循环自行退出
        let currentPlayTimeMs = 0;
        let startTimeStamp = 0; 
        let startAudioTime = 0; 
        let globalOffset = 0; 

// 音频输出延迟补偿
// 基线 60ms；设备自报延迟更大时取设备值
        let audioCompMs = CFG.audioCompMs;
// 时钟锚点是否已对齐到音频真实位置
        let clockAnchored = false;
        let nextCalibAt = 0;   // 下一次校准的墙钟时间（节流用）
        function calibrateAudioComp() {
// 输出延迟取自 AudioContext
            let dev = 0;
            if (audioCtx) {
                dev = ((audioCtx.baseLatency || 0) + (audioCtx.outputLatency || 0)) * 1000;
            }
// 读不到时回退 60ms，下限 55ms
            audioCompMs = dev <= 0 ? CFG.audioCompMs : Math.min(220, Math.max(55, dev));
        }

// 帧率无关缓动：按实际帧间隔归一
        function smooth(cur, tgt, rate, dtMs) {
            const steps = (dtMs > 0 ? dtMs : 16.667) / 16.667;
            return cur + (tgt - cur) * (1 - Math.pow(1 - rate, steps));
        }

        let combo = 0;                 // 观赏用连击计数，只增不重置
        let hitBursts = [];
        
        let approachTime = 1200, win300 = 80, win100 = 140, win50 = 200, radius = 32;
        
// 光标状态
        let apTarget = null; 
        let apCursorX = 256, apCursorY = 192;
        let apSpinAngle = 0; 
let comboPopAt = 0;      // 连击数字弹跳的起点时间
let spinWind = null;     // 转盘风声节点
        
        let lastFpsUpdate = 0, fpsFrames = 0, displayFps = 0, displayMs = 0, lastLoopTime = performance.now(), lastLoopTs = 0;
        
// osu! 默认四色循环；谱面 [Colours] 优先
        const DEFAULT_COMBO_COLORS = ['#ffc000', '#00ca00', '#127cff', '#f21839'];
        let comboColors = DEFAULT_COMBO_COLORS.slice();
        function comboColorOf(obj) {
            const mode = getModeForMap(currentMap);
            return mode ? mode.colorOf(obj) : '#ffffff';
        }

        const OSU_W = 512, OSU_H = 384;
        let viewScale = 1, viewOffsetX = 0, viewOffsetY = 0;

        const CONFIG_KEY = "osu_web_engine_pure_fs_v1";

        function initCoordinateSystem() {
            // 物件圆心可以落在 0..512 / 0..384 的任意位置，四周按半径外扩，贴边物件才不会被裁
            const m = Math.max(0, radius) + 2;
            const totalW = OSU_W + m * 2, totalH = OSU_H + m * 2;
            const padding = Math.max(6, Math.round(Math.min(els.canvas.width, els.canvas.height) * 0.02));
            const renderW = els.canvas.width - padding * 2;
            const renderH = els.canvas.height - padding * 2;
            viewScale = Math.min(renderW / totalW, renderH / totalH);
            viewOffsetX = padding + (renderW - totalW * viewScale) / 2 + m * viewScale;
            viewOffsetY = padding + (renderH - totalH * viewScale) / 2 + m * viewScale;
        }
        initCoordinateSystem();

        if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
            CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
                if (w < 2 * r) r = w / 2; if (h < 2 * r) r = h / 2;
                this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r);
                this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r);
                this.arcTo(x, y, x + w, y, r); this.closePath(); return this;
            };
        }

        // ================== 通用 ==================
        function showModal(title, message, buttons, callback, opts) {
            const panel = document.getElementById('modal-panel');
            cselAll.forEach(closeCSel);
            document.getElementById('modal-title').textContent = title;
            document.getElementById('modal-message').textContent = message;
            const btnsDiv = document.getElementById('modal-buttons');
            btnsDiv.innerHTML = '';
            panel.classList.toggle('modal-right', !!(opts && opts.right));
            buttons.forEach(btn => {
                const btnEl = document.createElement('button');
                btnEl.textContent = btn.label;
                if (btn.primary) btnEl.classList.add('btn-primary');
                btnEl.onclick = () => { panel.style.display = 'none'; if (callback) callback(btn.value); };
                btnsDiv.appendChild(btnEl);
            });
            panel.style.display = 'flex';
        }

// 用 WebAudio 播放音乐，不依赖 <audio> 元素；接口对齐 HTMLAudioElement
        class MusicPlayer {
            constructor(ctx) {
                this.ctx = ctx;
                this.buffer = null;
                this.node = null;
                this.gain = ctx.createGain();
                this.gain.connect(ctx.destination);
                this._vol = 0.7; this.gain.gain.value = 0.7;
                this._rate = 1;
                this._offset = 0;
                this._startOffset = 0;
                this._startCtx = 0;
                this._playing = false;
                this._scrubResume = false;
                this._ls = {};
                this._ready = null;
                this._loadGen = 0;   // 每次卸载/重载 +1，用来丢弃过期的解码结果
            }
            get duration() { return this.buffer ? this.buffer.duration : 0; }
            get currentTime() {
                if (!this.buffer) return 0;
                if (!this._playing) return this._offset;
                const t = this._startOffset + (this.ctx.currentTime - this._startCtx) * this._rate;
                return Math.max(0, Math.min(this.duration, t));
            }
            set currentTime(v) {
                const pos = Math.max(0, Math.min(v || 0, this.duration || 0));
                if (!this._playing) { this._offset = pos; return; }
// 拖动期间暂停发声，结束后续播
                if (isDraggingProgress) {
                    this._stopNode(); this._offset = pos; this._scrubResume = true;
// 拖动中时钟同步停在目标位置
                    startAudioTime = pos * 1000; startTimeStamp = performance.now(); clockAnchored = false;
                    return;
                }
                this._stopNode(); this._offset = pos; this._startAt(pos);
            }
            get paused() { return !this._playing; }
            get volume() { return this._vol; }
            set volume(v) {
                this._vol = Math.max(0, Math.min(1, v));
                try { this.gain.gain.setTargetAtTime(this._vol, this.ctx.currentTime, 0.015); }
                catch (e) { this.gain.gain.value = this._vol; }
            }
            get playbackRate() { return this._rate; }
            set playbackRate(v) {
                const r = Math.max(0.25, Math.min(4, v || 1));
                if (this._playing && this.buffer) {
                    const pos = this.currentTime;
                    this._stopNode(); this._rate = r; this._startAt(pos);
                } else { this._rate = r; }
            }
            set src(v) { if (!v) this.unload(); }
            get src() { return ''; }
            load(url) {
                this.unload();
                if (!url) return Promise.resolve();
                const gen = this._loadGen;
                this._ready = (async () => {
                    const res = await fetch(url);
                    const arr = await res.arrayBuffer();
                    const buffer = await this.ctx.decodeAudioData(arr);
                    // 解码期间可能已经被 unload/重新 load，这时结果直接丢弃
                    if (gen !== this._loadGen) return;
                    this.buffer = buffer;
                    this._offset = 0;
                    this._emit('loadedmetadata');
                })();
                return this._ready;
            }
            unload() {
                this._loadGen++;
                this._stopNode();
                this.buffer = null; this._offset = 0; this._ready = null;
            }
            play() {
// 在手势内同步 resume，避免丢失手势上下文
                if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
                if (!this.buffer) {
                    const ready = this._ready;
                    return ready ? ready.then(() => {
                        if (this._ready !== ready) return;   // 加载已被替换，别再起播
                        return this._playNow();
                    }) : Promise.reject(new Error('no buffer'));
                }
                return this._playNow();
            }
            _playNow() {
                if (!this.buffer) throw new Error('no buffer');
                if (this._playing) return Promise.resolve();
                const pos = (this._offset >= this.duration - 0.08) ? 0 : this._offset;
                this._startAt(pos);
                return Promise.resolve();
            }
            _startAt(pos) {
                this._stopNode();
                const src = this.ctx.createBufferSource();
                src.buffer = this.buffer;
                src.playbackRate.value = this._rate;
                src.connect(this.gain);
                src.onended = () => {
                    if (this.node !== src) return;
                    this.node = null; this._playing = false; this._offset = 0;
                    this._emit('ended');
                };
                const at = Math.max(0, Math.min(pos, Math.max(0, this.duration - 0.02)));
                try { src.start(0, at); } catch (e) { return; }
                this.node = src;
                this._startCtx = this.ctx.currentTime;
                this._startOffset = at;
                this._playing = true;
            }
            pause() {
                const pos = this.currentTime;
                this._stopNode();
                this._offset = pos;
            }
            _stopNode() {
                if (this.node) {
                    const n = this.node;
                    this.node = null;
                    n.onended = null;
                    try { n.stop(); } catch (e) {}
                    try { n.disconnect(); } catch (e) {}
                }
                this._playing = false;
            }
            addEventListener(type, fn) { (this._ls[type] = this._ls[type] || []).push(fn); }
            removeEventListener(type, fn) {
                const a = this._ls[type]; if (!a) return;
                const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
            }
            _emit(type) {
                const a = this._ls[type] || [];
                for (let i = 0; i < a.length; i++) { try { a[i]({ type: type, target: this }); } catch (e) {} }
            }
        }

        function initSoundEffects() {
            if (!audioCtx) {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                effectNode = audioCtx.createGain();
                // 音效是短瞬态，和整轨音乐比感知响度低得多，这里给固定补偿
                effectNode.gain.value = parseFloat(document.getElementById('effectVol').value) * EFFECT_GAIN_MAKEUP;
                // 只在高密度叠加时兜底：阈值接近 0dB、膝点 0、比例高，
                // 单个音不被压扁，叠三四个也不会破音。
                try {
                    const limiter = audioCtx.createDynamicsCompressor();
                    limiter.threshold.value = -1.5; limiter.knee.value = 0; limiter.ratio.value = 20;
                    limiter.attack.value = 0.001; limiter.release.value = 0.06;
                    effectNode.connect(limiter); limiter.connect(audioCtx.destination);
                } catch (e) {
                    effectNode.connect(audioCtx.destination);
                }
            }
            if (audioCtx.state === 'suspended') audioCtx.resume();
            // 采样音效：ctx 就绪后拉文件；preloadAll 幂等，重复调用无副作用
            if (typeof SFX !== 'undefined') { try { SFX.preloadAll(); } catch (e) {} }
        }

// maimai 客串音效：从同目录读取 maimai_hit.wav，只加载一次
        function loadMaimaiHitSound() {
            if (maimaiHitBuffer || maimaiHitLoading || !audioCtx) return;
            maimaiHitLoading = true;
            fetch('./maimai_hit.wav')
                .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
                .then(buf => new Promise((ok, fail) => {
                    const p = audioCtx.decodeAudioData(buf, ok, fail);
                    if (p && p.then) p.then(ok, fail);
                }))
                .then(b => {
                    // 原文件峰值只有 -3.4 dBFS，归一化到 0.95，换音色时音量不至于忽大忽小
                    try {
                        let peak = 0;
                        for (let c = 0; c < b.numberOfChannels; c++) {
                            const d = b.getChannelData(c);
                            for (let i = 0; i < d.length; i += 3) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
                        }
                        if (peak > 0.02 && peak < 0.98) {
                            const k = 0.95 / peak;
                            for (let c = 0; c < b.numberOfChannels; c++) {
                                const d = b.getChannelData(c);
                                for (let i = 0; i < d.length; i++) d[i] *= k;
                            }
                        }
                    } catch (e) {}
                    maimaiHitBuffer = b; maimaiHitLoading = false;
                })
                .catch(err => {
                    maimaiHitLoading = false;
                    console.warn('[maimai] maimai_hit.wav 加载失败:', err);
                    if (currentHitSoundType === 'maimai') {
                        currentHitSoundType = 'argonpro';
                        const sel = document.getElementById('hitSoundSelect');
                        sel.value = 'argonpro'; syncCSel(sel); saveLocalProfile(); syncSoundBtn();
                        if (typeof SFX !== 'undefined' && SFX.setPreset) SFX.setPreset('argonpro');
                        updateStatus('maimai_hit.wav 未找到，已回退到 ArgonPro');
                    }
                });
        }

// 击中音按钮三态：默认 / 已载入 / 缺少文件
        function syncSoundBtn() {
            const btn = document.getElementById('soundLabel'); if (!btn) return;
            const loaded = !!(customHitSound || customHitSoundBuffer);
            const isCustom = currentHitSoundType === 'custom';
            btn.classList.toggle('on', isCustom && loaded);
            btn.classList.toggle('warn', isCustom && !loaded);
            btn.title = (isCustom && loaded) ? '已载入自定义打击音，点击更换（不超过 1MB）' : '上传自定义打击音（不超过 1MB）';
        }

        function saveLocalProfile() {
            try {
                const parsed = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
                parsed.videoEnable = els.videoEnable.checked;
                parsed.kiaiFx = els.kiaiFx ? els.kiaiFx.checked : true;
                parsed.comboPop = els.comboPop ? els.comboPop.checked : true;
                parsed.musicVol = parseFloat(document.getElementById('musicVol').value);
                parsed.effectVol = parseFloat(document.getElementById('effectVol').value);
                parsed.bgDim = parseFloat(els.bgDim.value);
                parsed.offsetMs = parseFloat(els.offsetMs.value);
                localStorage.setItem(CONFIG_KEY, JSON.stringify(parsed));
                localStorage.setItem('osu_hit_sound_type', currentHitSoundType);
                calculateStorageSize();
            } catch (e) {}
        }

        function calculateStorageSize() {
            let total = 0;
            for (let x in localStorage) if (localStorage.hasOwnProperty(x)) total += (localStorage[x].length + x.length) * 2;
            document.getElementById('storage-size').textContent = `占用: ${(total / 1024).toFixed(1)} KB`;
        }

        function base64ToArrayBuffer(base64) {
            const binary = atob(base64.split(',')[1]);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            return bytes.buffer;
        }

// 状态栏兼作消息行，2.8s 后回到快捷键提示
        const STATUS_KEYS_HTML = els.statusText.innerHTML;
        let statusRevertTimer = 0;
        function updateStatus(msg, persist) {
            clearTimeout(statusRevertTimer);
            els.statusText.innerHTML = msg;
            if (!persist) {
                statusRevertTimer = setTimeout(() => { els.statusText.innerHTML = STATUS_KEYS_HTML; }, 2800);
            }
        }

        function fmtTime(s) {
            const t = Math.max(0, Math.floor(s || 0));
            return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
        }

        function updateTimeDisplay() {
            if (audio && audio.duration && !isNaN(audio.duration)) {
                document.getElementById('time-display').textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(audio.duration)}`;
            } else { document.getElementById('time-display').textContent = '00:00 / 00:00'; }
        }

        function updateBeatmapInfo() {
            if (!currentMap) {
                ['infoTitle','infoArtist','infoCreator','infoVersion','infoStats','infoBpm','infoObjects','infoSlidersSpinners','infoLength','infoStar'].forEach(id => document.getElementById(id).textContent = '-');
                const difficultyLabel = document.getElementById('infoDifficultyLabel');
                const objectTypesLabel = document.getElementById('infoObjectTypesLabel');
                if (difficultyLabel) difficultyLabel.textContent = 'AR / OD / CS / HP';
                if (objectTypesLabel) objectTypesLabel.textContent = '滑条 / 转盘';
                return;
            }
            const meta = currentMap.metadata, diff = currentMap.difficulty;
            const mode = getModeForMap(currentMap);
            const stats = mode ? mode.stats(currentMap) : {};
            const difficultyLabel = document.getElementById('infoDifficultyLabel');
            const objectTypesLabel = document.getElementById('infoObjectTypesLabel');
            if (difficultyLabel) difficultyLabel.textContent = stats.difficultyLabel || 'AR / OD / CS / HP';
            if (objectTypesLabel) objectTypesLabel.textContent = stats.objectTypesLabel || '滑条 / 转盘';
            const total = stats.objects ?? currentMap.hitObjects.length;
            const sliders = stats.sliders ?? 0;
            const spinners = stats.spinners ?? 0;
            
            let lenStr = '0:00';
            if (audio && audio.duration && !isNaN(audio.duration)) {
                const m = Math.floor(audio.duration / 60), s = Math.floor(audio.duration % 60);
                lenStr = `${m}:${s.toString().padStart(2, '0')}`;
            } else {
                const last = currentMap.hitObjects[currentMap.hitObjects.length - 1];
                if (last) {
                    const sec = (last.endTime || last.timeMs) / 1000;
                    lenStr = `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
                }
            }
            document.getElementById('infoBpm').textContent = currentMap.bpm ? `${currentMap.bpm}` : '-';
            document.getElementById('infoTitle').textContent = meta.TitleUnicode || meta.Title || '-';
            document.getElementById('infoArtist').textContent = meta.ArtistUnicode || meta.Artist || '-';
            document.getElementById('infoCreator').textContent = meta.Creator || '-';
            document.getElementById('infoVersion').textContent = meta.Version || '-';
            document.getElementById('infoStats').textContent = stats.difficultyText || `${diff.ApproachRate ?? '-'} / ${diff.OverallDifficulty ?? '-'} / ${diff.CircleSize ?? '-'} / ${diff.HPDrainRate ?? '-'}`;
            document.getElementById('infoObjects').textContent = total;
            document.getElementById('infoSlidersSpinners').textContent = `${sliders} / ${spinners}`;
            document.getElementById('infoLength').textContent = lenStr;
            if (typeof syncCSel === 'function') syncCSel(document.getElementById('diffSelect'));
            const starRating = stats.starRating ?? currentMap.starRating;
            document.getElementById('infoStar').textContent = starRating ? starRating.toFixed(2) : '-';
        }
