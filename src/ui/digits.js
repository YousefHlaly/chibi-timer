// The big LCD numbers, drawn a pixel at a time: 14 x 22, four thick.

const W = 14, H = 22, T = 4, GAP = 3, COLON = 4;
//        top          mid        bottom       up-left    up-right     low-left   low-right
const BAR = { a: [0, 0, W, T], g: [0, 9, W, T], d: [0, H - T, W, T], f: [0, 0, T, 13], b: [W - T, 0, T, 13], e: [0, 9, T, 13], c: [W - T, 9, T, 13] };
const DIGITS = ["abcdef", null, "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];

function glyph(ctx, ch, x, y, k) {
  const box = (a, b, w, h) => ctx.fillRect(x + a * k, y + b * k, w * k, h * k);
  if (ch === ":") return box(0, 5, 4, 4), box(0, 14, 4, 4);
  if (ch === "1") return box(6, 0, T, H), box(3, 2, 3, T);
  const on = DIGITS[ch];
  for (const s of on) box(...BAR[s]);
  // take the points off the outer corners
  const r = k === 1 ? 1 : 2;
  const cut = (a, b) => ctx.clearRect(x + a * k, y + b * k, r * k, r * k);
  if (/a/.test(on)) cut(0, 0), cut(W - r, 0);
  if (/d/.test(on)) cut(0, H - r), cut(W - r, H - r);
}

const width = (s, k) => [...s].reduce((w, c) => w + ((c === ":" ? COLON : W) + GAP) * k, -GAP * k);

/** Writes `text` ("25:00") centred on the canvas, with an optional half-size tail ("7"). */
export function drawDigits(canvas, text, tail = "") {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = getComputedStyle(canvas).color;
  const total = width(text, 1) + (tail ? 4 + width(tail, 0.5) : 0);
  let x = Math.floor((canvas.width - total) / 2);
  const run = (s, y, k) => {
    for (const c of s) {
      glyph(ctx, c, x, y, k);
      x += ((c === ":" ? COLON : W) + GAP) * k;
    }
  };
  run(text, 0, 1);
  x = Math.round(x + 1);
  run(tail, H / 2, 0.5);
}
