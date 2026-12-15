#!/usr/bin/env python3
"""Make a footballer wear another footballer's kit, for sub-agents (same team as their parent agent).

Usage:
  team_kit.py <player> <kit>      e.g. team_kit.py 03 01

Writes pixels/team/<player>k<kit><pose>.svg for every pose (none, a, b, w1, w2): the player's own hair and
skin, with the kit player's shirt, shorts, socks and boots. Skips poses that already exist. Prints the
sprite name to use ("team/03k01").

How: in each 13x13 sprite the head is rows 0-4, so the colours there are that player's hair, skin and eyes.
A pixel in one of the player's own colours stays; every other pixel is taken from the kit sprite in the
same pose (the body shapes are the same for every player, only the colours differ).
"""
import os
import re
import sys

PIXELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pixels")
POSES = ["", "a", "b", "w1", "w2"]
RECT = re.compile(r'<rect x="(\d+)" y="(\d+)" width="1" height="1" fill="(#[0-9a-fA-F]{6})"/>')


def read(name):
    with open(os.path.join(PIXELS, f"{name}.svg")) as handle:
        text = handle.read()
    return {(int(x), int(y)): colour for x, y, colour in RECT.findall(text)}


def body_colours(player):
    return {colour for (x, y), colour in read(player).items() if y <= 4}


def main(arguments):
    if len(arguments) != 2 or not all(re.fullmatch(r"\d\d", value) for value in arguments):
        print(__doc__)
        return 2
    player, kit = arguments
    own = body_colours(player)
    theirs = body_colours(kit)
    folder = os.path.join(PIXELS, "team")
    os.makedirs(folder, exist_ok=True)
    for pose in POSES:
        target = os.path.join(folder, f"{player}k{kit}{pose}.svg")
        if os.path.exists(target):
            continue
        player_pixels = read(player + pose)
        kit_pixels = read(kit + pose)
        merged = {}
        for position in set(player_pixels) | set(kit_pixels):
            mine = player_pixels.get(position)
            other = kit_pixels.get(position)
            if mine in own:
                merged[position] = mine
            elif other is not None and other not in theirs:
                merged[position] = other
            elif mine is not None:
                merged[position] = mine
        rects = "".join(
            f'<rect x="{x}" y="{y}" width="1" height="1" fill="{merged[(x, y)]}"/>'
            for (x, y) in sorted(merged, key=lambda position: (position[1], position[0]))
        )
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 13 13" shape-rendering="crispEdges">{rects}</svg>\n'
        # Write then rename, so the panel never loads a half-written file.
        with open(target + ".tmp", "w") as handle:
            handle.write(svg)
        os.replace(target + ".tmp", target)
    print(f"team/{player}k{kit}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
