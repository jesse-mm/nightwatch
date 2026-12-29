#!/usr/bin/env python3
"""Draw the NightWatch icon: NW in a walnut frame that hangs on a green wall.

Writes the store icons (144, 80 and 48 px), the watch menu icon (25 px) and an SVG
of the design. Only colors from the Pebble's 64-color palette are used, so the
watch shows the icons without dithering. The 144 px icon is drawn from the
design at 4x and reduced. The 80, 48 and 25 px icons are pixel art, because a plain
reduction makes the letters and the cord muddy. Needs Pillow (with FreeType
that reads WOFF2, as in the Pillow wheels) and the Figtree font in site/fonts.

    python3 scripts/make-icon.py
"""

import base64
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT = ROOT / "site/fonts/figtree-latin-f96cbb.woff2"
DOCS = ROOT / "docs/images/icon"
MENU_ICON = ROOT / "watchface/resources/images/menu-icon.png"

# Pebble palette colors
WALL = (0, 85, 85)        # gallery green, as on the settings page
DARK = (85, 0, 0)         # walnut, dark
MID = (170, 85, 0)        # walnut
LIGHT = (255, 170, 85)    # walnut liner, and the cord
CANVAS = (255, 255, 170)  # cream

# The 144 px design: frame box, rules from the outside in, letters.
FX, FY, FW, FH = 8, 18, 128, 124
RULES = [(0, 7), (10, 3), (17, 1)]  # (inset, width), all DARK, MID, DARK
RULE_COLORS = [DARK, MID, DARK]
LINER = 17                           # canvas starts this far inside the frame
FONT_SIZE, FONT_WEIGHT, LETTER_SPACING = 40, 800, 2

# NW for the 25 px icon, by hand.
GLYPH_25 = [
    "##..##.##....##",
    "###.##.##....##",
    "###.##.##.##.##",
    "######.##.##.##",
    "##.###.########",
    "##.###.###..###",
    "##..##.##....##",
]


def hex_color(c):
    return "#%02X%02X%02X" % c


def snap(img):
    """Give every pixel the nearest of the icon's own colors, so edges stay crisp."""
    colors = (WALL, DARK, MID, LIGHT, CANVAS)
    out = img.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            p = px[x, y]
            px[x, y] = min(colors, key=lambda c: sum((a - b) ** 2 for a, b in zip(p, c)))
    return out


def cord_points(scale):
    """The twisted cord: two strands that cross, as two cubic curves."""
    def bezier(p0, p1, p2, p3, steps=24):
        out = []
        for i in range(steps + 1):
            t = i / steps
            u = 1 - t
            out.append(tuple(
                (u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k]) * scale
                for k in range(2)))
        return out
    return [bezier((70, 0), (66, 5), (78, 9), (72, 18)), bezier((74, 0), (78, 5), (66, 9), (72, 18))]


def draw_144():
    k = 4  # draw at 4x, then reduce
    img = Image.new("RGB", (144 * k, 144 * k), WALL)
    d = ImageDraw.Draw(img)
    for strand in cord_points(k):
        d.line(strand, fill=LIGHT, width=2 * k)
    d.rectangle([67 * k, 0, 77 * k - 1, 3 * k - 1], fill=LIGHT)
    d.rectangle([FX * k, FY * k, (FX + FW) * k - 1, (FY + FH) * k - 1], fill=LIGHT)
    d.rectangle([(FX + LINER) * k, (FY + LINER) * k, (FX + FW - LINER) * k - 1, (FY + FH - LINER) * k - 1], fill=CANVAS)
    for (inset, width), color in zip(RULES, RULE_COLORS):
        for i in range(width * k):
            o = inset * k + i
            d.rectangle([FX * k + o, FY * k + o, (FX + FW) * k - 1 - o, (FY + FH) * k - 1 - o], outline=color)
    font = ImageFont.truetype(str(FONT), FONT_SIZE * k)
    font.set_variation_by_axes([FONT_WEIGHT])
    n_adv = font.getlength("N")
    w_adv = font.getlength("W")
    total = n_adv + LETTER_SPACING * k + w_adv
    x = (FX + FW / 2) * k - total / 2
    baseline = (FY + FH / 2 + FONT_SIZE * 0.36) * k
    # The letters go on as a mask with a hard edge, so they get no fringe.
    mask = Image.new("L", img.size, 0)
    m = ImageDraw.Draw(mask)
    m.text((x, baseline), "N", font=font, fill=255, anchor="ls")
    m.text((x + n_adv + LETTER_SPACING * k, baseline), "W", font=font, fill=255, anchor="ls")
    icon = snap(img.resize((144, 144), Image.BOX))
    letters = mask.resize((144, 144), Image.BOX).point(lambda v: 255 if v >= 100 else 0)
    icon.paste(DARK, (0, 0), letters)
    return icon


def glyph_48():
    """NW for 48 px, stroke by stroke: 2 px stems, cap height 11."""
    h = 11
    n = [[False] * 9 for _ in range(h)]
    for y in range(h):
        for x in (0, 1, 7, 8):
            n[y][x] = True
        p = round(2 + y * 4 / (h - 1))
        for x in (p, p + 1):
            if x <= 6:
                n[y][x] = True
    w = [[False] * 14 for _ in range(h)]
    for y in range(h):
        a = round(y * 3 / (h - 1))       # outer stroke
        b = round(6 - y * 3 / (h - 1))   # inner stroke, from the middle apex
        for x in (a, a + 1, b, b + 1):
            w[y][x] = True
            w[y][13 - x] = True
    return [n[y] + [False, False] + w[y] for y in range(h)]


def glyph_80():
    """NW for 80 px: the letters of the design with a hard edge."""
    k = 8  # draw at 8x, then reduce
    font = ImageFont.truetype(str(FONT), 23 * k)
    font.set_variation_by_axes([FONT_WEIGHT])
    mask = Image.new("L", (60 * k, 30 * k), 0)
    d = ImageDraw.Draw(mask)
    d.text((2 * k, 24 * k), "N", font=font, fill=255, anchor="ls")
    d.text((3 * k + font.getlength("N"), 24 * k), "W", font=font, fill=255, anchor="ls")
    mask = mask.resize((60, 30), Image.BOX).point(lambda v: 255 if v >= 110 else 0)
    mask = mask.crop(mask.getbbox())
    return [[mask.getpixel((x, y)) > 0 for x in range(mask.width)] for y in range(mask.height)]


def draw_pixel(size, frame, rules, glyph):
    """A small icon as pixel art: cord with a dark outline, frame rules, NW."""
    img = Image.new("RGB", (size, size), WALL)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = frame
    core = [size // 2] if size % 2 else [size // 2 - 1, size // 2]
    cap = 2
    d.line([(core[0] - cap, 0), (core[-1] + cap, 0)], fill=MID)
    for y in range(1, y0):
        d.point((core[0] - 1, y), fill=DARK)
        d.point((core[-1] + 1, y), fill=DARK)
        for x in core:
            d.point((x, y), fill=LIGHT)
    i = 0
    for color, width in rules:
        for _ in range(width):
            d.rectangle([x0 + i, y0 + i, x1 - i, y1 - i], outline=color)
            i += 1
    d.rectangle([x0 + i, y0 + i, x1 - i, y1 - i], fill=CANVAS)
    gx = (x0 + x1 + 1 - len(glyph[0])) // 2
    gy = (y0 + y1 + 1 - len(glyph)) // 2
    for y, row in enumerate(glyph):
        for x, on in enumerate(row):
            if on:
                img.putpixel((gx + x, gy + y), DARK)
    return img


def svg():
    font = base64.b64encode(FONT.read_bytes()).decode()
    paths = " ".join(
        "M" + " L".join("%g %g" % p for p in strand[::4] + [strand[-1]]) for strand in cord_points(1))
    rules = "".join(
        '<rect x="%g" y="%g" width="%g" height="%g" fill="none" stroke="%s" stroke-width="%d"/>'
        % (FX + inset + width / 2, FY + inset + width / 2, FW - 2 * inset - width, FH - 2 * inset - width,
           hex_color(color), width)
        for (inset, width), color in zip(RULES, RULE_COLORS))
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="144" height="144">'
        '<style>@font-face{font-family:Figtree;font-weight:300 900;'
        'src:url(data:font/woff2;base64,%s) format("woff2")}</style>' % font
        + '<rect width="144" height="144" fill="%s"/>' % hex_color(WALL)
        + '<path d="%s" stroke="%s" stroke-width="2" fill="none"/>' % (paths, hex_color(LIGHT))
        + '<rect x="67" y="0" width="10" height="3" fill="%s"/>' % hex_color(LIGHT)
        + '<rect x="%d" y="%d" width="%d" height="%d" fill="%s"/>' % (FX, FY, FW, FH, hex_color(LIGHT))
        + '<rect x="%d" y="%d" width="%d" height="%d" fill="%s"/>'
        % (FX + LINER, FY + LINER, FW - 2 * LINER, FH - 2 * LINER, hex_color(CANVAS))
        + rules
        + '<text x="%g" y="%g" text-anchor="middle" font-family="Figtree" font-weight="%d" font-size="%d" '
          'letter-spacing="%d" fill="%s">NW</text></svg>\n'
        % (FX + FW / 2 + LETTER_SPACING / 2, FY + FH / 2 + FONT_SIZE * 0.36, FONT_WEIGHT, FONT_SIZE,
           LETTER_SPACING, hex_color(DARK)))


def main():
    DOCS.mkdir(parents=True, exist_ok=True)
    MENU_ICON.parent.mkdir(parents=True, exist_ok=True)
    rules = [(DARK, 2), (LIGHT, 1), (MID, 1), (LIGHT, 1), (DARK, 1)]
    icon_48 = draw_pixel(48, (2, 6, 45, 46), rules, glyph_48())
    rules_80 = [(DARK, 4), (LIGHT, 2), (MID, 2), (LIGHT, 1), (DARK, 1)]
    icon_80 = draw_pixel(80, (4, 10, 75, 78), rules_80, glyph_80())
    glyph_25 = [[c == "#" for c in row] for row in GLYPH_25]
    icon_25 = draw_pixel(25, (1, 3, 23, 24), [(DARK, 1), (LIGHT, 1), (MID, 1)], glyph_25)
    draw_144().save(DOCS / "icon-144.png", optimize=True)
    icon_80.save(DOCS / "icon-80.png", optimize=True)
    icon_48.save(DOCS / "icon-48.png", optimize=True)
    icon_25.save(DOCS / "icon-25.png", optimize=True)
    icon_25.save(MENU_ICON, optimize=True)
    (DOCS / "icon.svg").write_text(svg())
    for path in (DOCS / "icon-144.png", DOCS / "icon-80.png", DOCS / "icon-48.png", DOCS / "icon-25.png", MENU_ICON, DOCS / "icon.svg"):
        print(path.relative_to(ROOT))


if __name__ == "__main__":
    main()
