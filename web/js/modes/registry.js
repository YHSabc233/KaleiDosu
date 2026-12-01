/* 模式注册与分派：经典 script 全局作用域，不使用 ES modules，兼容 file://。 */
var MODE_REGISTRY = Object.create(null);

function registerMode(impl) {
    if (!impl || !Number.isInteger(Number(impl.id))) {
        throw new TypeError('模式实现必须提供整数 id');
    }
    var id = Number(impl.id);
    if (MODE_REGISTRY[id]) throw new Error('重复注册游戏模式：' + id);
    ['parse', 'configure', 'resetState', 'buildScene', 'update', 'render', 'layout', 'comboOf', 'colorOf', 'stats']
        .forEach(function (name) {
            if (typeof impl[name] !== 'function') {
                throw new TypeError('模式 ' + id + ' 缺少接口：' + name);
            }
        });
    MODE_REGISTRY[id] = impl;
    return impl;
}

function getModeImpl(mode) {
    if (mode === null || mode === undefined || mode === '') return null;
    var id = Number(mode);
    return Number.isInteger(id) ? MODE_REGISTRY[id] || null : null;
}

function getModeForMap(map) {
    return map ? getModeImpl(map.mode) : null;
}

function readBeatmapMode(text) {
    var section = '';
    var lines = String(text || '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf('//') === 0) continue;
        if (line[0] === '[' && line[line.length - 1] === ']') {
            section = line.slice(1, -1);
            continue;
        }
        if (section !== 'General') continue;
        var match = line.match(/^Mode\s*:\s*(-?\d+)/i);
        if (match) return parseInt(match[1], 10);
    }
    return 0;
}

function parseOsuText(text) {
    var modeId = readBeatmapMode(text);
    var impl = getModeImpl(modeId);
    if (!impl) return { unsupported: true, mode: modeId };
    var map = impl.parse(text);
    if (map && !map.unsupported) map.mode = modeId;
    return map;
}

/* 以下为现有调用点的稳定入口；具体渲染/布局交给当前模式。 */
function buildPixiScene() {
    // taiko 有自己的特效层，切走时要收掉；其它模式不定义这个函数
    if (typeof resetTaikoFxLayer === 'function' && (!currentMap || currentMap.mode !== 1)) resetTaikoFxLayer();
    var impl = getModeForMap(currentMap);
    if (impl) impl.buildScene();
}

function renderScene(now) {
    var impl = getModeForMap(currentMap);
    if (impl) impl.render(now);
}

function layoutCurrentMode(width, height) {
    var impl = getModeForMap(currentMap);
    if (impl) impl.layout(width, height);
    else if (typeof layoutPixi === 'function') layoutPixi(width, height);
}
