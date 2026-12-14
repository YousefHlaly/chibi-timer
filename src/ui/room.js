// The cafe nook behind the chibi. The walls, window and ivy are one picture;
// what's alive is drawn here: the sky (it keeps your hours), rain on the
// glass, the lamps, his coffee, and the plant that grows as you work.
//
// Like the chibi it has no frame rate: it draws when something changes, and
// only keeps a beat while there's rain, steam or a flame to move.

import { H, W } from "./chibi.js";
import { PLANT, WINDOW } from "./sprites/room-data.js";

const [X0, Y0, X1, Y1] = WINDOW;
const SW = X1 - X0, SH = Y1 - Y0;
const FLOOR = 140; // the counter he sits at

/** From this hour on: sky from the top down, far city, near trees, lamps lit? */
const SKIES = [
  [0, ["#1b1f3d", "#252b50", "#343a63", "#4a4a74"], "#161931", "#1c2b33", true],
  [5, ["#4c4f7c", "#8d6f8f", "#d39a8d", "#f2c59a"], "#4a4467", "#35493f", true],
  [7, ["#9fcbd6", "#b9dbd9", "#d7e8d6", "#f3edd0"], "#a3b8b4", "#6f9a62", false],
  [11, ["#8fc6dd", "#a9d5e2", "#c6e4e3", "#e6f0dc"], "#9bb9bf", "#6a9a5c", false],
  [16, ["#c8c3b4", "#e0cda8", "#f0cf98", "#f6dba6"], "#b59a82", "#8a8a4c", false],
  [18, ["#6a5580", "#b36a78", "#e58f68", "#f5bd78"], "#5b4462", "#4a4a40", true],
  [20, ["#1f2446", "#2b3159", "#3d3f6b", "#57507a"], "#1a1c38", "#1f2f36", true],
];
const CITY = [[0, 18, 9], [8, 25, 8], [17, 15, 10], [27, 21, 7], [33, 30, 9], [43, 19, 12], [56, 26, 9], [64, 16, 8], [72, 23, 10], [83, 32, 8], [90, 20, 9], [99, 26, 9]];
const STARS = [[6, 6], [19, 14], [33, 4], [47, 11], [58, 5], [70, 15], [81, 7], [95, 12], [102, 4], [12, 22], [90, 21]];
const FLIES = [[8, 58], [21, 49], [13, 41], [88, 52], [98, 44], [101, 61], [30, 60], [80, 62]];

/** Same scatter every time, for things that shouldn't shimmer. */
const hash = (n) => (Math.imul(n ^ 0x5bd1, 0x27d4eb2d) >>> 12) / 2 ** 20;

export class Room {
  /** `{ theme, rain, storm, flame, flies, coffee: 0..1, steam, grown }` */
  #now = { theme: "cafe", coffee: 1, grown: 0 };
  #art = {};
  #frame = 0;
  #awake = true;
  #sky = new OffscreenCanvas(SW, SH);

  constructor(canvas) {
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext("2d");
    this.#load("plants");
    this.#load("room-cafe");
    this.#beat();
  }

  #load(name) {
    if (this.#art[name]) return this.#art[name];
    const im = (this.#art[name] = new Image());
    im.onload = () => this.#draw();
    im.src = new URL(`./sprites/${name}.png`, import.meta.url).href;
    return im;
  }

  update(next) {
    const now = { ...this.#now, ...next };
    if (Object.keys(now).every((k) => now[k] === this.#now[k])) return;
    this.#now = now;
    this.#beat();
  }

  set awake(on) {
    this.#awake = on;
    this.#beat();
  }

  #beat() {
    clearTimeout(this.timer);
    if (!this.#awake) return;
    this.#frame++;
    this.#draw();
    const { rain, steam, flame, flies } = this.#now;
    // with nothing moving, look in now and then to see what time it is
    this.timer = setTimeout(() => this.#beat(), rain ? 125 : steam || flame || flies ? 280 : 120_000);
  }

  // ---------------------------------------------------------- outside

  #outside(hour) {
    const s = SKIES.findLast(([from]) => hour >= from);
    const key = s[0] + (this.#now.rain ? "r" : "");
    if (this.skyKey === key) return s;
    this.skyKey = key;
    const c = this.#sky.getContext("2d"), [, bands, city, trees, dark] = s;
    const band = SH / bands.length;
    bands.forEach((col, i) => {
      c.fillStyle = col;
      c.fillRect(0, Math.round(i * band), SW, Math.ceil(band) + 1);
      // a checkered row where two bands meet
      if (i) for (let x = 0; x < SW; x += 2) c.fillRect(x, Math.round(i * band) - 1, 1, 1), c.fillRect(x + 1, Math.round(i * band) - 3, (x >> 1) % 2, 1);
    });
    const puff = (x, y, w) => {
      c.fillRect(x + 3, y, w - 8, 2);
      c.fillRect(x, y + 2, w, 3);
    };
    if (this.#now.rain) {
      c.fillStyle = dark ? "rgba(24,28,50,.45)" : "rgba(96,112,130,.5)";
      c.fillRect(0, 0, SW, SH);
      c.fillStyle = dark ? "#3a4062" : "#b4c0c6";
      [[-4, 3, 34], [26, 9, 30], [52, 2, 36], [80, 8, 34]].forEach((p) => puff(...p));
    } else if (dark) {
      c.fillStyle = "#f6eccb";
      if (s[0] !== 18 && s[0] !== 5) {
        STARS.forEach(([x, y]) => c.fillRect(x, y, 1, 1));
        c.fillRect(8, 9, 5, 9);
        c.fillRect(6, 11, 9, 5);
        c.fillStyle = bands[0];
        c.fillRect(11, 9, 4, 5);
      }
    } else {
      c.fillStyle = "#fdf8e8";
      [[4, 8, 18], [44, 5, 20], [86, 13, 17]].forEach((p) => puff(...p));
    }
    for (const [x, h, w] of CITY) {
      c.fillStyle = city;
      c.fillRect(x, SH - h - 12, w, h + 12);
      c.fillStyle = dark ? "#f0b45c" : "rgba(255,255,255,.28)";
      for (let y = SH - h - 9; y < SH - 12; y += 4)
        for (let i = x + 2; i < x + w - 2; i += 3) if (hash(i * 131 + y * 17) < (dark ? 0.4 : 0.6)) c.fillRect(i, y, 1, 2);
    }
    for (let i = 0; i < 34; i++) {
      const x = Math.floor(hash(i + 1) * SW), y = SH - 4 - Math.floor(hash(i + 99) * 10), r = 4 + Math.floor(hash(i + 50) * 4);
      c.fillStyle = trees;
      c.fillRect(x - r, y - r + 2, r * 2, 20);
      c.fillRect(x - r + 2, y - r, r * 2 - 4, 4);
      c.fillStyle = "rgba(255,255,220,.12)";
      c.fillRect(x - r + 2, y - r + 1, r, 1);
    }
    return s;
  }

  // ---------------------------------------------------------- all of it

  #draw() {
    const { ctx } = this, { theme, rain, storm, flame, flies, coffee, steam, grown } = this.#now, f = this.#frame;
    const wall = this.#load(`room-${theme}`);
    if (!wall.complete || !this.#art.plants.complete) return;
    ctx.clearRect(0, 0, W, H);
    const dark = this.#outside(theme === "night" ? 22 : new Date().getHours())[4];
    ctx.drawImage(this.#sky, X0, Y0);
    if (storm && f % 90 < 4 && f % 2) {
      ctx.fillStyle = "rgba(255,250,225,.6)";
      ctx.fillRect(X0, Y0, SW, SH);
    }
    if (rain)
      for (let i = 0; i < (storm ? 46 : 30); i++) {
        const len = 3 + (i % 3) * 2, y = Math.floor((hash(i + 7) * 97 + f * (9 + (i % 4) * 2)) % (SH + len)) - len;
        const x = Math.floor(hash(i + 400) * SW), top = Math.max(0, y);
        ctx.fillStyle = i % 3 ? "rgba(214,228,236,.55)" : "rgba(244,249,250,.85)";
        ctx.fillRect(X0 + x, Y0 + top, 1, Math.min(SH, y + len) - top);
      }
    if (flies)
      FLIES.forEach(([x, y], i) => {
        if (hash(i * 31 + (f >> 2)) < 0.45) return;
        ctx.fillStyle = "#f3e98a";
        ctx.fillRect(X0 + x + Math.round(Math.sin((f + i * 9) / 5) * 3), Y0 + y + Math.round(Math.cos((f + i * 5) / 6) * 2), 1 + (i % 2), 1 + (i % 2));
      });
    ctx.drawImage(wall, 0, 0);

    if (dark || storm) this.#light(29, 38), this.#light(115, 46);

    const [pw, ph, stages] = PLANT;
    ctx.drawImage(this.#art.plants, Math.min(grown, stages - 1) * pw, 0, pw, ph, 3, FLOOR - ph, pw, ph);
    this.#glass(118, 130, coffee);
    if (steam && coffee > 0.02) this.#steam(123, 113);
    if (flame) this.#candle(126, 96);
  }

  #light(x, y) {
    const { ctx } = this;
    ctx.fillStyle = "rgba(255,206,112,.13)";
    for (const [w, h] of [[9, 12], [15, 24], [21, 38]]) for (let j = 0; j < h; j++) {
      const r = Math.round(4 + (j / h) * w);
      ctx.fillRect(x - r, y + j, r * 2, 1);
    }
  }

  /** A glass mug standing on `floor`, coffee up to `level`. */
  #glass(x, floor, level) {
    const { ctx } = this, top = floor - 15;
    const box = (c, a, b, w, h) => ((ctx.fillStyle = c), ctx.fillRect(x + a, top + b, w, h));
    const line = "#321d1a";
    box(line, 0, 0, 12, 1), box(line, 0, 14, 12, 1), box(line, 0, 1, 1, 13), box(line, 11, 1, 1, 13);
    box(line, 12, 3, 3, 1), box(line, 12, 10, 3, 1), box(line, 15, 4, 1, 6);
    box("rgba(236,244,240,.5)", 12, 4, 3, 1), box("rgba(236,244,240,.5)", 14, 5, 1, 4), box("rgba(236,244,240,.5)", 12, 9, 3, 1);
    box("rgba(236,244,240,.28)", 1, 1, 10, 13);
    const h = Math.round(level * 11);
    if (h) {
      box("#6b3d28", 1, 13 - h, 10, h);
      box("#8a5436", 2, 13 - h, 2, h);
      box("#f3dcb4", 1, 13 - h, 10, Math.min(2, h));
    }
    box("rgba(255,255,255,.6)", 9, 2, 1, 9);
  }

  #steam(x, y) {
    const { ctx } = this, f = this.#frame >> (this.#now.rain ? 1 : 0);
    for (let i = 0; i < 2; i++)
      for (let k = 0; k < 10; k++) {
        if ((k + f + i * 4) % 7 > 4) continue;
        ctx.fillStyle = `rgba(255,252,244,${0.85 - k * 0.07})`;
        ctx.fillRect(x - 2 + i * 5 + Math.round(Math.sin((k + f) / 2 + i * 2)), y - k, 1, 1);
      }
  }

  #candle(x, floor) {
    const { ctx } = this, f = this.#frame;
    const box = (c, a, b, w, h) => ((ctx.fillStyle = c), ctx.fillRect(x + a, floor + b, w, h));
    box("rgba(255,196,96,.2)", -6, -19, 17, 17);
    box("rgba(255,196,96,.2)", -3, -16, 11, 13);
    box("#321d1a", -1, -8, 7, 8);
    box("#f8eeda", 0, -7, 5, 6);
    box("#dcc3a0", 4, -7, 1, 6);
    box("#f0a04c", 1 + (f % 3 === 0), -13, 3 - (f % 3 === 0), 5);
    box("#fff0b8", 2, -11, 1, 3);
    box("#f0a04c", 2 + (f % 2), -14, 1, 1);
  }
}
