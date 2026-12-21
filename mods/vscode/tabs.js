// The editor group's tab strip as VS Code's modern UI draws it: tabs on
// editorGroupHeader.tabsBackground with no borders; the active one is a rounded pill in
// list.inactiveSelectionBackground with tab.activeForeground text, the others plain
// tab.inactiveForeground text that gets list.hoverBackground on hover.
import { div, image, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { openOverlay, panes, run, spaces, theme } from "herdr";
import { gh, hideTip, icon, tip, tipHover, toolbarHover } from "./common.js";
import { openMenu, openNewAgent } from "./menu.js";

const clean = s => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// As the shipped tab bar: a tab nobody named follows its agent's live title.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? (lead?.mod ? lead.title : null) ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}


export class Tabs {
  constructor() {
    this.pressed = null;
    this.hovered = null;
    this.scroll = ScrollHandle.new();
  }

  // VS Code's editor actions: icon.foreground, over toolbar.hoverBackground on hover.
  action(g, id, glyph, label, onDown) {
    return tip(toolbarHover(div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(5), g)
      .accessibility_label(label)
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); onDown(e); })
      .child(icon(glyph, 16).text_color(g.icon)), id, label).flex_none();
  }

  render() {
    const t = theme();
    const g = gh(t);
    const space = spaces().find(s => s.active);
    const shown = space?.tabs ?? [];
    const all = panes();
    const active = shown.findIndex(x => x.active);
    if (active !== this.active) { this.active = active; if (active >= 0) this.scroll.scroll_to_item(active); }

    const item = (c, i) => {
      const lead = all.find(p => p.tab === c.id && p.program?.agent) ?? all.find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      const on = c.active;
      const ink = on ? t.foreground : t.muted;
      const showClose = on || this.hovered === c.id;
      // As VS Code's modern tabs: the icon 6px in, 10px from the text to the close button and 7px
      // past it, the close button's room kept on every tab (it shows on hover).
      return tip(h_flex().id(`vsc-tab-${c.id}`).h(24).flex_none().pl(6).pr(2).gap(6).items_center().rounded(5)
        .text_size(13).text_color(ink)
        .when(on, el => el.bg(g.inactiveSelection))
        .when(!on, el => el.hover(s => s.bg(t.hover)))
        .accessibility_label(name)
        .on_hover((h, cx) => { this.hovered = h ? c.id : this.hovered === c.id ? null : this.hovered; tipHover(`tab-${c.id}`, h, cx); cx.notify(); })
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          hideTip(cx);
          this.pressed = c.id;
          if (e.click_count === 2) run("tab.rename", { id: c.id });
        })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from && from !== c.id && shown.some(x => x.id === from)) run("tab.move", { id: from, index: i + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } });
        })
        .when(Boolean(program?.icon), el => el.child(div().flex_none().opacity(on ? 1 : 0.75)
          .child(program.tint ? svg(program.icon).size(14).text_color(ink) : image(program.icon).size(14))))
        .child(div().min_w(0).max_w(200).truncate().child(name))
        .when(Boolean(c.zoomed), el => el.child(icon("minimize-2", 12).text_color(t.accent)))
        .child(div().w(18).h(18).flex_none().flex().items_center().justify_center()
          .when(c.status === "working" && !showClose, el => el.child(icon("loader-circle", 12).text_color(t.working).spin(900)))
          .when((c.status === "blocked" || c.status === "done") && !showClose,
            el => el.child(div().size(7).rounded_full().bg(t[c.status])))
          .when(showClose, el => el.child(tip(div().id(`vsc-tab-x-${c.id}`).size(18).flex_none().flex().items_center().justify_center().rounded(4)
            .text_color(ink).hover(s => s.bg(t.hover)).accessibility_label("Close tab")
            .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); hideTip(cx); })
            .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
            .child(icon("x", 15)), `tab-x-${c.id}`, "Close").flex_none()))), `tab-${c.id}`, name, "bottom", { hover: false });
    };

    // VS Code's tab bar: 32px under the card's outline (its 1px padding and this block's 31), the
    // tabs 4px from the outline above, below and on the left, 2px apart.
    return h_flex().id("vsc-tabs").size_full().min_w(0).items_center().pl(3).pt(3).pb(4).bg(t.chrome).rounded_t(5)
      .on_window_mouse_move(e => { if (e.pressed_button !== "left") this.pressed = null; })
      .on_scroll_wheel(e => {
        const dy = e.delta_lines?.y ?? (Math.abs(e.delta?.y ?? 0) > 20 ? e.delta.y : 0);
        if (dy) run(dy > 0 ? "tab.prev" : "tab.next");
      })
      .child(h_flex().id("vsc-tab-scroll").flex_initial().min_w(0).h_full().items_center().gap(2).overflow_x_scroll().track_scroll(this.scroll)
        .children(shown.map(item)))
      .child(h_flex().flex_1().min_w(0).h_full().items_center().pl(2).pr(2).gap(2)
        // New Tab opens Herdr's new-agent menu (an agent or a terminal in a new tab), under it;
        // only with a space open, as with none there is nowhere to put the tab.
        .when(Boolean(space), el => el.child(this.action(g, "vsc-tab-new", "square-dashed-plus", "New Tab…", e => openNewAgent("new-agent:tabs", e))))
        .child(div().flex_1())
        // Split and More Actions act on the space's panes: none without a space either.
        .when(Boolean(space), el => el
          .child(this.action(g, "vsc-tab-split", "columns-2-plus-right", "Split Right", () => run("pane.split", { direction: "right" })))
          .child(this.action(g, "vsc-tab-split-down", "rows-2-plus-bottom", "Split Down", () => run("pane.split", { direction: "down" })))
          .child(this.action(g, "vsc-tab-more", "ellipsis", "More Actions…", e => openMenu("editor", e)))));
  }
}
