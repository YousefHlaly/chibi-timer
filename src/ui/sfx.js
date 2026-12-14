// The widget's own little noises, synthesised like the portfolio's.

let ac, out, rest, volume = 0.5;

/** 0 is silent, a half is as written, 1 is twice as loud. */
export function setVolume(v) {
  volume = v;
  if (out) out.gain.value = v * 2;
}

const hz = (n) => 440 * 2 ** ((n - 69) / 12);

/** notes: [midi, at (s), length (s), volume, slide-to midi?] */
function play(type, notes) {
  if (!volume) return;
  if (!ac) {
    ac = new AudioContext();
    out = ac.createGain();
    out.gain.value = volume * 2;
    out.connect(ac.destination);
  }
  void ac.resume();
  const t0 = ac.currentTime + 0.02;
  let end = 0;
  for (const [n, at, len, vol, to] of notes) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz(n), t0 + at);
    if (to) o.frequency.exponentialRampToValueAtTime(hz(to), t0 + at + len);
    g.gain.setValueAtTime(vol, t0 + at);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
    o.connect(g).connect(out);
    o.start(t0 + at);
    o.stop(t0 + at + len + 0.02);
    end = Math.max(end, at + len);
  }
  // an open but silent audio device still costs power
  clearTimeout(rest);
  rest = setTimeout(() => ac.suspend(), end * 1000 + 400);
}

const arp = (ns, step, len, vol) => ns.map((n, i) => [n, i * step, i === ns.length - 1 ? len * 3 : len, vol]);

export const tick = () => play("square", [[84, 0, 0.03, 0.02]]);
export const go = () => play("square", arp([72, 79], 0.06, 0.07, 0.035));
export const stop = () => play("square", arp([79, 72], 0.06, 0.07, 0.03));
export const pop = () => play("square", [[64, 0, 0.07, 0.04, 88], [84, 0.06, 0.08, 0.025]]);
export const land = () => play("triangle", [[50, 0, 0.09, 0.14, 38]]);
export const aww = () => play("triangle", [[76, 0, 0.1, 0.07, 81], [83, 0.11, 0.16, 0.07, 88]]);
export const grump = () => play("square", [[50, 0, 0.1, 0.035, 46], [45, 0.12, 0.16, 0.035, 40]]);
export const talk = (code) => play("square", [[70 + (code % 9), 0, 0.035, 0.014]]);
export const work = () => play("square", arp([67, 72, 76, 79], 0.09, 0.1, 0.045));
export const ease = () => play("triangle", arp([84, 79, 76, 72], 0.16, 0.2, 0.12));
export const alarm = () =>
  play("square", [0, 0.9, 1.8].flatMap((t) => [[84, t, 0.09, 0.05], [84, t + 0.14, 0.09, 0.05], [88, t + 0.28, 0.22, 0.05]]));
