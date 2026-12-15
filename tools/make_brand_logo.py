#!/usr/bin/env python3
"""Make the HERDR lettering for the woa-brand mod: chrome-style gradient letters.

Each letter has a coloured top, a bright "horizon" line, a dark band under it and a lighter reflection at the bottom,
with a dark outline and a drop shadow. Writes mods/woa-brand/herdr.png (transparent) in this repo. Needs Pillow
(pip install pillow). Change LETTERS to change the word or its colours, then run it again.
"""
import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

BRAND = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "mods", "woa-brand")
FONT = os.path.join(BRAND, "fonts", "Jersey15-Regular.ttf")
TARGET = os.path.join(BRAND, "herdr.png")
LETTERS = [("H", (240, 0, 0)), ("E", (255, 200, 0)), ("R", (69, 162, 0)), ("D", (58, 112, 255)), ("R", (240, 0, 0))]
SIZE = 112  # px, drawn big; the mod shrinks it
GAP = 6
OUTLINE = 6
SHADOW = (8, 8)


def mix(first, second, amount):
    return tuple(round(a + (b - a) * amount) for a, b in zip(first, second))


def ramp(stops, position):
    """stops: [(position, colour)] sorted; linear between them."""
    for (start, first), (end, second) in zip(stops, stops[1:]):
        if position <= end:
            return mix(first, second, (position - start) / (end - start) if end > start else 0)
    return stops[-1][1]


def gradient(height, colour):
    light = mix(colour, (255, 255, 255), 0.6)
    dark = mix(colour, (0, 0, 24), 0.6)
    # One smooth sweep, no hard step: bright top, the letter's colour, a dark middle, then a lighter reflection.
    stops = [
        (0.0, light), (0.22, colour), (0.5, dark), (0.68, (40, 40, 80)), (1.0, (170, 170, 210)),
    ]
    image = Image.new("RGB", (1, height))
    for y in range(height):
        image.putpixel((0, y), ramp(stops, y / (height - 1)))
    return image


def main():
    font = ImageFont.truetype(FONT, SIZE)
    # One shared vertical extent, so every letter's horizon lines up.
    top = min(font.getbbox(letter)[1] for letter, _ in LETTERS)
    bottom = max(font.getbbox(letter)[3] for letter, _ in LETTERS)
    height = bottom - top
    widths = [round(font.getlength(letter)) for letter, _ in LETTERS]
    pad = OUTLINE + max(SHADOW) + 2
    width = sum(widths) + GAP * (len(LETTERS) - 1) + pad * 2
    canvas_size = (width, height + pad * 2)

    fill = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    mask_all = Image.new("L", canvas_size, 0)
    x = pad
    for (letter, colour), advance in zip(LETTERS, widths):
        mask = Image.new("L", canvas_size, 0)
        ImageDraw.Draw(mask).text((x, pad - top), letter, font=font, fill=255)
        colours = gradient(height, colour).resize((canvas_size[0], height))
        layer = Image.new("RGB", canvas_size, (0, 0, 0))
        layer.paste(colours, (0, pad))
        fill.paste(layer, (0, 0), mask)
        mask_all = ImageChops.lighter(mask_all, mask)
        x += advance + GAP

    outline_mask = mask_all.filter(ImageFilter.MaxFilter(OUTLINE * 2 + 1))
    result = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    shadow = Image.new("RGBA", canvas_size, (0, 0, 16, 200))
    result.paste(shadow, SHADOW, outline_mask)
    result.paste(Image.new("RGBA", canvas_size, (4, 4, 28, 255)), (0, 0), outline_mask)
    result.paste(fill, (0, 0), mask_all)
    result = result.crop(result.getbbox())
    result.save(TARGET)
    print(f"wrote {TARGET} ({result.width}x{result.height})")


if __name__ == "__main__":
    main()
