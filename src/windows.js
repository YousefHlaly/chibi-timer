// Where the other open windows are, so the cat can stand on them. It asks
// Windows for outlines and stacking order only: never a title, or what's inside.

import { screen } from "electron";
import { createRequire } from "node:module";
import { uncovered } from "./spans.js";

const GWL_STYLE = -16, GWL_EXSTYLE = -20;
const WS_CAPTION = 0xc00000, WS_THICKFRAME = 0x40000;
/** overlays, tool palettes and things the mouse goes through aren't windows to a cat */
const NOT_WINDOWS = 0x20 | 0x80 | 0x8000000;
const FRAME_BOUNDS = 9, CLOAKED = 14;
const GW_HWNDNEXT = 2;

let win32;
function api() {
  if (win32 !== undefined) return win32;
  try {
    const koffi = createRequire(import.meta.url)("koffi");
    koffi.struct("RECT", { left: "long", top: "long", right: "long", bottom: "long" });
    const user = koffi.load("user32.dll"), dwm = koffi.load("dwmapi.dll");
    win32 = {
      first: user.func("intptr_t __stdcall GetTopWindow(intptr_t parent)"),
      next: user.func("intptr_t __stdcall GetWindow(intptr_t hwnd, uint32_t which)"),
      visible: user.func("bool __stdcall IsWindowVisible(intptr_t hwnd)"),
      iconic: user.func("bool __stdcall IsIconic(intptr_t hwnd)"),
      long: user.func("int32_t __stdcall GetWindowLongW(intptr_t hwnd, int index)"),
      pid: user.func("uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)"),
      rect: dwm.func("int32_t __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t what, _Out_ RECT *rect, uint32_t size)"),
      flag: dwm.func("DwmGetWindowAttribute", "int32_t", ["intptr_t", "uint32_t", koffi.out("uint32_t *"), "uint32_t"]),
    };
  } catch (e) {
    console.warn("no window outlines:", e.message);
    win32 = null; // she still has the floor and the widget
  }
  return win32;
}

function outline(hwnd) {
  const r = {};
  return win32.rect(hwnd, FRAME_BOUNDS, r, 16) === 0 && r.right > r.left && r.bottom > r.top ? r : null;
}

function isWindow(hwnd) {
  if (!win32.visible(hwnd) || win32.iconic(hwnd)) return false;
  const style = win32.long(hwnd, GWL_STYLE);
  if (!(style & (WS_CAPTION | WS_THICKFRAME)) || win32.long(hwnd, GWL_EXSTYLE) & NOT_WINDOWS) return false;
  const pid = [0], cloaked = [0];
  win32.pid(hwnd, pid);
  if (pid[0] === process.pid) return false;
  // on another virtual desktop, or a suspended store app
  return win32.flag(hwnd, CLOAKED, cloaked, 4) !== 0 || !cloaked[0];
}

/**
 * The top edges she could stand on, where nothing's in front of them, in screen px (DIP): `{ id, left, right, top }`,
 * and `from` and `to`, the sides of the whole window. */
export function tops(minWidth = 60) {
  if (!api()) return [];
  const above = [], out = [];
  for (let hwnd = win32.first(0), n = 0; hwnd && n < 2000; hwnd = win32.next(hwnd, GW_HWNDNEXT), n++) {
    if (!isWindow(hwnd)) continue;
    const r = outline(hwnd);
    if (!r) continue;
    const covers = above.filter((o) => o.top <= r.top && o.bottom > r.top).map((o) => [o.left, o.right]);
    const dip = (left, right) => screen.screenToDipRect(null, { x: left, y: r.top, width: right - left, height: 1 });
    const whole = dip(r.left, r.right);
    for (const part of uncovered(r.left, r.right, covers)) {
      const d = dip(...part);
      if (d.width >= minWidth) out.push({ id: String(hwnd), left: d.x, right: d.x + d.width, top: d.y, from: whole.x, to: whole.x + whole.width });
    }
    above.push(r);
  }
  return out;
}

/** A quick look at one window, to notice it moving: changes whenever its outline does, "" once it's gone. */
export function trace(id) {
  if (!api()) return "";
  const hwnd = Number(id);
  if (!win32.visible(hwnd) || win32.iconic(hwnd)) return "";
  const r = outline(hwnd);
  return r ? `${r.left},${r.top},${r.right},${r.bottom}` : "";
}
