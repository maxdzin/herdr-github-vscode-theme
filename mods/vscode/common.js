// Shared bits of the VS Code shell: icons, layout lookups, the sidebar views and key labels.
import { div, svg } from "gpui-kit";
import { Popup, h_flex, v_flex } from "gpui-base";
import { closeOverlay, keys, layout, openOverlay, run, theme, themes, window, home } from "herdr";
import { VSCODE_COLORS } from "./vscode-colors.js";

export const icon = (name, size = 16) => svg(`mods/vscode/icons/${name}.svg`).size(size).flex_none();

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// The views the activity bar switches between, as children of the "side-body" stack.
export const VIEWS = [
  { id: "explorer", title: "Explorer", icon: "layout-list", tip: "Explorer (spaces and agents)" },
  { id: "files", title: "Files", icon: "folder-tree", tip: "Files" },
  { id: "changes", title: "Source Control", icon: "git-graph", tip: "Source Control" },
];

export function sidebarState() {
  const root = layout();
  const sidebar = findNode(root, "sidebar");
  const body = findNode(root, "side-body");
  return { visible: Boolean(sidebar && !sidebar.hidden), view: body?.active ?? "explorer" };
}

// VS Code: clicking the shown view's icon closes the sidebar; any other opens it on that view.
export function toggleView(id) {
  const { visible, view } = sidebarState();
  if (visible && view === id) { setSidebar(false); return; }
  if (view !== id) run("layout.select", { stack: "side-body", child: id });
  if (!visible) setSidebar(true);
}

// Shows or hides the side bar, swapping the activity bar + side bar card for the standalone
// activity bar in the same update, so nothing on the left moves: VS Code's toggle is instant and
// its activity bar stays put. (Left to syncActivityBar, the swap would wait a frame: the editor
// would jump to the window's edge and back.)
export function setSidebar(show) {
  const bar = findNode(layout(), "activity");
  run(show ? "layout.show" : "layout.hide", { id: "sidebar" });
  run(show || bar?.hidden ? "layout.hide" : "layout.show", { id: "activity-solo" });
}

export const toggleSidebar = () => setSidebar(!sidebarState().visible);

// The mod's key commands: "vscode.<name>" in keys.json (the layout:vscode section binds
// ctrl-shift-b to toggle_sidebar, in place of herdr's layout.toggle:sidebar, which would bypass
// setSidebar). Herdr may hand a command to every shown copy of this mod; module state is shared by
// all of them, so the first copy acts and the others, arriving at the same moment, are ignored.
// That also absorbs a held key's auto-repeat.
const COMMANDS = { toggle_sidebar: toggleSidebar };
// Other modules add theirs (scm.js: git_output, updates.js: check_updates); common.js can't import
// them back. Each gets the acting copy's task `cx`.
export const addCommand = (name, fn) => { COMMANDS[name] = fn; };
const SAME_COMMAND_MS = 150;
let lastCommand = { name: null, at: 0 };

export function onCommand(name, cx) {
  const now = Date.now();
  if (name === lastCommand.name && now - lastCommand.at < SAME_COMMAND_MS) return;
  lastCommand = { name, at: now };
  COMMANDS[name]?.(cx);
}

// As in VS Code, the activity bar and the side bar are one card: the layout's "sidebar" row, which
// whatever hides the side bar hides (ctrl-shift-b, the menus, the activity bar). With it hidden,
// the activity bar stands alone as "activity-solo", shown here while "activity" isn't hidden.
// Layouts can't make one node's visibility follow another's, so the title bar calls this when
// it renders, which it does on every layout change: it catches what doesn't go through
// setSidebar (herdr's own ctrl-shift-b runs layout.toggle:sidebar). Show and hide are idempotent.
export function syncActivityBar() {
  const root = layout();
  const [card, bar, solo] = ["sidebar", "activity", "activity-solo"].map(id => findNode(root, id));
  if (!card || !bar || !solo) return;
  const want = Boolean(card.hidden) && !bar.hidden;
  if (want !== !solo.hidden) run(want ? "layout.show" : "layout.hide", { id: "activity-solo" });
}

export const isMac = () => window()?.platform === "macos";

export function tildify(path) {
  if (!path) return "";
  const h = home();
  return path === h ? "~" : path.startsWith(h + "/") ? "~" + path.slice(h.length) : path;
}

// "ctrl-shift-p" -> "Ctrl+Shift+P", as VS Code writes shortcuts.
export function formatShortcut(binding, mac = isMac()) {
  if (!binding) return "";
  const names = mac
    ? { ctrl: "⌃", control: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", super: "⌘", platform: "⌘", secondary: "⌘" }
    : { ctrl: "Ctrl", control: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", super: "Super", platform: "Super", secondary: "Ctrl" };
  const special = { escape: "Esc", pageup: "PgUp", pagedown: "PgDn", enter: "Enter", tab: "Tab", space: "Space",
    left: "←", right: "→", up: "↑", down: "↓", backspace: "Backspace", delete: "Del" };
  return binding.split(/\s+/).filter(Boolean).map(stroke => {
    const parts = stroke.endsWith("--") ? [...stroke.slice(0, -2).split("-"), "-"] : stroke.split("-");
    const key = parts.pop();
    const mods = parts.map(p => names[p.toLowerCase()] ?? p);
    const label = special[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));
    return [...mods, label].join(mac ? "" : "+");
  }).join(" ");
}

// The first binding for an action ("tab.new", "pane.split:right"), in any section.
export function shortcutFor(action) {
  const all = keys();
  const hit = all.find(k => k.section === "global" && k.action === action) ?? all.find(k => k.action === action);
  return formatShortcut(hit?.keys);
}

// Black or white, whichever reads better on a background.
export function inkOn(hex) {
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff";
}

export function mix(background, foreground, weight) {
  return "#" + [1, 3, 5].map(i => {
    const base = parseInt(background.slice(i, i + 2), 16);
    const ink = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(base + (ink - base) * weight).toString(16).padStart(2, "0");
  }).join("");
}

// VS Code colors herdr's theme has no name for, from the active theme: VSCODE_COLORS is generated
// from the GitHub VS Code theme source alongside the herdr themes (tools/github-themes.py). The
// active theme is the one whose colors theme() returns, so this follows a light/dark switch.
// Under a theme without VS Code colors, each falls back to the nearest herdr color.
let active = { key: null, name: null };
function activeTheme(t) {
  const key = `${t.background}${t.chrome}${t.foreground}${t.accent}${t.hover}${t.border}`;
  if (active.key !== key) {
    const same = x => ["background", "chrome", "foreground", "accent", "hover", "border", "selected", "muted"].every(k => x.colors[k] === t[k]);
    active = { key, name: themes().find(x => VSCODE_COLORS[x.name] && same(x))?.name ?? null };
  }
  return active.name;
}

export function gh(t) {
  const v = VSCODE_COLORS[activeTheme(t)] ?? {};
  return {
    // The current activity item and tab pill (VS Code's modern UI)
    inactiveSelection: v["list.inactiveSelectionBackground"] ?? t.selected,
    status: v["statusBar.foreground"] ?? t.muted,
    title: v["titleBar.activeForeground"] ?? t.foreground,
    titleInactive: v["titleBar.inactiveForeground"] ?? t.muted,
    menu: v["menu.background"] ?? t.popover,
    menuForeground: v["menu.foreground"] ?? t.foreground,
    // The focused (hovered) menu item: VS Code's menus use the list hover colors for it.
    menuSelection: v["list.hoverBackground"] ?? t.hover,
    menuSelectionForeground: v["list.hoverForeground"] ?? t.foreground,
    menuSelectionBorder: v["menu.selectionBorder"] ?? "#00000000", // high contrast only
    menuSeparator: v["menu.separatorBackground"] ?? t.border,
    menuBorder: v["menu.border"] ?? "#00000000",
    hover: v["editorHoverWidget.background"] ?? t.popover,
    hoverForeground: v["editorHoverWidget.foreground"] ?? t.foreground,
    hoverBorder: v["editorHoverWidget.border"] ?? t.border,
    // Toolbar buttons (side bar, tab bar, pane header): their icons, and the hover behind them,
    // translucent so it suits any surface. High-contrast themes outline instead.
    icon: v["icon.foreground"] ?? t.muted,
    toolbarHover: v["toolbar.hoverBackground"] ?? t.hover,
    toolbarOutline: v["toolbar.hoverOutline"] ?? "#00000000",
    // Source Control
    git: {
      M: v["gitDecoration.modifiedResourceForeground"] ?? t.blocked,
      A: v["gitDecoration.addedResourceForeground"] ?? t.done,
      D: v["gitDecoration.deletedResourceForeground"] ?? t.blocked,
      U: v["gitDecoration.untrackedResourceForeground"] ?? t.done,
      "!": v["gitDecoration.conflictingResourceForeground"] ?? t.working,
    },
    // The theme's warning, info and success colors (fgColor-attention, the accent's foreground,
    // fgColor-success): its notification icons' and the added git decoration's.
    warning: v["notificationsWarningIcon.foreground"] ?? t.working,
    info: v["notificationsInfoIcon.foreground"] ?? t.done,
    success: v["gitDecoration.addedResourceForeground"] ?? t.done,
    badge: v["badge.background"] ?? t.accent,
    badgeForeground: v["badge.foreground"] ?? t.accent_foreground,
    inputBackground: v["input.background"] ?? t.raised,
    inputForeground: v["input.foreground"] ?? t.foreground,
    inputBorder: v["input.border"] ?? t.border,
    placeholder: v["input.placeholderForeground"] ?? t.dim,
    button: v["button.background"] ?? t.solid,
    buttonForeground: v["button.foreground"] ?? t.solid_foreground,
    buttonHover: v["button.hoverBackground"] ?? t.solid,
    selectionForeground: v["list.activeSelectionForeground"] ?? t.foreground,
    focusBorder: v["focusBorder"] ?? t.ring,
    inserted: v["diffEditor.insertedLineBackground"] ?? "#9bb95533",
    removed: v["diffEditor.removedLineBackground"] ?? "#ff000033",
    lineNumber: v["editorLineNumber.foreground"] ?? t.dim,
    // The file view's syntax colors, under the names Herdr's editor has for them
    syntax: v.syntax ?? {
      keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi6,
      number: t.ansi3, constant: t.ansi3, boolean: t.ansi3,
    },
  };
}

// A view's empty-state text (no space selected, no agents yet): one padding and color for all,
// descriptionForeground (herdr's muted) as VS Code's welcome views.
export const emptyNote = (t, text) =>
  div().px(20).py(12).text_size(13).line_height("20px").text_color(t.muted).child(text);

// VS Code's count badge (badge.background / .foreground): an 18px pill, at least round, 11px digits.
export function countBadge(g, n) {
  return div().h(18).min_w(18).px(5).flex().flex_none().items_center().justify_center().rounded_full()
    .bg(g.badge).text_color(g.badgeForeground).text_size(11).text_center().child(String(n));
}

// A toolbar button's (or menu bar title's) hover, as VS Code draws it: toolbar.hoverBackground
// behind it, a dashed toolbar.hoverOutline in high contrast, and no change to its color.
export function toolbarHover(el, g) {
  return el.border(1).border_dashed().border_color("#00000000")
    .hover(s => s.bg(g.toolbarHover).border_color(g.toolbarOutline));
}

// Popups opened from a trigger (menu bar, activity bar, "..." buttons, status bar) toggle like a
// desktop menu: the same trigger again closes its popup, another trigger swaps it for its own.
// Module state is shared by every copy of this mod (title bar, activity bar, the popups).
// A click outside a popup closes it in the same press that reaches the trigger, so a popup
// that closed a moment ago still counts as open for that trigger.
const popup = { key: null, id: null, closedAt: 0 };
const SAME_PRESS_MS = 300;

export function togglePopup(key, open) {
  const recent = popup.closedAt && Date.now() - popup.closedAt < SAME_PRESS_MS;
  if (popup.key === key && (popup.id || recent)) {
    if (popup.id) closeOverlay(popup.id);
    Object.assign(popup, { key: null, id: null, closedAt: 0 });
    return null;
  }
  if (popup.id) closeOverlay(popup.id);
  const id = open();
  Object.assign(popup, { key, id, closedAt: 0 });
  return id;
}

// Called when one of these popups goes away (an item picked, Esc, a click elsewhere).
export function popupClosed(id) {
  if (id && popup.id === id) Object.assign(popup, { id: null, closedAt: Date.now() });
}

// Another mod's popup (herdr's machines or new-agent menu) as a toggling popup: it opens in a
// popup layout with a zero-height watcher block of this mod, which reports when it closes.
export function openForeign(key, { mod, props: p = {}, width, height, at }) {
  return togglePopup(key, () => openOverlay({
    kind: "popup", width, height, at,
    layout: { id: "vsc-popup", type: "column", children: [
      { id: "vsc-popup-watch", type: "block", size: { px: 0 }, content: { mod: "vscode", props: { part: "watch" } } },
      { id: "vsc-popup-body", type: "block", content: { mod, props: p } },
    ] },
  }));
}

// VS Code's hover tooltips, anchored to the item rather than the pointer: a box in
// editorHoverWidget.background / .foreground with a 1px editorHoverWidget.border, 3px corners, a shadow and a
// 45° arrow pointing at the item. The box is 25px tall with 9px either side of 13px text, and
// sits 5px beside or 4px above/below the item, so the arrow's tip reaches the item's edge.
// herdr's own .tooltip() follows the pointer and can't be styled, hence this.
// One tooltip shows at a time, after the pointer rests TIP_DELAY ms; leaving or pressing hides it.
// As VS Code's workbench hovers, moving straight on to another item (while a tooltip shows, or
// within TIP_INSTANT_MS of one hiding) shows the new one at once.
// The pointer's entry into the next item can be reported before its exit from the last, so an
// exit only cancels what belongs to that item. The tooltip is drawn by the view whose item shows
// it, which may not be the view where it gets hidden (the side bar title and Source Control are
// separate copies of this mod), so the showing view's task waits for the hide to redraw itself.
const tipState = { id: null, shown: null, gen: 0, wake: null, hiddenAt: 0 };
const TIP_DELAY = 500;
const TIP_INSTANT_MS = 200;
const ANCHOR = { right: "left_center", top: "bottom_center", bottom: "top_center" };

function dropTip() {
  if (!tipState.shown) return false;
  const wake = tipState.wake;
  Object.assign(tipState, { shown: null, wake: null, hiddenAt: Date.now() });
  wake?.();
  return true;
}

export function tipHover(id, hovered, cx) {
  if (hovered) {
    const gen = ++tipState.gen;
    const instant = Boolean(tipState.shown) || Date.now() - tipState.hiddenAt < TIP_INSTANT_MS;
    tipState.id = id;
    cx.spawn(async acx => {
      if (!instant) await acx.sleep(TIP_DELAY);
      if (tipState.gen !== gen || tipState.id !== id) return;
      dropTip();
      tipState.shown = id;
      acx.notify();
      await new Promise(resolve => { tipState.wake = resolve; });
      try { acx.notify(); } catch { /* the view went away */ }
    });
    return;
  }
  if (tipState.id === id) { tipState.id = null; tipState.gen++; }
  if (tipState.shown === id && dropTip()) cx.notify();
}

export function hideTip(cx) {
  tipState.gen++;
  tipState.id = null;
  if (dropTip()) cx?.notify();
}

// The arrow is a 9px-wide, 4.5px-deep triangle (VS Code's rotated square, half hidden). The box's
// border is a 1px backdrop rather than a CSS border, because GPUI paints borders over children
// and the arrow has to open it where they meet.
function arrow(t, g, side) {
  const file = side === "right" ? "tip-left" : side === "top" ? "tip-down" : "tip-up";
  const [w, h] = side === "right" ? [4.5, 9] : [9, 4.5];
  const art = () => svg(`mods/vscode/assets/${file}.svg`).w(w).h(h).flex_none();
  // The border-colored triangle, and over it the same triangle in the box color moved 1.4px
  // (a 1px border measured across a 45° edge) towards the box, which also opens the border.
  const nudge = el => side === "right" ? el.left(1.4) : side === "top" ? el.top(-1.4) : el.top(1.4);
  const tri = div().relative().w(w).h(h).flex_none()
    .child(art().text_color(g.hoverBorder))
    .child(nudge(art().absolute().top(0).left(0)).text_color(g.hover));
  const out = 1 - 4.5; // overlap the 1px border
  return side === "right"
    ? v_flex().absolute().top(0).bottom(0).left(out).w(4.5).justify_center().child(tri)
    : h_flex().absolute().left(0).right(0).h(4.5).justify_center()
      .when(side === "top", el => el.bottom(out)).when(side === "bottom", el => el.top(out)).child(tri);
}

function tipCard(text, side) {
  const t = theme();
  const g = gh(t);
  const box = div().relative().p(1).rounded(3).bg(g.hoverBorder).shadow_md()
    .child(h_flex().h(23).px(9).items_center().rounded(2).bg(g.hover)
      .text_size(13).text_color(g.hoverForeground).whitespace_nowrap().child(text))
    .child(arrow(t, g, side));
  return side === "right" ? h_flex().pl(5).child(box) : side === "top" ? v_flex().pb(4).child(box) : v_flex().pt(4).child(box);
}

// Wraps a trigger element (one with an id) so it shows `text` on the given side: right, top or
// bottom. Pass hover: false when the element already has an on_hover, and call tipHover from it.
export function tip(el, id, text, side = "bottom", { hover = true } = {}) {
  const trigger = hover ? el.on_hover((h, cx) => tipHover(id, h, cx)) : el;
  return Popup.new(`vsc-tip-${id}`, trigger).anchor(ANCHOR[side])
    .when(tipState.shown === id && Boolean(text), p => p.content(tipCard(text, side)));
}
