// The sound library. There are no recordings: each sound is synthesised once
// into a seamless stereo loop when it's switched on, and from then on it's
// only a buffer playing on repeat, which costs next to nothing.
// Pure functions: noise-worker.js runs them off the UI thread, and the tests in Node.

export const RATE = 48_000;
const TAU = Math.PI * 2;
/** every loop comes out this loud, so the volume bars mean the same thing */
const TARGET_LUFS = -27;
const PEAK = 0.89;

// ------------------------------------------------------------------ pieces

/** Small seeded generator, so a sound is the same every time. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const white = (n, r) => Float32Array.from({ length: n }, () => r() * 2 - 1);

function pink(n, r) {
  const out = new Float32Array(n);
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    a = 0.99886 * a + w * 0.0555179;
    b = 0.99332 * b + w * 0.0750759;
    c = 0.969 * c + w * 0.153852;
    d = 0.8665 * d + w * 0.3104856;
    e = 0.55 * e + w * 0.5329522;
    f = -0.7616 * f - w * 0.016898;
    out[i] = (a + b + c + d + e + f + g + w * 0.5362) * 0.11;
    g = w * 0.115926;
  }
  return out;
}

function brown(n, r) {
  const out = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) out[i] = (y = y * 0.997 + (r() * 2 - 1) * 0.06);
  return out;
}

/** RBJ biquad, in place. */
function filter(x, type, f, q = 0.707) {
  const w = (TAU * f) / RATE, cos = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === "low") [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === "high") [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [al, 0, -al];
  return biquad(x, b0, b1, b2, 1 + al, -2 * cos, 1 - al);
}

function biquad(x, b0, b1, b2, a0, a1, a2) {
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

/** Band-pass whose centre moves: `at(i)` gives it in Hz (read every 32 samples). */
function sweep(x, at, q) {
  let low = 0, band = 0, f = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % 32 === 0) f = 2 * Math.sin((Math.PI * Math.min(at(i), RATE / 7)) / RATE);
    low += f * band;
    band += f * (x[i] - low - band / q);
    x[i] = band;
  }
  return x;
}

/** Slow drift, -1 to 1, that comes back to where it began after `n` samples. */
function drift(n, r, waves = [1, 2, 3, 5]) {
  const parts = waves.map((k, i) => [(TAU * k) / n, r() * TAU, 1 / (i + 1.4)]);
  const sum = parts.reduce((s, p) => s + p[2], 0);
  return (i) => parts.reduce((s, [w, p, a]) => s + a * Math.sin(w * i + p), 0) / sum;
}

/** Noise `n` long with its tail faded into its head, so the loop has no seam. */
function loop(n, make) {
  const fade = RATE;
  const x = make(n + fade);
  for (let i = 0; i < fade; i++) {
    const t = (i / fade) * (Math.PI / 2);
    x[i] = x[i] * Math.sin(t) + x[n + i] * Math.cos(t);
  }
  return x.slice(0, n);
}

/** Both ears: the same recipe twice with different dice. */
const stereo = (make) => [make(0), make(1)];

const mix = (into, x, gain = 1) => {
  for (let i = 0; i < into.length; i++) into[i] += x[i] * gain;
  return into;
};
const shape = (x, gain) => {
  for (let i = 0; i < x.length; i++) x[i] *= gain(i);
  return x;
};

/** Adds one short sound at `at`, wrapping round the loop's end. */
function place([l, r], at, len, pan, sample) {
  const gl = Math.cos(pan * (Math.PI / 2)), gr = Math.sin(pan * (Math.PI / 2));
  for (let i = 0; i < len; i++) {
    const v = sample(i), k = (at + i) % l.length;
    l[k] += v * gl;
    r[k] += v * gr;
  }
}

// ------------------------------------------------------------------ sounds

const secs = (s) => Math.round(s * RATE);

function rain(seed, len = 24, { body = 1, drops = 1 } = {}) {
  const n = secs(len), r = rng(seed);
  const out = stereo((ear) => {
    const d = rng(seed + 11 + ear);
    const wash = loop(n, (m) => filter(filter(pink(m, d), "high", 500), "low", 9000));
    const swell = drift(n, d);
    return shape(wash, (i) => body * (0.9 + 0.16 * swell(i)));
  });
  // the patter: hundreds of tiny ticks a second, each with its own ring
  for (let k = 0; k < len * 420 * drops; k++) {
    const f = 1800 + 5200 * r() ** 1.5, decay = secs(0.0012 + 0.004 * r()), a = 0.05 + 0.34 * r() ** 5, p = r() * TAU;
    place(out, Math.floor(r() * n), decay * 5, r(), (i) => a * Math.exp(-i / decay) * Math.sin((TAU * f * i) / RATE + p));
  }
  // and now and then one lands in a puddle
  for (let k = 0; k < len * 5 * drops; k++) {
    const f = 650 + 900 * r(), dur = secs(0.03 + 0.03 * r()), a = 0.05 + 0.08 * r();
    let ph = 0;
    place(out, Math.floor(r() * n), dur, 0.15 + 0.7 * r(), (i) => {
      ph += (TAU * f * (1 + (0.8 * i) / dur)) / RATE;
      return a * Math.sin(ph) * Math.sin((Math.PI * i) / dur) ** 2;
    });
  }
  return out;
}

const SOUNDS = {
  white: () => stereo((e) => loop(secs(12), (m) => filter(white(m, rng(1 + e)), "low", 13_000))),
  pink: () => stereo((e) => loop(secs(14), (m) => pink(m, rng(21 + e)))),
  brown: () => stereo((e) => loop(secs(16), (m) => filter(brown(m, rng(31 + e)), "high", 28))),

  rain: () => rain(41),

  storm() {
    const len = 44, n = secs(len), out = rain(51, len, { body: 1.25, drops: 0.8 });
    const r = rng(57);
    for (const [at, size] of [[4, 1], [19, 0.55], [30, 0.85]]) {
      const dur = secs(9);
      const claps = Array.from({ length: 5 }, (_, i) => [secs(0.15 + i * 0.75 + r() * 0.6), 1 / (i * 0.6 + 1), secs(0.5 + r() * 1.1)]);
      // each ear hears its own rumble, rolling away as it fades
      out.forEach((ear, e) => {
        const x = filter(filter(brown(dur, rng(61 + at + e)), "low", 170), "low", 260);
        for (let i = 0; i < dur; i++) {
          let env = 0;
          for (const [t, a, d] of claps) if (i > t) env += a * Math.min(1, (i - t) / 2400) * Math.exp(-(i - t) / d);
          ear[(secs(at) + i) % n] += x[i] * env * size * 4.2 * Math.min(1, (dur - i) / RATE);
        }
      });
    }
    return out;
  },

  wind() {
    const n = secs(36), gust = drift(n, rng(71), [1, 2, 3, 5, 8]);
    return stereo((e) => {
      const r = rng(73 + e), flutter = drift(n, r, [7, 11, 17, 23]);
      // gusts are slow: work them out every 32 samples
      const force = Float32Array.from({ length: n >> 5 }, (_, k) => 0.5 + 0.38 * gust(k << 5) + 0.12 * flutter(k << 5));
      const at = (i) => force[(i % n) >> 5];
      const low = loop(n, (m) => sweep(pink(m, r), (i) => 170 + 520 * at(i) ** 1.4, 0.9));
      const whistle = loop(n, (m) => sweep(pink(m, r), (i) => 480 + 760 * at(i), 9));
      return mix(shape(low, (i) => 0.25 + 1.2 * at(i) ** 1.6), shape(whistle, (i) => 0.16 * at(i) ** 3));
    });
  },

  ocean() {
    const waves = 4, len = 38, n = secs(len), r = rng(81);
    const crests = Array.from({ length: waves }, (_, k) => [secs((k + 0.35 + 0.3 * r()) * (len / waves)), 0.65 + 0.35 * r()]);
    return stereo((e) => {
      const d = rng(83 + e);
      // how far up the beach the water is: rushes in, drains slowly
      const tide = new Float32Array(n);
      for (const [at, size] of crests)
        for (let i = -secs(4); i < secs(8.5); i++) {
          const t = i / RATE + (e ? 0.12 : -0.12);
          tide[(at + i + n) % n] += size * (t < 0 ? Math.exp(-((t / 1.5) ** 2)) : Math.exp(-t / 2.1));
        }
      const deep = loop(n, (m) => filter(brown(m, d), "low", 420));
      const surf = loop(n, (m) => sweep(pink(m, d), (i) => 380 + 1900 * tide[i % n], 0.6));
      const foam = loop(n, (m) => filter(white(m, d), "high", 3200));
      shape(deep, (i) => 0.5 + 0.6 * tide[i]);
      mix(deep, shape(surf, (i) => 0.12 + 1.15 * tide[i] ** 1.3));
      return mix(deep, shape(foam, (i) => 0.05 * tide[(i - secs(0.7) + n) % n] ** 1.5));
    });
  },

  stream() {
    const len = 22, n = secs(len), r = rng(91);
    const out = stereo((e) => {
      const d = rng(93 + e), flow = drift(n, d, [3, 5, 9, 14]);
      const low = loop(n, (m) => sweep(pink(m, d), (i) => 620 + 160 * flow(i % n), 0.8));
      return mix(low, loop(n, (m) => filter(filter(pink(m, d), "high", 1500), "low", 6500)), 0.4);
    });
    // water is mostly bubbles: short chirps that rise as they close
    for (let k = 0; k < len * 75; k++) {
      const f = 320 + 1500 * r() ** 1.8, dur = secs(0.012 + 0.05 * r()), a = 0.03 + 0.15 * r() ** 3, rise = 0.15 + 0.7 * r();
      let ph = 0;
      place(out, Math.floor(r() * n), dur, 0.1 + 0.8 * r(), (i) => {
        ph += (TAU * f * (1 + (rise * i) / dur)) / RATE;
        return a * Math.sin(ph) * Math.min(1, i / 60) * (1 - i / dur) ** 2;
      });
    }
    return out;
  },

  fire() {
    const len = 30, n = secs(len), r = rng(101);
    const out = stereo((e) => {
      const d = rng(103 + e), lick = drift(n, d, [4, 7, 13, 22, 31]);
      const roar = shape(loop(n, (m) => filter(brown(m, d), "low", 320)), (i) => 0.34 + 0.16 * lick(i));
      return mix(roar, loop(n, (m) => filter(filter(pink(m, d), "high", 900), "low", 5000)), 0.07);
    });
    const snap = (at, a, pan) => {
      const f = 900 + 3600 * r(), decay = secs(0.0008 + 0.005 * r() ** 2);
      let hp = 0, lp = 0;
      const w = Math.min(0.9, (TAU * f) / RATE);
      place(out, at, decay * 7, pan, (i) => {
        // a click of filtered noise
        lp += w * (r() * 2 - 1 - lp);
        hp = lp - hp * 0.35;
        return a * hp * Math.exp(-i / decay) * Math.min(1, i / 8);
      });
    };
    for (let k = 0; k < len * 13; k++) snap(Math.floor(r() * n), 0.12 + 0.7 * r() ** 4, 0.2 + 0.6 * r());
    // a log giving way: a flurry of them
    for (let k = 0; k < len / 2.5; k++) {
      let at = Math.floor(r() * n);
      const pan = 0.25 + 0.5 * r();
      for (let j = 4 + r() * 12; j > 0; j--) snap((at += secs(0.008 + 0.05 * r())) % n, 0.3 + 0.8 * r() ** 2, pan);
    }
    return out;
  },

  night() {
    const len = 24, n = secs(len), r = rng(111);
    const out = stereo((e) => {
      const d = rng(113 + e);
      return shape(loop(n, (m) => filter(pink(m, d), "low", 700)), () => 0.14);
    });
    // [pitch, chirps in the whole loop, pulses in a chirp, loudness, left to right]
    for (const [f, count, pulses, a, pan] of [[4150, 38, 3, 0.1, 0.22], [4480, 31, 4, 0.06, 0.8], [3820, 22, 3, 0.035, 0.55], [5050, 53, 2, 0.022, 0.4]]) {
      for (let c = 0; c < count; c++) {
        if (r() < 0.12) continue; // it rests now and then
        const at = Math.floor(((c + 0.12 * r()) / count) * n), loud = a * (0.75 + 0.25 * r());
        for (let p = 0; p < pulses; p++) {
          const dur = secs(0.017);
          place(out, (at + p * secs(0.031)) % n, dur, pan, (i) => loud * Math.sin((TAU * f * i) / RATE) * Math.sin((Math.PI * i) / dur) ** 2);
        }
      }
    }
    return out;
  },

  train() {
    const beat = 1.62, n = secs(beat * 14), r = rng(121);
    const out = stereo((e) => {
      const d = rng(123 + e), sway = drift(n, d, [2, 5, 9]);
      const rumble = shape(loop(n, (m) => filter(brown(m, d), "low", 240)), (i) => 0.75 + 0.12 * sway(i));
      return mix(rumble, loop(n, (m) => filter(filter(pink(m, d), "high", 300), "low", 1400)), 0.2);
    });
    // two axles over each joint in the rails: ta-tum ... ta-tum
    for (let k = 0; k < 14; k++)
      for (const [off, a] of [[0, 1], [0.17, 0.78], [0.62, 0.5], [0.79, 0.4]]) {
        const at = secs(k * beat + off + 0.008 * r()) % n, loud = a * (0.85 + 0.3 * r());
        let lp = 0;
        place(out, at, secs(0.16), 0.5, (i) => {
          lp += 0.09 * (r() * 2 - 1 - lp);
          const t = i / RATE;
          return loud * (0.5 * Math.sin(TAU * 84 * t) * Math.exp(-t / 0.035) + 1.5 * lp * Math.exp(-t / 0.02)) * Math.min(1, i / 90);
        });
      }
    return out;
  },

  purr() {
    const breath = 3.2, n = secs(breath * 6);
    return stereo((e) => {
      const d = rng(131 + e), wander = drift(n, rng(137), [1, 3, 4]);
      const x = loop(n, (m) => filter(filter(brown(m, d), "high", 45), "low", 480));
      const fuzz = loop(n, (m) => filter(filter(pink(m, d), "high", 350), "low", 1800));
      let ph = 0;
      const pulse = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = ((i / RATE) % breath) / breath, inhale = t < 0.46;
        const env = Math.sin(Math.PI * (inhale ? t / 0.46 : (t - 0.46) / 0.54)) ** 0.6;
        ph += ((inhale ? 25.5 : 23) + 0.8 * wander(i)) / RATE;
        pulse[i] = env * (inhale ? 0.8 : 1) * Math.exp(-5 * (ph % 1)) * Math.min(1, (ph % 1) * 14);
      }
      return mix(shape(x, (i) => 0.04 + 1.6 * pulse[i]), shape(fuzz, (i) => 0.5 * pulse[i]));
    });
  },
};

export const NAMES = Object.keys(SOUNDS);

// ------------------------------------------------------------------ loudness

/** Integrated loudness (ITU-R BS.1770 weighting, ungated), in LUFS. */
export function loudness(channels) {
  let power = 0;
  for (const ch of channels) {
    const x = Float32Array.from(ch);
    biquad(x, 1.53512485958697, -2.69169618940638, 1.19839281085285, 1, -1.69065929318241, 0.73248077421585);
    biquad(x, 1, -2, 1, 1, -1.99004745483398, 0.99007225036621);
    let s = 0;
    for (const v of x) s += v * v;
    power += s / x.length;
  }
  return -0.691 + 10 * Math.log10(power);
}

/** `[left, right]`, one seamless loop at RATE. */
export function render(name) {
  const out = SOUNDS[name]();
  const gain = 10 ** ((TARGET_LUFS - loudness(out)) / 20);
  // soft-clip the few peaks that stick out (thunder, crackles)
  for (const ch of out)
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i] * gain, a = Math.abs(v);
      ch[i] = a < 0.6 ? v : Math.sign(v) * (0.6 + (PEAK - 0.6) * Math.tanh((a - 0.6) / (PEAK - 0.6)));
    }
  return out;
}
