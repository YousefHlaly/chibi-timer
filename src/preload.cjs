// Everything the page may ask of the desktop.
const { contextBridge, ipcRenderer: ipc } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  /** let clicks fall through to whatever is behind */
  through: (on) => ipc.send("through", on),
  dragStart: () => ipc.send("drag-start"),
  drag: () => ipc.send("drag"),
  dragEnd: () => ipc.send("drag-end"),
  /** the part of the window that's drawn on, so it can be kept on screen */
  content: (rect) => ipc.send("content", rect),
  status: (text) => ipc.send("status", text),
  menu: (state) => ipc.send("menu", state),
  hide: () => ipc.send("hide"),
  /** what the cat should know: `{ focus, music, volume }` */
  catMood: (mood) => ipc.send("cat-mood", mood),
  catTell: (what) => ipc.send("cat-tell", what),
  open: (url) => ipc.send("open", url),
  settings: () => ipc.invoke("settings"),
  set: (key, value) => ipc.invoke("set", key, value),
  pickMusic: () => ipc.invoke("pick-music"),
  findLive: (url) => ipc.invoke("find-live", url),
  onCommand: (fn) => ipc.on("command", (_, name) => fn(name)),
  onVisible: (fn) => ipc.on("visible", (_, on) => fn(on)),
  onUnit: (fn) => ipc.on("unit", (_, u) => fn(u)),
});
