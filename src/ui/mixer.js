// Plays the sound library: any number of loops at once, each at its own
// volume, under one master. A sound is rendered (off this thread) when it's
// switched on and let go when it's switched off.

import { RATE } from "./noise.js";

const FADE = 0.35;

export class Mixer {
  /** name -> volume 0..1; what's switched on, playing or paused */
  mix = {};
  paused = false;
  #volume = 0.7;
  #voices = new Map();
  #waiting = new Map();

  constructor(onChange) {
    this.onChange = onChange;
  }

  #start() {
    if (this.ac) return;
    this.ac = new AudioContext({ sampleRate: RATE, latencyHint: "playback" });
    this.out = this.ac.createGain();
    this.out.gain.value = this.#volume ** 2;
    this.out.connect(this.ac.destination);
  }

  #render(name) {
    this.worker ??= Object.assign(new Worker(new URL("./noise-worker.js", import.meta.url), { type: "module" }), {
      onmessage: ({ data }) => {
        this.#waiting.get(data.name)?.(data.channels);
        this.#waiting.delete(data.name);
        // nothing left to make: the worker's memory goes too
        if (!this.#waiting.size) {
          this.worker.terminate();
          this.worker = null;
        }
      },
    });
    return new Promise((done) => {
      this.#waiting.set(name, done);
      this.worker.postMessage(name);
    });
  }

  loading = (name) => this.#waiting.has(name);
  get active() {
    return !this.paused && Object.keys(this.mix).length > 0;
  }
  get volume() {
    return this.#volume;
  }
  set volume(v) {
    this.#volume = v;
    this.out?.gain.setTargetAtTime(v ** 2, this.ac.currentTime, 0.04);
  }

  /** Switches a sound on at `vol`, changes it, or with 0 switches it off. */
  async set(name, vol) {
    if (vol > 0) this.mix[name] = vol;
    else delete this.mix[name];
    this.paused = false;
    this.#sync();
  }

  replace(mix) {
    this.mix = { ...mix };
    this.paused = false;
    this.#sync();
  }

  pause(on) {
    this.paused = on;
    this.#sync();
  }

  async #sync() {
    const want = this.paused ? {} : this.mix;
    for (const [name, voice] of this.#voices) if (!want[name]) this.#stop(name, voice);
    if (Object.keys(want).length) {
      this.#start();
      clearTimeout(this.rest);
      void this.ac.resume();
    } else if (this.ac) {
      // silence: shut the audio device once the fade is over
      clearTimeout(this.rest);
      this.rest = setTimeout(() => this.ac.suspend(), FADE * 1000 + 150);
    }
    const jobs = Object.entries(want).map(([name, vol]) => {
      const voice = this.#voices.get(name);
      if (voice) voice.gain.gain.setTargetAtTime(vol ** 2, this.ac.currentTime, 0.05);
      else if (!this.loading(name)) return this.#play(name);
    });
    this.onChange();
    await Promise.all(jobs);
  }

  async #play(name) {
    const channels = await this.#render(name);
    const vol = this.paused ? 0 : this.mix[name];
    // switched off again while it was being made
    if (vol) {
      const buffer = this.ac.createBuffer(2, channels[0].length, RATE);
      channels.forEach((c, i) => buffer.copyToChannel(c, i));
      const src = this.ac.createBufferSource(), gain = this.ac.createGain();
      src.buffer = buffer;
      src.loop = true;
      gain.gain.setValueAtTime(0, this.ac.currentTime);
      gain.gain.linearRampToValueAtTime(vol ** 2, this.ac.currentTime + FADE);
      src.connect(gain).connect(this.out);
      src.start(0, Math.random() * buffer.duration);
      this.#voices.set(name, { src, gain });
    }
    this.onChange();
  }

  #stop(name, { src, gain }) {
    this.#voices.delete(name);
    const t = this.ac.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, FADE / 4);
    src.stop(t + FADE);
    src.onended = () => gain.disconnect();
  }
}
