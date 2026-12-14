// The pixel cat's art and motion: state + time → pose → pixels. Pure, with no
// DOM. Brought over from the portfolio, where it was ported from "K the pixel cat" by Theodore Samuel M. Navarro
// (https://github.com/Tways-study/k-the-pixel-cat), MIT licensed: see
// pixel-cat.LICENSE.txt beside this file.

export const W = 61;
export const H = 68;
export const OX = 10; // where cat-space (0,0) sits inside the canvas
export const OY = 22;
export const MX = W - 1; // flip axis: mirrored pixel = MX - x
export const HEAD_CX = 12; // the head's centre column
const GROUND = 29; // cat-space row of the feet's bottom pixel
export const BODY = 1;
export const INK = 2;
export const LINE = 3;
export const ACCENT = 1;
const LIGHT = 2;
const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => clamp(v, 0, 1);
const bez = (a, b, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
const BURST = [".#...#", ".#..#.", ".#.#..", "......", "...###"];
const SPRITES = {
  question: [".####.", "##..##", "....##", "...##.", "..##..", "..##..", "......", "..##..", "..##.."],
  heart: [".###.###.", "#########", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."],
  zSmall: ["####", "..#.", ".#..", "####"],
  zBig: ["#####", "...#.", "..#..", ".#...", "#####"],
  anger: [".#.#.", "##.##", ".....", "##.##", ".#.#."],
  burst: BURST,
  burstL: BURST.map((r) => [...r].reverse().join("")),
  spiral: [".###.", "#...#", "#.#.#", "#..#.", ".##.."],
  dot1: ["##", "##"],
  dot2: ["###", "###", "###"],
  bubble: ["..###..", "#######", "#######", "#######", "..###.."],
  motion: [".#", "#.", "#.", ".#"],
  dash: ["####"],
  note: ["..##.", "..#.#", "..#..", "..#..", "###..", "###.."],
};
const FX_COLOR = { burst: ACCENT, burstL: ACCENT, spiral: ACCENT, motion: ACCENT, dash: ACCENT, note: ACCENT };
/** Jump phases in ms: crouch → flight → landing squash. */
export const JUMP = { A: 200, F: 520, L: 170 };
/** Timed states return to idle after this many ms. */
export const DUR = {
  curious: 1800,
  surprised: 800,
  happy: 1500,
  excited: 1500,
  thinking: 3600,
  angry: 2200,
  waving: 1900,
  jumping: JUMP.A + JUMP.F + JUMP.L,
  landing: 200,
  lookaround: 2400,
  rolling: 2200,
  stretching: 2400,
  eating: 1530,
};
/** Logical px travelled per full leg cycle, which keeps stance feet from sliding. */
export const STRIDE = { walk: 5.6, trot: 12, gallop: 17 };
const EYES = {
  open: [12, ["####", "####", "####", "####"]],
  blink: [12, ["....", "....", "####", "...."]],
  happy: [12, ["....", ".##.", "#..#", "...."]],
  excited: [11, ["#...", ".#..", "..#.", ".#..", "#..."]],
  surprised: [11, ["####", "####", "####", "####", "####"]],
  angry: [12, ["##..", "####", "####", "####"]],
  sad: [13, ["..##", "####", "####"]],
  sleep: [14, ["#..#", ".##."]],
};
function legCycle(u, A, duty, Hh, amp) {
  let o;
  let l = 0;
  if (u < duty)
    o = lerp(-A, A, u / duty);
  else {
    const s = (u - duty) / (1 - duty);
    o = lerp(A, -A, s);
    l = Math.sin(Math.PI * s) * Hh;
  }
  return { o: Math.round(o * amp), l: Math.round(l * amp) };
}
const GAITS = {
  walk: { A: 2, duty: 0.72, H: 2, ph: [0.25, 0.75, 0, 0.5] },
  trot: { A: 3, duty: 0.5, H: 3, ph: [0, 0.5, 0.5, 0] },
};
function gallopPose(p, s, fo, fl, ho, hl) {
  p.pose = "gallop";
  p.s = s;
  p.legs = [
    { o: fo, l: fl },
    { o: fo + 2, l: Math.max(0, fl - 1) },
    { o: ho, l: hl },
    { o: ho - 2, l: hl },
  ];
}
function airPose(p, tau) {
  let s, fo, fl, ho, hl;
  if (tau < 0.5) {
    const k = tau * 2;
    s = lerp(1, 0.15, k);
    fo = -Math.round(lerp(6, 1, k));
    fl = 1;
    ho = Math.round(lerp(6, -3, k));
    hl = 2;
  }
  else {
    const k = (tau - 0.5) * 2;
    s = lerp(0.15, 0.75, k);
    fo = -Math.round(lerp(1, 5, k));
    fl = Math.round(lerp(2, 0, k));
    ho = Math.round(lerp(-3, -1, k));
    hl = Math.round(lerp(2, 0, k));
  }
  gallopPose(p, s, fo, fl, ho, hl);
  p.hx = -Math.round(s * 2);
  p.tail.lift = 0.5;
  p.tail.reach = 0.8;
  p.shx = 14 + Math.round(s * 3);
}
export function poseFor(state, e, t, c) {
  const rm = c.reduced;
  const osc = (f, a = 1) => (rm ? 0 : Math.sin(t * f) * a);
  const beat = (ms) => Math.floor(e / ms);
  const p = {
    pose: "stand",
    dx: 0,
    dy: 0,
    hx: 0,
    hy: 0,
    eyes: "open",
    lx: c.lookX,
    ly: c.lookY,
    mouth: null,
    legs: [0, 1, 2, 3].map(() => ({ o: 0, l: 0 })),
    wave: null,
    s: 0,
    bow: 0,
    k: t,
    tail: { lift: 1, sway: osc(2.2, 0.9) + (rm ? 0 : c.flick * 2.6 * Math.sin(t * 28)), puff: false, reach: 1, floor: 30 },
    fx: [],
    shear: 0,
    vflip: false,
    shadow: 1,
    shx: 14,
    ear: c.ear,
  };
  if (!rm && Math.sin(t * 2.4) > 0.55)
    p.hy = 1; // breathing
  const crouch = (d) => {
    for (const L of p.legs)
      L.l = d;
    p.dy += d;
  };
  switch (state) {
    case "curious":
      p.shear = -0.17;
      p.ly = -1;
      p.fx.push(["question", 26, -4 - (beat(300) % 2)]);
      break;
    case "surprised":
      p.eyes = "surprised";
      p.mouth = "o";
      p.tail.puff = true;
      p.tail.sway = 0;
      p.dy = e < 180 && !rm ? -2 : 0;
      p.fx.push(["burst", 26, -1]);
      break;
    case "happy":
      p.eyes = "happy";
      p.mouth = "dot";
      p.tail.sway = osc(9, 1.2);
      if (e < 1300)
        p.fx.push(["heart", 26, -Math.min(5, beat(220))]);
      break;
    case "excited": {
      const up = beat(110) % 2;
      p.eyes = "excited";
      p.mouth = "o";
      p.tail.sway = osc(14, 1.4);
      p.dy = rm ? 0 : -up * 2;
      if (up)
        for (const L of p.legs)
          L.l = 2;
      p.fx.push(["burst", 26, -1], ["burstL", -7, -1]);
      break;
    }
    case "thinking":
      p.pose = "sit";
      p.hy += 1;
      p.lx = 1;
      p.ly = -1;
      p.tail.lift = 0.25;
      p.tail.sway = osc(1.2, 0.6);
      if (e > 300)
        p.fx.push(["dot1", 26, 6]);
      if (e > 650)
        p.fx.push(["dot2", 28, 2]);
      if (e > 1000)
        p.fx.push(["bubble", 30, -5]);
      break;
    case "sad":
      p.pose = "sit";
      p.hy = 2;
      p.eyes = "sad";
      p.tail.lift = 0;
      p.tail.sway = 0;
      p.fx.push(["spiral", 21, -6 + (beat(500) % 2)]);
      break;
    case "angry":
      p.eyes = "angry";
      p.tail.puff = true;
      p.tail.sway = osc(16, 0.8);
      if (!rm && e < 500)
        p.dx = beat(60) % 2 ? 1 : -1;
      if (beat(260) % 2 === 0)
        p.fx.push(["anger", 23, -5]);
      break;
    case "sleeping": {
      const z = rm ? 0 : Math.floor(t * 1.4) % 3;
      p.pose = "loaf";
      p.eyes = "sleep";
      p.hy = 8 + (rm ? 0 : Math.sin(t * 1.6) > 0 ? 0 : 1);
      p.tail.lift = 0.3;
      p.tail.reach = 0.4;
      p.tail.sway = osc(0.8, 0.4);
      p.shx = 18;
      p.fx.push(["zSmall", 26, 5 - z]);
      if (z > 0)
        p.fx.push(["zBig", 30, 0 - z]);
      break;
    }
    case "waving":
      p.mouth = "dot";
      p.wave = beat(140) % 2;
      p.fx.push(["motion", -7, 19 - p.wave]);
      break;
    case "lookaround":
      p.lx = e < 800 ? -1 : e < 1600 ? 1 : 0;
      p.ly = 0;
      p.hx = p.lx;
      break;
    case "walking":
    case "running": {
      const u = c.phase % 1;
      p.lx = -1;
      p.ly = 0;
      p.hy = 0;
      if (c.gait === "gallop") {
        const e1 = Math.sin(TAU * u);
        const s = clamp01(0.5 + 0.7 * e1);
        gallopPose(p, s, -Math.round(lerp(-1, 6, s)), Math.round(1.5 * s), Math.round(lerp(-4, 6, s)), Math.round(2.5 * s));
        p.dy = -Math.round(Math.max(0, e1) * 3);
        p.hx = -Math.round(s * 2);
        p.hy = Math.round(1 - s);
        p.tail.lift = 0.35;
        p.tail.sway = Math.sin(TAU * u * 2) * 1.6;
        p.shadow = 1 - -p.dy / 8;
        p.shx = 14 + Math.round(s * 3);
        for (let k = 0; k < 3; k++)
          p.fx.push(["dash", 36 + ((c.phase * 14 + k * 4) % 8), 17 + k * 4]);
      }
      else {
        const g = GAITS[c.gait];
        const amp = c.gait === "walk" ? clamp01(c.speed / 10) : clamp01(c.speed / 22);
        p.legs = g.ph.map((o) => legCycle((u + o) % 1, g.A, g.duty, g.H, amp));
        p.dy = -Math.round(Math.abs(Math.sin(TAU * u)) * (c.gait === "walk" ? 0.7 : 1.4) * amp);
        p.hx = -Math.round(amp);
        p.tail.lift = c.gait === "walk" ? 0.8 : 0.6;
        p.tail.sway = Math.sin(TAU * u) * 1.5 * amp + osc(2.2, 0.9) * (1 - amp);
      }
      break;
    }
    case "jumping": {
      const { A, F, L } = JUMP;
      p.lx = -1;
      if (e < A) {
        crouch(Math.round(lerp(0, 2, e / A)));
        p.tail.sway = osc(18, 1.2);
      }
      else if (e < A + F) {
        const tau = (e - A) / F;
        const h = rm ? 0 : Math.round(c.jumpH * 4 * tau * (1 - tau));
        airPose(p, tau);
        p.dy = -h;
        p.shadow = 1 - h / (c.jumpH + 4);
      }
      else
        crouch((e - A - F) / L < 0.5 ? 2 : 1);
      break;
    }
    case "leaping":
      airPose(p, clamp01(0.5 - c.vy / 2));
      p.shadow = 0;
      p.lx = -1;
      break;
    case "pouncing":
      crouch(2);
      p.hy = 1;
      p.lx = -1;
      p.legs[2].o = Math.round(Math.sin(e / 45));
      p.legs[3].o = -Math.round(Math.sin(e / 45));
      p.dx = e > 250 && beat(70) % 2 ? 1 : 0;
      p.tail.lift = 0.2;
      p.tail.sway = Math.sin(e / 60) * 3;
      break;
    case "rolling":
      p.eyes = "happy";
      p.tail.lift = 0.3;
      p.tail.reach = 0.4;
      p.tail.sway = osc(3, 0.8);
      p.shx = 18;
      if (e < 260) {
        p.pose = "loaf";
        p.hy = Math.round(lerp(1, 8, e / 260));
        p.eyes = "open";
      }
      else if (e < 560) {
        p.pose = "side";
        p.hy = 8;
        p.shear = 0.18;
      }
      else if (e < 1560) {
        p.pose = "back";
        p.vflip = true;
        p.hy = 8;
        p.mouth = "dot";
      }
      else if (e < 1860) {
        p.pose = "side";
        p.hy = 8;
        p.shear = 0.18;
      }
      else {
        p.pose = "loaf";
        p.hy = Math.round(lerp(8, 1, clamp01((e - 1860) / 340)));
        p.eyes = "open";
      }
      break;
    case "stretching": {
      const k = e < 350 ? e / 350 : e < 1900 ? 1 : clamp01(1 - (e - 1900) / 500);
      p.bow = k;
      p.hy = Math.round(6 * k);
      p.hx = -Math.round(2 * k);
      p.eyes = k > 0.5 ? "happy" : "open";
      p.mouth = k > 0.9 && e < 1700 ? "yawn" : null;
      p.legs[0].o = -Math.round(5 * k);
      p.legs[1].o = -Math.round(4 * k);
      p.tail.sway = osc(5, 1.2) * k;
      break;
    }
    case "dragging":
    case "falling":
      p.legs.forEach((L, i) => {
        L.l = -2;
        L.o = [-1, 0, 0, 1][i];
      });
      p.eyes = "surprised";
      p.mouth = "o";
      p.shadow = 0;
      p.tail.lift = 0.1;
      p.tail.sway = osc(10, 1.5);
      p.fx.push(["burst", 26, -1]);
      break;
    case "landing":
      crouch(e < 100 ? 2 : 1);
      break;
    case "dancing": {
      // an eight-count routine, one move per beat of the music: sway left,
      // paw pump, sway right, hop, play-bow shimmy twice, kick, and a big hop
      // the engine spins her round in, so each eight faces the other way
      const n = c.beatN % 8;
      const u = c.beatU;
      const hop = n === 3 || n === 7;
      const lift = hop ? (n === 7 ? 5 : 3) : 1 + Math.round(c.level * 2);
      p.eyes = n === 6 || n === 7 ? "excited" : "happy";
      p.mouth = n >= 6 ? "o" : "dot";
      p.tail.lift = 1;
      p.tail.sway = (n % 2 ? 1.8 : -1.8) * (1 - u) + osc(16, 0.5);
      if (rm)
        break;
      if (u < 0.14)
        crouch(1); // the hit
      else
        p.dy -= Math.round(lift * Math.sin(Math.PI * clamp01((u - 0.14) / 0.62)));
      if (hop && u >= 0.14 && u < 0.76)
        for (const L of p.legs)
          L.l = 2;
      switch (n) {
        case 0:
          p.shear = -0.16;
          p.wave = 1;
          break;
        case 1:
          p.hy += u < 0.4 ? 1 : 0;
          p.hx = -1;
          p.wave = u < 0.5 ? 1 : 0;
          break;
        case 2:
          p.shear = 0.16;
          p.wave = 0;
          break;
        case 4:
        case 5:
          p.bow = 0.75;
          p.hy = 5;
          p.dx = Math.floor(u * 4) % 2 ? 1 : -1;
          p.tail.sway = Math.sin(e / 40) * 2.2;
          break;
        case 6:
          p.legs[0].o = -3;
          p.legs[3].o = 3;
          p.fx.push(["burst", 26, -1], ["burstL", -7, -1]);
          break;
      }
      if (p.dy < 0)
        p.shadow = 1 + p.dy / 8;
      // notes float up off each beat, a second one when the bass is heavy
      const rise = Math.floor(u * 6);
      p.fx.push(["note", n % 2 ? 28 : -9, 1 - rise]);
      if (c.level > 0.5)
        p.fx.push(["note", n % 2 ? -7 : 30, 9 - rise]);
      break;
    }
    case "eating": {
      const chew = beat(170) % 2;
      p.hy = rm ? 6 : 6 + chew;
      p.eyes = "happy";
      p.mouth = chew ? "o" : "dot";
      p.legs[0].l = 1;
      p.legs[1].l = 1;
      p.tail.sway = osc(7, 1.2);
      break;
    }
  }
  if (c.blink && p.eyes === "open")
    p.eyes = "blink";
  return p;
}
/** Pose → cell grids. `cat` gets BODY/INK/LINE codes, `fx` gets effect codes. */
export function rasterize(p, cat, fx, flip) {
  cat.fill(0);
  fx.fill(0);
  const put = (x, y, v) => {
    const X = OX + x + p.dx;
    const Y = OY + y + p.dy;
    if (X < 0 || Y < 0 || X >= W || Y >= H)
      return;
    const i = Y * W + X;
    if (v === INK) {
      if (cat[i] === BODY)
        cat[i] = INK; // ink never leaks outside the body
    }
    else
      cat[i] = v;
  };
  const rect = (x0, y0, x1, y1, v = BODY) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        put(x, y, v);
  };
  const sh = (y) => (p.shear ? Math.round((11 - y) * p.shear) : 0);
  const fy = (y) => (p.vflip ? 21 - y : y);
  const head = (x0, y0, x1, y1, v = BODY) => {
    for (let y = y0; y <= y1; y++)
      rect(x0 + p.hx + sh(y), fy(y) + p.hy, x1 + p.hx + sh(y), fy(y) + p.hy, v);
  };
  const ink = (x, y) => put(x + p.hx + sh(y), fy(y) + p.hy, INK);
  const sym = (x0, y, x1, skipLeft = false) => {
    head(24 - x1, y, 24 - x0, y);
    if (!skipLeft)
      head(x0, y, x1, y);
  };
  const leg = (x0, o, l, top = 25, w = 3) => {
    const foot = GROUND - l;
    const span = Math.max(1, foot - top);
    for (let y = top + 1; y <= foot; y++) {
      const sx = x0 + Math.round((o * (y - top)) / span);
      rect(sx, y, sx + w - 1, y);
    }
  };
  // body
  let base = [21, 24]; // where the tail attaches
  switch (p.pose) {
    case "loaf":
      rect(13, 20, 31, 20);
      rect(11, 21, 33, 21);
      rect(10, 22, 34, 29);
      put(34, 29, 0);
      base = [34, 25];
      break;
    case "side":
      rect(13, 20, 31, 20);
      rect(11, 21, 33, 21);
      rect(10, 22, 34, 29);
      put(34, 29, 0);
      rect(-5, 27, 0, 29);
      rect(34, 22, 40, 24);
      rect(33, 26, 39, 28);
      base = [35, 27];
      break;
    case "back":
      rect(25, 24, 38, 24);
      rect(22, 25, 41, 29);
      put(22, 29, 0);
      put(41, 29, 0);
      [27, 31, 36, 40].forEach((x0, i) => {
        const w = Math.round(1.2 * Math.sin(p.k * 9 + i * 1.7));
        const len = [6, 8, 7, 9][i];
        rect(x0 + w, 24 - len, x0 + w + 1, 24);
        rect(x0 + w - 1, 22 - len, x0 + w + 2, 24 - len);
      });
      base = [41, 28];
      break;
    case "sit":
      rect(7, 21, 17, 25);
      rect(7, 26, 9, 29);
      rect(12, 26, 14, 29);
      rect(14, 23, 22, 29);
      put(22, 23, 0);
      put(22, 29, 0);
      base = [22, 27];
      break;
    case "gallop": {
      const s = p.s;
      const xr = 20 + Math.round(s * 7);
      const arch = 1 - s;
      for (let x = 7; x <= xr; x++) {
        const t = (x - 7) / (xr - 7);
        rect(x, 22 - Math.round(arch * 2 * Math.sin(Math.PI * t)), x, 26 + (s < 0.4 ? 1 : 0));
      }
      const hs = Math.round(s * 6);
      [7, 11, 15 + hs, 19 + hs].forEach((x0, i) => leg(x0, p.legs[i].o, p.legs[i].l));
      base = [xr, 23];
      break;
    }
    default: {
      const k = p.bow;
      const xr = 21 + Math.round(4 * k);
      for (let x = 7; x <= xr; x++) {
        const t = (x - 7) / Math.max(1, xr - 7);
        rect(x, Math.round(lerp(21 + 5 * k, 21 - 3 * k, t)), x, Math.round(26 - 4 * k * t));
      }
      [7, 11, 15, 19].forEach((x0, i) => {
        if (p.wave !== null && i === 0)
          return;
        const hind = i >= 2;
        const hip = x0 + (hind ? Math.round(4 * k) : 0);
        const top = hind ? Math.round(26 - 4 * k * ((hip - 7) / Math.max(1, xr - 7))) - 1 : 25;
        leg(hip, p.legs[i].o, p.legs[i].l, top);
      });
      if (p.wave !== null) {
        rect(-1, 22 - p.wave, 3, 26 - p.wave);
        rect(4, 24, 6, 26);
        put(-1, 22 - p.wave, 0);
        put(-1, 26 - p.wave, 0);
      }
      base = [xr, Math.round(lerp(24, 19, k))];
    }
  }
  // head, ears, whiskers
  [
    [0, 5, 8],
    [1, 4, 8],
    [2, 3, 8],
    [3, 2, 8],
  ].forEach(([y, a, b]) => sym(a, y, b, p.ear > 0 && y === 0));
  head(1, 4, 23, 4);
  for (let y = 5; y <= 19; y++)
    head(0, y, 24, y);
  head(1, 20, 23, 20);
  head(3, 21, 21, 21);
  for (const y of [14, 16, 18]) {
    head(-4, y, -1, y);
    head(25, y, 28, y);
  }
  // tail: a quadratic Bézier stamped with blocks
  const { lift, sway, puff, reach, floor } = p.tail;
  const d = Math.max(0, -lift);
  const up = Math.max(0, lift);
  const c1 = [base[0] + lerp(lerp(6, 10, up), 5, d) * reach + sway, base[1] + lerp(lerp(3, 1, up), 2, d)];
  const c2 = [base[0] + lerp(lerp(8, 9, up), 3, d) * reach + sway * 2.2, base[1] + lerp(lerp(3, -11, up), 11, d)];
  for (let i = 0; i <= 24; i++) {
    const k = i / 24;
    const x = Math.round(bez(base[0], c1[0], c2[0], k));
    const s = puff ? (k > 0.82 ? 3 : 4) : k > 0.82 ? 2 : 3;
    const y = Math.min(floor - s, Math.round(bez(base[1], c1[1], c2[1], k)));
    rect(x, y, x + s - 1, y + s - 1);
  }
  // outline: any empty cell touching the body
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (cat[i])
        continue;
      outer: for (let oy = -1; oy <= 1; oy++)
        for (let ox = -1; ox <= 1; ox++) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && cat[ny * W + nx] === BODY) {
            cat[i] = LINE;
            break outer;
          }
        }
    }
  // ink: forehead ticks, whisker roots, eyes, mouth
  for (const x of [10, 12, 14]) {
    ink(x, 4);
    ink(x, 5);
  }
  for (const y of [14, 16, 18])
    for (let x = 0; x <= 2; x++) {
      ink(x, y);
      ink(24 - x, y);
    }
  const [ey, pattern] = EYES[p.eyes];
  const gx = p.eyes === "open" ? p.lx : 0;
  const gy = p.eyes === "open" ? p.ly : 0;
  pattern.forEach((row, r) => [...row].forEach((ch, col) => {
    if (ch !== "#")
      return;
    ink(4 + col + gx, ey + r + gy);
    ink(20 - col + gx, ey + r + gy);
  }));
  if (p.mouth === "dot") {
    ink(11, 17);
    ink(13, 17);
    ink(12, 18);
  }
  else if (p.mouth === "o") {
    for (let y = 17; y <= 18; y++)
      for (let x = 11; x <= 13; x++)
        ink(x, y);
  }
  else if (p.mouth === "yawn") {
    for (let y = 16; y <= 19; y++)
      for (let x = 10; x <= 14; x++)
        if (!((y === 16 || y === 19) && (x === 10 || x === 14)))
          ink(x, y);
  }
  // effects: drawn unflipped, so a "?" never reads backwards
  for (const [name, x, y] of p.fx) {
    const rows = SPRITES[name];
    const w = rows[0].length;
    const X0 = flip ? W - (OX + x) - w : OX + x;
    const Y0 = OY + y + p.dy;
    rows.forEach((row, ry) => [...row].forEach((ch, rx) => {
      const X = Math.floor(X0 + rx);
      const Yy = Y0 + ry;
      if (ch === "#" && X >= 0 && Yy >= 0 && X < W && Yy < H)
        fx[Yy * W + X] = FX_COLOR[name] || LIGHT;
    }));
  }
}
