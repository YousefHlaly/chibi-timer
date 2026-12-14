// Sukar, the portfolio's pixel cat, loose on the desktop. Her poses are
// cat-poses.js; this is what she does: she strolls along the bottom of the
// screen, jumps up on the widget, naps a lot, and can be stroked, poked, fed,
// and picked up. The behaviour follows the portfolio's, which is ported from
// "K the pixel cat" by Theodore Samuel M. Navarro (MIT: pixel-cat.LICENSE.txt).
//
// She's meant to be company, not a distraction: while a focus session runs she
// keeps to naps and the odd quiet stroll. And like the rest of the widget she's
// cheap: the slower the pose, the less often it's looked at, and nothing is
// drawn or moved unless it changed.

import { ACCENT, BODY, DUR, H, HEAD_CX, INK, JUMP, LINE, MX, OX, OY, STRIDE, W, clamp, poseFor, rasterize } from "./cat-poses.js";
import * as voice from "./cat-voice.js";

const desk = window.desktop;
/** The window in art pixels (cat-window.js has the same). Her head is always at its middle. */
const CW = 77, CH = OY + 32, MID = 38;

const WALK_V = 12, RUN_V = 56; // art px a second
const GRAV = 650;
const STALK_MS = 800;
const BEAT_MS = 700;
const MAX_JUMP = 480;
const INSET = 17; // how far she sticks out either side of her head

/** ms between looks, by what she's doing */
const PACE = {
  leaping: 16, falling: 16, running: 16, jumping: 16, pouncing: 33, dragging: 33, walking: 25, landing: 33, dancing: 33,
  excited: 33, angry: 33, rolling: 40, stretching: 50, eating: 60, sleeping: 350,
};
/** what she'll drop to react to something */
const CALM = new Set(["idle", "curious", "lookaround", "thinking", "waving", "happy", "stretching"]);
const AIRBORNE = new Set(["leaping", "falling", "dragging"]);

const COLOR = { [BODY]: [255, 255, 255, 255], [INK]: [10, 14, 28, 255], [LINE]: [27, 37, 66, 255] };
const FX = { [ACCENT]: [128, 145, 207, 255], 2: [255, 255, 255, 255] };
const SHADOW = [27, 37, 66, 110];

const FISH = [
  "....LLLLLL....L.",
  "..LLBBBBBBLL.LAL",
  ".LBIBBABBBBBLAAL",
  "LBBBBBABBBBBBAAL",
  ".LBBBBABBBBBLAAL",
  "..LLBBBBBBLL.LAL",
  "....LLLLLL....L.",
];
const FISH_COLOR = { B: [255, 255, 255, 255], L: [27, 37, 66, 255], A: [128, 145, 207, 255], I: [10, 14, 28, 255] };
const FISH_FALL_MS = 420;
const BITE_MS = 500, BITES = 3;

const rand = (a, b) => a + Math.random() * (b - a);

class Cat {
  x = 0; // her head, screen px
  y = 0; // her feet above the floor, art px
  facing = -1;
  up = false; // she's on the widget
  state = "idle";
  since = 0;
  mood = { focus: false, music: false };

  #cat = new Uint8Array(W * H);
  #fx = new Uint8Array(W * H);
  #shown = new Uint32Array(CW * CH);
  #next = []; // reactions lined up for when this one's over
  #taps = [];
  #look = [0, 0];
  #speed = 0;
  #phase = 0;
  #gait = "walk";
  #vx = 0;
  #vy = 0;
  #vy0 = 1;
  #jump = { h: 14, vx: 20 };
  #beat = { n: 0, at: 0 };
  #rub = { dir: 0, turns: 0, at: 0, x: 0 };
  #through = true;
  #at = "";

  /** `world`: `{ u, left, right, top, floor, ledge }`, all on-screen px */
  constructor(canvas, world) {
    canvas.width = CW;
    canvas.height = CH;
    this.ctx = canvas.getContext("2d");
    this.img = this.ctx.createImageData(CW, CH);
    this.pixels = new Uint32Array(this.img.data.buffer);
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.world = world;

    const now = performance.now();
    this.last = now;
    this.played = now; // when someone last did something with her
    this.nextBlink = now + 1500;
    this.nextEar = now + 3000;
    this.nextFlick = now + 6000;
    this.nextLook = 0;
    this.nextCheer = 0;
    this.naps = now + rand(90_000, 180_000);
    this.#enter();
    this.#listen();
    this.stir();
  }

  // ---------------------------------------------------------- getting about

  get #u() {
    return this.world.u;
  }
  #height = (top) => (this.world.floor - top) / this.#u - 2;
  #sides() {
    const m = INSET * this.#u;
    return [this.world.left + m, this.world.right - m];
  }
  /** How far she can walk each way from where she is. */
  #range() {
    const [lo, hi] = this.#sides(), l = this.world.ledge;
    if (!this.up || !l) return [lo, hi];
    const a = Math.max(lo, l.left + 14 * this.#u), b = Math.min(hi, l.right - 14 * this.#u);
    return a <= b ? [a, b] : [(a + b) / 2, (a + b) / 2];
  }

  set(state) {
    if (state !== "walking" && state !== "running") this.#speed = 0;
    this.state = state;
    this.since = performance.now();
    this.rolled = false;
  }
  /** Nothing new for a while: longer when someone's trying to work. */
  #settle(lo = 5000, hi = 11_000) {
    this.nextIdea = performance.now() + rand(lo, hi) * (this.mood.focus ? 2.5 : 1);
  }

  #enter() {
    const [lo, hi] = this.#sides(), right = Math.random() < 0.5, out = 30 * this.#u;
    this.#settle();
    if (this.still.matches) {
      this.x = right ? hi : lo;
      return this.set("waving");
    }
    this.x = right ? this.world.right + out : this.world.left - out;
    this.target = right ? hi - rand(30, 160) * this.#u : lo + rand(30, 160) * this.#u;
    this.facing = right ? -1 : 1;
    this.after = "hello";
    this.set("running");
  }
  leave() {
    if (this.leaving) return;
    this.leaving = true;
    this.fish = this.plan = null;
    this.#next = [];
    if (this.still.matches) return desk.gone();
    if (this.up || this.y > 1) this.#drop();
    else this.#runOff();
  }
  #runOff() {
    const { left, right } = this.world, out = 40 * this.#u;
    this.target = this.x < (left + right) / 2 ? left - out : right + out;
    this.facing = this.target > this.x ? 1 : -1;
    this.after = "gone";
    this.set("running");
  }
  back() {
    if (!this.leaving) return;
    this.leaving = false;
    this.after = null;
    this.set("idle");
    this.goTo(this.x, true);
  }

  /** `run`: true, false, or null to run when it's far. `after`: "jump" when she gets there. */
  goTo(x, run = null, after = null) {
    if (this.still.matches || this.leaving) return;
    this.target = clamp(x, ...this.#range());
    const far = Math.abs(this.target - this.x) / this.#u;
    if (far < 6) {
      if (after === "jump") this.#crouch();
      return;
    }
    this.facing = this.target > this.x ? 1 : -1;
    this.after = after;
    this.set((run ?? (far > 160 && !this.mood.focus)) ? "running" : "walking");
  }

  /** Up onto the widget, if it's there and not too high. */
  climb() {
    const l = this.world.ledge;
    if (this.up || !l || this.still.matches) return false;
    const ty = this.#height(l.top);
    if (ty < 12 || ty > MAX_JUMP || l.top - this.world.top < 40 * this.#u || l.right - l.left < 30 * this.#u) return false;
    const a = l.left + 14 * this.#u, b = l.right - 14 * this.#u;
    const tx = clamp(a < b ? rand(a, b) : (l.left + l.right) / 2, ...this.#sides());
    this.plan = { tx, off: tx - l.left, up: true };
    const reach = 50 * this.#u, dx = tx - this.x;
    if (Math.abs(dx) > reach) this.goTo(tx - Math.sign(dx) * reach * 0.6, null, "jump");
    else this.#crouch();
    return true;
  }
  #climbDown() {
    const [lo, hi] = this.#range(), dir = Math.random() < 0.5 ? -1 : 1;
    this.plan = { tx: clamp((dir < 0 ? lo : hi) + dir * rand(28, 68) * this.#u, ...this.#sides()) };
    this.goTo(dir < 0 ? lo : hi, false, "jump");
  }
  #crouch() {
    const p = this.plan, l = this.world.ledge;
    if (!p) return this.set("idle");
    if (p.up) {
      if (!l) {
        this.plan = null;
        return this.set("curious");
      }
      p.tx = l.left + p.off; // one last look at where it is
    }
    this.facing = p.tx >= this.x ? 1 : -1;
    this.#jump = { h: 14, vx: 0 };
    this.set("jumping");
  }
  #launch() {
    const p = this.plan, l = this.world.ledge;
    this.plan = null;
    const ty = p.up && l ? this.#height(l.top) : 0, apex = Math.max(this.y, ty) + 8;
    this.#vy = this.#vy0 = Math.sqrt(2 * GRAV * (apex - this.y));
    this.#vx = (p.tx - this.x) / this.#u / (this.#vy / GRAV + Math.sqrt((2 * (apex - ty)) / GRAV));
    this.aimed = !!p.up;
    this.up = false;
    this.set("leaping");
  }
  #hop(h, vx) {
    this.plan = null;
    this.#jump = { h, vx };
    this.set("jumping");
  }
  #drop(startled = false) {
    this.up = this.aimed = false;
    this.plan = this.after = null;
    this.#vx = this.#vy = 0;
    if (startled) {
      this.#next = ["surprised"];
    }
    this.set("falling");
  }

  #fly(dt) {
    const was = this.y, l = this.world.ledge;
    this.y += this.#vy * dt - (GRAV * dt * dt) / 2;
    this.#vy -= GRAV * dt;
    this.x = clamp(this.x + this.#vx * this.#u * dt, ...this.#sides());
    if (this.#vy > 0) return;
    const top = l ? this.#height(l.top) : -1;
    const over = l && !this.leaving && this.x > l.left + 5 * this.#u && this.x < l.right - 5 * this.#u;
    if (over && top > 0 && was >= top - 1 && this.y <= top) this.#land(top, true);
    else if (this.y <= 0) {
      // the widget wasn't where she thought
      if (this.aimed) this.#next = ["surprised", "angry"];
      this.#land(0, false);
    }
  }
  #land(y, up) {
    this.y = y;
    this.up = up;
    this.aimed = false;
    this.#vx = this.#vy = 0;
    this.set("landing");
  }

  /** Accelerates, cruises and brakes, with the legs driven by distance so her feet never slide. */
  #step(dt) {
    const run = this.state === "running", dist = this.target - this.x, left = Math.abs(dist) / this.#u;
    const acc = run ? 110 : 40, dec = run ? 130 : 70;
    const want = Math.min(run ? RUN_V : WALK_V, Math.sqrt(2 * dec * left) + 1.5);
    const s = (this.#speed += clamp(want - this.#speed, -dec * dt, acc * dt));
    const g = this.#gait;
    if (g === "walk" && s > 20) this.#gait = "trot";
    else if (g === "trot" && s > 44) this.#gait = "gallop";
    else if (g === "trot" && s < 15) this.#gait = "walk";
    else if (g === "gallop" && s < 38) this.#gait = "trot";
    const next = (this.#phase + (s * dt) / STRIDE[this.#gait]) % 1;
    this.#phase = next;

    const step = s * this.#u * dt;
    if (step < Math.abs(dist) && left >= 0.4) {
      this.x += Math.sign(dist) * step;
      return;
    }
    this.x = this.target;
    const { after } = this;
    this.after = null;
    if (after === "gone") return desk.gone();
    if (after === "jump") return this.#crouch();
    this.#settle();
    this.set(after === "hello" ? "waving" : "idle");
  }

  /** The floor, the sides or the widget changed. */
  around(world) {
    const old = this.world, l = world.ledge;
    this.world = world;
    if (this.state === "dragging") return;
    if (!this.up) {
      if (!this.leaving && this.after !== "hello" && (old.floor !== world.floor || old.u !== world.u || old.left !== world.left || old.right !== world.right))
        this.x = clamp(this.x, ...this.#sides());
      return;
    }
    if (!l || l.top - world.top < 30 * world.u) return this.#drop(true);
    const top = this.#height(l.top);
    if (old.ledge && Math.abs(old.ledge.right - old.ledge.left - (l.right - l.left)) < 2) {
      // carried along
      const by = l.left - old.ledge.left;
      this.x += by;
      this.target += by;
      this.y = top;
      const now = performance.now();
      if (CALM.has(this.state) && now > this.nextCheer) {
        this.nextCheer = now + 4000;
        this.set("excited");
      }
      return;
    }
    const on = this.x > l.left + 5 * world.u && this.x < l.right - 5 * world.u;
    if (!on || top < this.y - 6) this.#drop();
    else this.y = top;
  }

  // ---------------------------------------------------------- what she feels like

  #idea() {
    const { focus, music } = this.mood, roam = !this.still.matches, play = roam && !focus;
    const [lo, hi] = this.#range();
    const stroll = () => {
      // a wander, not a march from end to end
      const far = rand(40, focus ? 110 : 260) * this.#u * (Math.random() < 0.5 ? -1 : 1);
      this.goTo(this.x + far < lo || this.x + far > hi ? this.x - far : this.x + far, false);
    };
    const ideas = [
      [roam ? 0.3 : 0, stroll],
      [play && !this.up ? 0.05 : 0, () => this.goTo(this.x < (lo + hi) / 2 ? hi : lo, true)],
      [roam && !this.up ? (focus ? 0.08 : 0.18) : 0, () => this.climb() || this.set("lookaround")],
      [roam && this.up ? 0.12 : 0, () => this.#climbDown()],
      [play && !this.up ? 0.05 : 0, () => this.set("pouncing")],
      [play && !this.up ? 0.1 : 0, () => this.come()],
      [play && music ? 0.5 : 0, () => this.#dance()],
      [focus ? 0 : 0.06, () => this.set("rolling")],
      [0.1, () => this.set("stretching")],
      [0.12, () => this.set("thinking")],
      [0.12, () => this.set("lookaround")],
      [focus ? 0 : 0.05, () => this.set("waving")],
      [focus ? 0.35 : 0, () => this.nap()],
    ];
    let r = Math.random() * ideas.reduce((sum, [w]) => sum + w, 0);
    for (const [w, fn] of ideas) if (w && (r -= w) <= 0) return fn();
  }

  /** Nothing she's in the middle of that can't wait. */
  get #free() {
    return !this.leaving && !this.held?.moved && !this.fish && (CALM.has(this.state) || ["walking", "running", "dancing"].includes(this.state));
  }
  nap() {
    if (!this.#free) return;
    this.plan = this.after = null;
    this.wakes = performance.now() + rand(120_000, 300_000) * (this.mood.focus ? 2 : 1);
    this.set("sleeping");
  }
  /** Rested: no nap for a while. */
  #rested() {
    this.naps = performance.now() + rand(120_000, 300_000);
    this.#settle();
  }
  #dance() {
    const now = performance.now();
    this.#beat = { n: 0, at: now };
    this.until = now + rand(6000, 12_000);
    this.set("dancing");
  }

  /** Trots over to just beside the cursor. */
  async come(asked = false) {
    const c = await desk.cursor();
    if (!this.#free && !(asked && this.state === "sleeping")) return;
    const x = c.x + (this.x < c.x ? -20 : 20) * this.#u;
    this.plan = null;
    if (asked) {
      this.#rested();
      if (this.state === "sleeping") this.set("idle");
      if (this.up) {
        // down off the widget first, on the side that's nearer
        this.plan = { tx: clamp(x, ...this.#sides()) };
        return this.goTo(x, true, "jump");
      }
    }
    this.goTo(x, asked || null);
  }

  feed() {
    if (this.leaving || this.fish || this.held?.moved) return;
    this.#rested();
    this.fish = { at: 0, bites: 0 };
    if (this.state === "sleeping") return this.set("surprised");
  }
  #dinner(now, e) {
    const f = this.fish;
    if (this.state === "eating") {
      const n = Math.min(BITES, Math.floor((e + BITE_MS / 2) / BITE_MS));
      if (n > f.bites) {
        f.bites = n;
      }
    } else if (f.at) {
      if (now - f.at > FISH_FALL_MS + 250) this.set("eating");
    } else if (CALM.has(this.state) || this.state === "walking" || this.state === "running") {
      // down it comes, right in front of her
      f.at = now;
      this.plan = this.after = null;
      this.set("curious");
    }
  }

  /** Stroked: she purrs for as long as it goes on, and doesn't wake up for it. */
  love() {
    this.played = performance.now();
    voice.purr();
    if (this.state === "sleeping" || !this.#free) return;
    this.plan = this.after = null;
    this.set("happy");
  }
  /** Clicked. */
  tap() {
    const now = (this.played = performance.now());
    if (this.fish || AIRBORNE.has(this.state) || this.state === "jumping" || this.leaving) return;
    this.#next = [];
    this.#rested();
    if (this.state === "sleeping") return this.set("surprised");
    this.plan = this.after = null;
    this.#taps = [...this.#taps.filter((t) => now - t < 1400), now];
    const n = this.#taps.length;
    if (n >= 6) {
      this.#taps = [];
      this.set("angry");
    } else if (n >= 3) this.set("excited");
    else if (n === 2) {
      this.#hop(14, 18);
    } else {
      this.set("happy");
      voice.purr(1.4);
    }
  }
  /** A session's done. */
  cheer() {
    if (this.state === "sleeping") {
      this.#rested();
      this.set("stretching");
    } else if (this.#free) this.set("excited");
  }

  // ---------------------------------------------------------- the loop

  /** Looks at the time, moves, draws; also called when something happens, rather than wait for the next look. */
  stir = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.#update(now, dt);
    this.#draw(now);
    clearTimeout(this.timer);
    this.timer = setTimeout(this.stir, PACE[this.state] ?? 110);
  };

  #update(now, dt) {
    const e = now - this.since;
    if (now > this.nextBlink) {
      this.blinkUntil = now + 140;
      this.nextBlink = now + rand(2200, 5700);
    }
    if (now > this.nextEar) {
      this.earUntil = now + 160;
      this.nextEar = now + rand(2500, 7500);
    }
    if (now > this.nextFlick) {
      this.flickUntil = now + 420;
      this.nextFlick = now + rand(4000, 12_000);
    }
    if (CALM.has(this.state) && now > this.nextLook) {
      this.nextLook = now + 400;
      void desk.cursor().then(({ x, y }) => {
        const dx = x - this.x, dy = y - (this.world.floor - (this.y + 20) * this.#u);
        this.#look = [dx < -40 ? -1 : dx > 40 ? 1 : 0, dy < -60 ? -1 : dy > 60 ? 1 : 0];
      });
    }

    if (e > (DUR[this.state] ?? Infinity)) {
      if (this.leaving && this.state === "landing") this.#runOff();
      else if (this.state === "eating") {
        this.fish = null;
        this.set("happy");
        voice.purr(3);
      } else if (this.#next.length) this.set(this.#next.shift());
      else {
        this.set("idle");
        this.#settle(4000, 9000);
      }
    }
    if (this.fish) this.#dinner(now, e);

    switch (this.state) {
      case "idle":
        if (now > this.naps && now - this.played > 60_000) this.nap();
        else if (now > this.nextIdea) {
          this.#settle();
          this.#idea();
        }
        break;
      case "sleeping":
        if (now > this.wakes) {
          this.#rested();
          this.set("stretching");
        }
        break;
      case "dancing":
        if (now > this.until || !this.mood.music) {
          this.set("happy");
          this.#settle();
        } else if (now - this.#beat.at > BEAT_MS) {
          this.#beat = { n: this.#beat.n + 1, at: now };
          if (this.#beat.n % 8 === 0) this.facing *= -1;
        }
        break;
      case "walking":
      case "running":
        this.#step(dt);
        break;
      case "jumping":
        if (this.plan && e >= JUMP.A) this.#launch();
        else if (!this.still.matches && e > JUMP.A && e < JUMP.A + JUMP.F) this.x = clamp(this.x + this.facing * this.#jump.vx * this.#u * dt, ...this.#range());
        break;
      case "pouncing":
        if (e > STALK_MS) this.#hop(12, 85);
        break;
      case "rolling":
        if (e >= 1560 && !this.rolled) {
          this.rolled = true;
          this.facing *= -1;
        }
        break;
      case "leaping":
      case "falling":
        this.#fly(dt);
    }
  }

  #draw(now) {
    const flip = this.facing === 1; // she's drawn facing left
    const p = poseFor(this.state, now - this.since, now / 1000, {
      lookX: this.#look[0], lookY: this.#look[1], blink: now < this.blinkUntil, reduced: this.still.matches,
      phase: this.#phase, speed: this.#speed, gait: this.#gait, jumpH: this.#jump.h, vy: this.#vy / (this.#vy0 || 1),
      ear: now < this.earUntil ? 1 : 0, flick: now < this.flickUntil ? 1 : 0,
      beatN: this.#beat.n, beatU: clamp((now - this.#beat.at) / BEAT_MS, 0, 1), level: 0.3,
    });
    if (flip) {
      p.lx = -p.lx;
      p.hx = -p.hx;
    }
    rasterize(p, this.#cat, this.#fx, flip);

    // her head stays put when she turns, so the window needn't move with it
    const { data } = this.img, off = MID - (flip ? MX - (OX + HEAD_CX) : OX + HEAD_CX);
    data.fill(0);
    const px = (x, y, c) => {
      if (x >= 0 && y >= 0 && x < CW && y < CH) data.set(c, (y * CW + x) * 4);
    };
    if (p.shadow > 0 && !AIRBORNE.has(this.state))
      for (let dy = -1; dy <= 1; dy++)
        for (let x = 0; x < W; x++)
          if (((x - OX - p.shx) / (11 * p.shadow)) ** 2 + (dy / 1.6) ** 2 <= 1) px((flip ? MX - x : x) + off, OY + 31 + dy, SHADOW);
    for (let i = 0; i < W * H; i++) if (this.#cat[i]) px((flip ? MX - (i % W) : i % W) + off, (i / W) | 0, COLOR[this.#cat[i]]);
    for (let i = 0; i < W * H; i++) if (this.#fx[i]) px((i % W) + off, (i / W) | 0, FX[this.#fx[i]]);
    if (this.fish?.at) {
      const k = Math.min(1, (now - this.fish.at) / FISH_FALL_MS), top = Math.round(k * k * (CH - 2 - FISH.length));
      const eaten = (this.fish.bites / BITES) * FISH[0].length;
      FISH.forEach((row, y) => [...row].forEach((c, x) => x >= eaten && FISH_COLOR[c] && px(MID - 8 + x, top + y, FISH_COLOR[c])));
    }

    // nothing changed since last time? leave the screen alone
    if (this.pixels.some((v, i) => v !== this.#shown[i])) {
      this.#shown.set(this.pixels);
      this.ctx.putImageData(this.img, 0, 0);
    }
    const left = Math.round(this.x - (MID + 0.5) * this.#u), top = Math.round(this.world.floor - (this.y + CH) * this.#u);
    const at = `${left},${top},${this.#u}`;
    if (at !== this.#at) {
      this.#at = at;
      desk.move(left, top);
    }
  }

  // ---------------------------------------------------------- the mouse

  /** On her, give or take a pixel. */
  #hit(e) {
    const x = Math.floor(e.clientX / this.#u), y = Math.floor(e.clientY / this.#u);
    for (let j = Math.max(0, y - 1); j <= Math.min(CH - 1, y + 1); j++)
      for (let i = Math.max(0, x - 1); i <= Math.min(CW - 1, x + 1); i++) if (this.#shown[j * CW + i] >>> 24 === 255) return true;
    return false;
  }
  #pass(on) {
    if (on !== this.#through) desk.through((this.#through = on));
  }

  #listen() {
    const look = document.body.classList;
    addEventListener("mousemove", (e) => {
      if (this.held) return;
      const over = this.#hit(e);
      // clicks beside her go to whatever's behind
      this.#pass(!over);
      look.toggle("over", over);
      if (over && !this.over && ["idle", "lookaround", "thinking"].includes(this.state)) {
        this.set("curious");
        this.stir();
      }
      this.over = over;
      if (over) this.#stroke(e);
    });
    document.documentElement.addEventListener("mouseleave", () => {
      if (this.held) return;
      this.over = false;
      this.#pass(true);
    });
    addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || this.leaving || !this.#hit(e)) return;
      document.body.setPointerCapture(e.pointerId);
      this.held = { sx: e.screenX, sy: e.screenY, moved: false };
    });
    addEventListener("pointermove", (e) => {
      const d = this.held;
      if (!d || d.done) return;
      if (!d.moved) {
        if (Math.hypot(e.screenX - d.sx, e.screenY - d.sy) < 5) return;
        this.#next = [];
        this.plan = this.after = this.fish = null;
        this.up = false;
        this.#rested();
        look.add("held");
        // from where she is by now: she may have been walking
        Object.assign(d, { sx: e.screenX, sy: e.screenY, x: this.x, y: this.y, moved: true });
        this.set("dragging");
      }
      this.x = d.x + e.screenX - d.sx;
      this.y = d.y + (d.sy - e.screenY) / this.#u;
      this.#draw(performance.now());
    });
    const letGo = async () => {
      const d = this.held;
      if (!d || d.done) return;
      d.done = true;
      look.remove("held");
      if (d.moved) {
        // whichever screen she's over now is the one she lives on
        const feet = this.world.floor - this.y * this.#u, world = await desk.world({ x: this.x, y: feet - 10 * this.#u });
        this.world = world;
        this.x = clamp(this.x, ...this.#sides());
        this.y = Math.max(0, (world.floor - feet) / world.u);
        this.played = performance.now();
        this.#drop();
      } else this.tap();
      this.held = null;
      this.stir();
    };
    addEventListener("pointerup", letGo);
    addEventListener("pointercancel", letGo);
    addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (!this.leaving && this.#hit(e)) desk.menu(this.state === "sleeping");
    });
  }

  /** Back and forth over her is stroking. */
  #stroke(e) {
    const now = performance.now(), r = this.#rub, dir = Math.sign(e.screenX - r.x);
    if (now - r.at > 400) r.turns = 0;
    if (dir && dir !== r.dir) r.turns++;
    Object.assign(r, { dir: dir || r.dir, at: now, x: e.screenX });
    if (r.turns < 3) return;
    r.turns = 1;
    this.love();
    this.stir();
  }
}

const cat = new Cat(document.getElementById("cat"), await desk.world());
const TELL = {
  leave: () => cat.leave(),
  back: () => cat.back(),
  feed: () => cat.feed(),
  come: () => cat.come(true),
  nap: () => cat.nap(),
  wake: () => cat.tap(),
  cheer: () => cat.cheer(),
  speak: () => voice.purr(2),
};
desk.onWorld((world) => {
  cat.around(world);
  cat.stir();
});
desk.onMood((mood) => {
  cat.mood = mood;
  voice.setVolume(mood.volume ?? 0.5);
});
desk.onTell((what) => {
  TELL[what]?.();
  cat.stir();
});
// the console, and the tests, can reach her
globalThis.sukar = cat;
