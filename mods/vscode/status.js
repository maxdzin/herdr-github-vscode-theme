// VS Code's status bar: statusBar.background (the editor's color), statusBar.foreground text,
// no top line (as in the modern UI). Left: machine (the remote indicator), branch, agent counts.
// Right: focused pane, tab, zoom, program and the notifications bell.
import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, focused, panes, run, settings, spaces, theme, updates } from "herdr";
import { gh, hideTip, icon, inkOn, mix, tip, toggleView } from "./common.js";
import { openMachines } from "./menu.js";

const stop = (_e, cx) => cx.stop_propagation();

export class StatusBar {
  // As VS Code draws status items: a 24px box with 4px corners (4px above and below it in the
  // 32px bar), 6px around its content,
  // 2px apart (17-18px between items' text), 4px from an icon to its text. On hover the box gets
  // statusBarItem.hoverBackground, which the GitHub theme leaves at VS Code's default:
  // 12% black on a light bar, 12% white on a dark one. The text keeps its color.
  // Its tooltip sits above it. An item with only an icon (`square`) is a 24px square.
  item(t, id, label, children, onDown, gap = 4, square = false) {
    const hover = mix(t.background, inkOn(t.background), 0.118); // #e1e1e1 on white, as VS Code
    return h_flex().h_full().flex_none().px(2).items_center()
      .child(tip(h_flex().id(`vsc-sb-${id}`).h(24).px(6).gap(gap).items_center().rounded(4)
        .when(square, el => el.w(24).px(0).justify_center())
        .hover(s => s.bg(hover)).accessibility_label(label)
        .when(Boolean(onDown), el => el.on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); onDown(e); }))
        .children(children), `sb-${id}`, label, "top"));
  }

  render() {
    const t = theme();
    const g = gh(t);
    const space = spaces().find(s => s.active);
    const tab = space?.tabs.find(x => x.active);
    const f = focused();
    const all = panes();
    const inTab = all.filter(p => p.tab === tab?.id);
    const pane = inTab.find(p => p.pane === f?.pane) ?? inTab.find(p => p.focused) ?? inTab[0];
    const list = agents();
    const count = s => list.filter(a => a.status === s).length;
    const [blocked, working, done] = [count("blocked"), count("working"), count("done")];
    const machine = space?.machine ?? null;
    const branch = pane?.branch ?? space?.branch;
    const zoom = Math.round((settings().zoom ?? 1) * 100);
    const { app, mode } = updates();
    const update = Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading)));
    const program = pane?.program;

    const left = h_flex().h_full().items_center()
      // statusBarItem.remoteBackground / remoteForeground
      .child(this.item(t, "remote", "Machines", [icon(machine ? "server" : "chevrons-right-left", 14), div().child(machine ?? "This computer")],
        e => openMachines("machines:status", e)))
      .when(Boolean(branch), el => el.child(this.item(t, "branch", "Branch", [icon("git-branch", 14), div().max_w(220).truncate().child(branch)],
        () => toggleView("changes"))))
      // Packed like VS Code's problems item (⊗0 ⚠0 ⓘ1): 4px between every icon and count. A state
      // with agents in it takes the theme's color for it: warning, info, success.
      .child(this.item(t, "agents", "Agents: need you · working · finished", [
        icon("circle-exclamation-point", 14).text_color(blocked ? g.warning : g.status), div().child(String(blocked)),
        icon("loader-circle", 14).text_color(working ? g.info : g.status).when(working > 0, el => el.spin(1200)), div().child(String(working)),
        icon("circle-check", 14).text_color(done ? g.success : g.status), div().child(String(done)),
      ], () => toggleView("explorer"), 3));

    const right = h_flex().h_full().items_center()
      .when(inTab.length > 1, el => el.child(this.item(t, "pane", "Focused pane",
        [div().child(`Pane ${Math.max(1, inTab.indexOf(pane) + 1)}/${inTab.length}`)])))
      .when(tab && tab.panes !== undefined, el => el.child(this.item(t, "tab", "Tab",
        [icon("gallery-horizontal-end", 14), div().child(`Tab ${tab.index}/${space.tabs.length}`)], () => run("tab.next"))))
      .when(zoom !== 100, el => el.child(this.item(t, "zoom", "Reset zoom", [icon("search", 13), div().child(`${zoom}%`)], () => run("app.zoom_reset"))))
      .when(Boolean(program), el => el.child(this.item(t, "program", "Program", [
        program.icon ? (program.tint ? svg(program.icon).size(13).text_color(g.status) : image(program.icon).size(13)) : icon("terminal", 13),
        div().child(program.name)])))
      .child(this.item(t, "bell", update ? "An update is ready" : "No new notifications",
        [div().relative().child(icon("bell", 14)).when(update, el => el.child(div().absolute().top(-1).right(-1).size(6).rounded_full().bg(t.accent)))],
        () => run(update ? "app.settings" : "app.whats_new", update ? { section: "updates" } : {}), 4, true));

    // 10px to the window's edge (20px to the first icon, 19px from the last, as in VS Code). No top line:
    // the modern UI separates it from the cards with the 4px gap above.
    return h_flex().id("vsc-status").size_full().px(10).justify_between().bg(t.background)
      .text_size(12).text_color(g.status)
      .child(left).child(right);
  }
}
