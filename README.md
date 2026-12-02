# KaleiDosu

[English](README.en.md) | 简体中文

> 万花筒（kaleido）+ osu。仓库名、域名一律小写：`kaleidosu`。

在浏览器里播放 osu! 谱面的工具。打开就能用，不用装任何东西，谱面只在你的设备上解析。

**在线使用：<https://kaleidosu.yhs233.top>**
**安卓客户端：[GitHub Releases](https://github.com/YHSabc233/KaleiDosu/releases) 下载 APK，或直接取 <https://kaleidosu.yhs233.top/apk/kaleidosu-latest.apk>**

非官方项目，与 [ppy Pty Ltd](https://ppy.sh) 无隶属关系。osu! 名称与商标归 ppy Pty Ltd 所有。

## 快速上手（三步）

1. **打开网站**（或在安卓上装客户端）。
2. **放一首谱面进去**，四种方式任选：
   - 把 `.osz` 文件拖进页面。`.osz` 是 osu! 的谱面包格式，一首歌一个文件，从 [osu! 官网谱面列表](https://osu.ppy.sh/beatmapsets)（需登录）或 Sayobot 等镜像站都能下载；
   - 粘贴一条 osu! 谱面链接（`osu.ppy.sh/beatmapsets/...`）；
   - 填谱面集 ID 或谱面 ID；
   - 搜索歌名（仅正式域名开放，本地打开的页面没有搜索服务）。
3. **选一个难度**，点播放。之后就是自动演示，不需要任何操作。

## 能做什么

- **播放谱面**：本地导入 `.osz`，或用谱面集 ID / 谱面 ID / osu! 链接 / 曲名搜索在线加载
- **四模式自动演示**：osu!standard 的点圈滑条、osu!taiko 的鼓点、osu!catch 的接水果、osu!mania 的下落按键，全部按谱面时间自动演奏；带打击音与连击计数，standard 有 KIAI 光带
- **星级显示**：难度星级算法移植自 ppy/osu 官方实现
- **谱面缓存**：加载过的谱面存进 IndexedDB，下次直接打开，不用重新下载
- **分享链接**：一键生成 `?s=`（谱面集）或 `?b=`（单难度）链接，别人点开自动加载
- **安卓客户端**：同一套页面装进 WebView，可以直接读手机里的 `.osz`，支持应用内检查更新
- **音画对齐**：Web Audio 单一时钟驱动，输出延迟按设备实测补偿

> KaleiDosu 只负责把谱面「演」出来，类似 osu! 游戏内的 Auto 模式；不提供玩家敲击判定。想亲手打，请用 osu! 本体。

## 术语小词典

不懂 osu! 也能看懂的程度：

| 术语 | 意思 |
|---|---|
| 谱面集（beatmap set） | 一首歌 + 一组难度，分发格式是 `.osz` 文件 |
| 难度（difficulty） | 同一首歌下的不同谱面，通常一个谱面集里有 Easy、Normal、Hard、Insane、Extra 等好几个 |
| 星级（star rating） | 衡量难度高低的数值，约 0.1～10+，越高越难 |
| 模式 | osu! 的四种玩法：standard（点圈）、taiko（敲鼓）、catch（接水果）、mania（下落按键），KaleiDosu 都能演示 |
| KIAI | 谱面标记的「高潮段」，standard 演示到这段时画面会出现光带 |

## 常见问题

**安卓怎么装 APK？**
从上面的地址下载 APK，点开安装；系统提示「未知来源 / 未知应用」时允许即可。包名 `top.yhs233.kaleidosu`，是独立应用，与 osu! 官方客户端互不影响。

**没声音？**
先检查设备媒体音量（手机的媒体音量和铃声音量是分开的），再确认浏览器标签页没被静音。

**搜索用不了 / 提示搜索关闭？**
搜索接口只在正式域名 `kaleidosu.yhs233.top` 开放。本地双击打开、`localhost` 预览或 Cloudflare 预览部署都没有搜索服务——填谱面集 ID 或粘 osu! 链接仍然可以正常下载。

**下载失败？**
在线下载由你的浏览器直连第三方镜像站，镜像站偶尔不可用，稍后重试；或者手动下载 `.osz` 后拖进页面。

**怎么清缓存？**
页面设置里的「存储管理」可以清掉谱面缓存。偏好设置存在 `localStorage`、谱面缓存存在 `IndexedDB`，全部只在本机。

## 本地运行

不需要构建，也不需要装依赖——直接用任意静态服务器打开 `web/` 目录：

```bash
git clone https://github.com/YHSabc233/KaleiDosu.git
cd kaleidosu
python3 tools/preview.py          # → http://127.0.0.1:8088
```

`tools/preview.py` 是自带的预览服务器，带文件变动自动刷新。也可以用自己的：

```bash
cd web && python3 -m http.server 8088
```

直接双击 `web/index.html`（`file://`）也能打开：拖入本地 `.osz` 播放没问题，在线下载会自动改走线上服务，但搜索不可用（需要部署在正式域名）。

## 自己部署

站点是纯静态页面 + 两个服务端函数，可以原样部署到 Cloudflare Pages。

**1. 准备 osu! API 凭证**

去 <https://osu.ppy.sh/home/account/edit#oauth> 新建一个 OAuth 应用，拿到 Client ID 和 Client Secret。这两个用于搜索谱面和把谱面 ID 换算成谱面集 ID。

**2. 部署**

```bash
npx wrangler pages deploy web --project-name <你的项目名>
```

**3. 配置环境变量**

在 Cloudflare Pages 项目的设置里加：

| 变量 | 用途 |
|---|---|
| `OSU_CLIENT_ID` | osu! OAuth 应用 ID |
| `OSU_CLIENT_SECRET` | osu! OAuth 应用密钥 |

**4. 改域名**

页面里有两处硬编码，换成你自己的域名：

- `web/js/data.js` 的 `DL_API_BASE` / `DL_SEARCH_API`（安卓客户端走绝对地址）
- `web/js/data.js` 的 `SEARCH_HOSTS`（开放搜索的域名白名单）

## 目录结构

```
web/               部署时上传的就是这个目录
  index.html         页面结构（无内联样式与脚本）
  css/               theme.css 变量与组件 · layout.css 骨架 · panels.css 弹层
  js/                core 基础设施 · audio-bank 皮肤音效 · beatmap 共用解析 · data 下载缓存 · render 渲染 · app 交互 · ui-chrome 页面插件
  js/modes/          registry 分派 + osu / taiko / catch / mania 四模式实现（*-sr.js 为各自的星级算法）
  audio/             内置皮肤打击音（common / argon / argonpro）
  img/               图片资源（模式图标等）
  apk/               线上 APK 与应用内更新检查（latest.json）
  legal.html         用户协议与隐私政策
  THIRD_PARTY_NOTICES.md  第三方许可声明
  changelog.json     应用内更新日志
  maimai_hit.wav     Maimai 打击音
functions/         Cloudflare Pages Functions
  api/search.js      曲名搜索代理（调 osu! 官方 API）
  api/beatmap.js     谱面 ID ↔ 谱面集 ID 换算
android/           安卓工程（WebView 壳 + 本地 .osz 选择器）
  java/              MainActivity / LocalFileProvider / PickerAdapter
  vendor/            APK 断网兜底的 PixiJS 与 JSZip 副本
  assets/            构建产物，不纳入版本控制（由 release.sh 生成）
tools/             preview.py 预览服务器 · pack_zip.py 打包
release.sh         一键出网页 zip 与 APK
dev/               开发笔记、UI 原型、测试脚本（不参与发布）
```

## 技术说明

**没有框架，没有构建步骤。** 原生 JS + 原生 CSS，改完刷新即可，不需要编译或打包。

**渲染用 PixiJS 7.4.3**（WebGL），从 cdnjs 加载并带 SRI 校验。谱面数据解析成物件后烘成贴图，滑条整条烘焙以避免逐帧重绘。

**音频全部走 Web Audio**：音乐解码成 `AudioBuffer` 后用 `AudioBufferSourceNode` 播放，打击音在同一条音频时间线上合成或播放采样。谱面时间直接由音频播放位置推算，不用帧时间外推，避免抖动。

**几处需要注意的约束**（改代码前请先读）：

- `js/` 下多个经典 `<script>` 共享顶层作用域，**加载顺序不能乱**：core → audio-bank → modes/registry → beatmap → data → render → modes/osu → modes/taiko-sr → modes/taiko → modes/catch-sr → modes/catch → modes/mania-sr → modes/mania → app → ui-chrome
- `modes/registry.js` 定义解析、配置/重置、建场景、逐帧更新、绘制、布局、连击/配色与统计接口；模式实现通过普通 `<script>` 注册，不使用模块系统
- **不要用 ES modules**。网页版会以 `file://` 打开（zip 解压后双击），module 会被 CORS 拦掉
- `android/assets/` 是构建产物，不从版本控制跟踪；`release.sh` 会从 `web/` 与 `android/vendor/` 重新生成

## 打包与发版

```bash
./release.sh 0.10.1              # 网页 zip + 安卓 APK
./release.sh 0.10.1 --zip-only   # 只要网页 zip
./release.sh 0.10.1 --dry        # 只检查，不写文件
```

产物落在 `dist/`。网页 zip 是零压缩、FAT 风格，解压后可以直接双击 `index.html` 打开。

编译 APK 需要 Android SDK 工具链（aapt2 / zipalign / apksigner / d8），路径用 `ANDSDK` 环境变量指定，默认 `/root/android-sdk`。

## 致谢

- [ppy/osu](https://github.com/ppy/osu) — 难度星级算法移植（MIT，许可文本见 [`web/THIRD_PARTY_NOTICES.md`](web/THIRD_PARTY_NOTICES.md)）
- [PixiJS](https://pixijs.com) — 渲染
- [JSZip](https://stuk.github.io/jszip/) — 解压 `.osz`
- 各谱面镜像站：Sayobot、Nerinyan、Catboy、osu.direct
- 所有把谱面做出来的 mapper

## 声明

本站服务器不托管或提供谱面文件；在线下载由浏览器直连第三方镜像站。客户端可能将你导入或下载的谱面暂存在设备本地 IndexedDB，以便恢复播放。谱面版权归各自权利人所有，使用者应遵守权利人及镜像站规则。

osu!、osu!standard、osu!taiko、osu!catch、osu!mania 名称归 ppy Pty Ltd 所有；本项目与 ppy Pty Ltd 无隶属关系，也未获得其背书。

`maimai_hit.wav` 取自 maimai（舞萌）游戏内打击音，版权归 SEGA 所有，仅作非商业客串使用。
