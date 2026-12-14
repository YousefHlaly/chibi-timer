// All the timekeeping, with no clock of its own: every function takes `now`
// (ms), and what's running is stored as timestamps rather than counted ticks.
// So it can't drift, it survives a restart, and the tests can make time up.

export const DEFAULTS = { focus: 25, short: 5, long: 15, rounds: 4, auto: true };
export const MODES = ["focus", "timer", "watch", "clock"];
const MIN = 60_000;
export const MAX_TIMER = 99 * 60 * MIN + 59 * MIN + 59_000;

/** Found this late (the PC was asleep), a finished session doesn't start the next one. */
const STALE_MS = 2 * MIN;

export const initial = (cfg = DEFAULTS) => ({
  mode: "focus",
  // `left` is the truth while paused, `endAt` while running
  focus: { phase: "focus", round: 1, running: false, endAt: 0, left: cfg.focus * MIN },
  timer: { total: 10 * MIN, running: false, endAt: 0, left: 10 * MIN },
  watch: { running: false, startAt: 0, acc: 0, laps: [] },
});

export const phaseLength = (phase, cfg) => cfg[phase] * MIN;

/** ms left on a countdown (`focus` or `timer`), never below 0 */
export const left = (t, now) => Math.max(0, t.running ? t.endAt - now : t.left);
export const elapsed = (w, now) => w.acc + (w.running ? now - w.startAt : 0);

const run = (t, now) => ({ ...t, running: true, endAt: now + t.left });
const hold = (t, now) => ({ ...t, running: false, left: left(t, now) });

export function toggle(s, now) {
  const m = s.mode;
  if (m === "watch") {
    const w = s.watch;
    return { ...s, watch: w.running ? { ...w, running: false, acc: elapsed(w, now) } : { ...w, running: true, startAt: now } };
  }
  if (m === "clock") return s;
  let t = s[m];
  if (t.running) return { ...s, [m]: hold(t, now) };
  // starting a timer that has run out runs it again
  if (m === "timer" && t.left <= 0) t = { ...t, left: t.total };
  return t.left > 0 ? { ...s, [m]: run(t, now) } : s;
}

export function reset(s, cfg) {
  if (s.mode === "watch") return { ...s, watch: initial(cfg).watch };
  if (s.mode === "timer") return { ...s, timer: { ...s.timer, running: false, left: s.timer.total } };
  if (s.mode === "focus") {
    const f = s.focus;
    const full = phaseLength(f.phase, cfg);
    // already at the top of this one: go back to the very first round
    if (!f.running && f.left === full) return { ...s, focus: initial(cfg).focus };
    return { ...s, focus: { ...f, running: false, left: full } };
  }
  return s;
}

function nextPhase(f, cfg) {
  if (f.phase === "focus") return { phase: f.round >= cfg.rounds ? "long" : "short", round: f.round };
  return { phase: "focus", round: f.phase === "long" ? 1 : f.round + 1 };
}

function advance(f, cfg, now, start) {
  const n = { ...nextPhase(f, cfg), running: false, endAt: 0 };
  n.left = phaseLength(n.phase, cfg);
  return start ? run(n, now) : n;
}

/** Skips to the next session; it keeps running if this one was. */
export const skip = (s, cfg, now) => ({ ...s, focus: advance(s.focus, cfg, now, s.focus.running) });

export function lap(s, now) {
  const w = s.watch;
  return w.running ? { ...s, watch: { ...w, laps: [...w.laps, elapsed(w, now)].slice(-99) } } : s;
}

/** Adds (or takes) time on the countdown timer, running or not. */
export function addTime(s, ms, now) {
  const t = s.timer;
  const l = Math.max(t.running ? 1000 : 0, Math.min(MAX_TIMER, left(t, now) + ms));
  if (t.running) return { ...s, timer: { ...t, endAt: now + l, total: Math.max(t.total, l) } };
  return { ...s, timer: { ...t, total: l, left: l } };
}

export function setTimer(s, ms) {
  const total = Math.max(0, Math.min(MAX_TIMER, ms));
  return { ...s, timer: { total, left: total, running: false, endAt: 0 } };
}

/** New session lengths apply at once to a session that hasn't started. */
export function retime(s, old, cfg) {
  const f = s.focus;
  const untouched = !f.running && f.left === phaseLength(f.phase, old);
  return {
    ...s,
    focus: { ...f, round: Math.min(f.round, cfg.rounds), left: untouched ? phaseLength(f.phase, cfg) : f.left },
  };
}

/**
 * Finishes whatever has run out. Returns the new state and what happened:
 * `{ kind: "timer" }`, or `{ kind: "focus", ended, next, minutes }`.
 */
export function settle(s, cfg, now) {
  const events = [];
  let out = s;
  if (s.timer.running && now >= s.timer.endAt) {
    out = { ...out, timer: { ...s.timer, running: false, left: 0 } };
    events.push({ kind: "timer" });
  }
  const f = s.focus;
  if (f.running && now >= f.endAt) {
    const focus = advance(f, cfg, now, cfg.auto && now - f.endAt < STALE_MS);
    out = { ...out, focus };
    events.push({ kind: "focus", ended: f.phase, next: focus.phase, minutes: cfg[f.phase] });
  }
  return { state: out, events };
}

/** "25:00", or "1:05:00" from an hour up. Countdowns round up, so they end on 0:00. */
export function format(ms, up = false) {
  const s = up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  const two = (n) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}
