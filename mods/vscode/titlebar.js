// VS Code's title bar: logo and menu bar, back/forward, the command center, layout controls and
// (where the system draws none) the window buttons.
import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, run, setWindowTitle, settings, spaces, theme, window, agents } from "herdr";
import { gh, hideTip, icon, inkOn, sidebarState, shortcutFor, syncActivityBar, tip, tipHover, toggleSidebar, toolbarHover } from "./common.js";
import { MENUBAR, openMenu, openNewAgent, warmNewMenu } from "./menu.js";

const press = (_e, cx) => { cx.stop_propagation(); hideTip(cx); };

export class TitleBar {
  constructor() { this.title = undefined; this.hovered = null; }

  syncWindowTitle(space, tab) {
    const lead = panes().find(p => p.tab === tab?.id && p.focused) ?? panes().find(p => p.tab === tab?.id);
    const name = tab ? (tab.named ? tab.name : lead?.program?.name ?? `Tab ${tab.name}`) : null;
    const title = [name, space?.name, "Herdr"].filter(Boolean).join(" - ");
    if (title !== this.title) { this.title = title; setWindowTitle(title); }
  }

  // Title bar icons are in the title bar's text color (titleBar.activeForeground, or
  // inactiveForeground in an inactive window) and keep it on hover, over toolbar.hoverBackground.
  // VS Code dims an inactive title bar's contents to 60%, all but the window controls.
  iconButton(c, id, glyph, label, action) {
    return tip(toolbarHover(div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(5), c.g)
      .when(c.inactive, el => el.opacity(0.6))
      .accessibility_label(label).on_mouse_down("left", press).on_click(action)
      .child(icon(glyph, 16).text_color(c.ink)), id, label).flex_none();
  }

  // VS Code's window controls: white (or on a light title bar, black) at 10% on hover, and Close
  // in red with a white icon. The icon doesn't take a hover color from its parent, so the hovered
  // button is tracked. The hover is a square the size of the other title bar buttons, 4px in from
  // the button's sides, with their corners.
  windowButton(c, id, glyph, label, action, danger = false) {
    const red = danger && this.hovered === id;
    return h_flex().w(34).h_full().flex_none().px(4).items_center().child(tip(div().id(id).size(26).flex_none().flex().items_center().justify_center()
      .rounded(5).hover(s => s.bg(danger ? "#e81123e6" : `${inkOn(c.bg)}1a`))
      .on_hover((h, cx) => {
        this.hovered = h ? id : this.hovered === id ? null : this.hovered;
        tipHover(id, h, cx);
        cx.notify();
      })
      .accessibility_label(label).on_mouse_down("left", press).on_click(action)
      .child(icon(glyph, 16).text_color(red ? "#ffffff" : c.ink)), id, label, "bottom", { hover: false }).flex_none());
  }

  render() {
    const t = theme();
    const g = gh(t); // titleBar.activeForeground / inactiveForeground for the menu bar
    const w = window();
    const space = spaces().find(s => s.active);
    const tab = space?.tabs.find(x => x.active);
    this.syncWindowTitle(space, tab);
    syncActivityBar();
    warmNewMenu(); // so the new-agent menu opens at its size the first time too
    const mac = w?.platform === "macos";
    const lights = mac && w?.titlebar === "none" && !w?.fullscreen;
    const needs = agents().filter(a => a.status === "blocked").length;
    const palette = shortcutFor("app.palette");
    // titleBar.activeBackground / inactiveBackground, and the text and icons on it
    const inactive = w?.active === false;
    const bar = inactive ? t.chrome : t.background;
    const c = { g, inactive, bg: bar, ink: inactive ? g.titleInactive : g.title };

    // menubar.selectionBackground and .selectionBorder default to the toolbar's hover, and
    // .selectionForeground to titleBar.activeForeground.
    const menus = h_flex().h_full().items_center().gap(1).children(MENUBAR.map(([name, label]) =>
      toolbarHover(div().id(`vsc-mb-${name}`).h(24).px(6).flex().items_center().rounded(5).text_size(13), g)
        .text_color(c.ink).hover(s => s.text_color(g.title))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); openMenu(name, e); })
        .child(label)));

    const left = h_flex().flex_1().min_w(0).h_full().items_center().gap(4)
      .pl(lights ? 78 : 10)
      .when(inactive, el => el.opacity(0.6))
      .child(image("frame/welcome/herdr.png").size(16).rounded(3).flex_none().mr(4))
      .child(menus);

    const ccTip = palette ? `Search or run (${palette})` : "Search or run";
    const centerBox = h_flex().id("vsc-command-center").h(24).w_full().min_w(0).px(8).gap(6).items_center()
      .rounded(6).bg(t.raised).border(1).border_color(t.border).text_size(12.5).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .accessibility_label(ccTip)
      .on_mouse_down("left", press).on_click(() => run("app.palette"))
      .child(icon("search", 14))
      .child(div().flex_1().min_w(0).truncate().child(space?.name ?? "Herdr"))
      .when(needs > 0, el => el.child(h_flex().flex_none().h(16).px(6).rounded(8).items_center().bg(t.blocked)
        .text_size(10.5).font_semibold().text_color(inkOn(t.blocked)).child(`${needs} need${needs === 1 ? "s" : ""} you`)))
      .child(tip(div().id("vsc-cc-agents").flex_none().h(20).px(3).flex().items_center().gap(2).rounded(4)
        .hover(s => s.bg(t.selected)).accessibility_label("New agent…")
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); openNewAgent("new-agent:titlebar", e); })
        .child(icon("bot", 14)).child(icon("chevron-down", 12)), "cc-agents", "New agent…"));

    const center = h_flex().flex_none().w(this.width ? Math.max(220, Math.min(600, this.width * 0.36)) : 420).h_full().items_center().gap(4)
      .child(this.iconButton(c, "vsc-back", "arrow-left", "Previous space", () => run("space.prev")))
      .child(this.iconButton(c, "vsc-fwd", "arrow-right", "Next space", () => run("space.next")))
      .child(tip(centerBox, "command-center", ccTip).flex_1().min_w(0).when(inactive, el => el.opacity(0.6)));

    const { visible } = sidebarState();
    const right = h_flex().flex_1().min_w(0).h_full().items_center().justify_end().gap(2)
      // As VS Code's layout controls, the side bar toggle shows its state by its icon, not its color.
      .child(this.iconButton(c, "vsc-toggle-side", visible ? "panel-left" : "panel-left-dashed", "Toggle Primary Side Bar", toggleSidebar))
      .child(this.iconButton(c, "vsc-split-down", "panel-bottom", "Split Down", () => run("pane.split", { direction: "down" })))
      .child(this.iconButton(c, "vsc-split-right", "panel-right", "Split Right", () => run("pane.split", { direction: "right" })))
      .when(Boolean(w?.buttons), el => el.child(h_flex().h_full().ml(4)
        .child(this.windowButton(c, "vsc-min", "minus", "Minimize", () => run("window.minimize")))
        .child(this.windowButton(c, "vsc-max", w.maximized ? "copy" : "square", w.maximized ? "Restore" : "Maximize", () => run("window.maximize")))
        .child(this.windowButton(c, "vsc-close", "x", "Close", () => run("window.close"), true))))
      .when(!w?.buttons, el => el.pr(8));

    // titleBar.border
    return h_flex().id("vsc-titlebar").size_full().items_center().bg(bar)
      .border_b(1).border_color(t.border)
      .on_size_change(({ width }, cx) => {
        const logical = width / (settings().zoom || 1);
        if (logical !== this.width) { this.width = logical; cx.notify(); }
      })
      .child(left).child(center).child(right);
  }
}
