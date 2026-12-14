import assert from "node:assert/strict";
import test from "node:test";
import * as T from "../src/ui/timer.js";

const MIN = 60_000;
const cfg = T.DEFAULTS;
const fresh = (mode = "focus") => ({ ...T.initial(cfg), mode });

test("a focus session counts down from the clock, not from ticks", () => {
  const s = T.toggle(fresh(), 1000);
  assert.equal(T.left(s.focus, 1000 + 10 * MIN), 15 * MIN);
  const paused = T.toggle(s, 1000 + 10 * MIN);
  assert.equal(T.left(paused.focus, 99 * MIN), 15 * MIN);
});

test("four rounds lead to a long break and back to round one", () => {
  let s = T.toggle(fresh(), 0), now = 0;
  const seen = [];
  for (let i = 0; i < 8; i++) {
    now = s.focus.endAt;
    const r = T.settle(s, cfg, now);
    s = r.state;
    seen.push(`${s.focus.phase}${s.focus.round}`);
    assert.equal(r.events.length, 1);
    assert.ok(s.focus.running);
  }
  assert.deepEqual(seen, ["short1", "focus2", "short2", "focus3", "short3", "focus4", "long4", "focus1"]);
});

test("without auto-start the next session waits", () => {
  const s = T.settle(T.toggle(fresh(), 0), { ...cfg, auto: false }, 25 * MIN).state;
  assert.equal(s.focus.running, false);
  assert.equal(s.focus.left, 5 * MIN);
});

test("waking the PC hours later finishes one session and stops", () => {
  const { state, events } = T.settle(T.toggle(fresh(), 0), cfg, 600 * MIN);
  assert.equal(events.length, 1);
  assert.equal(state.focus.phase, "short");
  assert.equal(state.focus.running, false);
});

test("reset restarts the session, and again goes back to round one", () => {
  let s = { ...fresh(), focus: { phase: "short", round: 3, running: true, endAt: 2 * MIN, left: 5 * MIN } };
  s = T.reset(s, cfg);
  assert.deepEqual([s.focus.phase, s.focus.round, s.focus.left], ["short", 3, 5 * MIN]);
  assert.deepEqual([T.reset(s, cfg).focus.phase, T.reset(s, cfg).focus.round], ["focus", 1]);
});

test("the timer rings once, and starting it again runs it again", () => {
  let s = T.toggle(T.setTimer(fresh("timer"), 90_000), 0);
  s = T.addTime(s, MIN, 30_000);
  assert.equal(T.left(s.timer, 30_000), 2 * MIN);
  const done = T.settle(s, cfg, 10 * MIN);
  assert.deepEqual(done.events, [{ kind: "timer" }]);
  assert.deepEqual(T.settle(done.state, cfg, 11 * MIN).events, []);
  assert.ok(T.toggle(done.state, 11 * MIN).timer.running);
});

test("a timer set to nothing doesn't start", () => {
  const s = T.setTimer(fresh("timer"), 0);
  assert.equal(T.toggle(s, 0), s);
});

test("the stopwatch adds up across pauses and keeps laps", () => {
  let s = T.toggle(fresh("watch"), 0);
  s = T.lap(s, 3000);
  s = T.toggle(s, 5000);
  s = T.toggle(s, 100_000);
  assert.equal(T.elapsed(s.watch, 101_000), 6000);
  assert.deepEqual(s.watch.laps, [3000]);
});

test("timers run side by side", () => {
  let s = T.toggle(fresh(), 0);
  s = T.toggle({ ...s, mode: "timer" }, 0);
  const { events } = T.settle(s, cfg, 26 * MIN);
  assert.deepEqual(events.map((e) => e.kind), ["timer", "focus"]);
});

test("new lengths apply to a session that hasn't started, not to one that has", () => {
  const longer = { ...cfg, focus: 50 };
  assert.equal(T.retime(fresh(), cfg, longer).focus.left, 50 * MIN);
  const paused = T.toggle(T.toggle(fresh(), 0), MIN);
  assert.equal(T.retime(paused, cfg, longer).focus.left, 24 * MIN);
});

test("times read the way a clock would", () => {
  assert.equal(T.format(25 * MIN), "25:00");
  assert.equal(T.format(24 * MIN + 59_001), "25:00");
  assert.equal(T.format(0), "00:00");
  assert.equal(T.format(65 * MIN), "1:05:00");
  assert.equal(T.format(1999, true), "00:01");
});
