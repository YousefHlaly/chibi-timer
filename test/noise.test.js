import assert from "node:assert/strict";
import test from "node:test";
import { loudness, NAMES, RATE, render } from "../src/ui/noise.js";

for (const name of NAMES)
  test(`${name} is a clean, level, seamless loop`, () => {
    const [l, r] = render(name);
    assert.equal(l.length, r.length);
    assert.ok(l.length > 10 * RATE);
    assert.ok([l, r].every((c) => c.every((v) => Math.abs(v) < 0.9)), "clips, or isn't a number");
    assert.ok(Math.abs(loudness([l, r]) + 27) < 0.5, "louder or quieter than the rest");
    // the step over the seam is no bigger than the steps inside the loop
    let biggest = 0;
    for (let i = 1; i < l.length; i++) biggest = Math.max(biggest, Math.abs(l[i] - l[i - 1]));
    assert.ok(Math.abs(l[0] - l.at(-1)) <= biggest, "clicks at the seam");
  });
