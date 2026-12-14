// The sounds that are made rather than recorded (the recordings are in sounds/):
// plain noise and the cat. Each is synthesised once into a seamless stereo loop
// when it's switched on, and from then on it's only a buffer on repeat.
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

// ------------------------------------------------------------------ sounds

const secs = (s) => Math.round(s * RATE);

const SOUNDS = {
  white: () => stereo((e) => loop(secs(12), (m) => filter(white(m, rng(1 + e)), "low", 13_000))),
  pink: () => stereo((e) => loop(secs(14), (m) => pink(m, rng(21 + e)))),
  brown: () => stereo((e) => loop(secs(16), (m) => filter(brown(m, rng(31 + e)), "high", 28))),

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
  // soft-clip the few peaks that stick out
  for (const ch of out)
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i] * gain, a = Math.abs(v);
      ch[i] = a < 0.6 ? v : Math.sign(v) * (0.6 + (PEAK - 0.6) * Math.tanh((a - 0.6) / (PEAK - 0.6)));
    }
  return out;
}
