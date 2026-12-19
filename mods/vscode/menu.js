// Drop-down menus: the title bar's menu bar, the gear in the activity bar and the "..." buttons.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, knownAgents, machines, openOverlay, props, run, setShared, shared, spaces, theme } from "herdr";
import { gh, icon, openForeign, popupClosed, setSidebar, shortcutFor, toggleSidebar, togglePopup, toggleView } from "./common.js";

const SEP = "-";
const item = (label, command, args, key) => ({ label, command, args, key: key ?? command });
const newAgent = () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });

// Where a menu opens: under its trigger, or with `above` over it. With `beside` ("down" or "up")
// it opens to the trigger's right instead, as VS Code opens an activity bar item's menu so the
// bar stays in view: level with the item's top and running down for the items at the top, level
// with its bottom and running up for those at the bottom, 2px past the item.
function anchor(b, height, { above = false, beside = null, gap = 4 } = {}) {
  if (!b) return "pointer";
  if (beside) return { x: b.x + b.width + 2, y: beside === "up" ? b.y + b.height - height : b.y };
  return { x: b.x, y: above ? b.y - height - gap : b.y + b.height + gap };
}

// Herdr's new-agent menu (the shipped new-menu mod) draws itself min(491, 167 + 31 per row) tall:
// a row per installed agent plus up to two that aren't, at least one. It reads the agents from
// shared "new-menu.agents", per machine, so the popup is sized from the same list. Until that has
// been checked (a fresh start, another machine) the menu shows one "Checking…" row and grows once
// the check is back, so the popup keeps herdr's full 512 then; warmNewMenu fills the list early.
const NEW_MENU_AGENTS = "new-menu.agents";
const where = () => spaces().find(s => s.active)?.machine ?? null;

function newMenuHeight() {
  const agents = shared(NEW_MENU_AGENTS)?.[where() ?? ""];
  if (!agents) return 512;
  const installed = agents.filter(a => a.installed).length;
  const rows = installed + Math.min(2, agents.length - installed);
  return Math.min(491, 167 + Math.max(1, rows) * 31) + 2; // and the popup's 1px border
}

// Checks the active machine's agents once, as the menu itself does, into the list it reads.
const warmed = new Set();
export function warmNewMenu() {
  const machine = where();
  if (warmed.has(machine)) return;
  warmed.add(machine);
  knownAgents({ on: machine })
    .then(agents => setShared(NEW_MENU_AGENTS, { ...shared(NEW_MENU_AGENTS), [machine ?? ""]: agents }))
    .catch(() => warmed.delete(machine));
}

// Herdr's new-agent menu as a toggling popup (placed as anchor() says), sized to its items.
export function openNewAgent(key, e, { above = false, beside = null } = {}) {
  const width = 250, height = newMenuHeight();
  return openForeign(key, { mod: "new-menu", width, height, at: anchor(e?.bounds, height, { above, beside }) });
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
    item("Check for Updates…", "app.check_updates"),
    SEP,
    item("Settings", "app.settings"),
  ],
  manage: [
    item("Command Palette…", "app.palette"),
    SEP,
    item("Settings", "app.settings"),
    item("Keyboard Shortcuts", "app.help"),
    item("Themes", "app.settings", { section: "look" }, "app.settings:look"),
    SEP,
    item("Switch Layout", "layout.switch"),
    item("Check for Updates…", "app.check_updates"),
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

export const MENUBAR = [["space", "Space"], ["tab", "Tab"], ["pane", "Pane"], ["terminal", "Terminal"], ["view", "View"], ["help", "Help"]];

const ROW = 26, GAP = 9, PAD = 4;
export const menuHeight = name => (MENUS[name] ?? []).reduce((h, it) => h + (it === SEP ? GAP : ROW), PAD * 2 + 2);

// Opens a menu under (or, with `above`, over) the element a mouse event came from.
export function openMenu(name, e, { above = false, beside = null, width = 270 } = {}) {
  const height = menuHeight(name);
  const at = anchor(e?.bounds, height, { above, beside, gap: above ? 4 : 2 });
  return togglePopup(`menu:${name}`, () =>
    openOverlay({ mod: "vscode", kind: "popup", width, height, at, props: { part: "menu", menu: name } }));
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
    this.at = -1;
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.scroll = ScrollHandle.new();
  }

  close() { popupClosed(props()?.overlay); }

  activate(it) {
    closeOverlay(props().overlay);
    if (it.action) it.action();
    else run(it.command, it.args ?? {});
  }

  render() {
    const t = theme();
    const g = gh(t); // menu.background / .foreground / .selectionBackground
    const items = MENUS[this.name] ?? [];
    const pickable = items.map((it, i) => it === SEP ? -1 : i).filter(i => i >= 0);
    const move = step => {
      const pos = pickable.indexOf(this.at);
      this.at = pickable[(pos + step + pickable.length) % pickable.length] ?? -1;
    };
    return v_flex().id("vsc-menu").track_focus(this.focus).size_full().py(PAD).px(4).bg(g.menu).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "down") move(this.at < 0 ? 0 : 1);
        else if (e.key === "up") move(this.at < 0 ? 0 : -1);
        else if (e.key === "enter" && this.at >= 0) this.activate(items[this.at]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(items.map((it, i) => {
        if (it === SEP) return div().h(GAP).flex_none().flex().items_center().px(6)
          .child(div().h(1).w_full().bg(t.border));
        const key = it.key ? shortcutFor(it.key) : "";
        return h_flex().id(`vsc-menu-${i}`).h(ROW).flex_none().px(10).gap(16).items_center().rounded(4)
          .text_color(g.menuForeground)
          // menu.selectionBackground follows list.activeSelectionBackground in the GitHub theme.
          .when(i === this.at, el => el.bg(g.menuSelection))
          .hover(s => s.bg(g.menuSelection))
          .on_hover((on, cx) => { if (on) { this.at = i; cx.notify(); } })
          .on_click(() => this.activate(it))
          .child(div().flex_1().min_w(0).truncate().child(it.label))
          .when(Boolean(key), el => el.child(div().flex_none().text_size(12).text_color(t.muted).child(key)));
      }));
  }
}

export { icon };
