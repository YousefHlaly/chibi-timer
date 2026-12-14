"""Draws the cafe nook behind the chibi, and the greenery around the panel.

    python tools/build_room.py        (needs Pillow)

Out: src/ui/sprites/room-{cafe,garden,night}.png   the nook, its window panes left clear
     src/ui/sprites/plants.png                     the desk plant, one cell per finished session
     src/ui/sprites/ivy.png                        the ivy that hangs down the panel

Everything is placed by code with fixed seeds, so a change here redraws the
same leaves. The sky, rain, lamp light, coffee and steam are drawn live: see room.js.
"""
import random
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src/ui/sprites"
W, H = 144, 144
LEFT, RIGHT, TOP = 4, 138, 16          # the nook; its floor is the panel's top edge
WIN = (17, 25, 125, 96)                # the window opening (room.js paints the sky there)
PLANT_W, PLANT_H, PLANT_STAGES = 34, 60, 7

LEAF = {"d": (38, 74, 56), "m": (70, 118, 70), "l": (122, 164, 84), "h": (176, 202, 116)}
THEMES = {
    "cafe": dict(wall=(156, 88, 56), wall2=(142, 77, 49), gap=(120, 63, 42), dado=(92, 54, 40), dado2=(78, 45, 35),
                 wood=(120, 72, 46), hi=(168, 110, 68), lo=(84, 48, 35), line=(50, 29, 26), edge=(248, 238, 218)),
    "garden": dict(wall=(74, 120, 90), wall2=(67, 111, 83), gap=(56, 96, 72), dado=(48, 84, 66), dado2=(41, 73, 58),
                   wood=(150, 100, 62), hi=(194, 142, 90), lo=(108, 68, 45), line=(30, 48, 42), edge=(246, 241, 222)),
    "night": dict(wall=(58, 62, 96), wall2=(52, 55, 87), gap=(44, 46, 74), dado=(42, 42, 68), dado2=(36, 36, 59),
                  wood=(112, 70, 60), hi=(158, 102, 76), lo=(76, 46, 47), line=(26, 24, 44), edge=(240, 229, 214)),
}

# leaves, lit from the top left
IVY = [
    [".hl..", "hllm.", "lmmmd", ".mmd.", "..d.."],
    ["..lh.", ".mllh", "dmmml", ".dmm.", "..d.."],
    [".lm.", "lmmd", ".md."],
    [".ml.", "dmml", ".dm."],
]
BROAD = [
    ["..hhl...", ".hlllmm.", "hllmllmm", "llmllmmd", ".mmmmmd.", "..mmdd.."],
    ["...lhh..", ".mmlllh.", "mmllmllh", "dmmllmll", ".dmmmmm.", "..ddmm.."],
]
TALL = [["..h..", ".hl..", ".hlm.", "hllm.", "hlmmd", "llmmd", ".lmd.", ".lmd.", "..d.."],
        ["..h..", "..lh.", ".mlh.", ".mllh", "dmmlh", "dmmll", ".dml.", ".dml.", "..d.."]]


class Canvas:
    def __init__(self, w, h):
        self.im = Image.new("RGBA", (w, h))
        self.w, self.h = w, h

    def put(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.im.putpixel((x, y), (*c, 255))

    def box(self, x0, y0, x1, y1, c):
        for y in range(y0, y1):
            for x in range(x0, x1):
                self.put(x, y, c)

    def clear(self, x0, y0, x1, y1):
        self.im.paste((0, 0, 0, 0), (x0, y0, x1, y1))

    def stamp(self, art, x, y, pal):
        for j, row in enumerate(art):
            for i, ch in enumerate(row):
                if ch != ".":
                    self.put(x + i, y + j, pal[ch])

    def solid(self):
        px = self.im.load()
        return {(x, y) for y in range(self.h) for x in range(self.w) if px[x, y][3]}


def around(shape, w, h):
    return {(x + a, y + b) for x, y in shape for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))
            if 0 <= x + a < w and 0 <= y + b < h} - shape


def vine(c, r, points, spread, count, arts=IVY):
    """Scatters leaves along a path: dark ones underneath, bright ones on top."""
    spots = []
    for _ in range(count):
        i = r.randrange(len(points) - 1)
        (x0, y0), (x1, y1) = points[i], points[i + 1]
        t = r.random()
        spots.append((x0 + (x1 - x0) * t + r.uniform(-spread, spread), y0 + (y1 - y0) * t + r.uniform(-spread, spread)))
    shades = [dict(LEAF, h=LEAF["m"], l=LEAF["m"], m=LEAF["d"]), dict(LEAF, h=LEAF["l"]), LEAF]
    for n, (x, y) in enumerate(spots):
        art = r.choice(arts)
        c.stamp(art, round(x - len(art[0]) / 2), round(y - len(art) / 2), shades[min(2, n * 3 // count)])


def lamp(c, x, drop, t):
    c.box(x, TOP, x + 1, drop, t["line"])
    c.stamp(["...oooo...", "..oddddo..", ".oddhdddo.", "oddhdddddo", "oooooooooo", "...bwwb...", "....bb...."], x - 5, drop,
            {"o": t["line"], "d": (70, 62, 62), "h": (118, 106, 98), "b": (240, 180, 92), "w": (255, 236, 178)})


def frame(c, x, y, w, h, t, art, pal):
    c.box(x, y, x + w, y + h, t["line"])
    c.box(x + 1, y + 1, x + w - 1, y + h - 1, t["hi"])
    c.box(x + 2, y + 2, x + w - 2, y + h - 2, t["edge"])
    c.stamp(art, x + 2, y + 2, pal)


def room(name):
    t, c, r = THEMES[name], Canvas(W, H), random.Random(7)

    # the wall: bricks, or boards in the garden room
    c.box(LEFT, TOP, RIGHT, H, t["wall"])
    if name == "garden":
        for x in range(LEFT, RIGHT, 9):
            c.box(x, TOP, x + 1, H, t["gap"])
            c.box(x + 1, TOP, x + 2, H, t["wall2"])
    else:
        for k, y in enumerate(range(TOP, H, 6)):
            c.box(LEFT, y, RIGHT, y + 1, t["gap"])
            for x in range(LEFT - (k % 2) * 7, RIGHT, 14):
                if x >= LEFT:
                    c.box(x, y, x + 1, y + 6, t["gap"])
                if r.random() < 0.4:
                    c.box(max(LEFT, x + 1), y + 1, min(RIGHT, x + 14), y + 6, t["wall2"])
    # panelling below the window
    c.box(LEFT, 104, RIGHT, H, t["dado"])
    c.box(LEFT, 104, RIGHT, 106, t["wood"])
    c.box(LEFT, 106, RIGHT, 107, t["line"])
    for x in range(LEFT + 5, RIGHT, 12):
        c.box(x, 107, x + 1, H, t["dado2"])

    # the window, with its bars and sill
    x0, y0, x1, y1 = WIN
    c.box(x0 - 4, y0 - 4, x1 + 4, y1 + 3, t["line"])
    c.box(x0 - 3, y0 - 3, x1 + 3, y1 + 3, t["wood"])
    c.box(x0 - 3, y0 - 3, x1 + 3, y0 - 2, t["hi"])
    c.box(x0 - 1, y0 - 1, x1 + 1, y1 + 1, t["lo"])
    c.clear(x0, y0, x1, y1)
    for x in (x0 + 25, x1 - 28):
        c.box(x, y0, x + 3, y1, t["wood"])
        c.box(x, y0, x + 1, y1, t["hi"])
        c.box(x + 2, y0, x + 3, y1, t["lo"])
    c.box(x0, y0 + 28, x1, y0 + 31, t["wood"])
    c.box(x0, y0 + 28, x1, y0 + 29, t["hi"])
    c.box(x0, y0 + 30, x1, y0 + 31, t["lo"])
    c.box(x0 - 7, y1, x1 + 7, y1 + 4, t["wood"])
    c.box(x0 - 7, y1, x1 + 7, y1 + 1, t["hi"])
    c.box(x0 - 7, y1 + 4, x1 + 7, y1 + 5, t["line"])

    lamp(c, 29, 31, t)
    lamp(c, 115, 39, t)

    # books on the counter, for the coffee to stand on
    for y, w, x, col in ((135, 25, 113, (138, 58, 52)), (130, 22, 115, (62, 98, 92))):
        c.box(x, y, x + w, y + 5, t["line"])
        c.box(x + 1, y + 1, x + w - 1, y + 4, col)
        c.box(x + 4, y + 1, x + 5, y + 4, t["edge"])
        c.box(x + w - 4, y + 1, x + w - 1, y + 4, (232, 214, 178))

    # ivy along the top, spilling over the edge and down both sides
    vine(c, r, [(8, 18), (40, 14), (72, 17), (104, 14), (134, 18)], 3.4, 150)
    vine(c, r, [(8, 18), (7, 40), (8, 62)], 2.8, 70)
    vine(c, r, [(135, 18), (136, 50), (134, 84)], 2.8, 62)
    vine(c, r, [(48, 18), (47, 30)], 2, 12)
    vine(c, r, [(92, 18), (94, 27)], 2, 9)

    # outlined like he is: a dark line, then a cream sticker edge
    shape = c.solid() | {(x, y) for x in range(x0, x1) for y in range(y0, y1)}
    ring = around(shape, W, H)
    for p in ring:
        c.put(*p, t["line"])
    for p in around(shape | ring, W, H):
        c.put(*p, t["edge"])
    c.im.save(OUT / f"room-{name}.png", optimize=True)


def plants():
    """From a sprout to a jungle: one more step per finished session."""
    sheet = Image.new("RGBA", (PLANT_W * PLANT_STAGES, PLANT_H))
    line, pot, pot_hi, pot_lo = (50, 29, 26), (190, 104, 70), (220, 142, 98), (150, 76, 54)
    cx, rim = PLANT_W // 2, PLANT_H - 13
    # (side lean, height, leaf, bright?) in the order they grow in
    stems = [(-3, 8, "s"), (3, 11, "s"), (-7, 16, "b"), (7, 19, "b"), (0, 25, "t"), (-10, 8, "b"), (10, 10, "b"),
             (-6, 28, "b"), (6, 31, "b"), (-11, 20, "t"), (11, 22, "t"), (0, 37, "t"), (-8, 38, "b"), (7, 41, "b")]
    for stage in range(PLANT_STAGES):
        c, r = Canvas(PLANT_W, PLANT_H), random.Random(3)
        grown = stems[: 1 + stage * 2] if stage else stems[:1]
        for lean, up, _ in grown:
            for k in range(up):
                c.put(cx + round(lean * (k / up) ** 1.6), rim - k, LEAF["d"])
        for n, (lean, up, kind) in sorted(enumerate(grown), key=lambda s: -s[1][1]):
            art = {"s": IVY[2 + (lean > 0)], "b": BROAD[lean > 0], "t": TALL[lean > 0]}[kind]
            pal = LEAF if n % 3 else dict(LEAF, h=LEAF["l"], l=LEAF["m"], m=(56, 98, 62))
            c.stamp(art, cx + lean - len(art[0]) // 2, rim - up - len(art) // 2 - 1, pal)
        for p in around(c.solid(), PLANT_W, PLANT_H):
            if p[1] < rim:
                c.put(*p, line)
        c.box(cx - 8, rim, cx + 9, rim + 4, line)
        c.box(cx - 7, rim + 1, cx + 8, rim + 3, pot_hi)
        c.box(cx - 7, rim + 4, cx + 8, rim + 13, line)
        c.box(cx - 6, rim + 4, cx + 7, rim + 12, pot)
        c.box(cx - 6, rim + 4, cx + 7, rim + 5, pot_lo)
        c.box(cx + 4, rim + 5, cx + 7, rim + 12, pot_lo)
        c.box(cx - 5, rim + 6, cx - 4, rim + 10, pot_hi)
        sheet.paste(c.im, (stage * PLANT_W, 0))
    sheet.save(OUT / "plants.png", optimize=True)


def ivy():
    c, r = Canvas(W, 70), random.Random(21)
    vine(c, r, [(4, 5), (5, 26), (3, 44)], 2.2, 30)
    vine(c, r, [(139, 5), (139, 18), (140, 28)], 2, 18)
    for p in around(c.solid(), W, 70):
        c.put(*p, (38, 42, 36))
    c.im.save(OUT / "ivy.png", optimize=True)


if __name__ == "__main__":
    for theme in THEMES:
        room(theme)
    plants()
    ivy()
    (OUT / "room-data.js").write_text(
        "// Written by tools/build_room.py.\n"
        f"export const WINDOW = {list(WIN)};\nexport const PLANT = {[PLANT_W, PLANT_H, PLANT_STAGES]};\n", encoding="utf-8")
