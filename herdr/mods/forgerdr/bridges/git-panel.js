// What the Git panel reads and keeps, through bin/forge-git.sh (its format is tested from bash, test/git.test.sh): the
// refs of each repository of the shown forge, read by the session bar's copy (it always shows) whenever their git
// changes, every so often and after the fetch it makes in the background, and published to every copy; a repository's
// graph and a commit's diff, read by the panel; the orders the menu and the dialog leave, which the panel runs one at a
// time, and what came of the last one; the repository picked by hand in each space; and the Changes panel's discards,
// run at once.
import { exec, setShared, shared, spaces, watchFolder, window } from "herdr";
import {
  removesWorktree,
  restamped,
  splitOrders,
  withRead,
} from "../git-panel.js";
import { withPick } from "../ide.js";
import { ROOT } from "../name.js";
import { logError } from "./log.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Task} Task */
/** @typedef {import("../git-panel.js").GitOrder} GitOrder */
/** @typedef {import("../git-panel.js").GraphCommit} GraphCommit */
/** @typedef {import("../git-panel.js").RepoRefs} RepoRefs */

const SCRIPT = `${ROOT}/bin/forge-git.sh`;
// What talks to origin waits on the network; a graph batch walks a big history; a worktree removed to take its branch
// deletes a whole tree, as the forge's Remove worktree does (exec's most).
// The background fetch gives up sooner: nobody waits on it.
const TIMEOUT = Object.freeze({
  background: 60_000,
  network: 120_000,
  read: 60_000,
  tree: 600_000,
});
// forge-git.sh's exit when origin asked for credentials nobody can type there.
const NEEDS_CREDENTIALS = 3;

const KEY = Object.freeze({
  ask: "forgerdr.git.ask",
  fetched: "forgerdr.git.fetched",
  orders: "forgerdr.git.orders",
  picks: "forgerdr.git.picks",
  refs: "forgerdr.git.refs",
  result: "forgerdr.git.result",
});

const TIMING = Object.freeze({
  // A slow read is not started again at once: this many times what the last one took, up to the cap.
  backoff: 5,
  cap: 60_000,
  // The background fetch: every so often, the first a while after the copy starts.
  fetch: 300_000,
  firstFetch: 10_000,
  // Without a word from the watches, the refs are read again this often.
  poll: 30_000,
  // Changes that come together (a commit, a checkout) are read once.
  settle: 400,
});

// The app keeps 64 folders watched for every mod together, the Changes panel's among them.
const WATCHED = 8;

// The terminal tab that runs a command which asked for credentials: git may ask there, and the tab stays until read.
const IN_TERMINAL =
  'env FORGE_GIT_PROMPT=1 bash "$0" "$@"; echo; read -r -p "Press Enter to close this tab." _';

/** forge-git.sh refs prints one repository's refs. @type {(text: string) => RepoRefs} */
const parseRefs = JSON.parse;

/** forge-git.sh graph prints a batch of commits. @type {(text: string) => GraphCommit[]} */
const parseGraph = JSON.parse;

/** @param {{ code: number, stderr: string }} result */
const failure = (result) =>
  result.stderr.trim().replace(/^forgerdr: /, "") || `exit ${result.code}`;

/**
 * Runs forge-git.sh for what it prints; throws, saying why, when it fails.
 * @param {string[]} args
 * @param {number} [timeout]
 */
const script = async (args, timeout = TIMEOUT.read) => {
  const result = await exec("bash", [SCRIPT, ...args], { timeout });
  if (result.code !== 0)
    throw new Error(`forge-git.sh ${args.at(0)}: ${failure(result)}`);
  return result.stdout;
};

/** @param {string} repo its main checkout's folder */
export const readRefs = async (repo) => parseRefs(await script(["refs", repo]));

/**
 * A batch of a repository's graph, newest first.
 * @param {string} repo
 * @param {number} skip
 * @param {number} max
 */
export const readGraph = async (repo, skip, max) =>
  parseGraph(await script(["graph", repo, String(skip), String(max)]));

/**
 * A commit's diff, a merge's against its first parent.
 * @param {string} repo
 * @param {string} sha
 */
export const readShow = (repo, sha) => script(["show", repo, sha]);

/**
 * The argv of a terminal tab that runs a forge-git.sh command where git may ask for credentials.
 * @param {string[]} args forge-git.sh's
 */
const inTerminal = (args) => ["bash", "-c", IN_TERMINAL, SCRIPT, ...args];

/** @typedef {import("../git-panel.js").ReadRefs} ReadRefs */

/** @returns {Record<string, ReadRefs>} by the repository's main checkout */
export const readRefsByRepo = () =>
  // Only publishRefs and keepRefsOf write the key, always as refs by repository.
  /** @type {Record<string, ReadRefs> | null} */ (shared(KEY.refs)) ?? {};

/** @param {string} repo @param {RepoRefs} refs @param {number} from when the read started */
const publishRefs = (repo, refs, from) => {
  const next = withRead(readRefsByRepo(), repo, refs, from, Date.now());
  if (next !== null) setShared(KEY.refs, next);
};

/**
 * Reads a repository's refs at once and publishes them, so the panel shows what an operation did without waiting for
 * the session bar's copy, which reads again only after a pause as long as five of its reads. Never throws.
 * @param {string} repo
 */
export const refreshRefs = async (repo) => {
  const from = Date.now();
  try {
    publishRefs(repo, await readRefs(repo), from);
  } catch (error) {
    logError(`the refs of ${repo} could not be read`, error);
  }
};

/**
 * The entries of a record by repository, those of the repositories followed alone; null when none goes.
 * @template T
 * @param {Record<string, T>} kept
 * @param {string[]} repos
 * @returns {Record<string, T> | null}
 */
const followedOnly = (kept, repos) => {
  const followed = Object.fromEntries(
    Object.entries(kept).filter(([repo]) => repos.includes(repo)),
  );
  return Object.keys(followed).length === Object.keys(kept).length
    ? null
    : followed;
};

/** Forgets what was read and fetched of repositories no longer followed. @param {string[]} repos the ones followed */
const keepRefsOf = (repos) => {
  const refs = followedOnly(readRefsByRepo(), repos);
  if (refs !== null) setShared(KEY.refs, refs);
  const fetched = followedOnly(readFetched(), repos);
  if (fetched !== null) setShared(KEY.fetched, fetched);
};

/**
 * How the last fetch of a repository went: null when it went well, else why not, and whether origin asked for
 * credentials (the panel offers a terminal then, with the argv to run there).
 * @typedef {{ at: number, failure: string | null, retry: string[] }} Fetched
 */

/** @returns {Record<string, Fetched>} by the repository's main checkout */
export const readFetched = () =>
  // Only fetchRepo and keepRefsOf write the key, always as fetches by repository.
  /** @type {Record<string, Fetched> | null} */ (shared(KEY.fetched)) ?? {};

/**
 * Fetches a repository's origin and keeps how it went; never throws.
 * @param {string} repo
 * @param {number} [timeout]
 */
export const fetchRepo = async (repo, timeout = TIMEOUT.network) => {
  const args = ["fetch", repo];
  /** @type {Fetched} */
  let fetched;
  try {
    const result = await exec("bash", [SCRIPT, ...args], { timeout });
    fetched = {
      at: Date.now(),
      failure: result.code === 0 ? null : failure(result),
      retry: result.code === NEEDS_CREDENTIALS ? inTerminal(args) : [],
    };
  } catch (error) {
    fetched = { at: Date.now(), failure: String(error), retry: [] };
  }
  if (fetched.failure !== null)
    logError(`${repo} could not be fetched`, fetched.failure);
  setShared(KEY.fetched, { ...readFetched(), [repo]: fetched });
};

/** Asks the session bar's copy to read the refs again now, not on its clock. */
export const askRefs = () => setShared(KEY.ask, Date.now());

/** @returns {number} when a read was last asked for; 0 before any */
export const readRefsAsk = () => {
  const at = shared(KEY.ask);
  return typeof at === "number" ? at : 0;
};

/** An order as it is kept: one an older build left names no row. @typedef {Omit<GitOrder, "on"> & Partial<Pick<GitOrder, "on">>} KeptOrder */

/** @returns {GitOrder[]} the orders waiting, the oldest first */
export const readOrders = () => {
  // Only pushOrder, takeOrder and restampOrders write the key, always as a list of orders.
  const kept = /** @type {KeptOrder[] | null} */ (shared(KEY.orders)) ?? [];
  return kept.map((order) => ({ ...order, on: order.on ?? null }));
};

/**
 * Leaves an order for the panel, stamped with when.
 * @param {Omit<GitOrder, "at">} order
 */
export const pushOrder = (order) =>
  setShared(KEY.orders, [...readOrders(), { ...order, at: Date.now() }]);

/**
 * Takes the oldest order still worth running off the list, in the same turn, so it runs once: through a reload of the
 * mod, a restart of the app or another copy. The stale ones go with it, and are answered so the panel names them.
 * @returns {{ order: GitOrder | null, stale: GitOrder[] }}
 */
export const takeOrder = () => {
  const waiting = readOrders();
  const {
    fresh: [order = null, ...rest],
    stale,
  } = splitOrders(waiting, Date.now());
  if (waiting.length) setShared(KEY.orders, rest);
  return { order, stale };
};

/** Stamps the orders waiting again: the one ahead of them just ended, so none aged for it. */
export const restampOrders = () => {
  const waiting = readOrders();
  if (waiting.length) setShared(KEY.orders, restamped(waiting, Date.now()));
};

/**
 * What came of an order: done, or git's words for why not; with the argv of a terminal tab to run it in when origin
 * asked for credentials.
 * @typedef {{ id: string, ok: boolean, message: string, retry: string[], top: string }} GitResult
 */

/** @returns {GitResult | null} */
export const readResult = () =>
  // Only publishResult writes the key, always as a result.
  /** @type {GitResult | null} */ (shared(KEY.result)) ?? null;

/** @param {GitResult | null} result null to clear it */
export const publishResult = (result) => setShared(KEY.result, result);

/**
 * Runs an order through forge-git.sh run; never throws.
 * @param {GitOrder} order
 * @returns {Promise<GitResult>}
 */
export const runOrder = async (order) => {
  const { args, id, label, op, top } = order;
  const argv = ["run", top, op, ...args];
  try {
    const result = await exec("bash", [SCRIPT, ...argv], {
      timeout: removesWorktree(order) ? TIMEOUT.tree : TIMEOUT.network,
    });
    return {
      id,
      message: result.code === 0 ? label : failure(result),
      ok: result.code === 0,
      retry: result.code === NEEDS_CREDENTIALS ? inTerminal(argv) : [],
      top,
    };
  } catch (error) {
    return { id, message: String(error), ok: false, retry: [], top };
  }
};

/**
 * What an operation run at once answered: whether it was done, and what it printed, else git's words for why not.
 * @typedef {{ ok: boolean, said: string }} RunAnswer
 */

/**
 * Runs a discard of the Changes panel through forge-git.sh run at once, outside the panel's orders: the Changes panel
 * holds what goes, a hunk too long for the orders' shared list. Where forge-git.sh kept a copy of what went, or why
 * nothing went; never throws.
 * @param {string} top the file's checkout
 * @param {string[]} args the operation (GIT_OP.discard or GIT_OP.discardHunk) and its arguments
 * @returns {Promise<RunAnswer>}
 */
export const runDiscard = async (top, args) => {
  try {
    const result = await exec("bash", [SCRIPT, "run", top, ...args], {
      timeout: TIMEOUT.read,
    });
    return result.code === 0
      ? { ok: true, said: result.stdout.trim() }
      : { ok: false, said: failure(result) };
  } catch (error) {
    return { ok: false, said: String(error) };
  }
};

/** @returns {Record<string, string>} the repository picked by hand in the panel, by its main checkout, by space id */
export const readGitPicks = () =>
  // Only keepGitPick writes the key, always as folders by space id.
  /** @type {Record<string, string> | null} */ (shared(KEY.picks)) ?? {};

/**
 * Keeps the repository picked by hand in the panel for a space, for every copy.
 * @param {string} space its id
 * @param {string} repo its main checkout's folder
 */
export const keepGitPick = (space, repo) =>
  setShared(
    KEY.picks,
    withPick(
      readGitPicks(),
      space,
      repo,
      spaces().map(({ id }) => id),
    ),
  );

/**
 * Each repository's git folder, which holds its refs, asked of git once.
 * @param {Map<string, string>} known by the repository's main checkout
 * @param {string} repo
 * @returns {Promise<string | null>}
 */
const gitFolderOf = async (known, repo) => {
  const folder = known.get(repo);
  if (folder !== undefined) return folder;
  const result = await exec(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd: repo, timeout: TIMEOUT.read },
  );
  if (result.code !== 0) return null;
  const found = result.stdout.trim();
  known.set(repo, found);
  return found;
};

// What ends a wait of the follower: a repository's git changed, it was woken, or the clock.
const WOKEN = Object.freeze({ change: "change", clock: "clock" });

/**
 * Fetches the shown forge's repositories in the background until the copy closes: every so often, all at once, while
 * the window shows; wakes the refs' follower after each round.
 * @param {AsyncContext} cx
 * @param {() => string[]} reposNow
 * @param {() => void} fetched
 * @returns {Task}
 */
const fetchInBackground = (cx, reposNow, fetched) =>
  cx.spawn(async (cx) => {
    await cx.sleep(TIMING.firstFetch);
    for (;;) {
      if (window()?.visible !== false) {
        await Promise.allSettled(
          reposNow().map((repo) => fetchRepo(repo, TIMEOUT.background)),
        );
        fetched();
      }
      await cx.sleep(TIMING.fetch);
    }
  });

/**
 * Follows the shown forge's repositories until the copy closes: reads their refs now, again when their git changes,
 * when `wake` is called (and after each background fetch) and every so often; never two reads at once, and a slow read
 * waits longer before the next. A read that fails is logged and the last good one stands. What it published of
 * repositories it no longer follows goes.
 * @param {AsyncContext} cx
 * @param {() => string[]} reposNow the shown forge's repositories, by their main checkout, asked at every read
 * @returns {{ close: () => void, wake: () => void }}
 */
export const followRepos = (cx, reposNow) => {
  let asked = false;
  /** @type {(() => void) | null} */
  let woken = null;
  /** @type {Map<string, string>} */
  const folders = new Map();
  const wake = () => {
    asked = true;
    woken?.();
  };
  const fetching = fetchInBackground(cx, reposNow, wake);
  const task = cx.spawn(async (cx) => {
    for (;;) {
      asked = false;
      const repos = reposNow();
      const started = Date.now();
      for (const repo of repos) {
        const from = Date.now();
        try {
          publishRefs(repo, await readRefs(repo), from);
        } catch (error) {
          logError(`the refs of ${repo} could not be read`, error);
        }
      }
      keepRefsOf(repos);
      const took = Date.now() - started;
      const watched = (
        await Promise.all(repos.map((repo) => gitFolderOf(folders, repo)))
      ).filter((folder) => folder !== null);
      const watches = watched
        .slice(0, WATCHED)
        .map((folder) => watchFolder(folder));
      const clock = cx.sleep(TIMING.poll).then(() => WOKEN.clock);
      try {
        if (!asked)
          await Promise.race([
            ...watches.map((watch) => watch.then(() => WOKEN.change)),
            clock,
            new Promise((resolve) => {
              woken = () => resolve(WOKEN.change);
            }),
          ]);
      } catch (error) {
        // A watch refused (the app keeps so many at once): the clock reads again.
        logError("a repository could not be watched", error);
        await clock;
      }
      woken = null;
      for (const watch of watches) watch.cancel();
      await cx.sleep(
        Math.min(TIMING.cap, Math.max(TIMING.settle, TIMING.backoff * took)),
      );
    }
  });
  return {
    close: () => {
      fetching.cancel();
      task.cancel();
    },
    wake,
  };
};
