// Each pane's header as VS Code's breadcrumbs bar: program › folder › … › branch.
// breadcrumb.foreground for the trail, breadcrumb.focusForeground for the focused pane's name.
import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, shared, theme } from "herdr";
import { gh, hideTip, icon, inkOn, mix, tildify, tip, toolbarHover } from "./common.js";
import { HEAD } from "./status.js";

// Over a program's own background, ink that reads on it.
function onProgram(t, background) {
  const ink = inkOn(background);
  return { ...t, foreground: ink, muted: mix(background, ink, 0.78), dim: mix(background, ink, 0.6), hover: mix(background, ink, 0.12),
    accent: ink, working: ink, blocked: ink, done: ink };
}

export class Crumbs {
  constructor() { this.hovered = false; }

  // Toolbar buttons as VS Code's editor actions: icon.foreground, over toolbar.hoverBackground on
  // hover. Over a program's own background, the ink that reads on it, over its hover shade.
  button(c, id, glyph, label, command, args) {
    return tip(toolbarHover(div().id(id).size(20).flex_none().flex().items_center().justify_center().rounded(4), c.g)
      .accessibility_label(label)
      .on_click((_e, cx) => { cx.stop_propagation(); hideTip(cx); run(command, args); })
      .child(icon(glyph, 14).text_color(c.ink)), id, label).flex_none();
  }

  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(x => x.pane === pane);
    if (!p) return div();
    const base = theme();
    const background = p.program_background;
    const t = background ? onProgram(base, background) : base;
    const g = gh(base);
    const c = background ? { g: { ...g, toolbarHover: t.hover, toolbarOutline: "#00000000" }, ink: t.foreground } : { g, ink: g.icon };
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const folder = tildify(p.cwd);
    // Long paths keep their last three folders, as breadcrumbs scrolled to the end would.
    let parts = folder ? folder.split("/").filter((s, i) => s || i === 0).map(s => s || "/") : [];
    if (parts.length > 4) parts = ["…", ...parts.slice(-3)];
    // Source Control's diff tab: the file's path in its repository, as VS Code's breadcrumbs.
    const diff = p.mod === "vscode" ? shared("vscode.scm.diff") : null;
    if (diff) parts = diff.path.split("/");
    const sep = () => icon("chevron-right", 12).text_color(t.dim);
    const pic = p.program?.icon
      ? (p.program.tint ? svg(p.program.icon).size(14).flex_none().text_color(p.focused ? t.foreground : t.muted) : image(p.program.icon).size(14).flex_none())
      : null;
    const st = p.status;
    const siblings = all.filter(o => o.tab === p.tab).length;
    // The focused pane's branch as the status bar just read it: Herdr's own lags a checkout.
    const head = shared(HEAD);
    const branch = head?.pane === pane && head.branch ? head.branch : p.branch;

    return h_flex().id(`vsc-crumbs-${pane}`).size_full().pl(14).pr(6).gap(4).items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5).text_color(t.muted)
      .on_hover((h, cx) => { this.hovered = h; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      // The trail takes what the controls leave and is cut off at its right end, so a long one never
      // pushes the status, the hover controls or the Zoomed pill out of the pane.
      .child(h_flex().flex_1().min_w(0).overflow_hidden().gap(4).items_center()
        .when(Boolean(pic) && !diff, el => el.child(div().flex_none().mr(2).opacity(p.focused || background ? 1 : 0.7).child(pic)))
        .when(!diff, el => el.child(div().flex_none().max_w(240).truncate().text_color(p.focused ? t.foreground : t.muted).child(name)))
        .children(parts.flatMap((part, i) => [...(diff && i === 0 ? [] : [sep()]), div().flex_none().max_w(200).truncate()
          .when(i === parts.length - 1 && p.focused, el => el.text_color(t.foreground)).child(part)]))
        .when(Boolean(branch) && !diff, el => el.child(sep()).child(h_flex().flex_none().gap(4).items_center()
          .child(icon("git-branch", 12)).child(div().max_w(180).truncate().child(branch))))
      )
      .when(st === "working", el => el.child(icon("loader-circle", 12).text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().h(16).px(6).flex().items_center().rounded(8)
        .bg(t.blocked).text_size(10.5).font_semibold().text_color(inkOn(t.blocked)).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded_full().bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(c, `vsc-c-r-${pane}`, "columns-2-plus-right", "Split Right", "pane.split", { direction: "right", pane }))
        .child(this.button(c, `vsc-c-d-${pane}`, "rows-2-plus-bottom", "Split Down", "pane.split", { direction: "down", pane }))
        .child(this.button(c, `vsc-c-z-${pane}`, p.zoomed ? "minimize-2" : "maximize-2", p.zoomed ? "Restore" : "Maximize", "pane.zoom", { pane }))
        .child(this.button(c, `vsc-c-x-${pane}`, "x", "Close Pane", "pane.close", { pane })))
      .when(p.zoomed, el => el.child(tip(div().id(`vsc-zoomed-${pane}`).flex_none().h(16).px(6).flex().items_center().rounded(8)
        .bg(t.accent).text_size(10.5).font_semibold().text_color(t.accent_foreground).accessibility_label("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); hideTip(cx); run("pane.zoom", { pane }); })
        .child(`Zoomed · ${siblings}`), `zoomed-${pane}`, "Show all panes")));
  }
}
