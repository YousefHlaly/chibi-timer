// The cafe nook behind the chibi. The walls, window and ivy are one picture;
// what's alive is drawn here: the sky (it keeps your hours), the lamps, his
// coffee, the plant that grows as you work, and whatever the background
// sounds bring: rain, a night sky, the sea, a brook, wind, a train, a cat.
//
// Like the chibi it has no frame rate: it draws when something changes, and
// only keeps a beat while there's weather, steam or a flame to move.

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
const LEAVES = ["#b9c25a", "#d98f3e", "#7fa650", "#c9693a"];
const TRAIN_S = 15; // seconds from one train to the next
const FLIES = [[8, 58], [21, 49], [13, 41], [88, 52], [98, 44], [101, 61], [30, 60], [80, 62]];

/** Asleep on the sill: white, outlined, ink for the face. Her tail is drawn separately. */
const CAT = [
  ".L......L...........",
  "LBL....LBL..........",
  "LBBLLLLBBL..........",
  "LBBBIIBBBLLLLLLL....",
  "LBBBBBBBBLBBBBBBL...",
  "LBIIBBIIBLBBBBBBBL..",
  "LBBBBBBBBBLBBBBBBBL.",
  "LBBBIIBBBBLBBBBBBBL.",
  ".LBBBBBBBLBBBBBBBBL.",
  ".LBLBBLBBBBBBBBBBBL.",
  "..LLLLLLLLLLLLLLLL..",
];
const CAT_INK = { L: "#1b2542", B: "#ffffff", I: "#1b2542" };
const CAT_AT = [14, 86]; // on the window sill, left of him
const HEART = [".#.#.", "#####", "#####", ".###.", "..#.."];

/** Same scatter every time, for things that shouldn't shimmer. */
const hash = (n) => (Math.imul(n ^ 0x5bd1, 0x27d4eb2d) >>> 12) / 2 ** 20;

export class Room {
  /** `{ theme, rain, storm, flame, night, wind, sea, brook, train, cat, coffee: 0..1, steam, grown }` */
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
    const { steam, flame, night, cat } = this.#now;
    // with nothing moving, look in now and then to see what time it is
    this.timer = setTimeout(() => this.#beat(), this.#quick ? 125 : steam || flame || night || cat ? 280 : 120_000);
  }

  /** Something out there moves fast enough to need the quicker beat. */
  get #quick() {
    const { rain, wind, sea, brook, train } = this.#now;
    return rain || wind || sea || brook || train;
  }

  /** Is this art pixel on the cat? */
  onCat(x, y) {
    return !!this.#now.cat && x >= CAT_AT[0] - 1 && x <= CAT_AT[0] + 21 && y >= CAT_AT[1] - 2 && y <= CAT_AT[1] + 12;
  }
  pet() {
    this.loved = this.#frame + (this.#quick ? 14 : 7);
    this.#draw();
  }

  // ---------------------------------------------------------- outside

  #outside(hour) {
    const s = SKIES.findLast(([from]) => hour >= from);
    const { rain, sea } = this.#now, key = `${s[0]}${rain ? "r" : ""}${sea ? "s" : ""}`;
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
    if (rain) {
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
    if (sea) {
      // the cafe has moved to the coast: open water where the town was
      const [far, near, foam, sand] = dark ? ["#27345f", "#1c2749", "#8fa3cf", "#4b4a5c"] : ["#5fa3b5", "#3f8399", "#e9f6f2", "#e3cfa0"];
      c.fillStyle = far;
      c.fillRect(0, SH - 32, SW, 32);
      c.fillStyle = near;
      c.fillRect(0, SH - 24, SW, 24);
      for (let x = 0; x < SW; x += 2) c.fillRect(x, SH - 25, 1, 1);
      c.fillStyle = foam;
      c.fillRect(0, SH - 33, SW, 1);
      c.fillStyle = sand;
      c.fillRect(0, SH - 6, SW, 6);
      return s;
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

  /** What moves beyond the glass, over the still picture of the sky. */
  #scenery(dark) {
    const { ctx } = this, { wind, sea, brook, train } = this.#now, f = this.#frame;
    // only ever inside the window
    const dot = (col, x, y, w, h) => {
      const a = Math.max(0, Math.round(x)), b = Math.min(SW, Math.round(x) + w), t = Math.max(0, y), e = Math.min(SH, y + h);
      if (b > a && e > t) (ctx.fillStyle = col), ctx.fillRect(X0 + a, Y0 + t, b - a, e - t);
    };
    if (sea) {
      const glint = dark ? "#7f95c9" : "#cfe9e6", foam = dark ? "#b9c6e6" : "#fbfffb";
      for (let i = 0; i < 22; i++) {
        const row = SH - 30 + Math.floor(hash(i + 3) * 20), w = 3 + Math.floor(hash(i + 60) * 4);
        if (Math.sin(f / 9 + i * 2.1) > 0.1) dot(glint, (hash(i + 30) * SW + Math.sin(f / 14 + i) * 3), row, w, 1);
      }
      // a sail going slowly by
      const bx = ((f * 0.05 + 8) % (SW + 24)) - 12, by = SH - 37 + (Math.sin(f / 10) > 0 ? 1 : 0);
      dot(dark ? "#d8d3c4" : "#fffaf0", bx + 1, by, 1, 5), dot(dark ? "#d8d3c4" : "#fffaf0", bx + 2, by + 2, 2, 3), dot("#7a4a32", bx - 1, by + 5, 6, 1);
      // waves run up the sand and drain away
      const up = Math.round(3 + 3 * Math.sin(f / 11));
      for (let x = 0; x < SW; x++) {
        const edge = SH - 2 - up + Math.round(Math.sin(x / 7 + f / 20) * 1.2);
        dot(dark ? "#223058" : "#4b91a5", x, SH - 8, 1, Math.max(0, edge - SH + 8));
        dot(foam, x, edge, 1, 1);
      }
    }
    if (train) {
      // past on its embankment, its windows lit
      const y = SH - 21, beats = TRAIN_S * 8, at = (f % beats) / beats, x = SW + 20 - at * (SW + 190) * 1.25;
      const [body, roof, pane] = dark ? ["#3d4a6b", "#232b45", "#ffd98a"] : ["#a8483c", "#5d2c2c", "#ffeec2"];
      dot(dark ? "#1a2030" : "#7d6a58", 0, y + 9, SW, 2);
      for (let k = 0; k < 5; k++) {
        const cx = x + k * 30;
        dot(roof, cx + 1, y, 26, 1), dot(body, cx, y + 1, 28, 7), dot(roof, cx, y + 6, 28, 1), dot(roof, cx + 28, y + 5, 2, 1);
        for (let w = 0; w < 5; w++) dot(pane, cx + 3 + w * 5, y + 3, 3, 2);
        dot("#1d1a22", cx + 4, y + 8, 4, 1), dot("#1d1a22", cx + 20, y + 8, 4, 1);
      }
    }
    if (brook) {
      const [water, light, bank] = dark ? ["#2c4470", "#7f9bd0", "#22362f"] : ["#5aa7bd", "#d9f3f2", "#557f48"];
      for (let x = 0; x < SW; x++) {
        const top = SH - 9 + Math.round(Math.sin(x / 11) * 1.6);
        dot(bank, x, top - 1, 1, 1), dot(water, x, top, 1, 6), dot(bank, x, top + 6, 1, 9);
      }
      for (let i = 0; i < 20; i++) {
        const x = (hash(i + 11) * SW + f * (0.9 + hash(i + 70) * 0.8)) % SW;
        dot(light, x, SH - 8 + Math.round(Math.sin(x / 11) * 1.6) + (i % 5), 2 + (i % 3), 1);
      }
      for (const x of [9, 88, 101]) dot(dark ? "#4a5068" : "#9a9c94", x, SH - 7, 4, 2), dot(light, x - 1, SH - 5, 6, 1);
    }
    if (wind)
      for (let i = 0; i < 13; i++) {
        const pace = 1.3 + hash(i + 5) * 1.5, x = ((hash(i + 80) * 140 + f * pace) % (SW + 16)) - 8;
        const y = Math.round(hash(i + 40) * (SH - 14) + Math.sin(f / 6 + i * 1.7) * 4 + x * 0.06);
        if (i % 4 === 3) dot(dark ? "rgba(200,212,240,.35)" : "rgba(255,255,255,.65)", x - 6, y, 11, 1);
        else dot(LEAVES[i % 4], x, y, 3, 1), dot(LEAVES[i % 4], x + ((f + i) % 6 < 3 ? 1 : 0), y + ((f + i) % 12 < 6 ? 1 : -1), 2, 1);
      }
  }

  #cat() {
    const { ctx } = this, slow = this.#quick ? 2.2 : 1, t = this.#frame / slow, [x, y] = CAT_AT;
    const breath = Math.sin(t / 2.6) > 0.2 ? 1 : 0;
    const box = (col, a, b, w, h) => ((ctx.fillStyle = col), ctx.fillRect(a, b, w, h));
    // her tail hangs off the sill, and its tip swings
    const tail = Array.from({ length: 13 }, (_, i) => [x + 17 + Math.round(Math.sin(t / 5) * (i / 12) ** 2 * 3), y + 8 + i]);
    for (const [a, b] of tail) box(CAT_INK.L, a - 1, b, 5, 1);
    box(CAT_INK.L, tail.at(-1)[0], tail.at(-1)[1] + 1, 3, 1);
    for (const [a, b] of tail) box(CAT_INK.B, a, b, 3, 1);
    CAT.forEach((row, j) =>
      [...row].forEach((c, i) => {
        // the body rises as she breathes in; the paws stay put
        if (CAT_INK[c]) box(CAT_INK[c], x + i, y + j + (j < 9 && i < 10 ? breath : 0), 1, 1);
      })
    );
    const heart = (hx, hy, col) => HEART.forEach((row, j) => [...row].forEach((c, i) => c === "#" && box(col, hx + i, hy + j, 1, 1)));
    if (this.loved > this.#frame) heart(x + 11, y - 5 - Math.round((this.loved - this.#frame) / slow / -2 + 3), "#e5707e");
    else {
      const z = Math.floor(t / 3) % 5;
      if (z < 4) box("#f6eccb", x + 11 + z, y - 1 - z * 2, 3, 1), box("#f6eccb", x + 12 + z, y - z * 2, 1, 1), box("#f6eccb", x + 11 + z, y + 1 - z * 2, 3, 1);
    }
  }

  // ---------------------------------------------------------- all of it

  #draw() {
    const { ctx } = this, { theme, rain, storm, flame, night, wind, cat, coffee, steam, grown } = this.#now, f = this.#frame;
    const wall = this.#load(`room-${theme}`);
    if (!wall.complete || !this.#art.plants.complete) return;
    ctx.clearRect(0, 0, W, H);
    const dark = this.#outside(theme === "night" || night ? 22 : new Date().getHours())[4];
    ctx.drawImage(this.#sky, X0, Y0);
    this.#scenery(dark);
    if (storm && f % 90 < 4 && f % 2) {
      ctx.fillStyle = "rgba(255,250,225,.6)";
      ctx.fillRect(X0, Y0, SW, SH);
    }
    if (rain)
      for (let i = 0; i < (storm ? 46 : 30); i++) {
        const len = 3 + (i % 3) * 2, y = Math.floor((hash(i + 7) * 97 + f * (9 + (i % 4) * 2)) % (SH + len)) - len;
        const top = Math.max(0, y);
        // the wind drives it sideways
        const x = Math.floor(hash(i + 400) * SW + (wind ? (top / SH) * 22 : 0)) % SW;
        ctx.fillStyle = i % 3 ? "rgba(214,228,236,.55)" : "rgba(244,249,250,.85)";
        ctx.fillRect(X0 + x, Y0 + top, 1, Math.min(SH, y + len) - top);
      }
    if (night)
      FLIES.forEach(([x, y], i) => {
        if (hash(i * 31 + (f >> (this.#quick ? 3 : 2))) < 0.45) return;
        ctx.fillStyle = "#f3e98a";
        ctx.fillRect(X0 + x + Math.round(Math.sin((f + i * 9) / 5) * 3), Y0 + y + Math.round(Math.cos((f + i * 5) / 6) * 2), 1 + (i % 2), 1 + (i % 2));
      });
    ctx.drawImage(wall, 0, 0);

    if (dark || storm) this.#light(29, 38), this.#light(115, 46);

    const [pw, ph, stages] = PLANT;
    ctx.drawImage(this.#art.plants, Math.min(grown, stages - 1) * pw, 0, pw, ph, 3, FLOOR - ph, pw, ph);
    if (cat) this.#cat(); // over the leaves, or a full-grown plant hides her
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
    const { ctx } = this, f = this.#frame >> (this.#quick ? 1 : 0);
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
