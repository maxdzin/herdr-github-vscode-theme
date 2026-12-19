#!/usr/bin/env python3
"""Build Herdr themes (themes/github-*.json) from every GitHub VS Code theme.

The source is a clone of github.com/primer/github-vscode-theme with `npm install && npm run build`
done, which writes all nine themes to its themes/ folder (only the classic light.json and dark.json
are committed). Each Herdr theme is named after its source file: "GitHub Light" (light.json) is
github-light, "GitHub Dark Dimmed" (dark-dimmed.json) is github-dark-dimmed, and so on.

The tables below say which VS Code key feeds each Herdr color, the same key for every theme; a
list is a fallback chain, as VS Code itself falls back when a theme leaves a key out. The VSCODE
table holds the colors the mod draws with that Herdr has no name for: Herdr refuses unknown fields
in a theme file, so they go to mods/vscode/vscode-colors.js, keyed by theme name, and the mod picks
the active theme's.
"""
import argparse
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent.parent

# Herdr theme name: (source file, the theme's name in it). The classic pair first.
VARIANTS = {
    "github-light": ("light.json", "GitHub Light"),
    "github-dark": ("dark.json", "GitHub Dark"),
    "github-light-default": ("light-default.json", "GitHub Light Default"),
    "github-dark-default": ("dark-default.json", "GitHub Dark Default"),
    "github-dark-dimmed": ("dark-dimmed.json", "GitHub Dark Dimmed"),
    "github-light-high-contrast": ("light-high-contrast.json", "GitHub Light High Contrast"),
    "github-dark-high-contrast": ("dark-high-contrast.json", "GitHub Dark High Contrast"),
    "github-light-colorblind": ("light-colorblind.json", "GitHub Light Colorblind"),
    "github-dark-colorblind": ("dark-colorblind.json", "GitHub Dark Colorblind"),
}

# Herdr colors are opaque. A translucent VS Code color is laid over what VS Code draws it on:
# list colors over the side bar, everything else over the editor.
BASE = {"list.": "sideBar.background"}

# Herdr's terminal colors.
TERMINAL = {
    "background": "editor.background",
    "foreground": "terminal.foreground",
    "selection": "editor.selectionBackground",  # translucent: laid over editor.background
    "cursor": ["terminalCursor.foreground", "editorCursor.foreground"],
}
ANSI = [f"terminal.ansi{n}" for n in ("Black", "Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "White")]
ANSI += [f"terminal.ansiBright{n}" for n in ("Black", "Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "White")]

# Herdr's panel colors.
COLORS = {
    "background": "editor.background",
    "surface": "editor.background",
    "canvas": "sideBar.background",
    "chrome": "sideBar.background",
    "popover": "quickInput.background",
    "raised": "input.background",
    "hover": "list.hoverBackground",
    "selected": "list.activeSelectionBackground",
    "border": "editorGroup.border",
    "input": "input.border",
    "foreground": "tab.activeForeground",
    "muted": "descriptionForeground",
    "dim": "activityBar.inactiveForeground",
    "accent": "activityBarBadge.background",
    "accent_foreground": "activityBarBadge.foreground",
    "solid": "button.background",
    "solid_foreground": "button.foreground",
    "ring": "focusBorder",
    "working": "notificationsWarningIcon.foreground",
    "blocked": "notificationsErrorIcon.foreground",
    "done": "notificationsInfoIcon.foreground",
    "idle": "gitDecoration.ignoredResourceForeground",
    "unknown": "gitDecoration.ignoredResourceForeground",
}

# VS Code keys the mod uses directly. A key the GitHub theme leaves out gets what VS Code would
# use in its place, named on the right.
VSCODE = {
    "list.inactiveSelectionBackground": "list.inactiveSelectionBackground",  # current tab, activity item
    "statusBar.foreground": "statusBar.foreground",
    "titleBar.activeForeground": "titleBar.activeForeground",  # the menu bar
    "titleBar.inactiveForeground": "titleBar.inactiveForeground",
    "menu.background": "dropdown.background",  # VS Code's default for menu.*
    "menu.foreground": "dropdown.foreground",
    "menu.selectionBackground": "list.activeSelectionBackground",
    "editorHoverWidget.background": "editorWidget.background",  # VS Code's default
    "editorHoverWidget.foreground": "foreground",  # via editorWidget.foreground
    # Not in the theme, and VS Code's default (#c8c8c8 / #454545) is grey. A VS Code screenshot
    # with GitHub Light shows the theme's #d1d5da here, which is checkbox.border.
    "editorHoverWidget.border": "checkbox.border",
}


def full(c):
    c = c.lower()
    return "#" + "".join(ch * 2 for ch in c[1:]) if len(c) in (4, 5) else c


def over(c, base):
    """A #rrggbbaa color laid over an opaque one, as #rrggbb."""
    c, base = full(c), full(base)
    if len(c) == 7:
        return c
    a = int(c[7:9], 16) / 255
    return "#" + "".join(f"{round(int(c[i:i + 2], 16) * a + int(base[i:i + 2], 16) * (1 - a)):02x}" for i in (1, 3, 5))


def build(src):
    c = src["colors"]
    def get(keys):
        for key in [keys] if isinstance(keys, str) else keys:
            if key in c:
                base = next((c[b] for p, b in BASE.items() if key.startswith(p)), c["editor.background"])
                return over(c[key], base)
        sys.exit(f'{src["name"]}: none of {keys}')
    theme = {k: get(v) for k, v in TERMINAL.items()}
    theme["ansi"] = [get(k) for k in ANSI]
    theme["colors"] = {k: get(v) for k, v in COLORS.items()}
    return theme, {k: get(v) for k, v in VSCODE.items()}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source", default=HERE.parent / "github-vscode-theme", type=pathlib.Path,
                    help="clone of github.com/primer/github-vscode-theme (default: ../github-vscode-theme)")
    ap.add_argument("--out", default=HERE, type=pathlib.Path,
                    help="Herdr's home or this folder: writes themes/ and mods/vscode/vscode-colors.js (default: this folder)")
    args = ap.parse_args()
    extra = {}
    for out, (file, name) in VARIANTS.items():
        path = args.source / "themes" / file
        if not path.exists():
            sys.exit(f"{path} is missing: run `npm install && npm run build` in {args.source}")
        src = json.loads(path.read_text())
        if src.get("name") != name:
            sys.exit(f'{file} is "{src.get("name")}", expected "{name}"')
        theme, extra[out] = build(src)
        path = args.out / "themes" / f"{out}.json"
        path.write_text(json.dumps(theme, indent=2) + "\n")
        print(f"{path}  <- {name} ({file})")
    path = args.out / "mods" / "vscode" / "vscode-colors.js"
    path.write_text("// Generated by tools/github-themes.py from the GitHub VS Code theme source: don't edit.\n"
                    "// VS Code colors the mod uses that Herdr's theme has no name for, per Herdr theme.\n"
                    f"export const VSCODE_COLORS = {json.dumps(extra, indent=2)};\n")
    print(path)


if __name__ == "__main__":
    main()
