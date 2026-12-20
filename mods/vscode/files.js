// Files, as VS Code's Explorer shows a folder: a section header with the folder's name (it folds
// the tree), then the folder's tree with git decorations, listed as folders open. Clicking a file
// opens it in the one reused tab (see openDiff in scm.js), as VS Code's preview editor.
// Herdr's own files mod draws its own "Files" row and previews files inside the side bar, hence this.
import { div } from "gpui-kit";
import { h_flex, v_flex, Scrollbar } from "gpui-base";
import { exec, focused, panes, settings, spaces, theme, window } from "herdr";
import { emptyNote, gh, icon, sidebarState } from "./common.js";
import { openDiff } from "./scm.js";

// VS Code's Explorer, measured: 22px rows inset 5px, 8px a level, a 16px chevron, then a 16px icon
// 4px on and the label 6px after it. The section header is a 22px line with 4px above and below, its
// chevron 11px in and its name 2px after that, in 12px semibold.
const ROW = 22, INDENT = 8, TWISTIE = 16;
const PER_FOLDER = 500;
// git reads that write nothing under .git (see scm.js).
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];

// The focused pane's folder, as Herdr's files mod finds it. A pane with no folder (the file tab,
// another mod) keeps the one shown: null.
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  if (pane && !pane.cwd) return null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

const join = (root, path) => path ? `${root.endsWith("/") ? root : root + "/"}${path}` : root;
const byName = (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

// A folder's entries, .git left out, at most PER_FOLDER of them. Herdr's files mod lists the same
// way: sh where there is one, PowerShell on Windows.
async function list(path, on) {
  const windows = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8. Links keep
    // directory attributes even when dangling, so their target is checked; other reparse points
    // (OneDrive's folders) have no LinkType and are folders. Curly single quotes are quotes too.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First " + PER_FOLDER + " | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const out = JSON.parse(r.stdout || "[]");
    return Array.isArray(out) ? out : [out];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windows();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -ge ' + PER_FOLDER + ' ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windows();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out.sort(byName);
}

// VS Code's git decorations, by absolute path: a file's letter (M modified, A added, D deleted,
// U untracked, ! conflicted), and on each folder above it the most telling of its files' letters.
const RANK = { "!": 0, D: 1, M: 2, A: 3, U: 4 };
const CONFLICT = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
async function decorations(cwd, on) {
  const marks = new Map();
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
  if (top?.code !== 0) return marks;
  const repo = top.stdout.trim();
  const r = await exec("git", [...READ, "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: repo, on });
  if (r.code !== 0) return marks;
  for (const entry of r.stdout.split("\0")) {
    if (entry.length < 4) continue;
    const x = entry[0], y = entry[1], c = y !== " " ? y : x;
    const letter = CONFLICT.has(x + y) ? "!" : x === "?" ? "U" : c === "T" ? "M" : c === "R" || c === "C" ? "A" : c;
    if (!(letter in RANK)) continue;
    const parts = entry.slice(3).replace(/\/$/, "").split("/");
    marks.set(join(repo, parts.join("/")), letter);
    for (let i = parts.length - 1; i > 0; i--) {
      const dir = join(repo, parts.slice(0, i).join("/")) + "/";
      if (!marks.has(dir) || RANK[letter] < RANK[marks.get(dir)]) marks.set(dir, letter);
    }
  }
  return marks;
}

export class FilesView {
  constructor(cx) {
    this.context = null; this.root = null; this.on = null;
    this.entries = new Map();   // folder path ("" for the root) → its entries
    this.open = new Set();      // open folders, by path
    this.marks = new Map();
    this.selected = null; this.folded = false; this.error = null; this.loading = false;
    this.saved = new Map();     // each folder's open folders, selection and fold, for coming back
    this.refresh(cx);
    cx.timer.every(2000, cx => { if (this.shown()) this.refresh(cx); });
  }

  shown() {
    const { visible, view } = sidebarState();
    return visible && view === "files" && window()?.active !== false;
  }

  visit(key, { cwd, on }) {
    if (this.context) this.saved.set(this.context, { open: this.open, selected: this.selected, folded: this.folded });
    const saved = this.saved.get(key);
    this.context = key; this.on = on;
    this.root = cwd ? (cwd.length > 1 ? cwd.replace(/[\\/]+$/, "") : cwd) : null;
    this.entries = new Map(); this.marks = new Map(); this.error = null;
    this.open = new Set(saved?.open); this.selected = saved?.selected ?? null; this.folded = saved?.folded ?? false;
  }

  // Lists the folder and its open folders again, with their decorations. An open folder that is
  // gone closes.
  refresh(cx, rendering = false) {
    const here = location();
    if (here) {
      const key = JSON.stringify([here.cwd ?? null, here.on ?? null]);
      if (key !== this.context) this.visit(key, here);
    }
    if (this.loading) { this.again = true; return; }
    if (!this.root) { if (!rendering) cx.notify(); return; }
    this.loading = true;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const paths = ["", ...this.open];
        const [lists, marks] = await Promise.all([
          Promise.allSettled(paths.map(p => list(join(root, p), on))),
          decorations(root, on).catch(() => new Map()),
        ]);
        if (this.context !== context) return;
        if (lists[0].status === "rejected") throw lists[0].reason;
        const entries = new Map();
        paths.forEach((p, i) => { if (lists[i].status === "fulfilled") entries.set(p, lists[i].value); else this.open.delete(p); });
        this.entries = entries; this.marks = marks; this.error = null;
      } catch (e) {
        if (this.context === context) this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
        if (this.again) { this.again = false; this.refresh(cx); }
      }
    });
  }

  // Closing a folder closes the folders inside it too.
  toggle(path, cx) {
    if (this.open.has(path)) {
      for (const p of [...this.open]) if (p === path || p.startsWith(path + "/")) this.open.delete(p);
      return;
    }
    this.open.add(path);
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const entries = await list(join(root, path), on);
        if (this.context === context && this.open.has(path)) this.entries.set(path, entries);
      } catch { if (this.context === context) this.open.delete(path); }
      cx.notify();
    });
  }

  rows(prefix, depth, out) {
    for (const e of this.entries.get(prefix) ?? []) {
      const path = prefix ? `${prefix}/${e.name}` : e.name, open = e.dir && this.open.has(path);
      out.push({ path, name: e.name, dir: e.dir, depth, open });
      if (open) this.rows(path, depth + 1, out);
    }
    return out;
  }

  row(t, g, r) {
    const on = this.selected === r.path;
    const mark = this.marks.get(join(this.root, r.path) + (r.dir ? "/" : ""));
    const tint = mark ? g.git[mark] : null;
    return h_flex().id(`vsc-files-${r.path}`).h(ROW).flex_none().mx(5).pl(10 + INDENT * r.depth).pr(6).items_center().rounded(4)
      .text_color(tint ?? (on ? g.selectionForeground : t.foreground))
      .when(on, el => el.bg(t.selected)).when(!on, el => el.hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => {
        this.selected = r.path;
        if (r.dir) this.toggle(r.path, cx);
        else openDiff({ root: this.root, on: this.on, path: r.path, file: true });
        cx.notify();
      })
      .child(div().w(TWISTIE).h(ROW).flex().flex_none().items_center().justify_center()
        .when(r.dir, el => el.child(icon(r.open ? "chevron-down" : "chevron-right", 16).text_color(g.icon))))
      .child(div().pl(4).child(icon(r.dir ? (r.open ? "folder-open" : "folder") : "file", 16).text_color(g.icon)))
      .child(div().flex_1().min_w(0).pl(6).truncate().child(r.name))
      // A file's letter; a folder's dot, as VS Code marks a folder holding changes.
      .when(Boolean(mark) && !r.dir, el => el.child(div().w(18).flex_none().text_right().pr(6).text_size(12).font_medium()
        .text_color(tint).child(mark)))
      .when(Boolean(mark) && r.dir, el => el.child(div().w(18).h(ROW).flex().flex_none().items_center().justify_end().pr(5)
        .child(div().size(5).rounded_full().bg(tint))));
  }

  render(cx) {
    const here = location();
    if (here && JSON.stringify([here.cwd ?? null, here.on ?? null]) !== this.context) this.refresh(cx, true);
    const t = theme(), g = gh(t);
    // No folder (no space selected): VS Code's Explorer welcome text, without the folder header.
    if (!this.root) return div().id("vsc-files").size_full().child(emptyNote(t, "You have not yet opened a folder."));
    const name = this.root.split(/[\\/]/).filter(Boolean).pop() ?? this.root;
    const rows = this.folded ? [] : this.rows("", 0, []);
    const note = this.error ?? (!this.entries.has("") ? (this.loading ? "Loading…" : "") : rows.length ? "" : "This folder is empty");
    return v_flex().id("vsc-files").size_full().min_h(0).text_size(13).text_color(t.foreground)
      // The folder's section header (VS Code's pane header): it folds the tree.
      .child(h_flex().id("vsc-files-head").py(4).flex_none().pl(11).pr(8).items_center().cursor_pointer()
        .on_click((_e, cx) => { this.folded = !this.folded; cx.notify(); })
        .child(div().w(TWISTIE).h(ROW).flex().flex_none().items_center().justify_center()
          .child(icon(this.folded ? "chevron-right" : "chevron-down", 16).text_color(t.foreground)))
        .child(div().flex_1().min_w(0).pl(2).truncate().text_size(12).font_semibold().child(name)))
      .when(!this.folded, el => el.child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("vsc-files-list").absolute().inset_0().overflow_y_scroll()
          .children(rows.map(r => this.row(t, g, r)))
          .when(Boolean(note), el => el.child(div().px(20).py(4).text_color(t.muted).child(note))))
        .child(Scrollbar.vertical("vsc-files-list").absolute().inset_0())));
  }
}
