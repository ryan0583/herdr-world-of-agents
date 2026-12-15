#!/usr/bin/env python3
"""Record that one Herdr agent was spun out of another, so the agents panel nests it under its parent.

Usage:
  link_child.py <child terminal> <parent terminal>   link them
  link_child.py <child terminal> --unlink            remove the link

Links live in <Herdr home>/data/woa-agent-links.json as {"links": {"<child>": "<parent>"}}. The panel reads that
file every few seconds and ignores links whose terminals are gone.
"""
import json
import os
import sys

from common import LINKS_PATH


def read_links():
    try:
        with open(LINKS_PATH) as handle:
            links = json.load(handle).get("links", {})
        return links if isinstance(links, dict) else {}
    except (OSError, ValueError):
        return {}


def main(arguments):
    if len(arguments) != 2:
        print(__doc__)
        return 2
    child, parent = arguments
    links = read_links()
    if parent == "--unlink":
        links.pop(child, None)
    elif child == parent:
        print(json.dumps({"error": "an agent can't be its own parent"}))
        return 1
    else:
        links[child] = parent
    os.makedirs(os.path.dirname(LINKS_PATH), exist_ok=True)
    temporary = f"{LINKS_PATH}.tmp"
    with open(temporary, "w") as handle:
        json.dump({"links": links}, handle, indent=2)
        handle.write("\n")
    os.replace(temporary, LINKS_PATH)
    print(json.dumps({"links": len(links)}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
