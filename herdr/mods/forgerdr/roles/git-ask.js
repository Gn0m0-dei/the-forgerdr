// The Git panel's question before an operation with no undo (a hard reset, a force push, a branch deleted with commits
// pushed nowhere, origin's branch deleted, the merged branches cleaned, a stash dropped, a rebase or a reset under an
// AI session at work, a worktree removed to take its branch, branches chosen together deleted, pushed or pulled): it
// names what is lost (git-panel.js askText) and leaves the order only on its yes. It also asks a name: of a new branch
// or tag, a branch's new one, origin's branch a branch follows (git-panel.js nameText, nameOrder). And it tells an
// operation that could not be done, and why, in git's own words (git-panel.js failureText), with a terminal to run it
// in when origin asked for credentials, and a discard of the Changes panel refused or failed, in forgerdr's
// (git-panel.js discardFailure): nothing long stays in the panel. It asks too before the Changes panel throws away a
// file's changes, a hunk or the lines chosen (changes.js discardAsk): its yes goes to that panel, which holds what goes and runs it, as a
// confirm's goes to the Git panel's orders. Esc and Cancel leave everything as it was; Enter never says yes to a loss.
// biome-ignore lint/style/useNodejsImportProtocol: the herdr runtime names its module "crypto", not "node:crypto"
import { randomUUID } from "crypto";
import { h_flex, Input, InputState, v_flex } from "gpui-base";
import { div } from "gpui-kit";
import { closeOverlay, openOverlay, props, run } from "herdr";
import { sayDiscard } from "../bridges/changes.js";
import { pushOrder } from "../bridges/git-panel.js";
import { askText, nameOrder, nameText } from "../git-panel.js";
import { KEY_BUTTON, keyButton } from "../kit/buttons.js";
import { control } from "../kit/control.js";
import { ICON, icon } from "../kit/sprites.js";
import { fill, wrapped } from "../kit/text.js";
import { tokens } from "../kit/tokens.js";
import { MOD } from "../name.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("../git-panel.js").GitOrder} GitOrder */
/** @typedef {import("../git-panel.js").Ask} Ask */
/** @typedef {import("../git-panel.js").NameOp} NameOp */
/** @typedef {import("../git-panel.js").FailureLine} FailureLine */
/** @typedef {import("../git-panel.js").FailureText} FailureText */
/** @typedef {import("../git-panel.js").GitSubject} GitSubject */
/** @typedef {import("./role.js").Role} Role */

/**
 * What the dialog asks or tells: a yes to an order; a name for an operation on a subject (a commit, a branch), its
 * field filled in first with value, its order acting on the row the menu was opened on; an operation that failed, with
 * the argv of a terminal tab to run it in when origin asked for credentials, in the checkout's folder and the space
 * shown; a yes to the discard the Changes panel asked under an id, in its words.
 * @typedef {{ kind: "confirm", ask: Ask, order: Omit<GitOrder, "at"> }
 *   | { kind: "name", op: NameOp, subject: string, value: string, repo: string, top: string, on: GitSubject | null }
 *   | { kind: "failed", failure: FailureText, retry: string[], folder: string, space: string }
 *   | { kind: "discard", id: string, words: Words }} GitAskTarget
 */

/**
 * What the dialog says: its title, its lines (a file git names apart) and its yes.
 * @typedef {{ title: string, lines: FailureLine[], confirm: string }} Words
 */

/** @type {() => (GitAskTarget & { overlay?: string }) | null} */
const readProps = props;

// Modal: a click beside it never says yes or no.
const DIALOG = Object.freeze({ kind: "dialog", modal: true, width: 520 });
// Its height: the head and the buttons, then a row of words or a file, and the field with the room under it; a row holds
// about so many characters; past its most, the words scroll.
// forge: an average glyph's width stands in for measuring the words; measure them once the runtime can.
const HEIGHT = Object.freeze({
  field: 32,
  frame: 150,
  line: 24,
  most: 560,
  row: 64,
  underField: 18,
});
// The dialog takes the keyboard a moment after it opens: the field asks for it again then.
const FOCUS_AGAIN_MS = 300;

/** @param {string} line @returns {FailureLine} */
const said = (line) => ({ file: false, text: line });

/**
 * What the dialog says: what is lost on a yes, what the name asked is for, or what could not be done and why.
 * @param {GitAskTarget} target
 * @returns {Words}
 */
const wordsOf = (target) => {
  if (target.kind === "discard") return target.words;
  if (target.kind === "failed")
    return {
      confirm: "OK",
      lines: target.failure.lines,
      title: target.failure.title,
    };
  if (target.kind === "confirm") {
    const { confirm, lines, title } = askText(target.ask, target.order);
    return { confirm, lines: lines.map(said), title };
  }
  const { confirm, line, title } = nameText(
    target.op,
    target.subject,
    target.repo,
  );
  return { confirm, lines: [said(line)], title };
};

/**
 * How many rows the words take, a long line wrapping (a file never), so what is lost shows without a scroll.
 * @param {GitAskTarget} target
 */
const rowsOf = (target) =>
  wordsOf(target).lines.reduce(
    (rows, { file, text }) =>
      rows + (file ? 1 : Math.max(1, Math.ceil(text.length / HEIGHT.row))),
    0,
  );

/**
 * The dialog's height: its frame, its words and the field when it asks a name, within its most.
 * @param {GitAskTarget} target
 */
const heightOf = (target) =>
  Math.min(
    HEIGHT.most,
    HEIGHT.frame +
      rowsOf(target) * HEIGHT.line +
      (target.kind === "name" ? HEIGHT.field + HEIGHT.underField : 0),
  );

/**
 * Opens the question, or what failed.
 * @param {GitAskTarget} target
 */
export const openGitAsk = (target) =>
  openOverlay({
    ...DIALOG,
    height: heightOf(target),
    mod: MOD,
    props: { ...target, role: "git-ask" },
  });

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const gitAsk = (cx) => {
  const given = readProps();
  const handle = cx.focus_handle();
  const field = InputState.new(
    given?.kind === "name"
      ? {
          placeholder: nameText(given.op, given.subject, given.repo)
            .placeholder,
          value: given.value,
        }
      : {},
  );
  if (given?.kind === "name") field.focus();
  else handle.focus();
  const focusing =
    given?.kind === "name"
      ? cx.timer.after(FOCUS_AGAIN_MS, () => field.focus())
      : null;

  const close = () => closeOverlay(given?.overlay ?? "");

  const create = () => {
    const name = field.value().trim();
    if (given?.kind !== "name" || name === "") return;
    pushOrder({
      ...nameOrder(given.op, given.subject, name),
      id: randomUUID(),
      on: given.on,
      op: given.op,
      repo: given.repo,
      top: given.top,
    });
    close();
  };
  field.on("submit", () => create());

  const confirm = () => {
    if (given?.kind !== "confirm") return;
    pushOrder(given.order);
    close();
  };

  const discard = () => {
    if (given?.kind !== "discard") return;
    sayDiscard(given.id);
    close();
  };

  // Runs the operation that failed in a terminal tab, where git may ask for the credentials origin wanted.
  const inTerminal = () => {
    if (given?.kind !== "failed") return;
    run("tab.new", {
      argv: given.retry,
      folder: given.folder,
      name: "git",
      space: given.space,
    });
    close();
  };

  /** What the yes does, by the dialog's kind. @type {Record<GitAskTarget["kind"], () => void>} */
  const YES = { confirm, discard, failed: close, name: create };

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    if (given === null) return div();
    const words = wordsOf(given);
    return (
      v_flex()
        .id("git-ask")
        .track_focus(handle)
        .size_full()
        .bg(k.bg1)
        .border(2)
        .border_color(k.line)
        // Not Enter: what failed opens when its order ends, over keys typed elsewhere meanwhile.
        .on_key_down((event) => {
          if (event.key === "escape") close();
        })
        .child(
          h_flex()
            .items_center()
            .gap(14)
            .px(20)
            .py(14)
            .border_b(2)
            .border_color(k.line)
            .child(
              icon(
                given.kind === "name" ? ICON.branch : ICON.warn,
                given.kind === "failed" ? k.failed : k.needs,
                2,
              ),
            )
            .child(fill(words.title.toUpperCase(), "display", 12, k.fg)),
        )
        .child(
          v_flex()
            .id("git-ask-body")
            .flex_1()
            .min_h(0)
            .overflow_y_scrollbar()
            .gap(6)
            .px(20)
            .py(14)
            .children(
              words.lines.map(({ file, text: line }) =>
                file
                  ? h_flex()
                      .pl(14)
                      .child(fill(line, "mono", 12, k.muted))
                  : wrapped(line, "ui", 13, k.fg),
              ),
            ),
        )
        // The field apart from the words, which scroll: it keeps its room above the buttons' line.
        .when(given.kind === "name", (el) =>
          el.child(
            div()
              .flex_none()
              .px(20)
              .pb(HEIGHT.underField)
              .child(
                div()
                  .h(HEIGHT.field)
                  .px(8)
                  .flex()
                  .items_center()
                  .bg(k.bg0)
                  .border(2)
                  .border_color(k.accent)
                  .child(
                    Input.new(field).w_full().text_size(13).text_color(k.fg),
                  ),
              ),
          ),
        )
        .child(
          h_flex()
            .items_center()
            .justify_end()
            .gap(12)
            .px(20)
            .py(12)
            .border_t(2)
            .border_color(k.line)
            .when(given.kind !== "failed", (el) =>
              el.child(
                control(
                  keyButton(KEY_BUTTON.ghost, "Cancel"),
                  "git-ask-cancel",
                  close,
                ),
              ),
            )
            .when(given.kind === "failed" && given.retry.length > 0, (el) =>
              el.child(
                control(
                  keyButton(KEY_BUTTON.ghost, "Open in a terminal"),
                  "git-ask-terminal",
                  inTerminal,
                ),
              ),
            )
            .child(
              control(
                keyButton(
                  given.kind === "confirm" || given.kind === "discard"
                    ? KEY_BUTTON.warn
                    : KEY_BUTTON.primary,
                  words.confirm,
                ),
                "git-ask-yes",
                YES[given.kind],
              ),
            ),
        )
    );
  };

  return {
    close: () => {
      focusing?.cancel();
      handle.release();
      field.release();
    },
    render,
  };
};
