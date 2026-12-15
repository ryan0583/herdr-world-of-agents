#!/usr/bin/env python3
"""Make PNG versions of the footballer sprites for system notifications (which can't show SVG).

Reads the waving-pose SVGs from mods/woa-agents/pixels and writes one transparent PNG per player to
mods/woa-toast/png/NN.png, in this repo. Needs Pillow (pip install pillow). Run it again after the sprites change.
"""
import glob
import os
import re

from PIL import Image

MODS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "mods")
SOURCE = os.path.join(MODS, "woa-agents", "pixels")
TARGET = os.path.join(MODS, "woa-toast", "png")
SCALE = 8
RECTANGLE = re.compile(r'<rect x="(\d+)" y="(\d+)" width="1" height="1" fill="(#[0-9a-fA-F]{6})"/>')
VIEW_BOX = re.compile(r'viewBox="0 0 (\d+) (\d+)"')


def main():
    os.makedirs(TARGET, exist_ok=True)
    written = 0
    for path in sorted(glob.glob(os.path.join(SOURCE, "[0-9][0-9]w1.svg"))):
        with open(path) as handle:
            text = handle.read()
        width, height = map(int, VIEW_BOX.search(text).groups())
        image = Image.new("RGBA", (width * SCALE, height * SCALE), (0, 0, 0, 0))
        for x, y, colour in RECTANGLE.findall(text):
            fill = (int(colour[1:3], 16), int(colour[3:5], 16), int(colour[5:7], 16), 255)
            for dx in range(SCALE):
                for dy in range(SCALE):
                    image.putpixel((int(x) * SCALE + dx, int(y) * SCALE + dy), fill)
        name = os.path.basename(path)[:2]
        image.save(os.path.join(TARGET, f"{name}.png"))
        written += 1
    print(f"wrote {written} notification images to {TARGET}")


if __name__ == "__main__":
    main()
