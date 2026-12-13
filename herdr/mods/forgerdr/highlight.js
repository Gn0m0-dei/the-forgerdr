// The syntax colours of the diff lists, the Changes panel's and the Git panel's commit diff: which hunks are coloured
// next, a few windows at a time and those on screen first, and the colours kept by window, under its own lines, so a
// window read again unchanged is not coloured again, whether its hunk changed or not. A window is a stretch of a hunk's
// lines that Prism reads in one go: a hunk longer than its language takes at once (syntax.js SYNTAX_LIMIT), such as a
// new file's, is cut into several at its lines, each coloured on its own. The tokenizer (tokenizer.js, Prism) is
// imported the first time a hunk is coloured, in the task that colours it, so the mod loads without it.
// herdr interrupts a call that runs past about 500 ms, and nothing catches that: a window is coloured in a task, where
// an interrupt ends that task only, never in render or a handler. A marker set before each window and cleared after
// it, with no finally, which an interrupt would not run, tells the next look that the last try died there: that window
// stays plain, and the colouring goes on with the others. The tokenizer's import is marked too, and a load that never
// ends turns the list's colouring off. Nothing awaits the task: it puts what it coloured in place and redraws.
// Pure: Node tests it (test/herdr-changes.test.mjs).

import { diffLineText, rowAt } from "./changes.js";
import { LINE_KIND } from "./round.js";
import { LANGUAGE, languageOf, SYNTAX_LIMIT } from "./syntax.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("./log.js").ReportError} ReportError */
/** @typedef {import("./round.js").DiffFile} DiffFile */
/** @typedef {import("./round.js").DiffLine} DiffLine */
/** @typedef {import("./round.js").Hunk} Hunk */
/** @typedef {import("./syntax.js").Language} Language */
/** @typedef {import("./syntax.js").Run} Run */
/** @typedef {typeof import("./tokenizer.js").tokenizeHunk} Tokenize */
/** @typedef {() => Promise<Tokenize>} LoadTokenizer */

// How many rows past the last on screen have their hunks coloured too, before they show; how many windows one task
// colours, each after a wait that lets the app draw and take input. The key that marks the tokenizer's import, which no
// window's key is (each holds a newline), and how long the import may take: it waits on the app, so a look can come
// while it goes on, but it is far quicker than this (tens of milliseconds), and one herdr interrupts never ends.
export const COLOURING = Object.freeze({
  aheadRows: 40,
  loadKey: "tokenizer",
  loadMs: 5000,
  perTick: 6,
});

/**
 * What a marker left set is: a try that died; a window's at once, as colouring one never waits; the tokenizer's import
 * once it is overdue. `what` names it in the log: a hunk's file, or the tokenizer.
 * @typedef {{ key: string, at: number, what: string }} Trying
 */

/**
 * @param {Trying} trying
 * @param {number} now
 */
export const diedTrying = ({ key, at }, now) =>
  key !== COLOURING.loadKey || now - at > COLOURING.loadMs;

/** @type {LoadTokenizer} */
const loadTokenizer = async () => (await import("./tokenizer.js")).tokenizeHunk;

/**
 * A hunk where a list shows it: the checkout's folder or the commit it is of, its file's path, and the hunk; for a
 * line's row, the index of its line in the hunk.
 * @typedef {{ scope: string, path: string, hunk: Hunk, at?: number }} HunkSpot
 */

/**
 * A stretch of a hunk's lines Prism reads in one go, the key its colours are kept under, and the index in the hunk of
 * its first line.
 * @typedef {{ key: string, lines: DiffLine[], start: number }} HunkWindow
 */

/**
 * A key as a colourer keeps it: one object for each key, so its maps find a window's by the object, not by a text as
 * long as the window's. Not by a number either: in herdr's QuickJS a Map keyed by numbers takes ten to thirty times as
 * long to fill and to look up as one keyed by objects or texts.
 * @typedef {{ key: string }} KeyId
 */

/**
 * A window as a colourer keeps it: with its key's object, the same for each window of that key it lists.
 * @typedef {HunkWindow & { id: KeyId }} KeptWindow
 */

/** @typedef {(spot: HunkSpot) => HunkWindow[]} WindowsOf */

/**
 * What a window's colours are kept under: its language and its lines as a hunk file writes them, which is all its runs
 * depend on. A window read again unchanged finds them, wherever it is and whether its hunk changed or not; and a hunk's
 * window keys together are about as long as its text, so keeping them costs what reading the hunk does.
 * @param {Language} language
 * @param {DiffLine[]} lines
 */
export const windowKey = (language, lines) =>
  `${language}\n${lines.map(diffLineText).join("\n")}`;

// How many characters of a key each stretch of its print takes.
const PRINT_CHARS = 64;

/**
 * What a key is looked up by: its length and three stretches of it, the first, the middle and the last, so a look
 * reads a few hundred characters, not the whole window's text; keys alike in all of them are told apart by their text.
 * @param {string} key
 */
export const keyPrint = (key) => {
  const middle = key.length >> 1;
  return [
    key.length,
    key.slice(0, PRINT_CHARS),
    key.slice(middle, middle + PRINT_CHARS),
    key.slice(-PRINT_CHARS),
  ].join("\n");
};

/**
 * Every hunk of some files where it shows: what follow() is given for a file folded, so its colours are kept, and show
 * again when it unfolds with no second colouring.
 * @param {DiffFile[]} files
 * @param {string} scope the checkout's folder or the commit the files are of
 * @returns {HunkSpot[]}
 */
export const fileSpots = (files, scope) =>
  files.flatMap((file) =>
    file.hunks.map((hunk) => ({ hunk, path: file.path, scope })),
  );

/**
 * Where a hunk's lines are cut into windows, by the index of each one's first line: as many lines as fit, each side of
 * a window within the language's sideChars, a line past lineChars counting as empty, as Prism gets it (tokenizer.js).
 * @param {Exclude<Language, typeof LANGUAGE.plain>} language
 * @param {DiffLine[]} lines
 * @returns {number[]}
 */
export const windowStarts = (language, lines) => {
  const { lineChars, sideChars } = SYNTAX_LIMIT[language];
  // Each line counts its newline too, so a side fits while it holds no more than sideChars + 1.
  const room = sideChars + 1;
  /** @type {number[]} */
  const starts = [];
  let old = 0;
  let fresh = 0;
  // forEach, as for…of over entries() takes three times as long in herdr's QuickJS: a long new file has 20,000 lines.
  lines.forEach((line, index) => {
    const width = (line.text.length > lineChars ? 0 : line.text.length) + 1;
    const toOld = line.kind === LINE_KIND.add ? 0 : width;
    const toNew = line.kind === LINE_KIND.del ? 0 : width;
    if (!index || old + toOld > room || fresh + toNew > room) {
      starts.push(index);
      old = 0;
      fresh = 0;
    }
    old += toOld;
    fresh += toNew;
  });
  return starts;
};

// forge: a block comment or a template string that crosses from one window into the next is read in two, so the lines
// past the cut may colour wrong; overlap the windows by a few lines, or cut where no construct is open, if it shows.
/**
 * A hunk's windows, in order, each kept under its own lines (windowKey); one window for a hunk that fits, none for a
 * file with no grammar.
 * @type {WindowsOf}
 */
export const hunkWindows = (spot) => {
  const language = languageOf(spot.path);
  const { lines } = spot.hunk;
  const starts =
    language === LANGUAGE.plain ? [] : windowStarts(language, lines);
  return starts.map((start, index) => {
    const own = lines.slice(start, starts.at(index + 1));
    return { key: windowKey(language, own), lines: own, start };
  });
};

/**
 * The rows whose hunks are coloured, by index: those on screen, then COLOURING.aheadRows after them, so a hunk is
 * mostly coloured before it shows.
 * @param {number[]} tops where each row starts (changes.js topsOf)
 * @param {number} from how far the list is scrolled
 * @param {number} height the list's on screen
 * @returns {{ start: number, end: number }} end not included
 */
export const colourRange = (tops, from, height) => ({
  end: Math.min(
    tops.length,
    rowAt(tops, from + height) + 1 + COLOURING.aheadRows,
  ),
  start: Math.max(0, rowAt(tops, from)),
});

/**
 * Each hunk of the spots once, where it first shows.
 * @param {HunkSpot[]} spots
 */
const distinctHunks = (spots) => [
  ...new Map(spots.map((spot) => [spot.hunk, spot])).values(),
];

/**
 * Which of a hunk's windows holds its line at `at`, by its index: the last that starts there or before. Halved at each
 * step: a 4 MiB new file has some 500 windows, and each hunk on screen asks at every look.
 * @param {HunkWindow[]} windows in order
 * @param {number} at
 */
const windowAt = (windows, at) => {
  let low = 0;
  let high = windows.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (windows[middle].start <= at) low = middle;
    else high = middle - 1;
  }
  return low;
};

/**
 * The windows to colour next, of the hunks of the spots given, each hunk once, in their order: first the window that
 * holds the line of a hunk's first spot, then those holding the lines of its spots after it, so a long new file
 * scrolled far colours what shows first; then the hunks' other windows, from each one's first. None coloured already
 * or given up on; a file with no grammar has none. COLOURING.perTick at most, and none looked at past them: a long
 * hunk's are many.
 * @template {HunkWindow} W
 * @param {HunkSpot[]} spots
 * @param {(spot: HunkSpot) => W[]} windowsOf
 * @param {(window: W) => boolean} done
 * @returns {(W & { spot: HunkSpot })[]}
 */
export const windowsToColour = (spots, windowsOf, done) => {
  /** @type {Map<Hunk, { spot: HunkSpot, first: number, last: number }>} */
  const hunks = new Map();
  for (const spot of spots) {
    const at = spot.at ?? 0;
    const seen = hunks.get(spot.hunk);
    hunks.set(
      spot.hunk,
      seen === undefined
        ? { first: at, last: at, spot }
        : { ...seen, last: Math.max(seen.last, at) },
    );
  }
  // Loops, not an iterator's take(): herdr's QuickJS (0.1.21) throws "not a function" when take() stops an array's
  // iterator early.
  /** @type {(W & { spot: HunkSpot })[]} */
  const jobs = [];
  /** @type {Set<W>} */
  const taken = new Set();
  /** @param {W} window @param {HunkSpot} spot */
  const consider = (window, spot) => {
    if (
      jobs.length < COLOURING.perTick &&
      !taken.has(window) &&
      !done(window)
    ) {
      taken.add(window);
      jobs.push({ ...window, spot });
    }
  };
  const shown = [...hunks.values()].map((hunk) => ({
    ...hunk,
    windows: windowsOf(hunk.spot),
  }));
  for (const { first, last, spot, windows } of shown)
    for (const window of windows.slice(
      windowAt(windows, first),
      windowAt(windows, last) + 1,
    ))
      consider(window, spot);
  for (const { spot, windows } of shown)
    for (const window of windows) consider(window, spot);
  return jobs;
};

/**
 * One list's colours: follow(spots) each time its rows are made, with the hunks they show and every hunk of a file
 * they list folded (fileSpots); tick(cx, spots) as it is scrolled, with the spots of the rows to colour first
 * (colourRange); runsOf(line) as a line is drawn, nothing while its window is not coloured.
 * @param {ReportError} report
 * @param {LoadTokenizer} [load]
 */
export const colourer = (report, load = loadTokenizer) => {
  /** @type {Map<KeyId, Run[][]>} each window's lines' runs, by its key */
  let coloured = new Map();
  // forge: a window a try died on stays plain in this list until the mod reloads, and the set is never pruned (a key a
  // death, rare as interrupts are); prune it with the cache in follow() if long sessions gather many.
  /** @type {Set<string>} the windows a try died on, by key; COLOURING.loadKey when the tokenizer never came */
  const poisoned = new Set();
  /** @type {Tokenize | null} */
  let tokenize = null;
  /** @type {Map<string, KeyId[]>} each key listed, or made since the last follow, by its print */
  const ids = new Map();
  /** @type {WeakMap<Hunk, KeptWindow[]>} */
  const windows = new WeakMap();
  /** @type {WeakMap<DiffLine, Run[]>} */
  let placed = new WeakMap();
  /** @type {Map<KeyId, KeptWindow[]>} the windows of the hunks last followed, by their key */
  let listed = new Map();
  /** @type {Trying | null} */
  let trying = null;
  let busy = false;

  // A Map keyed by the whole key would hash all of its text at each look, and again as it grows: by its print, a 4 MiB
  // new file's keys take a tenth of the time.
  /** A key's object: the one it has, or a new one. @param {string} key @returns {KeyId} */
  const idOf = (key) => {
    const print = keyPrint(key);
    const alike = ids.get(print) ?? [];
    const known = alike.find((one) => one.key === key);
    if (known !== undefined) return known;
    const made = { key };
    ids.set(print, [...alike, made]);
    return made;
  };

  // A window's key is looked up once, as the window is made: a key is as long as its window's text, so the looks after
  // it go by its object, and tell a window in place by its first line.
  /** @param {HunkSpot} spot @returns {KeptWindow[]} */
  const windowsOf = (spot) => {
    const known = windows.get(spot.hunk);
    if (known !== undefined) return known;
    const made = hunkWindows(spot).map((window) => ({
      ...window,
      id: idOf(window.key),
    }));
    windows.set(spot.hunk, made);
    return made;
  };

  /** @param {DiffLine[]} lines @param {Run[][]} runs */
  const place = (lines, runs) =>
    lines.forEach((line, index) => {
      const own = runs.at(index);
      if (own !== undefined) placed.set(line, own);
    });

  /**
   * Puts a window's colours on the lines of each window listed with its key.
   * @param {KeyId} id
   * @param {Run[][]} runs
   */
  const placeListed = (id, runs) =>
    listed.get(id)?.forEach(({ lines }) => {
      if (!placed.has(lines.at(0))) place(lines, runs);
    });

  /** @param {KeptWindow} window */
  const done = ({ id, key, lines }) =>
    placed.has(lines.at(0)) || coloured.has(id) || poisoned.has(key);

  /** The tokenizer, imported the first time; null when it could not be. */
  const tokenizer = async () => {
    if (tokenize !== null) return tokenize;
    trying = { at: Date.now(), key: COLOURING.loadKey, what: "the tokenizer" };
    try {
      tokenize = await load();
      // A load that ended past COLOURING.loadMs, such as one a sleep stopped, was taken for dead: it lives after all.
      poisoned.delete(COLOURING.loadKey);
    } catch (error) {
      report("syntax: the tokenizer could not load", error);
      poisoned.add(COLOURING.loadKey);
    }
    trying = null;
    return tokenize;
  };

  return {
    /** @param {HunkSpot[]} spots the hunks shown and every hunk of a file folded (fileSpots), as the rows are made */
    follow: (spots) => {
      const hunks = distinctHunks(spots);
      // A diff read again starts the lines' map anew, its old lines let go with it: in herdr's QuickJS a WeakMap
      // holding the lines of the diffs read before takes two to six times as long to fill.
      if (hunks.some(({ hunk }) => !windows.has(hunk))) placed = new WeakMap();
      listed = Map.groupBy(hunks.flatMap(windowsOf), ({ id }) => id);
      coloured = new Map([...coloured].filter(([id]) => listed.has(id)));
      // The keys no longer listed are let go.
      ids.forEach((alike, print) => {
        if (alike.every((id) => listed.has(id))) return;
        const kept = alike.filter((id) => listed.has(id));
        if (kept.length) ids.set(print, kept);
        else ids.delete(print);
      });
      coloured.forEach((runs, id) => {
        placeListed(id, runs);
      });
    },
    /** @param {DiffLine} line @returns {Run[] | undefined} */
    runsOf: (line) => placed.get(line),
    /**
     * @param {AsyncContext} cx
     * @param {HunkSpot[]} spots the rows' to colour first, in order
     */
    tick: (cx, spots) => {
      if (trying !== null && diedTrying(trying, Date.now())) {
        report("syntax: a try was cut short", trying.what);
        poisoned.add(trying.key);
        trying = null;
        busy = false;
      }
      if (busy || poisoned.has(COLOURING.loadKey)) return;
      const jobs = windowsToColour(spots, windowsOf, done);
      if (!jobs.length) return;
      busy = true;
      cx.spawn(async (task) => {
        const read = await tokenizer();
        for (const { id, key, lines, spot } of read === null ? [] : jobs) {
          await task.sleep(0);
          // Cleared only once the window is in place: a try cut short anywhere before then is given up on.
          trying = { at: Date.now(), key, what: spot.path };
          const runs = read(languageOf(spot.path), lines, report);
          coloured.set(id, runs);
          place(lines, runs);
          // A diff read again while the window was on its way takes its colours too.
          placeListed(id, runs);
          task.notify();
          trying = null;
        }
        busy = false;
      });
    },
  };
};
