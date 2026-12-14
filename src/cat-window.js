// The cat's side of the desktop: a tiny see-through window, just big enough for
// her, that goes where she goes. Her life is in ui/cat.js; this only tells her
// where the floor and the other windows are, and puts hers where she says. While
// she's put away there's no window at all.

import { BrowserWindow, ipcMain, Menu, screen } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tops, trace } from "./windows.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Her window in art pixels; ui/cat.js draws to the same size. */
const W = 77;
const H = 54;
/** from her feet to the tips of her ears */
const TALL = 33;
/** The window she's on: how often it's looked at (ms), and how often while it's moving. */
const WATCH_MS = 50, FOLLOW_MS = 16;
/** and everything in front of it */
const AROUND_MS = 400;

export class CatWindow {
  #win = null;
  #mood = {};
  #display = null;
  #leaving = null;
  #watched = null; // { id, seen, timer, follow, look }
  #told = "";

  /** `unit(display)`: size of an art pixel. `ledge()`: the widget's outline on screen, or null. */
  constructor({ unit, ledge, onTop, putAway }) {
    Object.assign(this, { unit, ledge, onTop, putAway });
    const hear = (name, fn) => ipcMain.on(`cat:${name}`, (e, ...args) => this.#is(e) && fn(...args));
    hear("through", (on) => this.#win.setIgnoreMouseEvents(on, { forward: true }));
    hear("move", (x, y) => {
      if (Number.isFinite(x) && Number.isFinite(y)) this.#win.setBounds({ x: Math.round(x), y: Math.round(y), ...this.#size() });
    });
    hear("menu", (asleep) => this.#menu(asleep));
    hear("gone", () => this.#close());
    hear("watch", (id) => this.#watch(id));
    ipcMain.handle("cat:cursor", () => screen.getCursorScreenPoint());
    ipcMain.handle("cat:world", (_, point) => {
      if (point) this.#display = screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) });
      return this.#world();
    });
  }

  get out() {
    return !!this.#win && !this.#win.isDestroyed();
  }
  #is = (e) => this.out && e.sender === this.#win.webContents;

  #size() {
    const u = this.unit(this.#display);
    return { width: Math.round(W * u), height: Math.round(H * u) };
  }

  #world() {
    // screens come and go, and change size
    this.#display = screen.getAllDisplays().find((d) => d.id === this.#display?.id) ?? screen.getPrimaryDisplay();
    const { workArea: w } = this.#display, u = this.unit(this.#display), box = this.ledge();
    const ledges = tops(30 * u);
    if (box) ledges.push({ id: "me", left: box.x, right: box.x + box.width, top: box.y, from: box.x, to: box.x + box.width });
    const right = w.x + w.width, floor = w.y + w.height;
    // too near the top of the screen for her head? then she stands a bit lower, on the title bar
    const highest = w.y + TALL * u;
    return {
      u, left: w.x, right, top: w.y, floor,
      ledges: ledges
        .filter((l) => l.right > w.x && l.left < right && l.top >= w.y - 20 && l.top < floor - 8 * u)
        .map((l) => (l.top < highest ? { ...l, top: highest, low: true } : l)),
    };
  }

  #tell() {
    const world = this.#world(), told = JSON.stringify(world);
    if (told === this.#told) return;
    this.#told = told;
    this.#win.webContents.send("world", world);
  }

  /** She's on this window, or about to jump on it: keep an eye on where it goes. */
  #watch(id) {
    clearTimeout(this.#watched?.timer);
    this.#watched = null;
    if (!id || id === "me") return; // the widget says so itself when it moves
    const w = (this.#watched = { id, seen: trace(id), follow: 0, look: 0 });
    const look = () => {
      if (!this.out || this.#watched !== w) return;
      const now = Date.now(), seen = trace(id);
      if (seen !== w.seen) w.follow = now + 600;
      if (seen !== w.seen || now > w.look) {
        w.seen = seen;
        w.look = now + AROUND_MS;
        this.#tell();
      }
      w.timer = setTimeout(look, now < w.follow ? FOLLOW_MS : WATCH_MS);
    };
    look();
  }

  /** The widget moved, changed shape or hid, or the screen did. */
  moved() {
    if (this.out) this.#tell();
  }
  /** `{ focus, music, volume }`, from the widget */
  mood(m) {
    this.#mood = m;
    if (this.out) this.#win.webContents.send("mood", m);
  }
  tell(what) {
    if (this.out) this.#win.webContents.send("tell", what);
  }
  setOnTop(on) {
    if (this.out) this.#win.setAlwaysOnTop(on);
  }

  /** Out onto the desktop (`near`: the display to start on), or away. */
  let(out, near) {
    if (!out) {
      if (!this.out || this.#leaving) return;
      this.tell("leave");
      // she runs off by herself, and then says she's gone; this is in case she can't
      this.#leaving = setTimeout(() => this.#close(), 40_000);
    } else if (this.out) {
      clearTimeout(this.#leaving);
      this.#leaving = null;
      this.tell("back");
    } else this.#open(near);
  }

  #open(near) {
    this.#display = near;
    const win = (this.#win = new BrowserWindow({
      ...this.#size(), x: near.workArea.x, y: near.workArea.y, show: false, frame: false, transparent: true, backgroundColor: "#00000000",
      hasShadow: false, thickFrame: false, roundedCorners: false, resizable: false, maximizable: false, minimizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: this.onTop(), title: "Sukar",
      // stroking her never takes the keyboard from what you're doing
      focusable: false,
      webPreferences: {
        preload: path.join(HERE, "cat-preload.cjs"), spellcheck: false, webgl: false,
        backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required",
      },
    }));
    win.setIgnoreMouseEvents(true, { forward: true });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.once("did-finish-load", () => {
      if (win.isDestroyed()) return;
      this.mood(this.#mood);
      win.showInactive();
    });
    void win.loadFile(path.join(HERE, "ui/cat.html"));
  }

  #close() {
    clearTimeout(this.#leaving);
    this.#leaving = null;
    this.#watch(null);
    this.#told = "";
    if (this.out) this.#win.destroy();
    this.#win = null;
  }

  #menu(asleep) {
    const win = this.#win, tell = (label, what) => ({ label, click: () => this.tell(what) });
    // a menu only closes by itself if its window can have the focus
    win.setFocusable(true);
    win.setSkipTaskbar(true);
    win.focus();
    Menu.buildFromTemplate([
      { label: "Sukar", enabled: false },
      tell("Give her a fish", "feed"),
      tell("Come here", "come"),
      asleep ? tell("Wake up", "wake") : tell("Nap time", "nap"),
      { type: "separator" },
      { label: "Put her away", click: () => this.putAway() },
    ]).popup({
      window: win,
      callback: () => {
        if (win.isDestroyed()) return;
        win.setFocusable(false);
        win.setSkipTaskbar(true);
      },
    });
  }
}
