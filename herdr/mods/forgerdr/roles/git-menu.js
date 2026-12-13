// The Git panel's menu, opened by a right click on a commit, a branch, origin's branch, a stash, the head of the local
// branches or a file in conflict: only what applies there (git-panel.js menuItems). An operation leaves an order the
// panel runs, or first the question it asks when there is no undo (roles/git-ask.js); a new branch or tag, a branch's
// new name and origin's branch it follows ask their name there too. The rest happens here: showing the space of the
// checkout that has a branch open, a new worktree on a branch, a worktree removed through the forge's own Remove worktree
// dialog, a file in conflict opened in the IDE or an editor. A double click in the panel's column does what its checkout
// item does (performGitAction). ↑ and ↓ move, Enter runs, Esc closes.
// biome-ignore lint/style/useNodejsImportProtocol: the herdr runtime names its module "crypto", not "node:crypto"
import { randomUUID } from "crypto";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, notify, openOverlay, props, run, spaces } from "herdr";
import { branchWorktree } from "../bridges/forge.js";
import { readFolders, readSpacesGit } from "../bridges/git.js";
import { askRefs, pushOrder, readRefsByRepo } from "../bridges/git-panel.js";
import { openInEditor, openInIde, readEditors } from "../bridges/ide.js";
import { baseName } from "../changes.js";
import { groupForges } from "../forges.js";
import { ACTION, menuItems } from "../git-panel.js";
import { text } from "../kit/text.js";
import { tokens } from "../kit/tokens.js";
import { MOD } from "../name.js";

import { removeWorktreeOn } from "./forge-menu.js";
import { openGitAsk } from "./git-ask.js";
import { openRemoveWorktree } from "./remove-worktree.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("../git-panel.js").ActionKind} ActionKind */
/** @typedef {import("../git-panel.js").GitAction} GitAction */
/** @typedef {import("../git-panel.js").GitActionFields} GitActionFields */
/** @typedef {import("../git-panel.js").GitMenuItem} GitMenuItem */
/** @typedef {import("../git-panel.js").GitTarget} GitTarget */
/** @typedef {import("./role.js").Role} Role */

/**
 * What the menu is opened on, and what it needs to know of the panel.
 * @typedef {object} GitMenuTarget
 * @property {GitTarget} target
 * @property {string} repo its main checkout's folder
 * @property {{ top: string, branch: string | null }} acting the checkout the panel acts in
 * @property {string | null} working the AI session at work there, by its title
 */

/** @type {() => (Partial<GitMenuTarget> & { overlay?: string }) | null} */
const readProps = props;

const ROW = 30;
const PAD = 5;
// The menu's border, above and below.
const BORDER = 4;
// The menu's width: as its longest label needs, within these. An item's padding, on each side.
// forge: an average glyph's width stands in for measuring the label; measure it once the runtime can.
const WIDTH = Object.freeze({ glyph: 7.2, item: 10, least: 280, most: 480 });
// What an item's label says after it while it is at work.
const BUSY = " · working…";

/** @param {GitMenuItem[]} items */
const widthOf = (items) =>
  Math.round(
    Math.min(
      WIDTH.most,
      Math.max(
        WIDTH.least,
        (Math.max(...items.map(({ label }) => label.length)) + BUSY.length) *
          WIDTH.glyph +
          (WIDTH.item + PAD) * 2 +
          BORDER,
      ),
    ),
  );

/**
 * Opens the menu where the pointer is, as tall as its items; nothing when none applies.
 * @param {GitMenuTarget} given
 */
export const openGitMenu = (given) => {
  const refs = readRefsByRepo()[given.repo]?.refs;
  if (refs === undefined) return;
  const items = menuItems(given.target, {
    acting: given.acting,
    editors: readEditors(),
    refs,
    working: given.working,
  });
  if (!items.length) return;
  openOverlay({
    height: items.length * ROW + PAD * 2 + BORDER,
    kind: "popup",
    mod: MOD,
    props: { ...given, role: "git-menu" },
    width: widthOf(items),
  });
};

/**
 * The space of this machine a checkout is open in, if any.
 * @param {string} top its folder
 */
const spaceOf = (top) => {
  const git = readSpacesGit();
  return spaces().find((one) => git[one.id]?.top === top);
};

/**
 * Shows the space a checkout is open in.
 * @param {string} top its folder
 */
const showSpaceOf = (top) => {
  const space = spaceOf(top);
  if (space !== undefined) run("space.select", { id: space.id });
  else
    notify({
      body: `No space shows ${top}: open one there from the sidebar.`,
      level: "info",
      title: "No space for that checkout",
    });
};

/**
 * Makes a worktree on a branch, opened as a space with a shell; says so when it cannot.
 * @param {string} repo
 * @param {string} branch
 */
const worktreeOn = async (repo, branch) => {
  const made = await branchWorktree(repo, branch);
  if (made.state === "error")
    notify({
      body: made.error,
      level: "error",
      title: `No worktree on ${branch}`,
    });
  askRefs();
};

/**
 * Opens the forge's own Remove worktree dialog on a worktree, as the sidebar's menu does on its space (asking first
 * about the files its IDE holds unsaved); on the worktree itself when no space shows it.
 * @param {string} repo the repository's main checkout, named when no forge is shown
 * @param {string} top the worktree's folder
 */
const removeWorktreeAt = (repo, top) => {
  const forge =
    groupForges(spaces(), readSpacesGit(), readFolders()).find(
      ({ spaces: members }) => members.some(({ active }) => active),
    )?.main.name ?? baseName(repo);
  const space = spaceOf(top);
  if (space !== undefined) removeWorktreeOn(space, forge);
  else openRemoveWorktree({ dir: top, forge });
};

/** What an action does, by its kind, in a repository. @type {{ readonly [K in ActionKind]: (action: GitActionFields[K], repo: string) => Promise<void> | void }} */
const ACT = {
  [ACTION.command]: ({ ask, command, on }, repo) => {
    const order = { ...command, id: randomUUID(), on, repo };
    if (ask === null) pushOrder(order);
    else openGitAsk({ ask, kind: "confirm", order });
  },
  [ACTION.editor]: ({ editor, path }) => openInEditor(editor, path),
  [ACTION.ide]: ({ path, top }) => openInIde(top, path),
  [ACTION.name]: ({ on, op, subject, top, value }, repo) => {
    openGitAsk({ kind: "name", on, op, repo, subject, top, value });
  },
  [ACTION.remove]: ({ top }, repo) => {
    removeWorktreeAt(repo, top);
  },
  [ACTION.show]: ({ top }) => {
    showSpaceOf(top);
  },
  [ACTION.worktree]: ({ branch }, repo) => worktreeOn(repo, branch),
};

/**
 * Does what a menu item does: from the menu, and from a double click in the panel.
 * @template {ActionKind} K
 * @param {{ kind: K } & GitActionFields[K]} action
 * @param {string} repo its main checkout's folder
 */
export const performGitAction = (action, repo) =>
  ACT[action.kind](action, repo);

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const gitMenu = (cx) => {
  const given = readProps() ?? {};
  const repo = given.repo ?? "";
  const acting = given.acting ?? { branch: null, top: "" };
  const refs = readRefsByRepo()[repo]?.refs;
  /** @type {GitMenuItem[]} */
  const items =
    refs === undefined || given.target === undefined
      ? []
      : menuItems(given.target, {
          acting,
          editors: readEditors(),
          refs,
          working: given.working ?? null,
        });
  const handle = cx.focus_handle();
  handle.focus();
  let at = 0;
  // Whether an item that works in the menu's own task is at it.
  // The item at work, by its place: its label says so until the menu closes (a worktree takes a while).
  /** @type {number | null} */
  let busy = null;

  const close = () => closeOverlay(given.overlay ?? "");

  /** @param {number} index @param {Context} cx */
  const choose = (index, cx) => {
    const item = items[index];
    if (item === undefined || busy !== null) return;
    busy = index;
    cx.notify();
    const done = performGitAction(item.action, repo);
    cx.spawn(async () => {
      await done;
      close();
    });
  };

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    return v_flex()
      .id("git-menu")
      .track_focus(handle)
      .size_full()
      .p(PAD)
      .bg(k.bg1)
      .border(2)
      .border_color(k.line)
      .on_key_down((event, cx) => {
        if (!items.length) return;
        if (event.key === "down") at = (at + 1) % items.length;
        else if (event.key === "up")
          at = (at + items.length - 1) % items.length;
        else if (event.key === "enter") choose(at, cx);
        else if (event.key === "escape") close();
        else return;
        cx.notify();
      })
      .children(
        items.map((item, index) =>
          h_flex()
            .id(`git-menu-${index}`)
            .h(ROW)
            .px(WIDTH.item)
            .items_center()
            .cursor_pointer()
            .when(index === at, (el) => el.bg(k.bg3))
            .hover((style) => style.bg(k.bg2))
            .on_click((_event, cx) => choose(index, cx))
            .child(
              text(
                busy === index ? `${item.label}${BUSY}` : item.label,
                "ui",
                13,
                busy === index ? k.muted : k.fg,
              ),
            ),
        ),
      );
  };

  return {
    close: () => {
      handle.release();
    },
    render,
  };
};
