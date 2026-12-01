#!/usr/bin/env python3
"""逐文件复制 dev/lazerSounds 的 Argon 原始 WAV，不压缩、不转码。

输出：web/audio/argonpro/ 与 web/audio/argon/
用法：python3 tools/build_argonpro_sfx.py
"""
from pathlib import Path
from shutil import copy2

ROOT = Path(__file__).resolve().parent.parent
SRC_ROOT = ROOT / 'dev' / 'lazerSounds'
OUT_ROOT = ROOT / 'web' / 'audio'


def main():
    for layer in ('ArgonPro', 'Argon'):
        source = SRC_ROOT / layer
        target = OUT_ROOT / ('argonpro' if layer == 'ArgonPro' else 'argon')
        target.mkdir(parents=True, exist_ok=True)
        files = sorted(source.glob('*.wav'))
        for src in files:
            copy2(src, target / src.name)
        print(f'{layer}: copied {len(files)} original WAV files to {target}')


if __name__ == '__main__':
    main()
