/* 数据：镜像下载、曲名搜索、最近播放、IndexedDB 缓存 */
        // ================== 在线下载（镜像源） ==================
        const MIRRORS = [
            { name: 'Sayobot 小夜 · 国内', tpl: 'https://txy1.sayobot.cn/beatmaps/download/novideo/{id}' },
            { name: 'Sayobot 小夜 · 带视频', tpl: 'https://txy1.sayobot.cn/beatmaps/download/full/{id}' },
            { name: 'Nerinyan · 海外', tpl: 'https://api.nerinyan.moe/d/{id}' },
            { name: 'Catboy · 海外', tpl: 'https://catboy.best/d/{id}' },
            { name: 'osu.direct · 海外', tpl: 'https://osu.direct/api/d/{id}' },
            { name: '自定义模板', tpl: '' }
        ];
        const isCustomMirror = () => document.getElementById('mirrorSelect').value == MIRRORS.length - 1;

        function parseSetId(raw) {
            const v = (raw || '').trim(); if (!v) return null;
            if (/^\d+$/.test(v)) return +v;
            let m = v.match(/beatmapsets\/(\d+)/i); if (m) return +m[1];
            m = v.match(/[?&]id=(\d+)/i);           if (m) return +m[1];
            m = v.match(/\/s\/(\d+)/i);            if (m) return +m[1];
            m = v.match(/\/d\/(\d+)/i);            if (m) return +m[1];
            return null;
        }

        const DL_API_BASE = location.hostname === 'appassets.androidplatform.net' || location.port === '8088' || /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(location.hostname)
            ? 'https://kaleidosu.yhs233.top/api'
            : '/api';
        async function resolveBeatmapId(bid) {
            try {
                const r = await fetch(DL_API_BASE + '/beatmap?id=' + encodeURIComponent(bid));
                if (!r.ok) return null;
                const j = await r.json();
                return j && j.SetID ? j : null;
            } catch (e) { return null; }
        }

        function initMirrors() {
            const sel = document.getElementById('mirrorSelect'); sel.innerHTML = '';
            MIRRORS.forEach((m, i) => {
                const o = document.createElement('option'); o.value = i; o.textContent = m.name; sel.appendChild(o);
            });
            sel.addEventListener('change', () => {
                document.getElementById('mirrorTpl').style.display = isCustomMirror() ? 'flex' : 'none';
            });
        }

        // ===== 下载状态机 =====
        let dlBusy = false, dlCtrl = null, dlCancelled = false;

        function setDlBtn(mode, text, pct, indet) {
            if (mode === 'busy') shareNote(text, indet ? null : (typeof pct === 'number' ? pct : null), null);
            else if (mode === 'done') shareNote(text, 100, 'good');
            else if (mode === 'fail') shareNote(text, null, 'bad');
            const btn = document.getElementById('dlBtn');
            btn.className = 'dl-btn' + (mode === 'idle' ? '' : ' ' + (mode === 'busy' ? 'busy' : mode));
            btn.querySelector('.lbl').textContent = text;
            const fill = btn.querySelector('.fill'), pctEl = btn.querySelector('.pct');
            if (indet) {
                fill.classList.add('indet'); fill.style.width = '';
                pctEl.textContent = typeof pct === 'string' ? pct : '';
            } else if (typeof pct === 'number') {
                fill.classList.remove('indet'); fill.style.width = pct + '%'; pctEl.textContent = pct + '%';
            } else {
                fill.classList.remove('indet'); fill.style.width = '0%';
                pctEl.textContent = typeof pct === 'string' ? pct : '';
            }
        }

        function setDlTip(msg, warn) {
            if (msg) shareNote(msg, null, warn ? 'bad' : null);
            const t = document.getElementById('dlTip');
            t.className = 'dl-tip' + (warn ? ' warn' : '');
            t.textContent = msg || '';
        }

        // ===== 曲名搜索：把曲名换成 SetID，下载链完全不受影响 =====
        // 网页版走同源 /api/search；APK 里页面跑在 appassets.androidplatform.net，
        // 本地壳没有服务端，改打线上同源接口（该接口已开 CORS *）
        const DL_SEARCH_API = location.hostname === 'appassets.androidplatform.net'
            ? 'https://kaleidosu.yhs233.top/api/search'
            : '/api/search';
        // 搜索只在正式域名（和 APK 内嵌页面）开放；本地预览、预览部署都没有可用的服务端函数
        const SEARCH_HOST = location.hostname;
        const SEARCH_HOSTS = ['kaleidosu.yhs233.top', 'osu-web.yhs233.top', 'osu.yhs233.top', 'appassets.androidplatform.net'];
        const SEARCH_ENABLED = SEARCH_HOSTS.includes(SEARCH_HOST);
        let SEARCH_OFF_REASON = '';
        if (!SEARCH_ENABLED) {
            if (location.protocol === 'file:') {
                SEARCH_OFF_REASON = '页面是以文件方式打开的，没有服务端可以转发搜索请求。';
            } else if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(SEARCH_HOST)) {
                SEARCH_OFF_REASON = '这是本地预览，没有部署 Cloudflare Pages 的搜索函数（/api/search）。';
            } else if (SEARCH_HOST.endsWith('.pages.dev')) {
                SEARCH_OFF_REASON = '这是 Cloudflare 的预览部署，搜索接口只在正式域名 kaleidosu.yhs233.top 开放。';
            } else {
                SEARCH_OFF_REASON = '当前域名（' + SEARCH_HOST + '）没有开放搜索接口。';
            }
            SEARCH_OFF_REASON += ' 填谱面集 ID 或粘 osu.ppy.sh 链接仍然可以下载。';
        }
        function initSearchAvailability() {
            if (SEARCH_ENABLED) return;
            const hint = document.querySelector('.dl-hint');
            if (hint) hint.textContent = '搜索不可用：' + SEARCH_OFF_REASON;
        }
        const DL_MODE_NAME = { 0: 'std', 1: 'taiko', 2: 'catch', 3: 'mania' };
        let dlSearchCtrl = null, dlSearchTimer = null, dlSearchSeq = 0;
        let lastLoadSource = null;   // 本次加载来源：{id} 或 {local, name}
        let dlSearchHits = [], dlSearchView = [], dlActiveIdx = 0, dlPickedSet = null;
        let dlRetryAfterResolve = false;
        let sharePendingVersion = null;   // ?b= 分享进来时，下载完成后要切的难度   // 全部镜像失败后按谱面 ID 重试，只试一次

        const dlSearchBox = () => document.getElementById('dlSearch');
        const dlSearchListEl = () => document.getElementById('dlSearchList');

        function dlLooksLikeIdOrLink(v) {
            return /^\d+$/.test(v) || /osu\.ppy\.sh|beatmapsets\/|\/b\/|\/s\/|\/d\/|^https?:\/\//i.test(v);
        }
        function dlSetSearchState(s) {
            const el = document.getElementById('dlSearchState');
            if (el) el.textContent = s || '';
        }
        function dlOpenSearch() { dlSearchBox().classList.add('on'); }
        function dlCloseSearch() {
            dlSearchBox().classList.remove('on');
            dlSetSearchState('');
        }
        function dlHitView() {
            const all = document.getElementById('dlAllMode').checked;
            return dlSearchHits.filter(s => all || (s.ChildrenBeatmaps || []).some(b => b.Mode === 0 || b.Mode === 1 || b.Mode === 2 || b.Mode === 3));
        }
        function dlModeLabel(set) {
            const ms = [...new Set((set.ChildrenBeatmaps || []).map(b => b.Mode))].sort();
            return ms.length ? ms.map(m => DL_MODE_NAME[m] || ('mode ' + m)).join(' / ') : '-';
        }
        function dlStarRange(set) {
            const rs = (set.ChildrenBeatmaps || []).map(b => b.DifficultyRating).filter(v => typeof v === 'number');
            if (!rs.length) return '-';
            const lo = Math.min(...rs), hi = Math.max(...rs);
            return '★' + lo.toFixed(1) + (hi > lo ? ' – ' + hi.toFixed(1) : '');
        }
        function dlNoneRow(text) {
            const list = dlSearchListEl();
            list.innerHTML = '';
            const d = document.createElement('div');
            d.className = 'dl-s-none';
            d.textContent = text;
            list.appendChild(d);
        }
        function dlRenderSearch() {
            dlSearchView = dlHitView();
            dlOpenSearch();
            const list = dlSearchListEl();
            list.innerHTML = '';
            if (!dlSearchView.length) {
                dlNoneRow(dlSearchHits.length
                    ? '这些谱面没有当前已适配模式（osu!standard / taiko / catch / mania）。勾选「显示全部模式」可查看其他模式。'
                    : '没找到匹配的谱面。换个关键词，或直接填 ID。');
                dlSetSearchState(dlSearchHits.length ? '0 条已适配模式' : '没找到');
                return;
            }
            if (dlActiveIdx >= dlSearchView.length) dlActiveIdx = 0;
            dlSetSearchState(dlSearchView.length + ' 条' + (matchMedia('(hover:hover)').matches ? ' · ↑↓ 选择 · 回车确认' : ''));
            dlSearchView.forEach((s, i) => {
                const row = document.createElement('div');
                row.className = 'dl-s-row' + (i === dlActiveIdx ? ' on' : '');
                row.setAttribute('role', 'option');
                const img = document.createElement('img');
                img.className = 'dl-s-cover'; img.alt = ''; img.loading = 'lazy';
                img.src = 'https://assets.ppy.sh/beatmaps/' + s.SetID + '/covers/list.jpg';
                const main = document.createElement('div');
                main.className = 'dl-s-main';
                const name = document.createElement('div');
                name.className = 'dl-s-name';
                name.textContent = ((s.Artist || '') + ' - ' + (s.Title || '')).trim();
                const sub = document.createElement('div');
                sub.className = 'dl-s-sub';
                sub.textContent = [
                    s.Creator ? 'mapped by ' + s.Creator : '',
                    (s.ChildrenBeatmaps || []).length + ' 难度',
                    typeof s.Favourites === 'number' ? '♥ ' + s.Favourites : ''
                ].filter(Boolean).join(' · ');
                const tags = document.createElement('div');
                tags.className = 'dl-s-tags';
                const mode = document.createElement('span');
                mode.className = 'dl-s-mode' + ((s.ChildrenBeatmaps || []).some(b => b.Mode === 0 || b.Mode === 1 || b.Mode === 2 || b.Mode === 3) ? '' : ' other');
                mode.textContent = dlModeLabel(s);
                const star = document.createElement('span'); star.textContent = dlStarRange(s);
                const date = document.createElement('span'); date.textContent = (s.LastUpdate || s.ApprovedDate || '').slice(0, 10);
                tags.append(mode, star, date);
                main.append(name, sub, tags);
                row.append(img, main);
                row.addEventListener('click', () => { dlActiveIdx = i; dlMarkActive(); dlPickSearch(s); });
                list.appendChild(row);
            });
        }
        let dlIdLookupCtrl = null, dlIdLookupSeq = 0;
        let dlIdLookupFor = '', dlIdLookupInfo = null, dlIdLookupFailedFor = '';
        const DL_MODE_FULL = { 0: 'osu!standard', 1: 'osu!taiko', 2: 'osu!catch', 3: 'osu!mania' };
        function dlRenderIdPreview(kind, info, rawId) {
            dlIdLookupFor = String(rawId); dlIdLookupInfo = { kind, info }; dlIdLookupFailedFor = '';
            const list = dlSearchListEl();
            list.innerHTML = '';
            const isSet = kind === 'set';
            const maps = isSet ? (info.Beatmaps || []) : [info];
            const modes = [...new Set(maps.map(b => DL_MODE_FULL[b.Mode] || ('mode ' + b.Mode)))];
            const stars = maps.map(b => Number(isSet ? b.Star : b.Star) || 0).filter(n => n > 0);
            const starText = stars.length ? '★ ' + Math.min(...stars).toFixed(1) + (Math.max(...stars) > Math.min(...stars) ? '–' + Math.max(...stars).toFixed(1) : '') : '星级暂无';
            const card = document.createElement('div'); card.className = 'dl-id-preview';
            const cover = document.createElement('img'); cover.className = 'dl-s-cover'; cover.alt = ''; cover.loading = 'lazy';
            cover.src = 'https://assets.ppy.sh/beatmaps/' + info.SetID + '/covers/list.jpg';
            const main = document.createElement('div'); main.className = 'dl-s-main';
            const title = document.createElement('div'); title.className = 'dl-s-name';
            title.textContent = [info.Artist, info.Title].filter(Boolean).join(' — ') || '未知曲目';
            const sub = document.createElement('div'); sub.className = 'dl-s-sub';
            sub.textContent = [info.Creator ? '谱师：' + info.Creator : '', isSet ? maps.length + ' 个难度' : '难度：' + (info.Version || '未知'), modes.join(' / '), starText].filter(Boolean).join(' · ');
            const ids = document.createElement('div'); ids.className = 'dl-s-sub';
            ids.textContent = (isSet ? '谱面集 ID：' + info.SetID : '谱面 ID：' + (info.BeatmapID || rawId) + ' → 谱面集 ID：' + info.SetID);
            main.append(title, sub, ids); card.append(cover, main);
            const action = document.createElement('button'); action.type = 'button'; action.className = 'dl-id-preview-action';
            action.textContent = isSet ? '确认此谱面集并下载' : '确认此难度并下载';
            action.addEventListener('click', () => {
                setDlTip(isSet ? '将下载谱面集 ' + info.SetID + '（' + maps.length + ' 个难度）。' : '将下载谱面集 ' + info.SetID + '，导入后切到「' + (info.Version || '所选') + '」难度。');
                downloadOsz();
            });
            const wrap = document.createElement('div'); wrap.className = 'dl-id-preview-wrap';
            wrap.append(card, action); list.appendChild(wrap);
            dlOpenSearch();
            dlSetSearchState(isSet ? '谱面集 ID' : '谱面 ID');
        }
        async function dlLookupNumericId(id) {
            const seq = ++dlIdLookupSeq;
            dlIdLookupFor = ''; dlIdLookupInfo = null; dlIdLookupFailedFor = '';
            if (dlIdLookupCtrl) { try { dlIdLookupCtrl.abort(); } catch (e) {} }
            dlIdLookupCtrl = new AbortController();
            dlOpenSearch(); dlSearchListEl().innerHTML = '';
            dlNoneRow('正在查询谱面信息…'); dlSetSearchState('查询中…');
            const signal = dlIdLookupCtrl.signal;
            try {
                const setRes = await fetch(DL_API_BASE + '/beatmap?set=' + encodeURIComponent(id), { signal });
                if (seq !== dlIdLookupSeq) return;
                if (setRes.ok) {
                    const setInfo = await setRes.json();
                    if (setInfo && setInfo.SetID) { dlRenderIdPreview('set', setInfo, id); return; }
                }
                const mapRes = await fetch(DL_API_BASE + '/beatmap?id=' + encodeURIComponent(id), { signal });
                if (seq !== dlIdLookupSeq) return;
                if (!mapRes.ok) throw new Error(mapRes.status === 404 ? '没找到这个谱面 ID。' : '暂时无法查询谱面信息。');
                const mapInfo = await mapRes.json();
                if (!mapInfo || !mapInfo.SetID) throw new Error('暂时无法查询谱面信息。');
                dlRenderIdPreview('beatmap', mapInfo, id);
            } catch (e) {
                if (e.name === 'AbortError' || seq !== dlIdLookupSeq) return;
                dlIdLookupFailedFor = String(id);
                dlNoneRow(e.message || '暂时无法查询谱面信息。'); dlSetSearchState('查询失败');
            }
        }
        function dlMarkActive() {
            const rows = document.querySelectorAll('#dlSearchList .dl-s-row');
            rows.forEach((r, i) => {
                r.classList.toggle('on', i === dlActiveIdx);
                r.classList.toggle('picked', !!(dlPickedSet && dlSearchView[i] && dlSearchView[i].SetID === dlPickedSet.SetID));
                if (i === dlActiveIdx) r.scrollIntoView({ block: 'nearest' });
            });
        }
        async function dlDoSearch(q) {
            if (!SEARCH_ENABLED) {
                if (dlSearchCtrl) { try { dlSearchCtrl.abort(); } catch (e) {} }
                dlOpenSearch();
                dlNoneRow('搜索不可用：' + SEARCH_OFF_REASON);
                dlSetSearchState('不可用');
                return;
            }
            const seq = ++dlSearchSeq;
            if (dlSearchCtrl) { try { dlSearchCtrl.abort(); } catch (e) {} }
            dlSearchCtrl = new AbortController();
            dlSetSearchState('搜索中…');
            try {
                const res = await fetch(DL_SEARCH_API + '?q=' + encodeURIComponent(q), { signal: dlSearchCtrl.signal });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const data = await res.json();
                if (seq !== dlSearchSeq) return;
                if (!Array.isArray(data)) throw new Error('返回格式异常');
                dlSearchHits = data; dlActiveIdx = 0;
                dlRenderSearch();
            } catch (e) {
                if (e.name === 'AbortError' || seq !== dlSearchSeq) return;
                dlSearchHits = []; dlSearchView = []; dlActiveIdx = 0;
                dlOpenSearch();
                dlNoneRow('搜索暂时不可用。直接填 ID 或粘链接，下载不受影响。');
                dlSetSearchState('不可用');
            }
        }
        function dlClearPick() {
            dlPickedSet = null;
            if (!dlBusy) setDlBtn('idle', '下载并导入', null, false);
        }
        function dlPickSearch(s) {
            if (!s || dlBusy) return;
            clearTimeout(dlSearchTimer);
            dlPickedSet = s;
            document.getElementById('dlInput').value = String(s.SetID);
            dlMarkActive();
            const label = ((s.Artist || '') + ' - ' + (s.Title || '')).trim();
            const short = label.length > 16 ? label.slice(0, 16) + '…' : label;
            setDlBtn('idle', '下载：' + short, null, false);
            const hasSupported = (s.ChildrenBeatmaps || []).some(b => b.Mode === 0 || b.Mode === 1 || b.Mode === 2 || b.Mode === 3);
            setDlTip(hasSupported
                ? '已选中「' + label + '」。列表保持展开可改选；点上面的按钮开始下载。'
                : '已选中「' + label + '」，但没有当前已适配的 osu!standard / taiko / catch / mania 难度。', !hasSupported);
        }
        function dlOnSearchInput() {
            if (dlBusy) return;
            clearTimeout(dlSearchTimer);
            dlClearPick();
            setDlTip('');
            const v = document.getElementById('dlInput').value.trim();
            if (dlSearchCtrl) { try { dlSearchCtrl.abort(); } catch (e) {} }
            dlSearchSeq++;
            if (dlIdLookupCtrl) { try { dlIdLookupCtrl.abort(); } catch (e) {} }
            dlIdLookupSeq++; dlIdLookupFor = ''; dlIdLookupInfo = null; dlIdLookupFailedFor = '';
            if (/^\d+$/.test(v)) {
                dlOpenSearch(); dlSetSearchState('');
                dlSearchTimer = setTimeout(() => dlLookupNumericId(v), 350);
                return;
            }
            if (!v || dlLooksLikeIdOrLink(v)) { dlCloseSearch(); return; }
            if (!SEARCH_ENABLED) {
                dlOpenSearch();
                dlNoneRow('搜索不可用：' + SEARCH_OFF_REASON);
                dlSetSearchState('不可用');
                return;
            }
            if (v.length < 2) {
                dlOpenSearch();
                dlSearchListEl().innerHTML = '';
                dlSetSearchState('再多打一个字…');
                return;
            }
            dlOpenSearch();
            dlSetSearchState('搜索中…');
            dlSearchTimer = setTimeout(() => dlDoSearch(v), 400);
        }
        function resetDlSearch() {
            clearTimeout(dlSearchTimer);
            if (dlSearchCtrl) { try { dlSearchCtrl.abort(); } catch (e) {} }
            if (dlIdLookupCtrl) { try { dlIdLookupCtrl.abort(); } catch (e) {} }
            dlIdLookupSeq++; dlIdLookupFor = ''; dlIdLookupInfo = null; dlIdLookupFailedFor = '';
            dlSearchHits = []; dlSearchView = []; dlActiveIdx = 0; dlPickedSet = null;
            dlSearchListEl().innerHTML = '';
            dlCloseSearch();
            if (!dlBusy) setDlBtn('idle', '下载并导入', null, false);   // 重开弹层时按钮复位
        }

        // ================== 最近播放 ==================
        // ================== 本地谱面缓存（IndexedDB） ==================
        const LOCAL_CACHE_DB = 'osu_local_cache_v1';
        const LOCAL_CACHE_MAX = 10;                       // 最多保留 10 个（本地 + 下载）
        const LOCAL_CACHE_MAX_BYTES = 150 * 1024 * 1024;  // 总量上限 150MB
        let localCacheDb = null;
        function cacheDb() {
            if (localCacheDb) return Promise.resolve(localCacheDb);
            return new Promise((resolve, reject) => {
                if (!window.indexedDB) return reject(new Error('no indexedDB'));
                const req = indexedDB.open(LOCAL_CACHE_DB, 1);
                req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('files')) req.result.createObjectStore('files'); };
                req.onsuccess = () => { localCacheDb = req.result; resolve(localCacheDb); };
                req.onerror = () => reject(req.error);
            });
        }
        function cacheTx(mode, fn) {
            return cacheDb().then(db => new Promise((res, rej) => {
                const tx = db.transaction('files', mode), st = tx.objectStore('files');
                const rq = fn(st);
                tx.oncomplete = () => res(rq && rq.result);
                tx.onerror = () => rej(tx.error);
            }));
        }
        const idbGet = key => cacheTx('readonly', st => st.get(key));
        const idbPut = (key, val) => cacheTx('readwrite', st => st.put(val, key));
        const idbDelete = key => cacheTx('readwrite', st => st.delete(key));
        const idbClear = () => cacheTx('readwrite', st => st.clear());

        async function cacheLocalFile(file, forcedKey) {
            if (!file || !window.indexedDB) return null;
            if (file.size > 40 * 1024 * 1024) return null;   // 单个太大就不缓存
            try {
                const keys = await cacheTx('readonly', st => st.getAllKeys()) || [];
                const recs = [];
                for (const k of keys) {
                    const r = await idbGet(k);
                    if (r) recs.push({ key: k, at: r.at || 0, size: r.size || 0 });
                }
                recs.sort((a, b) => a.at - b.at);
                let total = recs.reduce((s, r) => s + r.size, 0);
                const exist = forcedKey ? recs.findIndex(r => r.key === forcedKey) : -1;
                if (exist >= 0) { total -= recs[exist].size; recs.splice(exist, 1); }
                while (recs.length && (recs.length >= LOCAL_CACHE_MAX || total + file.size > LOCAL_CACHE_MAX_BYTES)) {
                    const old = recs.shift();
                    await idbDelete(old.key);
                    total -= old.size;
                }
                const key = forcedKey || ('lf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
                await idbPut(key, { blob: file, name: file.name, size: file.size, at: Date.now() });
                return key;
            } catch (e) { return null; }
        }

        function readRecent() {
            try {
                const a = JSON.parse(localStorage.getItem('osu_recent_v1') || '[]');
                return Array.isArray(a) ? a.filter(x => x && typeof x === 'object') : [];
            } catch (e) { return []; }
        }
        function rememberRecent(entry) {
            if (!entry) return;
            const list = readRecent().filter(x => {
                if (entry.id && x.id === entry.id) return false;
                if (entry.local && x.local && x.name === entry.name) return false;
                return true;
            });
            list.unshift(entry);
            try { localStorage.setItem('osu_recent_v1', JSON.stringify(list.slice(0, CFG.recentMax))); } catch (e) {}
            renderRecent();
        }
        async function rememberRecentFromLoad() {
            const map = beatmapFiles && beatmapFiles[0]; if (!map) return;
            const md = map.metadata || {};
            const base = {
                title: md.TitleUnicode || md.Title || '未知曲目',
                artist: md.ArtistUnicode || md.Artist || '',
                star: map.starRating || 0,
                at: Date.now()
            };
            if (lastLoadSource && lastLoadSource.local) {
                const key = lastLoadSource.cacheKey || (lastLoadSource.file ? await cacheLocalFile(lastLoadSource.file) : null);
                rememberRecent({ ...base, local: true, name: lastLoadSource.name || '', cacheKey: key || undefined });
            } else if (lastLoadSource && lastLoadSource.id) {
                const key = lastLoadSource.cacheKey || (lastLoadSource.file ? await cacheLocalFile(lastLoadSource.file, 'set-' + lastLoadSource.id) : null);
                rememberRecent({ ...base, id: lastLoadSource.id, cacheKey: key || undefined });
            }
        }
        function renderRecent() {
            const wrap = document.getElementById('dlRecentWrap'), box = document.getElementById('dlRecent');
            if (!wrap || !box) return;
            const list = readRecent();
            box.innerHTML = '';
            wrap.hidden = !list.length;
            list.forEach(item => {
                const row = document.createElement('div');
                row.className = 'dl-r-row' + (item.local ? ' local' : '');
                let cover;
                if (item.id) {
                    cover = document.createElement('img');
                    cover.className = 'dl-r-cover'; cover.alt = ''; cover.loading = 'lazy';
                    cover.src = 'https://assets.ppy.sh/beatmaps/' + item.id + '/covers/list.jpg';
                } else {
                    cover = document.createElement('div');
                    cover.className = 'dl-r-cover local'; cover.textContent = '本地';
                }
                const main = document.createElement('div'); main.className = 'dl-r-main';
                const name = document.createElement('div'); name.className = 'dl-r-name';
                name.textContent = ((item.artist ? item.artist + ' - ' : '') + (item.title || '')).trim();
                const sub = document.createElement('div'); sub.className = 'dl-r-sub';
                const st = document.createElement('span');
                st.textContent = item.star ? '★' + Number(item.star).toFixed(2) : '';
                const kind = document.createElement('span');
                kind.textContent = item.local ? (item.cacheKey ? '本地缓存 · 点击恢复' : '本地文件 · 需重新导入') : (item.cacheKey ? '已缓存 · 点击恢复' : '在线 · 点击重新下载');
                sub.append(st, kind);
                main.append(name, sub);
                row.append(cover, main);
                row.addEventListener('click', () => useRecent(item));
                box.appendChild(row);
            });
        }
        async function restoreRecentCache(file, title, label) {
            setDlTip('正在从' + label + '恢复「' + title + '」…');
            const loaded = await handleOszUpload(file);
            if (loaded && beatmapFiles && beatmapFiles.length) {
                setDlTip('已从' + label + '加载完成：「' + title + '」，共 ' + beatmapFiles.length + ' 个难度。');
            } else {
                setDlTip(label + '加载失败或没有可用难度，请重新下载或导入谱面。', true);
            }
        }

        async function useRecent(item) {
            if (dlBusy || !item) return;
            if (item.local) {
                if (item.cacheKey) {
                    try {
                        const rec = await idbGet(item.cacheKey);
                        if (rec && rec.blob) {
                            const fname = rec.name || item.name || 'beatmap.osz';
                            lastLoadSource = { local: true, name: fname, file: new File([rec.blob], fname), cacheKey: item.cacheKey };
                            await restoreRecentCache(lastLoadSource.file, item.title || fname, '本地缓存');
                            return;
                        }
                    } catch (e) {}
                }
                setDlTip('这条本地谱面没有缓存，请点「导入 .osz」重新选这个文件。', true);
                return;
            }
            if (item.cacheKey) {
                try {
                    const rec = await idbGet(item.cacheKey);
                    if (rec && rec.blob) {
                        const fname = rec.name || (item.id + '.osz');
                        lastLoadSource = { id: item.id, name: fname, file: new File([rec.blob], fname), cacheKey: item.cacheKey };
                        await restoreRecentCache(lastLoadSource.file, item.title || item.id, '谱面缓存');
                        return;
                    }
                } catch (e) {}
            }
            const input = document.getElementById('dlInput');
            resetDlSearch();
            input.value = String(item.id);
            dlPickedSet = null;
            setDlTip('正在重新下载「' + (item.title || item.id) + '」…');
            downloadOsz();
        }

        function dlLogRow(state, name, detail) {
            const box = document.getElementById('dlLog');
            box.classList.add('on');
            const row = document.createElement('div');
            row.className = 'dl-row ' + state;
            row.innerHTML = '<span class="ic"></span><span class="nm"></span><span class="st"></span>';
            row.querySelector('.ic').textContent = state === 'ok' ? '✓' : state === 'bad' ? '✕' : '·';
            row.querySelector('.nm').textContent = name;
            row.querySelector('.st').textContent = detail;
            box.appendChild(row);
            return row;
        }

        function dlSetRow(row, state, detail) {
            if (!row) return;
            row.className = 'dl-row ' + state;
            row.querySelector('.ic').textContent = state === 'ok' ? '✓' : state === 'bad' ? '✕' : '·';
            row.querySelector('.st').textContent = detail;
        }

        function dlResetIdle(text, delay) {
            setTimeout(() => { if (!dlBusy) setDlBtn('idle', '下载并导入', null, false); }, delay || 0);
            if (text) setDlBtn('idle', text, null, false);
        }

        function dlFinishCancel(row) {
            dlSetRow(row, 'bad', '已取消');
            if (dlCtrl) { try { dlCtrl.abort(); } catch (e) {} }
            dlBusy = false; dlCancelled = false; dlCtrl = null;
            document.getElementById('dlCancelBtn').style.display = 'none';
            setDlBtn('idle', '已取消', null, false);
            setDlTip('下载已取消，可以重新开始。');
            setTimeout(() => { if (!dlBusy) setDlBtn('idle', '下载并导入', null, false); }, 1800);
        }

        async function fetchOsz(url, opts) {
            const o = opts || {};
            const ctrl = new AbortController();
            /* 两段式超时：
               连接阶段只等首字节，收到数据后切换成「空闲超时」——连续多久没有新数据才算断。
               原来是单个 20s 全局计时，带视频的大谱面在中低速网络下一定会被掐断。 */
            const CONNECT_MS = o.connectMs || CFG.dlConnectMs;
            const IDLE_MS = o.idleMs || CFG.dlIdleMs;

            let timer = null, reason = null;
            const arm = (ms, why) => {
                clearTimeout(timer);
                timer = setTimeout(() => { reason = why; try { ctrl.abort(); } catch (e) {} }, ms);
            };
            const relay = () => { reason = 'user'; try { ctrl.abort(); } catch (e) {} };

            if (o.signal) o.signal.addEventListener('abort', relay);
            arm(CONNECT_MS, 'connect');

            try {
                const res = await fetch(url, { signal: ctrl.signal });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                if (o.onFirstByte) o.onFirstByte();
                arm(IDLE_MS, 'idle');

                const total = +res.headers.get('Content-Length') || 0;
                const cd = res.headers.get('Content-Disposition') || '';
                const fm = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
                let chunks = [], got = 0;
                if (res.body && res.body.getReader) {
                    const reader = res.body.getReader();
                    for (;;) {
                        const { done, value } = await reader.read(); if (done) break;
                        arm(IDLE_MS, 'idle');
                        chunks.push(value); got += value.length;
                        if (o.onProgress) o.onProgress(got, total);
                    }
                } else {
                    chunks = [await res.arrayBuffer()]; got = chunks[0].byteLength;
                    if (o.onProgress) o.onProgress(got, total);
                }
                let name = fm ? fm[1] : '';
                try { name = decodeURIComponent(name); } catch (e) {}
                return { blob: new Blob(chunks, { type: 'application/zip' }), name };
            } catch (e) {
                if (reason && e.name === 'AbortError') {
                    const err = new Error(reason === 'connect' ? '连接超时' : '传输中断');
                    err.reason = reason;
                    throw err;
                }
                throw e;
            } finally {
                clearTimeout(timer);
                if (o.signal) o.signal.removeEventListener('abort', relay);
            }
        }

        async function downloadOsz() {
            if (dlBusy) return;
            clearTimeout(dlSearchTimer);
            const raw = document.getElementById('dlInput').value.trim();
            const inputEl = document.getElementById('dlInput');
            if (!raw) {
                inputEl.classList.remove('dl-shake'); void inputEl.offsetWidth; inputEl.classList.add('dl-shake');
                setDlTip('先填谱面集 ID、谱面 ID，或者粘贴链接', true);
                return;
            }
            let sid = parseSetId(raw);
            if (/^\d+$/.test(raw)) {
                if (dlIdLookupFor !== raw && dlIdLookupFailedFor !== raw) {
                    setDlTip('先查询谱面信息，避免把谱面 ID 当成谱面集 ID 下载。');
                    dlLookupNumericId(raw);
                    return;
                }
                if (dlIdLookupInfo && dlIdLookupFor === raw && dlIdLookupInfo.kind === 'beatmap') {
                    sid = dlIdLookupInfo.info.SetID;
                    sharePendingVersion = dlIdLookupInfo.info.Version || null;
                }
                if (dlIdLookupFailedFor === raw) setDlTip('未能读取谱面信息，将按谱面集 ID 尝试下载。', true);
            }
            if (!sid && /\/(b|beatmaps)\/\d+/i.test(raw)) {
                // 单个谱面的链接不再代拆：直接让用户填数字（数字会自动识别两种 ID）
                inputEl.classList.remove('dl-shake'); void inputEl.offsetWidth; inputEl.classList.add('dl-shake');
                setDlTip('这是单个谱面的链接：把最后那串数字填进来就行，会自动识别是谱面集还是谱面。', true);
                return;
            }
            if (!sid) {
                // 认不出 ID → 当成曲名，直接搜一次（不必等防抖）
                if (raw.length >= 2 && !dlBusy) {
                    clearTimeout(dlSearchTimer);
                    dlOpenSearch();
                    if (!SEARCH_ENABLED) {
                        dlNoneRow('搜索不可用：' + SEARCH_OFF_REASON);
                        dlSetSearchState('不可用');
                        setDlTip('搜索不可用，填 ID 或粘链接即可下载。', true);
                        return;
                    }
                    dlSetSearchState('搜索中…');
                    setDlTip('没认出 ID，正在按曲名搜索…');
                    dlDoSearch(raw);
                    return;
                }
                inputEl.classList.remove('dl-shake'); void inputEl.offsetWidth; inputEl.classList.add('dl-shake');
                setDlTip('没认出 ID。填谱面集/谱面 ID、粘链接，或直接打曲名搜索', true);
                return;
            }

            const sel = document.getElementById('mirrorSelect');
            let queue;
            if (isCustomMirror()) {
                const tpl = document.getElementById('mirrorTplInput').value.trim();
                if (!tpl.includes('{id}')) { setDlTip('自定义模板里必须有 {id} 占位符', true); return; }
                queue = [{ name: '自定义', tpl }];
            } else {
                queue = [MIRRORS[+sel.value], ...MIRRORS.filter((m, i) => m.tpl && i !== +sel.value)];
            }

            dlBusy = true; dlCancelled = false; dlCtrl = new AbortController();
            document.getElementById('dlCancelBtn').style.display = '';
            const logBox = document.getElementById('dlLog');
            logBox.innerHTML = ''; logBox.classList.remove('on');
            dlCloseSearch();   // 开始下载就收起搜索结果，把空间让给进度日志
            setDlTip('');

            for (let i = 0; i < queue.length; i++) {
                const m = queue[i];
                const row = dlLogRow('wait', m.name, '连接中');
                setDlBtn('busy', '正在连接 ' + m.name.split(' ')[0] + '…', null, true);
                setDlTip('正在连接，12 秒没响应会自动换源，不用重复点。');

                try {
                    const got = await fetchOsz(m.tpl.replace('{id}', sid), {
                        signal: dlCtrl.signal,
                        onFirstByte: () => {
                            dlSetRow(row, 'wait', '下载中');
                            setDlBtn('busy', '下载中…', 0, false);
                            setDlTip('');
                        },
                        onProgress: (n, total) => {
                            if (total) {
                                const p = Math.min(100, Math.round(n / total * 100));
                                setDlBtn('busy', '下载中…', p, false);
                                dlSetRow(row, 'wait', p + '% · ' + (n / 1048576).toFixed(1) + ' MB');
                            } else {
                                setDlBtn('busy', '下载中…', (n / 1048576).toFixed(1) + ' MB', true);
                                dlSetRow(row, 'wait', (n / 1048576).toFixed(1) + ' MB');
                            }
                        }
                    });
                    if (got.blob.size < 4096) throw new Error('返回内容异常（' + got.blob.size + ' B）');

                    dlSetRow(row, 'ok', (got.blob.size / 1048576).toFixed(1) + ' MB');
                    setDlBtn('busy', '解析谱面…', null, true);
                    setDlTip('已在本地解包，接着加载难度。');
                    const gotFile = new File([got.blob], got.name || sid + '.osz', { type: 'application/zip' });
                    lastLoadSource = { id: sid, file: gotFile };
                    await handleOszUpload(gotFile);
                    const wantVer = sharePendingVersion; sharePendingVersion = null;
                    if (wantVer) {
                        const idx = (beatmapFiles || []).findIndex(m => (m.metadata || {}).Version === wantVer);
                        if (idx >= 0) { loadDifficulty(idx); setDlTip('已切到难度「' + wantVer + '」。'); }
                    }

                    setDlBtn('done', '✓ 已导入', null, false);
                    setDlTip('谱面集 ' + sid + ' 导入完成，去主界面点「开始」就能看。');
                    document.getElementById('dlCancelBtn').style.display = 'none';
                    dlBusy = false; dlCtrl = null;
                    dlResetIdle(null, 2600);
                    return;
                } catch (e) {
                    if (dlCancelled) return dlFinishCancel(row);
                    const why = e.reason === 'connect' ? '没响应' :
                                e.reason === 'idle' ? '传输中断' :
                                e.name === 'AbortError' ? '已中断' : e.message;
                    dlSetRow(row, 'bad', why);
                    setDlBtn('busy', '这个源不行，换下一个…', null, true);
                    setDlTip('当前源失败，正在自动尝试下一个镜像。');
                }
            }

            // 纯数字也可能其实是谱面 ID（镜像站只认谱面集 ID）：最后换算一次再重试
            if (/^\d+$/.test(raw) && !dlRetryAfterResolve && !(dlIdLookupInfo && dlIdLookupFor === raw && dlIdLookupInfo.kind === 'beatmap')) {
                dlRetryAfterResolve = true;
                const info = await resolveBeatmapId(+raw);
                dlRetryAfterResolve = false;
                if (info && info.SetID && String(info.SetID) !== raw) {
                    sharePendingVersion = info.Version || null;
                    document.getElementById('dlInput').value = String(info.SetID);
                    dlBusy = false; dlCtrl = null;
                    setDlTip('这个数字是谱面 ID，属于谱面集 ' + info.SetID + '，正在重新下载。');
                    return downloadOsz();
                }
            }

            setDlBtn('fail', '✕ 全部源失败', null, false);
            setDlTip('换一个源，或确认 ID 是否存在。也可以选「自定义模板」填自己的源。', true);
            document.getElementById('dlCancelBtn').style.display = 'none';
            dlBusy = false; dlCtrl = null;
        }

        function loadDifficulty(idx) {
            currentMap = beatmapFiles[idx]; if (!currentMap) return;
            document.body.classList.add('has-map');
            const mode = getModeForMap(currentMap);
            if (!mode) {
                updateStatus('暂不支持此谱面模式');
                return;
            }
            mode.configure(currentMap);
            resetGameState(); updateBeatmapInfo();
            if (pixiApp) buildPixiScene();   // 提前建场景，别等第一帧
        }

        function resetGameState() {
            loopGen++;
            gameActive = false; isPaused = false; currentPlayTimeMs = 0;
            document.getElementById('game-container').classList.remove('paused');
            document.getElementById('kiai-badge').style.display = 'none';
            combo = 0;
            clearHitBursts();
            if (typeof SFX !== 'undefined' && SFX.stopAllLoops) SFX.stopAllLoops();
            const mode = getModeForMap(currentMap);
            if (mode) mode.resetState(currentMap);
            els.progress.value = 0; setBtnIcon('pauseBtn', 'pause', '暂停'); document.getElementById('pauseBtn').disabled = true;
            document.getElementById('retryBtn').disabled = true; els.progress.disabled = true; document.getElementById('results-panel').style.display = 'none';

// 销毁旧音频，避免复用卡死
            if (audio) { 
                try { 
                    audio.pause(); 
                    audio.src = ""; 
                    audio.removeEventListener('ended', finishGame);
                    audio.load(); 
                } catch (e) {} 
                audio = null; 
            }
            
            if (audioBlobUrl) {
                if (!audioCtx) { initSoundEffects(); }
                audio = new MusicPlayer(audioCtx);
                audio.volume = parseFloat(document.getElementById('musicVol').value);
                audio.playbackRate = playRate;
                audio.addEventListener('ended', finishGame);
                audio.addEventListener('loadedmetadata', () => { if (currentMap) updateBeatmapInfo(); updateTimeDisplay(); });
                calibrateAudioComp();
                audio.load(audioBlobUrl).catch(() => updateStatus("音乐解码失败"));
            }
            try { els.bgVideo.pause(); els.bgVideo.currentTime = 0; els.bgVideo.style.opacity = 0; } catch (e) {}
            
            renderStaticBlank();
        }

        let playRate = 1;
        function applyPlayRate(r) {
            playRate = (r > 0 && r <= 4) ? r : 1;
            if (audio) { try { audio.playbackRate = playRate; } catch (e) {} }
            if (videoBlobUrl && els.bgVideo) { try { els.bgVideo.playbackRate = playRate; } catch (e) {} }
// 切换速度后重锚时钟
            if (gameActive && audio) { startAudioTime = audio.currentTime * 1000; startTimeStamp = performance.now(); clockAnchored = false; nextCalibAt = 0; }
        }

        function startGame() {
            if (!currentMap || !audio) return;
            if (gameActive) { if (isPaused) togglePause(); return; }
            if (!audio.buffer) updateStatus("音乐解码中，马上开始…");
            initSoundEffects(); gameActive = true; isPaused = false;
            document.getElementById('pauseBtn').disabled = false; document.getElementById('retryBtn').disabled = false; els.progress.disabled = false;
            
            audio.currentTime = 0; // 强制归零
            audio.playbackRate = playRate;
            audio.play().then(() => {
                calibrateAudioComp();   // ctx 已 running，此时读到的输出延迟才准
                if (videoBlobUrl && els.videoEnable.checked) { els.bgVideo.currentTime = audio.currentTime; els.bgVideo.play().catch(e => {}); els.bgVideo.style.opacity = 1 - parseFloat(els.bgDim.value); }
                startAudioTime = audio.currentTime * 1000; startTimeStamp = performance.now(); clockAnchored = false; nextCalibAt = 0;
                lastFpsUpdate = performance.now(); fpsFrames = 0; 
                runLoop();
            }).catch(err => { updateStatus("播放拦截。需要物理交互授权。"); gameActive = false; });
        }

        let showPerf = true;
let pureMode = false;          // 纯净模式：不绘制 kiai 相关内容
        let perfBeforePure = true;
        function togglePure() {
            pureMode = document.body.classList.toggle('pure');
            if (pureMode) { perfBeforePure = showPerf; showPerf = false; }
else { showPerf = perfBeforePure; }   // 退出时还原原状态
            document.getElementById('pureBtn').textContent = pureMode ? '退出纯净' : '纯净';
            if (!gameActive) renderStaticBlank();
        }

        function togglePause() {
            if (!gameActive || !audio) return;
            if (!isPaused) {
                isPaused = true; audio.pause(); stopSpinWind();
                if (typeof SFX !== 'undefined' && SFX.stopAllLoops) SFX.stopAllLoops();
                if (videoBlobUrl) els.bgVideo.pause();
                document.getElementById('game-container').classList.add('paused');
                setBtnIcon('pauseBtn', 'play', '继续播放');
            } else {
                isPaused = false;
                document.getElementById('game-container').classList.remove('paused');
                audio.play().then(() => {
                    if (videoBlobUrl && els.videoEnable.checked) { els.bgVideo.currentTime = audio.currentTime; els.bgVideo.play().catch(e => {}); }
                    startAudioTime = audio.currentTime * 1000; startTimeStamp = performance.now(); clockAnchored = false; nextCalibAt = 0;
                    setBtnIcon('pauseBtn', 'pause', '暂停');
                    runLoop();
                });
            }
        }

        let retryLastAt = 0;
        let retryBurstAt = [];
        function retryGame() {
            const now = performance.now();
            // 彩蛋：2 秒内连点 5 下重播
            retryBurstAt = retryBurstAt.filter(t => now - t < 2000);
            retryBurstAt.push(now);
            if (retryBurstAt.length >= 5) {
                retryBurstAt = [];
                showModal('bro...干嘛呢', '连点五下重播，键要坏了。', [{ label: '继续' }], null, { right: true });
                return;
            }
            // 连点会重复建播放器，旧解码回来后再叠一条 BGM；350ms 内只认一次
            if (now - retryLastAt < 350) return;
            retryLastAt = now;
            resetGameState();
            // Taiko 的可视节点与进度 seek 状态是窗口化缓存；重播时重建场景，避免复用失效节点。
            if (pixiApp) buildPixiScene();
            startGame();
        }

        // 拖/跳结束：把拖动期间停掉的音源接回去
        function endScrub() {
            isDraggingProgress = false;
            if (audio && audio._scrubResume) {
                audio._scrubResume = false;
                if (gameActive && !isPaused) {
                    audio.play();
                    startAudioTime = audio.currentTime * 1000; startTimeStamp = performance.now();
                    clockAnchored = false; nextCalibAt = 0;
                }
            }
        }

        function handleProgressDrag(targetSec) {
            if (!audio || !audio.duration) return;
            isDraggingProgress = true;
            // 键盘分支直接传目标秒数；拖拽分支由事件对象触发，走滑块换算
            const target = typeof targetSec === 'number' ? targetSec : (els.progress.value / 100) * audio.duration;
            audio.currentTime = target;
            if (videoBlobUrl) els.bgVideo.currentTime = target;
            
            combo = 0;
            clearHitBursts(); apTarget = null;

            startAudioTime = target * 1000; startTimeStamp = performance.now(); clockAnchored = false; nextCalibAt = 0;
            const targetMs = target * 1000;
            const mode = getModeForMap(currentMap);
            if (mode && typeof mode.beginSeek === 'function') mode.beginSeek(targetMs);
            hitObjects.forEach(c => {
                const end = c.endTime || c.timeMs;
                if (end < targetMs) { c.status = 'hit'; c.hitSoundPlayed = true; c.soundQueued = true; }
                else {
// 头部已在拖动点之前的物件保持 active 让光标接上，但头音与段内音不再补放
                    const headPassed = c.timeMs < targetMs;
                    c.status = 'active'; c.sliderStarted = false;
                    c.hitSoundPlayed = headPassed; c.soundQueued = headPassed;
                    c.currentTick = (headPassed && c.duration) ? Math.floor((targetMs - c.timeMs) / c.duration) : -1;
                    c.lastTickIdx = headPassed ? Math.floor((targetMs - c.timeMs) / CFG.sliderTickMs) : -1;
                }
                if (mode && typeof mode.seekObject === 'function') mode.seekObject(c, targetMs);
            });
            updateTimeDisplay();

// 暂停中跳转立即出帧
            if (gameActive && isPaused) { try { renderScene(targetMs); } catch (e) { } }
        }

// 图标按钮：状态靠图标与 title 表达
        function setBtnIcon(id, name, label) {
            const btn = document.getElementById(id);
            if (!btn) return;
            const use = btn.querySelector('use');
            if (use) use.setAttribute('href', '#i-' + name);
            if (label) { btn.title = label; btn.setAttribute('aria-label', label); }
        }

        function toggleFullscreen() {
            const container = document.getElementById('game-container');
            if (!document.fullscreenElement) {
                container.requestFullscreen().then(() => {
                    resizeCanvasElement();
                    // 全屏后尝试锁定横屏；不支持就靠 #rotate-hint 兜底
                    if (screen.orientation && screen.orientation.lock) {
                        screen.orientation.lock('landscape').catch(() => {});
                    }
                }).catch(e => alert("当前浏览器不支持全屏"));
            } else {
                if (screen.orientation && screen.orientation.unlock) { try { screen.orientation.unlock(); } catch (e) {} }
                document.exitFullscreen();
            }
        }

// backing store 跟随 CSS 尺寸 × DPR
        function fitCanvas() {
            const dpr = Math.min(GL_DPR_CAP, window.devicePixelRatio || 1);
            const box = els.canvas.parentElement.getBoundingClientRect();
            let w = Math.max(2, Math.round(box.width * dpr)), h = Math.max(2, Math.round(box.height * dpr));
            // 限幅：4K 全屏 × DPR2 会申请 8.3M 像素的缓冲，叠加 MSAA 后显存翻几倍，
            // Firefox 在刷新（旧上下文还没回收）时容易把 GPU 进程搞崩，这里压到 4.2M 像素 / 单边 4096
            const MAX_PIXELS = 4.2e6, MAX_SIDE = 4096;
            const k = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
            if (k < 1) { w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k)); }
            if (!pixiApp) return;
            if (pixiApp.renderer.width !== w || pixiApp.renderer.height !== h) {
                pixiApp.renderer.resize(w, h);
                layoutCurrentMode(w, h);
            }
        }

        function resizeCanvasElement() {
            requestAnimationFrame(() => { fitCanvas(); if (!gameActive) renderStaticBlank(); });
        }

        function finishGame() {
            gameActive = false; isPaused = false; stopSpinWind(); if (videoBlobUrl) els.bgVideo.pause();
            document.getElementById('game-container').classList.remove('paused');
            document.getElementById('kiai-badge').style.display = 'none';
            updateStatus("播放完成", true);
// 播放结束：只报曲目信息
            const md = currentMap && currentMap.metadata || {};
            document.getElementById('final-title').textContent = md.TitleUnicode || md.Title || '-';
            document.getElementById('final-version').textContent = md.Version || '-';
            document.getElementById('final-length').textContent = (audio && audio.duration) ? fmtTime(audio.duration) : '0:00';
            document.getElementById('final-objects').textContent = hitObjects.length;
            document.getElementById('results-panel').style.display = 'flex';
        }
