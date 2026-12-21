// VS Code's status bar: statusBar.background (the editor's color), statusBar.foreground text,
// no top line (as in the modern UI). Left: machine (the remote indicator), branch and sync, agent counts.
// Right: program, focused pane, zoom, tab and the notifications bell.
import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, exec, focused, panes, run, settings, setShared, shared, spaces, theme, updates, window } from "herdr";
import { gh, hideTip, icon, inkOn, mix, tip, toggleView } from "./common.js";
import { openMachines } from "./menu.js";
import {
  askPublish, askSync, branchLocked, githubSlug, publishTo, pullPush, repoLocation, scmRequest, syncing, tellError, tellInfo, tracking,
} from "./scm.js";

const stop = (_e, cx) => cx.stop_propagation();
export const HEAD = "vscode.git.head"; // { pane, branch }: the focused pane's branch, as the status bar last read it

export class StatusBar {
  constructor(cx) {
    this.repo = null; this.where = null; this.scmHover = false;
    this.request = scmRequest()?.at ?? 0;
    this.scan(cx);
    cx.timer.every(3000, cx => { if (!this.scanning) this.scan(cx); });
  }

  // The focused pane's repository: its branch and upstream, how far apart they are, whether the
  // branch has a commit yet and the remotes, for the sync and publish items. A pane with no folder
  // keeps the last one. Called from render, it may not ask for another render (that one shows the
  // change already). Asked while one runs, it runs again after it, so a Refresh or a move to
  // another folder isn't lost.
  scan(cx, rendering = false) {
    const here = repoLocation();
    if (!here || window()?.active === false) return;
    if (this.scanning) { this.again = true; return; }
    const where = this.where = JSON.stringify([here.cwd, here.on]);
    if (!here.cwd) { if (this.repo) { this.repo = null; if (!rendering) cx.notify(); } return; }
    this.scanning = true;
    cx.spawn(async cx => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: here.cwd, on: here.on });
        const root = top.code === 0 ? top.stdout.trim() : null;
        let repo = null;
        if (root) {
          const [head, commit, remotes] = await Promise.all([
            exec("git", ["symbolic-ref", "--short", "-q", "HEAD"], { cwd: root, on: here.on }),
            exec("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, on: here.on }),
            exec("git", ["remote"], { cwd: root, on: here.on }),
          ]);
          const branch = head.stdout.trim() || null;
          const names = remotes.stdout.split("\n").map(r => r.trim()).filter(Boolean);
          const track = await tracking(root, here.on, branch);
          const remote = track.upstream?.remote ?? (names.includes("origin") ? "origin" : names[0]);
          const same = this.repo?.root === root && this.repo?.branch === branch;
          repo = { root, on: here.on, where, pane: here.pane, branch, hasHead: commit.code === 0, remotes: names, ...track,
            locked: same ? this.repo.locked : false };
          this.lock(cx, repo, remote);
        }
        if (JSON.stringify(repo) !== JSON.stringify(this.repo)) { this.repo = repo; cx.notify(); }
        this.share(repo);
      } catch { /* not a repository, or git is missing: no sync item */ }
      finally {
        this.scanning = false;
        if (this.again) { this.again = false; this.scan(cx); }
      }
    });
  }

  // The lock (GitHub's rules for the branch, on the remote it pushes to, else origin) is looked up
  // on its own: the network never holds up the branch name.
  lock(cx, repo, remote) {
    cx.spawn(async cx => {
      try {
        const url = remote ? (await exec("git", ["remote", "get-url", remote], { cwd: repo.root, on: repo.on })).stdout : "";
        // Ten seconds at most (Herdr's fetch has no timeout of its own): the lock stays as it was.
        const locked = await Promise.race([branchLocked(repo.root, repo.branch, githubSlug(url)), cx.sleep(10_000).then(() => null)]);
        if (locked === null) return;
        const r = this.repo;
        if (r?.root === repo.root && r.branch === repo.branch && r.locked !== locked) { this.repo = { ...r, locked }; cx.notify(); }
      } catch { /* no lock shown */ }
    });
  }

  // The focused pane's branch as just read, for its breadcrumbs: Herdr's own (pane.branch) catches
  // up on its own schedule, 10s or more after a checkout.
  share(repo) {
    const head = repo ? { pane: repo.pane, branch: repo.branch } : null;
    if (JSON.stringify(head) !== JSON.stringify(shared(HEAD) ?? null)) setShared(HEAD, head);
  }

  // Sync Changes, as Source Control's (see pullPush in scm.js), after the same question.
  sync(cx, confirmed = false) {
    const r = this.repo;
    if (!r?.upstream || !r.branch || syncing(r.root)) return;
    if (!confirmed && askSync(r.upstream, "status")) return;
    cx.spawn(async cx => {
      try { await pullPush(r.root, r.on, r.branch, r.upstream); }
      catch { tellError("Couldn't sync changes"); }
      finally { this.scan(cx); }
    });
  }

  // Publish Branch, as Source Control's (see publishTo in scm.js): to the only remote, or the one
  // picked when there are several. Published, the item turns into Sync at once.
  publish(cx, remote = null) {
    const r = this.repo;
    if (!r?.branch || r.upstream || syncing(r.root)) return;
    if (!r.remotes.length) return tellInfo("Your repository has no remotes configured to publish to.", "warning");
    if (!remote && r.remotes.length > 1) return askPublish(r.branch, r.remotes, "status");
    remote ??= r.remotes[0];
    cx.spawn(async cx => {
      try {
        await publishTo(r.root, r.on, r.branch, remote);
        if (this.repo?.root === r.root) { this.repo = { ...this.repo, upstream: { remote, name: r.branch }, ahead: 0, behind: 0 }; cx.notify(); }
      } catch { tellError("Couldn't publish the branch"); }
      finally { this.scan(cx); }
    });
  }

  // The question's OK (or the remote picked) comes back as a request for whoever asked: here,
  // "status". Source Control's Refresh reads the branch again here too.
  takeRequests(cx) {
    const req = scmRequest();
    if (!req || req.at <= this.request) return;
    this.request = req.at;
    if (req.what === "refresh") cx.spawn(async cx => { await cx.sleep(0); this.scan(cx); });
    if (req.by !== "status") return;
    if (req.what === "sync") cx.spawn(async cx => { await cx.sleep(0); this.sync(cx, true); });
    if (req.what === "publish") cx.spawn(async cx => { await cx.sleep(0); this.publish(cx, req.remote); });
  }

  // VS Code's source control items, branch and Sync Changes (or Publish Branch), as one compact
  // group: square where they meet, rounded outside. Hovering either gives the group
  // statusBarItem.hoverBackground and the hovered one 12% more (#c6c6c6 next to #e1e1e1 on white,
  // as VS Code). Sync shows on a branch with an upstream, with the commits to pull and push
  // ("1↓ 2↑") when there are any; a branch with a commit and no upstream gets Publish Branch
  // (cloud-upload) instead. Either spins refresh-cw while it works.
  scmGroup(t, g, branch) {
    const r = this.repo?.branch === branch ? this.repo : null;
    const name = r?.root.split(/[\\/]/).filter(Boolean).pop();
    const busy = syncing(r?.root);
    const mode = r?.upstream ? "sync" : r?.hasHead ? "publish" : null;
    const sync = Boolean(mode);
    const counts = mode === "sync" && Boolean(r.ahead || r.behind);
    const hover = mix(t.background, inkOn(t.background), 0.118), more = `${inkOn(t.background)}1e`;
    const part = (id, label, children, down, el) => tip(el(h_flex().id(`vsc-sb-${id}`).h(24).gap(4).items_center())
      .when(sync, el => el.hover(s => s.bg(more)))
      .accessibility_label(label)
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); down(e, cx); })
      .children(children), `sb-${id}`, label, "top");
    const label = `${name} (Git) - ${mode === "publish"
      ? (busy ? "Publishing Branch..." : "Publish Branch")
      : (busy ? "Synchronizing Changes..." : "Synchronize Changes")}`;
    return h_flex().h_full().flex_none().px(3).items_center()
      .child(h_flex().id("vsc-sb-scm").h(24).items_center().rounded(4)
        .when(this.scmHover, el => el.bg(hover))
        .on_hover((h, cx) => { this.scmHover = h; cx.notify(); })
        // A branch that takes no direct pushes shows a lock, as VS Code's.
        .child(part("branch", `${name ? `${name} (Git) - ${branch}` : "Branch"}${r?.locked ? " (protected: push through a pull request)" : ""}`,
          [icon(r?.locked ? "lock" : "git-branch", 14), div().max_w(220).truncate().child(branch)], () => toggleView("changes"),
          el => el.px(6).when(sync, el => el.rounded_l(4)).when(!sync, el => el.rounded(4))))
        .when(sync, el => el.child(part(mode, label, [
          busy ? icon("refresh-cw", 14).spin(900) : icon(mode === "publish" ? "cloud-upload" : "refresh-cw", 14),
          ...(counts ? [div().child(`${r.behind}↓ ${r.ahead}↑`)] : []),
        ], (_e, cx) => mode === "publish" ? this.publish(cx) : this.sync(cx),
        // Icon only, a 24px square, as the status bar's other icon-only items.
        el => (counts ? el.px(6) : el.w(24).justify_center()).rounded_r(4)))));
  }
  // As VS Code draws status items: a 24px box with 4px corners (4px above and below it in the
  // 32px bar), 6px around its content, 4px from an icon to its text. The boxes sit 6px apart
  // (3px either side of each; VS Code's are 4px apart). On hover the box gets
  // statusBarItem.hoverBackground, which the GitHub theme leaves at VS Code's default:
  // 12% black on a light bar, 12% white on a dark one. The text keeps its color.
  // Its tooltip sits above it. An item with only an icon (`square`) is a 24px square.
  item(t, id, label, children, onDown, gap = 4, square = false) {
    const hover = mix(t.background, inkOn(t.background), 0.118); // #e1e1e1 on white, as VS Code
    return h_flex().h_full().flex_none().px(3).items_center()
      .child(tip(h_flex().id(`vsc-sb-${id}`).h(24).px(6).gap(gap).items_center().rounded(4)
        .when(square, el => el.w(24).px(0).justify_center())
        .hover(s => s.bg(hover)).accessibility_label(label)
        .when(Boolean(onDown), el => el.on_mouse_down("left", (e, cx) => { cx.stop_propagation(); hideTip(cx); onDown(e); }))
        .children(children), `sb-${id}`, label, "top"));
  }

  render(cx) {
    this.takeRequests(cx);
    const here = repoLocation();
    if (here && JSON.stringify([here.cwd, here.on]) !== this.where) this.scan(cx, true);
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
    // The branch as this bar last read it, for the folder it read; else Herdr's, which is slower to
    // follow a checkout.
    const mine = this.repo && this.repo.where === (here ? JSON.stringify([here.cwd, here.on]) : this.where) ? this.repo : null;
    const branch = mine?.branch ?? pane?.branch ?? space?.branch;
    const zoom = Math.round((settings().zoom ?? 1) * 100);
    const { app, mode } = updates();
    const update = Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading)));
    const program = pane?.program;

    const left = h_flex().h_full().items_center()
      // statusBarItem.remoteBackground / remoteForeground
      .child(this.item(t, "remote", "Machines", [icon(machine ? "server" : "chevrons-right-left", 14), div().child(machine ?? "This computer")],
        e => openMachines("machines:status", e)))
      .when(Boolean(branch), el => el.child(this.scmGroup(t, g, branch)))
      // Packed like VS Code's problems item (⊗0 ⚠0 ⓘ1): 3px from each icon to its count, 6px
      // between the states. A state with agents in it takes the theme's color for it: warning,
      // info, success.
      .child(this.item(t, "agents", "Status: need you · working · finished", [
        [icon("circle-exclamation-point", 14).text_color(blocked ? g.warning : g.status), blocked],
        [icon("loader-circle", 14).text_color(working ? g.info : g.status).when(working > 0, el => el.spin(1200)), working],
        [icon("circle-check", 14).text_color(done ? g.success : g.status), done],
      ].map(([glyph, n]) => h_flex().gap(3).items_center().child(glyph).child(div().child(String(n)))),
      () => toggleView("explorer"), 6));

    // Program first: its width changes with the program, and only what's left of it moves then
    // (the bar is right-aligned), so the items after it stay put when you switch tabs.
    const right = h_flex().h_full().items_center()
      .when(Boolean(program), el => el.child(this.item(t, "program", "Program", [
        program.icon ? (program.tint ? svg(program.icon).size(13).text_color(g.status) : image(program.icon).size(13)) : icon("terminal", 13),
        div().child(program.name)])))
      .when(inTab.length > 1, el => el.child(this.item(t, "pane", "Focused pane",
        [div().child(`Pane ${Math.max(1, inTab.indexOf(pane) + 1)}/${inTab.length}`)])))
      .when(zoom !== 100, el => el.child(this.item(t, "zoom", "Reset zoom", [icon("search", 13), div().child(`${zoom}%`)], () => run("app.zoom_reset"))))
      .when(tab && tab.panes !== undefined, el => el.child(this.item(t, "tab", "Tab",
        [icon("gallery-horizontal-end", 14), div().child(`Tab ${tab.index}/${space.tabs.length}`)], () => run("tab.next"))))
      .child(this.item(t, "bell", update ? "An update is ready" : "No new notifications",
        [div().relative().child(icon("bell", 14)).when(update, el => el.child(div().absolute().top(-1).right(-1).size(6).rounded_full().bg(t.accent)))],
        () => run(update ? "app.settings" : "app.whats_new", update ? { section: "updates" } : {}), 4, true));

    // 9px to the window's edge, and the first and last boxes' 3px: 12px (20px to the first icon, 19px
    // from the last, as in VS Code). No top line:
    // the modern UI separates it from the cards with the 4px gap above.
    return h_flex().id("vsc-status").size_full().px(9).justify_between().bg(t.background)
      .text_size(12).text_color(g.status)
      .child(left).child(right);
  }
}
