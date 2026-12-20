// VS Code's activity bar (the icon strip on the left) and the side bar's title row.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, theme, updates } from "herdr";
import { VIEWS, gh, hideTip, icon, sidebarState, tip, tipHover, toggleView, toolbarHover } from "./common.js";
import { openMenu, openNewAgent } from "./menu.js";
import { refreshPending, requestScm, scmRequest } from "./scm.js";

const stop = (_e, cx) => cx.stop_propagation();

// activityBarBadge.background / .foreground
function badge(t, text) {
  return h_flex().absolute().bottom(-2).right(-3).min_w(16).h(16).px(4).rounded(8).items_center().justify_center()
    .bg(t.accent).text_size(9.5).font_semibold().text_color(t.accent_foreground).text_center().child(text);
}

export class ActivityBar {
  constructor() { this.hovered = null; }

  // As VS Code's modern UI draws it: the current item is a rounded square in
  // list.inactiveSelectionBackground with its icon in activityBar.foreground; the others use
  // activityBar.inactiveForeground and light up on hover, on list.hoverBackground (the theme's
  // hover), which is a shade apart from the current item's. The tooltip sits to the right.
  // The icon doesn't take a hover text color from its parent, so the hovered item is tracked and
  // its icon colored directly.
  item(t, id, glyph, label, { on = false, action, onDown, count = 0, extra = el => el }) {
    const lit = on || this.hovered === id;
    return tip(extra(div().id(`vsc-act-${id}`).relative().size(32).flex_none().flex().items_center().justify_center().rounded(5)
      .when(on, el => el.bg(gh(t).inactiveSelection))
      .when(!on, el => el.hover(s => s.bg(t.hover)))
      .on_hover((h, cx) => {
        this.hovered = h ? id : this.hovered === id ? null : this.hovered;
        tipHover(`act-${id}`, h, cx);
        cx.notify();
      })
      .accessibility_label(label)
      .when(Boolean(onDown), el => el.on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); onDown(e); }))
      .when(Boolean(action), el => el.on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); hideTip(cx); }).on_click(action))
      .child(icon(glyph, 22).text_color(lit ? t.foreground : t.dim))
      .when(count > 0, el => el.child(badge(t, count > 99 ? "99+" : String(count))))), `act-${id}`, label, "right", { hover: false }).flex_none();
  }

  render() {
    const t = theme();
    const { visible, view } = sidebarState();
    const needs = agents().filter(a => a.status === "blocked" || a.status === "done").length;
    const { app, mode } = updates();
    const update = Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading)));
    const views = VIEWS.map(v => this.item(t, v.id, v.icon, v.tip, {
      on: visible && view === v.id, action: () => toggleView(v.id), count: v.id === "explorer" ? needs : 0,
    }));
    return v_flex().id("vsc-activity").size_full().items_center().justify_between().py(5)
      .child(v_flex().items_center().gap(12).children(views))
      // New agent sits at the bottom, over Manage; both menus open upward from there.
      .child(v_flex().items_center().gap(12)
        .child(this.item(t, "new", "square-dashed-plus", "New agent…",
          { onDown: e => openNewAgent("new-agent:activity", e, { beside: "up" }) }))
        .child(this.item(t, "manage", "settings", "Manage", { onDown: e => openMenu("manage", e, { beside: "up" }),
          extra: el => el.when(update, el => el.child(div().absolute().top(4).right(4).size(7).rounded_full().bg(t.accent))) })));
  }
}

// Refresh spins while its scan is pending, and for at least one turn so a quick one still shows.
const TURN = 900;

export class SideHead {
  render(cx) {
    const t = theme();
    const g = gh(t);
    const { view } = sidebarState();
    const req = scmRequest();
    const turning = req?.what === "refresh" && Date.now() - req.at < TURN;
    if (turning && this.turned !== req.at) {
      this.turned = req.at;
      cx.spawn(async cx => { await cx.sleep(Math.max(0, TURN - (Date.now() - req.at))); cx.notify(); });
    }
    const spinning = view === "changes" && (turning || refreshPending());
    const title = VIEWS.find(v => v.id === view)?.title ?? "Explorer";
    // A toolbar button: icon.foreground, over toolbar.hoverBackground on hover.
    const button = (id, glyph, label, down, spin = false) => tip(toolbarHover(div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(5), g)
      .accessibility_label(label)
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); down(e, cx); })
      .child(icon(glyph, 16).text_color(g.icon).when(spin, el => el.spin(TURN))), id, label).flex_none();
    return h_flex().id("vsc-sidehead").size_full().pl(12).pr(6).items_center().justify_between()
      // VS Code's view title: 12px semibold, 2px above the row's middle.
      .child(div().pb(4).text_size(12).font_semibold().text_color(t.foreground).child(title))
      .child(h_flex().items_center()
        // Source Control's Refresh, as VS Code's title action (its Commit is the big button).
        .when(view === "changes", el => el
          .child(button("vsc-scm-refresh", "rotate-cw", "Refresh", () => requestScm("refresh"), spinning)))
        // More Actions (new space, tab or agent; hide the side bar) belongs to Explorer only.
        .when(view === "explorer", el => el
          .child(button("vsc-side-more", "ellipsis", "More Actions…", e => openMenu("side", e)))));
  }
}
