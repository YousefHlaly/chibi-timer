// The chibi and the little stage he sits on: a 144 x 144 canvas, one canvas
// pixel per art pixel, scaled up by CSS.
//
// To stay cheap it has no fixed frame rate. Each pose says when it next
// changes (an eighth of a second while typing, seconds between blinks) and
// nothing is drawn in between. Only a swing or a hop runs at full speed.

import { ATLAS } from "./sprites/atlas.js";

export const W = 144;
export const H = 144;
const FLOOR = 143; // where he sits, his shadow included
const MAX_LEAN = 15;
const STEP_MS = 1000 / 60;
const TYPE_MS = 125;

const PALETTES = {
  ink: { o: "#292F4E", w: "#FAFAFB", l: "#D8DAE2", g: "#ABADBA", a: "#F5A3A5", h: "#F0D79B" },
  cream: { o: "#1D1C38", w: "#F9F5EB", l: "#F5CBC6", g: "#B9BDDE", a: "#F08A90", h: "#F0D79B" },
};

const BITS = {
  heart: [".oo.oo.", "oaaoaao", "oaaaaao", "oaaaaao", ".oaaao.", "..oao..", "...o..."],
  note: ["..oooo", "..owwo", "..oooo", "..o..o", "ooo.oo", "oooooo", ".o..o."],
  spark: ["..w..", "..h..", "whhhw", "..h..", "..w.."],
};
const bit = (n) => Math.floor(Math.random() * n);

export class Chibi {
  /** typing faster while someone's watching */
  hurried = false;
  /** music is playing: notes drift up around him */
  notes = false;

  #sheets = {};
  #skin = "ink";
  #base = "idle";
  #reaction = null;
  #held = false;
  #awake = true;
  #frame = 0;
  #blinkAt = 0;
  #blinking = false;
  #parts = [];
  #swing = { angle: 0, speed: 0, pull: 0, left: 0 };
  #hop = null;

  constructor(canvas) {
    canvas.width = W;
    canvas.height = H;
    this.canvas = canvas;
    // clicks are tested against the pixels, so reading them must be quick
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    for (const skin of Object.keys(PALETTES)) {
      const im = (this.#sheets[skin] = new Image());
      im.onload = () => this.#draw();
      im.src = new URL(`./sprites/${skin}.png`, import.meta.url).href;
    }
    this.#next();
  }

  // ---------------------------------------------------------- what he's up to

  set skin(s) {
    this.#skin = s;
    this.#draw();
  }

  /** "work", "idle", or a pose from the atlas; what he does when nothing else is going on */
  set base(b) {
    if (b === this.#base) return;
    this.#base = b;
    this.wake();
  }

  /** Strikes a pose for a moment. */
  react(pose, ms = 1800) {
    this.#reaction = { pose, until: performance.now() + ms };
    this.hop();
    this.wake();
  }

  /** Drops the pose he was striking. */
  calm() {
    this.#reaction = null;
  }

  get reacting() {
    return !!this.#reaction;
  }

  /** Stops all drawing while the widget is hidden. */
  set awake(on) {
    this.#awake = on;
    if (on) this.wake();
    else clearTimeout(this.timer);
  }

  /** Something changed: draw now, and start the next beat from here. */
  wake() {
    if (!this.#awake) return;
    clearTimeout(this.timer);
    this.#draw();
    this.#next();
  }

  burst(kind, n = 5) {
    for (let i = 0; i < n; i++)
      this.#parts.push({ kind, x: 72 + (Math.random() - 0.5) * 70, y: 55 + (Math.random() - 0.5) * 40, vx: (Math.random() - 0.5) * 3, vy: -2 - Math.random() * 2, life: 7 + bit(5) });
    this.wake();
  }

  // ---------------------------------------------------------- the beat

  #next() {
    if (!this.#awake) return;
    this.timer = setTimeout(() => {
      this.#beat();
      this.#draw();
      this.#next();
    }, this.#wait());
  }

  get #pose() {
    return this.#held ? "dash" : (this.#reaction?.pose ?? this.#base);
  }

  #wait() {
    if (this.#parts.length || this.notes) return TYPE_MS;
    const p = this.#pose;
    if (p === "work") return this.hurried ? TYPE_MS / 2 : TYPE_MS;
    if (p === "idle") return this.#blinking ? 130 : Math.max(30, this.#blinkAt - performance.now());
    return 420;
  }

  #beat() {
    const now = performance.now();
    this.#frame++;
    if (this.#reaction && now >= this.#reaction.until) this.#reaction = null;
    if (this.#blinking || now >= this.#blinkAt) {
      this.#blinking = !this.#blinking;
      // sometimes twice in a row
      if (!this.#blinking) this.#blinkAt = now + (Math.random() < 0.2 ? 180 : 2200 + Math.random() * 3800);
    }
    if (this.notes && !this.#held && this.#frame % 14 === 0)
      this.#parts.push({ kind: "note", x: Math.random() < 0.5 ? 18 + bit(8) : 118 + bit(8), y: 80, vx: 0, vy: -1.5, life: 24, sway: true });
    for (const p of this.#parts) {
      p.x += p.vx + (p.sway ? Math.sin(p.life / 2.5) : 0);
      p.y += p.vy;
      p.life--;
    }
    this.#parts = this.#parts.filter((p) => p.life > 0);
  }

  // ---------------------------------------------------------- drawing

  #bitmap(name, x, y) {
    const pal = PALETTES[this.#skin];
    BITS[name].forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === ".") continue;
        this.ctx.fillStyle = pal[row[i]];
        this.ctx.fillRect(Math.round(x) + i, Math.round(y) + j, 1, 1);
      }
    });
  }

  #draw() {
    const { ctx } = this, sheet = this.#sheets[this.#skin];
    if (!sheet.complete) return;
    const pose = this.#pose, t = performance.now();
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    let cell = pose, extras = null, breathe = 0;
    if (pose === "work") cell = `type${this.#frame % 24}`;
    else if (pose === "idle") cell = this.#blinking ? "blink" : "idle";
    else {
      const slow = Math.floor(t / 420);
      breathe = this.#held ? 0 : slow % 2;
      extras = ATLAS[`${pose}+`] && [ATLAS[`${pose}+`], -(slow % 3)];
    }
    const [sx, sy, w, h] = ATLAS[cell];
    // the typing art leans left to leave room for his code
    const left = cell.length < 7 && ATLAS[cell][2] === 96 ? 22 : Math.round((W - w) / 2);

    const hop = this.#hopping(t);
    const pivotY = this.#held ? FLOOR - h + 14 : FLOOR;
    ctx.translate(W / 2, pivotY + hop.y - (this.#held ? 4 : 0));
    ctx.rotate((this.#swing.angle * Math.PI) / 180);
    ctx.scale(hop.sx, hop.sy);
    ctx.translate(-W / 2, -pivotY);
    ctx.drawImage(sheet, sx, sy, w, h, left, FLOOR - h + breathe, w, h - breathe);
    if (extras) {
      const [[ex, ey, ew, eh], lift] = extras;
      ctx.drawImage(sheet, ex, ey, ew, eh, left, FLOOR - h + lift + 1, ew, eh);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    for (const p of this.#parts) if (p.life > 2 || this.#frame % 2) this.#bitmap(p.kind, p.x - 3, p.y - 3);
  }

  // ---------------------------------------------------------- swinging and hopping

  hop(kind = "hop") {
    this.#hop = { kind, at: performance.now() };
    this.#run();
  }

  #hopping(now) {
    const still = { y: 0, sx: 1, sy: 1 };
    if (!this.#hop) return still;
    const keys =
      this.#hop.kind === "land"
        ? [[0, -8, 0.96, 1.05], [0.4, 0, 1.14, 0.82], [0.7, -3, 0.96, 1.05], [1, 0, 1, 1]]
        : [[0, 0, 1.08, 0.9], [0.4, -7, 0.96, 1.05], [0.75, 0, 1.06, 0.93], [1, 0, 1, 1]];
    const t = (now - this.#hop.at) / 340;
    if (t >= 1) {
      this.#hop = null;
      return still;
    }
    const i = keys.findIndex((k) => k[0] > t), [a, b] = [keys[i - 1], keys[i]];
    const m = (t - a[0]) / (b[0] - a[0]), mix = (j) => a[j] + (b[j] - a[j]) * m;
    return { y: Math.round(mix(1)), sx: mix(2), sy: mix(3) };
  }

  hold(on) {
    this.#held = on;
    this.#reaction = null;
    if (!on) this.hop("land");
    this.wake();
  }

  /** The hand carrying him moved `dx` px: he trails behind it. */
  pull(dx) {
    const s = this.#swing;
    s.pull = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, s.pull - dx * 1.1));
    this.#run();
  }

  #run() {
    if (this.raf || !this.#awake) return;
    let last = performance.now();
    const step = (now) => {
      const s = this.#swing;
      s.left = Math.min(s.left + now - last, 100);
      last = now;
      for (; s.left >= STEP_MS; s.left -= STEP_MS) {
        s.speed = (s.speed + (s.pull - s.angle) * 0.14) * 0.82;
        s.angle += s.speed;
        s.pull *= 0.86;
      }
      const still = [s.angle, s.speed, s.pull].every((v) => Math.abs(v) < 0.3);
      if (still) s.angle = s.speed = s.pull = 0;
      this.#draw();
      this.raf = still && !this.#hop ? 0 : requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  /** Is there any of him at this point of the canvas (art pixels)? */
  hit(x, y) {
    return x >= 0 && y >= 0 && x < W && y < H && this.ctx.getImageData(x, y, 1, 1).data[3] > 200;
  }
}
