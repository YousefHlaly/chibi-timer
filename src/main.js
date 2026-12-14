// The desktop side: one see-through, frameless window that clicks fall through
// wherever nothing is drawn, a tray icon, and the few things the page can't do
// for itself (see preload.cjs for the list).

import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, powerMonitor, screen, session, shell, Tray } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CatWindow } from "./cat-window.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The window in art pixels. It never resizes: drawers open inside it. */
const ART_W = 144;
const ART_H = 464;
/** screen pixels per art pixel, before Windows' display scaling */
const SIZES = { small: 1.5, normal: 2, big: 3 };
const AUDIO = /\.(mp3|m4a|aac|ogg|opus|flac|wav)$/i;
const YT_EMBEDS = ["https://www.youtube.com/embed/*"];
/** YouTube's player refuses to start (error 153) unless the app says who it is. */
const APP_REFERER = "https://chibi.timer.widget/";

// a few hundred art pixels don't need a GPU process
app.disableHardwareAcceleration();
// no coloured fringes on the pixel fonts
app.commandLine.appendSwitch("disable-lcd-text");
app.setAppUserModelId("chibi.timer.widget");

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start);

let win, tray, cat, saved;

// ------------------------------------------------------------ what's saved

const DEFAULTS = { size: "normal", onTop: true, cat: true };
const file = () => path.join(app.getPath("userData"), "window.json");

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(file(), "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

const save = () => writeFileSync(file(), JSON.stringify(saved));

// ------------------------------------------------------------ the window

/** Size of one art pixel in CSS px, so that it lands on whole screen pixels (or halves, when small). */
function unit(display) {
  const want = (SIZES[saved.size] ?? 2) * display.scaleFactor;
  const steps = saved.size === "small" ? 2 : 1;
  return Math.max(1, Math.round(want * steps) / steps) / display.scaleFactor;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** what's drawn right now, as last reported by the page: window px */
let content = null;
let u = 2;

function place(x, y) {
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(ART_W * u), height: Math.round(ART_H * u) });
  cat?.moved();
}

/** What's drawn of the widget, on the screen: the cat can stand on it. */
function ledge() {
  if (gone() || !content || !win.isVisible()) return null;
  const { x, y } = win.getBounds();
  return { x: x + content.x, y: y + content.y, width: content.width, height: content.height };
}

/** Puts the window where it was left, nudged so everything drawn is on screen. */
function settle() {
  if (!content) return place(saved.x, saved.y);
  const { workArea: w } = screen.getDisplayMatching({
    x: Math.round(saved.x + content.x), y: Math.round(saved.y + content.y),
    width: Math.max(1, Math.round(content.width)), height: Math.max(1, Math.round(content.height)),
  });
  place(
    clamp(saved.x, w.x - content.x, w.x + w.width - content.x - content.width),
    clamp(saved.y, w.y - content.y, Math.max(w.y - content.y, w.y + w.height - content.y - content.height))
  );
}

function rescale() {
  if (gone()) return;
  const next = unit(screen.getDisplayMatching(win.getBounds()));
  if (next !== u) {
    u = next;
    win.webContents.send("unit", u);
  }
  settle();
}

function show() {
  win.showInactive();
  win.webContents.send("visible", true);
  cat.moved();
}

function hide() {
  win.hide();
  win.webContents.send("visible", false);
  cat.moved();
}

const command = (name) => gone() || win.webContents.send("command", name);
const toggleShown = () => (win.isVisible() ? hide() : show());

function start() {
  saved = load();
  const home = screen.getPrimaryDisplay();
  u = unit(home);
  if (!Number.isFinite(saved.x) || !Number.isFinite(saved.y)) {
    // first run: bottom right, sitting just above the taskbar
    saved.x = home.workArea.x + home.workArea.width - ART_W * u - 24;
    saved.y = home.workArea.y + home.workArea.height - ART_H * u;
  }

  lockDown();
  win = new BrowserWindow({
    x: Math.round(saved.x), y: Math.round(saved.y), width: Math.round(ART_W * u), height: Math.round(ART_H * u),
    show: false, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false, thickFrame: false,
    roundedCorners: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: saved.onTop, title: "Chibi Timer",
    webPreferences: {
      preload: path.join(HERE, "preload.cjs"),
      spellcheck: false, webgl: false,
      // the timers keep time while hidden; the page stops its own animation then
      backgroundThrottling: false,
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(HERE, "ui/index.html"), { query: { u: String(u) } });
  win.once("ready-to-show", show);
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault(); // Alt+F4 tucks him into the tray
    hide();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  cat = new CatWindow({ unit, ledge, onTop: () => saved.onTop, putAway: () => letCat(false) });
  if (saved.cat) win.webContents.once("did-finish-load", () => setTimeout(() => saved.cat && letCat(true), 1500));

  tray = new Tray(nativeImage.createFromPath(path.join(HERE, "tray.png")));
  tray.setToolTip("Chibi Timer");
  tray.on("click", toggleShown);
  tray.on("right-click", () =>
    tray.popUpContextMenu(
      Menu.buildFromTemplate([
        { label: win.isVisible() ? "Hide" : "Show", click: toggleShown },
        { label: "Start / pause", click: () => command("toggle") },
        { label: "Bring to this screen", click: bringBack },
        catItem(),
        { type: "separator" },
        { label: "Quit", click: () => app.quit() },
      ])
    )
  );

  for (const change of ["display-metrics-changed", "display-removed"])
    screen.on(change, () => {
      rescale();
      cat.moved();
    });
  powerMonitor.on("resume", () => command("wake"));
}

/** Out on the desktop, or away; and the widget's settings show it. */
function letCat(out) {
  set("cat", out);
  command("settings");
}
const catItem = () => ({ label: "Sukar the cat", type: "checkbox", checked: saved.cat, click: () => letCat(!saved.cat) });

let quitting = false;
app.on("before-quit", () => (quitting = true));
app.on("second-instance", () => gone() || show());

/** In case he's ended up somewhere unreachable. */
function bringBack() {
  const { workArea: w } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  saved.x = w.x + w.width - ART_W * u - 24;
  saved.y = w.y + w.height - ART_H * u;
  rescale();
  save();
  show();
}

/** The page is local; the only outside page it ever holds is YouTube's player. */
function lockDown() {
  const s = session.defaultSession;
  s.setPermissionRequestHandler((wc, permission, done, { requestingUrl }) =>
    done(permission === "notifications" && requestingUrl.startsWith("file:"))
  );
  s.webRequest.onBeforeSendHeaders({ urls: YT_EMBEDS }, ({ requestHeaders }, done) =>
    done({ requestHeaders: { ...requestHeaders, Referer: APP_REFERER } })
  );
}

function openExternal(url) {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
}

// ------------------------------------------------------------ for the page

/** The page's last messages can arrive once its window is gone, as the app quits. */
const gone = () => !win || win.isDestroyed();
const hear = (name, fn) => ipcMain.on(name, (...args) => gone() || fn(...args));

hear("through", (_, on) => win.setIgnoreMouseEvents(on, { forward: true }));

let grip = null;
hear("drag-start", () => {
  const c = screen.getCursorScreenPoint();
  const [x, y] = win.getPosition();
  grip = { x: c.x - x, y: c.y - y };
});
hear("drag", () => {
  if (!grip) return;
  const c = screen.getCursorScreenPoint();
  place(c.x - grip.x, c.y - grip.y);
});
hear("drag-end", () => {
  if (!grip) return;
  grip = null;
  [saved.x, saved.y] = win.getPosition();
  rescale();
  // where he actually ended up is where he lives now
  [saved.x, saved.y] = win.getPosition();
  save();
});

hear("content", (_, rect) => {
  content = rect;
  if (!grip) settle();
});

hear("status", (_, text) => tray?.setToolTip(text));
hear("hide", hide);
hear("cat-mood", (_, mood) => cat.mood(mood));
hear("cat-tell", (_, what) => cat.tell(what));
hear("open", (_, url) => openExternal(url));

const startsWithWindows = () => app.getLoginItemSettings(loginItem()).openAtLogin;
const loginItem = () => (app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] });

const settings = () => ({ size: saved.size, onTop: saved.onTop, cat: saved.cat, autostart: startsWithWindows() });
ipcMain.handle("settings", settings);
function set(key, value) {
  if (key === "size" && SIZES[value]) {
    saved.size = value;
    rescale();
  } else if (key === "onTop") {
    saved.onTop = !!value;
    win.setAlwaysOnTop(saved.onTop);
    cat.setOnTop(saved.onTop);
  } else if (key === "cat") {
    saved.cat = !!value;
    cat.let(saved.cat, screen.getDisplayMatching(win.getBounds()));
  } else if (key === "autostart") {
    app.setLoginItemSettings({ openAtLogin: !!value, ...loginItem() });
  }
  save();
  return settings();
}
ipcMain.handle("set", (_, key, value) => set(key, value));

const CREDITS = "https://github.com/YousefHlaly/chibi-timer/blob/main/src/ui/sounds/CREDITS.md";
hear("menu", (_, { running, view, room }) => {
  const pick = (options, now, click) => options.map(([name, label]) => ({ label, type: "radio", checked: now === name, click: () => click(name) }));
  Menu.buildFromTemplate([
    { label: running ? "Pause" : "Start", click: () => command("toggle") },
    { type: "separator" },
    ...pick([["full", "Full"], ["mini", "Mini (chibi and time)"], ["box", "Box (just the time)"]], view, command),
    { type: "separator" },
    { label: "Size", submenu: pick([["small", "Small"], ["normal", "Normal"], ["big", "Big"]], saved.size, (size) => {
      set("size", size);
      command("settings");
    }) },
    { label: "Room", submenu: pick([["cafe", "Cafe"], ["garden", "Garden"], ["night", "Night"]], room, command) },
    { label: "Change outfit", click: () => command("skin") },
    catItem(),
    { type: "separator" },
    { label: "Sound credits", click: () => openExternal(CREDITS) },
    { label: "Hide to tray", click: hide },
    { label: "Quit", click: () => app.quit() },
  ]).popup({ window: win });
});

ipcMain.handle("pick-music", async () => {
  const { filePaths } = await dialog.showOpenDialog(win, {
    title: "Pick some music",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Music", extensions: ["mp3", "m4a", "aac", "ogg", "opus", "flac", "wav"] }],
  });
  return filePaths.filter((f) => AUDIO.test(f)).map((f) => pathToFileURL(f).href);
});

/** A channel's /live address -> the id of whatever it's streaming now, or null. */
ipcMain.handle("find-live", async (_, url) => {
  if (!/^https:\/\/www\.youtube\.com\/[@\w./%-]+\/live$/.test(url)) return null;
  try {
    const res = await net.fetch(url, { headers: { "Accept-Language": "en", Cookie: "SOCS=CAI" }, signal: AbortSignal.timeout(12_000) });
    return (await res.text()).match(/rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1] ?? null;
  } catch {
    return null;
  }
});
