// Review rounds (design 06): a round of an agent's work as bin/forge-round.sh keeps it, its unified diff read into files,
// hunks and numbered lines, the human's comments put back on the lines they were made on (by the line's text, so a
// comment follows its line when code moves above it, and is outdated once its line is gone), the rows the round's view
// draws, and the feedback the agent gets: one prompt that quotes each comment's file, line and code.
// Pure: Node tests it (test/herdr-review.test.mjs).
import { PROGRAM_KIND, programKind } from "./sessions.js";

/** @typedef {import("herdr").PaneInfo} PaneInfo */

export const LINE_KIND = Object.freeze({ add: "add", ctx: "ctx", del: "del" });

/** @typedef {typeof LINE_KIND[keyof typeof LINE_KIND]} LineKind */

export const FILE_STATUS = Object.freeze({
  added: "A",
  deleted: "D",
  modified: "M",
  renamed: "R",
});

/** @typedef {typeof FILE_STATUS[keyof typeof FILE_STATUS]} FileStatus */

export const SIDE = Object.freeze({ new: "new", old: "old" });

/** @typedef {typeof SIDE[keyof typeof SIDE]} Side */

export const ROUND_STATUS = Object.freeze({
  approved: "approved",
  changes: "changes",
  open: "open",
});

/** @typedef {typeof ROUND_STATUS[keyof typeof ROUND_STATUS]} RoundStatus */

/**
 * @typedef {object} DiffLine
 * @property {LineKind} kind
 * @property {number | null} old its number on the old side, none for an added line
 * @property {number | null} new its number on the new side, none for a removed line
 * @property {string} text without its +, - or space
 */

/** @typedef {{ header: string, lines: DiffLine[] }} Hunk */

// Maple Mono's advance and em, in its own units (its hmtx and head tables): every glyph of the forge's mono font is as
// wide. Kept in units, so a glyph's width in pixels comes out exact.
const MONO_UNITS = Object.freeze({ advance: 600, em: 1000 });
const CODE_TEXT = 12;

/**
 * How wide a glyph of the mono font is at a size, in layout px.
 * @param {number} size
 */
export const monoAdvance = (size) =>
  (size * MONO_UNITS.advance) / MONO_UNITS.em;

// A diff line across, in layout pixels (kit/review.js diffLine): the room of each of its numbers, of its sign, and of
// the + that writes a comment on it; then its code, a glyph's advance each (at 12). A line draws
// so many characters from where it is scrolled, more than any view shows (8640 px: an ultrawide screen at a small zoom).
// forge: computed from the font's advance, not measured; a tab, a wide character or an emoji counts as one glyph.
export const CODE = Object.freeze({
  glyph: monoAdvance(CODE_TEXT),
  number: 44,
  plus: 18,
  sign: 18,
  visible: 1200,
});

/** @typedef {import("gpui-kit").Point} Point */

/**
 * What a scrolled line draws of its code: the characters from the first that shows, and how far into that one the view
 * starts, in layout px.
 * @typedef {{ text: string, offset: number }} CodeWindow
 */

/**
 * The longest line of a file's diff, in characters: how far its code reaches across.
 * @param {DiffFile} file
 */
export const longestLine = (file) =>
  file.hunks.reduce(
    (most, { lines }) =>
      lines.reduce((longest, { text }) => Math.max(longest, text.length), most),
    0,
  );

/**
 * The width a diff line's code shows in: the line's, less its numbers, its sign and the + where comments are written.
 * @param {number} width the line's, in layout px
 * @param {boolean} plus it takes comments
 */
export const codeRoom = (width, plus) =>
  width - 2 * CODE.number - CODE.sign - (plus ? CODE.plus : 0);

/**
 * How far a gesture moves code sideways: its horizontal part when that leads (a trackpad's swipe down always brings a
 * little), else the wheel's with Shift held (a wheel that does not tilt); 0 for a gesture down or up.
 * @param {Point} delta the gesture's, in layout px
 * @param {boolean} sideways Shift is held
 */
export const sideDelta = (delta, sideways) => {
  if (Math.abs(delta.x) > Math.abs(delta.y)) return delta.x;
  return sideways ? delta.y : 0;
};

/**
 * The most a file's code scrolls sideways: as far as its longest line reaches past the room it shows in.
 * @param {number} longest the file's longest line, in characters
 * @param {number} room
 */
const mostShift = (longest, room) => Math.max(0, longest * CODE.glyph - room);

/**
 * How far a file's code is scrolled after a gesture moves it: the code follows the gesture, never before its start
 * nor past the end of its longest line.
 * @param {number} shift how far it was, in layout px
 * @param {number} moved the gesture's sideDelta
 * @param {number} longest the file's longest line, in characters
 * @param {number} room the width its code shows in
 */
export const sideScroll = (shift, moved, longest, room) =>
  Math.min(mostShift(longest, room), Math.max(0, shift - moved));

/**
 * How far a file's code is drawn scrolled: as it was left, pulled back when the view grew or its longest line shrank.
 * @param {number} shift as it was left
 * @param {number} longest the file's longest line, in characters
 * @param {number} room
 */
export const shownShift = (shift, longest, room) =>
  Math.min(shift, mostShift(longest, room));

/**
 * What a line draws of its code, scrolled: from the first character that shows, as many as CODE.visible, and how far
 * into that character the view starts.
 * @param {string} code
 * @param {number} shift how far it is scrolled, in layout px
 * @returns {CodeWindow}
 */
export const codeWindow = (code, shift) => {
  const start = Math.floor(shift / CODE.glyph);
  return {
    offset: shift - start * CODE.glyph,
    text: code.slice(start, start + CODE.visible),
  };
};

/**
 * @typedef {object} DiffFile
 * @property {string} path where it is now (where it was, for a deleted file)
 * @property {string} oldPath
 * @property {FileStatus} status
 * @property {number} adds
 * @property {number} dels
 * @property {Hunk[]} hunks
 * @property {boolean} binary
 * @property {boolean} gitlink a submodule's entry: what moved is the commit it points at, no file of the checkout
 */

// How much of a diff the lists of Changes and of a commit in the Git panel draw: v_virtual_list takes no more than
// 10000 rows' heights.
export const DIFF_LIMIT = Object.freeze({ bigFile: 1000, rows: 9000 });

/** The lines of a file's diff: those of its hunks. @param {DiffFile} file */
export const diffLines = (file) =>
  file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);

/** @param {DiffFile} file */
export const startsFolded = (file) => diffLines(file) > DIFF_LIMIT.bigFile;

/** What the note under a file folded for its size says. @param {DiffFile} file */
export const sizeNote = (file) =>
  `Folded for its size: ${diffLines(file)} lines`;

/**
 * What the last row of a list cut short says.
 * @param {number} left the rows left out
 * @param {string} what what to fold to see them
 */
export const moreNote = (left, what) =>
  `${left} more rows not shown: fold ${what} to see the rest`;

/**
 * A list's rows, as many as it takes: past DIFF_LIMIT.rows, the first ones and, last, a row that tells how many were
 * left out.
 * @template T
 * @param {T[]} rows
 * @param {(left: number) => T} more the last row, for how many were left out
 * @returns {T[]}
 */
export const capRows = (rows, more) =>
  rows.length <= DIFF_LIMIT.rows
    ? rows
    : [
        ...rows.slice(0, DIFF_LIMIT.rows - 1),
        more(rows.length - DIFF_LIMIT.rows + 1),
      ];

/**
 * @typedef {object} ParsedDiff
 * @property {DiffFile[]} files
 * @property {boolean} cut
 * @property {string[]} missing what the diff says it could not show (bin/forge-changes.sh), by path
 */

/**
 * A round, as bin/forge-round.sh keeps it.
 * @typedef {object} Round
 * @property {number} n
 * @property {string} base
 * @property {string} from
 * @property {string} head
 * @property {number} at
 * @property {RoundStatus} status
 * @property {string[]} viewed
 */

/**
 * @typedef {object} RoundComment
 * @property {string} id
 * @property {number} round the round it was made on
 * @property {string} path
 * @property {Side} side
 * @property {number} line
 * @property {string} text its line's text
 * @property {string} body
 * @property {boolean} resolved
 * @property {boolean} sent it went to the agent
 */

/**
 * A terminal's rounds, as bin/forge-round.sh show prints them.
 * @typedef {object} RoundsState
 * @property {string} terminal
 * @property {string} repo
 * @property {string} base
 * @property {Round[]} rounds
 * @property {RoundComment[]} comments
 */

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const CUT = "\\ forgerdr: cut at ";
const NOT_SHOWN = "\\ forgerdr: not shown: ";

/** A path on a ---/+++ or rename line, without its a/ or b/ and any quotes git put round it. @param {string} given */
const pathOf = (given) =>
  given
    // git ends a name that holds a space with a tab, after the quotes of one it quoted.
    .replace(/\t.*$/, "")
    .replace(/^"(.*)"$/, "$1")
    .replace(/^[ab]\//, "");

/** @returns {DiffFile} */
const newFile = () => ({
  adds: 0,
  binary: false,
  dels: 0,
  gitlink: false,
  hunks: [],
  oldPath: "",
  path: "",
  status: FILE_STATUS.modified,
});

// The mode git gives a submodule's entry, on its mode lines and at the end of its index line.
const GITLINK_MODE = "160000";

// What a line of a file's header says about it, by how the line starts.
/** @type {readonly [string, (file: DiffFile, rest: string) => DiffFile][]} */
const HEADER_LINES = Object.freeze([
  [
    "new file mode ",
    (file, rest) => ({
      ...file,
      gitlink: rest === GITLINK_MODE,
      status: FILE_STATUS.added,
    }),
  ],
  [
    "deleted file mode ",
    (file, rest) => ({
      ...file,
      gitlink: rest === GITLINK_MODE,
      status: FILE_STATUS.deleted,
    }),
  ],
  [
    "index ",
    (file, rest) => ({
      ...file,
      gitlink: file.gitlink || rest.endsWith(` ${GITLINK_MODE}`),
    }),
  ],
  [
    "rename from ",
    (file, rest) => ({
      ...file,
      oldPath: pathOf(rest),
      status: FILE_STATUS.renamed,
    }),
  ],
  [
    "rename to ",
    (file, rest) => ({
      ...file,
      path: pathOf(rest),
      status: FILE_STATUS.renamed,
    }),
  ],
  ["Binary files ", (file) => ({ ...file, binary: true })],
  [
    "--- ",
    (file, rest) =>
      rest === "/dev/null" ? file : { ...file, oldPath: pathOf(rest) },
  ],
  [
    "+++ ",
    (file, rest) =>
      rest === "/dev/null" ? file : { ...file, path: pathOf(rest) },
  ],
]);

/** @param {DiffFile} file */
const settled = (file) => ({
  ...file,
  oldPath: file.oldPath || file.path,
  path: file.path || file.oldPath,
});

/**
 * A unified diff as git prints it (bin/forge-round.sh diff), read into its files; cut when the bridge cut it short.
 * @param {string} text
 * @returns {ParsedDiff}
 */
export const parseDiff = (text) => {
  /** @type {DiffFile[]} */
  const files = [];
  /** @type {DiffFile | null} */
  let file = null;
  /** @type {Hunk | null} */
  let hunk = null;
  let old = 0;
  let now = 0;
  let cut = false;
  /** @type {string[]} */
  const missing = [];
  const close = () => {
    if (file !== null) files.push(settled(file));
  };
  for (const line of text.split("\n")) {
    if (line.startsWith(CUT)) {
      cut = true;
    } else if (line.startsWith(NOT_SHOWN)) {
      missing.push(line.slice(NOT_SHOWN.length));
    } else if (line.startsWith("diff --git ")) {
      close();
      const names = /^diff --git (?:"?a\/)(.*?)"? (?:"?b\/)(.*?)"?$/.exec(line);
      file = {
        ...newFile(),
        oldPath: names?.[1] ?? "",
        path: names?.[2] ?? "",
      };
      hunk = null;
    } else if (file !== null && HUNK.test(line)) {
      const [, from, to] = HUNK.exec(line) ?? [];
      old = Number(from);
      now = Number(to);
      hunk = { header: line, lines: [] };
      file.hunks.push(hunk);
    } else if (file !== null && hunk === null) {
      const known = HEADER_LINES.find(([start]) => line.startsWith(start));
      if (known !== undefined)
        file = known[1](file, line.slice(known[0].length));
    } else if (file !== null && hunk !== null) {
      if (line.startsWith("+")) {
        hunk.lines.push({
          kind: LINE_KIND.add,
          new: now,
          old: null,
          text: line.slice(1),
        });
        now += 1;
        file.adds += 1;
      } else if (line.startsWith("-")) {
        hunk.lines.push({
          kind: LINE_KIND.del,
          new: null,
          old,
          text: line.slice(1),
        });
        old += 1;
        file.dels += 1;
      } else if (line.startsWith(" ")) {
        hunk.lines.push({
          kind: LINE_KIND.ctx,
          new: now,
          old,
          text: line.slice(1),
        });
        old += 1;
        now += 1;
      }
    }
  }
  close();
  return { cut, files, missing };
};

/**
 * Where a comment sits: its file, its side and its line.
 * @param {string} path
 * @param {Side} side
 * @param {number} line
 */
export const placeKey = (path, side, line) => `${path}:${side}:${line}`;

/**
 * The number a diff line has on a side, or null when it is not on that side.
 * @param {DiffLine} line
 * @param {Side} side
 */
const numberOn = (line, side) => (side === SIDE.new ? line.new : line.old);

/**
 * What puts a comment on a line of a diff: its file, its side, its line and that line's text. A round's comment, and
 * one of the Changes panel (changes.js).
 * @typedef {Pick<RoundComment, "path" | "side" | "line" | "text">} LineComment
 */

/**
 * @template {LineComment} [T=RoundComment]
 * @typedef {object} Anchored
 * @property {Map<string, T[]>} placed by placeKey, in the order they were made
 * @property {T[]} outdated on a line this diff removes
 * @property {T[]} elsewhere on a file or a line this diff does not show
 */

/**
 * The comments put on the lines of a diff: on the line of the same side with the same text, the nearest to where it
 * was made; outdated when the diff removes that line; elsewhere when the diff does not show its file or its line.
 * @template {LineComment} T
 * @param {DiffFile[]} files
 * @param {T[]} comments
 * @returns {Anchored<T>}
 */
export const anchorComments = (files, comments) => {
  /** @type {Map<string, T[]>} */
  const placed = new Map();
  /** @type {T[]} */
  const outdated = [];
  /** @type {T[]} */
  const elsewhere = [];
  for (const comment of comments) {
    const file = files.find(
      (one) => one.path === comment.path || one.oldPath === comment.path,
    );
    if (file === undefined) {
      elsewhere.push(comment);
      continue;
    }
    const same = file.hunks
      .flatMap((hunk) => hunk.lines)
      .filter((line) => line.text === comment.text);
    const numbers = same
      .map((line) => numberOn(line, comment.side))
      .filter((number) => number !== null);
    if (numbers.length === 0) {
      // Gone only when this diff removes its line; a line it does not touch is still there, outside the diff.
      (same.some((line) => line.kind === LINE_KIND.del)
        ? outdated
        : elsewhere
      ).push(comment);
      continue;
    }
    const nearest = numbers.reduce((best, number) =>
      Math.abs(number - comment.line) < Math.abs(best - comment.line)
        ? number
        : best,
    );
    const key = placeKey(file.path, comment.side, nearest);
    placed.set(key, [...(placed.get(key) ?? []), comment]);
  }
  return { elsewhere, outdated, placed };
};

// Control characters (C0, DEL, C1), but the line break and the tab: typed into a terminal, they could leave the paste
// or act as keys.
const CONTROL = Object.freeze({
  c0: 0x20,
  c1: 0x9f,
  del: 0x7f,
  kept: new Set(["\n", "\t"]),
});

/** @param {string} char */
export const isControl = (char) => {
  const code = char.codePointAt(0) ?? 0;
  return (
    !CONTROL.kept.has(char) &&
    (code < CONTROL.c0 || (code >= CONTROL.del && code <= CONTROL.c1))
  );
};

/** A text with nothing that could act as a key once typed into a terminal. @param {string} text */
export const printable = (text) =>
  [...text].filter((char) => !isControl(char)).join("");

// Characters that show as nothing, or change the order the ones around them show in (zero width, bidi), and the line
// separators that are no line break of ours.
const UNSEEN = /[\p{Cf}\u2028\u2029]/gu;

/**
 * A text that is not the human's own (a file's path, a line of code), as it goes into a prompt: printable, and with
 * nothing that would make it read otherwise there than it showed here.
 * @param {string} text
 */
export const plain = (text) => printable(text).replace(UNSEEN, "");

/**
 * Whether feedback may be typed into a terminal: an agent runs in front there and does not wait in a dialog, where a
 * paste and Enter would answer it; never a shell, which would run the prompt.
 * @param {Pick<PaneInfo, "program" | "status"> | undefined} pane
 */
export const sendableTo = (pane) =>
  pane !== undefined &&
  programKind(pane.program) === PROGRAM_KIND.agent &&
  pane.status !== "blocked";

/**
 * The prompt that sends comments back to the agent that made the round: each comment's file and line, the code it is
 * on and what the human says, numbered, for the agent to answer each.
 * @param {number} round
 * @param {RoundComment[]} comments
 */
export const feedbackOf = (round, comments) => {
  const one = comments.length === 1;
  const head = `Review of round ${round}: ${comments.length} ${one ? "comment" : "comments"} on your changes. ${
    one
      ? "Address it, then reply in a line."
      : "Address each one, then reply to each in a line."
  }`;
  const items = comments.map((comment, index) =>
    [
      `${index + 1}. ${plain(comment.path)}:${comment.line}${comment.side === SIDE.old ? " (a removed line)" : ""}`,
      `   > ${plain(comment.text).trim()}`,
      ...printable(comment.body)
        .trim()
        .split("\n")
        .map((line) => `   ${line}`),
    ].join("\n"),
  );
  return [head, ...items].join("\n\n");
};

/**
 * @template {LineComment} [T=RoundComment]
 * @typedef {object} RowsView
 * @property {Set<string>} collapsed the files folded, by path
 * @property {Map<string, T[]>} placed
 * @property {T[]} outdated
 * @property {{ path: string, side: Side, line: number } | null} composing the line a comment is being written on
 */

/**
 * @template {LineComment} [T=RoundComment]
 * @typedef {{ key: string, file: DiffFile } & (
 *   { kind: "file" } | { kind: "hunk", header: string, hunk: Hunk } | { kind: "line", line: DiffLine, hunk: Hunk }
 *   | { kind: "comments", side: Side, number: number, comments: T[] }
 *   | { kind: "compose", side: Side, number: number } | { kind: "outdated", comments: T[] })} DiffRow
 */

/**
 * The side and number a comment on a diff line takes: the new side unless the line was removed.
 * @param {DiffLine} line
 * @returns {{ side: Side, number: number }}
 */
export const lineSpot = (line) =>
  line.kind === LINE_KIND.del
    ? { number: line.old ?? 0, side: SIDE.old }
    : { number: line.new ?? 0, side: SIDE.new };

/**
 * The rows the round's view draws, one after the other: a header per file, then, unless the file is folded, its
 * outdated comments, and each hunk's header and lines, with the comments placed on a line, and the field to write one,
 * right under it.
 * @template {LineComment} T
 * @param {DiffFile[]} files
 * @param {RowsView<T>} view
 * @returns {DiffRow<T>[]}
 */
export const diffRows = (files, view) =>
  files.flatMap((file) => {
    /** @type {DiffRow<T>[]} */
    const rows = [{ file, key: `file:${file.path}`, kind: "file" }];
    if (view.collapsed.has(file.path) || file.binary) return rows;
    const outdated = view.outdated.filter(
      (comment) => comment.path === file.path,
    );
    if (outdated.length > 0)
      rows.push({
        comments: outdated,
        file,
        key: `outdated:${file.path}`,
        kind: "outdated",
      });
    for (const hunk of file.hunks) {
      rows.push({
        file,
        header: hunk.header,
        hunk,
        key: `hunk:${file.path}:${hunk.header}`,
        kind: "hunk",
      });
      for (const line of hunk.lines) {
        rows.push({
          file,
          hunk,
          key: `line:${file.path}:${line.old ?? ""}:${line.new ?? ""}`,
          kind: "line",
          line,
        });
        const spots = [
          lineSpot(line),
          ...(line.kind === LINE_KIND.ctx
            ? [{ number: line.old ?? 0, side: SIDE.old }]
            : []),
        ];
        for (const { side, number } of spots) {
          const key = placeKey(file.path, side, number);
          const comments = view.placed.get(key);
          if (comments !== undefined)
            rows.push({
              comments,
              file,
              key: `comments:${key}`,
              kind: "comments",
              number,
              side,
            });
        }
        const spot = lineSpot(line);
        const { composing } = view;
        if (
          composing !== null &&
          composing.path === file.path &&
          composing.side === spot.side &&
          composing.line === spot.number
        )
          rows.push({
            file,
            key: `compose:${placeKey(file.path, spot.side, spot.number)}`,
            kind: "compose",
            number: spot.number,
            side: spot.side,
          });
      }
    }
    return rows;
  });
