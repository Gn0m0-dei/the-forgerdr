// The Changes panel, in the place of the app's own: everything the shown forge holds uncommitted, at once, folding by
// repository, by checkout (the main one, each worktree, a submodule with changes) and by file, every file open but one
// of more than a thousand lines, which starts folded and says why, drawn as the review round's diff is (design 06).
// The pointer over a line shows a +; a click there opens a field to comment on it, as on a pull request. A comment is
// the human's own words and stays, through the panel shutting and the app restarting, until it is discarded with its ✕
// or sent: Send comments types every one of the forge's, in one prompt, into the AI session picked from the forge's (a
// list to search), and only then are they gone. What comes of them is talked over in that session.
// The list is a virtual one: only the rows on screen are drawn, whatever the diff's length. Its rows take no handler
// of their own (gpui-kit refuses them there), so one click handler for the list tells the row by its key, and what
// was pressed in it (a comment's ✕, a checkout's tools, a file's IDE button, the buttons of the field a comment is
// written in, which is a row too, a line's numbers and its discard button) by where the press landed (changes.js
// rowPart).
// Lines of a file are chosen as files in a list are: a click on a line's numbers takes it alone, Shift a range, the
// primary key one in or out (changes.js chooseLine); the list then has the keyboard, for Delete and Esc.
// A right click on a file's head throws away its changes, on a hunk's head or one of its lines that hunk, on a line
// chosen the lines chosen, as a line's discard button does, after the Git panel's dialog asks (git-ask.js): it names
// what goes and the AI session at work there, and refuses a file the IDE holds unsaved. Its yes comes back here, which
// holds what goes, and the panel runs it through forge-git.sh, which keeps a copy first: the panel's head tells where,
// or the dialog what failed.
// The session bar's copy reads the forge (bridges/changes.js), so this copy shows what it published and reads the diffs
// of the checkouts unfolded here. Their code is coloured by its syntax a few hunks at a time, those on screen first, in
// tasks (highlight.js): a hunk draws plain until its colours are ready.

// biome-ignore lint/style/useNodejsImportProtocol: the herdr runtime names its module "crypto", not "node:crypto"
import { randomUUID } from "crypto";
import {
  h_flex,
  Input,
  InputState,
  Scrollbar,
  Textarea,
  TextareaState,
  VirtualListScrollHandle,
  v_flex,
  v_virtual_list,
} from "gpui-base";
import { div } from "gpui-kit";
import { checking, panes, spaces } from "herdr";
import {
  askChanges,
  changeComments,
  discardChange,
  readChanges,
  readComments,
  readDiff,
  tookDiscard,
} from "../bridges/changes.js";
import { readFolders, readSpacesGit } from "../bridges/git.js";
import { openInIde, readIdeUnsaved } from "../bridges/ide.js";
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
  carryChoice,
  changesPrompt,
  checkoutsOf,
  checkoutsToRead,
  choosable,
  chooseLine,
  commentsIn,
  discardAsk,
  discardDone,
  discardOf,
  discardRefusal,
  dropWords,
  fileKey,
  heldUnsaved,
  isChosen,
  LINE_PICK,
  layoutRows,
  lineDiscard,
  linePick,
  listedSpots,
  matchSessions,
  openAtFirst,
  opensInIde,
  panelRows,
  pinnedHeads,
  ROW_HEIGHT,
  ROW_PART,
  readNext,
  rowAt,
  rowPart,
  sessionOptions,
  sessionsInFolders,
  shownForge,
  startRound,
  summaryOf,
  withBody,
  withComment,
  withoutComments,
  withoutSent,
  workingOn,
  ZONE,
} from "../changes.js";
import { counted } from "../format.js";
import { discardFailure, sessionsAt } from "../git-panel.js";
import { colourer, colourRange } from "../highlight.js";
import {
  IDE_LABEL,
  ideCheckoutAt,
  ideCheckouts,
  ideOn,
  liveIdes,
} from "../ide.js";
import { primaryHeld, saveUnlessShift } from "../input.js";
import { KEY_BUTTON, keyButton } from "../kit/buttons.js";
import {
  COMMENT_INDENT,
  checkoutHead,
  draftComment,
  foldMark,
  headTool,
  noteLine,
  repoHead,
  sessionChoice,
  sessionRow,
} from "../kit/changes.js";
import { control } from "../kit/control.js";
import { emptyState } from "../kit/panels.js";
import { diffLine, fileHeader, hunkHead } from "../kit/review.js";
import { ICON, iconButton } from "../kit/sprites.js";
import { fill, text, wrapped } from "../kit/text.js";
import { DIM, tokens, withAlpha } from "../kit/tokens.js";
import {
  codeRoom,
  lineSpot,
  longestLine,
  sendableTo,
  shownShift,
  sideDelta,
  sideScroll,
} from "../round.js";
import { SIDE_PANEL } from "../sessions.js";
import { openGitAsk } from "./git-ask.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("gpui-kit").NativeElement} NativeElement */
/** @typedef {import("../changes.js").ChangeComment} ChangeComment */
/** @typedef {import("../changes.js").CommentDraft} CommentDraft */
/** @typedef {import("../changes.js").Discard} Discard */
/** @typedef {import("../changes.js").LineChoice} LineChoice */
/** @typedef {import("../changes.js").LineRow} LineRow */
/** @typedef {import("../changes.js").Loaded} Loaded */
/** @typedef {import("../changes.js").LoaderParts} LoaderParts */
/** @typedef {import("../changes.js").PanelRow} PanelRow */
/** @typedef {import("../changes.js").SessionOption} SessionOption */
/** @typedef {import("../changes.js").ShownForge} ShownForge */
/** @typedef {import("../changes.js").TreeRepo} TreeRepo */
/** @typedef {import("../highlight.js").HunkSpot} HunkSpot */
/** @typedef {import("./role.js").Role} Role */

const LIST = "changes-rows";
// The session picked last, kept for the next time the panel opens.
const SESSION_KEY = "changes.session";
// How often the panel looks at what the session bar's copy published.
const SYNC_EVERY = 500;
// What the panel measures a comment's lines by: how wide a character of its words is, and what its frame takes of the
// panel's width.
const COMMENT = Object.freeze({ char: 7.5, frame: 80, least: 20 });
// The panel's width before it is measured.
const WIDTH = 368;
// How many lines the field a comment is written in shows.
const EDITOR_LINES = 4;
// How often the panel looks at how far the list was scrolled, to pin the heads of where it is.
const PIN_EVERY = 120;

/**
 * A comment being written: the line it is on; its id when it is one already kept, whose words are being changed.
 * @typedef {{ on: Omit<CommentDraft, "body">, id: string | null }} Editing
 */

/**
 * The discard the dialog asks about, and the id its yes comes back under.
 * @typedef {{ id: string, discard: Discard }} AskedDiscard
 */

/** @returns {string} the session picked last, "" for none */
const storedSession = () => {
  try {
    return localStorage.getItem(SESSION_KEY) ?? "";
  } catch {
    return "";
  }
};

/** @param {string} terminal */
const storeSession = (terminal) => {
  try {
    localStorage.setItem(SESSION_KEY, terminal);
  } catch {
    // Storage is away: the panel remembers for this run only.
  }
};

/** @param {TreeRepo[] | null} tree a forge's, null before it is read @returns {string[]} its checkouts, by folder */
const topsIn = (tree) => checkoutsOf(tree ?? []).map(({ top }) => top);

/**
 * Where a line's row shows its hunk and its line, for its colours; other rows show none.
 * @param {PanelRow} row
 * @returns {HunkSpot[]}
 */
const spotOf = (row) =>
  row.kind === "line"
    ? [{ at: row.at, hunk: row.hunk, path: row.path, scope: row.top }]
    : [];

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const changes = (cx) => {
  /** @type {string | null} the forge the folds below are for */
  let foldsFor = null;
  // The space whose checkout was last unfolded for being shown.
  let unfoldedFor = "";
  /** @type {Set<string>} the repositories folded, by name */
  let shutRepos = new Set();
  /** @type {Set<string>} the checkouts unfolded, by folder */
  let openTops = new Set();
  /** @type {Map<string, boolean>} the files folded (true) or unfolded by hand (false), by fileKey */
  let folds = new Map();
  /** @type {Map<string, Loaded>} by checkout folder */
  const loaded = new Map();
  /** @type {Editing | null} */
  let editing = null;
  let picked = storedSession();
  let picking = false;
  // How many of the human's commands are at work.
  let working = 0;
  let notice = "";
  let failed = "";
  // Whether the comments are on their way to a session.
  let sending = false;
  let width = WIDTH;
  // Where the last press landed in the list, in layout px, and whether Shift and the primary key were held: what was
  // pressed in a row is told by it.
  let pressed = { primary: false, shift: false, x: 0, y: 0 };
  /** @type {LineChoice | null} the lines chosen to discard */
  let choice = null;
  // The list's keys, which have the keyboard once lines are chosen: Delete discards them, Esc lets them go.
  const listKeys = cx.focus_handle();
  /** @type {AskedDiscard | null} */
  let asked = null;
  const composer = TextareaState.new({
    placeholder: "Comment on this line…",
    rows: EDITOR_LINES,
  });
  const search = InputState.new({ placeholder: "Search the sessions…" });
  search.on("change", (_event, cx) => cx.notify());

  /** @returns {ShownForge | null} */
  const forgeNow = () => shownForge(spaces(), readSpacesGit(), readFolders());

  /** The forge's checkouts as the session bar's copy read them; none until it has read this forge. */
  const treeNow = () => {
    const forge = forgeNow();
    const read = readChanges();
    return forge !== null && read?.forge === forge.key ? read.tree : null;
  };

  // The rows drawn last, kept while nothing they are made of changed: a redraw for a hover costs no new list.
  // `changed` counts what changed here; the forge's read and the comments tell the rest.
  let changed = 0;
  /**
   * The list as drawn: its rows, laid out, and what they were made of.
   * @typedef {{ key: string, rows: PanelRow[] } & import("../changes.js").RowsLayout} Drawn
   */
  /** @type {Drawn | null} */
  let drawn = null;
  // How far each file's code is scrolled sideways, and how far its longest line reaches, in characters: by fileKey.
  /** @type {Map<string, number>} */
  let shifts = new Map();
  /** @type {Map<string, number>} */
  let reach = new Map();
  const scroll = VirtualListScrollHandle.new();
  const colours = colourer(logError);
  /** @type {number[]} the heads pinned over the list's top, by row index (changes.js pinnedHeads) */
  let pins = [];

  /** Finds the heads to pin where the list is scrolled now; whether they changed. */
  const repin = () => {
    const next =
      drawn === null ? [] : pinnedHeads(drawn, drawn.rows, scroll.offset().y);
    const moved = next.join() !== pins.join();
    pins = next;
    return moved;
  };

  /** The list's lines, as drawn. @returns {LineRow[]} */
  const lineRows = () =>
    (drawn?.rows ?? []).filter(
      /** @returns {row is LineRow} */ (row) => row.kind === "line",
    );

  /**
   * Makes the list again when something it is made of changed; whether it did. Never from render: a long diff takes
   * longer to lay out in rows than the app gives a render, so every handler, timer and task that changes what the
   * list shows calls this, and render draws what is there.
   */
  const remake = () => {
    const forge = forgeNow();
    const comments =
      forge === null ? [] : commentsIn(readComments(), forge.key);
    const columns = Math.max(
      COMMENT.least,
      Math.floor((width - COMMENT.frame) / COMMENT.char),
    );
    const key = [
      changed,
      readChanges()?.at ?? 0,
      columns,
      ...comments.map((comment) => `${comment.id}:${comment.body}`),
    ].join("|");
    if (drawn?.key === key) return false;
    {
      const rows = panelRows({
        columns,
        comments,
        composing: editing?.id === null ? editing.on : null,
        editing: editing?.id ?? null,
        folds,
        loaded,
        openTops,
        shutRepos,
        tree: treeNow() ?? [],
      });
      drawn = { key, rows, ...layoutRows(rows) };
      if (choice !== null) choice = carryChoice(choice, lineRows());
      colours.follow(rows.flatMap(listedSpots));
      reach = new Map(
        rows.flatMap((row) =>
          row.kind === "file"
            ? [[fileKey(row.top, row.file.path), longestLine(row.file)]]
            : [],
        ),
      );
      // A file no longer shown forgets where it was scrolled.
      shifts = new Map([...shifts].filter(([key]) => reach.has(key)));
    }
    repin();
    return true;
  };

  // One loader: it reads the diffs of the checkouts unfolded whenever something nudges it, and never two at once. A
  // nudge that comes while it reads waits in `stale` for the next round.
  let stale = false;
  /** @type {(() => void) | null} set while the loader rests, until a nudge */
  let wake = null;
  const nudge = () => {
    stale = true;
    wake?.();
  };
  /**
   * The checkouts the loader reads; none while the panel is out of sight: the copy lives on behind the one that shows.
   * @param {string[]} tops the forge's
   * @param {number} at the forge's read
   */
  const toRead = (tops, at) =>
    panelOnShow() === SIDE_PANEL.changes
      ? checkoutsToRead(tops, openTops, loaded, at)
      : [];
  // What the session bar's copy published last, as this copy saw it: a new read means the diffs are read again.
  let seen = 0;
  // Whether the panel was on show at the last look.
  let shown = false;
  /** @type {Omit<LoaderParts, "rest">} */
  const loader = {
    loaded,
    readDiff,
    readForge: () => ({
      at: readChanges()?.at ?? 0,
      tops: topsIn(treeNow()),
    }),
    remake: () => {
      changed += 1;
      remake();
    },
    report: logError,
    toRead,
  };
  const loading = checking()
    ? null
    : cx.spawn(async (task) => {
        /** @type {LoaderParts} */
        const reading = { ...loader, rest: () => task.sleep(0) };
        for (;;) {
          stale = false;
          const round = startRound(loader);
          // The task's context stays out of the loader's tries: it throws once the build reloads or the copy closes,
          // which is what ends this loop.
          while (round !== null && (await readNext(round, reading)))
            task.notify();
          if (stale) continue;
          await new Promise((resolve) => {
            wake = () => resolve(undefined);
          });
          wake = null;
        }
      });
  const syncing = checking()
    ? null
    : cx.timer.every(SYNC_EVERY, (cx) => {
        if (asked !== null && tookDiscard(asked.id)) {
          const { discard } = asked;
          asked = null;
          discardNow(discard, cx);
        }
        const at = readChanges()?.at ?? 0;
        const forge = forgeNow();
        const tree = treeNow();
        const moved = forge !== null && tree !== null && forge.key !== foldsFor;
        if (forge !== null && tree !== null && moved) {
          // Another forge: everything folds again.
          foldsFor = forge.key;
          unfoldedFor = "";
          openTops = new Set();
          shutRepos = new Set();
          folds = new Map();
          editing = null;
        }
        // The checkout the shown space works in unfolds when that space is shown; what the human unfolded stays.
        const stepped =
          forge !== null && tree !== null && forge.shown !== unfoldedFor;
        if (forge !== null && tree !== null && stepped) {
          unfoldedFor = forge.shown;
          const shown = spaces().find((space) => space.id === forge.shown);
          const first = openAtFirst(
            tree,
            shown === undefined ? "" : placeOf(shown),
          );
          if (first !== null) openTops = new Set([...openTops, first]);
        }
        if (at !== seen || moved || stepped) {
          seen = at;
          changed += 1;
          nudge();
        }
        // Back on show: what changed meanwhile is read now.
        const showing = panelOnShow() === SIDE_PANEL.changes;
        if (showing && !shown) nudge();
        shown = showing;
        // So no checkout stays on `reading its changes…`.
        if (
          wake !== null &&
          showing &&
          checkoutsToRead(topsIn(tree), openTops, loaded, at).length > 0
        )
          nudge();
        // The comments and the forge's read come from other copies: the list follows them here.
        if (remake()) cx.notify();
      });

  /** Colours the hunks on screen, and the ones just under them, while the panel shows. @param {AsyncContext} cx */
  const colourShown = (cx) => {
    if (drawn === null || panelOnShow() !== SIDE_PANEL.changes) return;
    const { start, end } = colourRange(
      drawn.tops,
      scroll.offset().y,
      scroll.viewport_size().height,
    );
    colours.tick(cx, drawn.rows.slice(start, end).flatMap(spotOf));
  };

  // The pinned heads and the syntax colours follow the scroll: nothing tells when the list moved, so this looks, and
  // redraws only when the heads to pin are others; the colours redraw as they come.
  const pinning = checking()
    ? null
    : cx.timer.every(PIN_EVERY, (cx) => {
        if (repin()) cx.notify();
        colourShown(cx);
      });

  /** Redraws after something the list is made of changed here. @param {Context} cx */
  const redraw = (cx) => {
    changed += 1;
    remake();
    cx.notify();
  };

  /** @param {(task: AsyncContext) => Promise<string | null>} work @param {string} done @param {Context} cx */
  const act = (work, done, cx) => {
    working += 1;
    failed = "";
    notice = "";
    cx.spawn(async (task) => {
      const refused = await work(task);
      working -= 1;
      failed = refused ?? "";
      notice = refused === null ? done : "";
      remake();
      task.notify();
    });
    cx.notify();
  };

  /** @param {Set<string>} set @param {string} key */
  const toggled = (set, key) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };

  /** @param {Editing} next @param {string} words @param {Context} cx */
  const edit = (next, words, cx) => {
    editing = next;
    composer.set_value(words);
    composer.focus();
    redraw(cx);
  };

  /** @param {Context} cx */
  const stopEditing = (cx) => {
    editing = null;
    composer.set_value("");
    redraw(cx);
  };

  /** @param {Context} cx */
  const saveComment = (cx) => {
    const body = composer.value().trim();
    if (editing === null || body === "") return;
    const { on, id } = editing;
    stopEditing(cx);
    act(
      () =>
        changeComments((kept) =>
          id === null
            ? withComment(kept, { ...on, body }, randomUUID())
            : withBody(kept, id, body),
        ),
      "",
      cx,
    );
  };
  composer.on("submit", saveUnlessShift(composer, saveComment));

  /** @param {string} id @param {Context} cx */
  const discard = (id, cx) => {
    if (editing?.id === id) stopEditing(cx);
    act(() => changeComments((kept) => withoutComments(kept, [id])), "", cx);
  };

  /**
   * A trackpad or a wheel over a file's lines scrolls its code sideways (round.js sideScroll); its numbers stay, and the
   * other files keep where they were.
   * @param {import("gpui-kit").ScrollWheelEvent} event
   * @param {Context} cx
   */
  const scrolled = (event, cx) => {
    if (drawn === null) return;
    const zoom = zoomOf();
    const down = (event.local_position?.y ?? 0) / zoom + scroll.offset().y;
    const row = drawn.rows[rowAt(drawn.tops, down)];
    if (row?.kind !== "line") return;
    const moved = sideDelta(
      { x: event.delta.x / zoom, y: event.delta.y / zoom },
      event.modifiers.shift,
    );
    if (moved === 0) return;
    // Sideways: the list stays where it is.
    cx.stop_propagation();
    const key = fileKey(row.top, row.path);
    const longest = reach.get(key) ?? 0;
    const room = codeRoom(width, true, true);
    const was = shownShift(shifts.get(key) ?? 0, longest, room);
    const now = sideScroll(was, moved, longest, room);
    if (now === was) return;
    shifts = new Map([...shifts, [key, now]]);
    cx.notify();
  };

  /**
   * Opens a file in the IDE, on its checkout; a submodule's on its superproject's, which the IDE edits it from.
   * @param {string} top the file's checkout
   * @param {string} path the file's, in it
   */
  const openFile = (top, path) =>
    openInIde(
      ideCheckoutAt(ideCheckouts(treeNow() ?? []), top) ?? top,
      `${top}/${path}`,
    );

  /**
   * What a click on a row does: a repository, a checkout and a file fold, and a file's IDE button opens it there; a
   * line's numbers, or a line with Shift or the primary key held, choose lines (changes.js linePick), its discard
   * button asks to throw them away, and the rest of it takes a comment, letting the lines chosen go and starting a
   * range there; a comment's ✕ discards it, and the rest of it opens its words to change them.
   * @param {string} key the row's
   * @param {ShownForge} forge the shown forge
   * @param {Context} cx
   */
  const clicked = (key, forge, cx) => {
    const row = drawn?.byKey.get(key);
    if (drawn === null || row === undefined) return;
    // Where in the row the press landed: from its right end, from its top as the list is scrolled now, and from its
    // start.
    const top = drawn.tops[drawn.rows.indexOf(row)] ?? 0;
    const part = rowPart(
      row,
      width - pressed.x,
      pressed.y - (top - scroll.offset().y),
      pressed.x,
    );
    const pick = linePick(part, pressed);
    if (row.kind === "repo") {
      shutRepos = toggled(shutRepos, row.name);
      redraw(cx);
    } else if (row.kind === "checkout") {
      if (part === ROW_PART.body) foldCheckout(row.checkout.top, cx);
      else foldFiles(row.checkout.top, part === ROW_PART.fold, cx);
    } else if (row.kind === "file") {
      if (part === ROW_PART.ide) openFile(row.top, row.file.path);
      else {
        folds = new Map([
          ...folds,
          [fileKey(row.top, row.file.path), row.open],
        ]);
        redraw(cx);
      }
    } else if (row.kind === "line" && part === ROW_PART.drop) {
      const discard = lineDiscard(row, choice, lineRows());
      if (discard !== null) askDiscard(discard, forge, cx);
    } else if (row.kind === "line" && pick !== null) {
      choice = chooseLine(choice, row, pick, lineRows());
      listKeys.focus();
      redraw(cx);
    } else if (row.kind === "line") {
      choice = chooseLine(choice, row, LINE_PICK.start, lineRows());
      const spot = lineSpot(row.line);
      const checkout = checkoutsOf(treeNow() ?? []).find(
        ({ top }) => top === row.top,
      );
      edit(
        {
          id: null,
          on: {
            forge: forge.key,
            line: spot.number,
            path: row.path,
            side: spot.side,
            // A submodule's path is its repository's word, not the user's: the prompt tells it apart.
            ...(checkout?.submodule === true ? { sub: checkout.label } : {}),
            text: row.line.text,
            top: row.top,
          },
        },
        "",
        cx,
      );
    } else if (row.kind === "writing") {
      if (part === ROW_PART.close) stopEditing(cx);
      else if (part === ROW_PART.discard && row.id !== null)
        discard(row.id, cx);
      else if (part === ROW_PART.save) saveComment(cx);
    } else if (row.kind === "comment") {
      if (part === ROW_PART.close) discard(row.comment.id, cx);
      else edit({ id: row.comment.id, on: row.comment }, row.comment.body, cx);
    }
  };

  /**
   * Folds every file of a checkout, or unfolds them all.
   * @param {string} top the checkout's folder
   * @param {boolean} shut
   * @param {Context} cx
   */
  const foldFiles = (top, shut, cx) => {
    const files = loaded.get(top)?.diff?.files ?? [];
    folds = new Map([
      ...folds,
      ...files.map(
        /** @returns {[string, boolean]} */ (file) => [
          fileKey(top, file.path),
          shut,
        ],
      ),
    ]);
    redraw(cx);
  };

  /** @param {string} top a checkout's folder @param {Context} cx */
  const foldCheckout = (top, cx) => {
    openTops = toggled(openTops, top);
    nudge();
    redraw(cx);
  };

  /**
   * The AI session at work where a discard in a checkout changes files, by its title (changes.js workingOn).
   * @param {ShownForge} forge
   * @param {string} top
   */
  const workingNow = (forge, top) => {
    const agents = readAgents();
    const places = readSpacesGit();
    const options = sessionOptions(
      agents,
      readTerminals(),
      forge.spaces,
      places,
    );
    const spaceOf = Object.fromEntries(
      agents.map((agent) => [agent.address, agent.space]),
    );
    return workingOn(checkoutsOf(treeNow() ?? []), top, {
      at: sessionsAt(options, spaceOf, places),
      inFolders: sessionsInFolders(options, spaceOf, places, readFolders()),
    });
  };

  /**
   * Whether the IDE holds a file unsaved: the live ttt open on its checkout lists it, a submodule's file on its
   * superproject's, which the IDE edits it from.
   * @param {Discard} discard
   */
  const unsavedNow = ({ file, top }) =>
    heldUnsaved(
      ideOn(
        liveIdes(readTerminals()),
        readIdeUnsaved(),
        ideCheckoutAt(ideCheckouts(treeNow() ?? []), top) ?? top,
      ),
      `${top}/${file.path}`,
    );

  /**
   * Says in the dialog why a discard does not go.
   * @param {Discard} discard
   * @param {string} why
   */
  const refuse = (discard, why) =>
    openGitAsk({
      failure: discardFailure(discard, why),
      folder: discard.top,
      kind: "failed",
      retry: [],
      space: "",
    });

  /**
   * Asks before a discard, or says why it is refused (changes.js discardAsk).
   * @param {Discard} discard
   * @param {ShownForge} forge
   * @param {Context} cx
   */
  const askDiscard = (discard, forge, cx) => {
    const ask = discardAsk(discard, {
      agent: workingNow(forge, discard.top),
      unsaved: unsavedNow(discard),
    });
    if ("refused" in ask) {
      refuse(discard, ask.refused);
      return;
    }
    // A yes the timer has not taken yet belongs to the question this one replaces: it still runs.
    if (asked !== null && tookDiscard(asked.id)) discardNow(asked.discard, cx);
    asked = { discard, id: randomUUID() };
    openGitAsk({ id: asked.id, kind: "discard", words: ask.words });
  };

  /**
   * What a right click on a row of the list does: asks before throwing away what the row offers, when it offers any.
   * @param {string} key the row's
   * @param {ShownForge} forge
   * @param {Context} cx
   */
  const rightClicked = (key, forge, cx) => {
    const row = drawn?.byKey.get(key);
    const discard =
      row?.kind === "line" && isChosen(choice, row)
        ? lineDiscard(row, choice, lineRows())
        : row === undefined
          ? null
          : discardOf(row);
    if (discard !== null) askDiscard(discard, forge, cx);
  };

  /**
   * What a key does on the list once lines are chosen: Delete or Backspace asks to throw them away, Esc lets them go.
   * @param {import("gpui-kit").KeyEvent} event
   * @param {ShownForge} forge
   * @param {Context} cx
   */
  const keyed = (event, forge, cx) => {
    if (choice === null || choice.keys.size === 0) return;
    if (event.key === "escape") {
      choice = null;
      redraw(cx);
    } else if (event.key === "delete" || event.key === "backspace") {
      const one = lineRows().find((row) => isChosen(choice, row));
      const discard =
        one === undefined ? null : lineDiscard(one, choice, lineRows());
      if (discard !== null) askDiscard(discard, forge, cx);
    } else return;
    cx.stop_propagation();
  };

  /**
   * Runs the discard the dialog said yes to, unless the IDE came to hold its file unsaved while it asked (changes.js
   * discardRefusal): the panel's head tells where its copy went, the dialog why nothing went. The checkout is read
   * again at once, as its watch may be one the app could not keep.
   * @param {Discard} discard
   * @param {Context | AsyncContext} cx
   */
  const discardNow = (discard, cx) => {
    const refused = discardRefusal(unsavedNow(discard));
    if (refused !== null) {
      refuse(discard, refused);
      return;
    }
    working += 1;
    failed = "";
    notice = "";
    cx.spawn(async (task) => {
      const done = await discardChange(discard);
      working -= 1;
      if ("kept" in done) notice = discardDone(discard, done.kept);
      else
        openGitAsk({
          failure: done.failure,
          folder: discard.top,
          kind: "failed",
          retry: [],
          space: "",
        });
      askChanges();
      task.notify();
    });
    cx.notify();
  };

  /** @param {SessionOption} option @param {Context} cx */
  const pick = (option, cx) => {
    if (!option.sendable) return;
    picked = option.terminal;
    storeSession(picked);
    picking = false;
    search.set_value("");
    cx.notify();
  };

  /**
   * Sends every comment of the forge to the session picked, in one prompt, and only then takes them away: the ones
   * sent, so one saved meanwhile stays.
   * @param {SessionOption} to
   * @param {ChangeComment[]} comments the forge's
   * @param {Context} cx
   */
  const send = (to, comments, cx) => {
    if (working > 0 || comments.length === 0) return;
    const sent = `${counted(comments.length, "comment", "comments")} sent to ${to.title}`;
    // The send waits while a draft is being typed in that session: the panel says it is on its way.
    sending = true;
    act(
      async () => {
        const refused = await sendToAgent(to.terminal, changesPrompt(comments));
        sending = false;
        if (refused !== null) return refused;
        const kept = await changeComments((all) => withoutSent(all, comments));
        return kept === null
          ? null
          : `${sent}, but they stay listed here (${kept}): discard them, or they go again`;
      },
      sent,
      cx,
    );
  };

  /**
   * Whether the field a comment is written in is open under a line.
   * @param {LineRow} row
   */
  const writtenOn = (row) => {
    if (editing === null) return false;
    const { on } = editing;
    const spot = lineSpot(row.line);
    return (
      on.top === row.top &&
      on.path === row.path &&
      on.side === spot.side &&
      on.line === spot.number
    );
  };

  /** @param {NativeElement} element @param {PanelRow} row a row the pointer can act on */
  const pointed = (element, row) =>
    div().w_full().h(row.height).cursor_pointer().child(element);

  /** Draws a row: no handler in it, the list's own tells its click. @param {PanelRow} row */
  const draw = (row) => {
    const k = tokens();
    if (row.kind === "repo")
      return pointed(repoHead(row.name, row.files, row.open), row);
    if (row.kind === "checkout")
      return pointed(
        checkoutHead({
          comments: row.comments,
          files: row.checkout.files,
          label: row.checkout.label,
          main: row.checkout.main,
          open: row.open,
          submodule: row.checkout.submodule,
          tools: row.open
            ? [
                foldMark("+").id(`changes-unfold-${row.key}`),
                foldMark("−").id(`changes-fold-${row.key}`),
              ]
            : [],
        }),
        row,
      );
    if (row.kind === "file")
      return div()
        .w_full()
        .h(row.height)
        .pt(ZONE.fileTop)
        .cursor_pointer()
        .child(
          fileHeader({
            adds: row.file.adds,
            comments: row.comments,
            cutStart: `changes-path-${row.key}`,
            dels: row.file.dels,
            open: row.open,
            path: row.file.path,
            status: row.file.status,
            viewed: opensInIde(row.file)
              ? headTool(IDE_LABEL.panel, ZONE.ide).id(`changes-ide-${row.key}`)
              : div(),
          }),
        );
    if (row.kind === "hunk")
      return div().w_full().h(row.height).child(hunkHead(row.header));
    if (row.kind === "line")
      return pointed(
        diffLine({
          ...row.line,
          chosen: isChosen(choice, row),
          drops: true,
          ...(choosable(row)
            ? {
                drop: {
                  id: `changes-drop-${row.key}`,
                  words: dropWords(row, choice),
                },
              }
            : {}),
          held: writtenOn(row),
          plus: `changes-plus-${row.key}`,
          runs: colours.runsOf(row.line),
          shift: shownShift(
            shifts.get(fileKey(row.top, row.path)) ?? 0,
            reach.get(fileKey(row.top, row.path)) ?? 0,
            codeRoom(width, true, true),
          ),
        }),
        row,
      );
    if (row.kind === "comment")
      return div()
        .w_full()
        .h(row.height)
        .overflow_hidden()
        .cursor_pointer()
        .child(
          draftComment({
            body: row.comment.body,
            close: iconButton(ICON.close, k.muted),
            outdated: row.outdated,
            where: `${row.away ? `${row.comment.path} · ` : ""}${row.comment.side} line ${row.comment.line}`,
          }),
        );
    if (row.kind === "writing")
      return h_flex()
        .w_full()
        .h(row.height)
        .items_start()
        .pl(COMMENT_INDENT)
        .pr(ZONE.editorPad)
        .py(6)
        .bg(withAlpha(k.accent, 0.12))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .h_full()
            .px(8)
            .py(4)
            .bg(k.bg0)
            .border(2)
            .border_color(k.accent)
            .child(
              Textarea.new(composer).size_full().text_size(13).text_color(k.fg),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .w(ZONE.save)
            .justify_end()
            .cursor_pointer()
            .child(keyButton(KEY_BUTTON.primary, "Save")),
        )
        .when(row.id !== null, (el) =>
          el.child(
            h_flex()
              .flex_none()
              .w(ZONE.discard)
              .justify_end()
              .cursor_pointer()
              .child(keyButton(KEY_BUTTON.ghost, "Discard")),
          ),
        )
        .child(
          h_flex()
            .flex_none()
            .w(ZONE.cancel)
            .h(28)
            .items_center()
            .justify_end()
            .cursor_pointer()
            .child(iconButton(ICON.close, k.muted)),
        );
    return noteLine(row.words, row.failed);
  };

  /**
   * After a pinned head folded what is under it: scrolls the list so that head stays where it was pinned, with what
   * comes after it right below, instead of wherever the shorter list would leave the view.
   * @param {string} key the head's row
   * @param {number} above how much of the list's top the heads pinned over it take
   */
  const settle = (key, above) => {
    if (drawn === null) return;
    const head = drawn.rows.findIndex((row) => row.key === key);
    if (head === -1) return;
    // The list scrolls to a row's top, so to the row that reaches just above the head's place.
    scroll.scroll_to_item(
      Math.max(0, rowAt(drawn.tops, (drawn.tops[head] ?? 0) - above)),
      "top",
    );
  };

  /**
   * The heads pinned over the list's top while it is scrolled past them: the repository, the checkout and the file of
   * what shows there, each under the one before, so what is being read can be folded without scrolling back. They
   * are no rows of the list, so each takes its own clicks; a file's takes its right click too, as its row does.
   * @param {Drawn} list
   * @param {ShownForge} forge
   * @returns {NativeElement[]}
   */
  const pinned = (list, forge) => {
    const k = tokens();
    /** @type {NativeElement[]} */
    const heads = [];
    const [repoAt = -1, checkoutAt = -1, fileAt = -1] = pins;
    const repo = list.rows[repoAt];
    if (repo?.kind !== "repo") return heads;
    heads.push(
      control(
        repoHead(repo.name, repo.files, repo.open),
        "changes-pinned-repo",
        (cx) => {
          shutRepos = toggled(shutRepos, repo.name);
          redraw(cx);
          settle(repo.key, 0);
        },
      ),
    );
    const checkout = list.rows[checkoutAt];
    if (checkout?.kind !== "checkout") return heads;
    const { top } = checkout.checkout;
    heads.push(
      control(
        checkoutHead({
          comments: checkout.comments,
          files: checkout.checkout.files,
          label: checkout.checkout.label,
          main: checkout.checkout.main,
          open: checkout.open,
          submodule: checkout.checkout.submodule,
          tools: checkout.open
            ? [
                control(foldMark("+"), "changes-pinned-unfold", (cx) =>
                  foldFiles(top, false, cx),
                ),
                control(foldMark("−"), "changes-pinned-fold", (cx) =>
                  foldFiles(top, true, cx),
                ),
              ]
            : [],
        }),
        "changes-pinned-checkout",
        (cx) => {
          foldCheckout(top, cx);
          settle(checkout.key, ROW_HEIGHT.repo);
        },
      ),
    );
    const file = list.rows[fileAt];
    if (file?.kind !== "file") return heads;
    heads.push(
      control(
        div()
          .w_full()
          .h(ROW_HEIGHT.file)
          .pt(ZONE.fileTop)
          .bg(k.bg1)
          .child(
            fileHeader({
              adds: file.file.adds,
              comments: file.comments,
              cutStart: "changes-pinned-path",
              dels: file.file.dels,
              open: file.open,
              path: file.file.path,
              status: file.file.status,
              viewed: opensInIde(file.file)
                ? control(
                    headTool(IDE_LABEL.panel, ZONE.ide),
                    "changes-pinned-ide",
                    () => openFile(file.top, file.file.path),
                  )
                : div(),
            }),
          ),
        "changes-pinned-file",
        (cx) => {
          folds = new Map([
            ...folds,
            [fileKey(file.top, file.file.path), file.open],
          ]);
          redraw(cx);
          settle(file.key, ROW_HEIGHT.repo + ROW_HEIGHT.checkout);
        },
      ).on_mouse_down("right", (_event, cx) => {
        cx.stop_propagation();
        if (file.discard !== null) askDiscard(file.discard, forge, cx);
      }),
    );
    return heads;
  };

  /**
   * Why the comments cannot be sent now, for the human to act on; "" when they can, or there is none to send.
   * @param {SessionOption[]} options
   * @param {SessionOption | null} to
   * @param {number} comments
   */
  const held = (options, to, comments) => {
    if (comments === 0 || to !== null) return "";
    const option = options.find((one) => one.terminal === picked);
    if (picked === "") return "Pick the session the comments go to.";
    if (option === undefined)
      return "The session picked is gone: pick another.";
    return option.sendable
      ? "The session picked has no agent at its prompt now: pick another."
      : "The session picked waits on you: answer it first, or pick another.";
  };

  /**
   * @param {SessionOption[]} options
   * @param {SessionOption | null} to
   * @param {ChangeComment[]} comments the forge's
   */
  const picker = (options, to, comments) => {
    const k = tokens();
    const found = matchSessions(options, search.value());
    const why = held(options, to, comments.length);
    return v_flex()
      .flex_none()
      .gap(4)
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(
            control(
              sessionChoice(
                options.find((one) => one.terminal === picked) ?? null,
                picking,
              ),
              "changes-session",
              (cx) => {
                picking = !picking;
                if (picking) search.focus();
                cx.notify();
              },
            ),
          )
          .child(
            control(
              keyButton(
                KEY_BUTTON.primary,
                `Send ${counted(comments.length, "comment", "comments")}`,
              ).opacity(
                to !== null && comments.length > 0 && working === 0 ? 1 : DIM,
              ),
              "changes-send",
              (cx) => {
                if (to !== null) send(to, comments, cx);
              },
            ),
          ),
      )
      .when(why !== "", (el) => el.child(wrapped(why, "ui", 12, k.needs)))
      .when(picking, (el) =>
        el.child(
          v_flex()
            .bg(k.bg0)
            .border(2)
            .border_color(k.line)
            .child(
              div()
                .id("changes-search-field")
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
                .id("changes-sessions")
                .max_h(240)
                .overflow_y_scrollbar()
                .children(
                  found.map((option) =>
                    control(
                      sessionRow(option, option.terminal === picked),
                      `changes-session-${option.terminal}`,
                      (cx) => pick(option, cx),
                    ),
                  ),
                )
                .when(found.length === 0, (el) =>
                  el.child(
                    div()
                      .p(8)
                      .child(
                        text(
                          options.length === 0
                            ? "No AI session is open in this forge."
                            : "No session matches.",
                          "ui",
                          12,
                          k.muted,
                        ),
                      ),
                  ),
                ),
            ),
        ),
      );
  };

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    const root = v_flex()
      .id("changes")
      .size_full()
      .min_h(0)
      .bg(k.bg1)
      .border(2)
      .border_color(k.line);
    const forge = forgeNow();
    const tree = treeNow();
    if (
      forge === null ||
      !forge.local ||
      tree === null ||
      foldsFor !== forge.key
    )
      return root.child(
        emptyState({
          caption: "changes",
          sub:
            forge === null
              ? "Open a forge to see what it holds uncommitted."
              : forge.local
                ? "Its checkouts are being read."
                : "This forge is on another machine: its changes are not read from here.",
          title:
            forge?.local === true ? "reading the forge" : "no changes to show",
        }),
      );
    const comments = commentsIn(readComments(), forge.key);
    const everyPane = panes();
    // A session takes a prompt only through a pane of its own, with an agent at its prompt there: one parked behind
    // a view (a review, a security triage) has none, and is not listed.
    const options = sessionOptions(
      readAgents(),
      readTerminals(),
      forge.spaces,
      readSpacesGit(),
    ).filter((option) =>
      everyPane.some((pane) => pane.terminal === option.terminal),
    );
    const to =
      options.find(
        (option) =>
          option.terminal === picked &&
          option.sendable &&
          sendableTo(everyPane.find((pane) => pane.terminal === picked)),
      ) ?? null;
    const summary = summaryOf(tree, comments);
    const list = drawn;
    if (list === null) return root;
    const heads = pinned(list, forge);
    return root
      .child(
        v_flex()
          .flex_none()
          .gap(8)
          .p(10)
          .border_b(2)
          .border_color(k.line)
          .child(
            h_flex()
              .items_center()
              .gap(8)
              .child(text("CHANGES", "display", 11, k.fg))
              .child(
                fill(
                  `${counted(summary.files, "file", "files")} · ${counted(summary.comments, "comment", "comments")} not sent`,
                  "ui",
                  12,
                  k.muted,
                ),
              )
              .child(
                control(
                  iconButton(
                    ICON.zoom,
                    panelWantsMaximized(SIDE_PANEL.changes)
                      ? k.accent
                      : k.muted,
                  ),
                  "changes-maximize",
                  () =>
                    keepPanelMaximized(
                      SIDE_PANEL.changes,
                      !panelWantsMaximized(SIDE_PANEL.changes),
                    ),
                ),
              ),
          )
          .child(picker(options, to, comments))
          .when(sending, (el) =>
            el.child(text("Sending the comments…", "ui", 12, k.muted)),
          )
          .when(failed !== "" || notice !== "", (el) =>
            el.child(
              wrapped(
                failed || notice,
                "ui",
                12,
                failed !== "" ? k.failed : k.ok,
              ),
            ),
          ),
      )
      .child(
        div()
          .id("changes-list")
          .flex_1()
          .min_h(0)
          .relative()
          .on_size_change((size, cx) => {
            // A size comes in window px; the list is laid out in layout ones.
            const measured = size.width / zoomOf();
            if (measured === width) return;
            width = measured;
            remake();
            cx.notify();
          })
          .on_mouse_down("left", (event) => {
            const zoom = zoomOf();
            pressed = {
              primary: primaryHeld(event.modifiers, platformNow()),
              shift: event.modifiers.shift,
              x: (event.local_position?.x ?? 0) / zoom,
              y: (event.local_position?.y ?? 0) / zoom,
            };
          })
          // A press on an element that tracks a focus handle gives it the keyboard: the list's keys are on an element
          // of no size in it, which has it only once lines are chosen, so a click in the list leaves it where it is.
          .child(
            div()
              .id("changes-keys")
              .absolute()
              .w(0)
              .h(0)
              .track_focus(listKeys)
              .on_key_down((event, cx) => keyed(event, forge, cx)),
          )
          .child(
            v_virtual_list(
              LIST,
              list.rows.length,
              list.heights,
              (index) => list.rows[index]?.key ?? String(index),
              (range) => list.rows.slice(range.start, range.end).map(draw),
            )
              .track_scroll(scroll)
              .size_full()
              .on_item_click((key, cx) => clicked(key, forge, cx))
              .on_item_secondary_click((key, _event, cx) =>
                rightClicked(key, forge, cx),
              ),
          )
          // Over the list, so it hears a wheel before the list does, which takes the event once it scrolls at all: a
          // sideways gesture over a line moves its file's code and stops there; any other goes on to the list.
          .child(
            div()
              .id("changes-side-scroll")
              .absolute()
              .inset_0()
              .on_scroll_wheel((event, cx) => scrolled(event, cx)),
          )
          .child(
            Scrollbar.vertical(LIST)
              .viewport_from_layout()
              .absolute()
              .inset_0(),
          )
          .child(
            v_flex()
              .id("changes-pinned")
              .absolute()
              .top(0)
              .left(0)
              .right(0)
              .bg(k.bg1)
              // A right click on a pinned head is the head's: the row under it never takes it.
              .on_mouse_down("right", (_event, cx) => cx.stop_propagation())
              .children(heads)
              .when(heads.length > 0, (el) =>
                el.border_b(2).border_color(k.line),
              ),
          ),
      );
  };

  return {
    close: () => {
      loading?.cancel();
      syncing?.cancel();
      pinning?.cancel();
      scroll.release();
      composer.release();
      search.release();
      listKeys.release();
    },
    render,
  };
};
