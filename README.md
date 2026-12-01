# KaleiDosu

> 万花筒（kaleido）+ osu。仓库名、域名一律小写：`kaleidosu`。

在浏览器里播放 osu! 谱面的工具。打开就能用，不用装任何东西，谱面只在你的设备上解析。

**在线使用：<https://kaleidosu.yhs233.top>**

非官方项目，与 [ppy Pty Ltd](https://ppy.sh) 无隶属关系。

## 能做什么

- **播放谱面**：本地导入 `.osz`，或用谱面集 ID / 谱面 ID / osu! 链接 / 曲名搜索在线加载
- **自动演示**：osu!standard 的物件与 osu!taiko 的鼓点按谱面时间播放；taiko 按 AR 调整进场/飞出速度，命中后沿左上抛物线飞出，带打击音和连击计数；standard 另有 KIAI 光带
- **谱面缓存**：加载过的谱面存进 IndexedDB，下次直接打开，不用重新下载
- **分享链接**：一键生成 `?s=`（谱面集）或 `?b=`（单难度）链接，别人点开自动加载
- **安卓客户端**：同一套页面装进 WebView，可以直接读手机里的 `.osz`
- **音画对齐**：Web Audio 单一时钟驱动，输出延迟按设备实测补偿

当前支持 **osu!standard、osu!taiko、osu!catch 与 osu!mania** 的自动演示。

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

直接双击 `web/index.html`（`file://`）也能打开，只是搜索和下载接口需要用线上服务。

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
  js/                core 基础设施 · beatmap 共用解析 · data 下载缓存 · render 渲染 · app 交互 · modes/registry 分派与 modes/osu、modes/taiko 模式实现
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

- `js/` 下多个经典 `<script>` 共享顶层作用域，**加载顺序不能乱**：core → modes/registry → beatmap → data → render → modes/osu → modes/taiko → app → ui-chrome
- `modes/registry.js` 定义解析、配置/重置、建场景、逐帧更新、绘制、布局、连击/配色与统计接口；模式实现通过普通 `<script>` 注册，不使用模块系统
- **不要用 ES modules**。网页版会以 `file://` 打开（zip 解压后双击），module 会被 CORS 拦掉
- `android/assets/` 是构建产物，不从版本控制跟踪；`release.sh` 会从 `web/` 与 `android/vendor/` 重新生成

## 打包与发版

```bash
./release.sh 0.9.20              # 网页 zip + 安卓 APK
./release.sh 0.9.20 --zip-only   # 只要网页 zip
./release.sh 0.9.20 --dry        # 只检查，不写文件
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

`maimai_hit.wav` 取自 maimai（舞萌）游戏内打击音，版权归 SEGA 所有，仅作非商业客串使用。
