# 第三方许可声明

## ppy/osu 难度计算代码

本项目的部分难度星级计算代码改编自 [ppy/osu](https://github.com/ppy/osu) 的难度计算实现，涉及 `js/beatmap.js`、`js/modes/taiko-sr.js`、`js/modes/catch-sr.js` 与 `js/modes/mania-sr.js` 中标注的相关部分。改编版本及计算结果与上游实现可能存在差异。

上游来源信息与适用范围请同时参阅各文件内的版本注释。以下为 ppy/osu 仓库提供的 MIT 许可声明：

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

此许可声明仅对应上述改编代码，不代表 osu! 谱面、音乐、图像、皮肤或音效资源也适用 MIT 许可。尤其是随应用提供的 Argon / ArgonPro 音效样本及 `maimai_hit.wav`，属于独立音频资源，不在上述 MIT 许可范围内；分发前须分别核实其来源、再分发许可及所需署名。其他第三方依赖与资源各自适用其许可证或权利人条款。
