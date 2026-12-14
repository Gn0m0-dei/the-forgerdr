// The Changes panel: what the shown forge holds uncommitted, checkout by checkout (bin/forge-changes.sh), the comments
// the human writes on its lines, which stay until they are sent, the AI sessions of the forge they can go to, and the
// one prompt that takes them all there: each comment's file by its whole path, its line, its code and what the human
// says. Nothing reads meaning into a comment: it is the human's own words for the session that gets them. And what a
// right click throws away, a file's changes or one hunk, the lines chosen in a file and what the question before it
// says.
// Pure: Node tests it (test/herdr-changes.test.mjs).
import { forgeTree, groupForges } from "./forges.js";
import { FORGE_LABEL, parentOf } from "./lanes.js";
import {
  anchorComments,
  CODE,
  capPieces,
  diffPieces,
  FILE_STATUS,
  fileId,
  LINE_KIND,
  madePiece,
  moreNote,
  parseDiff,
  plain,
  printable,
  SIDE,
  sizeNote,
  startsFolded,
} from "./round.js";
import { paneLabel } from "./sessions.js";
import { AT_WORK } from "./worktrees.js";

/** @typedef {import("herdr").AgentInfo} AgentInfo */
/** @typedef {import("herdr").Status} Status */
/** @typedef {import("herdr").SpaceInfo} SpaceInfo */
/** @typedef {import("./forges.js").Folder} Folder */
/** @typedef {import("./forges.js").PlaceGit} PlaceGit */
/** @typedef {import("./lanes.js").LaneTerminal} LaneTerminal */
/** @typedef {import("./log.js").ReportError} ReportError */
/** @typedef {import("./round.js").Side} Side */

/**
 * A submodule that holds changes, as bin/forge-changes.sh tree lists it.
 * @typedef {{ name: string, top: string, files: number }} TreeSubmodule
 */

/**
 * A checkout of a repository: its main one or a worktree.
 * @typedef {object} TreeWorktree
 * @property {string} top its folder
 * @property {string} branch
 * @property {boolean} main
 * @property {number} files how many it changed, its submodules' apart
 * @property {TreeSubmodule[]} submodules
 */

/** @typedef {{ repo: string, name: string, worktrees: TreeWorktree[] }} TreeRepo */

/**
 * What a comment is made on: a line of a file of a checkout, and that line's text.
 * @typedef {object} CommentDraft
 * @property {string} forge the forge it was written in: it shows there, and goes to a session of it
 * @property {string} top the checkout's folder
 * @property {string} [sub] in a submodule, its path in its superproject: the end of `top`, which the repository names
 * @property {string} path the file's, in its checkout
 * @property {Side} side
 * @property {number} line
 * @property {string} text its line's text
 * @property {string} body what the human says
 */

/** @typedef {CommentDraft & { id: string }} ChangeComment */

const VERSION = 1;

/** @param {unknown} value @returns {value is ChangeComment} */
const isComment = (value) => {
  if (value === null || typeof value !== "object") return false;
  const { id, forge, top, sub, path, side, line, text, body } =
    /** @type {Record<string, unknown>} */ (value);
  return (
    (sub === undefined || typeof sub === "string") &&
    [id, forge, top, path, text, body].every(
      (field) => typeof field === "string",
    ) &&
    (side === SIDE.new || side === SIDE.old) &&
    typeof line === "number"
  );
};

/**
 * The comments kept in their file; none when there is no file or it cannot be read as one.
 * @param {string | null} text
 * @returns {ChangeComment[]}
 */
export const parseComments = (text) => {
  if (text === null) return [];
  try {
    const kept = JSON.parse(text);
    return kept?.v === VERSION && Array.isArray(kept.comments)
      ? kept.comments.filter(isComment)
      : [];
  } catch {
    return [];
  }
};

/** @param {ChangeComment[]} comments */
export const serializeComments = (comments) =>
  JSON.stringify({ comments, v: VERSION });

/**
 * @param {ChangeComment[]} comments
 * @param {CommentDraft} draft
 * @param {string} id one no comment ever had: a comment sent is told by its id, and a reused one would go with it
 * @returns {ChangeComment[]}
 */
export const withComment = (comments, draft, id) => [
  ...comments,
  { ...draft, id },
];

/**
 * @param {ChangeComment[]} comments
 * @param {string} id
 * @param {string} body what it says now
 */
export const withBody = (comments, id, body) =>
  comments.map((comment) =>
    comment.id === id ? { ...comment, body } : comment,
  );

/**
 * The comments written in a forge.
 * @param {ChangeComment[]} comments
 * @param {string} forge its key
 */
export const commentsIn = (comments, forge) =>
  comments.filter((comment) => comment.forge === forge);

/**
 * @param {ChangeComment[]} comments
 * @param {string[]} ids the ones discarded, or sent
 */
export const withoutComments = (comments, ids) =>
  comments.filter((comment) => !ids.includes(comment.id));

/**
 * The comments left once some were sent: one sent as it stands is gone; one whose words changed while the others went
 * stays, to be sent again as it reads now.
 * @param {ChangeComment[]} comments
 * @param {ChangeComment[]} sent as they were sent
 */
export const withoutSent = (comments, sent) =>
  comments.filter(
    (comment) =>
      !sent.some((one) => one.id === comment.id && one.body === comment.body),
  );

// How much of a line or of a file's path a comment quotes: about what the panel shows of one. The session has the
// checkout to read the rest, as code; quoted here it would arrive as the human's own words, past what they saw.
const QUOTE_MAX = 200;

/** A line of code or a file's path as a comment quotes it: whole when it fits, else its start. @param {string} text */
const quoteOf = (text) => {
  const line = [...plain(text).trim()];
  return line.length <= QUOTE_MAX
    ? line.join("")
    : `${line.slice(0, QUOTE_MAX).join("").replace(/\s+/g, " ").trimEnd()} …`;
};

/**
 * A comment's file by its whole path, as its prompt names it: the checkout's folder, which is the user's, whole; what
 * the repository names of it (a submodule's path, the file's) as the panel shows it.
 * @param {Pick<ChangeComment, "top" | "sub" | "path">} comment
 */
const whereOf = ({ top, sub = "", path }) => {
  const within = sub !== "" && top.endsWith(`/${sub}`);
  const root = within ? top.slice(0, -sub.length - 1) : top;
  return [plain(root), ...(within ? [quoteOf(sub)] : []), quoteOf(path)].join(
    "/",
  );
};

/**
 * The prompt that takes every comment to a session at once, so one that depends on another arrives with it.
 * @param {ChangeComment[]} comments
 */
export const changesPrompt = (comments) => {
  const one = comments.length === 1;
  const head = `Review of the uncommitted changes: ${comments.length} ${
    one
      ? "comment from the human. Address it."
      : "comments from the human. Read them all before you start, since one may depend on another, then address each."
  } Where you disagree or need a decision, say so here.`;
  const items = comments.map((comment, index) =>
    [
      `${index + 1}. ${whereOf(comment)}:${comment.line}${comment.side === SIDE.old ? " (a removed line)" : ""}`,
      `   > ${quoteOf(comment.text)}`,
      ...printable(comment.body)
        .trim()
        .split("\n")
        .map((line) => `   ${line}`),
    ].join("\n"),
  );
  return [head, ...items].join("\n\n");
};

/**
 * A checkout the panel folds: a repository's main one, a worktree, or a submodule that holds changes.
 * @typedef {object} Checkout
 * @property {string} repo its repository's name
 * @property {string} top
 * @property {string} label its branch; a submodule's path
 * @property {number} files
 * @property {boolean} main
 * @property {boolean} submodule
 */

/**
 * @param {TreeRepo[]} tree
 * @returns {Checkout[]} repository by repository, each submodule right under its checkout
 */
export const checkoutsOf = (tree) =>
  tree.flatMap(({ name, worktrees }) =>
    worktrees.flatMap((worktree) => [
      {
        files: worktree.files,
        label: worktree.branch,
        main: worktree.main,
        repo: name,
        submodule: false,
        top: worktree.top,
      },
      ...worktree.submodules.map((submodule) => ({
        files: submodule.files,
        label: submodule.name,
        main: false,
        repo: name,
        submodule: true,
        top: submodule.top,
      })),
    ]),
  );

// A path git keeps for itself: what a fetch, a gc or another panel writes there changes no file of the checkout. What a
// checkout stands on does: its index and its HEAD (a worktree's are in its repository's .git/worktrees/<name>), and its
// branches, which a commit or a reset moves.
const GIT_INSIDE = /\/\.git\/./;
const GIT_STANDS_ON =
  /\/\.git\/((worktrees\/[^/]+\/)?(index|HEAD)$|refs\/heads\/)/;

/**
 * Whether a batch of changes the app's watch reported is all git's own bookkeeping, what the checkouts stand on aside:
 * nothing to read again for. An empty batch, or one naming the folder itself, means everything may have changed.
 * @param {string[]} paths
 */
export const gitOnly = (paths) =>
  paths.length > 0 &&
  paths.every((path) => GIT_INSIDE.test(path) && !GIT_STANDS_ON.test(path));

/**
 * The deepest of some checkouts that holds a folder, itself included; none when none does.
 * @param {string[]} tops the checkouts, by folder
 * @param {string} folder
 * @returns {string | null}
 */
export const deepestHolder = (tops, folder) =>
  tops
    .filter((top) => folder === top || folder.startsWith(`${top}/`))
    .toSorted((a, b) => b.length - a.length)
    .at(0) ?? null;

/**
 * The checkout that shows unfolded when the panel opens: the one the shown space works in, the deepest; none outside
 * every checkout.
 * @param {TreeRepo[]} tree
 * @param {string} folder where the shown space works
 * @returns {string | null}
 */
export const openAtFirst = (tree, folder) =>
  deepestHolder(
    checkoutsOf(tree).map(({ top }) => top),
    folder,
  );

/**
 * A checkout's diff as the panel holds it: read at a forge's read, or why it could not be.
 * @typedef {{ at: number, diff: ParsedDiff | null, error: string }} Loaded
 */

/**
 * The checkouts whose diff the panel reads: the unfolded ones with no read of the forge's read at `at`.
 * @param {string[]} tops the forge's checkouts, by folder
 * @param {ReadonlySet<string>} openTops the checkouts unfolded
 * @param {ReadonlyMap<string, Loaded>} loaded the diffs read, by checkout folder
 * @param {number} at the forge's read now
 * @returns {string[]} in the order of `tops`
 */
export const checkoutsToRead = (tops, openTops, loaded, at) =>
  tops.filter((top) => openTops.has(top) && loaded.get(top)?.at !== at);

/**
 * A round of the panel's diff loader: the forge's read it reads against, and the forge's checkouts, by folder.
 * @typedef {{ at: number, tops: string[] }} Round
 */

/**
 * What the diff loader works with: the panel gives it whatever reaches the app, git or the list.
 * @typedef {object} LoaderParts
 * @property {Map<string, Loaded>} loaded the diffs read, by checkout folder
 * @property {() => Round} readForge the forge's read and checkouts now
 * @property {(tops: string[], at: number) => string[]} toRead the checkouts to read, as the panel stands now
 * @property {(top: string) => Promise<string>} readDiff a checkout's diff, as git prints it
 * @property {() => void} remake makes the list again, with what was read
 * @property {ReportError} report
 * @property {() => Promise<void>} rest lets the app draw and take input: the loader task's sleep, which throws once the
 *   copy closes
 */

/**
 * Starts a round of the loader; the diffs of the checkouts the forge no longer lists go. A throw is a fault of the
 * panel's own: logged, and no round starts.
 * @param {Pick<LoaderParts, "loaded" | "readForge" | "report">} parts
 * @returns {Round | null}
 */
export const startRound = ({ loaded, readForge, report }) => {
  try {
    const round = readForge();
    for (const top of loaded.keys())
      if (!round.tops.includes(top)) loaded.delete(top);
    return round;
  } catch (error) {
    report("changes: the loader", error);
    return null;
  }
};

/**
 * Reads the round's next checkout, asked again after every read: the human folds, unfolds and hides the panel
 * meanwhile. A diff git cannot give is kept as why, for its checkout to tell; any other throw is a fault of the panel's
 * own: logged, it ends the round. The app draws and takes input between the diff's parse and the list's remake: at the
 * bridge's cap, each takes a good part of what herdr lets a call run.
 * @param {Round} round
 * @param {LoaderParts} parts
 * @returns {Promise<boolean>} whether it read one
 */
export const readNext = async (
  { at, tops },
  { loaded, readDiff, remake, report, rest, toRead },
) => {
  try {
    const top = toRead(tops, at).at(0);
    if (top === undefined) return false;
    try {
      loaded.set(top, { at, diff: parseDiff(await readDiff(top)), error: "" });
    } catch (error) {
      loaded.set(top, { at, diff: null, error: String(error) });
      report("changes: a diff could not be read", error);
    }
  } catch (error) {
    report("changes: the loader", error);
    return false;
  }
  // The read is kept before the wait, so what comes meanwhile is newer than it. Out of the tries: the wait throws once
  // the copy closes, which ends the loader's task.
  await rest();
  try {
    remake();
    return true;
  } catch (error) {
    report("changes: the loader", error);
    return false;
  }
};

/**
 * What the Changes button tells without the panel: the files the forge changed, and the comments not sent yet.
 * @typedef {{ files: number, comments: number }} ChangesSummary
 */

/**
 * @param {TreeRepo[]} tree
 * @param {ChangeComment[]} comments
 * @returns {ChangesSummary}
 */
export const summaryOf = (tree, comments) => ({
  comments: comments.length,
  files: checkoutsOf(tree).reduce((sum, { files }) => sum + files, 0),
});

/**
 * The comments on a checkout the forge no longer lists (a worktree removed since): kept, shown apart and sent with the
 * forge's others.
 * @param {TreeRepo[]} tree
 * @param {ChangeComment[]} comments the forge's
 */
export const strayComments = (tree, comments) => {
  const tops = new Set(checkoutsOf(tree).map(({ top }) => top));
  return comments.filter((comment) => !tops.has(comment.top));
};

export const SESSION_KIND = Object.freeze({
  review: "review",
  security: "security",
  session: "session",
  subagent: "subagent",
});

/** @typedef {typeof SESSION_KIND[keyof typeof SESSION_KIND]} SessionKind */

/**
 * An AI session the comments can go to.
 * @typedef {object} SessionOption
 * @property {string} terminal
 * @property {string} title what it calls itself
 * @property {string} where its repository and branch; its space's name outside git
 * @property {Status} status
 * @property {SessionKind} kind
 * @property {boolean} sendable not while it waits on the human: what is typed there would answer its question
 */

// The view a parked session answers to, as its label says (lanes.js FORGE_LABEL.review).
const SECURITY_VIEW = "security";

/** @param {LaneTerminal | undefined} terminal @returns {SessionKind} */
const kindOf = (terminal) => {
  const view = terminal?.labels?.[FORGE_LABEL.review] ?? "";
  if (view === SECURITY_VIEW) return SESSION_KIND.security;
  if (view !== "") return SESSION_KIND.review;
  return terminal !== undefined && parentOf(terminal) !== null
    ? SESSION_KIND.subagent
    : SESSION_KIND.session;
};

/** @param {string} path the last name of a folder's path */
export const baseName = (path) => path.slice(path.lastIndexOf("/") + 1);

/**
 * The AI sessions open in a forge, in the app's order.
 * @param {Pick<AgentInfo, "address" | "program" | "space" | "space_name" | "status" | "title">[]} agents herdr's, the
 *   parked review and security sessions among them (readAgents)
 * @param {LaneTerminal[]} terminals
 * @param {string[]} spaces the forge's, by id
 * @param {Record<string, Pick<PlaceGit, "top" | "branch"> | null>} places what git says of each space, by id
 * @returns {SessionOption[]}
 */
export const sessionOptions = (agents, terminals, spaces, places) =>
  agents
    .filter((agent) => spaces.includes(agent.space))
    .map((agent) => {
      const place = places[agent.space] ?? null;
      return {
        kind: kindOf(terminals.find((one) => one.address === agent.address)),
        sendable: agent.status !== "blocked",
        status: agent.status,
        terminal: agent.address,
        title: paneLabel({
          program: agent.program,
          terminal: agent.address,
          title: agent.title,
        }),
        where:
          place === null
            ? agent.space_name
            : `${baseName(place.top)} · ${place.branch}`,
      };
    });

/** Lower case, without accents. @param {string} text */
const folded = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Whether a text holds every word of a search, accents and case aside; an empty search is held by any.
 * @param {string} text
 * @param {string} query
 */
export const holdsWords = (text, query) => {
  const told = folded(text);
  return folded(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => told.includes(word));
};

/**
 * The sessions a search keeps: the ones that hold every word of it, in their title, their place or their kind.
 * @param {SessionOption[]} options
 * @param {string} query
 */
export const matchSessions = (options, query) =>
  options.filter((option) =>
    holdsWords(`${option.title} ${option.where} ${option.kind}`, query),
  );

/**
 * The forge the panel shows: the shown space's.
 * @typedef {object} ShownForge
 * @property {string} key
 * @property {boolean} local on this machine: forgerdr's scripts read no other
 * @property {string[]} repos its repositories, by their main checkout's folder; none on another machine
 * @property {string} shown the shown space's id
 * @property {string[]} spaces its spaces, by id
 */

/**
 * @param {SpaceInfo[]} spaces
 * @param {Record<string, PlaceGit | null>} git by space id
 * @param {Record<string, Folder>} folders by space id
 * @returns {ShownForge | null} null with no space shown
 */
export const shownForge = (spaces, git, folders) => {
  const shown = spaces.find((space) => space.active);
  const forge =
    shown === undefined
      ? undefined
      : groupForges(spaces, git, folders).find((one) =>
          one.spaces.includes(shown),
        );
  if (shown === undefined || forge === undefined) return null;
  const local = shown.machine === null;
  return {
    key: forge.key,
    local,
    repos: local
      ? forgeTree(forge, git, folders).repos.map((repo) => repo.path)
      : [],
    shown: shown.id,
    spaces: forge.spaces.map((space) => space.id),
  };
};

/** @typedef {import("./round.js").DiffFile} DiffFile */
/** @typedef {import("./round.js").DiffLine} DiffLine */
/** @typedef {import("./round.js").FileStatus} FileStatus */
/** @typedef {import("./round.js").Hunk} Hunk */
/** @typedef {import("./round.js").ParsedDiff} ParsedDiff */
/** @template R @typedef {import("./round.js").ListPiece<R>} ListPiece */
/** @typedef {import("./highlight.js").HunkSpot} HunkSpot */
/**
 * @template {import("./round.js").LineComment} T
 * @template R
 * @typedef {import("./round.js").RowMaker<T, R>} RowMaker
 */
/** @typedef {import("./git-panel.js").FailureLine} FailureLine */
/** @typedef {import("./git-panel.js").FailureText} FailureText */
/** @typedef {import("./ide.js").IdeOn} IdeOn */

/**
 * A changed line of a hunk, by its place in it.
 * @typedef {{ hunk: Hunk, at: number }} HunkLine
 */

// What a discard throws away: all of a file's changes, one hunk of them, or lines chosen in it.
export const DISCARD_KIND = Object.freeze({
  file: "file",
  hunk: "hunk",
  lines: "lines",
});

/** @typedef {typeof DISCARD_KIND[keyof typeof DISCARD_KIND]} DiscardKind */

/**
 * What a discard of each kind holds besides its file: a hunk's, the hunk; lines', the lines, in the file's order.
 * @typedef {{ file: Record<never, never>, hunk: { hunk: Hunk }, lines: { lines: HunkLine[] } }} DiscardParts
 */

/**
 * What a right click on a row of a checkout's diff, or a line's discard button, throws away, in the file's checkout:
 * a submodule's own for a file in it.
 * @template {DiscardKind} [K=DiscardKind]
 * @typedef {{ [P in K]: { kind: P, top: string, file: DiffFile } & DiscardParts[P] }[K]} Discard
 */

/**
 * What a table says or does for each kind of discard.
 * @template R
 * @typedef {{ [K in DiscardKind]: (discard: Discard<K>) => R }} ByDiscard
 */

/**
 * What a table says or does for a discard, by its kind.
 * @template {DiscardKind} K
 * @template R
 * @param {ByDiscard<R>} table
 * @param {Discard<K>} discard
 * @returns {R}
 */
export const byDiscard = (table, discard) => table[discard.kind](discard);

// The rows' heights in pixels: the list draws only the rows on screen, so it is told every row's height.
export const ROW_HEIGHT = Object.freeze({
  checkout: 28,
  // A comment: its head and its padding, then each line of its words.
  comment: 50,
  commentLine: 18,
  file: 40,
  hunk: 22,
  line: 20,
  note: 26,
  repo: 30,
  // The field a comment is written in, under its line: a few lines of words, and what frames them.
  writing: 116,
});

/**
 * A row of the panel's one list. A file's, a hunk's and a line's carry what a right click on them throws away, none
 * when they offer nothing (discardOf); a line's, its hunk, which its syntax colours are read with (highlight.js).
 * @typedef {{ key: string, height: number } & (
 *   { kind: "repo", name: string, files: number, open: boolean }
 *   | { kind: "checkout", checkout: Checkout, comments: number, open: boolean }
 *   | { kind: "note", words: string, failed: boolean }
 *   | { kind: "file", top: string, file: DiffFile, comments: number, open: boolean, discard: Discard | null }
 *   | { kind: "hunk", header: string, discard: Discard | null }
 *   | { kind: "line", top: string, path: string, line: DiffLine, hunk: Hunk, at: number, discard: Discard | null }
 *   | { kind: "comment", comment: ChangeComment, outdated: boolean, away: boolean }
 *   | { kind: "writing", id: string | null })} PanelRow
 */

/**
 * What the panel shows, as the human left it.
 * @typedef {object} PanelView
 * @property {TreeRepo[]} tree
 * @property {Set<string>} shutRepos the repositories folded, by name
 * @property {Set<string>} openTops the checkouts unfolded, by folder
 * @property {Map<string, Loaded>} loaded the diffs read, by checkout folder
 * @property {Map<string, boolean>} folds the files folded (true) or unfolded by hand, by fileKey; a file not there is
 *   open unless it starts folded for its size
 * @property {ChangeComment[]} comments
 * @property {Omit<CommentDraft, "body"> | null} composing the line a new comment is being written on
 * @property {string | null} editing the comment whose words are being changed, by id: the field takes its place
 * @property {number} columns how many characters of a comment fit on a line
 */

/** @param {string} top a checkout's folder @param {string} path a file's, in it */
export const fileKey = (top, path) => `${top}\n${path}`;

/**
 * A comment's row; the field its words are changed in, while they are.
 * @param {ChangeComment} comment
 * @param {Pick<PanelView, "columns" | "editing">} view
 * @param {{ outdated?: boolean, away?: boolean }} [how] away from its line: its file is told with it
 * @returns {PanelRow}
 */
const commentRow = (
  comment,
  { columns, editing },
  { outdated = false, away = false } = {},
) =>
  comment.id === editing
    ? {
        height: ROW_HEIGHT.writing,
        id: comment.id,
        key: `writing:${comment.id}`,
        kind: "writing",
      }
    : {
        away,
        comment,
        height:
          ROW_HEIGHT.comment +
          ROW_HEIGHT.commentLine *
            comment.body
              .split("\n")
              .reduce(
                (lines, line) =>
                  lines +
                  Math.max(1, Math.ceil(line.length / Math.max(1, columns))),
                0,
              ),
        key: `comment:${comment.id}`,
        kind: "comment",
        outdated,
      };

/**
 * Whether a file of a checkout is folded: as the human left it, else as it starts (round.js startsFolded).
 * @param {PanelView["folds"]} folds
 * @param {string} top
 * @param {DiffFile} file
 */
const isFolded = (folds, top, file) =>
  folds.get(fileKey(top, file.path)) ?? startsFolded(file);

/** @param {string} key @param {string} words @param {boolean} [failed] @returns {PanelRow} */
const noteRow = (key, words, failed = false) => ({
  failed,
  height: ROW_HEIGHT.note,
  key: `note:${key}`,
  kind: "note",
  words,
});

/** @param {string} top @param {DiffFile} file @returns {Discard | null} */
const fileDiscard = (top, file) =>
  file.gitlink ? null : { file, kind: DISCARD_KIND.file, top };

/**
 * What a right click on a hunk's head or on one of its lines throws away: that hunk. Nothing for a submodule's entry,
 * nor for the last hunk of a diff its cap cut short, which may be cut too: forge-git.sh refuses a hunk it does not find
 * whole.
 * @param {string} top
 * @param {DiffFile} file
 * @param {Hunk} hunk
 * @param {Pick<ParsedDiff, "files" | "cut">} diff
 * @returns {Discard | null}
 */
const hunkDiscard = (top, file, hunk, { files, cut }) => {
  const cutShort = cut && file === files.at(-1) && hunk === file.hunks.at(-1);
  return file.gitlink || cutShort
    ? null
    : { file, hunk, kind: DISCARD_KIND.hunk, top };
};

/**
 * An unfolded checkout's rows, as pieces of the panel's list: its diff, file by file, with the comments under their
 * lines; the ones whose line the diff no longer shows first.
 * @param {Checkout} checkout
 * @param {PanelView} view
 * @returns {ListPiece<PanelRow>[]}
 */
const checkoutPieces = ({ top }, view) => {
  const read = view.loaded.get(top);
  if (read === undefined)
    return [madePiece([noteRow(top, "reading its changes…")])];
  if (read.diff === null) return [madePiece([noteRow(top, read.error, true)])];
  const { diff } = read;
  const { files, cut, missing } = diff;
  const mine = view.comments.filter((comment) => comment.top === top);
  const anchored = anchorComments(files, mine);
  /** @param {{ kind: string, key: string }} row */
  const keyOf = (row) => `${row.kind}:${top}:${row.key}`;
  /** @type {RowMaker<ChangeComment, PanelRow>} */
  const make = {
    // A hunk whose lines the list's cap cuts offers no discard: it would throw away lines the list never showed.
    hunk: (row, capped) => ({
      discard: capped ? null : hunkDiscard(top, row.file, row.hunk, diff),
      header: row.header,
      height: ROW_HEIGHT.hunk,
      key: keyOf(row),
      kind: "hunk",
    }),
    line: (row, capped) => ({
      at: row.at,
      discard: capped ? null : hunkDiscard(top, row.file, row.hunk, diff),
      height: ROW_HEIGHT.line,
      hunk: row.hunk,
      key: keyOf(row),
      kind: "line",
      line: row.line,
      path: row.file.path,
      top,
    }),
    other: (row) => {
      if (row.kind === "file")
        return [
          {
            comments: mine.filter((comment) => comment.path === row.file.path)
              .length,
            discard: fileDiscard(top, row.file),
            file: row.file,
            height: ROW_HEIGHT.file,
            key: keyOf(row),
            kind: "file",
            open: !isFolded(view.folds, top, row.file),
            top,
          },
          ...(!view.folds.has(fileKey(top, row.file.path)) &&
          startsFolded(row.file)
            ? [noteRow(`size:${top}:${fileId(row.file)}`, sizeNote(row.file))]
            : []),
        ];
      if (row.kind === "compose")
        return [
          {
            height: ROW_HEIGHT.writing,
            id: null,
            key: keyOf(row),
            kind: "writing",
          },
        ];
      return row.comments.map((comment) =>
        commentRow(comment, view, { outdated: row.kind === "outdated" }),
      );
    },
  };
  return [
    madePiece([
      ...anchored.elsewhere.map((comment) =>
        commentRow(comment, view, { away: true, outdated: true }),
      ),
      ...missing.map((path) =>
        noteRow(
          `missing:${top}:${path}`,
          `Not shown, it could not be read: ${path}`,
          true,
        ),
      ),
      ...(files.length === 0 && missing.length === 0
        ? [noteRow(top, "Nothing uncommitted here.")]
        : []),
    ]),
    ...diffPieces(
      files,
      {
        collapsed: new Set(
          files
            .filter((file) => isFolded(view.folds, top, file))
            .map((file) => file.path),
        ),
        composing: view.composing?.top === top ? view.composing : null,
        outdated: anchored.outdated,
        placed: anchored.placed,
      },
      make,
    ),
    madePiece(
      cut
        ? [
            noteRow(
              `cut:${top}`,
              "The diff is too long: it is cut short.",
              true,
            ),
          ]
        : [],
    ),
  ];
};

/**
 * The panel as one flat list, each row with its key and its height: the comments on checkouts the forge no longer
 * lists, then every repository, its checkouts while it is unfolded, and each unfolded checkout's diff; no more rows
 * than the list takes, and only those made (round.js capPieces).
 * @param {PanelView} view
 * @returns {PanelRow[]}
 */
export const panelRows = (view) => {
  const stray = strayComments(view.tree, view.comments);
  return capPieces(
    [
      madePiece(
        stray.length === 0
          ? []
          : [
              noteRow("stray", "ON A CHECKOUT THIS FORGE NO LONGER LISTS"),
              ...stray.map((comment) =>
                commentRow(comment, view, { away: true, outdated: true }),
              ),
            ],
      ),
      ...view.tree.flatMap(
        /** @returns {ListPiece<PanelRow>[]} */ (repo) => {
          const checkouts = checkoutsOf([repo]);
          const open = !view.shutRepos.has(repo.name);
          return [
            madePiece([
              {
                files: checkouts.reduce((sum, { files }) => sum + files, 0),
                height: ROW_HEIGHT.repo,
                key: `repo:${repo.repo}`,
                kind: "repo",
                name: repo.name,
                open,
              },
            ]),
            ...(open
              ? checkouts.flatMap(
                  /** @returns {ListPiece<PanelRow>[]} */ (checkout) => [
                    madePiece([
                      {
                        checkout,
                        comments: view.comments.filter(
                          (comment) => comment.top === checkout.top,
                        ).length,
                        height: ROW_HEIGHT.checkout,
                        key: `checkout:${checkout.top}`,
                        kind: "checkout",
                        open: view.openTops.has(checkout.top),
                      },
                    ]),
                    ...(view.openTops.has(checkout.top)
                      ? checkoutPieces(checkout, view)
                      : []),
                  ],
                )
              : []),
          ];
        },
      ),
    ],
    (left) => noteRow("more", moreNote(left, "files or checkouts")),
  );
};

// What a row offers at its right end, in pixels: a comment's ✕, in its head; a checkout's two tools, − last, after a
// little room; a file's IDE button, after its head's border and padding (kit/review.js fileHeader), centred in the head
// under the room above it; the buttons of the field a comment is written in (the ✕ that leaves it, Discard, Save), in
// its head. A head's tool is as tall as `tool`. And at a line's start, right after its +, its discard button (round.js
// CODE).
// A row of the list takes one click, so what was pressed is told by where the press landed.
export const ZONE = Object.freeze({
  cancel: 32,
  commentClose: 44,
  commentHead: 32,
  discard: 84,
  drop: CODE.drop,
  editorHead: 46,
  editorPad: 8,
  fileTop: 4,
  fold: 24,
  foldPad: 4,
  ide: 36,
  idePad: 13,
  save: 64,
  tool: 20,
});

export const ROW_PART = Object.freeze({
  body: "body",
  close: "close",
  discard: "discard",
  drop: "drop",
  fold: "fold",
  ide: "ide",
  numbers: "numbers",
  save: "save",
  unfold: "unfold",
});

/** @typedef {typeof ROW_PART[keyof typeof ROW_PART]} RowPart */

/**
 * Whether a file of a diff opens in the IDE, a text editor: a deleted one has nothing to open, a binary one no text, and
 * a submodule's entry is no file.
 * @param {DiffFile} file
 */
export const opensInIde = (file) =>
  file.status !== FILE_STATUS.deleted && !file.binary && !file.gitlink;

/**
 * The part of a row a press landed on: on a line, right after the + a comment starts with, its discard button, when its
 * lines can go (choosable), then its numbers, which choose lines.
 * @param {PanelRow} row
 * @param {number} fromEnd how far from the row's right end
 * @param {number} down how far from the row's top
 * @param {number} [fromStart] how far from the row's left end
 * @returns {RowPart}
 */
export const rowPart = (row, fromEnd, down, fromStart = -1) => {
  if (row.kind === "line") {
    const along = fromStart - CODE.plus;
    if (along >= 0 && along < ZONE.drop)
      return choosable(row) ? ROW_PART.drop : ROW_PART.body;
    const numbers = along - ZONE.drop;
    return numbers >= 0 && numbers < 2 * CODE.number
      ? ROW_PART.numbers
      : ROW_PART.body;
  }
  if (row.kind === "comment")
    return fromEnd >= 0 &&
      fromEnd < ZONE.commentClose &&
      down < ZONE.commentHead
      ? ROW_PART.close
      : ROW_PART.body;
  if (row.kind === "checkout") {
    const along = fromEnd - ZONE.foldPad;
    if (!row.open || along < 0 || along >= 2 * ZONE.fold) return ROW_PART.body;
    return along < ZONE.fold ? ROW_PART.fold : ROW_PART.unfold;
  }
  if (row.kind === "file") {
    const along = fromEnd - ZONE.idePad;
    const below =
      down - (ZONE.fileTop + (row.height - ZONE.fileTop - ZONE.tool) / 2);
    return opensInIde(row.file) &&
      along >= 0 &&
      along < ZONE.ide &&
      below >= 0 &&
      below < ZONE.tool
      ? ROW_PART.ide
      : ROW_PART.body;
  }
  if (row.kind === "writing") {
    const along = fromEnd - ZONE.editorPad;
    const kept = row.id === null ? 0 : ZONE.discard;
    if (along < 0 || down >= ZONE.editorHead) return ROW_PART.body;
    if (along < ZONE.cancel) return ROW_PART.close;
    if (along < ZONE.cancel + kept) return ROW_PART.discard;
    return along < ZONE.cancel + kept + ZONE.save
      ? ROW_PART.save
      : ROW_PART.body;
  }
  return ROW_PART.body;
};

/**
 * The hunks a row lists for colours, which keep theirs (highlight.js colourer): a folded file's, every one, so they
 * show again when it unfolds; a hunk's, on its first line's row. A hunk past the list's cap is not listed: it cannot
 * show, and a file of thousands of hunks would cost as much again as those shown.
 * @param {PanelRow} row
 * @returns {HunkSpot[]}
 */
export const listedSpots = (row) => {
  if (row.kind === "file")
    return row.open
      ? []
      : row.file.hunks.map((hunk) => ({
          hunk,
          path: row.file.path,
          scope: row.top,
        }));
  return row.kind === "line" && row.at === 0
    ? [{ hunk: row.hunk, path: row.path, scope: row.top }]
    : [];
};

/**
 * What a right click on a row throws away: a file's changes on its head, a hunk on its head or on any of its lines;
 * nothing on any other row.
 * @param {PanelRow} row
 * @returns {Discard | null}
 */
export const discardOf = (row) =>
  row.kind === "file" || row.kind === "hunk" || row.kind === "line"
    ? row.discard
    : null;

/** @type {Record<import("./round.js").LineKind, string>} */
const LINE_PREFIX = {
  [LINE_KIND.add]: "+",
  [LINE_KIND.ctx]: " ",
  [LINE_KIND.del]: "-",
};

/** A diff's line as a hunk file writes it: its space, - or +, then its text. @param {DiffLine} line */
export const diffLineText = (line) => `${LINE_PREFIX[line.kind]}${line.text}`;

/**
 * The hunk as bin/forge-git.sh discard-hunk takes it, the panel having shown it: its header line, then each line with
 * its space, - or +, each ending in a newline.
 * @param {Hunk} hunk
 */
export const hunkFile = ({ header, lines }) =>
  `${[header, ...lines.map(diffLineText)].join("\n")}\n`;

/** @typedef {Extract<PanelRow, { kind: "line" }>} LineRow */

/**
 * The lines chosen to discard, all in one file: as a list of files does, a press chooses one alone, Shift a range from
 * the anchor, the last line pressed without it, and the primary key takes one in or out; a plain press on a line's
 * code lets them go and moves the anchor there.
 * @typedef {object} LineChoice
 * @property {string} top
 * @property {string} path
 * @property {string} anchor the line a range starts from, by lineKey
 * @property {ReadonlySet<string>} keys the lines chosen, by lineKey
 * @property {string} seen the file's lines as they were shown, which a read must leave as they are (carryChoice)
 */

// How a press chooses lines: one alone, a range from the anchor, one in or out of those chosen, or none, the anchor
// moved to it.
export const LINE_PICK = Object.freeze({
  only: "only",
  range: "range",
  start: "start",
  toggle: "toggle",
});

/** @typedef {typeof LINE_PICK[keyof typeof LINE_PICK]} LinePick */

/**
 * A line of a hunk, by what names it across reads of its diff: its hunk's @@ line, its place in it and its text.
 * @param {Hunk} hunk
 * @param {number} at
 */
export const lineKey = (hunk, at) => {
  const line = hunk.lines[at];
  return `${hunk.header}\n${at}\n${line === undefined ? "" : diffLineText(line)}`;
};

/** @param {LineRow} row */
const keyOfRow = (row) => lineKey(row.hunk, row.at);

/**
 * Whether a line can be chosen to discard: a changed one, of a hunk that can go, in a file whose lines forge-git.sh
 * takes back (a deleted one it refuses).
 * @param {LineRow} row
 */
export const choosable = (row) =>
  row.line.kind !== LINE_KIND.ctx &&
  row.discard !== null &&
  row.discard.file.status !== FILE_STATUS.deleted;

/** @param {LineRow[]} rows the list's line rows @param {string} top @param {string} path */
const linesOf = (rows, top, path) =>
  rows.filter((row) => row.top === top && row.path === path);

/** @param {LineRow[]} rows a file's */
const seenOf = (rows) => rows.map(keyOfRow).join("\n\n");

/**
 * The lines chosen once a press chose one: alone, the range from the anchor to it, or in or out of those chosen. A
 * line of another file starts over there; a line that cannot go is never chosen, but a press on it moves the anchor.
 * @param {LineChoice | null} choice
 * @param {LineRow} row the line pressed
 * @param {LinePick} pick
 * @param {LineRow[]} rows the list's line rows
 * @returns {LineChoice}
 */
export const chooseLine = (choice, row, pick, rows) => {
  const file = linesOf(rows, row.top, row.path);
  const key = keyOfRow(row);
  const here =
    choice !== null && choice.top === row.top && choice.path === row.path
      ? choice
      : null;
  const made = (/** @type {Iterable<string>} */ keys, anchor = key) => ({
    anchor,
    keys: new Set(keys),
    path: row.path,
    seen: seenOf(file),
    top: row.top,
  });
  const from =
    here === null ? -1 : file.findIndex((one) => keyOfRow(one) === here.anchor);
  if (pick === LINE_PICK.range && here !== null && from !== -1) {
    const to = file.indexOf(row);
    return made(
      file
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .filter(choosable)
        .map(keyOfRow),
      here.anchor,
    );
  }
  if (pick === LINE_PICK.toggle && here !== null) {
    const keys = new Set(here.keys);
    if (keys.has(key)) keys.delete(key);
    else if (choosable(row)) keys.add(key);
    return made(keys);
  }
  return made(pick !== LINE_PICK.start && choosable(row) ? [key] : []);
};

/**
 * The lines chosen once the diff is read again: none once their file shows anything else.
 * @param {LineChoice | null} choice
 * @param {LineRow[]} rows the list's line rows
 * @returns {LineChoice | null}
 */
export const carryChoice = (choice, rows) =>
  choice !== null &&
  seenOf(linesOf(rows, choice.top, choice.path)) === choice.seen
    ? choice
    : null;

/** Whether a line is one of those chosen. @param {LineChoice | null} choice @param {LineRow} row */
export const isChosen = (choice, row) =>
  choice !== null &&
  choice.top === row.top &&
  choice.path === row.path &&
  choice.keys.has(keyOfRow(row));

/**
 * What a line's discard throws away: the lines chosen when it is one of them, else itself; nothing on a line that
 * cannot go.
 * @param {LineRow} row
 * @param {LineChoice | null} choice
 * @param {LineRow[]} rows the list's line rows
 * @returns {Discard<"lines"> | null}
 */
export const lineDiscard = (row, choice, rows) => {
  if (!choosable(row) || row.discard === null) return null;
  const taken = isChosen(choice, row)
    ? linesOf(rows, row.top, row.path).filter((one) => isChosen(choice, one))
    : [row];
  return {
    file: row.discard.file,
    kind: DISCARD_KIND.lines,
    lines: taken.map(({ at, hunk }) => ({ at, hunk })),
    top: row.top,
  };
};

/**
 * What a line's discard button says under the pointer: how many lines it throws away (lineDiscard).
 * @param {LineRow} row
 * @param {LineChoice | null} choice
 */
export const dropWords = (row, choice) => {
  const count = isChosen(choice, row) ? (choice?.keys.size ?? 1) : 1;
  return count === 1 ? "Discard line" : `Discard ${count} lines`;
};

/**
 * The lines as bin/forge-git.sh discard-lines takes them: each hunk one is in, as hunkFile writes it, every line after
 * its @@ line marked first with * when it is chosen and a space when it is not.
 * @param {Discard<"lines">} discard
 */
export const linesFile = ({ lines }) => {
  /** @type {Map<Hunk, Set<number>>} */
  const chosen = new Map();
  for (const { hunk, at } of lines)
    chosen.set(hunk, (chosen.get(hunk) ?? new Set()).add(at));
  return [...chosen]
    .map(([hunk, ats]) => {
      const marked = hunk.lines.map(
        (line, at) => `${ats.has(at) ? "*" : " "}${diffLineText(line)}`,
      );
      return `${[hunk.header, ...marked].join("\n")}\n`;
    })
    .join("");
};

/**
 * Whether the press asks to choose lines, and how: a plain one on a line's numbers chooses it alone, Shift draws a
 * range anywhere on it, and the primary key (primaryHeld) takes it in or out; null for a plain press on its code,
 * which takes a comment.
 * @param {RowPart} part
 * @param {{ shift: boolean, primary: boolean }} held
 * @returns {LinePick | null}
 */
export const linePick = (part, { shift, primary }) => {
  if (shift) return LINE_PICK.range;
  if (primary) return LINE_PICK.toggle;
  return part === ROW_PART.numbers ? LINE_PICK.only : null;
};

// A hunk's @@ line up to its second @@: the lines it covers, without the code git quotes after them.
const HUNK_RANGE = /^@@ [^@]* @@/;

/** "a line", "3 lines": how many lines go. @param {HunkLine[]} lines */
const linesCounted = ({ length }) =>
  length === 1 ? "a line" : `${length} lines`;

/** @type {ByDiscard<string>} */
const DISCARD_LABEL = {
  file: () => "Discard a file's changes",
  hunk: () => "Discard a hunk",
  lines: ({ lines }) => `Discard ${linesCounted(lines)}`,
};

/**
 * A discard as the Changes panel names it: the label of its question, its failure and its done line.
 * @param {Discard} discard
 */
export const discardLabel = (discard) => byDiscard(DISCARD_LABEL, discard);

/**
 * Numbers as runs of the ones that follow each other: 2, 4–6.
 * @param {number[]} numbers in order
 */
const numberRuns = (numbers) => {
  /** @type {string[]} */
  const runs = [];
  let from = numbers[0];
  for (const [at, number] of numbers.entries()) {
    const next = numbers[at + 1];
    if (next === number + 1) continue;
    runs.push(from === number ? String(number) : `${from}–${number}`);
    from = next;
  }
  return runs.join(", ");
};

/**
 * The lines a discard takes, by their side and numbers: a removed line by its old number, an added one by its new.
 * @param {HunkLine[]} lines
 */
const linesWhere = (lines) =>
  [
    { kind: LINE_KIND.del, side: SIDE.old },
    { kind: LINE_KIND.add, side: SIDE.new },
  ]
    .flatMap(({ kind, side }) => {
      const numbers = lines.flatMap(({ hunk, at }) => {
        const line = hunk.lines[at];
        const number = line?.kind === kind ? line[side] : null;
        return number == null ? [] : [number];
      });
      if (numbers.length === 0) return [];
      return [
        `${side} line${numbers.length === 1 ? "" : "s"} ${numberRuns(numbers)}`,
      ];
    })
    .join(", ");

/** @type {ByDiscard<string>} */
const DISCARDED = {
  file: ({ file }) => file.path,
  hunk: ({ file, hunk }) =>
    `${file.path} ${HUNK_RANGE.exec(hunk.header)?.at(0) ?? hunk.header}`,
  lines: ({ file, lines }) => `${file.path}: ${linesWhere(lines)}`,
};

/**
 * What a discard throws away, in a line of its own: the file, a hunk's lines, or the lines chosen.
 * @param {Discard} discard
 * @returns {FailureLine}
 */
export const discardedLine = (discard) => ({
  file: true,
  text: byDiscard(DISCARDED, discard),
});

/** @param {string} text @returns {FailureLine} */
const said = (text) => ({ file: false, text });

const EVERY_CHANGE =
  "Every change to it goes, staged or not: it goes back to what HEAD holds.";
const ONE_HUNK = "This hunk goes; the file's other changes stay.";

/**
 * What goes, in words, by what is discarded and the file's status: a new file goes whole and a deleted one comes back,
 * its one hunk being all of it.
 * @type {Record<"file" | "hunk", Record<FileStatus, string>>}
 */
const WHAT_GOES = {
  file: {
    [FILE_STATUS.added]: "A new file: it is deleted.",
    [FILE_STATUS.deleted]: "A deleted file: it comes back as HEAD holds it.",
    [FILE_STATUS.modified]: EVERY_CHANGE,
    [FILE_STATUS.renamed]: EVERY_CHANGE,
  },
  hunk: {
    [FILE_STATUS.added]: "It is all of this new file: the file is deleted.",
    [FILE_STATUS.deleted]:
      "It is all of this deleted file: it comes back as HEAD holds it.",
    [FILE_STATUS.modified]: ONE_HUNK,
    [FILE_STATUS.renamed]: ONE_HUNK,
  },
};

/**
 * What goes when lines go: the added ones chosen go and the removed ones come back; a new file goes whole when they are
 * all of it.
 * @param {Discard<"lines">} discard
 */
const linesGoing = ({ file, lines }) => {
  const chosen = lines.map(({ hunk, at }) => hunk.lines[at]?.kind);
  const adds = chosen.filter((kind) => kind === LINE_KIND.add).length;
  const dels = chosen.filter((kind) => kind === LINE_KIND.del).length;
  if (file.status === FILE_STATUS.added) {
    const all = file.hunks.flatMap(({ lines: all }) => all).length;
    if (adds === all)
      return adds === 1
        ? WHAT_GOES.hunk[FILE_STATUS.added]
        : "They are all of this new file: the file is deleted.";
    return `The added line${adds === 1 ? " goes" : "s go"}; the rest of this new file stays.`;
  }
  const parts = [
    ...(adds === 0 ? [] : [`the added line${adds === 1 ? " goes" : "s go"}`]),
    ...(dels === 0
      ? []
      : [`the removed line${dels === 1 ? " comes" : "s come"} back`]),
  ].join(" and ");
  return `${parts.charAt(0).toUpperCase()}${parts.slice(1)}; the file's other changes stay.`;
};

/** What goes, in words, by what is discarded. @type {ByDiscard<string>} */
const GOING = {
  file: ({ file }) => WHAT_GOES.file[file.status],
  hunk: ({ file }) => WHAT_GOES.hunk[file.status],
  lines: linesGoing,
};

/**
 * Who else stands where a discard throws away: the AI session at work there, by its title (workingOn); whether the IDE
 * holds the file unsaved, null when that is unknown (heldUnsaved).
 * @typedef {{ agent: string | null, unsaved: boolean | null }} DiscardAround
 */

/** What git-ask says before a discard: its title, its lines and its yes. @typedef {FailureText & { confirm: string }} DiscardWords */

/**
 * What a right click to discard opens: the question, or why it is refused (git-panel.js discardFailure words it).
 * @typedef {{ words: DiscardWords } | { refused: string }} DiscardAsk
 */

/**
 * Why a discard cannot go, null when it can: the IDE holds its file unsaved and would write its edits back over it.
 * Asked when the question opens and again on its yes, as the file may be edited in between; unknown, it goes, the
 * question having said so.
 * @param {DiscardAround["unsaved"]} unsaved
 * @returns {string | null}
 */
export const discardRefusal = (unsaved) =>
  unsaved === true
    ? "The IDE holds it unsaved: save or close it there first, then discard it."
    : null;

/**
 * What a right click to discard opens. The question names what goes and says a copy is kept first; it names the AI
 * session at work there, whose work it changes, and says so when what the IDE holds unsaved could not be read. A file
 * the IDE holds unsaved is refused (discardRefusal).
 * @param {Discard} discard
 * @param {DiscardAround} around
 * @returns {DiscardAsk}
 */
export const discardAsk = (discard, { agent, unsaved }) => {
  const refused = discardRefusal(unsaved);
  if (refused !== null) return { refused };
  return {
    words: {
      confirm: "Discard",
      lines: [
        discardedLine(discard),
        said(byDiscard(GOING, discard)),
        // The state folder is the one forge-git.sh finds, which XDG_STATE_HOME moves and the app cannot read: the done
        // line gives its path.
        said("A copy is kept first, in forgerdr's state folder."),
        ...(agent === null
          ? []
          : [said(`${agent} is at work in ${discard.top}.`)]),
        ...(unsaved === null
          ? [
              said(
                "What the IDE holds unsaved here could not be read: if it has this file open with changes, save or close it there first.",
              ),
            ]
          : []),
      ],
      title: discardLabel(discard),
    },
  };
};

/** What a done line names before the file. @type {ByDiscard<string>} */
const DONE_PART = {
  file: () => "",
  hunk: () => "a hunk of ",
  lines: ({ lines }) => `${linesCounted(lines)} of `,
};

/**
 * What the panel says once a discard is done: what went, and where forge-git.sh kept its copy.
 * @param {Discard} discard
 * @param {string} kept the copy's folder, as forge-git.sh answered
 */
export const discardDone = (discard, kept) =>
  `Discarded ${byDiscard(DONE_PART, discard)}${discard.file.path}: a copy is in ${kept}`;

/**
 * Whether the IDE holds a file unsaved: the live ttt open on the file's checkout lists it (a submodule's file is edited
 * from its superproject's); null when that ttt's state was not read.
 * @param {IdeOn | null} on the live ttt open there (ide.js ideOn); null with none
 * @param {string} path the file's, whole, as the ttt lists it
 * @returns {boolean | null}
 */
export const heldUnsaved = (on, path) =>
  on === null ? false : (on.unsaved?.includes(path) ?? null);

/**
 * The AI sessions of the forge's spaces outside git, by their space's folder: a parent folder of repositories, whose
 * sessions work in every checkout under it. git-panel.js sessionsAt finds the others, by their space's checkout.
 * @param {SessionOption[]} options the forge's sessions (sessionOptions)
 * @param {Record<string, string>} spaceOf each session's space, by its terminal
 * @param {Record<string, Pick<PlaceGit, "top"> | null>} places what git says of each space
 * @param {Record<string, Folder>} folders what each space outside git holds, by its id
 * @returns {Map<string, SessionOption[]>} by folder
 */
export const sessionsInFolders = (options, spaceOf, places, folders) => {
  /** @param {SessionOption} option */
  const folderOf = (option) => {
    const space = spaceOf[option.terminal] ?? "";
    return (places[space] ?? null) === null ? (folders[space]?.root ?? "") : "";
  };
  return Map.groupBy(
    options.filter((option) => folderOf(option) !== ""),
    folderOf,
  );
};

/**
 * The forge's AI sessions by where they work: in a checkout, by its folder (git-panel.js sessionsAt), and in a parent
 * folder of repositories, by that folder (sessionsInFolders).
 * @typedef {{ at: Map<string, SessionOption[]>, inFolders: Map<string, SessionOption[]> }} SessionsByPlace
 */

/**
 * The AI session at work where a discard in a checkout changes files, by its title: in that checkout or, for a
 * submodule, in the checkout it is in, whose session works on its files too; or in a parent folder that holds it.
 * Null with none.
 * @param {Checkout[]} checkouts the forge's (checkoutsOf)
 * @param {string} top the checkout discarded in
 * @param {SessionsByPlace} sessions
 * @returns {string | null}
 */
export const workingOn = (checkouts, top, { at, inFolders }) => {
  const submodule = checkouts.some(
    (checkout) => checkout.top === top && checkout.submodule,
  );
  const holder = submodule
    ? deepestHolder(
        checkouts
          .filter((checkout) => !checkout.submodule)
          .map((checkout) => checkout.top),
        top,
      )
    : null;
  return (
    [
      ...[top, ...(holder === null ? [] : [holder])].flatMap(
        (one) => at.get(one) ?? [],
      ),
      ...[...inFolders]
        .filter(([folder]) => top === folder || top.startsWith(`${folder}/`))
        .flatMap(([, sessions]) => sessions),
    ].find(({ status }) => AT_WORK.has(status))?.title ?? null
  );
};

/**
 * The rows laid out: each one's height and how far down it starts, the heads each sits under (its repository's, its
 * checkout's and its file's, by index; -1 for none; a head sits under itself), and each row by its key.
 * @typedef {object} RowsLayout
 * @property {number[]} heights
 * @property {number[]} tops
 * @property {{ repo: number, checkout: number, file: number }[]} under
 * @property {Map<string, PanelRow>} byKey
 */

/**
 * @param {PanelRow[]} rows
 * @returns {RowsLayout}
 */
export const layoutRows = (rows) => {
  const heights = rows.map((row) => row.height);
  let under = { checkout: -1, file: -1, repo: -1 };
  return {
    byKey: new Map(rows.map((row) => [row.key, row])),
    heights,
    tops: topsOf(heights),
    under: rows.map((row, index) => {
      if (row.kind === "repo") under = { checkout: -1, file: -1, repo: index };
      else if (row.kind === "checkout")
        under = { ...under, checkout: index, file: -1 };
      else if (row.kind === "file") under = { ...under, file: index };
      return under;
    }),
  };
};

/**
 * Where each row of a list starts, in layout px, from the rows' heights.
 * @param {number[]} heights
 */
export const topsOf = (heights) => {
  let top = 0;
  return heights.map((height) => {
    top += height;
    return top - height;
  });
};

/**
 * The row a point down the list falls in, by index; the last one past the end, -1 in an empty list.
 * @param {number[]} tops
 * @param {number} down
 */
export const rowAt = (tops, down) => {
  const after = tops.findIndex((top) => top > down);
  return (after === -1 ? tops.length : after) - 1;
};

/**
 * The heads pinned over the list's top while it is scrolled: the repository, the checkout and the file of what shows
 * there, by row index, each one that of the row at the foot of its place, so a head takes its place as it scrolls into
 * it. None with the list at its top; no checkout or file where the rows there have none.
 * @param {RowsLayout} layout
 * @param {PanelRow[]} rows
 * @param {number} from how far the list is scrolled
 * @returns {number[]}
 */
export const pinnedHeads = ({ tops, under }, rows, from) => {
  if (from <= 0) return [];
  const foot = (/** @type {number} */ down) =>
    under[rowAt(tops, from + down - 1)];
  const repo = foot(ROW_HEIGHT.repo)?.repo ?? -1;
  if (rows[repo]?.kind !== "repo") return [];
  const second = foot(ROW_HEIGHT.repo + ROW_HEIGHT.checkout);
  if (second?.repo !== repo || rows[second.checkout]?.kind !== "checkout")
    return [repo];
  const third = foot(ROW_HEIGHT.repo + ROW_HEIGHT.checkout + ROW_HEIGHT.file);
  return third?.checkout !== second.checkout ||
    rows[third.file]?.kind !== "file"
    ? [repo, second.checkout]
    : [repo, second.checkout, third.file];
};
