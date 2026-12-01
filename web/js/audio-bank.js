/* 音效库：把打击音从「代码合成」换成「文件采样」，并按音效包（pack）组织。
 *
 * 为什么做成 pack：
 *   以后的皮肤系统只要注册一个新的 pack（同名 key 覆盖），就能整包替换打击音，
 *   不需要改动任何调用点。查找顺序 = usePack() 的先后顺序，先注册先命中。
 *
 * 关键约定：
 *   - file:// 打开（网页 zip 双击）时 fetch 会被 CORS 拦，整体退回合成音；
 *   - 采样还没解码完 / 文件缺失时同样退回合成音，绝不静音；
 *   - 采样一律走 audioCtx 时间轴，支持预排（at），与合成音共用同一套时钟。
 */
var SFX = (function () {
    var PACKS = Object.create(null);    // name -> { key: url }
    var packOrder = [];                 // 优先级从高到低
    var buffers = Object.create(null);  // key -> AudioBuffer
    var pending = Object.create(null);
    var failed = Object.create(null);
    var loops = Object.create(null);   // 循环音（滑条滑行）
    var fileAllowed = (typeof location === 'undefined' || location.protocol !== 'file:');

    function versionSuffix() {
        var v = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : '';
        return v ? ('?v=' + v) : '';
    }

    function registerPack(name, map) {
        if (!name || !map) return;
        PACKS[name] = PACKS[name] || {};
        for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) PACKS[name][k] = map[k];
    }

    // 后注册的包优先级更高（皮肤覆盖默认）
    function usePack(name) {
        if (!PACKS[name]) return false;
        var i = packOrder.indexOf(name);
        if (i >= 0) packOrder.splice(i, 1);
        packOrder.unshift(name);
        return true;
    }

    function setPackOrder(names) {
        packOrder = [];
        for (var i = names.length - 1; i >= 0; i--) usePack(names[i]);
    }

    // 同一个 key 可能有多级来源（皮肤 → ArgonPro → KaleiDosu 补齐），按顺序返回
    function resolveUrls(key) {
        var out = [];
        for (var i = 0; i < packOrder.length; i++) {
            var pack = PACKS[packOrder[i]];
            if (pack && pack[key]) out.push(pack[key]);
        }
        return out;
    }

    function preload(key) {
        if (!fileAllowed || buffers[key] || pending[key] || failed[key]) return;
        if (!audioCtx) return;
        var urls = resolveUrls(key);
        if (!urls.length) return;
        pending[key] = true;

        // 依次尝试：任一来源成功即止，全部失败才回落到合成音
        var i = 0;
        function attempt() {
            if (i >= urls.length) {
                failed[key] = true;
                pending[key] = false;
                console.warn('[sfx] ' + key + ' 所有来源都不可用，回落合成音');
                return;
            }
            var url = urls[i++];
            fetch(url + versionSuffix())
                .then(function (r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.arrayBuffer();
                })
                .then(function (buf) { return audioCtx.decodeAudioData(buf); })
                .then(function (decoded) {
                    buffers[key] = decoded;
                    pending[key] = false;
                })
                .catch(function () { attempt(); });
        }
        attempt();
    }

    // 预加载当前所有包里出现过的 key
    function preloadAll() {
        var seen = Object.create(null);
        for (var i = 0; i < packOrder.length; i++) {
            var pack = PACKS[packOrder[i]] || {};
            for (var k in pack) if (!seen[k]) { seen[k] = 1; preload(k); }
        }
    }

    function has(key) {
        return !!buffers[key];
    }

    // opts: { at, gain, rate, jitter }
    function play(key, opts) {
        if (!fileAllowed || !audioCtx || !effectNode) return false;
        var buf = buffers[key];
        if (!buf) { preload(key); return false; }

        var o = opts || {};
        var when = (o.at != null && isFinite(o.at)) ? Math.max(audioCtx.currentTime, o.at) : audioCtx.currentTime;
        var rate = o.rate || 1;
        var gain = (o.gain != null) ? o.gain : 1;
        if (o.jitter) {
            // 连续 16 分音符靠这点抖动避免机关枪感
            rate *= 0.97 + Math.random() * 0.06;
            gain *= 0.92 + Math.random() * 0.16;
        }

        try {
            var src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = Math.max(0.5, Math.min(2, rate));
            var g = audioCtx.createGain();
            g.gain.value = Math.max(0, gain);
            src.connect(g);
            g.connect(effectNode);
            src.start(when);
            return true;
        } catch (e) {
            return false;
        }
    }

    // ---------- 循环音（滑条滑行） ----------
    function startLoop(key, opts) {
        if (!fileAllowed || !audioCtx || !effectNode) return false;
        var o = opts || {};
        if (loops[key]) {
            if (o.gain != null) loops[key].gain.gain.setTargetAtTime(o.gain, audioCtx.currentTime, 0.02);
            return true;
        }
        var buf = buffers[key];
        if (!buf) { preload(key); return false; }
        try {
            var src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            var g = audioCtx.createGain();
            g.gain.value = (o.gain != null) ? o.gain : 0.22;
            src.connect(g);
            g.connect(effectNode);
            src.start();
            loops[key] = { src: src, gain: g };
            return true;
        } catch (e) {
            return false;
        }
    }

    function stopLoop(key) {
        var l = loops[key];
        if (!l) return;
        delete loops[key];
        try {
            var t = audioCtx.currentTime;
            l.gain.gain.cancelScheduledValues(t);
            l.gain.gain.setValueAtTime(l.gain.gain.value, t);
            l.gain.gain.linearRampToValueAtTime(0.0001, t + 0.06);
            l.src.stop(t + 0.08);
        } catch (e) {}
    }

    function stopAllLoops() {
        for (var k in loops) stopLoop(k);
    }

    return {
        registerPack: registerPack,
        startLoop: startLoop,
        stopLoop: stopLoop,
        stopAllLoops: stopAllLoops,
        usePack: usePack,
        setPackOrder: setPackOrder,
        preload: preload,
        preloadAll: preloadAll,
        has: has,
        play: play,
        // 切换音效包时必须连已解码缓存一起清掉：
        // buffers 只按 key 索引，不清的话第一次加载的音色会一直霸占这个 key。
        resetCache: function () {
            stopAllLoops();
            buffers = Object.create(null);
            pending = Object.create(null);
            failed = Object.create(null);
        },
        resetFailures: function () { failed = Object.create(null); },
        debugDuration: function (key) { return buffers[key] ? buffers[key].duration : 0; },
        isFileBacked: function () { return fileAllowed; }
    };
})();

// 内置包：键名沿用 osu! 皮肤规范，导入真实皮肤时同名文件可直接覆盖。
// 查找顺序（高 → 低）：皮肤包 → ArgonPro → KaleiDosu 自制音。
// ArgonPro 采样缺失的键会自动落到 KaleiDosu，保证任何情况下都有声音。
SFX.registerPack('kaleidosu', {
    'normal-hitnormal': './audio/common/normal-hitnormal.wav',
    'normal-hitclap': './audio/common/normal-hitclap.wav',
    'normal-hitfinish': './audio/common/normal-hitfinish.wav',
    'normal-hitwhistle': './audio/common/normal-hitwhistle.wav',
    'normal-slidertick': './audio/common/normal-slidertick.wav',
    'normal-sliderslide': './audio/common/tail.wav',
    'normal-sliderwhistle': './audio/common/normal-hitwhistle.wav',
    'click': './audio/common/click.wav',
    'tail': './audio/common/tail.wav',
    // 旧行为：taiko 也共用同一族打击音（有独立鼓音是后来的改法）
    'taiko-normal-hitnormal': './audio/common/normal-hitnormal.wav',
    'taiko-normal-hitclap': './audio/common/normal-hitclap.wav',
    'taiko-normal-hitfinish': './audio/common/normal-hitfinish.wav',
    'taiko-normal-hitwhistle': './audio/common/normal-hitwhistle.wav'
});

// 原始 ArgonPro 与 Argon WAV 分层直接使用，不转码、不归一化。
// ArgonPro 优先；同名源缺失时从 Argon 回退，再由 KaleiDosu 兜底。
(function registerArgonPacks() {
    var ap = './audio/argonpro/';
    var argon = './audio/argon/';
    var primary = {}, fallback = {};
    ['normal', 'soft', 'drum'].forEach(function (setName) {
        ['hitnormal', 'hitclap', 'hitfinish', 'hitwhistle', 'slidertick'].forEach(function (sound) {
            primary[setName + '-' + sound] = ap + setName + '-' + sound + '.wav';
        });
        ['hitnormal', 'hitclap', 'hitfinish', 'hitwhistle', 'slidertick', 'sliderslide'].forEach(function (sound) {
            fallback[setName + '-' + sound] = argon + setName + '-' + sound + '.wav';
        });
        if (setName !== 'drum') fallback[setName + '-sliderwhistle'] = argon + setName + '-sliderwhistle.wav';
        ['hitnormal', 'hitclap'].forEach(function (sound) {
            fallback['taiko-' + setName + '-' + sound] = argon + 'taiko-' + setName + '-' + sound + '.wav';
        });
        primary['taiko-' + setName + '-hitfinish'] = ap + setName + '-hitfinish.wav';
        primary['taiko-' + setName + '-hitwhistle'] = ap + setName + '-hitwhistle.wav';
        fallback['taiko-' + setName + '-hitfinish'] = argon + setName + '-hitfinish.wav';
        fallback['taiko-' + setName + '-hitwhistle'] = argon + setName + '-hitwhistle.wav';
    });
    // ArgonPro 的 slider loops 是空占位文件；真实循环音直接走 Argon 原件。
    fallback['normal-sliderslide'] = argon + 'normal-sliderslide.wav';
    fallback['normal-sliderwhistle'] = argon + 'normal-sliderwhistle.wav';
    fallback['soft-sliderslide'] = argon + 'soft-sliderslide.wav';
    fallback['soft-sliderwhistle'] = argon + 'soft-sliderwhistle.wav';
    fallback['drum-sliderslide'] = argon + 'drum-sliderslide.wav';
    fallback['taiko-big-hitnormal'] = argon + 'taiko-strong-hitnormal.wav';
    fallback['taiko-big-hitclap'] = argon + 'taiko-strong-hitclap.wav';
    SFX.registerPack('argonpro', primary);
    SFX.registerPack('argon', fallback);
})();

SFX.usePack('kaleidosu');
SFX.usePack('argon');
SFX.usePack('argonpro');

// 切换「击中音」预设：谱面 sample set 决定 Argon 的 normal / soft / drum 采样。
SFX.setPreset = function (preset) {
    if (preset === 'kaleidosu') SFX.setPackOrder(['kaleidosu', 'argonpro', 'argon']);
    else if (preset === 'argon') SFX.setPackOrder(['argon', 'kaleidosu']);
    else SFX.setPackOrder(['argonpro', 'argon', 'kaleidosu']);
    SFX.resetCache();             // 换包：已解码采样全部作废，按新包顺序重载
    if (typeof audioCtx !== 'undefined' && audioCtx) SFX.preloadAll();
    return true;
};

/* 试听面板：页面加 ?audio=test 打开，逐个播放、显示体积与来源。
   皮肤以后也靠这个面板确认替换是否生效。 */
(function () {
    if (typeof location === 'undefined') return;
    if ((new URLSearchParams(location.search).get('audio') || '') !== 'test') return;
    function boot() {
        if (!document.body) { setTimeout(boot, 50); return; }
        var keys = ['normal-hitnormal', 'normal-hitclap', 'normal-hitfinish', 'normal-hitwhistle', 'normal-slidertick', 'click', 'tail',
            'soft-hitnormal', 'soft-hitclap', 'soft-hitfinish', 'soft-hitwhistle', 'soft-slidertick',
            'drum-hitnormal', 'drum-hitclap', 'drum-hitfinish', 'drum-hitwhistle', 'drum-slidertick',
            'taiko-normal-hitnormal', 'taiko-normal-hitclap', 'taiko-soft-hitnormal', 'taiko-soft-hitclap',
            'taiko-drum-hitnormal', 'taiko-drum-hitclap', 'taiko-normal-hitfinish', 'taiko-normal-hitwhistle'];
        var box = document.createElement('div');
        box.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:2147483000;background:rgba(12,12,18,.95);border:1px solid #ff66aa;padding:10px;font:12px/1.6 monospace;color:#eee;max-width:220px';
        var title = document.createElement('div');
        title.textContent = '音效试听';
        title.style.cssText = 'font-weight:700;color:#ff66aa;margin-bottom:6px';
        box.appendChild(title);
        keys.forEach(function (key) {
            var row = document.createElement('button');
            row.textContent = key;
            row.style.cssText = 'display:block;width:100%;margin:2px 0;padding:4px 6px;background:#1b1b24;color:#ddd;border:1px solid #333;text-align:left;cursor:pointer';
            row.addEventListener('click', function () {
                if (typeof initSoundEffects === 'function') initSoundEffects();
                setTimeout(function () {
                    var ok = SFX.play(key, { jitter: false });
                    row.textContent = key + (ok ? '  ✓' : '  ✗ 未加载');
                    row.style.color = ok ? '#7ee08a' : '#ff8b8b';
                }, 120);
            });
            box.appendChild(row);
        });
        document.body.appendChild(box);
    }
    boot();
})();
