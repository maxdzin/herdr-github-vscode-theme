// "Check for Updates…" (Help and Manage), answered with a toast as VS Code does. Herdr's own
// app.check_updates only checks: its answer shows in Settings › Updates and nowhere else.
import { notify, run, updates } from "herdr";
import { addCommand } from "./common.js";

// Herdr's toast has no buttons: a click anywhere on it runs its one action. That opens Settings ›
// Updates, which has the button for whatever comes next (Download, Restart to update, or
// herdr-core's own), rather than restarting Herdr from a click on a toast.
const SETTINGS = { name: "app.settings", args: { section: "updates" } };

const POLL = 100, START_MS = 3_000, CHECK_MS = 60_000;

// What can be installed, as Settings counts it: a core that a package manager owns isn't ours to
// update.
function waiting({ app, core }) {
  const version = app.ready ?? app.available;
  if (version) return `Herdr ${version}`;
  return core.ready && !core.managed ? `herdr-core ${core.ready}` : null;
}

// Runs a check and waits for its end: true if it succeeded. `checking` may turn on a moment after
// the command, and a quick check may come and go between two looks, so a new result counts too.
async function check(cx) {
  const { checked, check_failed: failed } = updates();
  run("app.check_updates");
  const asked = Date.now();
  let started = false;
  for (;;) {
    await cx.sleep(POLL);
    const u = updates(), waited = Date.now() - asked;
    if (u.checking) started = true;
    else if (started || u.checked !== checked || u.check_failed !== failed || waited > START_MS) return Boolean(u.checked) && !u.check_failed;
    if (waited > CHECK_MS) return false;
  }
}

let busy = 0; // when the running check began; a check whose view went away stops counting

async function checkForUpdates(cx) {
  const u = updates();
  if (u.off_because || u.checks === false) {
    notify({ title: "Update checks are turned off.", body: "Click to open Update settings", level: "warning", action: SETTINGS });
    return;
  }
  if (Date.now() - busy < CHECK_MS) return;
  busy = Date.now();
  try {
    const ok = await check(cx);
    const version = waiting(updates());
    if (version) notify({ title: "A new update is available.", body: `${version} · Click to update`, level: "info", timeout: 10_000, action: SETTINGS });
    else if (ok) notify({ title: "No updates available.", level: "success" });
    else notify({ title: "Couldn't check for updates.", body: "Click to open Update settings", level: "error", timeout: 10_000, action: SETTINGS });
  } finally { busy = 0; }
}
addCommand("check_updates", checkForUpdates);
