// What the cat sounds like: a real purr, kept soft, and nothing else.

import { LEAD, LOOPS } from "./sounds/loops.js";

let ac, out, rest, openUntil = 0, volume = 0.5;
const files = new Map();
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
    out = ac.createGain();
    out.gain.value = level();
    // everything goes through this, so nothing she says is ever sharp
    const soft = ac.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 2600;
    out.connect(soft).connect(ac.destination);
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

function file(name) {
  if (!files.has(name))
    files.set(name, fetch(new URL(`./sounds/${name}.ogg`, import.meta.url)).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)));
  return files.get(name);
}

let purring = null;
/** Purrs for `secs` more: it swells up, and dies away when nobody asks for more. */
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
  const buffer = await file("purr");
  mine.src = new AudioBufferSourceNode(ac, { buffer, loop: true, loopStart: LEAD, loopEnd: LEAD + LOOPS.purr });
  mine.src.connect(mine.g);
  mine.src.start(0, LEAD + Math.random() * LOOPS.purr);
  mine.g.gain.setTargetAtTime(1.5, ac.currentTime, 0.25);
}
