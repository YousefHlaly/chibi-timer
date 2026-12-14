// Ties it together: the timers, the chibi, the sounds, the music and the panel.

import { Chibi, H as STAGE_H, W as STAGE_W } from "./chibi.js";
import { Room } from "./room.js";
import { drawDigits } from "./digits.js";
import { icon, newIcon } from "./icons.js";
import { nameOf, parseLink } from "./links.js";
import { Mixer } from "./mixer.js";
import { Music, STATIONS } from "./music.js";
import * as play from "./sfx.js";
import { load, save } from "./store.js";
import * as T from "./timer.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const desk = window.desktop;

/** how wide the mini chibi's canvas is, in art pixels of the rest */
let miniHim = 72;
function setUnit(u) {
  root.style.fontSize = `${u}px`;
  // about half size, but always a whole number of screen pixels to one of his
  const k = Math.max(1, Math.round((u * devicePixelRatio) / 2)) / devicePixelRatio;
  miniHim = (144 * k) / u;
  root.style.setProperty("--him", `${miniHim}rem`);
}
setUnit(Number(new URLSearchParams(location.search).get("u")) || 2);

const data = load({
  cfg: T.DEFAULTS, timers: null, skin: "ink", room: "cafe", view: "full", sfxVolume: 0.5, catVolume: 0.5, drawer: null,
  mix: {}, noiseVolume: 0.7, tracks: STATIONS, musicVolume: 0.6, stats: null, met: false,
});
data.cfg = { ...T.DEFAULTS, ...data.cfg };
let timers = data.timers ?? T.initial(data.cfg);
/** the timer whose end nobody has answered yet: its zeros blink */
let rung = false;

const keep = () => save({ ...data, timers });

// ---------------------------------------------------------------- the chibi

const chibi = new Chibi($("chibi"));
const room = new Room($("room"));
const NAP_AFTER = 5 * 60_000;
let lastTouch = Date.now();
let napTimer;

const focusing = () => timers.focus.running && timers.focus.phase === "focus";
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function mood() {
  const f = timers.focus;
  const on = (name) => mixer.active && name in mixer.mix;
  room.update({
    theme: data.room, rain: on("rain") || on("storm"), storm: on("storm"), flame: on("fire"), night: on("night"),
    wind: on("wind"), sea: on("ocean"), brook: on("stream"), train: on("train"), cat: on("purr"), grown: today().sessions,
  });
  chibi.notes = music.playing;
  tellCat();
  if (focusing()) chibi.base = "work";
  else if (f.running) chibi.base = f.phase === "long" ? "sleep-cat" : "sip";
  else if (timers.timer.running || timers.watch.running) chibi.base = "work";
  else if (music.playing) chibi.base = "headphones-sit";
  else {
    const idle = Date.now() - lastTouch;
    chibi.base = idle >= NAP_AFTER ? "nap-pillow" : "idle";
    clearTimeout(napTimer);
    if (idle < NAP_AFTER) napTimer = setTimeout(mood, NAP_AFTER - idle + 50);
  }
  chibi.wake();
}

/** The cat keeps quiet while he's focusing, and likes his music. */
const tellCat = () => desk.catMood({ focus: focusing(), music: music.playing, volume: data.catVolume });

/** The one asleep on the sill: a click lets her out onto the desktop. */
async function sillCat() {
  room.pet();
  play.aww();
  if ((await desk.settings()).cat) return;
  say("Sukar wants to play!", { ms: 1800 });
  await desk.set("cat", true);
  void buildSettings();
}

function touched() {
  const napping = Date.now() - lastTouch >= NAP_AFTER;
  lastTouch = Date.now();
  if (napping) mood();
}

let typing, hush;
/** He says something, a letter at a time; with a voice only if you started it. */
function say(text, { voice = false, ms = 3200 } = {}) {
  const el = $("say");
  clearInterval(typing);
  clearTimeout(hush);
  el.hidden = false;
  // the full line sits there unseen, so the bubble doesn't grow as he talks
  const said = document.createElement("span"), rest = document.createElement("span");
  rest.style.opacity = 0;
  rest.textContent = text;
  el.replaceChildren(said, rest);
  let at = 0;
  typing = setInterval(() => {
    at++;
    said.textContent = text.slice(0, at);
    rest.textContent = text.slice(at);
    if (voice && at % 3 === 1 && /\w/.test(text[at - 1])) play.talk(text.charCodeAt(at - 1));
    if (at >= text.length) clearInterval(typing);
  }, 28);
  hush = setTimeout(() => (el.hidden = true), ms + text.length * 28);
}

const POKES = [
  ["wave", "Hey!"],
  ["peace", "You've got this."],
  ["cat-hug", "The cat says hi."],
  ["cheer", "Let's go!"],
  ["wonder", "Hmm? What's up?"],
  ["blush", "That tickles!"],
];
const BUSY = [
  ["peace", "Almost there. Keep going!"],
  ["grumpy", "Shh. We're focusing."],
  ["wonder", "Back to work?"],
  ["cheer", "You're doing great!"],
];
let pokes = [], lastPoke = null, sulking = 0;

function poke() {
  const now = Date.now();
  if (now < sulking) return chibi.hop();
  pokes = [...pokes.filter((t) => now - t < 2500), now];
  if (pokes.length >= 5) {
    pokes = [];
    sulking = now + 2600;
    chibi.react("grumpy", 2600);
    play.grump();
    return say("Okay, okay! Stop poking me.", { voice: true });
  }
  const [pose, line] = (lastPoke = pick((focusing() ? BUSY : POKES).filter((p) => p !== lastPoke)));
  chibi.react(pose);
  play.pop();
  say(line, { voice: true, ms: 1800 });
}

function petted() {
  chibi.react("blush", 2400);
  chibi.burst("heart", 5);
  play.aww();
}

// ---------------------------------------------------------------- time

let ticker;

function tick() {
  clearTimeout(ticker);
  const now = Date.now();
  const { state, events } = T.settle(timers, data.cfg, now);
  if (events.length) {
    timers = state;
    events.forEach(finished);
    keep();
    mood();
    return paint(); // which ticks again, with nothing left to finish
  }
  paintTime(now);

  // wake up again exactly when something on show will change
  const waits = [];
  for (const t of [timers.focus, timers.timer]) if (t.running) waits.push(T.left(t, now) % 1000 || 1000);
  if (timers.watch.running) {
    const step = timers.mode === "watch" && data.view === "full" && shown ? 100 : 1000;
    waits.push(step - (T.elapsed(timers.watch, now) % step));
  }
  if (timers.mode === "clock" && shown) waits.push(60_000 - (now % 60_000));
  if (waits.length) ticker = setTimeout(tick, Math.min(...waits) + 4);
}

function change(next) {
  timers = next;
  rung = false;
  keep();
  paint();
  mood();
}

function today() {
  const day = new Date().toLocaleDateString("sv");
  if (data.stats?.day !== day) data.stats = { day, sessions: 0, minutes: 0 };
  return data.stats;
}

function notify(title, body) {
  const n = new Notification(title, { body, silent: true });
  n.onclick = () => n.close();
}

function finished(e) {
  desk.catTell("cheer");
  if (e.kind === "timer") {
    rung = true;
    chibi.react("cheer", 6000);
    chibi.burst("spark", 8);
    play.alarm();
    say("Time's up!", { ms: 8000 });
    return notify("Time's up!", "Your timer has finished.");
  }
  if (e.ended === "focus") {
    const s = today();
    s.sessions++;
    s.minutes += e.minutes;
    play.ease();
    chibi.react("cheer", 4500);
    chibi.burst("spark", 8);
    const long = e.next === "long";
    say(long ? "Full set done! Long break time." : "Nice work! Take a break.", { ms: 6000 });
    notify("Focus session done", long ? "Time for a long break." : "Time for a short break.");
  } else {
    play.work();
    chibi.react("wave", 3500);
    say("Break's over. Ready?", { ms: 6000 });
    notify("Break's over", "Back to focus.");
  }
}

function toggle() {
  const now = Date.now();
  if (timers.mode === "clock") {
    data.cfg = { ...data.cfg, h12: !data.cfg.h12 };
    play.tick();
    return change(timers);
  }
  const next = T.toggle(timers, now);
  if (next === timers) {
    if (timers.mode === "timer") say("Scroll the numbers, or type a time.");
    return;
  }
  const on = next[next.mode].running;
  chibi.calm();
  on ? play.go() : play.stop();
  if (on && next.mode === "focus") say(next.focus.phase === "focus" ? pick(["Locked in.", "Let's focus!", "Here we go."]) : "Coffee time.", { ms: 1600 });
  change(next);
}

/** The key right of start: skip, lap, or a minute more. */
function side() {
  const now = Date.now();
  play.tick();
  if (timers.mode === "focus") change(T.skip(timers, data.cfg, now));
  else if (timers.mode === "watch") change(T.lap(timers, now));
  else if (timers.mode === "timer") change(T.addTime(timers, 60_000, now));
}

// ---------------------------------------------------------------- the display

const PHASES = { focus: "Focus", short: "Short break", long: "Long break" };
const BARS = 28;
$("bar").append(...Array.from({ length: BARS }, () => document.createElement("b")));
for (const min of [5, 10, 15, 30]) {
  const b = document.createElement("button");
  b.textContent = `${min}m`;
  b.onclick = () => {
    play.tick();
    change(T.setTimer(timers, min * 60_000));
  };
  $("chips").append(b);
}

const set = (el, key, v) => el[key] !== v && (el[key] = v);
let drawn = "";

function paintTime(now = Date.now()) {
  if (!shown) return;
  const { mode, focus, timer, watch } = timers;
  let text, tail = "", part = 0;
  if (mode === "focus") {
    const l = T.left(focus, now);
    text = T.format(l);
    part = l / T.phaseLength(focus.phase, data.cfg);
  } else if (mode === "timer") {
    const l = T.left(timer, now);
    text = T.format(l);
    part = timer.total ? l / timer.total : 0;
  } else if (mode === "watch") {
    const e = T.elapsed(watch, now);
    text = T.format(e, true);
    tail = String(Math.floor(e / 100) % 10);
    part = (e % 60_000) / 60_000;
    const last = watch.laps.at(-1);
    set($("label"), "textContent", last === undefined ? "Stopwatch" : `Lap ${watch.laps.length}`);
    set($("pips"), "textContent", last === undefined ? "" : `${T.format(last - (watch.laps.at(-2) ?? 0), true)}`);
  } else {
    const d = new Date(now), h = d.getHours();
    text = `${String(data.cfg.h12 ? h % 12 || 12 : h).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    part = (h * 60 + d.getMinutes()) / 1440;
    set($("label"), "textContent", d.toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" }));
    const m = today().minutes;
    set($("pips"), "textContent", m ? `${m}m focused` : "");
  }

  const key = `${text}${tail}${mode}${data.room}${resting()}`;
  if (key !== drawn) {
    drawn = key;
    if (data.view === "full") drawDigits($("digits"), text, tail);
    $("digits").setAttribute("aria-label", text);
    set($("mini-time").lastElementChild, "textContent", text);
  }
  $("mini-time").style.setProperty("--part", `${Math.round(Math.min(1, part) * 100)}%`);
  const lit = Math.ceil(Math.min(1, part) * BARS);
  [...$("bar").children].forEach((b, i) => b.classList.toggle("on", i < lit));
  coffee(now);
  status(now);
}

const resting = () => timers.mode === "focus" && timers.focus.phase !== "focus";
let told = "";
/** His coffee goes down as the session does, and is topped up over the break. */
function coffee(now) {
  const { focus: f, timer: t } = timers;
  const part = T.left(f, now) / T.phaseLength(f.phase, data.cfg);
  const level = f.running || f.phase === "focus" ? (f.phase === "focus" ? part : 1 - part) : 1;
  const shown = !f.running && t.running ? T.left(t, now) / t.total : level;
  // in steps the glass can show, so it isn't redrawn every second
  room.update({ coffee: Math.round(shown * 11) / 11, steam: f.running || t.running || timers.watch.running });
}

/** The tray's tooltip, by the minute. */
function status(now) {
  const f = timers.focus;
  const t = f.running ? `${PHASES[f.phase]}: ${Math.ceil(T.left(f, now) / 60_000)} min left` : timers.timer.running ? `Timer: ${Math.ceil(T.left(timers.timer, now) / 60_000)} min left` : "Chibi Timer";
  if (t !== told) desk.status((told = t));
}

function paint() {
  const { mode, focus } = timers;
  root.dataset.room = data.room;
  document.body.classList.toggle("mini", data.view !== "full");
  document.body.classList.toggle("box", data.view === "box");
  awaken();
  for (const b of $("tabs").children) {
    b.setAttribute("aria-selected", b.dataset.mode === mode);
    b.classList.toggle("busy", b.dataset.mode !== mode && !!timers[b.dataset.mode]?.running);
  }
  $("lcd").classList.toggle("rest", resting());
  $("mini-time").classList.toggle("rest", resting());
  $("chips").hidden = mode !== "timer";
  $("pips").hidden = mode === "timer";
  if (mode === "timer") $("label").textContent = "Timer";
  if (mode === "focus") {
    $("label").textContent = PHASES[focus.phase];
    $("pips").replaceChildren(
      ...Array.from({ length: data.cfg.rounds }, (_, i) => {
        // a cup for every round: drunk, being drunk, still to come
        const done = i + 1 < focus.round || (i + 1 === focus.round && focus.phase !== "focus");
        const cup = newIcon(!done && i + 1 === focus.round ? "cupline" : "cup");
        cup.classList.toggle("later", i + 1 > focus.round);
        return cup;
      })
    );
  } else if (mode !== "timer") $("pips").textContent = "";

  const running = timers[mode]?.running;
  const go = $("go");
  icon(go.firstElementChild, running ? "pause" : "play");
  go.firstElementChild.hidden = mode === "clock";
  $("mini-time").firstElementChild.hidden = running || mode === "clock";
  $("mini-time").classList.toggle("ring", rung);
  go.lastElementChild.textContent = mode === "clock" ? (data.cfg.h12 ? "24 hour" : "12 hour") : running ? "Pause" : "Start";
  const [sideIcon, sideTitle] = { focus: ["skip", "Skip to the next session"], watch: ["flag", "Lap"], timer: ["plus", "One more minute"], clock: ["skip", ""] }[mode];
  icon($("side").firstElementChild, sideIcon);
  $("side").title = sideTitle;
  for (const b of [$("side"), document.querySelector('[data-do="reset"]')]) b.style.visibility = mode === "clock" ? "hidden" : "";
  $("digits").classList.toggle("set", mode === "timer" && !running);
  $("digits").classList.toggle("held-up", rung && mode === "timer");

  for (const b of document.querySelectorAll("[data-drawer]")) {
    b.setAttribute("aria-expanded", data.drawer === b.dataset.drawer);
    $(b.dataset.drawer).hidden = data.drawer !== b.dataset.drawer;
  }
  // YouTube stops if its player leaves the page, so it's only put out of sight
  $("music").classList.toggle("tucked", data.drawer !== "music" && !!music.frame);
  drawn = "";
  tick();
  measure();
}

/** Tells the desktop which part of the window is in use. */
function measure() {
  const u = parseFloat(root.style.fontSize);
  const full = data.view === "full", box = $(full ? "console" : "mini-time").getBoundingClientRect();
  const top = full ? 8 * u : data.view === "mini" ? (STAGE_H - miniHim * 0.78) * u : box.top - 2 * u;
  // the little views leave room for the button beside them
  desk.content({ x: box.left - 3 * u, y: top, width: box.width + (full ? 6 : 22) * u, height: box.bottom + 3 * u - top });
}

// ---------------------------------------------------------------- noise

const SOUNDS = {
  rain: "Rain", storm: "Storm", wind: "Wind", ocean: "Ocean", stream: "Stream", fire: "Fire",
  night: "Night", train: "Train", purr: "Purr", white: "White", pink: "Pink", brown: "Brown",
};
const MIXES = {
  "Cozy rain": { rain: 0.65, fire: 0.6, purr: 0.35 },
  Camp: { fire: 0.7, night: 0.45, wind: 0.3 },
  Shore: { ocean: 0.75, wind: 0.25 },
  Deep: { brown: 0.75, pink: 0.2 },
};

const mixer = new Mixer(() => {
  data.mix = { ...mixer.mix };
  paintNoise();
  mood();
  keep();
});
mixer.volume = data.noiseVolume;
// last time's mix is ready, but he doesn't make noise until asked
mixer.mix = data.mix;
mixer.paused = true;

/** how loud a sound starts out */
const USUAL = 0.6;
/** the sound whose own volume the slider sets */
let chosen = Object.keys(data.mix)[0] ?? "rain";

const tiles = {};
for (const [name, title] of Object.entries(SOUNDS)) {
  const b = (tiles[name] = document.createElement("button"));
  const label = document.createElement("span");
  label.textContent = title;
  b.title = "Click to choose it, again to switch it off";
  b.append(newIcon(name), label);
  b.onclick = () => {
    const playing = mixer.mix[name] && !mixer.paused;
    if (playing && chosen === name) return mixer.set(name, 0);
    chosen = name;
    if (playing) paintNoise();
    else mixer.set(name, mixer.mix[name] ?? USUAL);
  };
  const nudge = (by) => {
    chosen = name;
    mixer.set(name, Math.max(0, Math.min(1, Math.round(((mixer.mix[name] ?? 0) + by) * 20) / 20)));
  };
  b.addEventListener("wheel", (e) => nudge(e.deltaY < 0 ? 0.05 : -0.05), { passive: true });
  b.onkeydown = (e) => {
    const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
    if (by) nudge(by), e.preventDefault();
  };
  $("tiles").append(b);
}
for (const [name, mix] of Object.entries(MIXES)) {
  const b = document.createElement("button");
  b.textContent = name;
  b.onclick = () => {
    if (!mix[chosen]) chosen = Object.keys(mix)[0];
    mixer.replace(mix);
  };
  $("mixes").append(b);
}
$("one-toggle").onclick = () => mixer.set(chosen, mixer.mix[chosen] && !mixer.paused ? 0 : (mixer.mix[chosen] ?? USUAL));
slider($("one-volume"), 0, (v) => mixer.set(chosen, v));
$("noise-toggle").onclick = () => mixer.pause(!mixer.paused);
slider($("noise-volume"), data.noiseVolume, (v) => (mixer.volume = data.noiseVolume = v));

function paintNoise() {
  for (const [name, b] of Object.entries(tiles)) {
    const v = mixer.mix[name] ?? 0;
    b.style.setProperty("--v", mixer.paused ? 0 : v);
    b.classList.toggle("on", v > 0);
    b.classList.toggle("loading", mixer.loading(name));
    b.setAttribute("aria-pressed", v > 0 && !mixer.paused);
    b.classList.toggle("chosen", name === chosen);
  }
  const own = mixer.mix[chosen] ?? 0;
  $("one-name").textContent = SOUNDS[chosen];
  $("one-volume").value = Math.round(own * 100);
  $("one-volume").setAttribute("aria-label", `${SOUNDS[chosen]} volume`);
  $("one-toggle").textContent = own && !mixer.paused ? "Off" : "On";
  const any = Object.keys(mixer.mix).length > 0;
  $("noise-toggle").textContent = any && mixer.paused ? "Play" : "Pause";
  $("noise-toggle").disabled = !any;
  document.querySelector('[data-drawer="sounds"]').classList.toggle("lit", mixer.active);
}

function slider(el, value, fn) {
  el.value = Math.round(value * 100);
  el.oninput = () => fn(el.value / 100);
  el.onchange = keep;
  el.addEventListener("wheel", (e) => {
    el.value = Number(el.value) + (e.deltaY < 0 ? 5 : -5);
    el.oninput();
    keep();
  }, { passive: true });
}

// ---------------------------------------------------------------- music

/** a link just pasted, which only stays in the list if it plays */
let untried = null;

const music = new Music({
  tv: $("tv"),
  onChange: () => {
    if (music.playing) untried = null;
    data.tracks = music.list;
    paintMusic();
    mood();
    keep();
  },
  onError: (why, item) => {
    if (item === untried) music.remove(item);
    chibi.react("wonder", 2600);
    say(why, { ms: 3500 });
  },
});
music.volume = data.musicVolume;
music.list = data.tracks;
slider($("music-volume"), data.musicVolume, (v) => (music.volume = data.musicVolume = v));

let listed = "";
function paintMusic() {
  // rebuilding the list on every play/pause would lose its place and focus
  const key = JSON.stringify(music.list);
  if (key !== listed) {
    listed = key;
    $("list").replaceChildren(
      ...music.list.map((t) => {
        const li = document.createElement("li"), name = document.createElement("button"), label = document.createElement("span"), drop = document.createElement("button");
        label.textContent = name.title = t.title ?? "YouTube";
        name.className = "name";
        name.append(newIcon({ yt: "film", file: "disc" }[t.type] ?? "radio"), label);
        name.onclick = () => (t === music.current && music.state !== "off" ? music.toggle() : music.play(t));
        drop.className = "drop";
        drop.title = "Remove";
        drop.append(newIcon("cross"));
        drop.onclick = () => music.remove(t);
        li.append(name, drop);
        return li;
      })
    );
  }
  music.list.forEach((t, i) => {
    const li = $("list").children[i], on = t === music.current && music.state !== "off";
    li.classList.toggle("now", on);
    li.classList.toggle("loading", on && music.state === "loading");
  });
  icon(document.querySelector('[data-do="music"] i'), music.busy ? "pause" : "play");
  document.querySelector('[data-drawer="music"]').classList.toggle("lit", music.busy);
  const film = !!music.frame;
  if ($("tv").hidden === film) {
    $("tv").hidden = !film;
    $("music").classList.toggle("tucked", data.drawer !== "music" && film);
    $("list").querySelector(".now")?.scrollIntoView({ block: "nearest" });
    measure();
  }
}

function addTrack(t) {
  const same = music.list.find((o) => ["src", "video", "list", "live"].every((k) => o[k] === t[k]));
  if (!same) music.list = [...music.list, (untried = t)];
  return same ?? t;
}

function addLink(text) {
  const t = parseLink(text);
  if (!t) return say("That doesn't look like a link.");
  if (t.type === "web") {
    say(`I can't play ${t.site} in here, so I opened it for you.`, { ms: 4500 });
    return desk.open(t.src);
  }
  // YouTube tells us the title once it's playing
  if (t.type === "stream") t.title = nameOf(t.src);
  if (t.live) t.title = t.live.split("/").at(-2).replace(/^@/, "");
  void music.play(addTrack(t));
  $("list").lastElementChild?.scrollIntoView({ block: "nearest" });
}

$("add").onsubmit = (e) => {
  e.preventDefault();
  if (!$("link").value.trim()) return $("link").focus();
  addLink($("link").value);
  $("link").value = "";
};
addEventListener("paste", (e) => {
  if (e.target === $("link")) return;
  openDrawer("music", true);
  addLink(e.clipboardData.getData("text"));
});

async function addFiles() {
  const added = (await desk.pickMusic()).map((src) => addTrack({ type: "file", src, title: nameOf(src) }));
  if (added.length) void music.play(added[0]);
}

// ---------------------------------------------------------------- settings

function row(title, control) {
  const el = document.createElement("div"), label = document.createElement("span");
  el.className = "row";
  label.textContent = title;
  el.append(label, control);
  return el;
}

function stepper(key, unit, min, max, step = 1) {
  const el = document.createElement("div"), out = document.createElement("output");
  el.className = "step";
  const show = () => (out.textContent = `${data.cfg[key]}${unit}`);
  const move = (dir) => {
    const old = data.cfg, v = old[key];
    // in fives once past five, so 25 to 50 isn't 25 clicks
    const by = step === 1 || (dir < 0 ? v <= step : v < step) ? 1 : step;
    data.cfg = { ...old, [key]: Math.max(min, Math.min(max, v + dir * by)) };
    play.tick();
    show();
    change(T.retime(timers, old, data.cfg));
  };
  const key_ = (name, dir, title) => {
    const b = document.createElement("button");
    b.textContent = name;
    b.title = title;
    b.onclick = () => move(dir);
    return b;
  };
  el.append(key_("-", -1, "Less"), out, key_("+", 1, "More"));
  el.addEventListener("wheel", (e) => move(e.deltaY < 0 ? 1 : -1), { passive: true });
  show();
  return el;
}

function choice(options, now, fn) {
  const el = document.createElement("div");
  el.className = "pick";
  for (const [value, title] of options) {
    const b = document.createElement("button");
    b.textContent = title;
    b.setAttribute("aria-pressed", value === now());
    b.onclick = async () => {
      play.tick();
      await fn(value);
      options.forEach(([v], i) => el.children[i].setAttribute("aria-pressed", v === now()));
    };
    el.append(b);
  }
  return el;
}

/** A volume in the settings; `heard` runs on letting go, to play something at it. */
function volume(key, title, fn, heard) {
  const el = Object.assign(document.createElement("input"), { type: "range", min: 0, max: 100 });
  el.setAttribute("aria-label", title);
  slider(el, data[key], (v) => {
    data[key] = v;
    fn();
  });
  el.addEventListener("change", heard);
  return el;
}

const ON_OFF = [[true, "On"], [false, "Off"]];

async function buildSettings() {
  let os = await desk.settings();
  const onDesk = (key) => async (v) => (os = await desk.set(key, v));
  $("settings").replaceChildren(
    row("Room", choice([["cafe", "Cafe"], ["garden", "Garden"], ["night", "Night"]], () => data.room, setRoom)),
    row("Outfit", choice([["ink", "Ink"], ["cream", "Cream"]], () => data.skin, setSkin)),
    row("Size", choice([["small", "Small"], ["normal", "Normal"], ["big", "Big"]], () => os.size, onDesk("size"))),
    row("Focus", stepper("focus", " min", 1, 180, 5)),
    row("Short break", stepper("short", " min", 1, 60, 5)),
    row("Long break", stepper("long", " min", 1, 90, 5)),
    row("Rounds", stepper("rounds", "", 1, 8)),
    row("Start next by itself", choice(ON_OFF, () => data.cfg.auto, (v) => {
      data.cfg = { ...data.cfg, auto: v };
      keep();
    })),
    row("Clicks and alarm", volume("sfxVolume", "Volume of clicks and the alarm", () => play.setVolume(data.sfxVolume), play.go)),
    row("Sukar the cat", choice([[true, "Out"], [false, "Away"]], () => os.cat, onDesk("cat"))),
    row("Cat sounds", volume("catVolume", "Volume of the cat", tellCat, () => desk.catTell("speak"))),
    row("Stay on top", choice(ON_OFF, () => os.onTop, onDesk("onTop"))),
    row("Start with Windows", choice(ON_OFF, () => os.autostart, onDesk("autostart")))
  );
}

function setRoom(name) {
  data.room = name;
  mood();
  paint();
  keep();
}

function setSkin(skin) {
  data.skin = chibi.skin = skin;
  paint();
  keep();
}

// ---------------------------------------------------------------- buttons and keys

function openDrawer(name, stay = false) {
  data.drawer = data.drawer === name && !stay ? null : name;
  paint();
  keep();
}

/** Only what's on show moves: the room needs the full view, he needs any but the box. */
function awaken() {
  chibi.awake = shown && data.view !== "box";
  room.awake = shown && data.view === "full";
}

/** "full", "mini" (him on one key) or "box" (nothing but the time) */
function setView(view) {
  data.view = view;
  play.pop();
  chibi.hop();
  paint();
  keep();
}

const DO = {
  toggle, side,
  reset: () => {
    play.tick();
    change(T.reset(timers, data.cfg));
  },
  full: () => setView("full"),
  mini: () => setView("mini"),
  box: () => setView("box"),
  hide: () => desk.hide(),
  music: () => music.toggle(),
  prev: () => music.step(-1),
  next: () => music.step(1),
  files: addFiles,
  skin: () => {
    setSkin(data.skin === "ink" ? "cream" : "ink");
    void buildSettings();
    chibi.react("peace");
  },
  ...Object.fromEntries(["cafe", "garden", "night"].map((name) => [name, () => {
    setRoom(name);
    void buildSettings();
  }])),
  settings: () => void buildSettings(),
  wake: tick,
};

document.querySelectorAll("[data-i]").forEach((el) => icon(el, el.dataset.i));
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  // letting go after carrying the little key isn't a click
  if (b.id === "mini-time" && wasCarried) return;
  if (b.dataset.do) DO[b.dataset.do]();
  else if (b.dataset.drawer) play.tick(), openDrawer(b.dataset.drawer);
  else if (b.dataset.mode) play.tick(), change({ ...timers, mode: b.dataset.mode });
});

let typed = "";
addEventListener("keydown", (e) => {
  touched();
  if (e.target.matches("input") || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === " " && !e.target.closest("button")) toggle();
  else if (e.key === "r") DO.reset();
  else if (e.key === "Escape" && data.drawer) openDrawer(null);
  else if (/^(\d|Backspace)$/.test(e.key) && timers.mode === "timer" && !timers.timer.running && data.view === "full") {
    // digits shift in from the right, like on a microwave
    typed = e.key === "Backspace" ? typed.slice(0, -1) : (typed + e.key).slice(-6);
    const n = typed.padStart(6, "0");
    change(T.setTimer(timers, (Number(n.slice(0, 2)) * 3600 + Number(n.slice(2, 4)) * 60 + Number(n.slice(4))) * 1000));
    return;
  } else return;
  typed = "";
  e.preventDefault();
});

$("digits").addEventListener("wheel", (e) => {
  if (timers.mode !== "timer" || timers.timer.running) return;
  typed = "";
  const r = $("digits").getBoundingClientRect();
  const step = e.clientX < r.left + r.width / 2 ? 60_000 : 5_000;
  change(T.addTime(timers, e.deltaY < 0 ? step : -step, Date.now()));
}, { passive: true });

// ---------------------------------------------------------------- the mouse: poke, pet, carry

let shown = true;
let through = true;
let press = null;
let rub = { dir: 0, turns: 0, at: 0, x: 0 };

/** canvas position of a pointer event, in art pixels */
function onStage(e) {
  const r = $("chibi").getBoundingClientRect();
  return [Math.floor(((e.clientX - r.left) / r.width) * STAGE_W), Math.floor(((e.clientY - r.top) / r.height) * STAGE_H)];
}
const overChibi = (e) => chibi.hit(...onStage(e));
const onSill = (e) => e.target.id === "room" && room.onCat(...onStage(e));

function setThrough(on) {
  if (on !== through) desk.through((through = on));
}

const CALM = { near: 0 };
/** Clicks only land where something's drawn; everywhere else they pass to the desktop. */
addEventListener("mousemove", (e) => {
  if (press) return;
  const ui = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-hit]");
  const him = (!ui || ui.id === "room") && overChibi(e);
  $("stage").style.pointerEvents = him ? "auto" : "none";
  setThrough(!ui && !him);
  chibi.hurried = him;
  $("room").style.cursor = !him && onSill(e) ? "pointer" : "";
  if (ui || him) {
    document.body.classList.add("near");
    clearTimeout(CALM.near);
    CALM.near = setTimeout(() => document.body.classList.remove("near"), 1600);
    touched();
  }
  if (him) stroke(e);
});
document.documentElement.addEventListener("mouseleave", () => {
  if (press) return;
  chibi.hurried = false;
  setThrough(true);
});

/** Back and forth over his hair is petting. */
function stroke(e) {
  const now = Date.now(), dir = Math.sign(e.clientX - rub.x);
  if (now - rub.at > 350) rub.turns = 0;
  if (dir && dir !== rub.dir && onStage(e)[1] < 93) rub.turns++;
  rub = { ...rub, dir: dir || rub.dir, at: now, x: e.clientX };
  if (rub.turns >= 5) {
    rub.turns = 0;
    if (!chibi.reacting) petted();
  }
}

const GRAB = 4;
let wasCarried = false;
addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const him = $("stage").style.pointerEvents === "auto" && overChibi(e);
  // the console can be carried too, by any bit of it that isn't a control
  wasCarried = false;
  const body = e.target.closest("#mini-time") || e.target.closest("#console, #room") && !e.target.closest("button, input, #list, #tv, .slide") && !(e.target.id === "digits" && e.target.matches(".set"));
  if (!him && !body) return;
  press = { him, x: e.screenX, y: e.screenY, carried: false };
  e.target.setPointerCapture(e.pointerId);
  press.cat = !him && onSill(e);
  desk.dragStart();
});
addEventListener("pointermove", (e) => {
  if (!press) return;
  if (!press.carried) {
    if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < GRAB) return;
    press.carried = wasCarried = true;
    press.last = e.screenX;
    document.body.classList.add("held");
    chibi.hold(true);
  }
  desk.drag();
  chibi.pull(e.screenX - press.last);
  press.last = e.screenX;
});
function letGo() {
  if (!press) return;
  const { him, cat, carried } = press;
  press = null;
  desk.dragEnd();
  if (carried) {
    document.body.classList.remove("held");
    chibi.hold(false);
    play.land();
  } else if (him) poke();
  else if (cat) void sillCat();
}
addEventListener("pointerup", letGo);
addEventListener("pointercancel", letGo);

addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (!e.target.matches("input")) desk.menu({ running: !!timers[timers.mode]?.running, view: data.view, room: data.room });
});

// ---------------------------------------------------------------- and go

desk.onCommand((name) => DO[name]?.());
desk.onUnit((u) => {
  setUnit(u);
  measure();
});
desk.onVisible((on) => {
  shown = on;
  awaken();
  drawn = "";
  tick();
});

// before 1.2 this was only on or off
if (data.sfx === false) data.sfxVolume = 0;
delete data.sfx;
play.setVolume(data.sfxVolume);
chibi.skin = data.skin;
paintNoise();
paintMusic();
paint();
mood();
void buildSettings().then(measure);
void document.fonts.ready.then(measure);

if (!data.met) {
  data.met = true;
  keep();
  setTimeout(() => {
    chibi.react("wave", 6000);
    say("Hi! Poke me, pet me, or drag me anywhere.", { ms: 6000 });
  }, 900);
}
