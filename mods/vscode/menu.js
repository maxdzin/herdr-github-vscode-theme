// Drop-down menus: the title bar's menu bar, the gear in the activity bar and the "..." buttons.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, knownAgents, layouts, machines, openOverlay, panes, props, run, settings, setShared, shared, spaces, theme, themes } from "herdr";
import { gh, icon, openForeign, popupClosed, setSidebar, shortcutFor, toggleSidebar, togglePopup, toggleView } from "./common.js";

const SEP = "-";
const item = (label, command, args, key) => ({ label, command, args, key: key ?? command });
// "New Agent…" in a menu: the new-agent menu, where the pointer is.
const newAgent = () => openMenu("new", null);

// Where a menu opens: under its trigger, or with `above` over it. With `beside` ("down" or "up")
// it opens to the trigger's right instead, as VS Code opens an activity bar item's menu so the
// bar stays in view: level with the item's top and running down for the items at the top, level
// with its bottom and running up for those at the bottom, 2px past the item.
function anchor(b, height, { above = false, beside = null, gap = 4 } = {}) {
  if (!b) return "pointer";
  if (beside) return { x: b.x + b.width + 2, y: beside === "up" ? b.y + b.height - height : b.y };
  return { x: b.x, y: above ? b.y - height - gap : b.y + b.height + gap };
}

// The agents each machine reported, in the list Herdr's own new-agent menu (the new-menu mod)
// keeps in shared "new-menu.agents", so both show the same ones.
const NEW_MENU_AGENTS = "new-menu.agents";
const where = () => spaces().find(s => s.active)?.machine ?? null;

// Checks the active machine's agents once, as Herdr's menu does, into the list it reads, so the
// menu has them when it opens (its size is set then).
const warmed = new Set();
export function warmNewMenu() {
  const machine = where();
  if (warmed.has(machine)) return;
  warmed.add(machine);
  knownAgents({ on: machine })
    .then(agents => setShared(NEW_MENU_AGENTS, { ...shared(NEW_MENU_AGENTS), [machine ?? ""]: agents }))
    .catch(() => warmed.delete(machine));
}

// The new-agent menu (see DYNAMIC.new), opened from `key`'s trigger: the tab bar's New Tab, the
// title bar's agent button.
export function openNewAgent(key, e, { above = false, beside = null } = {}) {
  return openMenu("new", e, { above, beside, key });
}

export const MENUS = {
  space: [
    item("New Space", "space.new"),
    item("New Tab", "tab.new"),
    { label: "New Agent…", action: newAgent },
    SEP,
    item("Rename Space…", "space.rename", {}, "space.rename"),
    item("Close Space", "space.close"),
    SEP,
    item("Next Space", "space.next"),
    item("Previous Space", "space.prev"),
  ],
  tab: [
    item("New Tab", "tab.new"),
    item("Rename Tab…", "tab.rename"),
    item("Close Tab", "tab.close"),
    SEP,
    item("Next Tab", "tab.next"),
    item("Previous Tab", "tab.prev"),
    SEP,
    item("Move Tab Left", "tab.move", { by: -1 }, "tab.move:-1"),
    item("Move Tab Right", "tab.move", { by: 1 }, "tab.move:1"),
  ],
  pane: [
    item("Split Right", "pane.split", { direction: "right" }, "pane.split:right"),
    item("Split Down", "pane.split", { direction: "down" }, "pane.split:down"),
    SEP,
    item("Toggle Zoom", "pane.zoom"),
    item("Rename Pane…", "pane.rename"),
    item("Close Pane", "pane.close"),
    SEP,
    item("Focus Left", "pane.go", { direction: "left" }, "pane.go:left"),
    item("Focus Right", "pane.go", { direction: "right" }, "pane.go:right"),
    item("Focus Up", "pane.go", { direction: "up" }, "pane.go:up"),
    item("Focus Down", "pane.go", { direction: "down" }, "pane.go:down"),
  ],
  terminal: [
    item("New Terminal", "tab.new"),
    item("Split Terminal", "pane.split", { direction: "right" }, "pane.split:right"),
    SEP,
    item("Copy", "terminal.copy"),
    item("Paste", "terminal.paste"),
    item("Select All", "terminal.select_all"),
    item("Find", "terminal.search"),
    SEP,
    item("Next Agent", "agent.next"),
    item("Previous Agent", "agent.prev"),
  ],
  view: [
    item("Command Palette…", "app.palette"),
    SEP,
    { label: "Explorer", action: () => toggleView("explorer") },
    { label: "Files", action: () => toggleView("files") },
    { label: "Source Control", action: () => toggleView("changes") },
    SEP,
    { label: "Toggle Primary Side Bar", action: toggleSidebar, key: "vscode.toggle_sidebar" },
    item("Toggle Activity Bar", "layout.toggle", { id: "activity" }, "layout.toggle:activity"),
    item("Toggle Status Bar", "layout.toggle", { id: "statusbar" }, "layout.toggle:statusbar"),
    SEP,
    item("Zoom In", "app.zoom_in"),
    item("Zoom Out", "app.zoom_out"),
    item("Reset Zoom", "app.zoom_reset"),
    SEP,
    item("Switch Layout", "layout.switch"),
  ],
  help: [
    item("Keyboard Shortcuts", "app.help"),
    item("Welcome", "app.welcome"),
    item("What's New", "app.whats_new"),
    SEP,
    item("Send Feedback…", "app.feedback"),
    item("Check for Updates…", "vscode.check_updates"),
    SEP,
    item("Settings", "app.settings"),
  ],
  manage: [
    item("Command Palette…", "app.palette"),
    SEP,
    item("Settings", "app.settings"),
    item("Keyboard Shortcuts", "app.help"),
    { label: "Themes", sub: "themes" },
    SEP,
    item("Check for Updates…", "vscode.check_updates"),
  ],
  side: [
    item("New Space", "space.new"),
    item("New Tab", "tab.new"),
    { label: "New Agent…", action: newAgent },
    SEP,
    { label: "Hide Side Bar", action: () => setSidebar(false), key: "vscode.toggle_sidebar" },
  ],
  editor: [
    item("New Tab", "tab.new"),
    { label: "New Agent…", action: newAgent },
    SEP,
    item("Split Right", "pane.split", { direction: "right" }, "pane.split:right"),
    item("Split Down", "pane.split", { direction: "down" }, "pane.split:down"),
    item("Toggle Zoom", "pane.zoom"),
    SEP,
    item("Rename Tab…", "tab.rename"),
    item("Close Tab", "tab.close"),
  ],
};

// Submenus, built when they open: an item `{ label, sub: "<name>" }` opens one beside it.
// Themes: the ones `app.theme` can show now. It sets the half of the layout's theme for the
// theme's lightness, so (as herdr's palette does) a dark window offers the dark themes and a
// light one the light themes; a theme named like another layout is that layout's own.
const themeLabel = name => name.replace(/[-_]+/g, " ").replace(/(^|\s)\p{L}/gu, c => c.toUpperCase())
  .replace(/\bGithub\b/g, "GitHub");

const SUBMENUS = {
  themes() {
    const s = settings() ?? {};
    const dark = Boolean(s.dark);
    const current = dark ? s.theme_dark : s.theme_light;
    const shown = layouts();
    return [
      ...themes()
        .filter(x => Boolean(x.light) !== dark && (x.name === shared("layout") || !shown.includes(x.name)))
        .map(({ name }) => ({ ...item(themeLabel(name), "app.theme", { name }, null), check: name === current })),
      SEP,
      item("Browse Themes…", "app.settings", { section: "look" }, "app.settings:look"),
    ];
  },
};
const subItems = name => SUBMENUS[name]?.() ?? [];

// Menus built when they open. New: Herdr's new-agent menu (the shipped new-menu mod) with its
// items, drawn as the others: New Terminal; the installed agents, 1-9 starting them as there;
// up to two that aren't installed, disabled; New Space and the worktree dialogs. With Herdr's
// icons, in the place a check mark takes in other menus (no "Start an agent" heading).
const DYNAMIC = {
  new() {
    warmNewMenu();
    const space = spaces().find(s => s.active);
    const agents = shared(NEW_MENU_AGENTS)?.[where() ?? ""];
    const installed = (agents ?? []).filter(a => a.installed);
    const others = (agents ?? []).filter(a => !a.installed).slice(0, 2);
    const worktree = (action, width, height) => () => openOverlay({ mod: "worktree", kind: "dialog", width, height,
      props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action } });
    const art = file => ink => svg(file).size(14).text_color(ink);
    const agent = a => ink => a.tint ? svg(a.icon).size(14).text_color(ink) : image(a.icon).size(14);
    return [
      { ...item("New Terminal", "tab.new", { space: space?.id }), icon: art("icons/shell.svg") },
      SEP,
      ...installed.map((a, i) => ({ label: a.name, hint: i < 9 ? String(i + 1) : "", icon: agent(a),
        action: () => run("tab.new", { space: space?.id, argv: a.run }) })),
      ...others.map(a => ({ label: a.name, hint: "Not Installed", disabled: true, icon: agent(a) })),
      ...(!agents ? [{ label: "Checking Installed Agents…", disabled: true }]
        : !agents.length ? [{ label: "No Agents Found", disabled: true }] : []),
      SEP,
      { ...item("New Space", "space.new"), icon: art("mods/workspace-chrome/plus.svg") },
      { label: "New Worktree…", action: worktree("new", 460, 280), disabled: !space, icon: art("mods/workspace-chrome/branch.svg") },
      { label: "Open Worktree…", action: worktree("open", 560, 480), disabled: !space, icon: art("mods/workspace-chrome/branch.svg") },
    ];
  },
};
// With no space open, the items that open a tab (`tab.new`) are left out, as there is nowhere to
// put it; then no separator is left first, last or next to another.
const tidy = items => {
  const out = [];
  for (const it of items) if (it !== SEP || (out.length && out[out.length - 1] !== SEP)) out.push(it);
  if (out[out.length - 1] === SEP) out.pop();
  return out;
};
const menuItems = name => {
  const items = DYNAMIC[name]?.() ?? MENUS[name] ?? [];
  return spaces().some(s => s.active) ? items : tidy(items.filter(it => it === SEP || it.command !== "tab.new"));
};
// What an item shows on its right: its own hint, or its command's keybinding.
const keyText = it => it.hint ?? (it.key ? shortcutFor(it.key) : "");

export const MENUBAR = [["space", "Space"], ["tab", "Tab"], ["pane", "Pane"], ["terminal", "Terminal"], ["view", "View"], ["help", "Help"]];

// VS Code's menus (the CSS in its menu.ts, 13px text): 4px above and below the items; an item
// 24px tall, 4px in from either side, 6px corners; its label and keybinding (at 70%) 2em (26px) in
// from either side; a check mark centered in the label's first 2em; a submenu's chevron 14px in
// from the right; separators 1px across the whole menu with 5px either side, in
// menu.separatorBackground; the menu 8px round, at least 160px wide, sized to its items, with a
// menu.border only in high contrast (none otherwise).
const ROW = 24, SEP_H = 11, PAD = 4, INSET = 4, EM2 = 26, CHEVRON = 16, CHEVRON_PAD = 7, MIN_W = 160;
// gpui can't measure text before it draws it, so a menu's width comes from an estimate: herdr's UI
// font at 13px, per kind of character (fitted to labels it drew, within 2px), plus 4px of room,
// as a label that doesn't fit is cut short.
const NARROW = new Set("iljtfrI.,:;'!| "), WIDE = new Set("mwMW…");
const textWidth = text => Math.ceil([...text].reduce((w, ch) =>
  w + (NARROW.has(ch) ? 4.4 : WIDE.has(ch) ? 11.2 : ch !== ch.toLowerCase() ? 8.8 : 6.7), 4));
const bordered = g => g.menuBorder !== "#00000000";
const listHeight = (items, g) => items.reduce((h, it) => h + (it === SEP ? SEP_H : ROW), PAD * 2 + (bordered(g) ? 2 : 0));
const listWidth = (items, g) => Math.max(MIN_W, ...items.filter(it => it !== SEP).map(it => {
  const key = keyText(it);
  return INSET + EM2 + textWidth(it.label) + EM2 + (key ? EM2 + textWidth(key) + EM2 : 0) + (it.sub ? CHEVRON + CHEVRON_PAD : 0) + INSET;
})) + (bordered(g) ? 2 : 0);
export const menuHeight = name => listHeight(menuItems(name), gh(theme()));

// The popup draws the menu itself, so a submenu can sit outside the menu, as VS Code's does: 1px
// right of it, its first item level with the item that opened it, moved up if it would run past
// the window. One popup holds both, plus SHADOW px of room around them for the shadows. Herdr
// keeps a popup MARGIN px inside the window and moves it in otherwise, which would move the menu
// off its item, so it's kept in here first.
const SUB_GAP = 1, SHADOW = 10, MARGIN = 6;

function placeMenu(name, at) {
  const g = gh(theme());
  const vp = globalThis.window?.viewport_size?.() ?? { width: 1e5, height: 1e5 };
  const items = menuItems(name);
  const menu = { x: at.x, y: at.y, w: listWidth(items, g), h: listHeight(items, g) };
  const edge = (bordered(g) ? 1 : 0) + PAD;
  const subs = {};
  let y = edge;
  items.forEach((it, i) => {
    if (it !== SEP && it.sub) { // (a string has .sub too)
      const list = subItems(it.sub), h = listHeight(list, g);
      const lowest = vp.height - MARGIN - SHADOW - h, highest = MARGIN + SHADOW;
      subs[i] = { x: at.x + menu.w + SUB_GAP, y: Math.max(highest, Math.min(at.y + y - edge, lowest)), w: listWidth(list, g), h };
    }
    y += it === SEP ? SEP_H : ROW;
  });
  const boxes = [menu, ...Object.values(subs)];
  const left = Math.min(...boxes.map(b => b.x)) - SHADOW, top = Math.min(...boxes.map(b => b.y)) - SHADOW;
  const right = Math.max(...boxes.map(b => b.x + b.w)) + SHADOW, bottom = Math.max(...boxes.map(b => b.y + b.h)) + SHADOW;
  // Past the window's right or bottom edge (or its left or top): the whole popup moves back in.
  const shift = (lo, hi, size) => hi > size - MARGIN ? Math.max(size - MARGIN - hi, MARGIN - lo) : lo < MARGIN ? MARGIN - lo : 0;
  const rel = b => ({ ...b, x: b.x - left, y: b.y - top });
  return {
    at: { x: left + shift(left, right, vp.width), y: top + shift(top, bottom, vp.height) },
    width: right - left, height: bottom - top,
    box: rel(menu), subs: Object.fromEntries(Object.entries(subs).map(([i, b]) => [i, rel(b)])),
  };
}

// Opens a menu under (or, with `above`, over) the element a mouse event came from, or at the
// pointer without one. `key` names the trigger, for toggling (default: one per menu).
export function openMenu(name, e, { above = false, beside = null, key = `menu:${name}` } = {}) {
  let at = anchor(e?.bounds, menuHeight(name), { above, beside, gap: above ? 4 : 2 });
  if (at === "pointer") at = globalThis.window?.mouse_position?.() ?? { x: 0, y: 0 };
  return togglePopup(key, () => {
    const p = placeMenu(name, at);
    return openOverlay({ mod: "vscode", kind: "popup", frame: "none", width: p.width, height: p.height, at: p.at,
      props: { part: "menu", menu: name, size: { w: p.width, h: p.height }, box: p.box, subs: p.subs } });
  });
}

// Herdr's own machines menu (sheet-side): one 31px row per machine plus "Add machine" and
// "Manage machines", 5px padding; it scrolls at 300px past nine rows. Sized to fit, so it opens
// right next to the button instead of leaving a gap.
export function openMachines(key, e, { above = true, beside = null, width = 220 } = {}) {
  const names = new Set([null, ...spaces().map(s => s.machine ?? null), ...machines().map(m => m.name ?? null)]);
  const rows = names.size + 2;
  const height = rows > 9 ? 310 : rows * 31 + 10;
  const at = anchor(e?.bounds, height, { above, beside });
  return openForeign(key, { mod: "sheet-side", props: { menu: "machines" }, width, height, at });
}

export class MenuView {
  constructor(cx) {
    this.name = props()?.menu;
    this.at = -1;     // the highlighted item of the menu
    this.sub = null;  // the item whose submenu is open
    this.subAt = -1;  // the highlighted item of that submenu; -1 while the keys are on the menu
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.scroll = ScrollHandle.new();
  }

  close() { popupClosed(props()?.overlay); }

  activate(it) {
    if (!it || it.disabled) return;
    closeOverlay(props().overlay);
    if (it.action) it.action();
    else run(it.command, it.args ?? {});
  }

  openSub(i, items, cx, { keys = false } = {}) {
    if (this.sub !== i) this.subAt = -1;
    this.sub = i;
    if (keys) {
      const list = subItems(items[i].sub);
      const on = list.findIndex(it => it.check);
      this.subAt = on >= 0 ? on : list.findIndex(it => it !== SEP);
    }
    cx.notify();
  }

  // One menu box, drawn as VS Code draws it (see ROW and the rest above).
  list(g, items, b, sel, { id, onHover, onPick }) {
    let box = v_flex().id(id);
    box = b ? box.absolute().left(b.x).top(b.y).w(b.w).h(b.h) : box.size_full();
    return box.py(PAD).bg(g.menu).rounded(8).shadow_lg()
      .when(bordered(g), el => el.border_1().border_color(g.menuBorder))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .children(items.map((it, i) => {
        if (it === SEP) return div().h(SEP_H).flex_none().flex().items_center()
          .child(div().h(1).w_full().bg(g.menuSeparator));
        const key = keyText(it);
        const on = i === sel && !it.disabled;
        const ink = on ? g.menuSelectionForeground : g.menuForeground;
        return h_flex().id(`${id}-${i}`).relative().h(ROW).flex_none().mx(INSET).items_center().rounded(6)
          .text_color(ink)
          // High contrast outlines it too, dashed (VS Code's pointer navigation); 1px of the inset.
          .border_1().border_dashed().border_color(on ? g.menuSelectionBorder : "#00000000")
          .when(on, el => el.bg(g.menuSelection))
          // Disabled, as VS Code's: at 40%, and no highlight.
          .when(Boolean(it.disabled), el => el.opacity(0.4))
          .on_hover((hovered, cx) => { if (hovered) onHover(i, cx); })
          .on_click((_e, cx) => onPick(i, cx))
          .when(Boolean(it.check), el => el.child(h_flex().absolute().left(-1).top(-1).w(EM2).h(ROW)
            .items_center().justify_center().child(icon("check", 14).text_color(ink))))
          // An item's own icon (the new-agent menu's), centered where a check mark goes.
          .when(Boolean(it.icon) && !it.check, el => el.child(h_flex().absolute().left(-1).top(-1).w(EM2).h(ROW)
            .items_center().justify_center().child(it.icon(ink))))
          .child(div().flex_1().min_w(0).px(EM2 - 1).truncate().child(it.label))
          // The keybinding at 70%, full strength on the selected item.
          .when(Boolean(key), el => el.child(div().flex_none().px(EM2 - 1).when(!on, k => k.opacity(0.7)).child(key)))
          .when(Boolean(it.sub), el => el.child(div().flex_none().pr(CHEVRON_PAD - 1).opacity(0.7)
            .child(icon("chevron-right", CHEVRON).text_color(ink))));
      }));
  }

  render() {
    const t = theme();
    const g = gh(t); // menu.background / .foreground / .selectionBackground
    const p = props() ?? {};
    const items = menuItems(this.name);
    const sub = this.sub !== null && p.subs?.[this.sub] ? subItems(items[this.sub].sub) : null;
    const step = (list, at, by) => {
      const pickable = list.map((it, i) => it === SEP || it.disabled ? -1 : i).filter(i => i >= 0);
      if (at < 0) return pickable[0] ?? -1;
      return pickable[(pickable.indexOf(at) + by + pickable.length) % pickable.length] ?? -1;
    };
    // Sized outright: the boxes are placed absolutely, so they give the popup no size of its own.
    const root = div().id("vsc-menu").track_focus(this.focus).relative().text_size(13);
    return (p.size ? root.w(p.size.w).h(p.size.h) : root.size_full())
      // A press in the room left around the boxes (for their shadows) is a press beside the menu.
      .on_mouse_down("left", () => closeOverlay(p.overlay))
      .on_key_down((e, cx) => {
        const inSub = sub && this.subAt >= 0;
        if (e.key === "escape" && inSub) { this.subAt = -1; this.sub = null; }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else if (e.key === "down" && inSub) this.subAt = step(sub, this.subAt, 1);
        else if (e.key === "up" && inSub) this.subAt = step(sub, this.subAt, -1);
        else if (e.key === "left" && inSub) { this.subAt = -1; this.sub = null; }
        else if (e.key === "enter" && inSub) this.activate(sub[this.subAt]);
        else if (e.key === "down" || e.key === "up") {
          this.at = step(items, this.at, e.key === "down" ? 1 : -1);
          this.sub = null; this.subAt = -1;
        }
        else if ((e.key === "right" || e.key === "enter") && items[this.at]?.sub) this.openSub(this.at, items, cx, { keys: true });
        else if (e.key === "enter" && this.at >= 0) this.activate(items[this.at]);
        // A digit starts the agent showing it, as in Herdr's new-agent menu.
        else if (/^[1-9]$/.test(e.key) && !e.modifiers?.control && !e.modifiers?.alt && !e.modifiers?.platform
          && items.some(it => it.hint === e.key)) this.activate(items.find(it => it.hint === e.key));
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(this.list(g, items, p.box ?? null, this.at, {
        id: "vsc-menu-main",
        onHover: (i, cx) => {
          this.at = i;
          if (items[i].sub) this.openSub(i, items, cx);
          else { this.sub = null; this.subAt = -1; cx.notify(); }
        },
        onPick: (i, cx) => items[i].sub ? this.openSub(i, items, cx) : this.activate(items[i]),
      }))
      .when(Boolean(sub), el => el.child(this.list(g, sub, p.subs[this.sub], this.subAt, {
        id: "vsc-menu-sub",
        onHover: (i, cx) => { this.subAt = i; cx.notify(); },
        onPick: i => this.activate(sub[i]),
      })));
  }
}

export { icon };
