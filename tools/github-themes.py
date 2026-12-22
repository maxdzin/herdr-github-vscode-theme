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
the active theme's. The SYNTAX table's colors (the file view's) go there too, under "syntax".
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
# list colors over the side bar, the hover border over the hover, the menu separator over the
# menu, everything else over the editor.
BASE = {"list.": "sideBar.background", "editorWidget.border": "editorWidget.background",
        "menu.separatorBackground": "dropdown.background"}

TRANSPARENT = "#00000000"

# VS Code keys the mod gets with their alpha, as VS Code draws them over whatever is underneath.
TRANSLUCENT = {"toolbar.hoverBackground", "toolbar.hoverOutline", "menu.border", "menu.selectionBorder",
               "diffEditor.insertedLineBackground", "diffEditor.removedLineBackground"}

# VS Code's own defaults (as of 1.151) for keys no GitHub theme sets, which other keys fall back
# to. They depend on the theme's type, its uiTheme in the source's package.json: vs, vs-dark, or
# hc-black / hc-light for the high-contrast ones.
def opaque(fg, alpha, base):
    """fg at alpha made opaque over base, as VS Code's Color.makeOpaque does (it truncates)."""
    fg, base = full(fg), full(base)
    return "#" + "".join(f"{int(int(base[i:i + 2], 16) + alpha * (int(fg[i:i + 2], 16) - int(base[i:i + 2], 16))):02x}"
                         for i in (1, 3, 5))


def vscode_defaults(c, ui):
    hc = ui.startswith("hc-")
    border = {"hc-black": "#6fc3df", "hc-light": "#0f4a85"}.get(ui)  # contrastBorder
    fg = c.get("editorWidget.foreground", c["foreground"])
    active = c.get("contrastActiveBorder", c["focusBorder"] if hc else None)  # contrastActiveBorder
    return {
        "editorWidget.foreground": fg,
        "contrastBorder": border,
        "contrastActiveBorder": active,
        # the foreground at 20% alpha (laid over the hover, see BASE), contrastBorder if hc
        "editorWidget.border": c.get("contrastBorder", border) if hc else full(fg)[:7] + "33",
        "icon.foreground": {"vs": "#424242", "vs-dark": "#c5c5c5", "hc-black": "#ffffff", "hc-light": "#292929"}[ui],
        # a toolbar button's hover: a translucent background, or in hc a dashed outline instead
        "toolbar.hoverBackground": {"vs": "#b8b8b850", "vs-dark": "#5a5d5e50"}.get(ui, TRANSPARENT),
        "toolbar.hoverOutline": active or TRANSPARENT,
        # menus: no border but in hc, and separators in the foreground at 20% (laid over the menu)
        "menu.border": c.get("contrastBorder", border) if hc else TRANSPARENT,
        "menu.selectionBorder": active or TRANSPARENT,  # the focused item's outline (hc: dashed under the pointer)
        # a diff's added and removed lines (hc: none)
        "diffEditor.insertedLineBackground": None if hc else "#9bb95533",
        "diffEditor.removedLineBackground": None if hc else "#ff000033",
        "menu.separatorBackground": c.get("contrastBorder", border) if hc else full(c["foreground"])[:7] + "33",
        # the modern UI's card outline: the foreground at 15%, made opaque over the side bar in a
        # dark theme and over the editor in a light one; contrastBorder if hc
        "surface.border": c.get("contrastBorder", border) if hc else
            opaque(c["foreground"], 0.15, c["sideBar.background" if ui == "vs-dark" else "editor.background"]),
    }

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
    # Not the input fields' border: Herdr's stronger border, which this layout outlines its cards
    # with, as VS Code's modern UI does with surface.border. Herdr's own inputs use it too.
    "input": "surface.border",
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
    # A menu's focused (hovered) item: VS Code 1.151's menus (defaultMenuStyles) use the list hover
    # colors for it, not menu.selection*; list.hoverForeground falls back to the menu's foreground.
    # The background is laid over the menu, which is what VS Code draws it on.
    "list.hoverBackground": {"from": "list.hoverBackground", "over": "dropdown.background"},
    "list.hoverForeground": ["list.hoverForeground", "dropdown.foreground"],
    "menu.selectionBorder": "menu.selectionBorder",
    # Source Control: status letters, count badges, the message box and the Commit button
    "gitDecoration.modifiedResourceForeground": "gitDecoration.modifiedResourceForeground",
    "gitDecoration.addedResourceForeground": "gitDecoration.addedResourceForeground",
    "gitDecoration.deletedResourceForeground": "gitDecoration.deletedResourceForeground",
    "gitDecoration.untrackedResourceForeground": "gitDecoration.untrackedResourceForeground",
    "gitDecoration.conflictingResourceForeground": "gitDecoration.conflictingResourceForeground",
    # the status bar's agent counts: needs you (warning), working (info), finished (success, the
    # theme's fgColor-success, which it gives only to the added and untracked git decorations)
    "notificationsWarningIcon.foreground": "notificationsWarningIcon.foreground",
    "notificationsInfoIcon.foreground": "notificationsInfoIcon.foreground",
    "badge.background": "badge.background",
    "badge.foreground": "badge.foreground",
    "input.background": "input.background",
    "input.foreground": "input.foreground",
    "input.border": "input.border",
    "input.placeholderForeground": "input.placeholderForeground",
    "button.background": "button.background",
    "button.foreground": "button.foreground",
    "button.hoverBackground": "button.hoverBackground",
    "list.activeSelectionForeground": "list.activeSelectionForeground",
    "focusBorder": "focusBorder",  # also list.focusOutline's default
    # the diff tab: added and removed lines (translucent, over the editor), line numbers
    "diffEditor.insertedLineBackground": ["diffEditor.insertedLineBackground", "diffEditor.insertedTextBackground"],
    "diffEditor.removedLineBackground": ["diffEditor.removedLineBackground", "diffEditor.removedTextBackground"],
    "editorLineNumber.foreground": "editorLineNumber.foreground",
    "menu.separatorBackground": "menu.separatorBackground",
    "menu.border": "menu.border",
    "editorHoverWidget.background": "editorWidget.background",  # VS Code's default
    "editorHoverWidget.foreground": "editorWidget.foreground",  # VS Code's default
    # VS Code's default; screenshots with GitHub Light and GitHub Dark match it to within 1
    "editorHoverWidget.border": "editorWidget.border",
    "icon.foreground": "icon.foreground",  # toolbar icons: side bar, tab bar and pane header buttons
    "toolbar.hoverBackground": "toolbar.hoverBackground",  # also menubar.selectionBackground's default
    "toolbar.hoverOutline": "toolbar.hoverOutline",  # also menubar.selectionBorder's default
}

# The file view's syntax colors: Herdr's editor's key, and the TextMate scope VS Code's grammars give
# that kind of token. The theme's most specific rule for the scope colors it, as in VS Code.
SYNTAX = {
    "keyword": "keyword",
    "string": "string",
    "string.escape": "constant.character.escape",
    "comment": "comment",
    "function": "entity.name.function",
    "type": "entity.name.type",
    "number": "constant.numeric",
    "constant": "constant.other",
    "boolean": "constant.language",
    "variable": "variable.other.readwrite",
    "operator": "keyword.operator",
    "punctuation": "punctuation.separator",  # no rule: the editor's foreground
    # Markdown
    "heading": "markup.heading",
    "strong": "markup.bold",
    "emphasis": "markup.italic",
    "code": "markup.inline.raw",
    "quote": "markup.quote",
    "list": "punctuation.definition.list.begin.markdown",
    # Herdr colors only a link's URL, whose own scope the theme just underlines: the link color
    "link": "string.other.link",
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


def token(src, scope):
    """The foreground a theme gives a scope: its most specific rule's (the last of equals), or the
    editor's. Rules that need a parent scope ("string variable") don't apply to a lone one."""
    best, color = 0, src["colors"]["editor.foreground"]
    for rule in src["tokenColors"]:
        scopes, fg = rule.get("scope", []), rule["settings"].get("foreground")
        for s in [scopes] if isinstance(scopes, str) else scopes:
            if fg and len(s) >= best and f"{scope}.".startswith(f"{s}."):
                best, color = len(s), fg
    return over(color, src["colors"]["editor.background"])


def build(src, ui):
    c = {k: v for k, v in vscode_defaults(src["colors"], ui).items() if v} | src["colors"]
    def get(keys):
        # keys: a key, keys to try in turn, or {"from": key, "over": key} for one laid over another
        under = keys.get("over") if isinstance(keys, dict) else None
        keys = keys["from"] if isinstance(keys, dict) else keys
        for key in [keys] if isinstance(keys, str) else keys:
            if key in TRANSLUCENT and key in c:
                return full(c[key])
            if key in c:
                base = c[under] if under else next((c[b] for p, b in BASE.items() if key.startswith(p)), c["editor.background"])
                return over(c[key], base)
        sys.exit(f'{src["name"]}: none of {keys}')
    theme = {k: get(v) for k, v in TERMINAL.items()}
    theme["ansi"] = [get(k) for k in ANSI]
    theme["colors"] = {k: get(v) for k, v in COLORS.items()}
    extra = {k: get(v) for k, v in VSCODE.items()}
    extra["syntax"] = {k: token(src, v) for k, v in SYNTAX.items()}
    return theme, extra


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source", default=HERE.parent / "github-vscode-theme", type=pathlib.Path,
                    help="clone of github.com/primer/github-vscode-theme (default: ../github-vscode-theme)")
    ap.add_argument("--out", default=HERE, type=pathlib.Path,
                    help="Herdr's home or this folder: writes themes/ and mods/vscode/vscode-colors.js (default: this folder)")
    args = ap.parse_args()
    pkg = json.loads((args.source / "package.json").read_text())
    ui = {pathlib.PurePosixPath(t["path"]).name: t["uiTheme"] for t in pkg["contributes"]["themes"]}
    extra = {}
    for out, (file, name) in VARIANTS.items():
        path = args.source / "themes" / file
        if not path.exists():
            sys.exit(f"{path} is missing: run `npm install && npm run build` in {args.source}")
        src = json.loads(path.read_text())
        if src.get("name") != name:
            sys.exit(f'{file} is "{src.get("name")}", expected "{name}"')
        theme, extra[out] = build(src, ui[file])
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
