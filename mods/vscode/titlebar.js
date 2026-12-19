// VS Code's title bar: logo and menu bar, back/forward, the command center, layout controls and
// (where the system draws none) the window buttons.
import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, run, setWindowTitle, settings, spaces, theme, window, agents } from "herdr";
import { gh, hideTip, icon, inkOn, sidebarState, shortcutFor, tip, toggleSidebar } from "./common.js";
import { MENUBAR, openMenu, openNewAgent } from "./menu.js";

const press = (_e, cx) => { cx.stop_propagation(); hideTip(cx); };

export class TitleBar {
  constructor() { this.title = undefined; }

  syncWindowTitle(space, tab) {
    const lead = panes().find(p => p.tab === tab?.id && p.focused) ?? panes().find(p => p.tab === tab?.id);
    const name = tab ? (tab.named ? tab.name : lead?.program?.name ?? `Tab ${tab.name}`) : null;
    const title = [name, space?.name, "Herdr"].filter(Boolean).join(" - ");
    if (title !== this.title) { this.title = title; setWindowTitle(title); }
  }

  iconButton(t, id, glyph, label, action, { size = 16, on = false } = {}) {
    return tip(div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(5)
      .text_color(on ? t.foreground : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .accessibility_label(label).on_mouse_down("left", press).on_click(action)
      .child(icon(glyph, size)), id, label);
  }

  windowButton(t, id, glyph, label, action, danger = false) {
    return tip(div().id(id).w(46).h_full().flex_none().flex().items_center().justify_center()
      .text_color(t.muted)
      .hover(s => danger ? s.bg("#e81123").text_color("#ffffff") : s.bg(t.hover).text_color(t.foreground))
      .accessibility_label(label).on_mouse_down("left", press).on_click(action)
      .child(icon(glyph, 16)), id, label).h_full();
  }

  render() {
    const t = theme();
    const g = gh(t); // titleBar.activeForeground / inactiveForeground for the menu bar
    const w = window();
    const space = spaces().find(s => s.active);
    const tab = space?.tabs.find(x => x.active);
    this.syncWindowTitle(space, tab);
    const mac = w?.platform === "macos";
    const lights = mac && w?.titlebar === "none" && !w?.fullscreen;
    const needs = agents().filter(a => a.status === "blocked").length;
    const palette = shortcutFor("app.palette");

    const menus = h_flex().h_full().items_center().gap(1).children(MENUBAR.map(([name, label]) =>
      div().id(`vsc-mb-${name}`).h(24).px(7).flex().items_center().rounded(5).text_size(13)
        .text_color(w?.active === false ? g.titleInactive : g.title)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); openMenu(name, e); })
        .child(label)));

    const left = h_flex().flex_1().min_w(0).h_full().items_center().gap(4)
      .pl(lights ? 78 : 10)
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
      .child(this.iconButton(t, "vsc-back", "arrow-left", "Previous space", () => run("space.prev")))
      .child(this.iconButton(t, "vsc-fwd", "arrow-right", "Next space", () => run("space.next")))
      .child(tip(centerBox, "command-center", ccTip).flex_1().min_w(0));

    const { visible } = sidebarState();
    const right = h_flex().flex_1().min_w(0).h_full().items_center().justify_end().gap(2)
      .child(this.iconButton(t, "vsc-toggle-side", "panel-left", "Toggle Primary Side Bar", toggleSidebar, { on: visible }))
      .child(this.iconButton(t, "vsc-split-down", "panel-bottom", "Split Down", () => run("pane.split", { direction: "down" })))
      .child(this.iconButton(t, "vsc-split-right", "panel-right", "Split Right", () => run("pane.split", { direction: "right" })))
      .when(Boolean(w?.buttons), el => el.child(h_flex().h_full().ml(8)
        .child(this.windowButton(t, "vsc-min", "minus", "Minimize", () => run("window.minimize")))
        .child(this.windowButton(t, "vsc-max", w.maximized ? "copy" : "square", w.maximized ? "Restore" : "Maximize", () => run("window.maximize")))
        .child(this.windowButton(t, "vsc-close", "x", "Close", () => run("window.close"), true))))
      .when(!w?.buttons, el => el.pr(8));

    // titleBar.activeBackground / inactiveBackground, titleBar.border.
    return h_flex().id("vsc-titlebar").size_full().items_center().bg(w?.active === false ? t.chrome : t.background)
      .border_b(1).border_color(t.border)
      .on_size_change(({ width }, cx) => {
        const logical = width / (settings().zoom || 1);
        if (logical !== this.width) { this.width = logical; cx.notify(); }
      })
      .child(left).child(center).child(right);
  }
}
