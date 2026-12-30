"""生成占位音频（拾音 SHIYIN）。

不是真实歌曲，而是按每首歌的封面 / 时长 / 标签合成的氛围音乐（pad、贝斯、琶音、轻打击、
海浪 / 雨声 / 黑胶底噪），每首时长与曲库 `duration` 一致，输出为单声道 MP3（48 kbps）。

用法：
    uv run --quiet --with numpy python web/scripts/make_audio.py            # 全部 25 首
    uv run --quiet --with numpy python web/scripts/make_audio.py night-sea  # 只生成指定曲目

依赖：ffmpeg（libmp3lame）在 PATH 中。产物：web/src/assets/audio/<track-id>.mp3
"""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
import wave
import zlib
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CATALOG = ROOT / "src" / "data" / "catalog.ts"
OUT_DIR = ROOT / "src" / "assets" / "audio"
SR = 44100
BITRATE = "48k"

SCALES = {
    "minor": [0, 2, 3, 5, 7, 8, 10],
    "dorian": [0, 2, 3, 5, 7, 9, 10],
    "major": [0, 2, 4, 5, 7, 9, 11],
    "lydian": [0, 2, 4, 6, 7, 9, 11],
}

# 每种封面一套编曲预设：速度、调式、和弦级数、各声部比例、打击乐与氛围质感
PRESETS: dict[str, dict] = {
    "night": dict(bpm=66, scale="minor", root=45, prog=[0, 5, 3, 4], pad=0.55, bass=("long", 0.30), arp=("sparse", 0.16, 24), drums=None, tex=[("wave", 0.38)]),
    "tide": dict(bpm=74, scale="dorian", root=50, prog=[0, 3, 0, 4], pad=0.50, bass=("long", 0.28), arp=("eighth", 0.14, 24), drums=None, tex=[("wave", 0.30)]),
    "dusk": dict(bpm=86, scale="major", root=48, prog=[0, 4, 5, 3], pad=0.42, bass=("bounce", 0.30), arp=("eighth", 0.15, 24), drums="soft", tex=[("wind", 0.16)]),
    "mist": dict(bpm=58, scale="lydian", root=52, prog=[0, 1, 4, 5], pad=0.58, bass=("long", 0.20), arp=("sparse", 0.12, 24), drums=None, tex=[("wind", 0.36)]),
    "rose": dict(bpm=80, scale="minor", root=47, prog=[0, 5, 3, 4], pad=0.46, bass=("long", 0.28), arp=("sparse", 0.12, 24), drums=None, tex=[("rain", 0.34), ("crackle", 0.10)]),
    "amber": dict(bpm=84, scale="major", root=53, prog=[0, 5, 3, 4], pad=0.40, bass=("bounce", 0.30), arp=("eighth", 0.16, 24), drums="lofi", tex=[("crackle", 0.22)]),
    "lime": dict(bpm=104, scale="major", root=55, prog=[0, 3, 4, 5], pad=0.36, bass=("bounce", 0.32), arp=("sixteenth", 0.14, 24), drums="pop", tex=[("wave", 0.16)]),
    "neon": dict(bpm=98, scale="minor", root=45, prog=[0, 5, 2, 6], pad=0.40, bass=("offbeat", 0.34), arp=("sixteenth", 0.16, 24), drums="club", tex=[("wind", 0.10)]),
}

DRUMS = {
    "soft": dict(kick=[(0, 0.24), (4, 0.22)], hat=(0.5, 0.030), clap=[(2, 0.045), (6, 0.045)]),
    "lofi": dict(kick=[(0, 0.26), (2.5, 0.20), (4, 0.24)], hat=(0.5, 0.040), clap=[(2, 0.10), (6, 0.10)]),
    "pop": dict(kick=[(0, 0.30), (2, 0.25), (4, 0.28), (6, 0.25)], hat=(0.25, 0.030), clap=[(2, 0.09), (6, 0.09)]),
    "club": dict(kick=[(0, 0.38), (2, 0.32), (4, 0.36), (6, 0.32)], hat=(0.5, 0.060), clap=[(2, 0.11), (6, 0.11)]),
}


@dataclass
class TrackInfo:
    id: str
    title: str
    artist: str
    album: str
    art: str
    duration: int
    tags: list[str]


def read_tracks() -> list[TrackInfo]:
    src = CATALOG.read_text(encoding="utf-8")
    block = src[src.index("export const tracks: Track[] = [") : src.index("/* ---", src.index("export const tracks: Track[] = ["))]
    pattern = re.compile(
        r"\{\s*id:\s*'([^']+)',\s*title:\s*'([^']+)',\s*artist:\s*'([^']+)',\s*album:\s*'([^']+)',.*?art:\s*'(\w+)',\s*duration:\s*(\d+),\s*tags:\s*\[([^\]]*)\]",
        re.S,
    )
    out: list[TrackInfo] = []
    for m in pattern.finditer(block):
        out.append(TrackInfo(m.group(1), m.group(2), m.group(3), m.group(4), m.group(5), int(m.group(6)), re.findall(r"'([^']+)'", m.group(7))))
    return out


def midi(note: float) -> float:
    return float(440.0 * 2.0 ** ((note - 69.0) / 12.0))


def degree_midi(root: int, scale: list[int], degree: int, octave: int = 0) -> int:
    octs, idx = divmod(degree, len(scale))
    return root + 12 * (octave + octs) + scale[idx]


def smoothstep(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return 0.5 - 0.5 * np.cos(np.pi * x)


def add(buf: np.ndarray, start: int, data: np.ndarray, gain: float = 1.0) -> None:
    if start >= len(buf) or start < 0:
        return
    end = min(len(buf), start + len(data))
    buf[start:end] += data[: end - start] * gain


def band_noise(n: int, lo: float, hi: float, rng: np.random.Generator) -> np.ndarray:
    """频域带通白噪声（软边），归一化到单位标准差。"""
    x = rng.standard_normal(n).astype(np.float32)
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    f = np.maximum(freqs, 1e-3)
    mask = 1.0 / np.sqrt(1.0 + (lo / f) ** 4) / np.sqrt(1.0 + (f / hi) ** 4)
    y = np.fft.irfft(spec * mask, n).astype(np.float32)
    return y / (float(np.std(y)) + 1e-9)


# --------------------------------------------------------------------------
# 各声部
# --------------------------------------------------------------------------
def pad_segment(notes: list[int], length_s: float, rng: np.random.Generator) -> np.ndarray:
    """一整个和弦的长音铺底：缓起、缓落、左右微失谐带来的自然拍频。"""
    attack = min(2.2, length_s * 0.32)
    release = min(2.0, length_s * 0.4)
    k = int((length_s + release) * SR)
    t = np.arange(k, dtype=np.float32) / SR
    env = smoothstep(t / attack) * (1.0 - smoothstep((t - length_s) / release))
    voice = np.zeros(k, dtype=np.float32)
    for note in notes:
        f = midi(note)
        w = 2.0 * np.pi * f
        ph1, ph2, ph3 = rng.uniform(0, 2 * np.pi, 3)
        v = (
            np.sin(w * t + ph1)
            + 0.55 * np.sin(w * 1.0045 * t + ph2)
            + 0.55 * np.sin(w * 0.9955 * t + ph3)
            + 0.18 * np.sin(2 * w * t + ph1)
        )
        v *= 1.0 + 0.10 * np.sin(2 * np.pi * 0.11 * t + ph2)
        voice += v
    return (voice * env / (2.1 * len(notes))).astype(np.float32)


def bass_note(note: int, dur_s: float, decay: float = 1.6) -> np.ndarray:
    k = int(dur_s * SR)
    t = np.arange(k, dtype=np.float32) / SR
    w = 2.0 * np.pi * midi(note)
    env = (1.0 - np.exp(-t * 90.0)) * np.exp(-t * decay) * (1.0 - smoothstep((t - (dur_s - 0.08)) / 0.08))
    tone = np.sin(w * t) + 0.28 * np.sin(2 * w * t) * np.exp(-t * 3.0)
    return (tone * env).astype(np.float32)


def bell_note(note: int, decay: float, rng: np.random.Generator) -> np.ndarray:
    """钟琴 / 拨弦：基音 + 少量高次谐波，指数衰减。"""
    dur = min(3.0, 5.0 / max(decay, 0.8))
    k = int(dur * SR)
    t = np.arange(k, dtype=np.float32) / SR
    w = 2.0 * np.pi * midi(note)
    env = (1.0 - np.exp(-t * 400.0)) * np.exp(-t * decay)
    ph = rng.uniform(0, 2 * np.pi)
    tone = (
        np.sin(w * t + ph)
        + 0.28 * np.sin(2 * w * t + ph) * np.exp(-t * decay * 1.8)
        + 0.08 * np.sin(3 * w * t + ph) * np.exp(-t * decay * 3.0)
    )
    return (tone * env).astype(np.float32)


def kick_drum(gain: float, rng: np.random.Generator) -> np.ndarray:
    k = int(0.42 * SR)
    t = np.arange(k, dtype=np.float32) / SR
    f = 46.0 + 78.0 * np.exp(-t * 32.0)
    phase = 2.0 * np.pi * np.cumsum(f) / SR
    env = (1.0 - np.exp(-t * 500.0)) * np.exp(-t * 13.0)
    body = np.sin(phase) * env
    click = rng.standard_normal(k).astype(np.float32) * np.exp(-t * 260.0) * 0.05
    return ((body + click) * gain).astype(np.float32)


def hat_drum(gain: float, rng: np.random.Generator) -> np.ndarray:
    k = int(0.09 * SR)
    t = np.arange(k, dtype=np.float32) / SR
    noise = rng.standard_normal(k).astype(np.float32)
    noise = np.diff(noise, n=2, prepend=[0.0, 0.0])
    env = (1.0 - np.exp(-t * 1500.0)) * np.exp(-t * 48.0)
    return (noise * env * gain).astype(np.float32)


def clap_drum(gain: float, rng: np.random.Generator) -> np.ndarray:
    k = int(0.24 * SR)
    t = np.arange(k, dtype=np.float32) / SR
    noise = rng.standard_normal(k).astype(np.float32)
    noise = np.diff(noise, prepend=[0.0])
    env = (1.0 - np.exp(-t * 700.0)) * (np.exp(-t * 22.0) + 0.35 * np.exp(-((t - 0.035) ** 2) / 0.0006))
    return (noise * env * gain * 0.5).astype(np.float32)


def texture(kind: str, n: int, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(n, dtype=np.float32) / SR
    if kind == "wave":
        x = band_noise(n, 140, 1200, rng)
        period = rng.uniform(9.0, 15.0)
        swell = 0.45 + 0.35 * np.sin(2 * np.pi * t / period + rng.uniform(0, 6.28)) + 0.2 * np.sin(2 * np.pi * t / (period * 1.7) + 1.3)
        return x * np.clip(swell, 0.05, 1.0)
    if kind == "rain":
        x = band_noise(n, 1400, 6500, rng)
        drift = 0.75 + 0.25 * np.sin(2 * np.pi * t / rng.uniform(11.0, 19.0) + rng.uniform(0, 6.28))
        return x * drift
    if kind == "wind":
        x = band_noise(n, 70, 650, rng)
        drift = 0.5 + 0.35 * np.sin(2 * np.pi * t / rng.uniform(7.0, 12.0) + rng.uniform(0, 6.28)) + 0.15 * np.sin(2 * np.pi * t / 3.3 + 0.4)
        return x * np.clip(drift, 0.08, 1.0)
    if kind == "crackle":
        out = np.zeros(n, dtype=np.float32)
        count = int(n / SR * rng.uniform(5.0, 9.0))
        idx = rng.integers(0, n, size=count)
        out[idx] += rng.uniform(-1.0, 1.0, size=count).astype(np.float32) * rng.uniform(0.2, 1.0, size=count).astype(np.float32)
        kernel = np.exp(-np.arange(18, dtype=np.float32) * 0.45)
        out = np.convolve(out, kernel, mode="same").astype(np.float32)
        hiss = band_noise(n, 2500, 9000, rng) * 0.035
        return out + hiss
    raise ValueError(kind)


# --------------------------------------------------------------------------
# 单曲合成
# --------------------------------------------------------------------------
def synthesize(track: TrackInfo) -> tuple[str, int, int]:
    preset = PRESETS[track.art]
    rng = np.random.default_rng(zlib.crc32(track.id.encode()))
    dur = track.duration
    n = dur * SR
    buf = np.zeros(n, dtype=np.float32)

    scale = SCALES[preset["scale"]]
    root = preset["root"] + int(rng.integers(-2, 3))
    bpm = preset["bpm"] * float(rng.uniform(0.96, 1.04))
    beat = 60.0 / bpm
    beats_per_chord = 8
    chord_s = beats_per_chord * beat
    prog = preset["prog"]
    # 每首歌从进行曲的不同位置开始，听感更有区别
    start = int(rng.integers(0, len(prog)))
    intro = min(14.0, dur * 0.07)
    layer_gate = smoothstep((np.arange(n, dtype=np.float32) / SR - intro) / 7.0)

    def chord_notes(degree: int, octave: int) -> list[int]:
        return [degree_midi(root, scale, degree + k, octave) for k in (0, 2, 4, 6)]

    pos_s = 0.0
    ci = 0
    while pos_s < dur:
        degree = prog[(start + ci) % len(prog)]
        seg_s = min(chord_s, dur - pos_s)
        seg_i = int(pos_s * SR)
        if seg_s <= 0.2:
            break

        # 铺底
        notes = chord_notes(degree, 1)
        add(buf, seg_i, pad_segment(notes, min(seg_s + 0.9, chord_s + 0.9), rng), preset["pad"])

        # 贝斯
        bass_mode, bass_gain = preset["bass"]
        bass_root = degree_midi(root, scale, degree, 0)
        bass_fifth = degree_midi(root, scale, degree + 4, 0)
        if bass_mode == "long":
            steps = [(0.0, bass_root, min(chord_s, seg_s) * 0.95, 1.1)]
        elif bass_mode == "bounce":
            steps = [
                (0.0, bass_root, beat * 1.4, 1.8),
                (2.0, bass_root, beat * 1.2, 2.0),
                (3.5, bass_fifth, beat * 0.9, 2.4),
                (4.0, bass_root, beat * 1.4, 1.8),
                (6.0, bass_root, beat * 1.2, 2.0),
                (6.75, bass_fifth, beat * 0.7, 2.6),
            ]
        else:  # offbeat
            steps = [(b + 0.5, bass_root if b % 4 == 0 else bass_fifth, beat * 0.75, 2.8) for b in range(beats_per_chord)]
        for off_b, note, length, decay in steps:
            t0 = pos_s + off_b * beat
            if t0 >= dur:
                continue
            i0 = int(t0 * SR)
            data = bass_note(note, length, decay)
            gate = float(layer_gate[min(n - 1, max(0, i0))])
            add(buf, i0, data, bass_gain * gate)

        # 琶音 / 钟琴
        arp_mode, arp_gain, arp_oct = preset["arp"]
        arp_notes = [degree_midi(root, scale, degree + k, 2 + arp_oct // 12) for k in (0, 2, 4, 6, 8)]
        events: list[tuple[float, int, float]] = []
        if arp_mode == "sparse":
            offsets = sorted(rng.choice([1.0, 1.5, 2.5, 4.5, 5.0, 6.5], size=2, replace=False))
            for j, off_b in enumerate(offsets):
                note = arp_notes[int(rng.integers(0, 4))] + (12 if rng.random() < 0.25 else 0)
                events.append((off_b, note, float(rng.uniform(0.8, 1.6))))
        elif arp_mode == "eighth":
            order = [0, 1, 2, 1, 3, 2, 4, 2]
            for s in range(beats_per_chord * 2):
                if rng.random() < 0.22:
                    continue
                off_b = s * 0.5
                note = arp_notes[order[s % len(order)] % len(arp_notes)]
                events.append((off_b, note, float(rng.uniform(1.6, 2.6))))
        else:  # sixteenth
            order = [0, 2, 1, 3, 2, 4, 3, 1, 0, 2, 4, 3, 2, 1, 3, 2]
            for s in range(beats_per_chord * 4):
                if rng.random() < 0.34:
                    continue
                off_b = s * 0.25
                note = arp_notes[order[s % len(order)] % len(arp_notes)] + (12 if s % 8 == 7 else 0)
                events.append((off_b, note, float(rng.uniform(3.2, 5.0))))
        for off_b, note, decay in events:
            t0 = pos_s + off_b * beat
            if t0 >= dur:
                continue
            i0 = int(t0 * SR)
            gate = float(layer_gate[min(n - 1, max(0, i0))])
            add(buf, i0, bell_note(note, decay, rng), arp_gain * gate * float(rng.uniform(0.75, 1.0)))

        # 打击乐
        drums = preset["drums"]
        if drums:
            kit = DRUMS[drums]
            for off_b, g in kit["kick"]:
                i0 = int((pos_s + off_b * beat) * SR)
                gate = float(layer_gate[min(n - 1, max(0, i0))])
                add(buf, i0, kick_drum(g, rng), gate)
            step = kit["hat"][0]
            for s in range(int(beats_per_chord / step)):
                accent = 1.0 if (s * step) % 1.0 == 0 else 0.6
                i0 = int((pos_s + s * step * beat) * SR)
                gate = float(layer_gate[min(n - 1, max(0, i0))])
                add(buf, i0, hat_drum(kit["hat"][1] * accent, rng), gate)
            for off_b, g in kit["clap"]:
                i0 = int((pos_s + off_b * beat) * SR)
                gate = float(layer_gate[min(n - 1, max(0, i0))])
                add(buf, i0, clap_drum(g, rng), gate)

        pos_s += chord_s
        ci += 1

    # 氛围质感
    for kind, gain in preset["tex"]:
        add(buf, 0, texture(kind, n, rng), gain)

    # 首尾淡入淡出
    t_all = np.arange(n, dtype=np.float32) / SR
    fade = smoothstep(t_all / 2.5) * smoothstep((dur - t_all) / 5.5)
    buf *= fade

    # 去直流 + 统一响度（RMS），峰值留 1 dB 余量
    buf -= float(np.mean(buf))
    rms = float(np.sqrt(np.mean(buf**2))) + 1e-9
    buf *= 0.115 / rms
    peak = float(np.max(np.abs(buf)))
    if peak > 0.89:
        buf *= 0.89 / peak

    return track.id, write_mp3(track, buf), dur


def write_mp3(track: TrackInfo, buf: np.ndarray) -> int:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("未找到 ffmpeg，请先安装（需要 libmp3lame）")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{track.id}.mp3"
    pcm = np.clip(buf, -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype("<i2")

    with tempfile.TemporaryDirectory(prefix="shiyin-audio-") as tmp:
        wav_path = Path(tmp) / f"{track.id}.wav"
        with wave.open(str(wav_path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm16.tobytes())
        cmd = [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(wav_path),
            "-ac", "1", "-ar", str(SR),
            "-c:a", "libmp3lame", "-b:a", BITRATE,
            "-metadata", f"title={track.title}",
            "-metadata", f"artist={track.artist}",
            "-metadata", f"album={track.album}",
            "-metadata", f"comment=拾音 SHIYIN 示例音源（合成占位音频）",
            "-id3v2_version", "3",
            str(out),
        ]
        subprocess.run(cmd, check=True)
    return out.stat().st_size


def work(track: TrackInfo) -> tuple[str, int, int]:
    return synthesize(track)


def main() -> None:
    all_tracks = read_tracks()
    if len(all_tracks) != 25:
        print(f"警告：从 catalog.ts 解析到 {len(all_tracks)} 首（预期 25）", file=sys.stderr)
    wanted = set(sys.argv[1:])
    tracks = [t for t in all_tracks if not wanted or t.id in wanted]
    if not tracks:
        print("没有匹配的曲目", file=sys.stderr)
        sys.exit(1)

    total = 0
    with ProcessPoolExecutor(max_workers=min(4, len(tracks))) as pool:
        for tid, size, dur in pool.map(work, tracks):
            print(f"{tid}.mp3  {size / 1024:.0f} KB  ({dur}s)", flush=True)
            total += size
    print(f"完成：{len(tracks)} 首，合计约 {total / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()
