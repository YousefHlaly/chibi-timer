// The cat's voice: the portfolio's own little pixel sounds, note for note, only
// quieter and with their edges taken off; and a real purr for when she's
// stroked. One volume for all of it.

import { LEAD, LOOPS } from "./sounds/loops.js";

const VOICE = 0.55, PURR = 1.1; // beside each other, and under whatever else is playing
const SWELL = 0.012; // s: every note eases in, or it would click

let ac, out, hiss, rest, openUntil = 0, volume = 0.5;
let purrFile;
const level = () => 2 * volume ** 1.5;

export function setVolume(v) {
  volume = v;
  if (out) out.gain.setTargetAtTime(level(), ac.currentTime, 0.05);
}

/** Opens the audio for `secs`: an open but silent device still costs power. False when she's muted. */
function open(secs) {
  if (!volume) return false;
  if (!ac) {
    ac = new AudioContext();
    out = new GainNode(ac, { gain: level() });
    // everything goes through this, so nothing she says is ever sharp
    out.connect(new BiquadFilterNode(ac, { type: "lowpass", frequency: 2200, Q: 0.5 })).connect(ac.destination);
  }
  void ac.resume();
  const until = performance.now() + secs * 1000 + 500;
  if (until > openUntil) {
    openUntil = until;
    clearTimeout(rest);
    rest = setTimeout(() => ac.suspend(), secs * 1000 + 500);
  }
  return true;
}

function fade(at, len, vol) {
  const g = new GainNode(ac, { gain: 0 });
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol * VOICE, at + Math.min(SWELL, len / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  g.connect(out);
  return g;
}
/** A note sliding from one pitch (Hz) to another. */
function tone(from, at, len, vol, to) {
  const t = ac.currentTime + 0.01 + at, o = new OscillatorNode(ac, { type: "triangle", frequency: from });
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to ?? from, t + len);
  o.connect(fade(t, len, vol));
  o.start(t);
  o.stop(t + len + 0.02);
}
/** A breath of noise above `cut` Hz. */
function noise(len, vol, cut) {
  if (!hiss) {
    hiss = ac.createBuffer(1, ac.sampleRate / 4, ac.sampleRate);
    hiss.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1));
  }
  const t = ac.currentTime + 0.01, src = new AudioBufferSourceNode(ac, { buffer: hiss });
  src.connect(new BiquadFilterNode(ac, { type: "highpass", frequency: cut })).connect(fade(t, len, vol));
  src.start(t);
  src.stop(t + len + 0.02);
}

let lastMeow = -Infinity, humUntil = 0;

/** A rising then falling "mew", not twice in a hurry. */
export function meow() {
  const now = performance.now();
  if (now - lastMeow < 1500 || !open(0.5)) return;
  lastMeow = now;
  tone(620, 0, 0.12, 0.09, 900);
  tone(900, 0.11, 0.24, 0.09, 520);
}
/** The same, lower and falling further: goodbye. */
export function bye() {
  if (!open(0.5)) return;
  tone(480, 0, 0.1, 0.08, 700);
  tone(700, 0.09, 0.26, 0.08, 360);
}
/** Twenty low pulses, about a second: pleased. */
export function hum() {
  const now = performance.now();
  if (purring || now < humUntil || !open(1.1)) return;
  humUntil = now + 900;
  for (let i = 0; i < 20; i++) tone(140, i * 0.045, 0.032, 0.07);
}
/** A slow rise and a longer sigh back down, before she curls up. */
export function yawn() {
  if (!open(0.9)) return;
  tone(430, 0, 0.28, 0.06, 700);
  tone(700, 0.26, 0.5, 0.06, 260);
}
/** Three quick trills and an upturn: noticed something, or woken up. */
export function mrrp() {
  if (!open(0.4)) return;
  for (const at of [0, 0.06, 0.12]) tone(520, at, 0.05, 0.07, 640);
  tone(640, 0.18, 0.1, 0.07, 760);
}
/** One soft footfall, deliberately barely there. */
export const paw = () => open(0.1) && noise(0.02, 0.012, 1800);
export function chomp() {
  if (!open(0.2)) return;
  noise(0.045, 0.05, 900);
  tone(230, 0, 0.06, 0.04, 130);
}

let purring = null;
/** The real purr, for `secs` more: it swells up, and dies away when nobody asks for more. */
export async function purr(secs = 2.5) {
  if (!open(secs + 2)) return;
  const mine = (purring ??= { g: new GainNode(ac, { gain: 0 }) });
  clearTimeout(mine.end);
  mine.end = setTimeout(() => {
    if (purring === mine) purring = null;
    mine.g.gain.setTargetAtTime(0, ac.currentTime, 0.4);
    mine.src?.stop(ac.currentTime + 2);
  }, secs * 1000);
  if (mine.started) return;
  mine.started = true;
  mine.g.connect(out);
  purrFile ??= fetch(new URL("./sounds/purr.ogg", import.meta.url)).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b));
  mine.src = new AudioBufferSourceNode(ac, { buffer: await purrFile, loop: true, loopStart: LEAD, loopEnd: LEAD + LOOPS.purr });
  mine.src.connect(mine.g);
  mine.src.start(0, LEAD + Math.random() * LOOPS.purr);
  mine.g.gain.setTargetAtTime(PURR, ac.currentTime, 0.3);
}
