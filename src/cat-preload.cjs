// Everything the cat's page may ask of the desktop.
const { contextBridge, ipcRenderer: ipc } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  through: (on) => ipc.send("cat:through", on),
  /** top left of her window, on the screen */
  move: (x, y) => ipc.send("cat:move", x, y),
  /** the floor, the sides and the windows' tops; given a point, on that point's screen */
  world: (point) => ipc.invoke("cat:world", point),
  cursor: () => ipc.invoke("cat:cursor"),
  menu: (asleep) => ipc.send("cat:menu", asleep),
  /** the window she's on or after, by id: hear about it at once when it moves */
  watch: (id) => ipc.send("cat:watch", id),
  gone: () => ipc.send("cat:gone"),
  onWorld: (fn) => ipc.on("world", (_, world) => fn(world)),
  onMood: (fn) => ipc.on("mood", (_, mood) => fn(mood)),
  onTell: (fn) => ipc.on("tell", (_, what) => fn(what)),
});
