/* 应用：主循环、更新日志、事件绑定、存储管理 */
        // ================== 主循环 ==================
        function gameLoop(timestamp) {
            if (!gameActive || isPaused || !audio) return;
            
            const loopStart = performance.now(), frame = loopStart - lastLoopTime;
            lastLoopTime = loopStart; fpsFrames++;
            if (loopStart - lastFpsUpdate >= 250) { displayFps = Math.round(fpsFrames * 1000 / (loopStart - lastFpsUpdate)); fpsFrames = 0; lastFpsUpdate = loopStart; }

// 真实帧间隔，上限 50ms
            const dt = lastLoopTs ? Math.min(50, timestamp - lastLoopTs) : 16.667;
            lastLoopTs = timestamp;

            currentPlayTimeMs = chartTimeNow(timestamp);
            
            if (!isDraggingProgress && audio.duration) els.progress.value = (audio.currentTime / audio.duration) * 100;
            updateTimeDisplay();
            
            const now = currentPlayTimeMs;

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
                        passObject(apTarget, now);
                        apTarget = null; 
                    } else if (now > apTarget.timeMs + win50) {
                        passObject(apTarget, now);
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
                        passObject(apTarget, now);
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
                        passObject(apTarget, now);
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
                    passObject(c, now);
                }
            });
            
            renderScene(now);
// 上报整帧 JS 耗时
            const cost = performance.now() - loopStart;
            displayMs = displayMs ? displayMs * 0.85 + cost * 0.15 : cost;
        }

        // 循环按世代启动：重开或换谱后，上一代残留的 rAF 回调会在下一帧直接退出
        function runLoop() {
            const gen = ++loopGen;
            const step = (ts) => {
                if (gen !== loopGen) return;
                gameLoop(ts);
                if (gen === loopGen && gameActive && !isPaused && audio) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        }

        // ================== 更新日志与系统 ==================
        async function showChangelog() {
            try {
                const res = await fetch('./changelog.json');
                if (!res.ok) throw new Error();
                const data = await res.json();
                const entries = data.entries || [];
                const container = document.getElementById('changelog-content');
                const nav = document.getElementById('clNav');
                const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
                const TAG_CLS = { '新增': 'tag-new', '修复': 'tag-fix', '变更': 'tag-chg', '移除': 'tag-del' };
                const bodyHtml = (e) => {
                    let out = e.summary ? `<p class="cl-summary">${esc(e.summary)}</p>` : '';
                    const groups = e.groups || [{ tag: '', items: e.changes || [] }];
                    return out + groups.map(g => `<div class="cl-group">${g.tag ? `<span class="cl-tag ${TAG_CLS[g.tag] || 'tag-chg'}">${esc(g.tag)}</span>` : ''}<ul>${g.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('');
                };

                nav.innerHTML = entries.map((e, i) => `<button class="cl-chip${i === 0 ? ' on' : ''}" data-jump="${i}">${esc(e.version)}</button>`).join('');
                container.innerHTML = entries.map((e, i) => `
                    <div class="cl-entry${i === 0 ? ' open' : ''}" id="cl-${i}">
                        <div class="cl-head" data-i="${i}" role="button" tabindex="0">
                            <span class="cl-ver">v${esc(e.version)}</span>
                            <span class="cl-date">${esc(e.date || '')}</span>
                            <span class="cl-prev">${esc(e.summary || '')}</span>
                            <span class="cl-arrow">›</span>
                        </div>
                        <div class="cl-entry-body">${bodyHtml(e)}</div>
                    </div>`).join('');
                document.getElementById('clCount').textContent = entries.length + ' 个版本';

                const setChip = (i) => nav.querySelectorAll('.cl-chip').forEach((c, j) => c.classList.toggle('on', j === i));
                const openEntry = (i, scroll) => {
                    const el = document.getElementById('cl-' + i);
                    if (!el) return;
                    container.querySelectorAll('.cl-entry.open').forEach(x => { if (x !== el) x.classList.remove('open'); });
                    el.classList.add('open');
                    setChip(i);
                    if (scroll) el.scrollIntoView({ block: 'start' });
                };
                container.querySelectorAll('.cl-head').forEach(h => {
                    const i = +h.dataset.i;
                    const toggle = () => {
                        const el = document.getElementById('cl-' + i);
                        el.classList.toggle('open');
                        if (el.classList.contains('open')) setChip(i);
                    };
                    h.addEventListener('click', toggle);
                    h.addEventListener('keydown', ev => {
                        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); }
                    });
                });
                nav.querySelectorAll('.cl-chip').forEach(c => {
                    c.addEventListener('click', () => openEntry(+c.dataset.jump, true));
                });

                container.scrollTop = 0;
                document.getElementById('changelog-panel').style.display = 'flex';
            } catch (e) { showModal('提示', '更新日志加载失败。', [{ label: '确定' }]); }
        }

        async function checkForUpdates() {
            try {
                const res = await fetch('./changelog.json');
                if (!res.ok) return;
                const data = await res.json(), latest = data.latest, stored = localStorage.getItem('osu_changelog_version');
                const e0 = (data.entries || [])[0];
                if (e0) {
                    const vEl = document.getElementById('abVer'), dEl = document.getElementById('abDate');
                    if (vEl) vEl.textContent = 'v' + e0.version;
                    if (dEl) dEl.textContent = e0.date;
                }
                if (latest && latest !== stored) { localStorage.setItem('osu_changelog_version', latest); showChangelog(); }
            } catch (e) {}
        }
        document.getElementById('changelogCloseBtn').addEventListener('click', () => { document.getElementById('changelog-panel').style.display = 'none'; });
        document.getElementById('changelogCloseBtn2').addEventListener('click', () => { document.getElementById('changelog-panel').style.display = 'none'; });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('changelog-panel').style.display === 'flex') document.getElementById('changelog-panel').style.display = 'none'; });

        // ================== 事件绑定 ==================
        function bindEvents() {
            document.getElementById('osz').addEventListener('change', (e) => {
                const f = e.target.files && e.target.files[0];
                lastLoadSource = f ? { local: true, name: f.name, file: f } : null;
                handleOszUpload(e);
            });
            // 两个新开关：切换后立即保存
            ['kiaiFx', 'comboPop'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.addEventListener('change', () => saveLocalProfile());
            });
            initMirrors();
            document.getElementById('dlOpenBtn').addEventListener('click', () => {
                document.getElementById('dl-panel').classList.add('on');
                setTimeout(() => { if (innerWidth > 720) document.getElementById('dlInput').focus(); }, 60);
                renderRecent();
            });
            document.getElementById('dlCloseBtn').addEventListener('click', () => {
                if (!dlBusy) { document.getElementById('dl-panel').classList.remove('on'); resetDlSearch(); }
            });
            document.getElementById('dl-panel').addEventListener('click', e => {
                if (e.target.id === 'dl-panel' && !dlBusy) { e.target.classList.remove('on'); resetDlSearch(); }
            });
            document.getElementById('dlInput').addEventListener('input', dlOnSearchInput);
            document.getElementById('dlAllMode').addEventListener('change', e => {
                dlActiveIdx = 0;
                dlRenderSearch();
                setDlTip(e.target.checked
                    ? '已显示全部模式：taiko / mania / catch 谱面在本播放器无法游玩，下载前看清模式标签。'
                    : '', e.target.checked);
            });
            document.getElementById('dlInput').addEventListener('keydown', e => {
                if (e.isComposing || e.keyCode === 229) return;   // 输入法组合中不触发
                const searchOpen = document.getElementById('dlSearch').classList.contains('on');
                // 列表展开时，↑↓ 在结果间移动，回车先选中再确认，不直接开下
                if (searchOpen && dlSearchView.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                    e.preventDefault();
                    dlActiveIdx = (dlActiveIdx + (e.key === 'ArrowDown' ? 1 : -1) + dlSearchView.length) % dlSearchView.length;
                    dlMarkActive();
                    return;
                }
                if (e.key !== 'Enter') return;
                if (searchOpen && dlSearchView.length) {
                    const cur = dlSearchView[dlActiveIdx];
                    if (dlPickedSet && cur && dlPickedSet.SetID === cur.SetID) {
                        dlCloseSearch();          // 已选中的就是这一项 → 回车确认下载
                        downloadOsz();
                    } else if (cur) {
                        dlPickSearch(cur);        // 否则先选中
                    }
                    return;
                }
                downloadOsz();
            });
            document.getElementById('dlBtn').addEventListener('click', downloadOsz);
            document.getElementById('dlCancelBtn').addEventListener('click', () => {
                if (!dlBusy) return;
                dlCancelled = true;
                if (dlCtrl) { try { dlCtrl.abort(); } catch (e) {} }
            });
            document.getElementById('diffSelect').addEventListener('change', (e) => { loadDifficulty(e.target.value); saveLocalProfile(); });
            document.getElementById('startBtn').addEventListener('click', startGame);
            document.getElementById('pauseBtn').addEventListener('click', togglePause);
            document.getElementById('retryBtn').addEventListener('click', retryGame);
            
            els.progress.addEventListener('input', handleProgressDrag);
            els.progress.addEventListener('change', endScrub);
            els.progress.addEventListener('mouseup', endScrub);
            els.progress.addEventListener('touchend', endScrub);
            
            document.getElementById('hitSoundFile').addEventListener('change', (e) => {
                initSoundEffects(); const file = e.target.files[0];
                if (!file) return;
                if (file.size > CFG.hitSoundMaxBytes) { showModal('提示', '本地存储限制，不能超过 1MB。', [{ label: '知道了' }]); e.target.value = ''; return; }
                const reader = new FileReader();
                reader.onload = async (ev) => {
                    const base64 = ev.target.result;
                    try {
                        customHitSound = base64ToArrayBuffer(base64);
                        audioCtx.decodeAudioData(customHitSound.slice(0), buf => { customHitSoundBuffer = buf; });
                        const parsed = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}'); parsed.savedSound = base64;
                        localStorage.setItem(CONFIG_KEY, JSON.stringify(parsed));
                        calculateStorageSize(); syncSoundBtn();
                    } catch (err) { showModal('错误', '本地存储已满或解析失败。', [{ label: '确定' }]); }
                };
                reader.readAsDataURL(file); currentHitSoundType = 'custom'; document.getElementById('hitSoundSelect').value = 'custom'; syncCSel(document.getElementById('hitSoundSelect')); saveLocalProfile();
            });

            document.getElementById('fullscreenBtn').addEventListener('click', toggleFullscreen);
            document.getElementById('rotateExit').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); });
            document.getElementById('pureBtn').addEventListener('click', togglePure);
            document.getElementById('speedSelect').addEventListener('change', (e) => applyPlayRate(parseFloat(e.target.value) || 1));
            document.addEventListener('fullscreenchange', () => {
                resizeCanvasElement();
                const on = !!document.fullscreenElement;
                setBtnIcon('fullscreenBtn', on ? 'compress' : 'expand', on ? '退出全屏' : '全屏');
                if (!on && screen.orientation && screen.orientation.unlock) { try { screen.orientation.unlock(); } catch (e) {} }
            });
            window.addEventListener('resize', () => requestAnimationFrame(() => { fitCanvas(); if (!gameActive) renderStaticBlank(); }));
            
        // 关于面板：独立弹层，支持 Esc / 点遮罩 / 关闭按钮
            (function initAbout() {
                const abPanel = document.getElementById('ab-panel');
                document.getElementById('aboutBtn').addEventListener('click', () => abPanel.classList.add('on'));
                abPanel.querySelectorAll('[data-ab-close]').forEach(el => {
                    el.addEventListener('click', () => abPanel.classList.remove('on'));
                });
                abPanel.addEventListener('click', e => { if (e.target === abPanel) abPanel.classList.remove('on'); });
                document.addEventListener('keydown', e => {
                    if (e.key === 'Escape' && abPanel.classList.contains('on')) abPanel.classList.remove('on');
                });
            })();
            document.getElementById('changelogBtn').addEventListener('click', showChangelog);
            
            // ================== 存储管理 ==================
            function storageBytes() {
                let total = 0;
                for (let x in localStorage) if (localStorage.hasOwnProperty(x)) total += (localStorage[x].length + x.length) * 2;
                return total;
            }
            function fmtBytes(n) {
                return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB';
            }
            async function refreshStorageStats() {
                let count = 0, size = 0;
                try {
                    const keys = await cacheTx('readonly', st => st.getAllKeys()) || [];
                    for (const k of keys) {
                        const r = await idbGet(k);
                        if (r) { count++; size += r.size || 0; }
                    }
                } catch (e) {}
                const setEl = document.getElementById('stSettingsInfo');
                if (setEl) setEl.textContent = fmtBytes(storageBytes());
                const cacheEl = document.getElementById('stCacheInfo');
                if (cacheEl) cacheEl.textContent = count ? count + ' 个谱面 · ' + fmtBytes(size) : '暂无缓存';
                const recentEl = document.getElementById('stRecentInfo');
                if (recentEl) recentEl.textContent = readRecent().length + ' 条';
            }
            function openStoragePanel() {
                refreshStorageStats();
                document.getElementById('storage-panel').classList.add('on');
            }
            function closeStoragePanel() {
                document.getElementById('storage-panel').classList.remove('on');
            }
            function resetSettingsOnly() {
                localStorage.removeItem(CONFIG_KEY); localStorage.removeItem('osu_hitwav_noprompt'); localStorage.removeItem('osu_hit_sound_type');
                customHitSound = null; customHitSoundBuffer = null;
                els.videoEnable.checked = true;
                document.getElementById('musicVol').value = 0.7; document.getElementById('effectVol').value = 0.7; els.bgDim.value = 0.6; els.offsetMs.value = 0;
                document.getElementById('musicVolTxt').textContent = "70%"; document.getElementById('effectVolTxt').textContent = "70%"; document.getElementById('bgDimTxt').textContent = "60%"; document.getElementById('offsetMsTxt').textContent = "0ms";
                document.getElementById('hitSoundSelect').value = 'default'; syncCSel(document.getElementById('hitSoundSelect')); currentHitSoundType = 'default'; syncSoundBtn();
                if (audio) audio.volume = 0.7; if (effectNode) effectNode.gain.value = 0.7;
                calculateStorageSize(); updateStatus("设置已恢复默认。"); if (gameActive) resetGameState();
            }
            function clearRecentOnly() {
                localStorage.removeItem('osu_recent_v1');
                renderRecent();
            }
            function clearCacheOnly() {
                idbClear().catch(() => {});
                const list = readRecent();
                list.forEach(x => { if (x.cacheKey) delete x.cacheKey; });
                try { localStorage.setItem('osu_recent_v1', JSON.stringify(list)); } catch (e) {}
                renderRecent();
            }
            document.getElementById('storageBtn').addEventListener('click', openStoragePanel);
            document.getElementById('stClose').addEventListener('click', closeStoragePanel);
            document.getElementById('stDone').addEventListener('click', closeStoragePanel);
            document.getElementById('stClearCache').addEventListener('click', () => {
                showModal('清理缓存', '清空本地谱面缓存？最近列表里的本地谱面需要重新导入。', [{ label: '取消' }, { label: '清理', value: true, primary: true }], r => {
                    if (r === true) { clearCacheOnly(); refreshStorageStats(); updateStatus('谱面缓存已清理。'); }
                });
            });
            document.getElementById('stClearRecent').addEventListener('click', () => {
                showModal('清空最近', '清空最近播放列表？不影响设置和谱面缓存。', [{ label: '取消' }, { label: '清空', value: true, primary: true }], r => {
                    if (r === true) { clearRecentOnly(); refreshStorageStats(); updateStatus('最近列表已清空。'); }
                });
            });
            document.getElementById('stResetSettings').addEventListener('click', () => {
                showModal('恢复默认', '把音量、偏移、视频等设置恢复默认？不影响缓存和最近列表。', [{ label: '取消' }, { label: '恢复', value: true, primary: true }], r => {
                    if (r === true) { resetSettingsOnly(); refreshStorageStats(); }
                });
            });
            document.getElementById('stClearAll').addEventListener('click', () => {
                showModal('全部清除', '设置、最近列表、谱面缓存都会删除，且不可恢复。', [{ label: '取消' }, { label: '全部清除', value: true, primary: true }], r => {
                    if (r === true) { resetSettingsOnly(); clearRecentOnly(); idbClear().catch(() => {}); refreshStorageStats(); updateStatus('本地数据已全部清除。'); }
                });
            });
            document.addEventListener('keydown', e => {
                if (e.key === 'Escape' && document.getElementById('storage-panel').classList.contains('on')) closeStoragePanel();
            });

            
            document.getElementById('hitSoundSelect').addEventListener('change', (e) => {
                currentHitSoundType = e.target.value;
                syncCSel(e.target);
                if (currentHitSoundType === 'maimai') loadMaimaiHitSound();
                if (currentHitSoundType === 'custom' && !(customHitSound || customHitSoundBuffer)) {
                    updateStatus('Custom 需要先上传音频，点右侧的按钮');
                }
                saveLocalProfile(); syncSoundBtn();
            });
            document.getElementById('musicVol').addEventListener('input', (e) => {
                const val = parseFloat(e.target.value); document.getElementById('musicVolTxt').textContent = Math.round(val * 100) + "%"; if (audio) audio.volume = val; saveLocalProfile();
            });
            document.getElementById('effectVol').addEventListener('input', (e) => {
                const val = parseFloat(e.target.value); document.getElementById('effectVolTxt').textContent = Math.round(val * 100) + "%"; if (effectNode) effectNode.gain.value = val; saveLocalProfile();
            });
            els.offsetMs.addEventListener('input', (e) => {
                globalOffset = parseFloat(e.target.value); document.getElementById('offsetMsTxt').textContent = globalOffset + "ms"; saveLocalProfile();
            });
// 背景暗度：拖动时保存并刷新数值
            els.bgDim.addEventListener('input', () => {
                document.getElementById('bgDimTxt').textContent = Math.round(parseFloat(els.bgDim.value) * 100) + "%"; saveLocalProfile();
            });

            // ===== 步进器：点按单步，按住连续 =====
            document.querySelectorAll('.stepper').forEach(st => {
                const inp = document.getElementById(st.dataset.for);
                if (!inp) return;
                const step = parseFloat(st.dataset.step), unit = st.dataset.unit;
                const txt = st.querySelector('.vol-val');
                const min = parseFloat(inp.min), max = parseFloat(inp.max);
                const fmt = v => unit === 'ms' ? v + 'ms' : Math.round(v * 100) + '%';
                const apply = dir => {
                    const cur = parseFloat(inp.value);
                    const v = Math.min(max, Math.max(min, +(cur + dir * step).toFixed(4)));
                    if (v === cur) return;
                    inp.value = v; txt.textContent = fmt(v);
                    inp.dispatchEvent(new Event('input', { bubbles: true }));
                };
                st.querySelectorAll('button').forEach(b => {
                    const dir = parseInt(b.dataset.dir, 10);
                    let holdT = null, repT = null;
                    const stop = () => { clearTimeout(holdT); clearInterval(repT); holdT = repT = null; };
                    b.addEventListener('pointerdown', e => {
                        e.preventDefault(); apply(dir);
                        holdT = setTimeout(() => { repT = setInterval(() => apply(dir), 90); }, 420);
                    });
                    ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach(ev => b.addEventListener(ev, stop));
                });
            });
            
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    if (gameActive && !isPaused) { if (audio) audio.pause(); if (videoBlobUrl) els.bgVideo.pause(); isPaused = true; setBtnIcon('pauseBtn', 'play', '继续播放'); updateStatus("页面进入后台，已自动暂停。"); }
                } else { if (gameActive && isPaused) updateStatus("页面已恢复，请点击「继续」按钮播放。"); }
            });
            
            document.getElementById('results-retry').addEventListener('click', () => { document.getElementById('results-panel').style.display = 'none'; retryGame(); });
            document.getElementById('results-close').addEventListener('click', () => { document.getElementById('results-panel').style.display = 'none'; });
            
            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    const p = document.getElementById('dl-panel');
                    if (p.classList.contains('on') && !dlBusy) { p.classList.remove('on'); return; }
                }
                const tag = (e.target.tagName || '').toLowerCase();
                if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
                const key = e.key.toLowerCase();
                if (key === ' ' || e.code === 'Space') {
                    e.preventDefault();
                    if (gameActive) togglePause();
                } else if (key === 'f') {
                    e.preventDefault();
                    toggleFullscreen();
                } else if (key === 'p') {
                    e.preventDefault();
                    togglePure();
                } else if (key === 'arrowleft' || key === 'arrowright') {
                    if (gameActive && audio) {
                        const t = key === 'arrowleft' ? Math.max(0, audio.currentTime - 5) : Math.min(audio.duration, audio.currentTime + 5);
                        handleProgressDrag(t);
endScrub();   // 键盘不会触发 change/mouseup，需手动收尾
                    }
                } else if (key === 'arrowup') {
                    if (audio) { audio.volume = Math.min(1, audio.volume + 0.1); document.getElementById('musicVol').value = audio.volume; document.getElementById('musicVolTxt').textContent = Math.round(audio.volume*100)+"%"; }
                } else if (key === 'arrowdown') {
                    if (audio) { audio.volume = Math.max(0, audio.volume - 0.1); document.getElementById('musicVol').value = audio.volume; document.getElementById('musicVolTxt').textContent = Math.round(audio.volume*100)+"%"; }
                }
            });
        }

        // 分享：生成 ?s= 谱面集 / ?b= 难度的链接
        const SHARE_BASE = location.hostname === 'appassets.androidplatform.net'
            ? 'https://kaleidosu.yhs233.top/'
            : (location.origin + location.pathname);

        async function openShareLinks() {
            if (!currentMap) { showToast('先加载一张谱面再分享'); return; }
            const panel = document.getElementById('sharelinks-panel');
            const md = currentMap.metadata || {};
            document.getElementById('slSong').textContent =
                [md.Title || md.TitleUnicode || '未命名', md.Version].filter(Boolean).join(' · ');

            let setId = parseInt(md.BeatmapSetID, 10) || (lastLoadSource && lastLoadSource.id) || null;
            let bid = parseInt(md.BeatmapID, 10) || null;

            const setInput = document.getElementById('slSetUrl');
            const diffInput = document.getElementById('slDiffUrl');
            const note = document.getElementById('slNote');
            setInput.value = setId ? SHARE_BASE + '?s=' + setId : '';
            diffInput.value = '';
            note.textContent = '';
            panel.classList.add('on');

            if (!setId) {
                note.textContent = '本地导入的谱面没有在线 ID，生成不了分享链接。';
                return;
            }
            if (bid) { diffInput.value = SHARE_BASE + '?b=' + bid; return; }

            note.textContent = '正在查这个难度的 ID…';
            try {
                const r = await fetch(DL_API_BASE + '/beatmap?set=' + setId);
                if (!r.ok) throw new Error('http');
                const j = await r.json();
                const hit = (j.Beatmaps || []).find(b => b.Version === md.Version);
                if (hit) {
                    bid = hit.BeatmapID;
                    diffInput.value = SHARE_BASE + '?b=' + bid;
                    note.textContent = '';
                } else {
                    note.textContent = '官方接口里没找到这个难度，只能分享整个谱面集。';
                }
            } catch (e) {
                note.textContent = '查不到难度 ID，只能分享整个谱面集。';
            }
        }

        function initShareLinks() {
            const panel = document.getElementById('sharelinks-panel');
            if (!panel) return;
            panel.querySelectorAll('[data-sl-close]').forEach(el => el.addEventListener('click', () => panel.classList.remove('on')));
            panel.addEventListener('click', e => {
                if (e.target === panel) { panel.classList.remove('on'); return; }
                const btn = e.target.closest('[data-sl-copy]');
                if (!btn) return;
                const which = btn.getAttribute('data-sl-copy');
                const val = document.getElementById(which === 'set' ? 'slSetUrl' : 'slDiffUrl').value;
                if (!val) { showToast('这条链接还不可用'); return; }
                copyText(val).then(() => showToast('已复制分享链接')).catch(() => showToast('复制失败，请手动选择'));
            });
            document.getElementById('shareBtn').addEventListener('click', () => openShareLinks());
        }

        // 分享链接的进度弹窗：只在分享链接触发下载时出现
        let shareActive = false;
        function shareShow(targetText) {
            shareActive = true;
            const p = document.getElementById('share-panel');
            if (!p) return;
            document.getElementById('shareTarget').textContent = targetText || '';
            document.getElementById('shareStatus').className = 'share-status';
            document.getElementById('shareStatus').textContent = '正在准备…';
            const bar = document.getElementById('shareBar'), fill = document.getElementById('shareFill');
            bar.classList.add('indet'); fill.style.width = '';
            p.classList.add('on');
        }
        function shareNote(text, pct, tone) {
            if (!shareActive) return;
            const p = document.getElementById('share-panel');
            if (!p) return;
            if (text != null) {
                const st = document.getElementById('shareStatus');
                st.textContent = text;
                st.className = 'share-status' + (tone ? ' ' + tone : '');
            }
            if (typeof pct === 'number') {
                const bar = document.getElementById('shareBar'), fill = document.getElementById('shareFill');
                bar.classList.remove('indet'); fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
            }
        }
        function shareClose(delay) {
            if (!shareActive) return;
            const done = () => {
                shareActive = false;
                const p = document.getElementById('share-panel');
                if (p) p.classList.remove('on');
            };
            if (delay) setTimeout(done, delay); else done();
        }

        // 分享链接：?s=谱面集ID 或 ?b=谱面ID，打开页面即自动填入并开始下载。
        // 用查询参数而不是路径，避免改变站内相对资源与路由的基准地址。
        function initShareParams() {
            const q = new URLSearchParams(location.search);
            const sId = (q.get('s') || '').trim();
            const bId = (q.get('b') || '').trim();
            let raw = null, label = '';
            if (/^\d+$/.test(sId)) { raw = sId; label = '谱面集 ' + sId; }
            else if (/^\d+$/.test(bId)) { label = '谱面 ' + bId; }   // raw 稍后换算
            if (!raw && !label) return;

            // 先清掉参数：刷新或回退时不会重复触发下载
            try {
                const u = new URL(location.href);
                u.searchParams.delete('s'); u.searchParams.delete('b');
                history.replaceState(null, '', u.pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '') + u.hash);
            } catch (e) {}

            shareShow(label);
            const cancelBtn = document.getElementById('shareCancel');
            if (cancelBtn) cancelBtn.onclick = () => {
                dlCancelled = true;
                try { if (dlCtrl) dlCtrl.abort(); } catch (e) {}
                shareClose();
                setDlTip('已取消分享链接的下载。', true);
            };

            const openBtn = document.getElementById('dlOpenBtn');
            if (openBtn) openBtn.click();
            const input = document.getElementById('dlInput');
            if (input && raw) input.value = raw;
            setDlTip('来自分享链接：' + label + '，正在开始下载…');
            setTimeout(() => { if (shareActive && !dlBusy) shareClose(1200); }, 0);
            setTimeout(async () => {
                if (dlBusy) return;
                if (!raw && bId) {
                    shareNote('正在换算谱面 ' + bId + '…', null, null);
                    const info = await resolveBeatmapId(+bId);
                    if (info && info.SetID) {
                        raw = String(info.SetID);
                        sharePendingVersion = info.Version || null;
                    } else {
                        raw = bId;   // 查不到就交给下载流程按纯数字回退
                    }
                    if (input) input.value = raw;
                }
                downloadOsz();
            }, 260);
        }

        // 谱面信息：长按（或右键）复制某一行的值
        function initInfoCopy() {
            const box = document.getElementById('infoContent');
            if (!box) return;
            const toast = (msg) => showToast(msg);
            const copy = (val) => {
                const short = val.length > 24 ? val.slice(0, 24) + '…' : val;
                copyText(val).then(() => toast('已复制：' + short)).catch(() => toast('复制失败，请手动选择'));
            };
            box.querySelectorAll('.info-value').forEach(el => {
                let timer = 0, fired = false;
                const start = (e) => {
                    if (e.button != null && e.button !== 0) return;
                    fired = false;
                    timer = setTimeout(() => {
                        fired = true;
                        const v = (el.textContent || '').trim();
                        if (v && v !== '-') copy(v);
                    }, 550);
                };
                const cancel = () => clearTimeout(timer);
                el.addEventListener('pointerdown', start);
                el.addEventListener('pointerup', cancel);
                el.addEventListener('pointerleave', cancel);
                el.addEventListener('pointercancel', cancel);
                el.addEventListener('contextmenu', e => {
                    e.preventDefault();
                    const v = (el.textContent || '').trim();
                    if (v && v !== '-') copy(v);
                });
            });
        }

        // 通用提示条与复制（分享、谱面信息都用）
        let __toastEl = null, __toastTimer = 0;
        function showToast(msg) {
            if (!__toastEl) {
                __toastEl = document.createElement('div');
                __toastEl.id = 'copy-toast';
                document.body.appendChild(__toastEl);
            }
            __toastEl.textContent = msg;
            __toastEl.classList.add('on');
            clearTimeout(__toastTimer);
            __toastTimer = setTimeout(() => __toastEl.classList.remove('on'), 1500);
        }
        function copyText(val) {
            const v = String(val == null ? '' : val);
            if (navigator.clipboard && navigator.clipboard.writeText) {
                return navigator.clipboard.writeText(v);
            }
            return new Promise((resolve, reject) => {
                const ta = document.createElement('textarea');
                ta.value = v; ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
                document.body.appendChild(ta); ta.select();
                try { document.execCommand('copy'); resolve(); } catch (e) { reject(e); }
                ta.remove();
            });
        }

        function loadLocalProfile() {
            try {
                const infoHeader = document.getElementById('infoHeader'), infoContent = document.getElementById('infoContent');
                if (infoHeader && infoContent) {
                    infoHeader.onclick = () => {
                        const isVisible = infoContent.style.display === 'grid';
                        infoContent.style.display = isVisible ? 'none' : 'grid'; infoHeader.querySelector('.toggle-icon').textContent = isVisible ? '▼' : '▲';
                    };
                }
                const saved = localStorage.getItem('osu_hit_sound_type');
                if (saved && ['default', 'soft', 'click', 'maimai', 'custom'].includes(saved)) {
                    currentHitSoundType = saved;
                    document.getElementById('hitSoundSelect').value = saved;
                    syncCSel(document.getElementById('hitSoundSelect'));
                    if (saved === 'maimai') loadMaimaiHitSound();
                }
                const raw = localStorage.getItem(CONFIG_KEY); calculateStorageSize();
                if (raw) {
                    const parsed = JSON.parse(raw);
                    els.videoEnable.checked = parsed.videoEnable ?? true;
                    if (els.kiaiFx) els.kiaiFx.checked = parsed.kiaiFx ?? true;
                    if (els.comboPop) els.comboPop.checked = parsed.comboPop ?? true;
                    const mVol = parsed.musicVol ?? 0.7, eVol = parsed.effectVol ?? 0.5, bDim = parsed.bgDim ?? 0.6, oMs = parsed.offsetMs ?? 0;
                    document.getElementById('musicVol').value = mVol; document.getElementById('effectVol').value = eVol; els.bgDim.value = bDim; els.offsetMs.value = oMs;
                    document.getElementById('musicVolTxt').textContent = Math.round(mVol * 100) + "%"; document.getElementById('effectVolTxt').textContent = Math.round(eVol * 100) + "%"; document.getElementById('bgDimTxt').textContent = Math.round(bDim * 100) + "%"; document.getElementById('offsetMsTxt').textContent = oMs + "ms";
                    globalOffset = oMs;
                    if (parsed.savedSound) {
                        customHitSound = base64ToArrayBuffer(parsed.savedSound); initSoundEffects();
                        audioCtx.decodeAudioData(customHitSound.slice(0), buf => { customHitSoundBuffer = buf; syncSoundBtn(); });
                    }
                }
syncSoundBtn();   // 设置变化后同步按钮状态
            } catch (e) {}
        }

        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && audioCtx && audioCtx.state === 'suspended' && gameActive && !isPaused) audioCtx.resume();
        });

        // 安卓版下载：桌面端弹二维码给手机扫，触屏设备直接下载
        const QR_LIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
        const QR_LIB_SRI = 'sha512-ZDSPMa/JM1D+7kdg2x3BsruQ6T/JpJo3jWDWkCZsP+5yVyp1KfESqLI+7RqB5k24F7p2cV7i2YHh/890y6P6Sw==';
        let apkInfo = null, qrLibPromise = null;

        function isDesktopLike() {
            try {
                return window.matchMedia('(hover: hover) and (pointer: fine)').matches
                    && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
            } catch (e) { return false; }
        }

        function loadQrLib() {
            if (window.qrcode) return Promise.resolve();
            if (qrLibPromise) return qrLibPromise;
            qrLibPromise = new Promise((resolve, reject) => {
                const sc = document.createElement('script');
                sc.src = QR_LIB_URL;
                sc.integrity = QR_LIB_SRI;
                sc.crossOrigin = 'anonymous';
                sc.referrerPolicy = 'no-referrer';
                sc.onload = () => resolve();
                sc.onerror = () => reject(new Error('qr lib'));
                document.head.appendChild(sc);
            });
            return qrLibPromise;
        }

        function openQrPanel() {
            const panel = document.getElementById('qr-panel');
            const url = new URL('./apk/kaleidosu-latest.apk', location.href).href;
            document.getElementById('qrUrl').value = url;
            const dl = document.getElementById('qrDownload');
            if (dl) dl.href = url;
            document.getElementById('qrMeta').textContent = apkInfo
                ? '安卓版 v' + apkInfo.version + ' · ' + (apkInfo.size / 1048576).toFixed(1) + ' MB'
                : '安卓客户端';
            panel.classList.add('on');
            const box = document.getElementById('qrBox');
            box.innerHTML = '<span class="qr-loading">生成中…</span>';
            loadQrLib().then(() => {
                try {
                    const qr = qrcode(0, 'M');
                    qr.addData(url);
                    qr.make();
                    box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2 });
                } catch (err) {
                    box.innerHTML = '<span class="qr-fail">二维码生成失败，请复制下面的链接</span>';
                }
            }).catch(() => {
                box.innerHTML = '<span class="qr-fail">二维码组件没加载出来（可能被网络拦截），请复制下面的链接</span>';
            });
        }

        function initQrPanel() {
            const panel = document.getElementById('qr-panel');
            if (!panel) return;
            panel.querySelectorAll('[data-qr-close]').forEach(el => {
                el.addEventListener('click', () => panel.classList.remove('on'));
            });
            panel.addEventListener('click', e => { if (e.target === panel) panel.classList.remove('on'); });
            document.addEventListener('keydown', e => {
                if (e.key === 'Escape' && panel.classList.contains('on')) panel.classList.remove('on');
            });
            document.getElementById('qrCopy').addEventListener('click', () => {
                const inp = document.getElementById('qrUrl');
                const done = () => { const b = document.getElementById('qrCopy'); b.textContent = '已复制'; setTimeout(() => { b.textContent = '复制'; }, 1500); };
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(inp.value).then(done).catch(() => { inp.select(); });
                } else {
                    inp.select(); try { document.execCommand('copy'); done(); } catch (e) {}
                }
            });
        }

        function initApkDownload() {
            const btn = document.getElementById('abApkBtn');
            const sec = document.getElementById('abApkSec');
            if (!btn || !sec) return;
            if (location.hostname === 'appassets.androidplatform.net') return;   // APK 内不显示
            initQrPanel();
            btn.addEventListener('click', e => {
                if (!isDesktopLike()) return;      // 手机/平板照常下载
                e.preventDefault();
                openQrPanel();
            });
            fetch('./apk/latest.json', { cache: 'no-store' })
                .then(r => r.ok ? r.json() : Promise.reject(new Error('no apk')))
                .then(j => {
                    if (!j || !j.version) return;
                    apkInfo = j;
                    btn.href = './apk/' + (j.file || 'kaleidosu-latest.apk');
                    btn.title = '安卓版 v' + j.version + ' · ' + (j.size / 1048576).toFixed(1) + ' MB'
                        + (j.sha256 ? '\nSHA-256: ' + j.sha256 : '');
                    document.getElementById('abApkVer').textContent = 'v' + j.version + ' · ' + (j.size / 1048576).toFixed(1) + ' MB';
                    sec.hidden = false;
                })
                .catch(() => { /* 没发布就整节隐藏 */ });
        }

        // 调试钩子：?debug=1 时可从控制台读已解析的谱面（排查时间轴用）
        if (new URLSearchParams(location.search).get('debug') === '1') {
            window.__osuDebug = {
                get map() { return currentMap; },
                get time() { return currentPlayTimeMs; },
                get combo() { return combo; },
                get fx() { return {
                    kiaiVisible: !!(pixiKiai && pixiKiai.visible),
                    kiaiAlpha: (pixiKiai && pixiKiai.children && pixiKiai.children.length) ? pixiKiai.children[0].alpha : null,
                    comboPos: pixiCombo ? [Math.round(pixiCombo.position.x), Math.round(pixiCombo.position.y)] : null,
                    comboScale: pixiCombo ? +pixiCombo.scale.x.toFixed(3) : null,
                    canvas: pixiApp ? [pixiApp.renderer.width, pixiApp.renderer.height] : null
                }; },
                get state() { return { gameActive, isPaused, playRate, globalOffset, audioCompMs }; }
            };
        }

        window.addEventListener('DOMContentLoaded', () => {
            initApkDownload();
            initInfoCopy();
            initShareParams();
            initShareLinks();
            initCustomSelects();
            bindEvents();
            initSearchAvailability();
            
            if (!audioCtx) {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                effectNode = audioCtx.createGain(); effectNode.gain.value = parseFloat(document.getElementById('effectVol').value); effectNode.connect(audioCtx.destination);
            }
            
            loadLocalProfile();
            renderRecent();
            fitCanvas();
            renderStaticBlank();
            checkForUpdates(); 
        });
    
