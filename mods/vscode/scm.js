// Source Control, as VS Code's: a multi-line commit message and Commit, then the repository's
// changes in Merge Changes, Staged Changes and Changes, each a folder tree. A file or folder stages,
// unstages or discards from the buttons that show on hover; a group header does it for all of its
// files. Clicking a file opens its diff in one reused tab, as VS Code's preview editor.
// Herdr's own Changes panel has no index (its Commit stages everything), hence this.
import { div } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, TextareaState, Textarea, v_virtual_list, EditorState, Editor } from "gpui-base";
import {
  closeOverlay, exec, focused, notify, openOverlay, panes, props, readTextFile, run, settings, setShared,
  shared, spaces, theme, watchFolder, window,
} from "herdr";
import { addCommand, countBadge, emptyNote, gh, hideTip, icon, sidebarState, tip, toolbarHover } from "./common.js";

// Reads write nothing under .git (no index refresh, no lock): the folder watch would see it, and
// every refresh would start the next one. Herdr's Changes reads the same way.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const DIFF = "vscode.scm.diff";          // what the diff tab shows
const DIRTY = "vscode.scm.dirty";        // bumped after a change made outside the view
const REQUEST = "vscode.scm.request";    // the side bar title's Refresh, a confirmed sync (`by` who runs it)
const COMMITTED = "vscode.scm.committed"; // a commit from the dialog: clear the message
const CONFIRM_SYNC = "vscode.scm.confirmSync"; // false: "OK, Don't Show Again" (shared persists)
const LAST = "vscode.scm.last";          // the folder last shown, for when no pane has one
const REFRESHED = "vscode.scm.refreshed"; // the `at` of the last Refresh request done
const SYNCING = "vscode.scm.syncing";    // { root }: a sync or publish running (from here or the status bar)
const LOG = "vscode.scm.log";            // Git Output: the last git commands that changed something
const OUTPUT = "Git Output";             // its tab's name
const LOCKED = "vscode.scm.locked";      // { "<root>#<branch>": when a push to it was declined for a pull request }

// A push or fetch gets no terminal here, so a password prompt fails at once (VS Code asks in its
// own box; Herdr has none), and the network gets two minutes.
// Every command but the reads (status, diff: the 2s refresh) goes to Git Output with what it said.
async function git(root, on, args, { read = false, network = false } = {}) {
  const start = Date.now();
  let r;
  try {
    r = network
      ? await exec("env", ["GIT_TERMINAL_PROMPT=0", "git", ...args], { cwd: root, on, timeout: 120_000 })
      : await exec("git", [...(read ? READ : []), ...args], { cwd: root, on });
  } catch (e) {
    logGit(args, start, { code: -1, stderr: String(e?.message ?? e) });
    throw e;
  }
  if (!read || r.code !== 0) logGit(args, start, r);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `git ${args[0]} failed`).trim());
  return r.stdout;
}

// Kept in shared state (every copy reads it; it outlives a restart), so it's capped: the last 40
// commands, 4000 characters of output each.
function logGit(args, start, r) {
  const out = [r.stdout, r.stderr].filter(Boolean).join("\n").trim();
  const entry = { at: start, ms: Date.now() - start, args, failed: r.code !== 0, out: out.length > 4000 ? out.slice(0, 4000) + "\n…" : out };
  setShared(LOG, [...(shared(LOG) ?? []), entry].slice(-40));
}

// The repository of the focused pane's folder, as Herdr's Changes finds it. A pane with no folder
// (the diff tab, another mod) keeps the one shown: null.
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  if (pane && !pane.cwd) return null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, pane: pane?.pane ?? null };
}
export const repoLocation = location;
// Whether Source Control has a folder to show (none while no space is selected): its own test.
export const scmHasFolder = () => Boolean((location() ?? shared(LAST))?.cwd);

// The branch's upstream and how far apart they are, as of the last fetch (VS Code doesn't fetch
// on its own either: git.autofetch is off by default).
export async function tracking(root, on, branch) {
  if (!branch) return { upstream: null, ahead: 0, behind: 0 };
  const r = await exec("git", ["for-each-ref",
    "--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:track,nobracket)", `refs/heads/${branch}`], { cwd: root, on });
  const [remote, ref, state = ""] = (r.stdout ?? "").replace(/\n$/, "").split("\0");
  return {
    upstream: remote && ref ? { remote, name: ref.replace(/^refs\/heads\//, "") } : null,
    ahead: Number(/ahead (\d+)/.exec(state)?.[1] ?? 0),
    behind: Number(/behind (\d+)/.exec(state)?.[1] ?? 0),
  };
}

// Whether the branch takes no direct pushes (a pull request is required), for the status bar's
// lock, as VS Code's branch protection. GitHub's rules for the branch, which its API gives without
// a sign-in for a public repository (asked at most every 10 minutes per branch: 60 an hour are
// allowed); or, as for a private one or another host, a push the remote declined for that reason
// in the last week (a push that goes through forgets it). Classic branch protection isn't in the
// rules, so a declined push counts even where they say nothing.
const PROTECTION_TTL = 600_000, LEARNED_TTL = 7 * 86_400_000;
const PUSH_RULES = new Set(["pull_request", "update"]);
const protection = new Map(); // "<owner/repo>#<branch>" -> { at, locked: true | false | null (unknown) }

export const githubSlug = url => /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec((url ?? "").trim())?.[1] ?? null;

export async function branchLocked(root, branch, slug) {
  if (!branch) return false;
  const learned = shared(LOCKED)?.[`${root}#${branch}`];
  if (learned && Date.now() - learned < LEARNED_TTL) return true;
  if (!slug) return false;
  const key = `${slug}#${branch}`, known = protection.get(key);
  if (known && Date.now() - known.at < PROTECTION_TTL) return known.locked === true;
  protection.set(key, { at: Date.now(), locked: known?.locked ?? null }); // one request at a time
  let locked = known?.locked ?? null;
  try {
    const path = branch.split("/").map(encodeURIComponent).join("/");
    // Ten seconds at most: a slow network leaves the lock as it was.
    const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10_000) : undefined;
    const res = await fetch(`https://api.github.com/repos/${slug}/rules/branches/${path}`, { headers: { Accept: "application/vnd.github+json" }, signal });
    if (res.ok) locked = (await res.json()).some(rule => PUSH_RULES.has(rule.type));
  } catch { /* offline: keep what was known */ }
  protection.set(key, { at: Date.now(), locked });
  return locked === true;
}

// After a push: declined for a pull request, the branch is locked; through, it isn't.
function learnLock(root, branch, error) {
  const all = { ...(shared(LOCKED) ?? {}) }, key = `${root}#${branch}`;
  const declined = error && /\[remote rejected\]|GH006|protected branch/i.test(String(error.message ?? error))
    && /pull request|protected branch/i.test(String(error.message ?? error));
  if (declined) all[key] = Date.now();
  else if (error || !(key in all)) return;
  else delete all[key];
  setShared(LOCKED, all);
}

// Sync Changes, as VS Code's git.sync with its defaults: `git pull --tags <remote> <branch>` and,
// when after the pull there's anything to push (VS Code reads HEAD.ahead then too),
// `git push <remote> <branch>:<upstream branch>`. One at a time per repository, wherever it was
// started: SYNCING says which, so Source Control's button and the status bar both spin.
export const syncing = root => Boolean(root) && shared(SYNCING)?.root === root;
export async function pullPush(root, on, branch, { remote, name }) {
  if (syncing(root)) return;
  setShared(SYNCING, { root });
  try {
    await git(root, on, ["pull", "--tags", remote, name], { network: true });
    const ahead = Number((await git(root, on, ["rev-list", "--count", `${branch}@{upstream}..${branch}`], { read: true })).trim());
    if (ahead > 0) {
      try { await git(root, on, ["push", remote, `${branch}:${name}`], { network: true }); }
      catch (e) { learnLock(root, branch, e); throw e; }
      learnLock(root, branch, null);
    }
    tellInfo("Changes synchronized", "success");
  } finally {
    setShared(SYNCING, null);
    setShared(DIRTY, Date.now());
  }
}

// Asks before a sync, as VS Code (git.confirmSync) until "OK, Don't Show Again"; `by` runs it once
// confirmed ("scm" or "status"). False when it doesn't ask.
export function askSync(upstream, by) {
  if (shared(CONFIRM_SYNC) === false) return false;
  confirm({ title: `This action will pull and push commits from and to "${upstream.remote}/${upstream.name}".`,
    choices: [{ label: "OK", request: "sync", by }, { label: "OK, Don't Show Again", request: "sync", by, forget: CONFIRM_SYNC }] });
  return true;
}

// Publish Branch, as VS Code's git.publish: `git push -u <remote> <branch>`. Shares SYNCING with
// Sync Changes: one push or pull at a time per repository.
export async function publishTo(root, on, branch, remote) {
  if (syncing(root)) return;
  setShared(SYNCING, { root });
  try {
    try { await git(root, on, ["push", "-u", remote, branch], { network: true }); }
    catch (e) { learnLock(root, branch, e); throw e; }
    learnLock(root, branch, null);
    tellInfo(`Branch "${branch}" published`, "success");
  } finally {
    setShared(SYNCING, null);
    setShared(DIRTY, Date.now());
  }
}

// With several remotes, VS Code asks which one; the pick comes back to `by` as a request.
export function askPublish(branch, remotes, by) {
  confirm({ title: `Pick a remote to publish the branch "${branch}" to:`,
    choices: remotes.map(r => ({ label: r, request: "publish", remote: r, by })) });
}

// Toasts, as VS Code's notifications, kept short: what happened, not git's words. An error's
// details are in Git Output, which a click on it opens.
export const tellError = title => notify({ title, body: "Click to open Git Output", level: "error", timeout: 10_000, action: { name: "vscode.git_output" } });
export const tellInfo = (title, level = "info") => notify({ title, level });

// git status --porcelain -z, one entry per file and group it shows in. The letters are VS Code's:
// M modified, A added, D deleted, U untracked, ! conflicted.
const CONFLICT = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
function parse(out) {
  const groups = { merge: [], staged: [], changes: [] };
  for (const entry of out.split("\0")) {
    if (entry.length < 4) continue;
    const x = entry[0], y = entry[1], path = entry.slice(3);
    if (CONFLICT.has(x + y)) groups.merge.push({ path, letter: "!" });
    else if (x === "?") groups.changes.push({ path, letter: "U", untracked: true });
    else if (x !== "!") {
      const letter = c => c === "T" ? "M" : c === "R" || c === "C" ? "A" : c;
      if (x !== " ") groups.staged.push({ path, letter: letter(x) });
      if (y !== " ") groups.changes.push({ path, letter: letter(y) });
    }
  }
  return groups;
}

const GROUPS = [
  { id: "merge", label: "Merge Changes" },
  { id: "staged", label: "Staged Changes" },
  { id: "changes", label: "Changes" },
];

// Folders first, then files, by name; a folder holding only one folder joins it ("src/lib"), as
// VS Code compacts them.
function tree(files) {
  const root = { dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split("/"), name = parts.pop();
    let node = root;
    for (const p of parts) {
      if (!node.dirs.has(p)) node.dirs.set(p, { dirs: new Map(), files: [] });
      node = node.dirs.get(p);
    }
    node.files.push({ ...f, name });
  }
  return root;
}
const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });
function flatten(group, node, prefix, depth, out, collapsed) {
  for (let [name, child] of [...node.dirs.entries()].sort(([a], [b]) => byName(a, b))) {
    let path = prefix + name;
    while (!child.files.length && child.dirs.size === 1) {
      const [n, c] = child.dirs.entries().next().value;
      name += "/" + n; path += "/" + n; child = c;
    }
    const key = `${group}:${path}/`, files = [];
    (function gather(n) { files.push(...n.files); n.dirs.forEach(gather); })(child);
    out.push({ kind: "dir", group, key, name, path, depth, files, open: !collapsed.has(key) });
    if (!collapsed.has(key)) flatten(group, child, path + "/", depth + 1, out, collapsed);
  }
  for (const f of node.files.sort((a, b) => byName(a.name, b.name)))
    out.push({ kind: "file", group, key: `${group}:${f.path}`, depth, file: f, files: [f], name: f.name });
}

// VS Code's tree (22px rows inset 5px, 8px a level, a 16px chevron, then a 16px icon 4px on and the
// label 7px after it), and its SCM input and Commit button, 13px in from the view's sides.
const ROW = 22, INDENT = 8, TWISTIE = 16;

// Ctrl+Enter (Cmd+Enter on a Mac) in the message box is our commit, not the box's own Enter: the
// box binds ctrl-enter to input::Enter, which adds a new line (and then submits). A binding in a
// deeper context wins, and ours ("Input" inside our box) is as deep and newer. Installed once: the
// keymap is the app's.
const COMMIT_ACTION = "vscode::ScmCommit";
let commitBound = false;
function bindCommitKey(cx) {
  if (commitBound) return;
  try {
    const keystroke = window()?.platform === "macos" ? "cmd-enter" : "ctrl-enter";
    commitBound = cx.bind_keys([{ keystroke, action: COMMIT_ACTION, context: "VscScmMessage > Input" }]) > 0;
  } catch { /* the textarea's submit (below) still commits, after its new line */ }
}

export class SourceControl {
  constructor(cx) {
    bindCommitKey(cx);
    this.groups = { merge: [], staged: [], changes: [] };
    this.collapsed = new Set();
    this.hovered = null; this.selected = null;
    this.branch = null; this.root = null; this.on = null; this.hasHead = true;
    this.context = null; this.loading = false; this.busy = false; this.error = null;
    this.request = shared(REQUEST)?.at ?? 0; this.committed = shared(COMMITTED) ?? 0; this.dirty = shared(DIRTY) ?? 0;
    this.makeInput("");
    cx.timer.every(2000, cx => { if (this.shown()) this.refresh(cx); });
  }

  // The placeholder names the branch, so the box is made again when that changes (keeping its text).
  makeInput(value) {
    const old = this.input;
    this.input = TextareaState.new({
      placeholder: this.branch ? `Message (Ctrl+Enter to commit on "${this.branch}")` : "Message (Ctrl+Enter to commit)", value,
    });
    this.input.set_auto_grow(1, 10);
    // The textarea submits on Enter too (`secondary` is Ctrl, or Cmd on a Mac): only Ctrl+Enter
    // commits, as in VS Code; Enter and Shift+Enter are new lines. With the binding above in place
    // Ctrl+Enter never gets here; this is its fallback.
    this.input.on("submit", (e, cx) => { if (e.secondary && !e.shift) this.commitKey(cx); });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    old?.release();
  }

  close() { this.watch?.cancel?.(); this.input?.release(); }

  // Polled only while the window is active; a change in the repository refreshes it whenever the
  // view is showing, so it's current when you come back.
  shown({ active = true } = {}) {
    const { visible, view } = sidebarState();
    return visible && view === "changes" && (!active || window()?.active !== false);
  }

  refresh(cx) {
    if (this.loading) { this.again = true; return; }
    const here = location();
    if (!here && this.context) return this.rescan(cx);
    const { cwd, on } = here ?? shared(LAST) ?? {}, key = JSON.stringify([cwd, on]);
    if (key !== this.context) {
      this.context = key; this.root = null; this.groups = { merge: [], staged: [], changes: [] };
      this.selected = null; this.error = null;
    }
    this.noFolder = !cwd;
    if (!cwd) { cx.notify(); return; }
    this.scan(cx, cwd, on);
  }

  // The same repository again (a pane without a folder has the keyboard).
  rescan(cx) {
    const [cwd, on] = JSON.parse(this.context);
    if (cwd) this.scan(cx, cwd, on);
  }

  scan(cx, cwd, on) {
    this.loading = true;
    const context = this.context;
    cx.spawn(async cx => {
      try {
        const root = (await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on })).stdout.trim();
        if (!root) throw new Error("The folder currently open doesn't have a git repository.");
        const [status, branch, head, remotes] = await Promise.all([
          git(root, on, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { read: true }),
          exec("git", ["symbolic-ref", "--short", "-q", "HEAD"], { cwd: root, on }),
          exec("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, on }),
          exec("git", ["remote"], { cwd: root, on }),
        ]);
        const name = branch.stdout.trim() || null;
        const track = await tracking(root, on, name);
        if (this.context !== context) return;
        this.groups = parse(status);
        this.hasHead = head.code === 0;
        this.upstream = track.upstream; this.ahead = track.ahead; this.behind = track.behind;
        this.remotes = remotes.stdout.split("\n").map(r => r.trim()).filter(Boolean);
        if (name !== this.branch) { this.branch = name; if (!this.input.value()) this.makeInput(""); }
        if (root !== this.root) {
          this.root = root; this.on = on; this.watchRoot(root, on, cx);
          if (shared(LAST)?.cwd !== root) setShared(LAST, { cwd: root, on });
        }
        this.error = null;
      } catch (e) {
        if (this.context === context) { this.root = null; this.groups = { merge: [], staged: [], changes: [] }; this.error = String(e.message ?? e); }
      } finally {
        this.loading = false;
        if (this.again) { this.again = false; this.refresh(cx); }
        this.settle();
        cx.notify();
      }
    });
  }

  // A Refresh request is done once a scan has finished after it (not one already running when it
  // came, which runs again): the title's button stops spinning then.
  settle() {
    if (!this.waiting || this.loading) return;
    setShared(REFRESHED, this.waiting);
    this.waiting = 0;
  }

  // Refreshes on every change in the repository (this computer only), not just every 2s.
  watchRoot(root, on, cx) {
    this.watch?.cancel?.();
    if (on) return;
    const self = { cancel: () => { self.done = true; self.pending?.cancel(); } };
    this.watch = self;
    cx.spawn(async cx => {
      try {
        while (!self.done) {
          self.pending = watchFolder(root);
          const paths = await self.pending;
          if (!self.done && paths.length && this.shown({ active: false })) this.refresh(cx);
        }
      } catch { /* the watch was reclaimed: the timer still refreshes */ }
    });
  }

  // Runs git steps, then refreshes; a failure is a toast titled `failed`.
  act(cx, steps, failed, after) {
    if (!this.root || this.busy) return;
    const root = this.root, on = this.on;
    this.busy = true;
    cx.spawn(async cx => {
      try {
        for (const args of steps) await git(root, on, args);
        after?.();
      } catch (e) { tellError(failed); }
      finally { this.busy = false; this.refresh(cx); cx.notify(); }
    });
    cx.notify();
  }

  stage(cx, files) { this.act(cx, [["add", "-A", "--", ...files.map(f => f.path)]], "Couldn't stage changes"); }
  unstage(cx, files) {
    const paths = files.map(f => f.path);
    this.act(cx, [this.hasHead ? ["restore", "--staged", "--", ...paths] : ["rm", "--cached", "-r", "-q", "--", ...paths]], "Couldn't unstage changes");
  }

  // Discarding asks first, as VS Code does; untracked files are deleted.
  discard(files) {
    const tracked = files.filter(f => !f.untracked).map(f => f.path), fresh = files.filter(f => f.untracked).map(f => f.path);
    const steps = [...(tracked.length ? [["restore", "--worktree", "--", ...tracked]] : []), ...(fresh.length ? [["clean", "-f", "-q", "--", ...fresh]] : [])];
    const one = files.length === 1 ? files[0].path.split("/").pop() : null;
    const ask = one && fresh.length
      ? { title: `Are you sure you want to DELETE the following untracked file: '${one}'?`, detail: "This is IRREVERSIBLE! This file will be FOREVER LOST if you proceed.", primary: "Delete File" }
      : one
        ? { title: `Are you sure you want to discard changes in '${one}'?`, detail: "This is IRREVERSIBLE!", primary: "Discard File" }
        : { title: `Are you sure you want to discard ALL changes in ${files.length} files?`,
            detail: `This is IRREVERSIBLE! Your current working set will be FOREVER LOST if you proceed.${fresh.length ? ` ${fresh.length} untracked ${fresh.length === 1 ? "file is" : "files are"} deleted.` : ""}`,
            primary: `Discard ${files.length} Files` };
    confirm({ ...ask, root: this.root, on: this.on, steps });
  }

  // Commits what's staged. With nothing staged it offers to stage everything and commit (VS Code's
  // question when smart commit is off).
  // One press, one commit (or one question), whichever path the key took.
  commitKey(cx) {
    const now = Date.now();
    if (now - (this.keyed ?? 0) < 400) return;
    this.keyed = now;
    this.commit(cx);
  }

  commit(cx) {
    const message = this.input.value().trim();
    if (!this.root || this.busy) return;
    const { staged, changes, merge } = this.groups;
    if (!staged.length && !changes.length && !merge.length) return tellInfo("There are no changes to commit.");
    if (!message) { tellInfo("Please provide a commit message.", "warning"); this.input.focus(); return; }
    if (staged.length) return this.act(cx, [["commit", "-q", "-m", message]], "Couldn't commit", () => this.input.set_value(""));
    confirm({
      title: "There are no staged changes to commit.", detail: "Would you like to stage all your changes and commit them directly?",
      primary: "Yes", root: this.root, on: this.on, steps: [["add", "-A"], ["commit", "-q", "-m", message]], commit: true,
    });
  }

  // VS Code's action button: Commit while there is anything to commit; else Publish Branch for a
  // branch with no upstream; else Sync Changes for one ahead of or behind its upstream; else
  // Commit, disabled.
  primary() {
    const { staged, changes, merge } = this.groups;
    if (!this.root || staged.length || changes.length || merge.length) return "commit";
    if (this.branch && this.hasHead && !this.upstream) return "publish";
    if (this.branch && this.upstream && (this.ahead || this.behind)) return "sync";
    return "idle";
  }

  // A pull or push, with the button spinning (and disabled) until it's done; a failure is a toast
  // titled `failed`.
  remote(cx, work, failed, done) {
    if (!this.root || this.busy || this.pushing) return;
    this.pushing = true;
    cx.spawn(async cx => {
      try { await work(); done(); }
      catch (e) { tellError(failed); }
      finally { this.pushing = false; this.refresh(cx); cx.notify(); }
    });
    cx.notify();
  }

  // Sync Changes (see pullPush), after the question unless it's turned off. Synced: back to
  // Commit at once, not to Sync Changes until the next scan.
  sync(cx, confirmed = false) {
    if (!this.upstream || !this.branch || syncing(this.root)) return;
    if (!confirmed && askSync(this.upstream, "scm")) return;
    const branch = this.branch, upstream = this.upstream;
    this.remote(cx, () => pullPush(this.root, this.on, branch, upstream), "Couldn't sync changes", () => { this.ahead = 0; this.behind = 0; });
  }

  // Publish Branch (see publishTo), to the only remote, or to the one picked when there are several.
  publish(cx, remote = null) {
    if (!this.root || this.busy || this.pushing || syncing(this.root)) return;
    const branch = this.branch, remotes = this.remotes ?? [];
    if (!remotes.length) return tellInfo("Your repository has no remotes configured to publish to.", "warning");
    if (!remote && remotes.length > 1) return askPublish(branch, remotes, "scm");
    remote ??= remotes[0];
    // Pushed, the branch has its upstream: the button goes straight to Commit, not back to
    // Publish until the next scan.
    this.remote(cx, () => publishTo(this.root, this.on, branch, remote), "Couldn't publish the branch", () => { this.upstream = { remote, name: branch }; this.ahead = this.behind = 0; });
  }

  open(row, { file = false } = {}) {
    const f = row.file;
    openDiff({ root: this.root, on: this.on, path: f.path, group: row.group, untracked: Boolean(f.untracked), deleted: f.letter === "D", file });
  }

  // The requests from elsewhere: the side bar title's buttons, the dialog's commit, a dialog's change.
  // Read in render (setShared re-renders every mod), acted on just after it: what they do notifies,
  // which render may not.
  takeRequests(cx) {
    const todo = [];
    const req = shared(REQUEST);
    if (req && req.at > this.request) {
      this.request = req.at;
      if (req.by !== "status") todo.push(cx => req.what === "sync" ? this.sync(cx, true)
        : req.what === "publish" ? this.publish(cx, req.remote)
        : (this.waiting = req.at, this.refresh(cx), this.settle()));
    }
    const committed = shared(COMMITTED) ?? 0;
    if (committed > this.committed) { this.committed = committed; todo.push(() => this.input.set_value("")); }
    const dirty = shared(DIRTY) ?? 0;
    if (dirty > this.dirty) { this.dirty = dirty; todo.push(cx => this.refresh(cx)); }
    const here = location();
    if (here && JSON.stringify([here.cwd, here.on]) !== this.context && !this.moving) {
      this.moving = true;
      todo.push(cx => { this.moving = false; this.refresh(cx); });
    }
    if (todo.length) cx.spawn(async cx => { await cx.sleep(0); for (const run of todo) run(cx); });
  }

  action(g, id, glyph, label, run) {
    return tip(toolbarHover(div().id(id).size(22).flex().flex_none().items_center().justify_center().rounded(5), g)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); hideTip(cx); run(cx); })
      .child(icon(glyph, 16).text_color(g.icon)), id, label).flex_none();
  }

  // The hover buttons: VS Code's inline actions for a resource, a folder or a group.
  actions(g, row, files) {
    const out = [];
    if (row.kind === "file" && !row.file.deleted) out.push(this.action(g, `${row.key}-open`, "file-symlink", "Open File", () => this.open(row, { file: true })));
    if (row.group === "staged") out.push(this.action(g, `${row.key}-unstage`, "minus", row.kind === "group" ? "Unstage All Changes" : "Unstage Changes", cx => this.unstage(cx, files)));
    else {
      if (row.group === "changes") out.push(this.action(g, `${row.key}-discard`, "undo-2", row.kind === "group" ? "Discard All Changes" : "Discard Changes", () => this.discard(files)));
      out.push(this.action(g, `${row.key}-stage`, "plus", row.kind === "group" ? "Stage All Changes" : "Stage Changes", cx => this.stage(cx, files)));
    }
    return out;
  }

  row(t, g, row) {
    const on = this.selected === row.key, hover = this.hovered === row.key;
    const files = row.kind === "group" ? this.groups[row.group] : row.files;
    const letter = row.kind === "file" ? row.file.letter : null;
    const open = row.kind !== "file" && row.open;
    return h_flex().id(`vsc-scm-${row.key}`).h(ROW).flex_none().mx(5).pl(10 + INDENT * row.depth).pr(6).items_center().rounded(4)
      .text_color(on ? g.selectionForeground : t.foreground)
      .when(on, el => el.bg(t.selected)).when(!on, el => el.hover(s => s.bg(t.hover)))
      .on_hover((h, cx) => { if (h) this.hovered = row.key; else if (this.hovered === row.key) this.hovered = null; cx.notify(); })
      .on_click((_e, cx) => {
        if (row.kind === "file") { this.selected = row.key; this.open(row); }
        else if (this.collapsed.has(row.key)) this.collapsed.delete(row.key);
        else this.collapsed.add(row.key);
        cx.notify();
      })
      .child(div().w(TWISTIE).h(ROW).flex().flex_none().items_center().justify_center()
        .when(row.kind !== "file", el => el.child(icon(open ? "chevron-down" : "chevron-right", 16).text_color(g.icon))))
      .when(row.kind !== "group", el => el.child(div().pl(4).child(icon(row.kind === "dir" ? (open ? "folder-open" : "folder") : "file", 16).text_color(g.icon))))
      .child(div().flex_1().min_w(0).pl(row.kind === "group" ? 5 : 7).truncate()
        .when(letter === "D", el => el.line_through())
        .child(row.kind === "group" ? row.label : row.name))
      .when(hover || on, el => el.child(h_flex().flex_none().children(this.actions(g, row, files))))
      // A file's letter, a folder's dot in its first file's color, a group's count badge.
      .when(Boolean(letter), el => el.child(div().w(18).flex_none().text_right().pr(6).text_size(12).font_medium()
        .text_color(g.git[letter] ?? t.muted).child(letter)))
      .when(row.kind === "dir", el => el.child(div().w(18).h(ROW).flex().flex_none().items_center().justify_end().pr(5)
        .child(div().size(5).rounded_full().bg(g.git[row.files[0]?.letter] ?? t.muted))))
      .when(row.kind === "group", el => el.child(countBadge(g, files.length).ml(4)));
  }

  rows() {
    const out = [];
    for (const { id, label } of GROUPS) {
      const files = this.groups[id];
      if (!files.length) continue;
      const key = `${id}:`, open = !this.collapsed.has(key);
      out.push({ kind: "group", group: id, key, label, depth: 0, open });
      if (open) flatten(id, tree(files), "", 1, out, this.collapsed);
    }
    return out;
  }

  // The action button under the message, in VS Code's words. Disabled (nothing to commit, or a
  // pull or push running), it fades to 40% as VS Code's buttons do.
  button(g) {
    const mode = this.primary(), ink = g.buttonForeground;
    // Pulling or pushing, here or from the status bar.
    const pushing = this.pushing || syncing(this.root);
    const off = mode === "idle" || this.busy || (mode !== "commit" && pushing);
    const up = this.upstream ? `${this.upstream.remote}/${this.upstream.name}` : "";
    const { label, glyph, hint } = {
      commit: { label: "Commit", glyph: "check", hint: this.busy ? "Committing Changes..." : "Commit Changes" },
      idle: { label: "Commit", glyph: "check", hint: "Commit Changes" },
      publish: { label: "Publish Branch", glyph: "cloud-upload",
        hint: pushing ? `Publishing Branch "${this.branch}"...` : `Publish Branch "${this.branch}"` },
      sync: { label: "Sync Changes", glyph: "refresh-cw",
        hint: pushing ? "Synchronizing Changes..."
          : !this.ahead ? `Pull ${this.behind} commits from ${up}`
          : this.behind ? `Pull ${this.behind} and push ${this.ahead} commits between ${up}`
          : `Push ${this.ahead} commits to ${up}` },
    }[mode];
    // "Sync Changes 1↓ 2↑": incoming first, as VS Code's.
    const count = (n, arrow) => h_flex().items_center().child(String(n)).child(icon(arrow, 14).text_color(ink));
    return tip(div().id("vsc-scm-commit").h(24).flex().items_center().justify_center().gap(4).rounded(4)
      .bg(g.button).text_color(ink)
      .when(off, el => el.opacity(0.4)).when(!off, el => el.hover(s => s.bg(g.buttonHover)))
      .accessibility_label(hint)
      .on_click((_e, cx) => {
        hideTip(cx);
        if (off) return;
        if (mode === "publish") this.publish(cx); else if (mode === "sync") this.sync(cx); else this.commit(cx);
      })
      // Pulling or pushing: herdr's spinner (VS Code spins its sync arrows; turned, refresh-cw's
      // arrowheads leave stray lines).
      .child(mode !== "commit" && pushing
        ? icon("loader-circle", 16).text_color(ink).spin(900)
        : icon(glyph, 16).text_color(ink))
      .child(label)
      .when(mode === "sync" && this.behind > 0, el => el.child(count(this.behind, "arrow-down")))
      .when(mode === "sync" && this.ahead > 0, el => el.child(count(this.ahead, "arrow-up"))), "scm-commit", hint);
  }

  render(cx) {
    this.takeRequests(cx);
    const t = theme(), g = gh(t);
    // No folder (no space selected): VS Code's welcome text in place of the message and its button.
    if (this.noFolder) return div().id("vsc-scm").size_full()
      .child(emptyNote(t, "In order to use Git features, you can open a folder containing a Git repository."));
    const rows = this.rows();
    return v_flex().id("vsc-scm").size_full().min_h(0).text_size(13).text_color(t.foreground)
      .child(v_flex().flex_none().px(13).pt(4).gap(10)
        .child(div().id("vsc-scm-message").min_h(26).px(7).py(3).rounded(4).bg(g.inputBackground).border_1()
          .border_color(this.typing ? g.focusBorder : g.inputBorder).text_color(g.inputForeground).cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .key_context("VscScmMessage").on_action(COMMIT_ACTION, (_e, cx) => this.commitKey(cx))
          .child(Textarea.new(this.input)))
        .child(this.button(g)))
      .child(div().flex_1().min_h(0).mt(6).relative()
        .child(v_flex().id("vsc-scm-list").absolute().inset_0().overflow_y_scroll()
          .children(rows.map(r => this.row(t, g, r)))
          .when(!rows.length, el => el.child(div().px(13).py(4).text_color(t.muted)
            .child(this.error ?? (this.loading && !this.root ? "Loading…" : "No changes")))))
        .child(Scrollbar.vertical("vsc-scm-list").absolute().inset_0()));
  }
}

// The side bar title's Refresh in Source Control (commit is the button under the message).
export const requestScm = (what, by = "scm", extra = {}) => setShared(REQUEST, { ...extra, what, by, at: Date.now() });
export const scmRequest = () => shared(REQUEST);
// A Refresh asked for and not done yet.
export const refreshPending = () => { const r = shared(REQUEST); return r?.what === "refresh" && (shared(REFRESHED) ?? 0) < r.at; };

// A question before a change that can't be undone (or one that commits everything), in VS Code's
// words. The dialog runs the git steps itself, then tells the view.
function confirm(p) {
  openOverlay({ mod: "vscode", kind: "dialog", width: 460, height: 168, props: { part: "confirm", ...p } });
}

export class ConfirmView {
  constructor(cx) {
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.busy = false;
  }

  // A choice either runs its git steps here, or asks the view to do the work (`request`), and may
  // turn the question off for good (`forget`).
  choose(cx, c) {
    if (!c.request) return this.run(cx, c.steps);
    if (c.forget) setShared(c.forget, false);
    requestScm(c.request, c.by, c.remote ? { remote: c.remote } : {});
    closeOverlay(props().overlay);
  }

  // A failure closes the question too and comes back as a toast, as anywhere else.
  run(cx, steps = props().steps) {
    const p = props();
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async () => {
      try {
        for (const args of steps) await git(p.root, p.on, args);
        if (p.commit) setShared(COMMITTED, Date.now());
      } catch (e) {
        tellError(p.commit ? "Couldn't commit" : "Couldn't discard changes");
      } finally {
        setShared(DIRTY, Date.now());
        closeOverlay(p.overlay);
      }
    });
    cx.notify();
  }

  render() {
    const t = theme(), g = gh(t), p = props() ?? {};
    const button = (id, label, primary, click) => div().id(id).h(26).px(12).flex().items_center().rounded(4)
      .bg(primary ? g.button : t.raised).text_color(primary ? g.buttonForeground : t.foreground)
      .when(primary, el => el.hover(s => s.bg(g.buttonHover))).when(!primary, el => el.hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => click(cx)).child(label);
    return v_flex().id("vsc-confirm").track_focus(this.focus).size_full().p(20).gap(8).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "enter") p.choices ? this.choose(cx, p.choices[0]) : this.run(cx);
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.stop_propagation();
      })
      .child(div().flex_none().font_semibold().text_color(t.foreground).child(p.title ?? "Are you sure?"))
      // The text scrolls if it's long (many file names): the buttons always show.
      .child(div().id("vsc-confirm-detail").flex_1().min_h(0).overflow_y_scroll().text_color(t.muted).child(p.detail ?? ""))
      .child(h_flex().flex_none().justify_end().gap(8)
        .when(!p.choices, el => el.child(button("vsc-confirm-yes", this.busy ? "Working…" : p.primary ?? "OK", true, cx => this.run(cx))))
        .children((p.choices ?? []).map((c, i) => button(`vsc-confirm-${i}`, c.label, i === 0, cx => this.choose(cx, c))))
        .child(button("vsc-confirm-no", "Cancel", false, () => closeOverlay(p.overlay))));
  }
}

// The diff (or file) tab. One tab is reused, as VS Code's preview editor: a click on another file
// shows that one in it and renames it ("name (Working Tree)", "name (Index)").
export function openDiff(entry) {
  const base = entry.path.split("/").pop();
  const name = entry.file || entry.untracked ? base : `${base} (${entry.group === "staged" ? "Index" : "Working Tree"})`;
  setShared(DIFF, { ...entry, at: Date.now() });
  // The tab holding this mod as a pane is the diff tab (the side bar's parts are layout slots, not
  // panes): asked afresh each time, so no other tab is ever renamed.
  const tab = modTabs().find(t => t.name !== OUTPUT)?.id;
  if (tab) { run("tab.rename", { id: tab, name }); run("tab.select", { id: tab }); return; }
  run("tab.new", { mod: "vscode", props: { part: "diff" }, name });
}

// The tabs holding this mod as a pane: the diff tab, and Git Output (told apart by its name).
function modTabs() {
  const tabs = spaces().flatMap(s => s.tabs ?? []);
  return [...new Set(panes().filter(p => p.mod === "vscode").map(p => p.tab))]
    .map(id => tabs.find(t => t.id === id)).filter(Boolean);
}

// VS Code's Show Git Output (a click on an error toast, or the palette): its own tab, reused.
export function openGitOutput() {
  const tab = modTabs().find(t => t.name === OUTPUT)?.id;
  if (tab) run("tab.select", { id: tab });
  else run("tab.new", { mod: "vscode", props: { part: "output" }, name: OUTPUT });
}
addCommand("git_output", openGitOutput);

// VS Code's Git output channel: each command with its time and duration, then what it said.
// Read-only text, so it can be selected and copied; it follows the end as commands come in.
const stamp = at => {
  const d = new Date(at), two = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
};
const quote = a => /^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`;
const outputText = log => log.map(e => [
  `${stamp(e.at)} [${e.failed ? "error" : "info"}] > git ${e.args.map(quote).join(" ")} [${e.ms}ms]`,
  ...(e.out ? [e.out] : []),
].join("\n")).join("\n");

export class GitOutput {
  constructor() {
    this.text = outputText(shared(LOG) ?? []);
    this.editor = EditorState.new({
      value: this.text, readonly: true, line_numbers: false, folding: false, soft_wrap: true,
      font_family: settings().font_family, font_size: settings().font_size,
    });
    this.end();
  }

  close() { this.editor?.release(); }

  end() { this.editor.set_selected_range({ start: this.text.length, end: this.text.length }); }

  render(cx) {
    // A new command: the text is replaced just after this render (doing it in render would ask for
    // another one, which render may not).
    const text = outputText(shared(LOG) ?? []);
    if (text !== this.text) {
      this.text = text;
      cx.spawn(async cx => { await cx.sleep(0); if (this.text === text) { this.editor.set_value(text); this.end(); cx.notify(); } });
    }
    const t = theme();
    return div().id("vsc-output").size_full().bg(t.background)
      .when(!text, el => el.child(div().p(12).text_size(13).text_color(t.muted).child("No git commands yet.")))
      .when(Boolean(text), el => el.child(Editor.new(this.editor).size_full()));
  }
}

const LANGUAGES = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
  json: "json", md: "markdown", py: "python", rs: "rust", go: "go", sh: "bash", bash: "bash", zsh: "bash",
  css: "css", html: "html", toml: "toml", yml: "yaml", yaml: "yaml", c: "c", h: "c", cpp: "cpp", java: "java",
};

// Numbers each diff line once (the new side's numbers; removed lines the old side's).
function diffRows(text) {
  let old = 0, next = 0;
  const lines = text.replace(/\n$/, "").split("\n");
  const first = lines.findIndex(l => l.startsWith("@@"));
  return (first < 0 ? [] : lines.slice(first)).slice(0, 5000).map(line => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (hunk) { old = Number(hunk[1]); next = Number(hunk[2]); return { kind: "@", text: line }; }
    const kind = line[0], body = line.slice(1).replace(/\t/g, "  ") || " ";
    if (kind === "-") return { kind, number: old++, text: body };
    if (kind === "+") return { kind, number: next++, text: body };
    if (kind === "\\") return { kind: "@", text: line };
    old++; return { kind: " ", number: next++, text: body };
  });
}

export class DiffView {
  constructor(cx) {
    this.key = null; this.rows = []; this.editor = null; this.message = null;
    // A diff follows the file as it changes; a file view keeps its place (and isn't reloaded).
    cx.timer.every(2000, cx => {
      const entry = shared(DIFF);
      if (entry && !entry.file && !entry.untracked) { this.key = null; cx.notify(); }
    });
  }

  close() { this.editor?.release(); }

  load(entry, cx) {
    const key = this.key;
    cx.spawn(async cx => {
      let rows = [], message = null, editor = null;
      try {
        const path = `${entry.root}/${entry.path}`;
        if (entry.file || entry.untracked) {
          const text = await readTextFile(path, { on: entry.on });
          if (text.includes("\0")) message = "Binary file";
          else {
            const t = theme();
            editor = EditorState.new({
              value: text.slice(0, 2_000_000), readonly: true, language: LANGUAGES[path.split(".").pop()?.toLowerCase()],
              font_family: settings().font_family, font_size: settings().font_size,
              syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi6, number: t.ansi3, constant: t.ansi3, boolean: t.ansi3 },
            });
          }
        } else {
          const args = ["diff", "--no-color", "--no-ext-diff", ...(entry.group === "staged" ? ["--cached"] : []), "--", entry.path];
          rows = diffRows(await git(entry.root, entry.on, args, { read: true }));
          if (!rows.length) message = "No changes";
        }
      } catch (e) { message = String(e.message ?? e); }
      if (this.key !== key && this.key !== null) { editor?.release(); return; } // a newer one is on its way
      if (!editor && this.editor && !message && JSON.stringify(rows) === JSON.stringify(this.rows)) return;
      this.editor?.release();
      this.rows = rows; this.message = message; this.editor = editor;
      cx.notify();
    });
  }

  render(cx) {
    const entry = shared(DIFF);
    const key = JSON.stringify(entry);
    if (entry && key !== this.key) { this.key = key; this.load(entry, cx); }
    const t = theme(), g = gh(t), size = settings().font_size ?? 14, height = Math.round(size * 1.5);
    const gutter = Math.ceil(Math.max(3, String(Math.max(0, ...this.rows.map(r => r.number ?? 0))).length) * size * 0.65) + 20;
    if (this.editor) return div().id("vsc-file").size_full().bg(t.background).child(Editor.new(this.editor).size_full());
    return div().id("vsc-diff").size_full().relative().bg(t.background).text_color(t.foreground)
      .font_family(settings().font_family ?? "monospace").text_size(size)
      .when(Boolean(this.message) || !entry, el => el.child(div().p(12).text_color(t.muted).text_size(13).child(this.message ?? "No file")))
      .when(this.rows.length > 0, el => el
        .child(v_virtual_list("vsc-diff-rows", this.rows.length, height, i => String(i), range =>
          this.rows.slice(range.start, range.end).map(({ kind, number, text }) => h_flex().w_full().h(height).flex_none()
            .when(kind === "+", e => e.bg(g.inserted)).when(kind === "-", e => e.bg(g.removed))
            .when(kind === "@", e => e.text_color(t.dim))
            .child(div().w(gutter).flex_none().pr(12).text_right().whitespace_nowrap().text_color(g.lineNumber).child(number === undefined ? "" : String(number)))
            .child(div().w(16).flex_none().text_color(t.dim).child(kind === "+" || kind === "-" ? kind : ""))
            .child(div().flex_1().min_w(0).truncate().child(text)))).size_full())
        .child(Scrollbar.vertical("vsc-diff-rows").viewport_from_layout().absolute().inset_0()));
  }
}
