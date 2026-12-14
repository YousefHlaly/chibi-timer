import assert from "node:assert/strict";
import test from "node:test";
import { uncovered } from "../src/spans.js";

test("what's left of a window's top once others are in front of it", () => {
  assert.deepEqual(uncovered(0, 100, []), [[0, 100]]);
  assert.deepEqual(uncovered(0, 100, [[-10, 30]]), [[30, 100]]);
  assert.deepEqual(uncovered(0, 100, [[40, 60]]), [[0, 40], [60, 100]]);
  assert.deepEqual(uncovered(0, 100, [[40, 60], [50, 100]]), [[0, 40]]);
  assert.deepEqual(uncovered(0, 100, [[100, 200]]), [[0, 100]]);
  assert.deepEqual(uncovered(0, 100, [[-5, 105]]), []);
});
