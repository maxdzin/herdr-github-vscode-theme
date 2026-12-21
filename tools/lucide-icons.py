#!/usr/bin/env python3
"""Writes the Lucide icons the vscode mod uses into mods/vscode/icons/.

Source: a clone of the Lucide repository (https://github.com/lucide-icons/lucide), whose
icons/<name>.svg files are copied. By default it's ../lucide-icons, next to this theme folder.

Usage:
  python3 tools/lucide-icons.py [--lucide <lucide repo>] [--out <icons dir>] [--stroke 1.5]

Each icon keeps its Lucide name (bot.svg, loader-circle.svg, ...) and Lucide's markup; only
stroke-width changes (1.5 here, Lucide's own is 2). Icons draw in currentColor, so
Herdr's svg() tints them.
"""
import argparse
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent

# Every icon the mod draws, by Lucide name. Add a name here, then use icon("<name>") in the mod.
ICONS = [
    # activity bar
    "layout-list", "folder-tree", "git-graph", "settings",
    # title bar
    "arrow-left", "arrow-right", "search", "bot", "chevron-down",
    "panel-left-close", "panel-left-open", "panel-left", "panel-left-dashed", "panel-bottom", "panel-bottom-dashed", "minus", "square", "copy", "x",
    # tabs, breadcrumbs, menus
    "plus", "square-dashed-plus", "columns-2-plus-right", "rows-2-plus-bottom", "ellipsis", "chevron-right", "git-branch", "maximize-2", "minimize-2",
    "loader-circle", "check",
    # source control
    "undo-2", "file-symlink", "folder", "folder-open", "file", "refresh-cw", "rotate-cw", "cloud-upload", "arrow-up", "arrow-down",
    # status bar
    "chevrons-right-left", "server", "circle-exclamation-point", "circle-check", "gallery-horizontal-end",
    "terminal", "bell", "lock",
    # explorer (agents sort)
    "layers", "clock",
]


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--lucide", type=Path, default=HERE.parent / "lucide-icons", help="Lucide repository clone")
    ap.add_argument("--out", type=Path, default=HERE / "mods/vscode/icons", help="where to write the SVGs")
    ap.add_argument("--stroke", default="1.5", help="stroke width (Lucide's own is 2)")
    a = ap.parse_args()

    src = a.lucide / "icons"
    if not src.is_dir():
        sys.exit(f"no Lucide icons at {src}: clone https://github.com/lucide-icons/lucide there or pass --lucide")
    missing = [n for n in ICONS if not (src / f"{n}.svg").is_file()]
    if missing:
        sys.exit("not in this Lucide checkout: " + " ".join(missing))

    a.out.mkdir(parents=True, exist_ok=True)
    for name in ICONS:
        svg = (src / f"{name}.svg").read_text()
        svg = re.sub(r'stroke-width="[\d.]+"', f'stroke-width="{a.stroke}"', svg)
        # One line: Lucide's files are pretty-printed.
        svg = re.sub(r"\s*\n\s*", " ", svg).replace("> <", "><").replace(" />", "/>").replace(" >", ">").strip()
        (a.out / f"{name}.svg").write_text(svg + "\n")

    try:
        rev = subprocess.run(["git", "-C", str(a.lucide), "log", "-1", "--format=%h %cs"],
                             capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        rev = "unknown revision"
    print(f"wrote {len(ICONS)} icons to {a.out} (Lucide {rev}, stroke {a.stroke})")
    stale = sorted(p.name for p in a.out.glob("*.svg") if p.stem not in ICONS)
    if stale:
        print("not in the list (delete if unused):", " ".join(stale))


if __name__ == "__main__":
    main()
