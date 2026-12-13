// What the Changes panel reads and keeps: the shown forge's checkouts and a checkout's diff, through
// bin/forge-changes.sh (its format is tested from bash, test/changes.test.sh); the human's comments, in a file only this
// module writes, so they outlive the panel, the space shown and the app until they are sent; and both published to
// every copy through shared state. The session bar's copy follows the forge (it always shows), so the Changes button
// tells of changes with the panel shut; the panel's copy reads what it publishes, the IDE panel the checkouts too, why
// the last read failed, and asks for another read. And a file's changes, a hunk or the lines chosen thrown away,
// through bin/forge-git.sh, once the dialog that asks it says yes.
// biome-ignore lint/style/useNodejsImportProtocol: the herdr runtime names its module "crypto", not "node:crypto"
import { randomUUID } from "crypto";
import {
  exec,
  home,
  readTextFile,
  setShared,
  shared,
  watchFolder,
  window,
  writeTextFile,
} from "herdr";
import {
  byDiscard,
  checkoutsOf,
  gitOnly,
  hunkFile,
  linesFile,
  parseComments,
  serializeComments,
} from "../changes.js";
import { DISCARD_OP, discardFailure } from "../git-panel.js";
import { ROOT } from "../name.js";
import { runDiscard } from "./git-panel.js";
import { logError } from "./log.js";
import { rewriteTextFile } from "./rewrite.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Task} Task */
/** @typedef {import("../changes.js").ChangeComment} ChangeComment */
/** @typedef {import("../changes.js").Discard} Discard */
/** @template R @typedef {import("../changes.js").ByDiscard<R>} ByDiscard */
/** @typedef {import("../changes.js").TreeRepo} TreeRepo */
/** @typedef {import("../git-panel.js").FailureText} FailureText */
/** @typedef {import("../git-panel.js").GitOp} GitOp */
/** @typedef {import("./git-panel.js").RunAnswer} RunAnswer */

const SCRIPT = `${ROOT}/bin/forge-changes.sh`;
// git status runs in every checkout of the forge, and a diff reads a whole checkout: a big one takes a while.
const TIMEOUT = Object.freeze({ diff: 30_000, tree: 60_000 });

const KEY = Object.freeze({
  ask: "forgerdr.changes.ask",
  comments: "forgerdr.changes.comments",
  discard: "forgerdr.changes.discard",
  failure: "forgerdr.changes.failure",
  tree: "forgerdr.changes",
});

const TIMING = Object.freeze({
  // A slow read is not started again at once: this many times what the last one took, up to the cap.
  backoff: 5,
  cap: 60_000,
  // Without a word from the watches (a folder not watched, an event lost), the forge is read again this often.
  poll: 30_000,
  // Changes that come together (a save, a checkout) are read once.
  settle: 400,
});

// The app keeps 64 folders watched for every mod together: the forge's first checkouts are watched, the rest wait for
// the poll.
const WATCHED = 24;

// forge: the default folder only, as the inbox's (bridges/inbox.js).
const folder = () => `${home()}/.local/state/forgerdr/changes`;
const commentsFile = () => `${folder()}/comments.json`;
// What starts the name of a hunk handed to forge-git.sh in the folder: forge-changes.sh own takes away the ones an app
// that stopped mid-discard left there.
const HUNK_PREFIX = "hunk-";

/** forge-changes.sh tree prints the forge's repositories. @type {(text: string) => TreeRepo[]} */
const parseTree = JSON.parse;

/** @param {{ code: number, stderr: string }} result */
const failure = (result) =>
  result.stderr.trim().replace(/^forgerdr: /, "") || `exit ${result.code}`;

/**
 * What the session bar's copy read of a forge, and when: a read a change asked for is published even when the
 * checkouts count the same, since a file edited again changes its diff and not this.
 * @typedef {{ forge: string, tree: TreeRepo[], at: number }} ForgeChanges
 */

/** @returns {ForgeChanges | null} */
export const readChanges = () =>
  // Only publishChanges writes the key, always as a ForgeChanges.
  /** @type {ForgeChanges | null} */ (shared(KEY.tree)) ?? null;

/** @param {ForgeChanges} value */
const publishChanges = (value) => setShared(KEY.tree, value);

/** @param {TreeRepo[]} tree whether it is what the forge last published */
const sameTree = (tree) =>
  JSON.stringify(tree) === JSON.stringify(readChanges()?.tree ?? null);

/**
 * Why the session bar's copy could not read a forge the last time it tried; it reads it again on its own clock.
 * @typedef {{ forge: string, why: string }} ForgeFailure
 */

/** @returns {ForgeFailure | null} null while the last read went well */
export const readChangesFailure = () =>
  // Only publishFailure writes the key, always as a ForgeFailure or null.
  /** @type {ForgeFailure | null} */ (shared(KEY.failure)) ?? null;

/** @param {ForgeFailure | null} failure */
const publishFailure = (failure) => {
  if (JSON.stringify(failure) !== JSON.stringify(readChangesFailure()))
    setShared(KEY.failure, failure);
};

/** Asks the session bar's copy to read the shown forge again now, not on its clock. */
export const askChanges = () => setShared(KEY.ask, Date.now());

/** @returns {number} when a read was last asked for; 0 before any */
export const readChangesAsk = () => {
  const at = shared(KEY.ask);
  return typeof at === "number" ? at : 0;
};

/** @returns {ChangeComment[]} */
export const readComments = () =>
  // Only this module writes the key, always as a list of comments.
  /** @type {ChangeComment[] | null} */ (shared(KEY.comments)) ?? [];

/** @param {ChangeComment[]} comments */
const publishComments = (comments) => {
  if (JSON.stringify(comments) !== JSON.stringify(readComments()))
    setShared(KEY.comments, comments);
};

/**
 * The checkouts of some repositories, with what each changed. Throws, saying why, when they cannot be read.
 * @param {string[]} repos their main checkouts' folders
 * @returns {Promise<TreeRepo[]>}
 */
const readTree = async (repos) => {
  if (repos.length === 0) return [];
  const result = await exec("bash", [SCRIPT, "tree", ...repos], {
    timeout: TIMEOUT.tree,
  });
  if (result.code !== 0)
    throw new Error(`forge-changes.sh tree: ${failure(result)}`);
  return parseTree(result.stdout);
};

/**
 * A checkout's diff from its HEAD, new files included. Throws, saying why.
 * @param {string} top
 */
export const readDiff = async (top) => {
  const result = await exec("bash", [SCRIPT, "diff", top], {
    timeout: TIMEOUT.diff,
  });
  if (result.code !== 0)
    throw new Error(`forge-changes.sh diff: ${failure(result)}`);
  return result.stdout;
};

/** Reads the comments from their file and publishes them; answers the file's text, which the next write must find. */
export const loadComments = async () => {
  const text = await readTextFile(commentsFile());
  publishComments(parseComments(text));
  return text;
};

// How many times a change of the comments is tried: once more when another write came in between.
const WRITE_TRIES = 2;

/**
 * Changes the comments kept: reads them, applies the change and writes them back, again when another write came in
 * between. What went wrong, or null.
 * @param {(comments: ChangeComment[]) => ChangeComment[]} change
 * @returns {Promise<string | null>}
 */
export const changeComments = async (change) => {
  try {
    // The user's alone: the comments hold lines of code.
    const owned = await exec("bash", [SCRIPT, "own", folder()]);
    if (owned.code !== 0) return `forge-changes.sh own: ${failure(owned)}`;
    /** @type {ChangeComment[]} */
    let next = [];
    const rewritten = await rewriteTextFile(
      commentsFile(),
      (before) => {
        next = change(parseComments(before));
        return serializeComments(next);
      },
      WRITE_TRIES,
    );
    if ("refused" in rewritten) {
      const refused = String(rewritten.refused);
      logError("the comments could not be saved", refused);
      return `the comments could not be saved: ${refused}`;
    }
    publishComments(next);
    return null;
  } catch (error) {
    return String(error);
  }
};

/**
 * Says yes to the discard the Changes panel asked about, by the id it asked under: the panel holds what goes.
 * @param {string} id
 */
export const sayDiscard = (id) => setShared(KEY.discard, id);

/**
 * Whether the yes to the discard asked under an id came; taken, so the discard runs once.
 * @param {string} id
 */
export const tookDiscard = (id) => {
  if (shared(KEY.discard) !== id) return false;
  setShared(KEY.discard, null);
  return true;
};

/** @param {string} path */
const removeFile = async (path) => {
  try {
    const removed = await exec("rm", ["-f", "--", path]);
    if (removed.code !== 0)
      logError(`changes: ${path} could not be removed`, removed.stderr);
  } catch (error) {
    logError(`changes: ${path} could not be removed`, error);
  }
};

/**
 * Throws away a hunk of a file, or the lines chosen in it: forge-git.sh takes them in a file, which goes in the panel's
 * folder, the user's alone since it holds code, and goes after.
 * @param {string} top the file's checkout
 * @param {GitOp} op GIT_OP.discardHunk or GIT_OP.discardLines
 * @param {string} path the file's, in it
 * @param {string} text what the file holds (changes.js hunkFile or linesFile)
 * @returns {Promise<RunAnswer>}
 */
const discardHeld = async (top, op, path, text) => {
  const held = `${folder()}/${HUNK_PREFIX}${randomUUID()}`;
  try {
    const owned = await exec("bash", [SCRIPT, "own", folder()]);
    if (owned.code !== 0)
      return { ok: false, said: `forge-changes.sh own: ${failure(owned)}` };
    await writeTextFile(held, text, null);
    return await runDiscard(top, [op, path, held]);
  } catch (error) {
    return { ok: false, said: String(error) };
  } finally {
    await removeFile(held);
  }
};

/** How each kind of discard is run through forge-git.sh. @type {ByDiscard<Promise<RunAnswer>>} */
const DISCARDING = {
  file: ({ file, top }) => runDiscard(top, [DISCARD_OP.file, file.path]),
  hunk: ({ file, hunk, top }) =>
    discardHeld(top, DISCARD_OP.hunk, file.path, hunkFile(hunk)),
  lines: (discard) =>
    discardHeld(
      discard.top,
      DISCARD_OP.lines,
      discard.file.path,
      linesFile(discard),
    ),
};

/**
 * What came of a discard: where forge-git.sh kept a copy of what went, or what the dialog says of why nothing went.
 * @typedef {{ kept: string } | { failure: FailureText }} Discarded
 */

/**
 * Throws away a file's changes, one hunk of them or the lines chosen in it, forge-git.sh keeping a copy first. Never
 * throws.
 * @param {Discard} discard
 * @returns {Promise<Discarded>}
 */
export const discardChange = async (discard) => {
  const answer = await byDiscard(DISCARDING, discard);
  return answer.ok
    ? { kept: answer.said }
    : { failure: discardFailure(discard, answer.said) };
};

// What ends a wait of the follower: a checkout changed, it was woken (another forge is shown), or the clock; or only
// git's own bookkeeping changed, which ends nothing.
const WOKEN = Object.freeze({ change: "change", clock: "clock", git: "git" });

/**
 * Follows the shown forge until the copy closes: reads its checkouts and the comments now, and again when a checkout
 * changes, when `wake` is called (another forge is shown) and every so often; never two reads at once, and a slow read
 * waits longer before the next. A read on the clock that finds the checkouts as they were publishes nothing. A read
 * that fails is logged and the last good one stands.
 * @param {AsyncContext} cx
 * @param {() => { key: string, repos: string[] } | null} forgeNow the shown forge, asked at every read
 * @returns {{ task: Task, wake: () => void }}
 */
export const followChanges = (cx, forgeNow) => {
  // A wake that comes while the forge is being read waits here for the next wait.
  let asked = false;
  /** @type {(() => void) | null} */
  let woken = null;
  const task = cx.spawn(async (cx) => {
    /** @type {string} */
    let why = WOKEN.change;
    for (;;) {
      asked = false;
      const forge = forgeNow();
      const started = Date.now();
      /** @type {TreeRepo[]} */
      let tree = [];
      try {
        await loadComments();
        if (forge !== null) {
          tree = await readTree(forge.repos);
          if (
            why === WOKEN.change ||
            readChanges()?.forge !== forge.key ||
            !sameTree(tree)
          )
            publishChanges({ at: Date.now(), forge: forge.key, tree });
          publishFailure(null);
        }
      } catch (error) {
        logError("the forge's changes could not be read", error);
        if (forge !== null)
          publishFailure({ forge: forge.key, why: String(error) });
      }
      const took = Date.now() - started;
      // This wait's clock stops with the wait, so none is left running behind it.
      let waiting = true;
      const clock = async () => {
        // A window out of sight is not read on the clock; a change or a wake still gets through.
        do await cx.sleep(TIMING.poll);
        while (waiting && window()?.visible === false);
        return WOKEN.clock;
      };
      const ticking = clock();
      /** @type {Promise<string>} */
      const wakened = new Promise((resolve) => {
        woken = () => resolve(WOKEN.change);
      });
      try {
        // What a fetch or another panel writes under .git changes no file: the watches are set again, nothing read.
        do {
          const watches = checkoutsOf(tree)
            .slice(0, WATCHED)
            .map(({ top }) => watchFolder(top));
          try {
            why = asked
              ? WOKEN.change
              : await Promise.race([
                  ...watches.map((watch) =>
                    watch.then((paths) =>
                      gitOnly(paths) ? WOKEN.git : WOKEN.change,
                    ),
                  ),
                  ticking,
                  wakened,
                ]);
          } finally {
            for (const watch of watches) watch.cancel();
          }
        } while (why === WOKEN.git);
      } catch (error) {
        why = WOKEN.clock;
        logError("a checkout could not be watched", error);
      }
      waiting = false;
      woken = null;
      await cx.sleep(
        Math.min(TIMING.cap, Math.max(TIMING.settle, TIMING.backoff * took)),
      );
    }
  });
  return {
    task,
    wake: () => {
      asked = true;
      woken?.();
    },
  };
};
