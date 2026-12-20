// Explorer: the spaces and agents lists of Herdr's shipped sheet-side mod (copied in sheet/, as a
// mod can't import another's files), under section headers drawn as VS Code's: the title in 12px
// semibold foreground, the agents' count in a badge at the right, and toolbar buttons in
// icon.foreground that fade to 40% when there's nothing for them to do.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, run, spaces, theme } from "herdr";
import { countBadge, gh, hideTip, icon, openForeign, tip, toolbarHover } from "./common.js";
import { AgentList, groupedBySpace } from "./sheet/agents.js";
import { SpaceList } from "./sheet/spaces.js";

// As the Files view's header: a 22px line (the buttons' height) with 4px above and below.

// A section header's action, as VS Code's: 22px, its icon in icon.foreground over
// toolbar.hoverBackground on hover; disabled, the whole button at 40% and no hover.
function action(g, id, glyph, label, run, { disabled = false } = {}) {
  return tip(div().id(id).size(22).flex().flex_none().items_center().justify_center().rounded(5)
    .when(!disabled, el => toolbarHover(el, g)
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); run(e, cx); }))
    .when(disabled, el => el.opacity(0.4))
    .accessibility_label(label)
    .child(icon(glyph, 16).text_color(g.icon)), id, label).flex_none();
}

function header(t, title, ...rest) {
  return h_flex().py(4).flex_none().pl(16).pr(8).gap(6).items_center()
    .child(div().text_size(12).font_semibold().text_color(t.foreground).child(title))
    .children(rest.filter(Boolean));
}

export class ExplorerSpaces {
  constructor(cx) {
    this.list = new SpaceList(cx, !checking());
    this.scroll = ScrollHandle.new();
  }

  reveal() {
    if (this.list.activeAt >= 0) this.scroll.scroll_to_item(this.list.activeAt);
  }

  cancelDrag(cx) {
    if (this.list.pressed === null) return;
    this.list.pressed = this.list.over = null;
    cx.notify();
  }

  render() {
    const t = theme(), g = gh(t);
    const all = spaces();
    const rows = this.list.rows(t, false, all);
    const active = all.find(s => s.active)?.id;
    if (active !== this.revealed || this.list.activeAt !== this.revealedAt) {
      this.revealed = active; this.revealedAt = this.list.activeAt;
      this.reveal();
    }
    return v_flex().size_full().min_h(0).text_size(13)
      .on_window_mouse_move((e, cx) => { if (e.pressed_button !== "left") this.cancelDrag(cx); })
      .child(header(t, "Spaces", div().flex_1(),
        action(g, "vsc-new-space", "plus", "New Space", () => run("space.new"))))
      .child(v_flex().id("vsc-spaces").flex_1().min_h(0).px(8)
        .overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (this.list.activeAt >= 0) { this.reveal(); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => this.cancelDrag(cx))
        .children(rows));
  }
}

export class ExplorerAgents {
  constructor(cx) { this.list = new AgentList(cx, !checking()); }

  render() {
    const t = theme(), g = gh(t);
    const list = agents(), grouped = groupedBySpace(), selected = spaces().some(s => s.active);
    // Grouped by space there's no "Needs you" group, so the header says how many need you.
    const needs = grouped ? list.filter(a => a.status === "blocked").length : 0;
    // Herdr's sort menu, under the button and level with its right edge.
    const sort = action(g, "vsc-agent-sort", grouped ? "layers" : "clock",
      `Sort Agents: ${grouped ? "Grouped by Space" : "Priority"}`,
      e => {
        const b = e?.bounds, width = 200, height = 140;
        openForeign("agents-sort", { mod: "agents", props: { sortMenu: true }, width, height,
          at: b ? { x: b.x + b.width - width, y: b.y + b.height + 4 } : "pointer" });
      }, { disabled: list.length === 0 });
    return v_flex().size_full().min_h(0).text_size(13)
      .child(header(t, "Agents",
        div().flex_1().min_w(0).truncate().text_size(12).text_color(t.blocked)
          .child(needs > 0 ? `${needs} ${needs === 1 ? "needs" : "need"} you` : ""),
        sort,
        list.length > 0 ? countBadge(g, list.length) : null))
      // With no space selected there's nowhere to start an agent, so it says to select one first.
      .when(!selected || list.length === 0, el => el.child(div().px(20).py(12).text_size(13).line_height("20px").text_color(t.dim)
        .child(selected ? "Agents show up here once they report their status." : "Select space to start")))
      .child(v_flex().id("vsc-agents").flex_1().min_h(0).px(8)
        .overflow_y_scrollbar().mode("hover").children(this.list.rows(t, false)));
  }
}
