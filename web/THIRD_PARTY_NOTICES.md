# Third-Party Notices · 第三方许可声明

English first; 简体中文 follows below the divider.

---

## English

### 1. Difficulty and star-rating code adapted from ppy/osu

Portions of the difficulty and star-rating calculation code in this project are adapted from the difficulty calculation implementation of [ppy/osu](https://github.com/ppy/osu), specifically the parts annotated in `js/beatmap.js`, `js/modes/taiko-sr.js`, `js/modes/catch-sr.js` and `js/modes/mania-sr.js`. The adapted version and its computed results may differ from the upstream implementation.

Upstream provenance and applicable scope are documented in version comments inside each file. ppy/osu is provided under the MIT license, reproduced below:

```text
Copyright (c) 2025 ppy Pty Ltd <contact@ppy.sh>.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

This license applies only to the adapted code listed above. It does **not** cover osu! beatmaps, music, artwork, skins, or sound assets.

### 2. PixiJS 7.4.3

The web page loads PixiJS from cdnjs with SRI integrity checks; the Android APK bundles an offline fallback copy at `android/vendor/pixi.min.js`. PixiJS is released under the MIT License — see the license header in the bundled file and the upstream repository [pixijs/pixijs](https://github.com/pixijs/pixijs).

### 3. JSZip 3.10.1

The web page loads JSZip from cdnjs with SRI integrity checks; the Android APK bundles an offline fallback copy at `android/vendor/jszip.min.js`. Quoting the bundled file's own header:

> JSZip v3.10.1 - A JavaScript class for generating and reading zip files — (c) 2009-2016 Stuart Knightley. Dual licenced under the MIT license or GPLv3. JSZip uses the library pako, released under the MIT license.

The upstream license file: <https://raw.github.com/Stuk/jszip/main/LICENSE.markdown>.

### 4. Bundled audio assets — independent of the licenses above

The hit-sound samples shipped with the application (`web/audio/`, including the Argon / ArgonPro skin sets) and `maimai_hit.wav` are independent audio resources and are **not** covered by the MIT licenses above. `maimai_hit.wav` is taken from the arcade game maimai; its copyright belongs to SEGA and it is included only as a non-commercial cameo. Before redistributing the application or its audio assets, the provenance, redistribution terms and required attribution of each audio asset must be verified separately.

All other third-party dependencies and resources are governed by their own licenses or their rights holders' terms.

---

## 简体中文

### 1. 改编自 ppy/osu 的难度与星级计算代码

本项目的部分难度与星级计算代码改编自 [ppy/osu](https://github.com/ppy/osu) 的难度计算实现，涉及 `js/beatmap.js`、`js/modes/taiko-sr.js`、`js/modes/catch-sr.js` 与 `js/modes/mania-sr.js` 中标注的相关部分。改编版本及计算结果与上游实现可能存在差异。

上游来源信息与适用范围请同时参阅各文件内的版本注释。ppy/osu 以 MIT 许可发布，许可全文见上方英文部分第 1 节（以该文本为准）。

### 2. PixiJS 7.4.3

网页版从 cdnjs 加载 PixiJS 并带 SRI 校验；安卓 APK 在 `android/vendor/pixi.min.js` 内置了断网兜底副本。PixiJS 以 MIT 许可发布——见捆绑文件内的许可头与上游仓库 [pixijs/pixijs](https://github.com/pixijs/pixijs)。

### 3. JSZip 3.10.1

网页版从 cdnjs 加载 JSZip 并带 SRI 校验；安卓 APK 在 `android/vendor/jszip.min.js` 内置了断网兜底副本。照录捆绑文件自身头注释：

> JSZip v3.10.1 — (c) 2009-2016 Stuart Knightley。MIT 或 GPLv3 双许可；JSZip 使用 MIT 许可的 pako 库。

上游许可文件：<https://raw.github.com/Stuk/jszip/main/LICENSE.markdown>。

### 4. 随应用提供的音频资源——不适用上述许可

随应用提供的打击音样本（`web/audio/`，含 Argon / ArgonPro 皮肤音效集）及 `maimai_hit.wav` 属于独立音频资源，**不在**上述 MIT 许可范围内。`maimai_hit.wav` 取自街机游戏 maimai（舞萌），版权归 SEGA 所有，仅作非商业客串使用。分发本应用或其音频资源前，须分别核实每个音频资源的来源、再分发许可及所需署名。

其他第三方依赖与资源各自适用其许可证或权利人条款。
