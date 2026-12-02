#!/usr/bin/env python3
"""Regenerate the app icon set from art/icon-source.png.

    python3 tools/build-icons.py        # needs Pillow: pip3 install Pillow

This is a one-off authoring tool, not a build step - the committed PNGs are
what ships, and nothing at run time needs Python. It exists so the icons are
reproducible instead of being binary blobs nobody can regenerate.

The source is a rounded tile. Two things here are deliberate and easy to get
wrong by hand:

  * The tile's corners are transparent, so simply resizing it would leave the
    corners empty - black on iOS, which renders alpha as black. Instead the
    tile's own vertical gradient is reconstructed and painted underneath, so
    every icon is a full-bleed opaque square that each platform masks itself.

  * The maskable icon insets the tile to 75%, not the usual 80%. Android crops
    maskable icons to a circle, and the wordmark sits low in the artwork where
    that circle has already narrowed - at 80% it clipped.
"""
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "art", "icon-source.png")

if not os.path.exists(SRC):
    sys.exit(f"missing source art: {SRC}")

tile = Image.open(SRC).convert("RGBA")
SIDE = tile.size[0]
if tile.size[0] != tile.size[1]:
    sys.exit(f"source art must be square, got {tile.size[0]}x{tile.size[1]}")

RADIUS = round(SIDE * 0.18)
INSET = max(2, round(SIDE * 0.011))

flat = tile.convert("RGB")


def gradient_row_colour(y):
    """Median of a band down each side, which rejects the artwork that a one-
    or two-column sample kept hitting (leaves, confetti) and streaking on."""
    yy = min(max(y, RADIUS + 2), SIDE - RADIUS - 3)
    xs = list(range(8, 44)) + list(range(SIDE - 44, SIDE - 8))
    cols = [flat.getpixel((x, yy)) for x in xs]
    return tuple(sorted(c[i] for c in cols)[len(cols) // 2] for i in range(3))


RAW = [gradient_row_colour(y) for y in range(SIDE)]
WIN = 31
GRAD = []
for y in range(SIDE):
    chunk = RAW[max(0, y - WIN):min(SIDE, y + WIN + 1)]
    GRAD.append(tuple(sum(c[i] for c in chunk) // len(chunk) for i in range(3)))


def gradient(size, scale=1.0, offset=0):
    g = Image.new("RGB", (size, size))
    d = ImageDraw.Draw(g)
    for y in range(size):
        t = int((y - offset) * SIDE / (size * scale))
        d.line([(0, y), (size, y)], fill=GRAD[min(max(t, 0), SIDE - 1)])
    return g


# Inset the mask: the artwork carries a soft drop shadow at its edge, and
# masking at the true edge baked that in as a grey halo ringing every icon.
mask = Image.new("L", (SIDE, SIDE), 0)
ImageDraw.Draw(mask).rounded_rectangle(
    [INSET, INSET, SIDE - 1 - INSET, SIDE - 1 - INSET], radius=RADIUS - INSET, fill=255
)

base = gradient(SIDE)
base.paste(flat, (0, 0), mask)
base = base.resize((1024, 1024), Image.LANCZOS)


def save(img, name):
    """256 colours costs about 1% mean error with no visible banding, and keeps
    the icon set near the size of the one it replaced - this app precaches
    every byte for offline use, so that matters."""
    path = os.path.join(ROOT, name)
    img.convert("RGB").quantize(
        colors=256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG
    ).save(path, "PNG", optimize=True)
    print(f"  {name:24s} {img.size[0]:>4}x{img.size[1]:<4} {os.path.getsize(path) / 1024:6.1f}K")


print(f"source {SIDE}x{SIDE}, corner radius {RADIUS}px, edge inset {INSET}px")
save(base.resize((512, 512), Image.LANCZOS), "icon-512.png")
save(base.resize((192, 192), Image.LANCZOS), "icon-192.png")
save(base.resize((180, 180), Image.LANCZOS), "apple-touch-icon.png")

S = 512
inner = int(S * 0.75)
off = (S - inner) // 2
mk = gradient(S, scale=inner / S, offset=off)
mk.paste(flat.resize((inner, inner), Image.LANCZOS), (off, off), mask.resize((inner, inner), Image.LANCZOS))
save(mk, "icon-maskable-512.png")

print("\nRemember to bump CACHE_VERSION in sw.js, or devices keep the old icons.")
