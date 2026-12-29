#!/usr/bin/env python3
"""Make the animated store screenshots: three paintings that dissolve into each other.

Writes docs/images/screenshots/<platform>/dissolve.gif for the four watches, at
the exact size the Pebble app store asks for, from the emulator screenshots in
the same folder. The pixels change in the order they do on the watch
(scatter() in watchface/src/c/main.c); the time stays, as it does there.
Needs Pillow.

    python3 scripts/store-gif.py
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "docs/images/screenshots"
PLATFORMS = ["basalt", "chalk", "emery", "gabbro"]
PAINTINGS = ["2-milkmaid", "1-night-watch", "4-jewish-bride"]

HOLD_MS = 2200   # a finished painting
STEPS = 16       # frames in one dissolve
STEP_MS = 60     # browsers slow down anything under 20 ms

KEYS = (0x7F4A7C15, 0x2545F491, 0x9E3779B9, 0x6C8E9CF5)


def scatter_order(n):
    """Pixel positions in the order the watch fills them; same as scatter.js."""
    half = 1
    while 1 << (2 * half) < n:
        half += 1
    mask = (1 << half) - 1
    order = []
    for k in range(n):
        x = k
        while True:
            left, right = x >> half, x & mask
            for key in KEYS:
                f = (((right + key) & 0xFFFFFFFF) * 0x9E3779B1 & 0xFFFFFFFF) >> (32 - half)
                left, right = right, left ^ f
            x = left << half | right
            if x < n:
                break
        order.append(x)
    return order


def make(platform):
    shots = [Image.open(SHOTS / platform / f"{name}.png").convert("RGBA") for name in PAINTINGS]
    size = shots[0].size
    # One palette for all frames. Index 0 is see-through: the corners of a round screen.
    raw = [shot.tobytes() for shot in shots]
    pixels = [[tuple(b[i:i + 3]) if b[i + 3] else None for i in range(0, len(b), 4)] for b in raw]
    colors = sorted({p for shot in pixels for p in shot if p})
    index = {None: 0, **{c: i + 1 for i, c in enumerate(colors)}}
    paintings = [bytes(index[p] for p in shot) for shot in pixels]
    palette = [0, 0, 0] + [v for c in colors for v in c]

    def frame(data):
        img = Image.frombytes("P", size, bytes(data))
        img.putpalette(palette)
        return img

    order = scatter_order(size[0] * size[1])
    frames, times = [], []
    for i, painting in enumerate(paintings):
        frames.append(frame(painting))
        times.append(HOLD_MS)
        now, following = bytearray(painting), paintings[(i + 1) % len(paintings)]
        for step in range(STEPS - 1):  # the last step is the next painting itself
            for at in order[len(order) * step // STEPS:len(order) * (step + 1) // STEPS]:
                now[at] = following[at]
            frames.append(frame(now))
            times.append(STEP_MS)
    out = SHOTS / platform / "dissolve.gif"
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=times, loop=0,
                   transparency=0, disposal=1, optimize=False)
    print(f"{out.relative_to(ROOT)}: {size[0]}x{size[1]}, {len(frames)} frames, "
          f"{sum(times) / 1000:.1f} s, {out.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    for name in PLATFORMS:
        make(name)
