"""Cuts the background recordings into seamless, level, softened loops.

    python tools/build_sounds.py        (needs numpy, and ffmpeg and curl on the PATH)

The recordings are downloaded once into .cache/sounds/ from where they're
published; who made them, and their licences, are in src/ui/sounds/CREDITS.md.

Each loop is written with a little of itself repeated at either end, so the
player can loop inside the file and never meet the silence codecs add there.
Out: src/ui/sounds/*.ogg and src/ui/sounds/loops.js
"""
import json
import subprocess
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / ".cache/sounds", ROOT / "src/ui/sounds"
RATE = 48_000
MARGIN = RATE // 4
COMMONS = "https://upload.wikimedia.org/wikipedia/commons/"
BLANKET = "https://raw.githubusercontent.com/rafaelmardojai/blanket/master/data/resources/sounds/"
LIGHT_RAIN = COMMONS + "b/b6/Light_Rain_Distant_Thunder_July_5th_2016.wav"
THUNDER = COMMONS + "b/b1/Thunderstorm_after_hot_summer_day_17_minutes_02_of_04.ogg"


PURRS = ["https://opengameart.org/sites/default/files/" + name for name in ("cat_purractive_loop.wav", "cat_purrsleepy_loop.wav")]


def load(url):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / url.rsplit("/", 1)[1]
    if not path.exists():
        subprocess.run(["curl", "-sfL", "-A", "generic-audio-fetch/1.0", "-o", str(path), url], check=True)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def cut(x, start, length, fade):
    """`length` seconds from `start`, the sound after it faded over its beginning."""
    a, n, f = int(start * RATE), int(length * RATE), int(fade * RATE)
    y = x[a:a + n].copy()
    t = np.linspace(0, np.pi / 2, f)[:, None]
    y[:f] = y[:f] * np.sin(t) + x[a + n:a + n + f] * np.cos(t)
    return y


def curve(y, gain):
    """Filters a loop, as a loop: `gain` maps frequencies to levels."""
    f = np.fft.rfftfreq(len(y), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(y, axis=0) * gain(f)[:, None], len(y), axis=0)


high = lambda hz, order=4: lambda f: 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-3)) ** (2 * order))
low = lambda hz, order=2: lambda f: 1 / np.sqrt(1 + (f / hz) ** (2 * order))


def smooth(v, seconds):
    """Moving average round the loop."""
    f = np.fft.rfftfreq(len(v), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(v) * np.exp(-((f * seconds * 2.5) ** 2)), len(v))


def calm(y, ceiling, seconds=0.03):
    """Turns down whatever rises more than `ceiling` times above the usual level."""
    env = np.sqrt(np.maximum(smooth((y ** 2).mean(1), seconds), 1e-12))
    limit = np.median(env) * ceiling
    gain = np.where(env > limit, (limit / env) ** 0.85, 1.0)
    return y * smooth(gain, seconds)[:, None]


def rms(y):
    return np.sqrt((y ** 2).mean())


def rain():
    y = curve(cut(load(LIGHT_RAIN), 42, 46, 4), high(160))
    # drops that hit the microphone itself thump: hold just the low part down
    bass = curve(y, low(700, 4))
    # and no single drop stands far above the patter
    return calm(curve(calm(bass, 1.25, 0.012) + (y - bass), low(5500)), 1.8, 0.002)


def storm():
    y = curve(cut(load(THUNDER), 49, 63, 3), high(38))
    # the thunder stays well above the rain, but doesn't make you jump
    y = calm(y, 2.6, 0.12)
    bed = np.tile(rain(), (2, 1))[:len(y)]
    f = 2 * RATE
    t = np.linspace(0, np.pi / 2, f)[:, None]
    bed[:f] = bed[:f] * np.sin(t) + np.tile(rain(), (2, 1))[len(y):len(y) + f] * np.cos(t)
    return curve(y / rms(y) + 0.5 * bed / rms(bed), low(5000))


def dehum(y):
    """Takes out steady tones (a hum somewhere behind the waves)."""
    p = (np.abs(np.fft.rfft(y, axis=0)) ** 2).sum(1)
    f = np.fft.rfftfreq(len(y), 1 / RATE)
    hz = np.arange(100, 1000)
    level = np.array([p[(f >= h - 0.5) & (f < h + 0.5)].mean() for h in hz])
    around = np.array([np.median(level[max(0, i - 20):i + 21]) for i in range(len(hz))])
    tones = hz[level > 6 * around]
    print("        hum at", list(map(int, tones)), "Hz")
    return curve(y, lambda f: np.prod([1 - 0.95 * np.exp(-(((f - h) / 2.5) ** 2)) for h in tones], axis=0) if len(tones) else np.ones_like(f))


def blanket(name, start, length, fade, hp=45, lp=9000, ceiling=None):
    y = curve(cut(load(BLANKET + name + ".ogg"), start, length, fade), lambda f: high(hp)(f) * low(lp)(f))
    return calm(y, ceiling, 0.003) if ceiling else y


def train():
    # its wheels keep time over the whole file, so only the join is smoothed
    x = load(BLANKET + "train.ogg")
    return curve(cut(x, 0, len(x) / RATE - 0.02, 0.02), high(45))


def purr():
    # the same cat wide awake, then nearly asleep, as one longer loop
    parts, f = [load(url) for url in PURRS], int(0.35 * RATE)
    parts = [p / rms(p) for p in parts]
    t = np.linspace(0, np.pi / 2, f)[:, None]
    joined = np.concatenate([parts[0][:-f], parts[0][-f:] * np.cos(t) + parts[1][:f] * np.sin(t), parts[1][f:]])
    return curve(cut(joined, 0, len(joined) / RATE - 0.35, 0.35), lambda f: high(30)(f) * low(1800)(f))


# name: how to make it, and how loud (LUFS). The weather sits lower than the rest.
SOUNDS = {
    "rain": (rain, -31),
    "storm": (storm, -30),
    "wind": (lambda: blanket("wind", 0, 12.6, 2.2), -29),
    "ocean": (lambda: dehum(blanket("waves", 22, 52, 4, hp=120)), -28),
    "stream": (lambda: blanket("stream", 30, 40, 3, hp=180, lp=7000), -30),
    "fire": (lambda: blanket("fireplace", 0.5, 22.5, 2, ceiling=5), -30),
    "night": (lambda: blanket("summer-night", 1, 44, 3, hp=90), -31),
    "train": (train, -28),
    "purr": (purr, -30),
}


def loudness(y):
    """Integrated loudness (ITU-R BS.1770 weighting, ungated)."""
    f = np.fft.rfftfreq(len(y), 1 / RATE)
    z = np.exp(-2j * np.pi * f / RATE)
    shelf = (1.53512485958697 - 2.69169618940638 * z + 1.19839281085285 * z ** 2) / (1 - 1.69065929318241 * z + 0.73248077421585 * z ** 2)
    cutoff = (1 - 2 * z + z ** 2) / (1 - 1.99004745483398 * z + 0.99007225036621 * z ** 2)
    k = np.fft.irfft(np.fft.rfft(y, axis=0) * (shelf * cutoff)[:, None], len(y), axis=0)
    return -0.691 + 10 * np.log10((k ** 2).mean(0).sum())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    loops = {}
    for name, (make, lufs) in SOUNDS.items():
        y = make()
        y *= 10 ** ((lufs - loudness(y)) / 20)
        over = np.abs(y) > 0.5
        y[over] = np.sign(y[over]) * (0.5 + 0.35 * np.tanh((np.abs(y[over]) - 0.5) / 0.35))
        padded = np.concatenate([y[-MARGIN:], y, y[:MARGIN]]).astype(np.float32)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-i", "-", "-map_metadata", "-1", "-bitexact",
                        "-c:a", "libvorbis", "-q:a", "3", str(OUT / f"{name}.ogg")], input=padded.tobytes(), check=True)
        loops[name] = round(len(y) / RATE, 6)
        print(f"{name:7} {loops[name]:5.1f}s {loudness(y):6.1f} LUFS  peak {np.abs(y).max():.2f}  {(OUT / f'{name}.ogg').stat().st_size // 1024} KB")
    (OUT / "loops.js").write_text(
        "// Written by tools/build_sounds.py: how long each recording's loop is, in seconds,\n"
        f"// and how far into its file the loop begins.\nexport const LOOPS = {json.dumps(loops)};\nexport const LEAD = {MARGIN / RATE};\n",
        encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
