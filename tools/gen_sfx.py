#!/usr/bin/env python3
"""生成内置打击音效（web/audio/）。

命名遵循 osu! 皮肤规范（https://osu.ppy.sh/wiki/en/Skinning/Sounds）：
  normal-hitnormal / normal-hitclap / normal-hitfinish / normal-hitwhistle / normal-slidertick
  taiko-normal-hitnormal  = don      taiko-normal-hitclap    = kat
  taiko-normal-hitfinish  = 大 don   taiko-normal-hitwhistle = 大 kat
click.wav / tail.wav 是本项目自有音色，不属于 osu! 皮肤键。

设计约束（2026-12-01 重制）：
  - 滤波一律用 Butterworth 双二阶，不用 FFT 矩形掩膜——后者的砖墙边缘会带来振铃，
    听感就是「电话音」那种发闷发薄；
  - 不做 7ms 之内的双击，太快会听成「der-der」的抖动，用 9–19ms 的多簇更接近拍手；
  - 每个音保留 100–250Hz 的鼓体，别把低频砍光；
  - 起止各 2ms 淡入淡出，避免爆音。

用法：python3 tools/gen_sfx.py     依赖：numpy scipy
"""
import math
import os
import struct
import wave

import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PEAK = 10 ** (-1.0 / 20)          # −1dBFS 余量


# ---------- 基础工具 ----------

def t_axis(dur):
    return np.arange(int(SR * dur)) / SR


def decay_env(n, attack, decay, curve=3.0):
    """快起慢落包络；attack/decay 单位秒。"""
    t = np.arange(n) / SR
    return np.clip(t / max(attack, 1e-4), 0, 1) * np.exp(-curve * t / max(decay, 1e-4))


def noise(n, seed=0):
    return np.random.default_rng(seed).uniform(-1, 1, n)


def filt(x, kind, freq, order=2, q_boost=None):
    """Butterworth 滤波，kind = low / high / band。"""
    nyq = SR / 2
    if kind == 'band':
        lo, hi = freq
        sos = butter(order, [lo / nyq, hi / nyq], btype='band', output='sos')
    else:
        sos = butter(order, freq / nyq, btype=kind, output='sos')
    y = sosfilt(sos, x)
    if q_boost:                       # 谐振腔味道（木鱼/金属感）
        sos2 = butter(2, [q_boost[0] / nyq, q_boost[1] / nyq], btype='band', output='sos')
        y = y + sosfilt(sos2, x) * q_boost[2]
    return y


def sine(freq, dur, glide=None, glide_dur=None):
    t = t_axis(dur)
    if glide:
        k = np.clip(t / (glide_dur or dur), 0, 1)
        f = freq * (glide / freq) ** k
    else:
        f = np.full_like(t, float(freq))
    return np.sin(np.cumsum(2 * np.pi * f / SR))


def place(dst, seg, at_ms, gain=1.0):
    """把 seg 加到 dst 的指定时刻；越界部分裁掉，不做循环回卷。"""
    start = int(SR * at_ms / 1000)
    if start >= len(dst):
        return dst
    end = min(len(dst), start + len(seg))
    dst[start:end] += seg[:end - start] * gain
    return dst


def normalize(x, fade_ms=0.6, preroll_ms=0.8):
    x = np.asarray(x, dtype=float)
    # 前面垫一小段静音，淡入才不会削掉瞬态峰值
    pre = int(SR * preroll_ms / 1000)
    x = np.concatenate([np.zeros(pre), x])
    peak = np.max(np.abs(x))
    if peak > 0:
        x = x * (PEAK / peak)
    n = int(SR * fade_ms / 1000)
    if n and n < len(x):
        x[:n] *= np.linspace(0, 1, n)
        x[-n:] *= np.linspace(1, 0, n)
    return x


def write(rel_path, x):
    x = normalize(x)
    path = os.path.join(ROOT, 'web', 'audio', rel_path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32767)) for v in x))
    return os.path.getsize(path)


# ---------- osu!standard ----------

def synth_tone(wave_type, f0, f1, gain0, gain1, dur, freq_dur, stop):
    """原始合成音：与 render.js synthTone() 完全同参，用于「恢复以前的声音」。"""
    n = int(SR * stop)
    out = np.zeros(n)
    phase = 0.0
    for i in range(n):
        t = i / SR
        if f1:
            k = min(1.0, t / freq_dur)
            freq = f0 * (f1 / f0) ** k
        else:
            freq = f0
        phase += 2 * math.pi * freq / SR
        amp = gain0 * (gain1 / gain0) ** min(1.0, t / dur) if t < dur else gain1
        v = math.sin(phase)
        if wave_type == 'square':
            v = 1.0 if v >= 0 else -1.0
        out[i] = v * amp
    return out


# 以下五个就是重制前的原始音色，参数直接对齐旧代码，不做任何额外处理
def std_hitnormal():
    return synth_tone('sine', 800, 200, 0.86, 0.01, 0.05, 0.05, 0.06)


def std_hitclap():
    # 原来没有 clap，用同一族正弦做一个短一点的「啪」
    return synth_tone('sine', 620, 260, 0.80, 0.01, 0.045, 0.045, 0.06)


def std_hitfinish():
    return synth_tone('sine', 420, 130, 0.90, 0.01, 0.12, 0.10, 0.16)


def std_hitwhistle():
    return synth_tone('sine', 1400, 980, 0.70, 0.01, 0.10, 0.09, 0.13)


def std_slidertick():
    return synth_tone('square', 1650, 1250, 0.05, 0.001, 0.03, 0.018, 0.035)


def std_tail():
    return synth_tone('sine', 700, 330, 0.26, 0.001, 0.10, 0.08, 0.13)


def std_click():
    return synth_tone('square', 1200, None, 0.62, 0.01, 0.02, 0.02, 0.03)


# ---------- osu!taiko ----------

def taiko_don(dur=0.18, base=98, sub=54, body=1.0, bright=1.0, seed=21):
    n = int(SR * dur)
    out = np.zeros(n)
    # 鼓体：只做很小的下滑，滑太多就成「der」
    place(out, sine(base, dur * 0.75, base * 0.92, 0.05) * decay_env(int(SR * dur * 0.75), 0.002, dur * 0.30, 3.0), 0, body)
    place(out, sine(sub, dur * 0.8) * decay_env(int(SR * dur * 0.8), 0.004, dur * 0.40, 2.4), 0, 0.45)
    # 鼓槌瞬态
    place(out, filt(noise(n, seed), 'band', (1200, 5200), 2) * decay_env(n, 0.0003, 0.006, 5.5), 0, 0.45 * bright)
    return out


def taiko_kat(dur=0.11, seed=22, bright=1.0):
    n = int(SR * dur)
    out = np.zeros(n)
    # 木鱼：谐振峰 + 短噪声
    place(out, sine(1180, dur * 0.5, 1040, 0.02) * decay_env(int(SR * dur * 0.5), 0.0006, dur * 0.16, 4.2), 0, 0.55)
    place(out, filt(noise(n, seed), 'band', (1800, 6500), 2, (2300, 3200, 0.6)) * decay_env(n, 0.0004, 0.012, 4.8), 0, 0.75 * bright)
    place(out, sine(560, dur * 0.4) * decay_env(int(SR * dur * 0.4), 0.0008, dur * 0.12, 4.0), 0, 0.20)
    return out


def main():
    files = {
        'common/normal-hitnormal.wav': std_hitnormal(),
        'common/normal-hitclap.wav': std_hitclap(),
        'common/normal-hitfinish.wav': std_hitfinish(),
        'common/normal-hitwhistle.wav': std_hitwhistle(),
        'common/normal-slidertick.wav': std_slidertick(),
        'common/click.wav': std_click(),
        'common/tail.wav': std_tail(),
    }
    total = 0
    for rel, samples in files.items():
        size = write(rel, samples)
        total += size
        print(f'{rel:38s} {len(samples) / SR * 1000:6.0f}ms {size / 1024:5.1f}KB')
    print(f'合计 {total / 1024:.1f}KB')


if __name__ == '__main__':
    main()
