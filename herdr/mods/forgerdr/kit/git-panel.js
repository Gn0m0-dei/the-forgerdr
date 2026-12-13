// The Git panel's own pieces: a commit's row with its lanes drawn as lines and curves (one path per colour, as GPUI
// paints a path in one colour), the chips of its branches and tags, the heads its column folds under, a branch, a
// stash, a file in conflict, and the dots of a row an order is at. Plain values in, an element out; the role makes them
// controls.
import { h_flex, v_flex } from "gpui-base";
import { div, PathBuilder } from "gpui-kit";
import {
  busyWords,
  CHIP,
  CHIP_ROW,
  GRAPH,
  golemsMoreWords,
  golemsShown,
} from "../git-panel.js";
import { workingDots } from "./motion.js";
import { ICON, icon } from "./sprites.js";
import { fill, text } from "./text.js";
import { FONT, NONE, tokens, toneColour, toneOf } from "./tokens.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("gpui-kit").NativeElement} NativeElement */
/** @typedef {import("../changes.js").SessionOption} SessionOption */
/** @typedef {import("../git-panel.js").Busy} Busy */
/** The order at a row, with the id its dots keep their hover by, unique in the panel. @typedef {Busy & { id: string }} RowBusy */
/** @typedef {import("../git-panel.js").Chip} Chip */
/** @typedef {import("../git-panel.js").GraphRow} GraphRow */
/** @typedef {import("../git-panel.js").Segment} Segment */

// A commit's dot, and the width of its lines.
const DOT = 10;
const STROKE = 2;
// The widths of a row's author and age, and the room a busy row's dots step in.
const AUTHOR = 96;
const AGE = 36;
const BUSY_DOTS = 20;

/**
 * The dots of a row an order of the panel acts on: lit while it runs, quiet while it waits; what it is, on a hover.
 * @param {RowBusy | null} busy
 */
const busyDots = (busy) => {
  const k = tokens();
  return busy === null
    ? []
    : [
        div()
          .id(busy.id)
          .flex_none()
          .tooltip(busyWords(busy))
          .child(
            workingDots(12, busy.waiting ? k.muted : k.working, BUSY_DOTS),
          ),
      ];
};

/**
 * A row's golems: the first ones drawn, the rest counted, with how many of them in each state on a hover.
 * @param {readonly SessionOption[]} sessions
 * @param {string} id what the count keeps its hover by, unique in the panel
 * @param {Color} countColour
 * @returns {NativeElement[]}
 */
const golemIcons = (sessions, id, countColour) => {
  const { more, shown } = golemsShown(sessions);
  return [
    ...shown.map((session) =>
      icon(ICON.golem, toneColour(toneOf(session.status))),
    ),
    ...(more.length
      ? [
          div()
            .id(id)
            .flex_none()
            .tooltip(golemsMoreWords(more))
            .child(text(`+${more.length}`, "mono", CHIP_ROW.text, countColour)),
        ]
      : []),
  ];
};

/** @param {number} lane its middle, across the row */
const laneX = (lane) => lane * GRAPH.lane + GRAPH.lane / 2;

/**
 * A line from one lane at one height to another at another: straight down when it stays in its lane, an S when it
 * moves to another.
 * @param {PathBuilder} path
 * @param {number} from
 * @param {number} to
 * @param {number} top
 * @param {number} bottom
 */
const lineOf = (path, from, to, top, bottom) => {
  const [x1, x2] = [laneX(from), laneX(to)];
  const middle = (top + bottom) / 2;
  path.move_to(x1, top);
  if (from === to) path.line_to(x2, bottom);
  else path.cubic_bezier_to(x2, bottom, x1, middle, x2, middle);
};

/**
 * The lanes of one row, then its dot over them, as wide as the lanes the list draws: a lane past them is left out.
 * @param {GraphRow} row
 * @param {number} lanes how many the list draws, GRAPH.lanes at most
 */
export const graphCell = (row, lanes) => {
  const k = tokens();
  const middle = GRAPH.row / 2;
  /** @param {Segment} segment */
  const shown = ({ from, to }) => from < lanes && to < lanes;
  const halves = [
    ...row.top
      .filter(shown)
      .map((segment) => ({ ...segment, bottom: middle, top: 0 })),
    ...row.bottom
      .filter(shown)
      .map((segment) => ({ ...segment, bottom: GRAPH.row, top: middle })),
  ];
  const layers = [...Map.groupBy(halves, ({ colour }) => colour)].map(
    ([colour, lines]) => {
      const path = PathBuilder.stroke(STROKE);
      for (const { bottom, from, to, top } of lines)
        lineOf(path, from, to, top, bottom);
      return window
        .paint_path(path.build(), k.lanes[colour] ?? k.muted)
        .absolute()
        .top(0)
        .left(0)
        .size_full();
    },
  );
  return div()
    .relative()
    .flex_none()
    .w(lanes * GRAPH.lane)
    .h(GRAPH.row)
    .children(layers)
    .when(row.lane < lanes, (el) =>
      el.child(
        div()
          .absolute()
          .top(middle - DOT / 2)
          .left(laneX(row.lane) - DOT / 2)
          .w(DOT)
          .h(DOT)
          .rounded_full()
          .bg(k.lanes[row.colour] ?? k.muted)
          .border(2)
          .border_color(k.bg1),
      ),
    );
};

/**
 * A chip beside a commit: one of its branches (lit when it is the checkout acted in's, with a mark when a checkout has
 * it open), origin's, a tag, or a checkout's detached HEAD.
 * @param {Chip} chip
 * @param {boolean} current the branch of the checkout acted in
 * @param {SessionOption[]} [sessions] the AI sessions at work in the checkout that has it open
 * @param {string} [id] what its golems' count keeps its hover by, unique in the panel
 */
export const refChip = (chip, current, sessions = [], id = "") => {
  const k = tokens();
  /** @type {Record<Chip["kind"], Color>} */
  const edge = {
    [CHIP.head]: k.needs,
    [CHIP.local]: k.accent,
    [CHIP.remote]: k.line,
    [CHIP.tag]: k.done,
  };
  const open = chip.kind === CHIP.local && chip.worktree !== null;
  return h_flex()
    .flex_none()
    .max_w(CHIP_ROW.most)
    .items_center()
    .gap(CHIP_ROW.inner)
    .px(CHIP_ROW.pad)
    .h(18)
    .bg(current ? k.accent : k.bg2)
    .border(CHIP_ROW.border)
    .border_color(edge[chip.kind])
    .when(chip.kind === CHIP.tag, (el) =>
      el.child(text("TAG", "display", 7, k.done)),
    )
    .child(
      div()
        .min_w(0)
        .truncate()
        .font_family(FONT.mono)
        .text_size(CHIP_ROW.text)
        .text_color(
          current ? k.onAccent : chip.kind === CHIP.remote ? k.muted : k.fg,
        )
        .child(chip.name),
    )
    .when(open, (el) =>
      el.child(
        text("⌂", "mono", CHIP_ROW.text, current ? k.onAccent : k.muted),
      ),
    )
    .children(golemIcons(sessions, id, current ? k.onAccent : k.muted));
};

/**
 * @typedef {object} CommitLineProps
 * @property {GraphRow} row
 * @property {number} lanes how many the list draws
 * @property {Chip[]} chips
 * @property {(top: string) => SessionOption[]} sessionsAt the AI sessions at work in a checkout, by its folder
 * @property {string | null} current the checkout acted in's branch
 * @property {string} subject
 * @property {string} author
 * @property {string} age commitAge's
 * @property {boolean} selected its diff shows below
 * @property {RowBusy | null} [busy] the order at its commit or one of its branches, running or waiting
 */

/**
 * A commit's row: its lanes, its chips, its subject, its author and how long ago.
 * @param {CommitLineProps} props
 */
export const commitLine = ({
  row,
  lanes,
  chips,
  sessionsAt,
  current,
  subject,
  author,
  age,
  selected,
  busy = null,
}) => {
  const k = tokens();
  return h_flex()
    .w_full()
    .h(GRAPH.row)
    .items_center()
    .gap(CHIP_ROW.gap)
    .pl(CHIP_ROW.edge)
    .pr(8)
    .bg(selected ? k.selected : NONE)
    .child(graphCell(row, lanes))
    .children(
      chips.map((chip) =>
        refChip(
          chip,
          chip.kind === CHIP.local && chip.name === current,
          chip.kind === CHIP.local && chip.worktree !== null
            ? sessionsAt(chip.worktree)
            : [],
          `golems-${row.sha}-${chip.name}`,
        ),
      ),
    )
    .children(busyDots(busy))
    .child(fill(subject, "ui", 12, k.fg))
    .child(
      div()
        .flex_none()
        .w(AUTHOR)
        .truncate()
        .font_family(FONT.ui)
        .text_size(11)
        .text_color(k.muted)
        .child(author),
    )
    .child(
      div()
        .flex_none()
        .w(AGE)
        .font_family(FONT.mono)
        .text_size(10)
        .text_color(k.muted)
        .child(age),
    );
};

/**
 * The head a part of the column folds under: Local, Origin, Stashes.
 * @param {string} label
 * @param {number} count
 * @param {boolean} open
 */
export const sectionHead = (label, count, open) => {
  const k = tokens();
  return h_flex()
    .w_full()
    .h(28)
    .items_center()
    .gap(8)
    .px(8)
    .bg(k.bg0)
    .child(icon(open ? ICON.chevronDown : ICON.chevronRight, k.muted))
    .child(fill(label.toUpperCase(), "display", 10, k.fg))
    .child(text(String(count), "mono", 11, k.muted));
};

/**
 * @typedef {object} BranchRowProps
 * @property {string} name
 * @property {string} mark how far it is from its upstream (aheadBehind), "" when even or with none
 * @property {string | null} worktree the folder name of the checkout that has it open
 * @property {SessionOption[]} sessions the AI sessions at work in that checkout
 * @property {boolean} current the checkout acted in's: its icon lit
 * @property {boolean} remote origin's
 * @property {boolean} [picked] the row the human clicked last: lit as a selection
 * @property {RowBusy | null} [busy] the order at it, running or waiting
 */

/**
 * A branch in the column: its name, the checkout that has it open and the golems at work there, how far it is from
 * origin.
 * @param {BranchRowProps} props
 */
export const branchRow = ({
  name,
  mark,
  worktree,
  sessions,
  current,
  remote,
  picked = false,
  busy = null,
}) => {
  const k = tokens();
  return h_flex()
    .w_full()
    .h(26)
    .items_center()
    .gap(6)
    .pl(22)
    .pr(8)
    .bg(picked ? k.selected : NONE)
    .child(icon(ICON.branch, current ? k.accent : k.muted))
    .child(fill(name, "mono", 12, remote ? k.muted : k.fg))
    .children(busyDots(busy))
    .children(golemIcons(sessions, `golems-branch-${name}`, k.muted))
    .when(worktree !== null, (el) =>
      el.child(
        div()
          .flex_none()
          .max_w(90)
          .truncate()
          .font_family(FONT.ui)
          .text_size(10)
          .text_color(k.muted)
          .child(`⌂ ${worktree ?? ""}`),
      ),
    )
    .when(mark !== "", (el) => el.child(text(mark, "mono", 11, k.accent)));
};

/**
 * @typedef {object} StashRowProps
 * @property {string} ref its place
 * @property {string} message what git says of it
 * @property {boolean} [picked] the row the human clicked last: lit as a selection
 * @property {RowBusy | null} [busy] the order at it, running or waiting
 */

/**
 * A stash in the column: its ref and what git says of it.
 * @param {StashRowProps} props
 */
export const stashRow = ({ ref, message, picked = false, busy = null }) => {
  const k = tokens();
  return h_flex()
    .w_full()
    .h(26)
    .items_center()
    .gap(6)
    .pl(22)
    .pr(8)
    .bg(picked ? k.selected : NONE)
    .child(text(ref, "mono", 11, k.muted))
    .child(fill(message, "ui", 11, k.fg))
    .children(busyDots(busy));
};

/**
 * A file an operation left in conflict.
 * @param {string} path in its checkout
 */
export const conflictRow = (path) => {
  const k = tokens();
  return h_flex()
    .w_full()
    .h(26)
    .items_center()
    .gap(6)
    .px(10)
    .child(icon(ICON.warn, k.needs))
    .child(fill(path, "mono", 12, k.fg));
};

/**
 * @typedef {object} CommitMetaProps
 * @property {string} sha
 * @property {string} subject
 * @property {string} author
 * @property {string} age
 * @property {number} parents
 */

/**
 * The head of a commit's diff: its subject, its short sha, its author, how long ago, and a merge said as one.
 * @param {CommitMetaProps} props
 */
export const commitMeta = ({ sha, subject, author, age, parents }) => {
  const k = tokens();
  return v_flex()
    .w_full()
    .gap(4)
    .px(10)
    .py(8)
    .bg(k.bg0)
    .child(fill(subject, "ui", 13, k.fg))
    .child(
      h_flex()
        .gap(8)
        .child(text(sha.slice(0, 10), "mono", 11, k.accent))
        .child(text(author, "ui", 11, k.muted))
        .child(text(age, "mono", 11, k.muted))
        .when(parents > 1, (el) =>
          el.child(
            text("MERGE · against its first parent", "display", 8, k.muted),
          ),
        ),
    );
};
