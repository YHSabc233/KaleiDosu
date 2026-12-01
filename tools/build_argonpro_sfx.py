#!/usr/bin/env python3
"""从 dev/lazerSounds 构建 web/audio/argonpro（ArgonPro 音效包）。

合并规则与 osu!lazer 的皮肤继承一致：
    ArgonPro 优先，ArgonPro 里缺失或空文件（只有 44 字节头）的文件回落到 Argon。

处理内容：
    - 跳过只有头部、没有采样的文件（例如 ArgonPro 的 *-sliderslide / *-sliderwhistle）
    - 打击音裁掉头尾静音；滑条循环音不裁，避免破坏循环点
    - 立体声下混单声道，峰值统一到 −1dBFS
    - 滑条循环音降到 22kHz 省体积，打击音保留 44.1kHz

用法：python3 tools/build_argonpro_sfx.py
"""
import os
import struct
import wave

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, 'dev', 'lazerSounds')
OUT_DIR = os.path.join(ROOT, 'web', 'audio', 'argonpro')
LAYERS = ['ArgonPro', 'Argon']            # 优先级从高到低

# 只构建播放器实际会用的键，皮肤包里其余素材（failsound / fountain / rank 等）不打包
WANTED = [
    'normal-hitnormal.wav', 'normal-hitclap.wav', 'normal-hitfinish.wav', 'normal-hitwhistle.wav',
    'normal-slidertick.wav', 'normal-sliderslide.wav', 'normal-sliderwhistle.wav',
    'taiko-normal-hitnormal.wav', 'taiko-normal-hitclap.wav',
]

# taiko 大音符：osu! 里大 don/kat 没有独立皮肤键（lazer 用 taiko-normal 组叠加处理），
# 这里从 Argon 的 taiko-normal 派生：低频增强 + 时长拉长，做出「更大一面鼓」的听感。
# taiko 大音符：Argon 的 taiko-strong 组就是大 note 音（osu! lazer 用它做大红/大蓝），
# 截到主能量段（hitnormal 1450ms / hitclap 1050ms）避免拖 2.3s 的连打装饰尾。
DERIVED = {
    # 输出名: (源文件, 截断ms)
    'taiko-big-hitnormal.wav': ('taiko-strong-hitnormal.wav', 1450),
    'taiko-big-hitclap.wav': ('taiko-strong-hitclap.wav', 1050),
}

PEAK = 10 ** (-1.0 / 20)
TRIM_DB = -55.0
TRIM_PAD_MS = 6.0


def read_wav(path):
    """返回 (samples, samplerate)；无采样返回 (None, None)。"""
    try:
        with wave.open(path, 'rb') as w:
            n = w.getnframes()
            if n <= 0:
                return None, None
            ch = w.getnchannels()
            sr = w.getframerate()
            raw = w.readframes(n)
    except Exception:
        return None, None
    data = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768
    if ch > 1:
        data = data.reshape(-1, ch).mean(axis=1)
    if data.size == 0 or not np.any(data):
        return None, None
    return data, sr


def resample(data, src_sr, dst_sr):
    if src_sr == dst_sr:
        return data
    idx = np.arange(0, len(data), src_sr / dst_sr)
    return np.interp(idx, np.arange(len(data)), data).astype(np.float32)


def trim(data, sr):
    thr = 10 ** (TRIM_DB / 20)
    idx = np.where(np.abs(data) > thr)[0]
    if not len(idx):
        return data
    pad = int(sr * TRIM_PAD_MS / 1000)
    return data[max(0, idx[0] - pad): min(len(data), idx[-1] + pad)]


def write_wav(path, data, sr):
    peak = float(np.max(np.abs(data)))
    if peak > 0:
        data = data * (PEAK / peak)
    fade = int(sr * 0.001)
    if fade and fade < len(data):
        data[:fade] *= np.linspace(0, 1, fade)
        data[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32767)) for v in data))


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    names = set(WANTED)

    total = 0
    used_layer = {}

    # 派生大音符
    for out_name, (src_name, cut_ms) in DERIVED.items():
        data = sr = None
        for layer in LAYERS:
            p = os.path.join(SRC_DIR, layer, src_name)
            if os.path.isfile(p):
                data, sr = read_wav(p)
                if data is not None:
                    break
        if data is None:
            print(f'{out_name:30s} 源 {src_name} 不可用，跳过')
            continue
        if cut_ms:
            data = data[:int(sr * cut_ms / 1000)]
            fade = int(sr * 0.08)
            if fade < len(data):
                data[-fade:] *= np.linspace(1, 0, fade)
        out = data
        write_wav(os.path.join(OUT_DIR, out_name), out, sr)
        size = os.path.getsize(os.path.join(OUT_DIR, out_name))
        total += size
        print(f'{out_name:30s} {"derived":8s} {len(out) / sr * 1000:6.0f}ms {size / 1024:6.1f}KB')

    for name in sorted(names):
        data = sr = None
        for layer in LAYERS:
            p = os.path.join(SRC_DIR, layer, name)
            if not os.path.isfile(p):
                continue
            data, sr = read_wav(p)
            if data is not None:
                used_layer[name] = layer
                break
        if data is None:
            print(f'{name:30s} 所有层都为空，跳过')
            continue

        is_loop = 'slide' in name          # 循环音不改动首尾
        if is_loop:
            data = resample(data, sr, 22050)
            sr = 22050
        else:
            data = trim(data, sr)

        out = os.path.join(OUT_DIR, name)
        write_wav(out, data, sr)
        size = os.path.getsize(out)
        total += size
        print(f'{name:30s} {used_layer[name]:8s} {len(data) / sr * 1000:6.0f}ms {size / 1024:6.1f}KB')

    print(f'合计 {total / 1024:.1f}KB → {OUT_DIR}')


if __name__ == '__main__':
    main()
