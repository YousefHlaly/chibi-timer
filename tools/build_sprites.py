"""Builds the chibi's sprite atlases (one per skin) from the source art.

    python tools/build_sprites.py        (needs Pillow, and ffmpeg on the PATH)

In:  art/chibi-typing.webp    the 24-pose typing loop, transparent, stored at 2x
     art/typing-cream.mp4     the same loop in the cream colours, on black
     art/poses/*.png          hand-drawn poses, redrawn here as pixel art
Out: src/ui/sprites/{ink,cream}.png and src/ui/sprites/atlas.js

Everything is stored at 1x: one image pixel is one art pixel.
"""
import json
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ART, OUT = ROOT / "art", ROOT / "src/ui/sprites"
CW, CH, COLS, FRAMES = 96, 110, 6, 24
ATLAS_W = CW * COLS

# the poses are drawn bigger than the typing loop: this brings the heads level
POSE_SCALE = 0.79
WIDE_SCALE = 0.72  # lying down, he'd be wider than the widget

INK = {
    "navy": (41, 47, 78), "slate": (57, 61, 83), "white": (250, 250, 251),
    "light": (216, 218, 226), "grey": (171, 173, 186), "mid": (118, 122, 146),
}
CREAM = {
    "navy": (29, 28, 56), "slate": (29, 28, 56), "white": (249, 245, 235),
    "light": (245, 203, 198), "grey": (185, 189, 222), "mid": (96, 98, 150),
}
PINK = (240, 138, 144)
SHADOW = (*INK["navy"], 90)


def nearest(rgb, palette):
    return min(palette, key=lambda n: sum((a - b) ** 2 for a, b in zip(rgb, palette[n])))


def grow(mask, w, h):
    """Every empty pixel that touches a filled one."""
    ring = set()
    for x, y in mask:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (x + dx, y + dy)
            if p not in mask and 0 <= p[0] < w and 0 <= p[1] < h:
                ring.add(p)
    return ring


def pixelise(path, scale):
    """A smooth pose as {skin: image}: palette colours, sticker outline, hard shadow."""
    src = Image.open(path).convert("RGBA")
    # premultiply, so the transparent surroundings don't bleed into the edges
    pre = src.convert("RGBa").resize((round(src.width * scale), round(src.height * scale)), Image.LANCZOS).convert("RGBA")
    w, h = pre.width + 4, pre.height + 4
    names = {}
    for y in range(pre.height):
        for x in range(pre.width):
            r, g, b, a = pre.getpixel((x, y))
            if a >= 120:
                names[(x + 1, y + 1)] = nearest((r, g, b), INK)
    ring = grow(set(names), w, h)
    solid = set(names) | ring
    out = {}
    for skin, pal in (("ink", INK), ("cream", CREAM)):
        im = Image.new("RGBA", (w, h))
        for x, y in solid:
            if x + 2 < w and y + 2 < h:
                im.putpixel((x + 2, y + 2), SHADOW)
        for p in ring:
            im.putpixel(p, (*pal["white"], 255))
        for p, n in names.items():
            im.putpixel(p, (*pal[n], 255))
        out[skin] = im
    return out


def split_blobs(im):
    """The chibi himself, and the loose bits around him (notes, z's, tapping lines)."""
    solid = {(x, y) for y in range(im.height) for x in range(im.width) if im.getpixel((x, y))[3] == 255}
    best = set()
    while solid:
        todo, blob = [solid.pop()], set()
        while todo:
            x, y = todo.pop()
            blob.add((x, y))
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    p = (x + dx, y + dy)
                    if p in solid:
                        solid.remove(p)
                        todo.append(p)
        best = max(best, blob, key=len)
    rest = {(x, y) for y in range(im.height) for x in range(im.width) if im.getpixel((x, y))[3] == 255} - best
    return with_shadow(im, best), with_shadow(im, rest) if rest else None


def with_shadow(im, pixels):
    out = Image.new("RGBA", im.size)
    for x, y in pixels:
        if x + 2 < im.width and y + 2 < im.height:
            out.putpixel((x + 2, y + 2), SHADOW)
    for p in pixels:
        out.putpixel(p, im.getpixel(p))
    return out


def typing_frames():
    sheet = Image.open(ART / "chibi-typing.webp").convert("RGBA")
    sheet = sheet.resize((sheet.width // 2, sheet.height // 2), Image.NEAREST)
    ink = [sheet.crop((i % COLS * CW, i // COLS * CH, i % COLS * CW + CW, i // COLS * CH + CH)) for i in range(FRAMES)]

    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(ART / "typing-cream.mp4"), "-vf", "select=eq(mod(n\\,3)\\,1)",
                        "-fps_mode", "passthrough", f"{tmp}/%02d.png"], check=True)
        film = []
        for i in range(FRAMES):
            big = Image.open(f"{tmp}/{i + 1:02d}.png").convert("RGB")
            # the video is the pixel art at 8x: read the middle of every block
            small = Image.new("RGB", (135, 135))
            for y in range(135):
                for x in range(135):
                    small.putpixel((x, y), big.getpixel((x * 8 + 4, y * 8 + 4)))
            film.append(small)

    # where the sheet's crop sits inside the video frame
    white = [(x, y) for y in range(CH) for x in range(CW) if ink[0].getpixel((x, y))[:3] == INK["white"]]
    _, ox, oy = max(
        (sum(1 for x, y in white if 0 <= x + dx < 135 and 0 <= y + dy < 135 and min(film[0].getpixel((x + dx, y + dy))) > 200), dx, dy)
        for dx in range(0, 40) for dy in range(0, 26))

    film_pal = {**CREAM, "pink": PINK}
    cream = []
    for f, small in zip(ink, film):
        im = Image.new("RGBA", f.size)
        for y in range(CH):
            for x in range(CW):
                r, g, b, a = f.getpixel((x, y))
                if a == 255:
                    n = nearest(small.getpixel((x + ox, y + oy)), film_pal)
                    im.putpixel((x, y), (*film_pal[n], 255))
                elif a:
                    im.putpixel((x, y), (r, g, b, a))
        cream.append(im)
    return {"ink": ink, "cream": cream}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    frames = typing_frames()

    # the blink is one frame of the loop; its best match with open eyes is him at rest
    blink = 13
    clean = [split_blobs(f)[0] for f in frames["ink"]]
    diff = lambda i: sum(a != b for a, b in zip(clean[i].get_flattened_data(), clean[blink].get_flattened_data()))
    rest = min((i for i in range(FRAMES) if i != blink), key=diff)

    cells = [(f"type{i}", {s: frames[s][i] for s in frames}) for i in range(FRAMES)]
    cells += [(n, {s: split_blobs(frames[s][i])[0] for s in frames}) for n, i in (("idle", rest), ("blink", blink))]
    for path in sorted((ART / "poses").glob("*.png")):
        wide = Image.open(path).width > 150
        parts = {s: split_blobs(im) for s, im in pixelise(path, WIDE_SCALE if wide else POSE_SCALE).items()}
        cells.append((path.stem, {s: p[0] for s, p in parts.items()}))
        # drawn over the pose, and bobbed separately
        if parts["ink"][1]:
            cells.append((f"{path.stem}+", {s: p[1] for s, p in parts.items()}))

    atlas, x, y, row = {}, 0, 0, 0
    for name, art in cells:
        w, h = art["ink"].size
        if x + w > ATLAS_W:
            x, y, row = 0, y + row, 0
        atlas[name] = [x, y, w, h]
        x, row = x + w, max(row, h)
    for skin in frames:
        sheet = Image.new("RGBA", (ATLAS_W, y + row))
        for name, art in cells:
            sheet.paste(art[skin], tuple(atlas[name][:2]))
        sheet.save(OUT / f"{skin}.png", optimize=True)
        print(skin, sheet.size, (OUT / f"{skin}.png").stat().st_size, "bytes")

    (OUT / "atlas.js").write_text(
        "// Written by tools/build_sprites.py: where each pose sits in the sheets, as [x, y, w, h].\n"
        f"export const ATLAS = {json.dumps(atlas)};\n", encoding="utf-8")

    # the app and tray icon: his face, square
    x, y, _, _ = atlas["idle"]
    face = Image.open(OUT / "ink.png").crop((x + 13, y + 1, x + 13 + 74, y + 75))
    tile = Image.new("RGBA", (80, 80), (122, 164, 84, 255))
    for cx in (0, 1, 78, 79):
        for cy in (0, 1, 78, 79):
            if (cx in (0, 79)) or (cy in (0, 79)):
                tile.putpixel((cx, cy), (0, 0, 0, 0))
    tile.alpha_composite(face, (3, 6))
    big = tile.resize((640, 640), Image.NEAREST)
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    (ROOT / "build").mkdir(exist_ok=True)
    big.resize((256, 256), Image.LANCZOS).save(ROOT / "build/icon.ico", sizes=[(n, n) for n in sizes])
    big.resize((32, 32), Image.LANCZOS).save(ROOT / "src/tray.png")
    print("rest frame", rest)


if __name__ == "__main__":
    main()
