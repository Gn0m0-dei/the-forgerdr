// The Git panel's question before an operation with no undo (a hard reset, a force push, a branch deleted with commits
// pushed nowhere, origin's branch deleted, the merged branches cleaned, a stash dropped, a rebase or a reset under an AI
// session at work): it names what is lost (git-panel.js askText) and leaves the order only on its yes. It also asks the
// name of a new branch or tag. Esc and Cancel leave everything as it was; Enter never says yes to a loss.
// biome-ignore lint/style/useNodejsImportProtocol: the herdr runtime names its module "crypto", not "node:crypto"
import { randomUUID } from "crypto";
import { h_flex, Input, InputState, v_flex } from "gpui-base";
import { div } from "gpui-kit";
import { closeOverlay, openOverlay, props } from "herdr";
import { pushOrder } from "../bridges/git-panel.js";
import { askText } from "../git-panel.js";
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
/** @typedef {import("./role.js").Role} Role */

/**
 * What the dialog asks: a yes to an order, or the name of a branch or a tag to make at a commit.
 * @typedef {{ kind: "confirm", ask: Ask, order: Omit<GitOrder, "at"> }
 *   | { kind: "name", op: "branch" | "tag", at: string, repo: string, top: string }} GitAskTarget
 */

/** @type {() => (GitAskTarget & { overlay?: string }) | null} */
const readProps = props;

// Modal: a click beside it never says yes or no.
const DIALOG = Object.freeze({ kind: "dialog", modal: true, width: 520 });
// Its height: the head and the buttons, then a line of words or the field.
const HEIGHT = Object.freeze({ frame: 150, line: 24 });

/** @param {GitAskTarget} target */
const linesOf = (target) =>
  target.kind === "confirm"
    ? askText(target.ask, target.order).lines.length
    : 2;

/**
 * Opens the question.
 * @param {GitAskTarget} target
 */
export const openGitAsk = (target) =>
  openOverlay({
    ...DIALOG,
    height: HEIGHT.frame + linesOf(target) * HEIGHT.line,
    mod: MOD,
    props: { ...target, role: "git-ask" },
  });

const SHORT_SHA = 10;

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const gitAsk = (cx) => {
  const given = readProps();
  const handle = cx.focus_handle();
  const field = InputState.new({ placeholder: "Its name…" });
  if (given?.kind === "name") field.focus();
  else handle.focus();

  const close = () => closeOverlay(given?.overlay ?? "");

  const create = () => {
    const name = field.value().trim();
    if (given?.kind !== "name" || name === "") return;
    pushOrder({
      args: [name, given.at],
      id: randomUUID(),
      label: `New ${given.op} ${name}`,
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

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    if (given === null) return div();
    const words =
      given.kind === "confirm"
        ? askText(given.ask, given.order)
        : {
            confirm: "Create",
            lines: [`At ${given.at.slice(0, SHORT_SHA)}, in ${given.repo}.`],
            title: `New ${given.op}`,
          };
    return v_flex()
      .id("git-ask")
      .track_focus(handle)
      .size_full()
      .bg(k.bg1)
      .border(2)
      .border_color(k.line)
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
              given.kind === "confirm" ? ICON.warn : ICON.branch,
              k.needs,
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
          .children(words.lines.map((line) => wrapped(line, "ui", 13, k.fg)))
          .when(given.kind === "name", (el) =>
            el.child(
              div()
                .h(32)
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
          .child(
            control(
              keyButton(KEY_BUTTON.ghost, "Cancel"),
              "git-ask-cancel",
              close,
            ),
          )
          .child(
            control(
              keyButton(
                given.kind === "confirm" ? KEY_BUTTON.warn : KEY_BUTTON.primary,
                words.confirm,
              ),
              "git-ask-yes",
              given.kind === "confirm" ? confirm : create,
            ),
          ),
      );
  };

  return {
    close: () => {
      handle.release();
      field.release();
    },
    render,
  };
};
