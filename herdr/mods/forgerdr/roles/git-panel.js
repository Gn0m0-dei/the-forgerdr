// The Git panel, beside the IDE and Changes: the shown forge's repository as a graph of its commits, every branch's,
// origin's and the tags' (bin/forge-git.sh), beside a column of its local branches, origin's and its stashes; with
// several repositories, a list to pick the one shown, which follows the shown space until one is picked by hand there.
// A click on a commit shows its files and its diff below; one on a branch goes to its commit. Branches, local and
// origin's, are chosen together with the primary key (⌘ on macOS, Ctrl elsewhere) or Shift held, and Esc lets them go.
// A right click opens what applies there (roles/git-menu.js), on a row chosen with others to all of them, which leaves
// orders this copy runs one at a time, in the checkout acted in: the shown space's; a double click checks out what it
// lands on, as that menu's item would. While an order runs or waits, the row it changes shows dots, in the column and
// in the graph; one with no row the panel holds waits in the head.
// When an operation stops on conflicts, a strip lists the files, each with its own menu, and offers to send them all to
// an AI session, to continue once none is left, or to abort.
// The session bar's copy reads the refs and fetches origin (bridges/git-panel.js); this copy reads the graph in batches
// of commits as the list nears its end, and lays out the rows in tasks: a long history takes longer than a render. A
// commit's diff is coloured by its syntax a few hunks at a time, those on screen first, in tasks (highlight.js).
// biome-ignore lint/style/useNodejsImportProtocol: the herdr runtime names its module "crypto", not "node:crypto"
import { randomUUID } from "crypto";
import {
  h_flex,
  Input,
  InputState,
  Scrollbar,
  VirtualListScrollHandle,
  v_flex,
  v_virtual_list,
} from "gpui-base";
import { div } from "gpui-kit";
import { checking, panes, run, spaces } from "herdr";
import { readSpacesGit } from "../bridges/git.js";
import {
  askRefs,
  fetchRepo,
  keepGitPick,
  publishResult,
  pushOrder,
  readFetched,
  readGitPicks,
  readGraph,
  readOrders,
  readRefsByRepo,
  readResult,
  readShow,
  refreshRefs,
  restampOrders,
  runOrder,
  takeOrder,
} from "../bridges/git-panel.js";
import { shownCheckouts } from "../bridges/ide.js";
import {
  keepPanelMaximized,
  panelOnShow,
  panelWantsMaximized,
  platformNow,
  zoomOf,
} from "../bridges/layout.js";
import { logError } from "../bridges/log.js";
import { placeOf } from "../bridges/places.js";
import { sendToAgent } from "../bridges/rounds.js";
import { readAgents, readTerminals } from "../bridges/terminals.js";
import {
  baseName,
  holdsWords,
  matchSessions,
  ROW_HEIGHT,
  rowAt,
  sessionOptions,
  topsOf,
} from "../changes.js";
import { counted } from "../format.js";
import {
  actingCheckout,
  aheadBehind,
  busyOf,
  busyRows,
  COLUMN,
  COLUMN_ROW,
  checkoutItem,
  chipsBySha,
  columnRows,
  commitAge,
  commitSubjects,
  conflictsPrompt,
  detailListed,
  detailRows,
  failureText,
  fileFolded,
  GIT_OP,
  GRAPH,
  graphCheckoutItem,
  graphRows,
  headWaiting,
  keptChoice,
  laneStart,
  NO_CHOICE,
  pickRow,
  ROW_PICK,
  repoOf,
  repoOptions,
  rowPick,
  SPLIT,
  sessionsAt,
  showDetail,
  splitWidth,
  storedSplit,
  subjectOf,
  TARGET,
} from "../git-panel.js";
import { colourer, colourRange } from "../highlight.js";
import { primaryHeld } from "../input.js";
import { KEY_BUTTON, keyButton } from "../kit/buttons.js";
import { noteLine, sessionChoice, sessionRow } from "../kit/changes.js";
import { control } from "../kit/control.js";
import {
  branchRow,
  commitLine,
  commitMeta,
  conflictRow,
  sectionHead,
  stashRow,
} from "../kit/git-panel.js";
import { emptyState } from "../kit/panels.js";
import { diffLine, fileHeader, hunkHead } from "../kit/review.js";
import { ICON, icon, iconButton } from "../kit/sprites.js";
import { fill, text, wrapped } from "../kit/text.js";
import { DIM, tokens } from "../kit/tokens.js";
import {
  codeRoom,
  longestLine,
  sendableTo,
  shownShift,
  sideDelta,
  sideScroll,
} from "../round.js";
import { SIDE_PANEL } from "../sessions.js";
import { AT_WORK } from "../worktrees.js";
import { openGitAsk } from "./git-ask.js";
import { openGitMenu, performGitAction } from "./git-menu.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("gpui-kit").NativeElement} NativeElement */
/** @typedef {import("../changes.js").SessionOption} SessionOption */
/** @typedef {import("../git-panel.js").Busy} Busy */
/** @typedef {import("../git-panel.js").BusyRows} BusyRows */
/** @typedef {import("../git-panel.js").ColumnKind} ColumnKind */
/** @typedef {import("../git-panel.js").ColumnRow} ColumnRow */
/** @typedef {import("../git-panel.js").ColumnRowFields} ColumnRowFields */
/** @typedef {import("../git-panel.js").GitOrder} GitOrder */
/** @typedef {import("../git-panel.js").GitTarget} GitTarget */
/** @typedef {import("../git-panel.js").GraphCommit} GraphCommit */
/** @typedef {import("../git-panel.js").GraphRow} GraphRow */
/** @typedef {import("../git-panel.js").LaneState} LaneState */
/** @typedef {import("../git-panel.js").RepoOption} RepoOption */
/** @typedef {import("../git-panel.js").RepoRefs} RepoRefs */
/** @typedef {import("../git-panel.js").DetailRow} DetailRow */
/** @typedef {import("../highlight.js").HunkSpot} HunkSpot */
/** @typedef {import("../kit/git-panel.js").RowBusy} RowBusy */
/** @typedef {import("./role.js").Role} Role */

const LIST = Object.freeze({
  column: "git-column",
  detail: "git-detail",
  graph: "git-graph",
});
// How often the panel looks at the forge, the refs the session bar's copy published, the orders waiting and how far the
// graph is scrolled.
const SYNC_EVERY = 250;
// How near the graph's end the next batch is read, in rows.
const NEAR_END = 200;
// The share of the panel the diff of a commit takes below them, never less than its least.
const DETAIL_SHARE = 0.45;
const DETAIL_LEAST = 160;
// How many files in conflict the strip shows before it scrolls.
const CONFLICTS_SHOWN = 5;
// What the panel keeps in its own storage: the AI session the conflicts went to last, and the column's width.
const STORE = Object.freeze({ column: "git.split", session: "git.session" });
const DOUBLE_CLICK = 2;
// The column's rows chosen together: the branches, local and origin's; a stash is chosen only alone.
/** @type {ReadonlySet<string>} */
const CHOOSABLE = new Set(["branch", "remote"]);
// The panel's border, on each side.
const PANEL_BORDER = 2;

/**
 * The AI session at work among a checkout's, by its title.
 * @param {SessionOption[]} sessions
 */
const workingIn = (sessions) =>
  sessions.find(({ status }) => AT_WORK.has(status))?.title ?? null;

/**
 * The order at a row, under the id its dots keep their hover by.
 * @param {Busy | null} at
 * @param {string} id unique in the panel, from the row's data
 * @returns {RowBusy | null}
 */
const busyAt = (at, id) => (at === null ? null : { ...at, id });

/**
 * The shown forge's repository as the panel shows it: its refs as the session bar's copy read them, and when.
 * @typedef {object} Shown
 * @property {import("../changes.js").ShownForge} forge
 * @property {string} repo its main checkout's folder
 * @property {number} at
 * @property {RepoRefs} refs
 * @property {RepoOption[]} options the forge's repositories
 * @property {{ top: string, branch: string | null }} acting the checkout acted in
 */

/**
 * A repository's graph as far as it was read: its commits and their rows, the lanes after the last, and whether the
 * history ends there.
 * @typedef {object} Graph
 * @property {string} key the repository and the refs' read it is for
 * @property {string} repo
 * @property {GraphCommit[]} commits
 * @property {GraphRow[]} rows
 * @property {LaneState} state
 * @property {boolean} done
 * @property {number} lanes how many the list draws: the widest row's, GRAPH.lanes at most
 */

/**
 * The commit whose diff shows below: its rows once read, or why it could not be.
 * @typedef {{ commit: GraphCommit, rows: DetailRow[], heights: number[], error: string, loading: boolean }} Detail
 */

/** @returns {Graph} */
const emptyGraph = () => ({
  commits: [],
  done: false,
  key: "",
  lanes: 1,
  repo: "",
  rows: [],
  state: laneStart(),
});

/** @param {string} key @returns {string} what the panel kept under a key, "" for nothing */
const stored = (key) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch (error) {
    logError(`git: ${key} could not be read`, error);
    return "";
  }
};

/** @param {string} key @param {string} value */
const store = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    // Storage is away: the panel remembers for this run only.
    logError(`git: ${key} could not be kept`, error);
  }
};

/** The target of a right click on each row of the column, by its kind: the local branches' head has one, the others' none. @type {{ readonly [K in ColumnKind]: (row: ColumnRowFields[K]) => GitTarget | null }} */
const COLUMN_TARGET = Object.freeze({
  branch: ({ branch }) => ({ kind: TARGET.branch, name: branch.name }),
  remote: ({ ref }) => ({ kind: TARGET.remote, name: ref.name }),
  section: ({ part }) =>
    part === COLUMN.local ? { kind: TARGET.local } : null,
  stash: ({ stash }) => ({
    kind: TARGET.stash,
    ref: stash.ref,
    sha: stash.sha,
  }),
});

/**
 * @template {ColumnKind} K
 * @param {{ kind: K } & ColumnRowFields[K]} row
 */
const columnTarget = (row) => COLUMN_TARGET[row.kind](row);

/** The commit each row of the column stands on, by its kind; a head stands on none. @type {{ readonly [K in ColumnKind]: (row: ColumnRowFields[K]) => string | null }} */
const COLUMN_SHA = Object.freeze({
  branch: ({ branch }) => branch.sha,
  remote: ({ ref }) => ref.sha,
  section: () => null,
  stash: ({ stash }) => stash.sha,
});

/**
 * @template {ColumnKind} K
 * @param {{ kind: K } & ColumnRowFields[K]} row
 */
const columnSha = (row) => COLUMN_SHA[row.kind](row);

/** Each row of a commit's diff by its kind: a file's header, a hunk's, a line, a note; the panel places no comment there. @type {Record<DetailRow["kind"], number>} */
const DETAIL_HEIGHT = {
  comments: 0,
  compose: 0,
  file: ROW_HEIGHT.file,
  hunk: ROW_HEIGHT.hunk,
  line: ROW_HEIGHT.line,
  note: ROW_HEIGHT.note,
  outdated: 0,
};

/**
 * Where the lines of a commit's diff show their hunks and lines, for their colours.
 * @param {DetailRow[]} rows
 * @param {string} sha the commit's
 * @returns {HunkSpot[]}
 */
const detailSpots = (rows, sha) =>
  rows.flatMap((row) =>
    row.kind === "line"
      ? [{ at: row.at, hunk: row.hunk, path: row.file.path, scope: sha }]
      : [],
  );

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const gitPanel = (cx) => {
  let graph = emptyGraph();
  // How many commits the panel wants read: a batch more each time the list nears its end.
  let wanted = GRAPH.batch;
  let failed = "";
  let notice = "";
  /** @type {Detail | null} */
  let detail = null;
  /** @type {Map<string, boolean>} the files of the diff folded (true) or unfolded by hand, by path */
  let folds = new Map();
  /** @type {Set<string>} the parts of the column folded */
  let shutParts = new Set();
  // The column's rows chosen, by key: the one clicked last, or branches chosen together; lit until another click.
  /** @type {import("../git-panel.js").RowChoice} */
  let chosen = NO_CHOICE;
  // Whether Shift and the primary key were held at the last press in the column: what its click chooses is told by it.
  let held = { primary: false, shift: false };
  let picking = false;
  let pickingSession = false;
  let pickedSession = stored(STORE.session);
  let columnWidth = storedSplit(stored(STORE.column));
  // The divider's drag, as how far from the column's edge the grip was taken; null while none goes on. And the width
  // of what it divides.
  /** @type {number | null} */
  let grabbed = null;
  let bodyWidth = 0;

  /** The column's width as drawn: within the panel's, once it is measured. */
  const shownColumn = () => splitWidth(columnWidth, bodyWidth);

  const endDrag = () => {
    if (grabbed === null) return;
    grabbed = null;
    columnWidth = shownColumn();
    store(STORE.column, String(Math.round(columnWidth)));
  };
  /** @type {GitOrder | null} */
  let running = null;
  let width = 0;
  let height = 0;
  const search = InputState.new({ placeholder: "Search the repositories…" });
  search.on("change", (_event, cx) => cx.notify());
  const sessionSearch = InputState.new({ placeholder: "Search the sessions…" });
  sessionSearch.on("change", (_event, cx) => cx.notify());
  const graphScroll = VirtualListScrollHandle.new();
  const columnScroll = VirtualListScrollHandle.new();
  // The column's keys, which have the keyboard once branches are chosen together: Esc lets them go. They are on an
  // element of no size, as a press gives the keyboard to the element it lands on when that one tracks a focus handle.
  const columnKeys = cx.focus_handle();
  const detailScroll = VirtualListScrollHandle.new();
  const colours = colourer(logError);

  /** Closes the commit's diff, and lets go of its colours. */
  const closeDetail = () => {
    detail = null;
    colours.follow([]);
  };

  /** @returns {Shown | null} */
  const shownNow = () => {
    const { forge, tree } = shownCheckouts();
    if (forge === null || !forge.local || tree === null) return null;
    const space = spaces().find((one) => one.active);
    const place = space === undefined ? "" : placeOf(space);
    const byRepo = readRefsByRepo();
    const options = repoOptions(
      tree,
      Object.fromEntries(
        Object.entries(byRepo).map(([repo, read]) => [repo, read.refs]),
      ),
    );
    const repo = repoOf(readGitPicks(), forge.shown, options, place);
    const read = repo === null ? undefined : byRepo[repo];
    const acting = read === undefined ? null : actingCheckout(read.refs, place);
    return repo === null || read === undefined || acting === null
      ? null
      : { acting, at: read.at, forge, options, refs: read.refs, repo };
  };

  // The column and the chips, made again only when the refs or the folds changed.
  let laidFor = "";
  /** @type {{ rows: ColumnRow[], tops: number[], heights: number[], chips: Map<string, import("../git-panel.js").Chip[]> }} */
  let laid = { chips: new Map(), heights: [], rows: [], tops: [] };
  /** @param {Shown} shown */
  const layColumn = (shown) => {
    const key = `${shown.repo}\n${shown.at}\n${[...shutParts].join()}`;
    if (key === laidFor) return false;
    laidFor = key;
    const rows = columnRows(shown.refs, shutParts);
    const heights = rows.map((row) => row.height);
    laid = {
      chips: chipsBySha(shown.refs),
      heights,
      rows,
      tops: topsOf(heights),
    };
    // A branch gone, or folded away, is chosen no more.
    chosen = keptChoice(
      chosen,
      rows.filter(({ kind }) => kind !== "section").map(({ key }) => key),
    );
    return true;
  };

  /** The column's rows that can be chosen together, by key, as it shows them: the branches, local and origin's. */
  const choosable = () =>
    laid.rows.filter(({ kind }) => CHOOSABLE.has(kind)).map(({ key }) => key);

  /**
   * The branches chosen together, local and origin's, as the column shows them; none while fewer than two are.
   * @returns {Extract<GitTarget, { kind: typeof TARGET.branches }> | null}
   */
  const chosenBranches = () => {
    const rows = laid.rows.filter(
      ({ key, kind }) => CHOOSABLE.has(kind) && chosen.keys.includes(key),
    );
    if (rows.length < 2) return null;
    return {
      kind: TARGET.branches,
      locals: rows.flatMap((row) =>
        row.kind === "branch" ? [row.branch.name] : [],
      ),
      remotes: rows.flatMap((row) =>
        row.kind === "remote" ? [row.ref.name] : [],
      ),
    };
  };

  /**
   * Reads the next batch of a graph into it.
   * @param {Graph} into
   */
  const readBatch = async (into) => {
    const commits = await readGraph(
      into.repo,
      into.commits.length,
      GRAPH.batch,
    );
    const next = graphRows(commits, into.state);
    into.commits.push(...commits);
    into.rows.push(...next.rows);
    into.state = next.state;
    into.done = commits.length < GRAPH.batch;
    into.lanes = Math.min(
      GRAPH.lanes,
      Math.max(into.lanes, ...next.rows.map((row) => row.width)),
    );
  };

  // One loader: it reads the graph whenever something nudges it, and never two reads at once. A nudge that comes while
  // it reads waits in `stale` for the next round.
  let stale = false;
  /** @type {(() => void) | null} */
  let wake = null;
  const nudge = () => {
    stale = true;
    wake?.();
  };
  const loading = checking()
    ? null
    : cx.spawn(async (task) => {
        for (;;) {
          stale = false;
          const shown = shownNow();
          if (panelOnShow() === SIDE_PANEL.git && shown !== null) {
            const key = `${shown.repo}\n${shown.at}`;
            try {
              if (graph.key !== key) {
                // The refs moved: read again as far as was read, then show it whole, so nothing jumps meanwhile.
                if (graph.repo !== shown.repo) wanted = GRAPH.batch;
                const hold = Math.max(
                  wanted,
                  graph.repo === shown.repo ? graph.commits.length : 0,
                );
                const fresh = { ...emptyGraph(), key, repo: shown.repo };
                do await readBatch(fresh);
                while (!fresh.done && fresh.commits.length < hold);
                graph = fresh;
                failed = "";
              } else if (!graph.done && graph.commits.length < wanted) {
                await readBatch(graph);
              }
            } catch (error) {
              logError("git: the graph could not be read", error);
              failed = String(error);
              // Nothing of another repository's graph stays under this one's name.
              graph =
                graph.repo === shown.repo
                  ? { ...graph, done: true, key }
                  : { ...emptyGraph(), done: true, key, repo: shown.repo };
            }
            task.notify();
          }
          if (stale) continue;
          await new Promise((resolve) => {
            wake = () => resolve(undefined);
          });
          wake = null;
        }
      });

  /**
   * Runs the oldest order waiting, when none runs: the menu and the dialog leave them (bridges/git-panel.js).
   * @param {Context} cx
   */
  const runNext = (cx) => {
    if (running !== null) return;
    // Off the list before it runs: through a reload or a restart it never runs twice.
    const { order, stale } = takeOrder();
    if (stale.length) {
      notice = "";
      failed = `Not run, left too long ago: ${stale.map(({ label }) => label).join(", ")}`;
      cx.notify();
    }
    if (order === null) return;
    running = order;
    publishResult(null);
    // The space shown as it starts: a terminal for credentials opens there, wherever the human is when it ends.
    const space = shownNow()?.forge.shown ?? "";
    cx.spawn(async (task) => {
      const result = await runOrder(order);
      // The order keeps its row busy until the refs read after it are in, so the panel shows what it did as it lets go.
      await refreshRefs(order.repo);
      restampOrders();
      publishResult(result);
      running = null;
      // What could not be done says why in a dialog, never in the panel's head, which a long answer would take over.
      if (!result.ok)
        openGitAsk({
          failure: failureText(order, result.message),
          folder: result.top,
          kind: "failed",
          retry: result.retry,
          space,
        });
      task.notify();
    });
    cx.notify();
  };

  // What was looked at last: a change means another look.
  let seen = "";
  let shown = false;
  // What the panel drew from last: a redraw only when it changed, as every redraw of a mod redraws the window.
  let drawnFrom = "";
  /** @param {Shown | null} now */
  const drawsFrom = (now) =>
    JSON.stringify([
      now?.repo ?? "",
      now?.at ?? 0,
      now?.acting ?? null,
      now?.options ?? [],
      graph.key,
      graph.rows.length,
      readResult()?.id ?? "",
      running?.id ?? "",
      readOrders().map(({ id }) => id),
      readFetched()[now?.repo ?? ""]?.at ?? 0,
      readAgents().map(({ address, status }) => `${address}:${status}`),
    ]);
  const syncing = checking()
    ? null
    : cx.timer.every(SYNC_EVERY, (cx) => {
        runNext(cx);
        const now = shownNow();
        const showing = panelOnShow() === SIDE_PANEL.git;
        const look = now === null ? "" : `${now.repo}\n${now.at}`;
        if (look !== seen || (showing && !shown)) {
          if (now?.repo !== graph.repo) {
            closeDetail();
            // Another repository's rows: a branch of the same name there is not the one clicked.
            chosen = NO_CHOICE;
          }
          seen = look;
          nudge();
        }
        shown = showing;
        const laidAgain = now !== null && layColumn(now);
        // Near the end of what was read: the next batch.
        const end = graphScroll.offset().y + graphScroll.viewport_size().height;
        if (
          showing &&
          !graph.done &&
          end >= (graph.rows.length - NEAR_END) * GRAPH.row &&
          wanted <= graph.commits.length
        ) {
          wanted = graph.commits.length + GRAPH.batch;
          nudge();
        }
        const from = drawsFrom(now);
        if (laidAgain || (showing && from !== drawnFrom)) {
          drawnFrom = from;
          cx.notify();
        }
        if (showing) colourDetail(cx);
      });

  /**
   * @param {(task: AsyncContext) => Promise<string | null>} work what went wrong, or null
   * @param {string} done
   * @param {Context} cx
   */
  const act = (work, done, cx) => {
    failed = "";
    notice = "";
    cx.spawn(async (task) => {
      const refused = await work(task);
      failed = refused ?? "";
      notice = refused === null ? done : "";
      task.notify();
    });
    cx.notify();
  };

  /**
   * Shows a commit's diff below the graph.
   * @param {Shown} shown
   * @param {GraphCommit} commit
   * @param {Context} cx
   */
  const select = (shown, commit, cx) => {
    if (detail?.commit.sha === commit.sha) return;
    detail = { commit, error: "", heights: [], loading: true, rows: [] };
    folds = new Map();
    detailShifts = new Map();
    cx.spawn(async (task) => {
      await showDetail({
        current: () => detail?.commit.sha === commit.sha,
        fail: (error) => {
          detail = { ...detail, error: String(error), loading: false };
        },
        lay: layDetail,
        read: () => readShow(shown.repo, commit.sha),
        rest: () => task.sleep(0),
      });
      task.notify();
    });
    cx.notify();
  };

  /** @type {import("../round.js").DiffFile[]} the shown commit's files, kept to fold them */
  let detailFiles = [];
  // How far each of its files' code is scrolled sideways and how far its longest line reaches, in characters, by
  // path; where each of its rows starts.
  /** @type {Map<string, number>} */
  let detailShifts = new Map();
  /** @type {Map<string, number>} */
  let detailReach = new Map();
  /** @type {number[]} */
  let detailTops = [];
  /** @param {import("../round.js").DiffFile[]} files */
  const layDetail = (files) => {
    if (detail === null) return;
    detailFiles = files;
    detailReach = new Map(files.map((file) => [file.path, longestLine(file)]));
    const rows = detailRows(files, folds);
    const heights = rows.map((row) => DETAIL_HEIGHT[row.kind]);
    detailTops = topsOf(heights);
    colours.follow(detailListed(rows, folds, detail.commit.sha));
    detail = { ...detail, error: "", heights, loading: false, rows };
  };

  /** Colours the hunks of the commit's diff on screen, and the ones just under them. @param {AsyncContext} cx */
  const colourDetail = (cx) => {
    if (detail === null || detail.loading) return;
    const { start, end } = colourRange(
      detailTops,
      detailScroll.offset().y,
      detailScroll.viewport_size().height,
    );
    colours.tick(
      cx,
      detailSpots(detail.rows.slice(start, end), detail.commit.sha),
    );
  };

  /** The width a commit's diff shows its code in: the panel's, less its border. */
  const detailRoom = () => codeRoom(width - PANEL_BORDER * 2, false);

  /**
   * A trackpad or a wheel over a file's lines in a commit's diff scrolls its code sideways (round.js sideScroll); its
   * numbers stay, and the other files keep where they were.
   * @param {import("gpui-kit").ScrollWheelEvent} event
   * @param {Context} cx
   */
  const detailScrolled = (event, cx) => {
    const zoom = zoomOf();
    const down =
      (event.local_position?.y ?? 0) / zoom + detailScroll.offset().y;
    const row = detail?.rows[rowAt(detailTops, down)];
    if (row?.kind !== "line") return;
    const moved = sideDelta(
      { x: event.delta.x / zoom, y: event.delta.y / zoom },
      event.modifiers.shift,
    );
    if (moved === 0) return;
    // Sideways: the list stays where it is.
    cx.stop_propagation();
    const path = row.file.path;
    const longest = detailReach.get(path) ?? 0;
    const room = detailRoom();
    const was = shownShift(detailShifts.get(path) ?? 0, longest, room);
    const now = sideScroll(was, moved, longest, room);
    if (now === was) return;
    detailShifts = new Map([...detailShifts, [path, now]]);
    cx.notify();
  };

  /**
   * Opens what applies to a target where the pointer is.
   * @param {Shown} shown
   * @param {GitTarget} target
   * @param {SessionOption[]} sessions the ones at work in the checkout acted in
   */
  const menu = (shown, target, sessions) =>
    openGitMenu({
      acting: shown.acting,
      repo: shown.repo,
      target,
      working: workingIn(sessions),
    });

  /**
   * What the menu knows, for a double click: the refs, the checkout acted in and the AI session at work there.
   * @param {Shown} shown
   * @param {SessionOption[]} sessions the ones at work in the checkout acted in
   * @returns {import("../git-panel.js").MenuContext}
   */
  const clickContext = (shown, sessions) => ({
    acting: shown.acting,
    editors: [],
    refs: shown.refs,
    working: workingIn(sessions),
  });

  /**
   * A double click checks out what it lands on, as the menu's item would, asking what that asks.
   * @param {Shown} shown
   * @param {import("../git-panel.js").GitMenuItem | null} item
   */
  const checkOut = (shown, item) => {
    if (item !== null) performGitAction(item.action, shown.repo);
  };

  /**
   * A click in the column: a head folds its part, a branch goes to its commit in the graph; with Shift or the primary
   * key held, a branch is chosen with others instead (git-panel.js pickRow).
   * @param {Shown} shown
   * @param {string} key
   * @param {Context} cx
   */
  const columnClick = (shown, key, cx) => {
    const row = laid.rows.find((one) => one.key === key);
    if (row === undefined) return;
    const pick = rowPick(held);
    if (pick !== ROW_PICK.only && CHOOSABLE.has(row.kind)) {
      chosen = pickRow(chosen, key, pick, choosable());
      columnKeys.focus();
      cx.notify();
      return;
    }
    // Lit, so the human sees what a click took, before a double click or a menu does anything with it.
    if (row.kind !== "section")
      chosen = pickRow(chosen, key, ROW_PICK.only, []);
    if (row.kind === "section") {
      shutParts = new Set(shutParts);
      if (!shutParts.delete(row.part)) shutParts.add(row.part);
      layColumn(shown);
      cx.notify();
      return;
    }
    const sha = columnSha(row);
    // Only in this repository's graph: another's may still be in memory while this one's is read.
    const index =
      graph.repo === shown.repo
        ? graph.rows.findIndex((one) => one.sha === sha)
        : -1;
    const commit = graph.commits[index];
    if (index === -1 || commit === undefined) {
      failed = "";
      notice =
        row.kind === "stash"
          ? "A stash is not drawn in the graph."
          : "Its commit is further down than the graph has read: scroll on.";
      cx.notify();
      return;
    }
    graphScroll.scroll_to_item(index, "center");
    select(shown, commit, cx);
  };

  /**
   * Sends the conflicts to the session picked, in one prompt.
   * @param {Shown} shown
   * @param {SessionOption} to
   * @param {Context} cx
   */
  const sendConflicts = (shown, to, cx) => {
    const head = shown.refs.head[shown.acting.top];
    if (head === undefined || head.op === null) return;
    const prompt = conflictsPrompt({
      branch: head.branch,
      files: head.conflicts,
      op: head.op,
      top: shown.acting.top,
    });
    act(
      () => sendToAgent(to.terminal, prompt),
      `${counted(head.conflicts.length, "file", "files")} sent to ${to.title}`,
      cx,
    );
  };

  /**
   * @param {string} label
   * @param {string} id
   * @param {(cx: Context) => void} action gets the click's context
   * @param {boolean} [enabled]
   */
  const button = (label, id, action, enabled = true) =>
    control(
      keyButton(KEY_BUTTON.ghost, label).opacity(enabled ? 1 : DIM),
      id,
      (cx) => {
        if (enabled) action(cx);
      },
    );

  /**
   * A line that tells how something went; with a button that runs it in a terminal tab when origin asked for
   * credentials.
   * @param {string} words
   * @param {boolean} bad
   * @param {string[]} retry
   * @param {string} folder
   * @param {string} space
   * @param {string} id
   */
  const outcome = (words, bad, retry, folder, space, id) => {
    const k = tokens();
    return h_flex()
      .gap(8)
      .items_center()
      .child(
        div()
          .flex_1()
          .min_w(0)
          .child(wrapped(words, "ui", 12, bad ? k.failed : k.ok)),
      )
      .when(retry.length > 0, (el) =>
        el.child(
          button("Open in a terminal", id, () =>
            run("tab.new", { argv: retry, folder, name: "git", space }),
          ),
        ),
      );
  };

  /**
   * @param {Shown} shown
   * @param {BusyRows} busy
   */
  const header = (shown, busy) => {
    const k = tokens();
    const doing = running === null ? "" : running.label;
    const result = readResult();
    const fetched = readFetched()[shown.repo];
    const option = shown.options.find(({ repo }) => repo === shown.repo);
    const several = shown.options.length > 1;
    const found = shown.options.filter(({ name }) =>
      holdsWords(name, search.value()),
    );
    return v_flex()
      .flex_none()
      .gap(8)
      .p(10)
      .border_b(2)
      .border_color(k.line)
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(text("GIT", "display", 11, k.fg))
          .child(
            several
              ? control(
                  h_flex()
                    .flex_none()
                    .items_center()
                    .gap(6)
                    .px(8)
                    .h(26)
                    .bg(k.bg0)
                    .border(2)
                    .border_color(picking ? k.accent : k.line)
                    .child(icon(ICON.repo, k.muted))
                    .child(text(option?.name ?? "", "mono", 12, k.fg))
                    .child(
                      icon(
                        picking ? ICON.chevronUp : ICON.chevronDown,
                        k.muted,
                      ),
                    ),
                  "git-repo",
                  (cx) => {
                    picking = !picking;
                    if (picking) search.focus();
                    cx.notify();
                  },
                )
              : text(option?.name ?? baseName(shown.repo), "mono", 12, k.fg),
          )
          .child(
            fill(
              `in ${shown.acting.branch ?? "a detached HEAD"} · ${baseName(shown.acting.top)}`,
              "ui",
              12,
              k.muted,
            ),
          )
          .when(shown.refs.origin, (el) =>
            el.child(
              button("Fetch", "git-fetch", (cx) =>
                act(
                  async () => {
                    await fetchRepo(shown.repo);
                    askRefs();
                    return readFetched()[shown.repo]?.failure ?? null;
                  },
                  "Fetched",
                  cx,
                ),
              ),
            ),
          )
          .child(
            control(
              iconButton(
                ICON.zoom,
                panelWantsMaximized(SIDE_PANEL.git) ? k.accent : k.muted,
              ),
              "git-maximize",
              () =>
                keepPanelMaximized(
                  SIDE_PANEL.git,
                  !panelWantsMaximized(SIDE_PANEL.git),
                ),
            ),
          ),
      )
      .when(picking && several, (el) =>
        el.child(
          v_flex()
            .bg(k.bg0)
            .border(2)
            .border_color(k.line)
            .child(
              div()
                .id("git-repo-search")
                .h(32)
                .px(8)
                .flex()
                .items_center()
                .border_b(2)
                .border_color(k.line)
                .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
                .child(
                  Input.new(search).w_full().text_size(13).text_color(k.fg),
                ),
            )
            .child(
              v_flex()
                .id("git-repos")
                .max_h(240)
                .overflow_y_scrollbar()
                .children(
                  found.map((one) =>
                    control(
                      h_flex()
                        .h(28)
                        .px(10)
                        .gap(8)
                        .items_center()
                        .bg(one.repo === shown.repo ? k.bg2 : k.bg0)
                        .child(icon(ICON.repo, k.muted))
                        .child(fill(one.name, "mono", 12, k.fg))
                        .when(one.stopped > 0, (row) =>
                          row.child(icon(ICON.warn, k.needs)),
                        )
                        .child(text(aheadBehind(one), "mono", 11, k.accent)),
                      `git-repo-${one.name}`,
                      (cx) => {
                        keepGitPick(shown.forge.shown, one.repo);
                        picking = false;
                        search.set_value("");
                        closeDetail();
                        cx.notify();
                      },
                    ),
                  ),
                ),
            ),
        ),
      )
      .when(doing !== "", (el) =>
        el.child(text(`${doing}…`, "ui", 12, k.muted)),
      )
      .children(
        headWaiting(busy.head).map((words) => text(words, "ui", 12, k.muted)),
      )
      .when(result?.ok === true && running === null, (el) =>
        el.child(
          outcome(
            `${result?.message ?? ""}: done`,
            false,
            [],
            shown.acting.top,
            shown.forge.shown,
            "git-result-terminal",
          ),
        ),
      )
      .when(fetched?.failure != null, (el) =>
        el.child(
          outcome(
            `Fetch failed: ${fetched?.failure ?? ""}`,
            true,
            fetched?.retry ?? [],
            shown.repo,
            shown.forge.shown,
            "git-fetch-terminal",
          ),
        ),
      )
      .when(failed !== "" || notice !== "", (el) =>
        el.child(
          wrapped(failed || notice, "ui", 12, failed !== "" ? k.failed : k.ok),
        ),
      );
  };

  /**
   * The strip of an operation stopped on conflicts in the checkout acted in.
   * @param {Shown} shown
   * @param {SessionOption[]} options the forge's AI sessions
   */
  const conflicts = (shown, options) => {
    const k = tokens();
    const head = shown.refs.head[shown.acting.top];
    if (head === undefined || head.op === null) return null;
    const everyPane = panes();
    const to =
      options.find(
        (option) =>
          option.terminal === pickedSession &&
          option.sendable &&
          sendableTo(
            everyPane.find((pane) => pane.terminal === option.terminal),
          ),
      ) ?? null;
    const found = matchSessions(options, sessionSearch.value());
    const left = head.conflicts.length;
    /** @param {typeof GIT_OP.continue | typeof GIT_OP.abort} op @param {string} label */
    const order = (op, label) => ({
      args: [],
      id: randomUUID(),
      label,
      on: null,
      op,
      repo: shown.repo,
      top: shown.acting.top,
    });
    return v_flex()
      .flex_none()
      .gap(6)
      .p(10)
      .bg(k.bg0)
      .border_b(2)
      .border_color(k.needs)
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(icon(ICON.warn, k.needs))
          .child(
            fill(
              `${head.op.toUpperCase()} STOPPED · ${left ? `${counted(left, "file", "files")} in conflict` : "every file resolved"}`,
              "display",
              10,
              k.needs,
            ),
          )
          .child(
            control(
              sessionChoice(
                options.find((one) => one.terminal === pickedSession) ?? null,
                pickingSession,
              ),
              "git-session",
              (cx) => {
                pickingSession = !pickingSession;
                if (pickingSession) sessionSearch.focus();
                cx.notify();
              },
            ),
          )
          .child(
            button(
              "Send to the session",
              "git-send",
              (cx) => {
                if (to !== null) sendConflicts(shown, to, cx);
              },
              to !== null && left > 0,
            ),
          )
          .child(
            button(
              "Continue",
              "git-continue",
              () =>
                pushOrder(order(GIT_OP.continue, `Continue the ${head.op}`)),
              left === 0,
            ),
          )
          .child(
            button("Abort", "git-abort", () =>
              pushOrder(order(GIT_OP.abort, `Abort the ${head.op}`)),
            ),
          ),
      )
      .when(pickingSession, (el) =>
        el.child(
          v_flex()
            .bg(k.bg1)
            .border(2)
            .border_color(k.line)
            .child(
              div()
                .id("git-session-search")
                .h(32)
                .px(8)
                .flex()
                .items_center()
                .border_b(2)
                .border_color(k.line)
                .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
                .child(
                  Input.new(sessionSearch)
                    .w_full()
                    .text_size(13)
                    .text_color(k.fg),
                ),
            )
            .child(
              v_flex()
                .id("git-sessions")
                .max_h(200)
                .overflow_y_scrollbar()
                .children(
                  found.map((option) =>
                    control(
                      sessionRow(option, option.terminal === pickedSession),
                      `git-session-${option.terminal}`,
                      (cx) => {
                        if (!option.sendable) return;
                        pickedSession = option.terminal;
                        store(STORE.session, pickedSession);
                        pickingSession = false;
                        sessionSearch.set_value("");
                        cx.notify();
                      },
                    ),
                  ),
                )
                .when(found.length === 0, (list) =>
                  list.child(
                    div()
                      .p(8)
                      .child(
                        text(
                          "No AI session is open in this forge.",
                          "ui",
                          12,
                          k.muted,
                        ),
                      ),
                  ),
                ),
            ),
        ),
      )
      .child(
        v_flex()
          .id("git-conflicts")
          .max_h(CONFLICTS_SHOWN * COLUMN_ROW.item)
          .overflow_y_scrollbar()
          .children(
            head.conflicts.map((path) =>
              div()
                .id(`git-conflict-${path}`)
                .cursor_pointer()
                .on_mouse_down("right", (_event, cx) => {
                  cx.stop_propagation();
                  menu(shown, { kind: TARGET.conflict, path }, []);
                })
                .child(conflictRow(path)),
            ),
          ),
      );
  };

  /**
   * @param {Shown} shown
   * @param {Map<string, SessionOption[]>} sessions by checkout folder
   * @param {BusyRows} busy
   */
  const column = (shown, sessions, busy) => {
    const k = tokens();
    /** @param {NativeElement} piece @param {number} height */
    const pointed = (piece, height) =>
      div().w_full().h(height).cursor_pointer().child(piece);
    /** Each row of the column drawn by its kind, with the order at it. @type {{ readonly [K in ColumnKind]: (row: ColumnRowFields[K] & { key: string }, at: RowBusy | null) => NativeElement }} */
    const DRAW = {
      branch: ({ branch, key }, at) =>
        pointed(
          branchRow({
            busy: at,
            current: branch.name === shown.acting.branch,
            mark: aheadBehind(branch),
            name: branch.name,
            picked: chosen.keys.includes(key),
            remote: false,
            sessions:
              branch.worktree === null
                ? []
                : (sessions.get(branch.worktree) ?? []),
            worktree:
              branch.worktree === null ? null : baseName(branch.worktree),
          }),
          COLUMN_ROW.item,
        ),
      remote: ({ key, ref }, at) =>
        pointed(
          branchRow({
            busy: at,
            current: false,
            mark: "",
            name: ref.name,
            picked: chosen.keys.includes(key),
            remote: true,
            sessions: [],
            worktree: null,
          }),
          COLUMN_ROW.item,
        ),
      section: ({ count, label, open }) =>
        pointed(sectionHead(label, count, open), COLUMN_ROW.section),
      stash: ({ key, stash }, at) =>
        pointed(
          stashRow({
            busy: at,
            message: stash.message,
            picked: chosen.keys.includes(key),
            ref: stash.ref,
          }),
          COLUMN_ROW.item,
        ),
    };
    /**
     * @template {ColumnKind} K
     * @param {{ kind: K, key: string } & ColumnRowFields[K]} row
     */
    const draw = (row) => {
      const target = columnTarget(row);
      const on = target === null ? null : subjectOf(target);
      return DRAW[row.kind](
        row,
        on === null ? null : busyAt(busyOf(busy, [on]), `busy-${row.key}`),
      );
    };
    const rows = laid.rows;
    /** @param {import("gpui-kit").MouseButtonEvent} event the row the pointer pressed */
    const columnRowAt = (event) =>
      rows[
        rowAt(
          laid.tops,
          (event.local_position?.y ?? 0) / zoomOf() + columnScroll.offset().y,
        )
      ];
    return div()
      .id("git-column-box")
      .flex_none()
      .w(shownColumn())
      .h_full()
      .relative()
      .border_l(2)
      .border_color(k.line)
      .on_mouse_down("right", (event, cx) => {
        const row = columnRowAt(event);
        const target = row === undefined ? null : columnTarget(row);
        if (row === undefined || target === null) return;
        cx.stop_propagation();
        const together =
          CHOOSABLE.has(row.kind) && chosen.keys.includes(row.key)
            ? chosenBranches()
            : null;
        if (together !== null) {
          // So Esc still lets them go once the menu closes.
          columnKeys.focus();
          menu(shown, together, sessions.get(shown.acting.top) ?? []);
          return;
        }
        // Lit as the click lights it: the menu is for this one.
        if (row.kind !== "section") {
          chosen = pickRow(chosen, row.key, ROW_PICK.only, []);
          cx.notify();
        }
        menu(shown, target, sessions.get(shown.acting.top) ?? []);
      })
      .on_mouse_down("left", (event, cx) => {
        held = {
          primary: primaryHeld(event.modifiers, platformNow()),
          shift: event.modifiers.shift,
        };
        // A quick second click that chooses a branch, or lets it go, is no double click.
        if (event.click_count !== DOUBLE_CLICK || held.primary || held.shift)
          return;
        const row = columnRowAt(event);
        if (row !== undefined && row.kind !== "section") {
          chosen = pickRow(chosen, row.key, ROW_PICK.only, []);
          cx.notify();
        }
        const target = row === undefined ? null : columnTarget(row);
        if (target !== null)
          checkOut(
            shown,
            checkoutItem(
              target,
              clickContext(shown, sessions.get(shown.acting.top) ?? []),
            ),
          );
      })
      .child(
        div()
          .id("git-column-keys")
          .absolute()
          .w(0)
          .h(0)
          .track_focus(columnKeys)
          .on_key_down((event, cx) => {
            if (event.key !== "escape" || chosen.keys.length < 2) return;
            chosen = NO_CHOICE;
            cx.stop_propagation();
            cx.notify();
          }),
      )
      .child(
        v_virtual_list(
          LIST.column,
          rows.length,
          laid.heights,
          (index) => rows[index]?.key ?? String(index),
          (range) => rows.slice(range.start, range.end).map(draw),
        )
          .track_scroll(columnScroll)
          .size_full()
          .on_item_click((key, cx) => columnClick(shown, key, cx)),
      )
      .child(
        Scrollbar.vertical(LIST.column)
          .viewport_from_layout()
          .absolute()
          .inset_0(),
      );
  };

  /**
   * @param {Shown} shown
   * @param {Map<string, SessionOption[]>} sessions
   * @param {BusyRows} busy
   */
  const graphList = (shown, sessions, busy) => {
    const k = tokens();
    const now = Date.now();
    // Another repository's graph, still drawn while this one's is read, would take clicks for commits it does not hold.
    const own = graph.repo === shown.repo;
    const rows = own ? graph.rows : [];
    const commits = own ? graph.commits : [];
    const { lanes } = graph;
    /** @param {import("gpui-kit").MouseButtonEvent} event the commit whose row the pointer pressed */
    const commitAt = (event) =>
      commits[
        Math.floor(
          ((event.local_position?.y ?? 0) / zoomOf() + graphScroll.offset().y) /
            GRAPH.row,
        )
      ];
    return (
      div()
        .id("git-graph-box")
        .flex_1()
        .min_w(0)
        .h_full()
        .relative()
        .on_mouse_down("right", (event, cx) => {
          const commit = commitAt(event);
          if (commit === undefined) return;
          cx.stop_propagation();
          menu(
            shown,
            { kind: TARGET.commit, sha: commit.sha, subject: commit.subject },
            sessions.get(shown.acting.top) ?? [],
          );
        })
        // A double click checks out the branch whose chip it lands on, else the commit.
        .on_mouse_down("left", (event) => {
          if (event.click_count !== DOUBLE_CLICK) return;
          const commit = commitAt(event);
          if (commit === undefined) return;
          checkOut(
            shown,
            graphCheckoutItem(
              (event.local_position?.x ?? 0) / zoomOf(),
              commit.sha,
              laid.chips.get(commit.sha) ?? [],
              lanes,
              (top) => sessions.get(top)?.length ?? 0,
              clickContext(shown, sessions.get(shown.acting.top) ?? []),
            ),
          );
        })
        .child(
          v_virtual_list(
            LIST.graph,
            rows.length,
            GRAPH.row,
            (index) => rows[index]?.sha ?? String(index),
            (range) =>
              rows.slice(range.start, range.end).map((row, offset) => {
                const commit = commits[range.start + offset];
                return div()
                  .w_full()
                  .h(GRAPH.row)
                  .cursor_pointer()
                  .child(
                    commitLine({
                      age:
                        commit === undefined ? "" : commitAge(commit.at, now),
                      author: commit?.author ?? "",
                      busy: busyAt(
                        busyOf(
                          busy,
                          commitSubjects(
                            row.sha,
                            laid.chips.get(row.sha) ?? [],
                          ),
                        ),
                        `busy-${row.sha}`,
                      ),
                      chips: laid.chips.get(row.sha) ?? [],
                      current: shown.acting.branch,
                      lanes,
                      row,
                      selected: detail?.commit.sha === row.sha,
                      sessionsAt: (top) => sessions.get(top) ?? [],
                      subject: commit?.subject ?? "",
                    }),
                  );
              }),
          )
            .track_scroll(graphScroll)
            .size_full()
            .on_item_click((key, cx) => {
              const commit = commits.find(({ sha }) => sha === key);
              if (commit !== undefined) select(shown, commit, cx);
            }),
        )
        .child(
          Scrollbar.vertical(LIST.graph)
            .viewport_from_layout()
            .absolute()
            .inset_0(),
        )
        .when(rows.length === 0, (el) =>
          el.child(
            div()
              .absolute()
              .top(12)
              .left(12)
              .child(
                text(
                  own && graph.done ? "No commit yet." : "Reading the graph…",
                  "ui",
                  12,
                  k.muted,
                ),
              ),
          ),
        )
    );
  };

  /** The diff of the commit picked, below the graph. */
  const detailPane = () => {
    const k = tokens();
    if (detail === null) return null;
    const { commit, rows, heights } = detail;
    // The panel places no comment on a commit's diff: those rows never come, and draw as nothing.
    const none = () => div().h(0);
    /** Each row of a commit's diff drawn by its kind. @type {{ readonly [K in DetailRow["kind"]]: (row: Extract<DetailRow, { kind: K }>) => NativeElement }} */
    const DRAW = {
      comments: none,
      compose: none,
      file: ({ file }) =>
        div()
          .w_full()
          .h(ROW_HEIGHT.file)
          .pt(4)
          .cursor_pointer()
          .child(
            fileHeader({
              adds: file.adds,
              comments: 0,
              cutStart: `git-path-${file.path}`,
              dels: file.dels,
              open: !fileFolded(folds, file),
              path: file.path,
              status: file.status,
              viewed: div(),
            }),
          ),
      hunk: ({ header }) =>
        div().w_full().h(ROW_HEIGHT.hunk).child(hunkHead(header)),
      line: ({ file, line }) =>
        div()
          .w_full()
          .h(ROW_HEIGHT.line)
          .child(
            diffLine({
              ...line,
              runs: colours.runsOf(line),
              shift: shownShift(
                detailShifts.get(file.path) ?? 0,
                detailReach.get(file.path) ?? 0,
                detailRoom(),
              ),
            }),
          ),
      note: ({ words }) => noteLine(words, false),
      outdated: none,
    };
    /**
     * @template {DetailRow["kind"]} K
     * @param {Extract<DetailRow, { kind: K }>} row
     */
    const draw = (row) => DRAW[row.kind](row);
    return v_flex()
      .id("git-detail-box")
      .flex_none()
      .w_full()
      .h(Math.max(DETAIL_LEAST, height * DETAIL_SHARE))
      .border_t(2)
      .border_color(k.line)
      .child(
        h_flex()
          .flex_none()
          .items_start()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .child(
                commitMeta({
                  age: commitAge(commit.at, Date.now()),
                  author: commit.author,
                  parents: commit.parents.length,
                  sha: commit.sha,
                  subject: commit.subject,
                }),
              ),
          )
          .child(
            control(
              div().p(8).child(icon(ICON.close, k.muted)),
              "git-detail-close",
              (cx) => {
                closeDetail();
                cx.notify();
              },
            ),
          ),
      )
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .when(detail.loading || detail.error !== "", (el) =>
            el.child(
              div()
                .p(10)
                .child(
                  wrapped(
                    detail?.error || "Reading the diff…",
                    "ui",
                    12,
                    detail?.error ? k.failed : k.muted,
                  ),
                ),
            ),
          )
          .when(!detail.loading && detail.error === "", (el) =>
            el
              .child(
                v_virtual_list(
                  LIST.detail,
                  rows.length,
                  heights,
                  (index) => rows[index]?.key ?? String(index),
                  (range) => rows.slice(range.start, range.end).map(draw),
                )
                  .track_scroll(detailScroll)
                  .size_full()
                  .on_item_click((key, cx) => {
                    const row = rows.find((one) => one.key === key);
                    if (row?.kind !== "file") return;
                    folds = new Map([
                      ...folds,
                      [row.file.path, !fileFolded(folds, row.file)],
                    ]);
                    layDetail(detailFiles);
                    cx.notify();
                  }),
              )
              // Over the list, so it hears a wheel before the list does, which takes the event once it scrolls at
              // all: a sideways gesture over a line moves its file's code and stops there; any other goes on.
              .child(
                div()
                  .id("git-detail-side-scroll")
                  .absolute()
                  .inset_0()
                  .on_scroll_wheel((event, cx) => detailScrolled(event, cx)),
              )
              .child(
                Scrollbar.vertical(LIST.detail)
                  .viewport_from_layout()
                  .absolute()
                  .inset_0(),
              ),
          ),
      );
  };

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    const root = v_flex()
      .id("git-panel")
      .size_full()
      .min_h(0)
      .bg(k.bg1)
      .border(PANEL_BORDER)
      .border_color(k.line)
      .on_size_change((size, cx) => {
        // A size comes in window px; the panel is laid out in layout ones.
        const zoom = zoomOf();
        if (size.width / zoom === width && size.height / zoom === height)
          return;
        width = size.width / zoom;
        height = size.height / zoom;
        cx.notify();
      });
    const { forge, tree } = shownCheckouts();
    const shown = shownNow();
    if (shown === null)
      return root.child(
        emptyState({
          caption: "git",
          sub:
            forge === null
              ? "Open a forge to see its branches."
              : !forge.local
                ? "This forge is on another machine: its git is not read from here."
                : tree !== null && !tree.length
                  ? "This forge holds no git repository."
                  : "Its repositories are being read.",
          title:
            forge?.local === true && (tree === null || tree.length > 0)
              ? "reading the forge"
              : "no branches to show",
        }),
      );
    const options = sessionOptions(
      readAgents(),
      readTerminals(),
      shown.forge.spaces,
      readSpacesGit(),
    );
    const spaceOf = Object.fromEntries(
      readAgents().map((agent) => [agent.address, agent.space]),
    );
    const sessions = sessionsAt(options, spaceOf, readSpacesGit());
    const everyPane = panes();
    const strip = conflicts(
      shown,
      options.filter((option) =>
        everyPane.some((pane) => pane.terminal === option.terminal),
      ),
    );
    const below = detailPane();
    const busy = busyRows(running, readOrders(), {
      // Only this repository's graph: another's may still be in memory while this one's is read.
      commits: graph.repo === shown.repo ? graph.commits : [],
      refs: shown.refs,
      repo: shown.repo,
    });
    return root
      .child(header(shown, busy))
      .children(strip === null ? [] : [strip])
      .child(
        h_flex()
          .id("git-body")
          .flex_1()
          .min_h(0)
          .w_full()
          .on_size_change((size) => {
            bodyWidth = size.width / zoomOf();
          })
          // Followed wherever the pointer goes, the panel's edges and the window's past.
          .on_window_mouse_move((event, cx) => {
            if (grabbed === null) return;
            columnWidth = splitWidth(
              bodyWidth - event.local_position.x / zoomOf() - grabbed,
              bodyWidth,
            );
            cx.notify();
          })
          .on_window_mouse_up("left", () => endDrag())
          .child(graphList(shown, sessions, busy))
          .child(
            div()
              .id("git-split")
              .flex_none()
              .w(SPLIT.grip)
              .h_full()
              .cursor_col_resize()
              .hover((style) => style.bg(tokens().line))
              .on_mouse_down("left", (event, cx) => {
                cx.stop_propagation();
                // Where on the grip it was taken, from the column's edge: the column does not jump to the pointer.
                grabbed =
                  SPLIT.grip - (event.local_position?.x ?? 0) / zoomOf();
              }),
          )
          .child(column(shown, sessions, busy)),
      )
      .children(below === null ? [] : [below]);
  };

  return {
    close: () => {
      loading?.cancel();
      syncing?.cancel();
      graphScroll.release();
      columnScroll.release();
      columnKeys.release();
      detailScroll.release();
      search.release();
      sessionSearch.release();
    },
    render,
  };
};
