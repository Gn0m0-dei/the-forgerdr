// forgerdr's look for the herdr app is this one mod, in roles, as Herdr 98 does it: a mod cannot import another mod's
// files, so every role shares this folder. A layout block picks its role with props.role; a role this version does not
// know draws nothing, so a layout from a newer forgerdr never breaks an older mod.
import { div, View } from "gpui-kit";
import { props } from "herdr";
import { changes } from "./roles/changes.js";
import { empty } from "./roles/empty.js";
import { floor } from "./roles/floor.js";
import { forgeMenu } from "./roles/forge-menu.js";
import { gallery } from "./roles/gallery.js";
import { gitAsk } from "./roles/git-ask.js";
import { gitMenu } from "./roles/git-menu.js";
import { gitPanel } from "./roles/git-panel.js";
import { gnomeDialog } from "./roles/gnome.js";
import { heat } from "./roles/heat.js";
import { ide } from "./roles/ide.js";
import { ideEmpty } from "./roles/ide-empty.js";
import { ideLeave } from "./roles/ide-leave.js";
import { ideMarkdown } from "./roles/ide-markdown.js";
import { inbox } from "./roles/inbox.js";
import { lanes } from "./roles/lanes.js";
import { manual } from "./roles/manual.js";
import { modeDialog } from "./roles/mode.js";
import { newWorktree } from "./roles/new-worktree.js";
import { news } from "./roles/news.js";
import { pane } from "./roles/pane.js";
import { worktreeRemoval } from "./roles/remove-worktree.js";
import { review } from "./roles/review.js";
import { round } from "./roles/round.js";
import { security } from "./roles/security.js";
import { sessions } from "./roles/sessions.js";
import { sidebar } from "./roles/sidebar.js";
import { skillsMenu } from "./roles/skills-menu.js";
import { start } from "./roles/start.js";
import { statusbar } from "./roles/statusbar.js";
import { toast } from "./roles/toast.js";
import { topbar } from "./roles/topbar.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("./roles/role.js").Role} Role */
/** @typedef {{ role?: string, title?: string, overlay?: string }} ForgerdrProps */

/** @type {() => ForgerdrProps} */
const readProps = props;

/** @type {Record<string, (cx: AsyncContext) => Role>} */
const ROLES = {
  changes,
  empty,
  floor,
  "forge-menu": forgeMenu,
  gallery,
  "git-ask": gitAsk,
  "git-menu": gitMenu,
  "git-panel": gitPanel,
  gnome: gnomeDialog,
  heat,
  ide,
  "ide-empty": ideEmpty,
  "ide-leave": ideLeave,
  "ide-markdown": ideMarkdown,
  inbox,
  lanes,
  manual,
  mode: modeDialog,
  news,
  pane,
  review,
  round,
  security,
  sessions,
  sidebar,
  "skills-menu": skillsMenu,
  start,
  statusbar,
  toast,
  topbar,
  "worktree-new": newWorktree,
  "worktree-remove": worktreeRemoval,
};

/**
 * The role a copy plays: the one its props name; the toast when the app opens it to show a notification (the layout's
 * "toast"), whose props are the notification's, with no role.
 * @param {ForgerdrProps | null} given
 */
const roleOf = (given) => {
  if (given?.role !== undefined) return given.role;
  return given?.overlay !== undefined && given.title !== undefined
    ? "toast"
    : "";
};

// herdr asks for a class extending View as the mod's default export. A copy makes its role once and hands it every
// render and its close; the role keeps its own state.
export default class Forgerdr extends View {
  /**
   * @param {unknown} _props
   * @param {AsyncContext} cx
   */
  init(_props, cx) {
    /** @type {Role | undefined} */
    this.role = ROLES[roleOf(readProps())]?.(cx);
  }

  /** @param {Context} cx */
  render(cx) {
    return this.role?.render(cx) ?? div();
  }

  /** @param {AsyncContext} cx */
  async close(cx) {
    await this.role?.close?.(cx);
  }
}
