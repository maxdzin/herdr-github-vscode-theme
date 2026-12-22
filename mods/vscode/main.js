// A VS Code-style shell for Herdr, colored by the GitHub Light / GitHub Dark themes.
// One mod, several parts, picked by props().part: titlebar, activity, sidehead, tabs, crumbs,
// status, menu (the drop-down menus it opens), watch (rides along with herdr's own popups), spaces
// and agents (Explorer), files (the Files view), scm (Source Control), diff (its diff or file tab), output
// (its Git Output tab) and confirm (its questions).
import { View, div } from "gpui-kit";
import { nextCommand, props } from "herdr";
import { onCommand, popupClosed } from "./common.js";
import { ActivityBar, SideHead } from "./activity.js";
import { Crumbs } from "./crumbs.js";
import { ExplorerAgents, ExplorerSpaces } from "./explorer.js";
import { FilesView } from "./files.js";
import { MenuView } from "./menu.js";
import { ConfirmView, DiffView, GitOutput, SourceControl } from "./scm.js";
import { StatusBar } from "./status.js";
import { Tabs } from "./tabs.js";
import { TitleBar } from "./titlebar.js";
import "./updates.js"; // adds its command

export default class VSCodeShell extends View {
  init(_props, cx) {
    // Pane headers get { pane, terminal } and no part.
    const p = props() ?? {};
    const part = p.part ?? (p.pane ? "crumbs" : null);
    switch (part) {
      case "titlebar": this.view = new TitleBar(); break;
      case "activity": this.view = new ActivityBar(); break;
      case "sidehead": this.view = new SideHead(); break;
      case "tabs": this.view = new Tabs(); break;
      case "crumbs": this.view = new Crumbs(); break;
      case "status": this.view = new StatusBar(cx); break;
      case "menu": this.view = new MenuView(cx); break;
      case "watch": this.view = new Watch(); break;
      case "spaces": this.view = new ExplorerSpaces(cx); break;
      case "agents": this.view = new ExplorerAgents(cx); break;
      case "files": this.view = new FilesView(cx); break;
      case "scm": this.view = new SourceControl(cx); break;
      case "diff": this.view = new DiffView(cx); break;
      case "output": this.view = new GitOutput(); break;
      case "confirm": this.view = new ConfirmView(cx); break;
      default: this.view = null;
    }
    // Commands ("vscode.<name>": keys.json, menus, toasts) reach every shown copy; onCommand acts
    // once. Popups leave them to the others: one closing would take a running command with it.
    if (!["menu", "watch", "confirm"].includes(part))
      cx.spawn(async cx => { for (;;) onCommand(await nextCommand(), cx); });
  }

  render(cx) {
    return this.view ? this.view.render(cx) : div().size_full();
  }

  // The popup's last moment: the toggling popups need to know it's gone.
  async close(cx) {
    await this.view?.close?.(cx);
  }
}

// The invisible block that rides along with another mod's popup (see openForeign).
class Watch {
  constructor() { this.overlay = props()?.overlay; }
  close() { popupClosed(this.overlay); }
  render() { return div(); }
}
