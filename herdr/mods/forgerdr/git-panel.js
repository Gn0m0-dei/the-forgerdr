// The Git panel: a repository's commit graph drawn in lanes, its branches, origin's, its tags and stashes
// (bin/forge-git.sh), what a right click offers on each, which of those ask first, the rows its orders keep busy, the
// rows of a commit's diff, and the conflicts of an operation that stopped. Pure: Node tests it (test/herdr-git.test.mjs).
import { deepestHolder, discardedLine, discardLabel } from "./changes.js";
import { counted } from "./format.js";
import { fileSpots } from "./highlight.js";
import {
  capPieces,
  diffPieces,
  fileId,
  monoAdvance,
  moreNote,
  parseDiff,
  sizeNote,
  startsFolded,
} from "./round.js";

/** @typedef {import("./changes.js").Discard} Discard */
/** @typedef {import("./changes.js").SessionOption} SessionOption */
/** @typedef {import("herdr").Status} Status */
/** @typedef {import("./changes.js").TreeRepo} TreeRepo */
/** @typedef {import("./ide.js").Editor} Editor */
/** @typedef {import("./round.js").DiffFile} DiffFile */
/** @typedef {import("./highlight.js").HunkSpot} HunkSpot */
/** @typedef {import("./round.js").DiffRow} DiffRow */

/**
 * A branch of the repository, as forge-git.sh refs reads it.
 * @typedef {object} BranchRef
 * @property {string} name
 * @property {string} sha
 * @property {string | null} upstream
 * @property {number} ahead commits it has that its upstream lacks
 * @property {number} behind commits its upstream has that it lacks
 * @property {string | null} worktree the checkout that has it open, by folder
 * @property {boolean} held the base holds it and it is not the base, open in a checkout or not
 * @property {boolean} merged held, and no checkout has it open
 */

/** @typedef {{ name: string, sha: string }} NamedRef */
/** @typedef {{ ref: string, sha: string, message: string }} StashRef */

// What a checkout can be in the middle of, as forge-git.sh tells it.
export const GIT_STATE = Object.freeze({
  cherryPick: "cherry-pick",
  merge: "merge",
  rebase: "rebase",
  revert: "revert",
});

/** @typedef {typeof GIT_STATE[keyof typeof GIT_STATE]} GitState */

/**
 * @typedef {object} CheckoutHead
 * @property {string | null} branch null when detached
 * @property {string} sha
 * @property {GitState | null} op
 * @property {string[]} conflicts the paths git left unmerged
 */

/**
 * @typedef {object} RepoRefs
 * @property {string} repo its main checkout's folder
 * @property {string} base
 * @property {boolean} origin
 * @property {Record<string, CheckoutHead>} head by checkout folder, the main one first
 * @property {BranchRef[]} local
 * @property {NamedRef[]} remote origin's, as origin/<name>
 * @property {NamedRef[]} tags
 * @property {StashRef[]} stashes
 */

/** @typedef {{ sha: string, parents: string[], author: string, at: number, subject: string }} GraphCommit */

// The graph's measures in pixels, how many commits a read brings, how many lanes are drawn at most, and how many
// colours the lanes take in turn.
export const GRAPH = Object.freeze({
  batch: 2000,
  colours: 6,
  lane: 14,
  lanes: 16,
  row: 26,
});

/**
 * The lanes after the last row drawn: each awaits the commit that comes down it, null for a free one. A batch goes on
 * from where the one before left them.
 * @typedef {{ lanes: (string | null)[] }} LaneState
 */

/** @returns {LaneState} */
export const laneStart = () => ({ lanes: [] });

/**
 * A line of a row, from a lane at one edge to a lane at the middle: in the top half from the top edge down to the
 * commit, in the bottom half from the commit down to the bottom edge.
 * @typedef {{ from: number, to: number, colour: number }} Segment
 */

/**
 * @typedef {object} GraphRow
 * @property {string} sha
 * @property {number} lane the commit's
 * @property {number} colour the commit's lane's, an index into the palette
 * @property {Segment[]} top
 * @property {Segment[]} bottom
 * @property {number} width how many lanes it draws
 */

/** @param {number} lane */
const colourOf = (lane) => lane % GRAPH.colours;

/** @param {number} from @param {number} to @param {number} coloured the lane whose colour the line takes */
const segment = (from, to, coloured) => ({
  colour: colourOf(coloured),
  from,
  to,
});

/** @param {(string | null)[]} lanes without the free lanes at the end */
const trimmed = (lanes) => {
  const last = lanes.findLastIndex((sha) => sha !== null);
  return lanes.slice(0, last + 1);
};

/**
 * One commit's row, and the lanes after it. Its lane is the first that awaits it, else the first free one, else a new
 * one; every other lane that awaits it comes into it. Its first parent goes on down its lane; another parent goes down
 * the lane that awaits it already, else a free one, else a new one.
 * @param {GraphCommit} commit
 * @param {(string | null)[]} lanes
 * @returns {{ row: GraphRow, lanes: (string | null)[] }}
 */
const rowOf = (commit, lanes) => {
  const hits = lanes.flatMap((sha, index) =>
    sha === commit.sha ? [index] : [],
  );
  const free = lanes.indexOf(null);
  const lane = hits.at(0) ?? (free === -1 ? lanes.length : free);
  const top = lanes.flatMap((sha, index) => {
    if (sha === null) return [];
    return hits.includes(index)
      ? [segment(index, lane, index)]
      : [segment(index, index, index)];
  });
  const [first, ...others] = commit.parents;
  const after = lanes.map((sha) => (sha === commit.sha ? null : sha));
  if (lane === after.length) after.push(null);
  after[lane] = first ?? null;
  const merges = others.map((parent) => {
    const waiting = after.indexOf(parent);
    if (waiting !== -1) return waiting;
    const hole = after.indexOf(null);
    const at = hole === -1 ? after.length : hole;
    after[at] = parent;
    return at;
  });
  // A lane that went on past this commit, neither its own nor one that came into it.
  /** @param {number} index */
  const passing = (index) =>
    index !== lane &&
    (lanes[index] ?? null) !== null &&
    lanes[index] !== commit.sha;
  const bottom = after.flatMap((sha, index) => {
    if (sha === null) return [];
    return [
      ...(index === lane || passing(index)
        ? [segment(index, index, index)]
        : []),
      ...(merges.includes(index) ? [segment(lane, index, index)] : []),
    ];
  });
  const width =
    Math.max(
      lane,
      ...[...top, ...bottom].flatMap(({ from, to }) => [from, to]),
    ) + 1;
  return {
    lanes: trimmed(after),
    row: { bottom, colour: colourOf(lane), lane, sha: commit.sha, top, width },
  };
};

/**
 * The rows of a batch of commits in topological order, newest first, and the lanes after them for the next batch.
 * @param {GraphCommit[]} commits
 * @param {LaneState} state where the batch before left the lanes
 * @returns {{ rows: GraphRow[], state: LaneState }}
 */
export const graphRows = (commits, state) => {
  let lanes = state.lanes;
  const rows = commits.map((commit) => {
    const next = rowOf(commit, lanes);
    lanes = next.lanes;
    return next.row;
  });
  return { rows, state: { lanes } };
};

// What a chip beside a commit names.
export const CHIP = Object.freeze({
  head: "head",
  local: "local",
  remote: "remote",
  tag: "tag",
});

/**
 * @typedef {{ kind: "local", name: string, worktree: string | null }
 *   | { kind: "remote", name: string }
 *   | { kind: "tag", name: string }
 *   | { kind: "head", name: string, worktree: string }} Chip
 */

/**
 * The chips each commit carries: its branches (with the checkout that has one open), origin's, its tags, and a checkout
 * whose HEAD is detached there.
 * @param {RepoRefs} refs
 * @returns {Map<string, Chip[]>} by sha
 */
export const chipsBySha = (refs) => {
  /** @type {[string, Chip][]} */
  const chips = [
    ...refs.local.map(
      /** @returns {[string, Chip]} */ ({ name, sha, worktree }) => [
        sha,
        { kind: CHIP.local, name, worktree },
      ],
    ),
    ...refs.remote.map(
      /** @returns {[string, Chip]} */ ({ name, sha }) => [
        sha,
        { kind: CHIP.remote, name },
      ],
    ),
    ...refs.tags.map(
      /** @returns {[string, Chip]} */ ({ name, sha }) => [
        sha,
        { kind: CHIP.tag, name },
      ],
    ),
    ...Object.entries(refs.head).flatMap(
      /** @returns {[string, Chip][]} */ ([top, { branch, sha }]) =>
        branch === null
          ? [[sha, { kind: CHIP.head, name: "HEAD", worktree: top }]]
          : [],
    ),
  ];
  const bySha = Map.groupBy(chips, ([sha]) => sha);
  return new Map(
    [...bySha].map(([sha, pairs]) => [sha, pairs.map(([, chip]) => chip)]),
  );
};

// The operations of forge-git.sh run, by the name it takes.
export const GIT_OP = Object.freeze({
  abort: "abort",
  branch: "branch",
  cherryPick: "cherry-pick",
  clean: "clean",
  continue: "continue",
  delete: "delete",
  deleteBranches: "delete-branches",
  deleteForce: "delete-force",
  deleteRemote: "delete-remote",
  detach: "detach",
  discard: "discard",
  discardHunk: "discard-hunk",
  discardLines: "discard-lines",
  fastForward: "fast-forward",
  merge: "merge",
  ours: "ours",
  pull: "pull",
  pullBranches: "pull-branches",
  push: "push",
  pushBranches: "push-branches",
  pushForce: "push-force",
  pushLease: "push-lease",
  rebase: "rebase",
  rename: "rename",
  reset: "reset",
  resolve: "resolve",
  revert: "revert",
  stashApply: "stash-apply",
  stashDrop: "stash-drop",
  switch: "switch",
  tag: "tag",
  theirs: "theirs",
  track: "track",
  unsetUpstream: "unset-upstream",
  upstream: "upstream",
});

/** @typedef {typeof GIT_OP[keyof typeof GIT_OP]} GitOp */

/**
 * An operation to run, as forge-git.sh run takes it: in a checkout's folder, with its arguments, and what the panel
 * calls it.
 * @typedef {{ top: string, op: GitOp, args: string[], label: string }} GitCommand
 */

// Why an operation asks first: there is no undo.
export const ASK = Object.freeze({
  agent: "agent",
  branches: "branches",
  clean: "clean",
  drop: "drop",
  force: "force",
  hard: "hard",
  remote: "remote",
  unpushed: "unpushed",
  worktree: "worktree",
});

/** @typedef {typeof ASK[keyof typeof ASK]} AskKind */

/**
 * What an operation asks before it runs, and the AI session at work in the checkout it changes, when one is; one on
 * several branches carries its own words, made with the menu that offers it: the lines that name them and its yes.
 * @typedef {{ kind: Exclude<AskKind, typeof ASK.branches>, agent: string | null }
 *   | { kind: typeof ASK.branches, agent: null, lines: string[], confirm: string }} Ask
 */

/** @type {Partial<Record<GitOp, Exclude<AskKind, typeof ASK.branches>>>} */
const ASKED = {
  [GIT_OP.clean]: ASK.clean,
  [GIT_OP.deleteForce]: ASK.unpushed,
  [GIT_OP.deleteRemote]: ASK.remote,
  [GIT_OP.pushForce]: ASK.force,
  [GIT_OP.pushLease]: ASK.force,
  [GIT_OP.stashDrop]: ASK.drop,
};

// What rewrites or changes the checkout's branch under an agent at work in it.
/** @type {ReadonlySet<GitOp>} */
const UNDER_AGENT = new Set([
  GIT_OP.detach,
  GIT_OP.rebase,
  GIT_OP.reset,
  GIT_OP.switch,
  GIT_OP.track,
]);

// What takes a branch from the worktree that has it open, named after it, removing that worktree first.
/** @type {ReadonlySet<GitOp>} */
const FROM_WORKTREE = new Set([
  GIT_OP.delete,
  GIT_OP.deleteForce,
  GIT_OP.switch,
]);

// What acts on several branches and goes on past one it cannot act on: what fails says which were not done.
/** @type {ReadonlySet<GitOp>} */
const SEVERAL = new Set([
  GIT_OP.deleteBranches,
  GIT_OP.pullBranches,
  GIT_OP.pushBranches,
]);

const HARD = "hard";

/**
 * Whether an operation takes its branch from the worktree that has it open, removing that worktree first: it asks
 * first.
 * @param {GitCommand} command
 */
export const removesWorktree = ({ op, args }) =>
  FROM_WORKTREE.has(op) && args.length === 2;

/**
 * Whether an operation is given the time a whole tree takes to delete: one that removes a worktree, or acts on several
 * branches, each with its own push, pull or worktree.
 * @param {GitCommand} command
 */
export const runsLong = (command) =>
  removesWorktree(command) || SEVERAL.has(command.op);

/**
 * What an operation asks first, if anything: a hard reset, a worktree removed to take its branch, a force push, a
 * branch deleted with commits pushed nowhere, origin's branch deleted, the merged branches cleaned, a stash dropped; and
 * a checkout, a rebase or a reset of a checkout an AI session is at work in.
 * @param {GitCommand} command
 * @param {string | null} working the session at work in the checkout acted in, by its title
 * @returns {Ask | null}
 */
export const askOf = (command, working) => {
  const { op, args } = command;
  if (op === GIT_OP.reset && args.at(0) === HARD)
    return { agent: working, kind: ASK.hard };
  if (removesWorktree(command))
    return {
      agent: UNDER_AGENT.has(op) ? working : null,
      kind: ASK.worktree,
    };
  const kind = ASKED[op];
  if (kind !== undefined) return { agent: null, kind };
  return UNDER_AGENT.has(op) && working !== null
    ? { agent: working, kind: ASK.agent }
    : null;
};

// What a right click lands on.
export const TARGET = Object.freeze({
  branch: "branch",
  branches: "branches",
  commit: "commit",
  conflict: "conflict",
  local: "local",
  remote: "remote",
  stash: "stash",
});

/** @typedef {typeof TARGET[keyof typeof TARGET]} TargetKind */

/**
 * The fields each target carries, by its kind: a branch or origin's by its name, branches chosen together (local ones
 * and origin's, as origin/<name>), a commit, a file in conflict by its path in the checkout acted in, a stash by its
 * place and the commit read there; the local branches' head, none.
 * @typedef {object} GitTargetFields
 * @property {{ name: string }} branch
 * @property {{ locals: string[], remotes: string[] }} branches
 * @property {{ sha: string, subject: string }} commit
 * @property {{ path: string }} conflict
 * @property {{}} local
 * @property {{ name: string }} remote
 * @property {{ ref: string, sha: string }} stash
 */

/** @typedef {{ [K in TargetKind]: { kind: K } & GitTargetFields[K] }[TargetKind]} GitTarget */

// What an order acts on, the row the panel marks while it waits or runs: a branch, its own or origin's, by its name; a
// commit; a stash, by the commit read there, as the stack moves while an order waits.
export const SUBJECT = Object.freeze({
  branch: "branch",
  commit: "commit",
  stash: "stash",
});

/** @typedef {typeof SUBJECT[keyof typeof SUBJECT]} SubjectKind */

/** @typedef {{ kind: SubjectKind, name: string }} GitSubject */

/** @param {string} name @returns {GitSubject} */
const branchSubject = (name) => ({ kind: SUBJECT.branch, name });

/** @param {string} sha @returns {GitSubject} */
const commitSubject = (sha) => ({ kind: SUBJECT.commit, name: sha });

/** @param {string} sha the commit read at the stash's place @returns {GitSubject} */
const stashSubject = (sha) => ({ kind: SUBJECT.stash, name: sha });

/** The row each target stands for; the local branches' head and a file in conflict for none. @type {{ readonly [K in TargetKind]: (target: GitTargetFields[K]) => GitSubject | null }} */
const SUBJECT_OF = Object.freeze({
  [TARGET.branch]: ({ name }) => branchSubject(name),
  [TARGET.branches]: () => null,
  [TARGET.commit]: ({ sha }) => commitSubject(sha),
  [TARGET.conflict]: () => null,
  [TARGET.local]: () => null,
  [TARGET.remote]: ({ name }) => branchSubject(name),
  [TARGET.stash]: ({ sha }) => stashSubject(sha),
});

/**
 * The row a target stands for, which shows the orders that act on it.
 * @template {TargetKind} K
 * @param {{ kind: K } & GitTargetFields[K]} target
 */
export const subjectOf = (target) => SUBJECT_OF[target.kind](target);

// What a menu item does.
export const ACTION = Object.freeze({
  command: "command",
  editor: "editor",
  ide: "ide",
  name: "name",
  remove: "remove",
  show: "show",
  worktree: "worktree",
});

/** @typedef {typeof ACTION[keyof typeof ACTION]} ActionKind */

/**
 * What an operation that asks a name first names: a new branch or tag at a commit, a branch's new name, or origin's
 * branch a branch follows.
 * @typedef {typeof GIT_OP.branch | typeof GIT_OP.tag | typeof GIT_OP.rename | typeof GIT_OP.upstream} NameOp
 */

/**
 * The fields each action carries, by its kind: an operation, what it asks first and the row its order changes; a name
 * to ask for an operation, of a subject (the commit a new branch or tag is made at, the branch renamed or given an
 * upstream) with the field filled in first, and the row its order marks (a new ref's source); the checkout whose space
 * to show; the worktree to remove, as the forge's Remove worktree does; the branch a worktree is made on; a file to
 * open in the IDE or in an editor.
 * @typedef {object} GitActionFields
 * @property {{ command: GitCommand, ask: Ask | null, on: GitSubject | null, more?: GitSubject[] }} command
 * @property {{ editor: Editor, path: string }} editor
 * @property {{ top: string, path: string }} ide
 * @property {{ op: NameOp, top: string, subject: string, value: string, on: GitSubject | null }} name
 * @property {{ top: string }} remove
 * @property {{ top: string }} show
 * @property {{ branch: string }} worktree
 */

/** @typedef {{ [K in ActionKind]: { kind: K } & GitActionFields[K] }[ActionKind]} GitAction */

/** @typedef {{ label: string, action: GitAction }} GitMenuItem */

/**
 * What the menu knows: the repository's refs, the checkout acted in (the shown space's), the editors installed and
 * the AI session at work in that checkout.
 * @typedef {object} MenuContext
 * @property {RepoRefs} refs
 * @property {{ top: string, branch: string | null }} acting
 * @property {Editor[]} editors
 * @property {string | null} working by its title
 */

/**
 * @param {GitOp} op
 * @param {string[]} args
 * @param {string} label
 * @param {string} top
 * @param {string | null} working
 * @param {GitSubject | null} on the row the order changes
 * @returns {GitMenuItem}
 */
const run = (op, args, label, top, working, on) => {
  const command = { args, label, op, top };
  return {
    action: { ask: askOf(command, working), command, kind: ACTION.command, on },
    label,
  };
};

/**
 * The row an order that changes the checkout acted in marks: its branch, or the commit HEAD is on when detached.
 * @param {MenuContext} context
 * @returns {GitSubject | null}
 */
const actingSubject = ({ acting, refs }) => {
  if (acting.branch !== null) return branchSubject(acting.branch);
  const sha = refs.head[acting.top]?.sha;
  return sha === undefined ? null : commitSubject(sha);
};

const ORIGIN = "origin/";

// Where git keeps local and remote-tracking branches. An operation names a branch in full: git reads a short name as a
// tag first, and a fetch brings in origin's tags, one named main or origin/main among them.
const REFS = Object.freeze({ heads: "refs/heads/", remotes: "refs/remotes/" });

/**
 * @param {MenuContext} context
 * @param {string} name what the acting branch would be rebased onto or merge, as the menu says it
 * @param {string} ref the same branch in full
 */
const rebaseAndMerge = ({ acting, working }, name, ref) =>
  acting.branch === null || acting.branch === name
    ? []
    : [
        run(
          GIT_OP.rebase,
          [ref],
          `Rebase ${acting.branch} onto ${name}`,
          acting.top,
          working,
          branchSubject(acting.branch),
        ),
        run(
          GIT_OP.merge,
          [ref],
          `Merge ${name} into ${acting.branch}`,
          acting.top,
          working,
          branchSubject(acting.branch),
        ),
      ];

/** @param {MenuContext} context @param {string} name origin's branch, without origin/ */
const deleteRemote = ({ refs, working }, name) =>
  refs.origin && refs.remote.some((one) => one.name === `${ORIGIN}${name}`)
    ? [
        run(
          GIT_OP.deleteRemote,
          [name],
          `Delete ${ORIGIN}${name}`,
          refs.repo,
          working,
          branchSubject(`${ORIGIN}${name}`),
        ),
      ]
    : [];

/**
 * @param {NameOp} op
 * @param {string} subject
 * @param {string} top
 * @param {string} label
 * @param {GitSubject} on the row the order changes, or its source for a new branch or tag
 * @param {string} [value] what the field holds first
 * @returns {GitMenuItem}
 */
const asking = (op, subject, top, label, on, value = "") => ({
  action: { kind: ACTION.name, on, op, subject, top, value },
  label,
});

/** @param {string} top @returns {GitMenuItem} */
const showSpace = (top) => ({
  action: { kind: ACTION.show, top },
  label: "Show its space",
});

/**
 * What checks a local branch out in the checkout acted in: there when it is open nowhere; from the worktree that has it
 * open, removing that worktree first; never from the main checkout, whose space is shown instead; nothing for the
 * branch the checkout acted in has open.
 * @param {BranchRef} branch
 * @param {MenuContext} context
 * @returns {GitMenuItem | null}
 */
const checkoutOf = ({ name, worktree }, { acting, refs, working }) => {
  if (worktree === null)
    return run(
      GIT_OP.switch,
      [name],
      `Check out ${name}`,
      acting.top,
      working,
      branchSubject(name),
    );
  if (worktree === acting.top) return null;
  if (worktree === refs.repo) return showSpace(worktree);
  return run(
    GIT_OP.switch,
    [name, worktree],
    `Check out ${name}, removing its worktree`,
    acting.top,
    working,
    branchSubject(name),
  );
};

/**
 * What pulls a branch: in the checkout that has it open; open nowhere and following origin, a fast-forward to origin's.
 * @param {BranchRef} branch
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const pullOf = ({ name, upstream, worktree }, { refs, working }) => {
  if (!refs.origin || upstream === null) return [];
  if (worktree !== null)
    return [
      run(
        GIT_OP.pull,
        [],
        `Pull ${name}`,
        worktree,
        working,
        branchSubject(name),
      ),
    ];
  return upstream.startsWith(ORIGIN)
    ? [
        run(
          GIT_OP.fastForward,
          [name],
          `Pull ${name}`,
          refs.repo,
          working,
          branchSubject(name),
        ),
      ]
    : [];
};

/**
 * What sets or unsets the branch of origin a branch follows; the field filled with origin's of its name when there is.
 * @param {BranchRef} branch
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const upstreamOf = ({ name, upstream }, { refs, working }) => {
  const same = `${ORIGIN}${name}`;
  return [
    ...(refs.origin
      ? [
          asking(
            GIT_OP.upstream,
            name,
            refs.repo,
            `Set upstream of ${name}…`,
            branchSubject(name),
            refs.remote.some((one) => one.name === same) ? same : "",
          ),
        ]
      : []),
    ...(upstream === null
      ? []
      : [
          run(
            GIT_OP.unsetUpstream,
            [name],
            `Unset upstream of ${name}`,
            refs.repo,
            working,
            branchSubject(name),
          ),
        ]),
  ];
};

/**
 * Whether a branch has commits nobody else has: ahead of its upstream, or none and the base holding it not.
 * @param {BranchRef} branch
 */
const pushedNowhere = ({ ahead, upstream, held }) =>
  ahead > 0 || (upstream === null && !held);

/**
 * What deletes a branch: open nowhere; open in a worktree other than the checkout acted in, removing it first; never
 * the main checkout's. With commits nobody else has (ahead of its upstream, or none and the base holding it not), by
 * force, which asks first.
 * @param {BranchRef} branch
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const deleteOf = (branch, { acting, refs, working }) => {
  const { name, worktree } = branch;
  const op = pushedNowhere(branch) ? GIT_OP.deleteForce : GIT_OP.delete;
  if (worktree === null)
    return [
      run(
        op,
        [name],
        `Delete ${name}`,
        refs.repo,
        working,
        branchSubject(name),
      ),
    ];
  return worktree === acting.top || worktree === refs.repo
    ? []
    : [
        run(
          op,
          [name, worktree],
          `Delete ${name}, removing its worktree`,
          refs.repo,
          working,
          branchSubject(name),
        ),
      ];
};

/**
 * @param {BranchRef} branch
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const branchItems = (branch, context) => {
  const { acting, refs, working } = context;
  const { name, worktree } = branch;
  const checkout = checkoutOf(branch, context);
  // Open in a worktree of its own: never the main checkout, which stays.
  const linked = worktree !== null && worktree !== refs.repo;
  const remote = refs.remote.find((one) => one.name === `${ORIGIN}${name}`);
  return [
    ...(checkout === null ? [] : [checkout]),
    ...(linked && worktree !== acting.top ? [showSpace(worktree)] : []),
    ...rebaseAndMerge(context, name, `${REFS.heads}${name}`),
    ...pullOf(branch, context),
    ...(refs.origin
      ? [
          run(
            GIT_OP.push,
            [name],
            `Push ${name}`,
            refs.repo,
            working,
            branchSubject(name),
          ),
        ]
      : []),
    ...(refs.origin && remote !== undefined
      ? [
          run(
            GIT_OP.pushLease,
            [name, remote.sha],
            `Force push ${name} with lease`,
            refs.repo,
            working,
            branchSubject(name),
          ),
        ]
      : []),
    ...(refs.origin
      ? [
          run(
            GIT_OP.pushForce,
            [name],
            `Force push ${name}`,
            refs.repo,
            working,
            branchSubject(name),
          ),
        ]
      : []),
    ...upstreamOf(branch, context),
    asking(
      GIT_OP.branch,
      branch.sha,
      refs.repo,
      `New branch from ${name}…`,
      branchSubject(name),
    ),
    asking(
      GIT_OP.rename,
      name,
      refs.repo,
      `Rename ${name}…`,
      branchSubject(name),
      name,
    ),
    ...(worktree === null
      ? [
          {
            action: { branch: name, kind: ACTION.worktree },
            label: `New worktree on ${name}`,
          },
        ]
      : []),
    ...(linked
      ? [
          {
            action: { kind: ACTION.remove, top: worktree },
            label: "Remove worktree…",
          },
        ]
      : []),
    ...deleteOf(branch, context),
  ];
};

/**
 * @param {string} remote origin/<name>
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const remoteItems = (remote, context) => {
  const name = remote.slice(ORIGIN.length);
  const ref = `${REFS.remotes}${remote}`;
  const local = context.refs.local.find((one) => one.name === name);
  const checkout = remoteCheckout(remote, context);
  return [
    ...(checkout === null ? [] : [checkout]),
    ...(local === undefined
      ? [
          {
            action: { branch: name, kind: ACTION.worktree },
            label: `New worktree on ${name}`,
          },
        ]
      : []),
    ...rebaseAndMerge(context, remote, ref),
    ...deleteRemote(context, name),
  ];
};

/**
 * What checks origin's branch out: the local branch of its name when there is one, by its rules; else a new local one
 * that follows it.
 * @param {string} remote origin/<name>
 * @param {MenuContext} context
 * @returns {GitMenuItem | null}
 */
const remoteCheckout = (remote, context) => {
  const name = remote.slice(ORIGIN.length);
  const local = context.refs.local.find((one) => one.name === name);
  return local === undefined
    ? run(
        GIT_OP.track,
        [`${REFS.remotes}${remote}`],
        `Check out ${name}`,
        context.acting.top,
        context.working,
        branchSubject(remote),
      )
    : checkoutOf(local, context);
};

const RESETS = Object.freeze(["soft", "mixed", HARD]);

/**
 * What checks a commit out in the checkout acted in, leaving it on no branch.
 * @param {string} sha
 * @param {MenuContext} context
 */
const commitCheckout = (sha, { acting, working }) =>
  run(
    GIT_OP.detach,
    [sha],
    "Check out this commit",
    acting.top,
    working,
    commitSubject(sha),
  );

/**
 * @param {string} sha
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const commitItems = (sha, context) => {
  const { acting, refs, working } = context;
  const branch = acting.branch ?? "HEAD";
  const changed = actingSubject(context);
  return [
    commitCheckout(sha, context),
    run(
      GIT_OP.cherryPick,
      [sha],
      `Cherry-pick into ${branch}`,
      acting.top,
      working,
      changed,
    ),
    run(
      GIT_OP.revert,
      [sha],
      `Revert in ${branch}`,
      acting.top,
      working,
      changed,
    ),
    ...RESETS.map((mode) =>
      run(
        GIT_OP.reset,
        [mode, sha],
        `Reset ${branch} here: ${mode}`,
        acting.top,
        working,
        changed,
      ),
    ),
    asking(
      GIT_OP.branch,
      sha,
      refs.repo,
      "New branch here…",
      commitSubject(sha),
    ),
    asking(GIT_OP.tag, sha, refs.repo, "New tag here…", commitSubject(sha)),
  ];
};

// Which side of a conflict is the checkout's own branch, as git names it: a rebase replays the checkout's commits on
// the other branch, so git's ours is the other one there.
export const SIDE = Object.freeze({ mine: "mine", theirs: "theirs" });

/** @typedef {typeof SIDE[keyof typeof SIDE]} ConflictSide */

/** @type {Record<GitState, Record<ConflictSide, GitOp>>} */
const SIDE_FLAG = {
  [GIT_STATE.cherryPick]: { mine: GIT_OP.ours, theirs: GIT_OP.theirs },
  [GIT_STATE.merge]: { mine: GIT_OP.ours, theirs: GIT_OP.theirs },
  [GIT_STATE.rebase]: { mine: GIT_OP.theirs, theirs: GIT_OP.ours },
  [GIT_STATE.revert]: { mine: GIT_OP.ours, theirs: GIT_OP.theirs },
};

/**
 * The flag that keeps one side of a conflict whole, mine being the checkout's own branch.
 * @param {GitState} state
 * @param {ConflictSide} side
 */
export const sideFlag = (state, side) => SIDE_FLAG[state][side];

/**
 * @param {string} path in the checkout acted in
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const conflictItems = (path, { acting, editors, refs, working }) => {
  const state = refs.head[acting.top]?.op ?? null;
  const whole = `${acting.top}/${path}`;
  return [
    {
      action: { kind: ACTION.ide, path: whole, top: acting.top },
      label: "Open in the IDE",
    },
    ...editors.map((editor) => ({
      action: { editor, kind: ACTION.editor, path: whole },
      label: `Open in ${editor.name}`,
    })),
    ...(state === null
      ? []
      : [
          run(
            sideFlag(state, SIDE.mine),
            [path],
            "Keep mine",
            acting.top,
            working,
            null,
          ),
          run(
            sideFlag(state, SIDE.theirs),
            [path],
            "Keep theirs",
            acting.top,
            working,
            null,
          ),
          run(
            GIT_OP.resolve,
            [path],
            "Mark resolved",
            acting.top,
            working,
            null,
          ),
        ]),
  ];
};

/**
 * The branches merged into the base that no checkout has open, the base aside (forge-git.sh refs tells each).
 * @param {RepoRefs} refs
 */
export const cleanable = (refs) =>
  refs.local.filter(({ merged }) => merged).map(({ name }) => name);

/**
 * A branch chosen with others that an order leaves as it is, and why.
 * @typedef {{ name: string, why: string }} Staying
 */

/** @param {Staying[]} staying */
const stayLines = (staying) =>
  staying.length === 0
    ? []
    : [
        `These stay: ${staying.map(({ name, why }) => `${name} (${why})`).join(", ")}`,
      ];

/** "a", "a and b", "a, b and c". @param {string[]} names */
const listed = (names) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** @param {number} count */
const branchCount = (count) => counted(count, "branch", "branches");

/**
 * An order on several branches: its question names them, and it marks all of their rows.
 * @param {GitCommand} command
 * @param {string} confirm its question's yes
 * @param {string[]} lines what its question says
 * @param {GitSubject[]} subjects its rows
 * @returns {GitMenuItem}
 */
const several = (command, confirm, lines, subjects) => {
  const [on = null, ...more] = subjects;
  return {
    action: {
      ask: { agent: null, confirm, kind: ASK.branches, lines },
      command,
      kind: ACTION.command,
      more,
      on,
    },
    label: command.label,
  };
};

/**
 * What pulls local branches chosen together: each as Pull does one, so one that follows no branch of origin stays.
 * @param {BranchRef[]} locals
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const pullSeveral = (locals, { acting, refs }) => {
  const taking = locals.filter(
    ({ upstream, worktree }) =>
      refs.origin &&
      upstream !== null &&
      (worktree !== null || upstream.startsWith(ORIGIN)),
  );
  if (!taking.length) return [];
  const names = taking.map(({ name }) => name);
  const staying = locals
    .filter((branch) => !taking.includes(branch))
    .map(({ name }) => ({ name, why: "follows no branch of origin" }));
  return [
    several(
      {
        args: names,
        label: `Pull ${branchCount(names.length)}`,
        op: GIT_OP.pullBranches,
        top: acting.top,
      },
      "Pull them",
      [
        "Each takes what origin has, with a pull where it is open, else as a fast-forward:",
        ...names,
        ...stayLines(staying),
      ],
      names.map(branchSubject),
    ),
  ];
};

/**
 * What pushes local branches chosen together, in one push, each to origin's of its name.
 * @param {BranchRef[]} locals
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const pushSeveral = (locals, { acting, refs }) => {
  if (!refs.origin) return [];
  const names = locals.map(({ name }) => name);
  return [
    several(
      {
        args: names,
        label: `Push ${branchCount(names.length)}`,
        op: GIT_OP.pushBranches,
        top: acting.top,
      },
      "Push them",
      [
        "Each goes to origin's branch of its name, which it follows from then on:",
        ...names,
      ],
      names.map(branchSubject),
    ),
  ];
};

/**
 * What deletes branches chosen together, each at the commit the panel read: the local ones open nowhere or in a linked
 * worktree, by force once the question has named those whose commits are pushed nowhere; origin's chosen, and with
 * withOrigin those of origin the local ones follow. A local one open in the checkout acted in or in the main checkout
 * stays.
 * @param {BranchRef[]} locals
 * @param {NamedRef[]} remotes
 * @param {MenuContext} context
 * @param {boolean} withOrigin
 * @returns {GitMenuItem[]}
 */
const deleteSeveral = (locals, remotes, { acting, refs }, withOrigin) => {
  const going = locals.filter(
    ({ worktree }) => worktree !== acting.top && worktree !== refs.repo,
  );
  const staying = locals
    .filter((branch) => !going.includes(branch))
    .map(({ name, worktree }) => ({
      name,
      why:
        worktree === acting.top
          ? "open in this checkout"
          : "open in the main checkout",
    }));
  const chosen = refs.origin ? remotes : [];
  const followed =
    withOrigin && refs.origin
      ? refs.remote.filter(
          (ref) =>
            !chosen.includes(ref) &&
            going.some(({ upstream }) => upstream === ref.name),
        )
      : [];
  const origins = [...chosen, ...followed];
  const count = going.length + chosen.length;
  if (count === 0 || (withOrigin && followed.length === 0)) return [];
  const originNames = origins.map(({ name }) => name);
  const marks = going.map((branch) => {
    const notes = [
      ...(branch.worktree === null
        ? []
        : [`its worktree, ${branch.worktree}, is removed first`]),
      ...(pushedNowhere(branch) ||
      (!branch.held &&
        branch.upstream !== null &&
        originNames.includes(branch.upstream))
        ? ["its commits pushed nowhere are lost with it"]
        : []),
    ];
    return notes.length ? `${branch.name}: ${notes.join("; ")}` : branch.name;
  });
  return [
    several(
      {
        args: [
          ...going.flatMap(({ name, sha }) => [`${REFS.heads}${name}`, sha]),
          ...origins.flatMap(({ name, sha }) => [
            `${REFS.remotes}${name}`,
            sha,
          ]),
        ],
        label: withOrigin
          ? `Delete ${branchCount(count)} and ${followed.length} on origin`
          : `Delete ${branchCount(count)}${going.length === 0 ? " of origin" : ""}`,
        op: GIT_OP.deleteBranches,
        top: acting.top,
      },
      "Delete them",
      [
        "These are deleted:",
        ...marks,
        ...chosen.map(({ name }) => name),
        ...(going.some(({ worktree }) => worktree !== null)
          ? [
              "A worktree goes with the spaces open on it; uncommitted work, unsaved files in its IDE or a golem at work there keep it, and its branch.",
            ]
          : []),
        ...(originNames.length === 0
          ? []
          : [
              `${listed(originNames)} ${originNames.length === 1 ? "is" : "are"} deleted on origin${going.length === 0 ? "" : " too"}, for everyone who works with ${originNames.length === 1 ? "it" : "them"}.`,
            ]),
        ...stayLines(staying),
      ],
      [...going.map(({ name }) => name), ...originNames].map(branchSubject),
    ),
  ];
};

/**
 * What applies to branches chosen together: to local ones alone a pull, a push and the deletes; to origin's alone their
 * delete; to a mix only the deletes.
 * @param {string[]} localNames
 * @param {string[]} remoteNames origin/<name>
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const severalItems = (localNames, remoteNames, context) => {
  const { refs } = context;
  const locals = refs.local.filter(({ name }) => localNames.includes(name));
  const remotes = refs.remote.filter(({ name }) => remoteNames.includes(name));
  return [
    ...(remotes.length === 0 ? pullSeveral(locals, context) : []),
    ...(remotes.length === 0 ? pushSeveral(locals, context) : []),
    ...deleteSeveral(locals, remotes, context, false),
    ...deleteSeveral(locals, remotes, context, true),
  ];
};

/** @param {MenuContext} context @returns {GitMenuItem[]} */
const localItems = (context) => {
  const merged = cleanable(context.refs);
  if (!merged.length) return [];
  const label = `Delete ${counted(merged.length, "merged branch", "merged branches")}`;
  return [
    run(GIT_OP.clean, merged, label, context.refs.repo, context.working, null),
  ];
};

/**
 * A stash's Apply and Drop, by its place and the commit read there: every checkout and session shares the stack, which
 * moves meanwhile.
 * @param {string} ref the stash's place
 * @param {string} sha the commit read there
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const stashItems = (ref, sha, context) => [
  run(
    GIT_OP.stashApply,
    [ref, sha],
    `Apply ${ref}`,
    context.acting.top,
    context.working,
    stashSubject(sha),
  ),
  run(
    GIT_OP.stashDrop,
    [ref, sha],
    `Drop ${ref}`,
    context.refs.repo,
    context.working,
    stashSubject(sha),
  ),
];

/** What a right click offers, by what it lands on. @type {{ readonly [K in TargetKind]: (target: GitTargetFields[K], context: MenuContext) => GitMenuItem[] }} */
const ITEMS = Object.freeze({
  [TARGET.branch]: ({ name }, context) => {
    const branch = context.refs.local.find((one) => one.name === name);
    return branch === undefined ? [] : branchItems(branch, context);
  },
  [TARGET.branches]: ({ locals, remotes }, context) =>
    severalItems(locals, remotes, context),
  [TARGET.commit]: ({ sha }, context) => commitItems(sha, context),
  [TARGET.conflict]: ({ path }, context) => conflictItems(path, context),
  [TARGET.local]: (_target, context) => localItems(context),
  [TARGET.remote]: ({ name }, context) => remoteItems(name, context),
  [TARGET.stash]: ({ ref, sha }, context) => stashItems(ref, sha, context),
});

/**
 * What a double click checks out, as the menu offers it: a local branch or origin's; null for anything else, or for the
 * branch the checkout acted in has open already.
 * @param {GitTarget} target
 * @param {MenuContext} context
 * @returns {GitMenuItem | null}
 */
export const checkoutItem = (target, context) => {
  if (target.kind === TARGET.remote)
    return remoteCheckout(target.name, context);
  if (target.kind !== TARGET.branch) return null;
  const branch = context.refs.local.find((one) => one.name === target.name);
  return branch === undefined ? null : checkoutOf(branch, context);
};

// How a commit's row lays its chips out, in pixels: kit/git-panel.js draws them by these, and a double click tells which
// one the pointer is on by them. The row's left padding and the gap between its pieces; a chip's border and padding,
// on each side, the gap inside it, its name's glyphs, the mark of a checkout that has it open (one glyph), a golem's
// icon, a chip's most, and its name's size.
// forge: the glyphs computed from the font's advance, not measured; measure the chips once the runtime can.
const CHIP_TEXT = 10;
export const CHIP_ROW = Object.freeze({
  border: 1,
  edge: 6,
  gap: 6,
  glyph: monoAdvance(CHIP_TEXT),
  golem: 12,
  inner: 4,
  mark: monoAdvance(CHIP_TEXT),
  most: 150,
  pad: 5,
  text: CHIP_TEXT,
});

// How many golems a chip or a branch row draws before it only counts the rest: more crowd its name out.
export const GOLEMS_SHOWN = 3;

// Which golems are drawn first: those waiting on the human, then those at work.
/** @type {readonly Status[]} */
const GOLEM_ORDER = ["blocked", "working", "idle", "done"];

/** @type {Record<Status, string>} */
const GOLEM_WORDS = {
  blocked: "needs you",
  done: "done",
  idle: "ready",
  working: "at work",
};

/** @param {SessionOption} session */
const golemRank = ({ status }) => GOLEM_ORDER.indexOf(status);

/**
 * The golems a chip or a branch row draws, those waiting on the human first and then those at work, and the ones it
 * only counts.
 * @param {readonly SessionOption[]} sessions
 * @returns {{ shown: SessionOption[], more: SessionOption[] }}
 */
export const golemsShown = (sessions) => {
  const ranked = sessions.toSorted((a, b) => golemRank(a) - golemRank(b));
  return {
    more: ranked.slice(GOLEMS_SHOWN),
    shown: ranked.slice(0, GOLEMS_SHOWN),
  };
};

/**
 * What the count of the golems a row does not draw says on a hover: how many, and how many of them in each state.
 * @param {readonly SessionOption[]} more golemsShown's
 */
export const golemsMoreWords = (more) => {
  const states = GOLEM_ORDER.flatMap((status) => {
    const count = more.filter((one) => one.status === status).length;
    return count ? [`${count} ${GOLEM_WORDS[status]}`] : [];
  });
  return `${counted(more.length, "more AI session")} here: ${states.join(", ")}`;
};

/**
 * How wide a row's golems are: the ones it draws, and the count of the rest.
 * @param {number} count how many AI sessions are at work there
 */
const golemsWidth = (count) =>
  Math.min(count, GOLEMS_SHOWN) * (CHIP_ROW.inner + CHIP_ROW.golem) +
  (count > GOLEMS_SHOWN
    ? CHIP_ROW.inner + `+${count - GOLEMS_SHOWN}`.length * CHIP_ROW.glyph
    : 0);

/** Where a branch chip spans across its row. @typedef {{ chip: Chip, from: number, to: number }} ChipSpan */

/** @param {Chip} chip */
const isBranchChip = ({ kind }) => kind === CHIP.local || kind === CHIP.remote;

/**
 * @param {Chip} chip
 * @param {(top: string) => number} golems
 */
const chipWidth = (chip, golems) => {
  // The checkout that has it open: its mark, and its golems.
  const open = chip.kind === CHIP.local ? chip.worktree : null;
  return Math.min(
    CHIP_ROW.most,
    2 * (CHIP_ROW.border + CHIP_ROW.pad) +
      chip.name.length * CHIP_ROW.glyph +
      (open === null
        ? 0
        : CHIP_ROW.inner + CHIP_ROW.mark + golemsWidth(golems(open))),
  );
};

/**
 * Where a commit's branch chips, its own and origin's, span across its row; the tags and a detached HEAD come after
 * them (chipsBySha), so they move none and are left out.
 * @param {Chip[]} chips the row's, in the order drawn
 * @param {number} lanes how many the list draws
 * @param {(top: string) => number} golems how many AI sessions the row shows on a checkout's chip
 * @returns {ChipSpan[]}
 */
export const chipSpans = (chips, lanes, golems) => {
  let from = CHIP_ROW.edge + lanes * GRAPH.lane + CHIP_ROW.gap;
  return chips.filter(isBranchChip).map((chip) => {
    const to = from + chipWidth(chip, golems);
    const span = { chip, from, to };
    from = to + CHIP_ROW.gap;
    return span;
  });
};

/**
 * What a double click on a commit's row checks out: the branch whose chip it lands on, as the column's double click
 * does; anywhere else, the commit, unless the checkout acted in is on it already (nothing then, as on its branch's
 * chip: a double click never leaves it on no branch by the way).
 * @param {number} x across the row, in pixels
 * @param {string} sha
 * @param {Chip[]} chips the row's
 * @param {number} lanes how many the list draws
 * @param {(top: string) => number} golems how many AI sessions the row shows on a checkout's chip
 * @param {MenuContext} context
 * @returns {GitMenuItem | null}
 */
export const graphCheckoutItem = (x, sha, chips, lanes, golems, context) => {
  const chip =
    chipSpans(chips, lanes, golems).find(({ from, to }) => x >= from && x < to)
      ?.chip ?? null;
  if (chip === null)
    return context.refs.head[context.acting.top]?.sha === sha
      ? null
      : commitCheckout(sha, context);
  return checkoutItem(
    chip.kind === CHIP.remote
      ? { kind: TARGET.remote, name: chip.name }
      : { kind: TARGET.branch, name: chip.name },
    context,
  );
};

/**
 * What a right click offers on a target, only what applies: nothing that talks to origin without one; a branch open in
 * another worktree is taken from it by removing that worktree first; the main checkout's branch shows its space.
 * @template {TargetKind} K
 * @param {{ kind: K } & GitTargetFields[K]} target
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
export const menuItems = (target, context) =>
  ITEMS[target.kind](target, context);

/**
 * The checkout the panel acts in: the shown space's when it is one of the repository's, else the main one.
 * @param {RepoRefs} refs
 * @param {string} place where the shown space works
 * @returns {{ top: string, branch: string | null } | null} null for a repository with no checkout
 */
export const actingCheckout = (refs, place) => {
  const tops = Object.keys(refs.head);
  const top = deepestHolder(tops, place) ?? tops.at(0) ?? null;
  return top === null ? null : { branch: refs.head[top]?.branch ?? null, top };
};

/**
 * A repository the panel can show, with how far its open branches are from their upstreams and how many of its
 * checkouts are stopped in an operation.
 * @typedef {object} RepoOption
 * @property {string} repo its main checkout's folder
 * @property {string} name
 * @property {string[]} tops its checkouts' folders
 * @property {number} ahead
 * @property {number} behind
 * @property {number} stopped
 */

/**
 * @param {TreeRepo[]} tree the forge's repositories and checkouts (bin/forge-changes.sh tree)
 * @param {Record<string, RepoRefs>} refsByRepo what was read of each, by its main checkout's folder
 * @returns {RepoOption[]}
 */
export const repoOptions = (tree, refsByRepo) =>
  tree.map(({ name, repo, worktrees }) => {
    const refs = refsByRepo[repo];
    const open = (refs?.local ?? []).filter(
      ({ worktree }) => worktree !== null,
    );
    return {
      ahead: open.reduce((sum, { ahead }) => sum + ahead, 0),
      behind: open.reduce((sum, { behind }) => sum + behind, 0),
      name,
      repo,
      stopped: Object.values(refs?.head ?? {}).filter(({ op }) => op !== null)
        .length,
      tops: worktrees.map(({ top }) => top),
    };
  });

/**
 * The repository the panel shows in a space: the one picked there by hand while the forge still has it, else the one
 * the shown space works in, else the forge's first.
 * @param {Record<string, string>} picks by space id
 * @param {string} space the shown one's id
 * @param {RepoOption[]} options
 * @param {string} place where the shown space works
 * @returns {string | null} null when the forge has none
 */
export const repoOf = (picks, space, options, place) => {
  const picked = picks[space];
  if (options.some(({ repo }) => repo === picked)) return picked ?? null;
  const holder = deepestHolder(
    options.flatMap(({ tops }) => tops),
    place,
  );
  return (
    options.find(({ tops }) => holder !== null && tops.includes(holder))
      ?.repo ??
    options.at(0)?.repo ??
    null
  );
};

/**
 * The AI sessions of the forge by the checkout they work in, found through their space's place.
 * @param {SessionOption[]} options the forge's sessions (changes.js sessionOptions)
 * @param {Record<string, string>} spaceOf each session's space, by its terminal
 * @param {Record<string, Pick<import("./forges.js").PlaceGit, "top"> | null>} places what git says of each space
 * @returns {Map<string, SessionOption[]>} by checkout folder
 */
export const sessionsAt = (options, spaceOf, places) => {
  /** @param {SessionOption} option */
  const topOf = (option) => places[spaceOf[option.terminal] ?? ""]?.top ?? "";
  return Map.groupBy(
    options.filter((option) => topOf(option) !== ""),
    topOf,
  );
};

/**
 * The prompt that sends an operation's conflicts to an AI session: what stopped, where, and how many files; the
 * session lists them from git itself. A file's name is whatever the branch's author wrote, so it never goes in the
 * prompt, which the session takes as the human's own words. Continuing or aborting stays the human's, from the panel.
 * @param {{ op: GitState, branch: string | null, top: string, files: string[] }} conflicts
 */
export const conflictsPrompt = ({ op, branch, top, files }) =>
  [
    `A git ${op} in ${top}${branch === null ? "" : ` (branch ${branch})`} stopped on conflicts in ${counted(files.length, "file", "files")}: git diff --name-only --diff-filter=U lists them there.`,
    "",
    `Resolve each one, keeping what both sides meant, and stage it with git add. Do not run git ${op} --continue or --abort: the human continues it from the Git panel once every file is resolved.`,
  ].join("\n");

/**
 * How far a branch is from its upstream: ↓ what origin has to bring, ↑ what it has to send; "" when even.
 * @param {{ ahead: number, behind: number }} counts
 */
export const aheadBehind = ({ ahead, behind }) =>
  [behind > 0 ? `↓${behind}` : "", ahead > 0 ? `↑${ahead}` : ""]
    .filter((part) => part !== "")
    .join(" ");

// A commit's age, in the largest unit it reaches: seconds in each, its suffix.
const AGE = Object.freeze([
  { seconds: 365 * 86_400, suffix: "y" },
  { seconds: 30 * 86_400, suffix: "mo" },
  { seconds: 7 * 86_400, suffix: "w" },
  { seconds: 86_400, suffix: "d" },
  { seconds: 3600, suffix: "h" },
  { seconds: 60, suffix: "m" },
]);

/**
 * How long ago a commit was made, short: 3m, 5h, 2d, 2w, 2mo, 2y; "now" under a minute, or with a clock behind it.
 * @param {number} at the commit's time, in seconds
 * @param {number} now in milliseconds
 */
export const commitAge = (at, now) => {
  const seconds = Math.floor(now / 1000) - at;
  const unit = AGE.find((one) => seconds >= one.seconds);
  return unit === undefined
    ? "now"
    : `${Math.floor(seconds / unit.seconds)}${unit.suffix}`;
};

/**
 * A note in a commit's diff: under a file folded for its size, or last in a diff too long to draw whole.
 * @typedef {{ kind: "note", key: string, words: string }} DetailNote
 */

/** A row of a commit's diff. @typedef {DiffRow | DetailNote} DetailRow */

/** @param {string} key @param {string} words @returns {DetailNote} */
const detailNote = (key, words) => ({
  key: `note:${key}`,
  kind: "note",
  words,
});

/**
 * Whether a file of a commit's diff is folded: as the human left it, else as it starts (round.js startsFolded).
 * @param {Map<string, boolean>} decisions the files folded (true) or unfolded by hand, by path
 * @param {DiffFile} file
 */
export const fileFolded = (decisions, file) =>
  decisions.get(file.path) ?? startsFolded(file);

/**
 * The hunks a commit's diff lists for colours, which keep theirs (highlight.js colourer): a folded file's, every one,
 * so they show again when it unfolds; a hunk's, on its first line's row. A hunk past the list's cap is not listed: it
 * cannot show.
 * @param {DetailRow[]} rows
 * @param {Map<string, boolean>} decisions the files folded (true) or unfolded by hand, by path
 * @param {string} sha the commit's
 * @returns {HunkSpot[]}
 */
export const detailListed = (rows, decisions, sha) =>
  rows.flatMap((row) => {
    if (row.kind === "file")
      return fileFolded(decisions, row.file) ? fileSpots([row.file], sha) : [];
    return row.kind === "line" && row.at === 0
      ? [{ hunk: row.hunk, path: row.file.path, scope: sha }]
      : [];
  });

/**
 * The rows of a commit's diff: its files (round.js diffPieces), a note under each one folded for its size, and no more
 * rows than the list takes, and only those made (round.js capPieces).
 * @param {DiffFile[]} files
 * @param {Map<string, boolean>} decisions the files folded (true) or unfolded by hand, by path
 * @returns {DetailRow[]}
 */
export const detailRows = (files, decisions) => {
  /** @type {import("./round.js").RowMaker<import("./round.js").RoundComment, DetailRow>} */
  const make = {
    hunk: (row) => row,
    line: (row) => row,
    other: (row) =>
      row.kind === "file" &&
      !decisions.has(row.file.path) &&
      startsFolded(row.file)
        ? [row, detailNote(`size:${fileId(row.file)}`, sizeNote(row.file))]
        : [row],
  };
  return capPieces(
    diffPieces(
      files,
      {
        collapsed: new Set(
          files
            .filter((file) => fileFolded(decisions, file))
            .map((file) => file.path),
        ),
        composing: null,
        outdated: [],
        placed: new Map(),
      },
      make,
    ),
    (left) => detailNote("more", moreNote(left, "files")),
  );
};

/**
 * What showing a commit's diff works with: the panel gives it the read, the wait and where the files or why go.
 * @typedef {object} DetailParts
 * @property {() => Promise<string>} read the commit's diff, as git prints it
 * @property {() => Promise<void>} rest lets the app draw and take input: the task's sleep, which throws once the copy
 *   closes
 * @property {() => boolean} current whether the commit is still the one chosen
 * @property {(files: DiffFile[]) => void} lay lays the files out in rows
 * @property {(error: unknown) => void} fail tells why the diff cannot show
 */

/**
 * Shows a commit's diff: read and parsed, then laid out once the app drew and took input, as at the bridge's cap each
 * takes a good part of what herdr lets a call run; laid out only while the commit is still the one chosen. A read or a
 * laying out that fails tells why; the wait's throw goes up, out of the tries, and ends the task.
 * @param {DetailParts} parts
 */
export const showDetail = async ({ current, fail, lay, read, rest }) => {
  /** @type {DiffFile[]} */
  let files;
  try {
    files = parseDiff(await read()).files;
  } catch (error) {
    if (current()) fail(error);
    return;
  }
  await rest();
  if (!current()) return;
  try {
    lay(files);
  } catch (error) {
    fail(error);
  }
};

// The parts of the panel's column, each under a head that folds it.
export const COLUMN = Object.freeze({
  local: "local",
  remote: "remote",
  stashes: "stashes",
});

/** @typedef {typeof COLUMN[keyof typeof COLUMN]} ColumnPart */

// The column's rows' heights in pixels.
export const COLUMN_ROW = Object.freeze({ item: 26, section: 28 });

/**
 * The fields each row of the column carries, by its kind: a part's head, a local branch, origin's, a stash.
 * @typedef {object} ColumnRowFields
 * @property {{ part: ColumnPart, label: string, count: number, open: boolean }} section
 * @property {{ branch: BranchRef }} branch
 * @property {{ ref: NamedRef }} remote
 * @property {{ stash: StashRef }} stash
 */

/** @typedef {keyof ColumnRowFields} ColumnKind */

/** A row of the column. @typedef {{ [K in ColumnKind]: { kind: K, key: string, height: number } & ColumnRowFields[K] }[ColumnKind]} ColumnRow */

/**
 * @param {ColumnPart} part
 * @param {string} label
 * @param {ColumnRow[]} items
 * @param {Set<string>} shut
 * @returns {ColumnRow[]}
 */
const part = (part, label, items, shut) => [
  {
    count: items.length,
    height: COLUMN_ROW.section,
    key: `section:${part}`,
    kind: "section",
    label,
    open: !shut.has(part),
    part,
  },
  ...(shut.has(part) ? [] : items),
];

/**
 * The column's rows: the local branches, origin's, then the stashes when there are any, each part under its head.
 * @param {RepoRefs} refs
 * @param {Set<string>} shut the parts folded
 * @returns {ColumnRow[]}
 */
export const columnRows = (refs, shut) => [
  ...part(
    COLUMN.local,
    "Local",
    refs.local.map((branch) => ({
      branch,
      height: COLUMN_ROW.item,
      key: `branch:${branch.name}`,
      kind: "branch",
    })),
    shut,
  ),
  ...part(
    COLUMN.remote,
    "Origin",
    refs.remote.map((ref) => ({
      height: COLUMN_ROW.item,
      key: `remote:${ref.name}`,
      kind: "remote",
      ref,
    })),
    shut,
  ),
  ...(refs.stashes.length
    ? part(
        COLUMN.stashes,
        "Stashes",
        refs.stashes.map((stash) => ({
          height: COLUMN_ROW.item,
          key: `stash:${stash.sha}`,
          kind: "stash",
          stash,
        })),
        shut,
      )
    : []),
];

/**
 * What a question says: its title (the operation's label), its lines and its yes.
 * @typedef {{ title: string, lines: string[], confirm: string }} AskText
 */

/** @param {string} branch */
const unpushedLine = (branch) =>
  `${branch} has commits pushed nowhere: they are lost with it.`;

/** @type {Record<Exclude<AskKind, typeof ASK.branches>, (command: GitCommand) => Omit<AskText, "title">>} */
const ASK_TEXT = {
  [ASK.agent]: () => ({
    confirm: "Go ahead",
    lines: [
      "It changes the branch or the files of the checkout an AI session is at work in, under the work it is doing.",
    ],
  }),
  [ASK.clean]: ({ args }) => ({
    confirm: "Delete them",
    lines: [
      "Each of these is merged into the base and open in no checkout:",
      ...args,
    ],
  }),
  [ASK.drop]: ({ args }) => ({
    confirm: "Drop it",
    lines: [`What ${args.at(0) ?? "the stash"} holds is lost.`],
  }),
  [ASK.force]: ({ args, op }) => ({
    confirm: "Force push",
    lines: [
      `Origin's ${args.at(0) ?? ""} becomes yours: commits only origin has are lost.`,
      ...(op === GIT_OP.pushLease
        ? [
            "With lease: only if origin still has what this panel last read, else nothing is sent.",
          ]
        : []),
    ],
  }),
  [ASK.hard]: ({ top }) => ({
    confirm: "Reset hard",
    lines: [`Every change in ${top} that is not committed is thrown away.`],
  }),
  [ASK.remote]: () => ({
    confirm: "Delete it",
    lines: ["The branch is deleted on origin, for everyone who works with it."],
  }),
  [ASK.unpushed]: ({ args }) => ({
    confirm: "Delete it",
    lines: [unpushedLine(args.at(0) ?? "The branch")],
  }),
  [ASK.worktree]: ({ args, op }) => ({
    confirm: op === GIT_OP.switch ? "Check out" : "Delete it",
    lines: [
      `Its worktree, ${args.at(1) ?? ""}, is removed and the spaces open on it close. Uncommitted work, unsaved files in its IDE or a golem at work there keep it.`,
      ...(op === GIT_OP.deleteForce
        ? [unpushedLine(args.at(0) ?? "The branch")]
        : []),
    ],
  }),
};

/**
 * What the question before an operation says. There is no undo, so it names what is lost, and the AI session at work
 * in the checkout when there is one.
 * @param {Ask} ask
 * @param {GitCommand} command
 * @returns {AskText}
 */
export const askText = (ask, command) => {
  const { confirm, lines } =
    ask.kind === ASK.branches ? ask : ASK_TEXT[ask.kind](command);
  return {
    confirm,
    lines: [
      ...lines,
      ...(ask.agent === null
        ? []
        : [`${ask.agent} is at work in ${command.top}.`]),
    ],
    title: command.label,
  };
};

/**
 * What a name asked makes of its operation: its arguments and what the panel calls it.
 * @typedef {Pick<GitCommand, "args" | "label">} NameOrder
 */

/** How a name asked makes its operation's arguments and label. @type {Record<NameOp, (subject: string, name: string) => NameOrder>} */
const NAME_ORDER = {
  [GIT_OP.branch]: (at, name) => ({
    args: [name, at],
    label: `New branch ${name}`,
  }),
  [GIT_OP.rename]: (branch, name) => ({
    args: [branch, name],
    label: `Rename ${branch} to ${name}`,
  }),
  [GIT_OP.tag]: (at, name) => ({ args: [name, at], label: `New tag ${name}` }),
  [GIT_OP.upstream]: (branch, name) => {
    const short = name.startsWith(ORIGIN) ? name.slice(ORIGIN.length) : name;
    return {
      args: [branch, short],
      label: `Set upstream of ${branch} to ${ORIGIN}${short}`,
    };
  },
};

/**
 * The order a name asked makes: origin's branch an upstream names is given without origin/, which is taken off once.
 * @param {NameOp} op
 * @param {string} subject the commit or the branch it is asked for
 * @param {string} name as typed, trimmed
 */
export const nameOrder = (op, subject, name) => NAME_ORDER[op](subject, name);

const SHORT_SHA = 10;

/**
 * What the dialog that asks a name says: its title, a line, its yes and what its empty field shows.
 * @typedef {{ title: string, line: string, confirm: string, placeholder: string }} NameText
 */

/** @type {Record<NameOp, (subject: string, repo: string) => NameText>} */
const NAME_TEXT = {
  [GIT_OP.branch]: (at, repo) => ({
    confirm: "Create",
    line: `At ${at.slice(0, SHORT_SHA)}, in ${repo}.`,
    placeholder: "Its name…",
    title: "New branch",
  }),
  [GIT_OP.rename]: (branch) => ({
    confirm: "Rename",
    line: "Its new name: the branch of origin it follows and the worktree that has it open keep it.",
    placeholder: "Its new name…",
    title: `Rename ${branch}`,
  }),
  [GIT_OP.tag]: (at, repo) => ({
    confirm: "Create",
    line: `At ${at.slice(0, SHORT_SHA)}, in ${repo}.`,
    placeholder: "Its name…",
    title: "New tag",
  }),
  [GIT_OP.upstream]: (branch) => ({
    confirm: "Set",
    line: `The branch of origin ${branch} follows, as origin/<name>.`,
    placeholder: "origin/…",
    title: `Set upstream of ${branch}`,
  }),
};

/**
 * What the dialog that asks a name for an operation says.
 * @param {NameOp} op
 * @param {string} subject the commit or the branch it is asked for
 * @param {string} repo
 */
export const nameText = (op, subject, repo) => NAME_TEXT[op](subject, repo);

/**
 * A line of what git said when an operation failed: its words, or a file it names (git indents those).
 * @typedef {{ text: string, file: boolean }} FailureLine
 */

/**
 * What the dialog says when an operation could not be done: what could not, and why.
 * @typedef {{ title: string, lines: FailureLine[] }} FailureText
 */

// What git and forgerdr put before a line that says why (an empty hint has no space after it), and the last word git
// adds when it gave up.
const SAID = /^(error|fatal|hint|warning|forgerdr):\s?/;
const ABORTING = "Aborting";

// What "Can't" takes before an operation's label that names a thing to make.
/** @type {Partial<Record<GitOp, string>>} */
const MAKE = { [GIT_OP.branch]: "make a ", [GIT_OP.tag]: "make a " };

/**
 * What the dialog says when an operation failed: "Can't" and its label, then git's own words without their prefixes,
 * its empty lines and its last "Aborting", the files it names apart. One on several branches says some were not done,
 * each with why, which wraps.
 * @param {Pick<GitCommand, "label" | "op">} command the operation, as the menu said it
 * @param {string} message what came of it (bridges/git-panel.js runOrder)
 * @returns {FailureText}
 */
export const failureText = ({ label, op }, message) => ({
  lines: message.split("\n").flatMap((line) => {
    const text = line.replace(SAID, "").trim();
    return text === "" || text === ABORTING
      ? []
      : [{ file: line.startsWith("\t") && !SEVERAL.has(op), text }];
  }),
  title: SEVERAL.has(op)
    ? `Not all done: ${label.charAt(0).toLowerCase()}${label.slice(1)}`
    : `Can't ${MAKE[op] ?? ""}${label.charAt(0).toLowerCase()}${label.slice(1)}`,
});

/**
 * The operation of forge-git.sh that throws away what a discard of the Changes panel takes, by its kind.
 * @type {Record<import("./changes.js").DiscardKind, GitOp>}
 */
export const DISCARD_OP = {
  file: GIT_OP.discard,
  hunk: GIT_OP.discardHunk,
  lines: GIT_OP.discardLines,
};

/**
 * What the dialog says when a discard of the Changes panel is refused or fails: as failureText, what would have gone
 * first.
 * @param {Discard} discard
 * @param {string} message why (changes.js discardRefusal, or forge-git.sh's words)
 * @returns {FailureText}
 */
export const discardFailure = (discard, message) => {
  const { lines, title } = failureText(
    { label: discardLabel(discard), op: DISCARD_OP[discard.kind] },
    message,
  );
  return { lines: [discardedLine(discard), ...lines], title };
};

/**
 * An order the menu, the dialog or the panel leaves: a command, in a repository, under a fresh id, what it acts on (null
 * for no row: a continue or an abort, the merged branches cleaned, a file in conflict), and when it was left.
 * @typedef {GitCommand & { id: string, repo: string, on: GitSubject | null, more?: GitSubject[], at: number }} GitOrder
 */

// How long an order waits to run: one older was left before the app quit or the mod reloaded, and nobody waits on it.
// An order queued behind one that runs is stamped again when that one ends (restamped), so a slow push ages none.
export const ORDER_TTL = 60_000;

/**
 * The orders still worth running, the oldest first, and the stale ones.
 * @param {GitOrder[]} orders
 * @param {number} now
 * @returns {{ fresh: GitOrder[], stale: GitOrder[] }}
 */
export const splitOrders = (orders, now) => ({
  fresh: orders.filter(({ at }) => now - at < ORDER_TTL),
  stale: orders.filter(({ at }) => now - at >= ORDER_TTL),
});

/**
 * The orders waiting, stamped now: the one ahead of them just ended.
 * @param {GitOrder[]} orders
 * @param {number} now
 */
export const restamped = (orders, now) =>
  orders.map((order) => ({ ...order, at: now }));

/**
 * What the session bar's copy, or the panel after an operation, last read of a repository: its refs, when they were
 * published, and when the read started (none in what an older build kept).
 * @typedef {{ at: number, from?: number, refs: RepoRefs }} ReadRefs
 */

/**
 * The refs kept by repository with a read of one of them, started at from, or null to keep them as they are: two reads
 * can run at once, the session bar's and the panel's after an operation, and the one started first may end last, so it
 * never replaces a later one; nor does a read of what is kept already.
 * @param {Record<string, ReadRefs>} kept
 * @param {string} repo
 * @param {RepoRefs} refs
 * @param {number} from
 * @param {number} now
 * @returns {Record<string, ReadRefs> | null}
 */
export const withRead = (kept, repo, refs, from, now) => {
  const was = kept[repo];
  return was !== undefined &&
    ((was.from ?? 0) > from ||
      JSON.stringify(was.refs) === JSON.stringify(refs))
    ? null
    : { ...kept, [repo]: { at: now, from, refs } };
};

/**
 * An order as a row or the panel's head shows it: its label, and whether it waits behind the one running.
 * @typedef {{ label: string, waiting: boolean }} Busy
 */

/**
 * What the orders of the repository shown keep busy: the rows they act on, by subject, and those that act on no row the
 * panel holds, for its head.
 * @typedef {{ rows: Map<string, Busy>, head: Busy[] }} BusyRows
 */

/**
 * What the panel holds of the repository shown: its main checkout's folder, its refs and the commits its graph has read.
 * @typedef {{ repo: string, refs: RepoRefs, commits: GraphCommit[] }} HeldRepo
 */

/** Whether the panel holds a subject's row, by its kind. @type {Record<SubjectKind, (held: HeldRepo, name: string) => boolean>} */
const HOLDS = {
  [SUBJECT.branch]: ({ refs }, name) =>
    refs.local.some((one) => one.name === name) ||
    refs.remote.some((one) => one.name === name),
  [SUBJECT.commit]: ({ commits }, name) =>
    commits.some(({ sha }) => sha === name),
  [SUBJECT.stash]: ({ refs }, name) =>
    refs.stashes.some(({ sha }) => sha === name),
};

/** @param {GitSubject} subject */
const subjectKey = ({ kind, name }) => `${kind}:${name}`;

/**
 * What the orders of the repository shown keep busy, the one running first, then those waiting, the oldest first: on a
 * row two orders share, the first shows. An order whose row went before it ran (a branch deleted, renamed or pruned, a
 * stash dropped) or is not read yet goes to the head, with those that act on no row.
 * @param {GitOrder | null} running
 * @param {GitOrder[]} waiting the oldest first
 * @param {HeldRepo} held
 * @returns {BusyRows}
 */
export const busyRows = (running, waiting, held) => {
  const orders = [
    ...(running === null ? [] : [{ order: running, queued: false }]),
    ...waiting.map((order) => ({ order, queued: true })),
  ]
    .filter(({ order }) => order.repo === held.repo)
    .map(({ order: { label, on, more = [] }, queued }) => ({
      busy: { label, waiting: queued },
      on: (on === null ? [] : [on, ...more]).filter((one) =>
        HOLDS[one.kind](held, one.name),
      ),
    }));
  /** @type {Map<string, Busy>} */
  const rows = new Map();
  for (const { busy, on } of orders)
    for (const one of on)
      if (!rows.has(subjectKey(one))) rows.set(subjectKey(one), busy);
  return {
    head: orders.filter(({ on }) => on.length === 0).map(({ busy }) => busy),
    rows,
  };
};

// How a click chooses rows of the column: the row alone, the rows from the last one chosen alone or with the primary
// key to it (Shift), or the row in or out of those chosen (the primary key: ⌘ on macOS, Ctrl elsewhere).
export const ROW_PICK = Object.freeze({
  only: "only",
  range: "range",
  toggle: "toggle",
});

/** @typedef {typeof ROW_PICK[keyof typeof ROW_PICK]} RowPick */

/**
 * The rows chosen, by key, in the order they were chosen, and the one a range starts from.
 * @typedef {{ anchor: string, keys: string[] }} RowChoice
 */

/** @type {RowChoice} */
export const NO_CHOICE = Object.freeze({ anchor: "", keys: [] });

/**
 * @param {{ primary: boolean, shift: boolean }} held the keys held as the row was pressed
 * @returns {RowPick}
 */
export const rowPick = ({ primary, shift }) =>
  shift ? ROW_PICK.range : primary ? ROW_PICK.toggle : ROW_PICK.only;

/**
 * The rows chosen once a row is clicked.
 * @param {RowChoice} choice
 * @param {string} key the row clicked
 * @param {RowPick} pick
 * @param {string[]} order the keys of the rows that can be chosen, as the column shows them
 * @returns {RowChoice}
 */
export const pickRow = (choice, key, pick, order) => {
  if (pick === ROW_PICK.toggle) {
    const kept = choice.keys.filter((one) => order.includes(one));
    return {
      anchor: key,
      keys: kept.includes(key)
        ? kept.filter((one) => one !== key)
        : [...kept, key],
    };
  }
  const from = order.indexOf(choice.anchor);
  const to = order.indexOf(key);
  if (pick === ROW_PICK.only || from === -1 || to === -1)
    return { anchor: key, keys: [key] };
  return {
    anchor: choice.anchor,
    keys: order.slice(Math.min(from, to), Math.max(from, to) + 1),
  };
};

/**
 * The rows chosen that the column still shows, once it is laid out again.
 * @param {RowChoice} choice
 * @param {string[]} order
 * @returns {RowChoice}
 */
export const keptChoice = (choice, order) => {
  const keys = choice.keys.filter((key) => order.includes(key));
  return {
    anchor: order.includes(choice.anchor) ? choice.anchor : (keys.at(0) ?? ""),
    keys,
  };
};

/**
 * What a row shows busy with, of the subjects it stands for: the order running before one that waits; null for none.
 * @param {BusyRows} busy
 * @param {GitSubject[]} subjects
 * @returns {Busy | null}
 */
export const busyOf = ({ rows }, subjects) => {
  const found = subjects.flatMap(
    (subject) => rows.get(subjectKey(subject)) ?? [],
  );
  const [first = null] = found;
  return found.find(({ waiting }) => !waiting) ?? first;
};

/**
 * What a commit's row stands for, busy: the commit, and its branches' chips, its own and origin's.
 * @param {string} sha
 * @param {Chip[]} chips the row's
 * @returns {GitSubject[]}
 */
export const commitSubjects = (sha, chips) => [
  commitSubject(sha),
  ...chips.filter(isBranchChip).map(({ name }) => branchSubject(name)),
];

/**
 * What a busy row or the panel's head says of its order.
 * @param {Busy} busy
 */
export const busyWords = ({ label, waiting }) =>
  waiting ? `waiting: ${label}` : `${label}…`;

// How many orders waiting with no row of their own the panel's head names; it counts the rest.
const HEAD_WAITING = 2;

/**
 * What the panel's head says of the orders waiting with no row of their own: the first ones, then how many more.
 * @param {Busy[]} head busyRows'
 * @returns {string[]}
 */
export const headWaiting = (head) => {
  const waiting = head.filter((busy) => busy.waiting);
  const more = waiting.length - HEAD_WAITING;
  return [
    ...waiting.slice(0, HEAD_WAITING).map(busyWords),
    ...(more > 0 ? [`+${more} more waiting`] : []),
  ];
};

// The graph and the column share the panel's width by a divider the human drags: the column keeps the width it was
// left at, the graph takes the rest, each at least its least. The divider's grip between them.
export const SPLIT = Object.freeze({
  column: 300,
  columnLeast: 180,
  graphLeast: 240,
  grip: 6,
});

/**
 * The column's width as it was kept, else its first.
 * @param {string} text what storage holds, "" for nothing
 */
export const storedSplit = (text) => {
  const width = Number(text);
  return Number.isFinite(width) && width >= SPLIT.columnLeast
    ? width
    : SPLIT.column;
};

/**
 * The column's width as drawn: as asked, within what leaves each side its least once the panel is measured.
 * @param {number} width asked
 * @param {number} body the width they share; 0 before it is measured
 */
export const splitWidth = (width, body) =>
  body > 0
    ? Math.max(
        SPLIT.columnLeast,
        Math.min(width, body - SPLIT.grip - SPLIT.graphLeast),
      )
    : width;
