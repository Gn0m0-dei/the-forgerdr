// The Git panel: a repository's commit graph drawn in lanes, its branches, origin's, its tags and stashes
// (bin/forge-git.sh), what a right click offers on each, which of those ask first, and the conflicts of an operation
// that stopped. Pure: Node tests it (test/herdr-git.test.mjs).
import { deepestHolder } from "./changes.js";
import { counted } from "./format.js";

/** @typedef {import("./changes.js").SessionOption} SessionOption */
/** @typedef {import("./changes.js").TreeRepo} TreeRepo */
/** @typedef {import("./ide.js").Editor} Editor */

/**
 * A branch of the repository, as forge-git.sh refs reads it.
 * @typedef {object} BranchRef
 * @property {string} name
 * @property {string} sha
 * @property {string | null} upstream
 * @property {number} ahead commits it has that its upstream lacks
 * @property {number} behind commits its upstream has that it lacks
 * @property {string | null} worktree the checkout that has it open, by folder
 * @property {boolean} merged the base holds it, it is not the base and no checkout has it open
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
  deleteForce: "delete-force",
  deleteRemote: "delete-remote",
  merge: "merge",
  ours: "ours",
  pull: "pull",
  push: "push",
  pushForce: "push-force",
  pushLease: "push-lease",
  rebase: "rebase",
  reset: "reset",
  resolve: "resolve",
  revert: "revert",
  stashApply: "stash-apply",
  stashDrop: "stash-drop",
  switch: "switch",
  tag: "tag",
  theirs: "theirs",
  track: "track",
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
  clean: "clean",
  drop: "drop",
  force: "force",
  hard: "hard",
  remote: "remote",
  unpushed: "unpushed",
});

/** @typedef {typeof ASK[keyof typeof ASK]} AskKind */

/**
 * What an operation asks before it runs, and the AI session at work in the checkout it changes, when one is.
 * @typedef {{ kind: AskKind, agent: string | null }} Ask
 */

/** @type {Partial<Record<GitOp, AskKind>>} */
const ASKED = {
  [GIT_OP.clean]: ASK.clean,
  [GIT_OP.deleteForce]: ASK.unpushed,
  [GIT_OP.deleteRemote]: ASK.remote,
  [GIT_OP.pushForce]: ASK.force,
  [GIT_OP.pushLease]: ASK.force,
  [GIT_OP.stashDrop]: ASK.drop,
};

// What rewrites the checkout's branch under an agent at work in it.
/** @type {ReadonlySet<GitOp>} */
const UNDER_AGENT = new Set([GIT_OP.rebase, GIT_OP.reset]);

const HARD = "hard";

/**
 * What an operation asks first, if anything: a hard reset, a force push, a branch deleted with commits pushed nowhere,
 * origin's branch deleted, the merged branches cleaned, a stash dropped; and a rebase or a reset of a checkout an AI
 * session is at work in.
 * @param {GitCommand} command
 * @param {string | null} working the session at work in the checkout acted in, by its title
 * @returns {Ask | null}
 */
export const askOf = ({ op, args }, working) => {
  if (op === GIT_OP.reset && args.at(0) === HARD)
    return { agent: working, kind: ASK.hard };
  const kind = ASKED[op];
  if (kind !== undefined) return { agent: null, kind };
  return UNDER_AGENT.has(op) && working !== null
    ? { agent: working, kind: ASK.agent }
    : null;
};

// What a right click lands on.
export const TARGET = Object.freeze({
  branch: "branch",
  commit: "commit",
  conflict: "conflict",
  local: "local",
  remote: "remote",
  stash: "stash",
});

/** @typedef {typeof TARGET[keyof typeof TARGET]} TargetKind */

/**
 * The fields each target carries, by its kind: a branch or origin's by its name, a commit, a file in conflict by its
 * path in the checkout acted in, a stash by its place and the commit read there; the local branches' head, none.
 * @typedef {object} GitTargetFields
 * @property {{ name: string }} branch
 * @property {{ sha: string, subject: string }} commit
 * @property {{ path: string }} conflict
 * @property {{}} local
 * @property {{ name: string }} remote
 * @property {{ ref: string, sha: string }} stash
 */

/** @typedef {{ [K in TargetKind]: { kind: K } & GitTargetFields[K] }[TargetKind]} GitTarget */

// What a menu item does.
export const ACTION = Object.freeze({
  command: "command",
  editor: "editor",
  ide: "ide",
  name: "name",
  show: "show",
  worktree: "worktree",
});

/** @typedef {typeof ACTION[keyof typeof ACTION]} ActionKind */

/**
 * The fields each action carries, by its kind: an operation and what it asks first; the name a new branch or tag asks
 * for, at a commit; the checkout whose space to show; the branch a worktree is made on; a file to open in the IDE or in
 * an editor.
 * @typedef {object} GitActionFields
 * @property {{ command: GitCommand, ask: Ask | null }} command
 * @property {{ editor: Editor, path: string }} editor
 * @property {{ top: string, path: string }} ide
 * @property {{ op: "branch" | "tag", top: string, at: string }} name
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
 * @returns {GitMenuItem}
 */
const run = (op, args, label, top, working) => {
  const command = { args, label, op, top };
  return {
    action: { ask: askOf(command, working), command, kind: ACTION.command },
    label,
  };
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
        ),
        run(
          GIT_OP.merge,
          [ref],
          `Merge ${name} into ${acting.branch}`,
          acting.top,
          working,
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
        ),
      ]
    : [];

/**
 * @param {BranchRef} branch
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const branchItems = (branch, context) => {
  const { acting, refs, working } = context;
  const { name, worktree } = branch;
  const elsewhere = worktree !== null && worktree !== acting.top;
  const remote = refs.remote.find((one) => one.name === `${ORIGIN}${name}`);
  // Commits nobody else has: ahead of its upstream, or no upstream and merged nowhere.
  const unpushed =
    branch.ahead > 0 || (branch.upstream === null && !branch.merged);
  return [
    ...(worktree === null
      ? [run(GIT_OP.switch, [name], `Switch to ${name}`, acting.top, working)]
      : []),
    ...(elsewhere
      ? [
          {
            action: { kind: ACTION.show, top: worktree },
            label: "Show its space",
          },
        ]
      : []),
    ...rebaseAndMerge(context, name, `${REFS.heads}${name}`),
    ...(refs.origin && branch.upstream !== null && worktree !== null
      ? [run(GIT_OP.pull, [], `Pull ${name}`, worktree, working)]
      : []),
    ...(refs.origin
      ? [run(GIT_OP.push, [name], `Push ${name}`, refs.repo, working)]
      : []),
    ...(refs.origin && remote !== undefined
      ? [
          run(
            GIT_OP.pushLease,
            [name, remote.sha],
            `Force push ${name} with lease`,
            refs.repo,
            working,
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
          ),
        ]
      : []),
    {
      action: {
        at: branch.sha,
        kind: ACTION.name,
        op: GIT_OP.branch,
        top: refs.repo,
      },
      label: `New branch from ${name}…`,
    },
    ...(worktree === null
      ? [
          {
            action: { branch: name, kind: ACTION.worktree },
            label: `New worktree on ${name}`,
          },
          run(
            unpushed ? GIT_OP.deleteForce : GIT_OP.delete,
            [name],
            `Delete ${name}`,
            refs.repo,
            working,
          ),
        ]
      : []),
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
  const local = context.refs.local.some((one) => one.name === name);
  return [
    ...(local
      ? []
      : [
          run(
            GIT_OP.track,
            [ref],
            `Check out ${name}`,
            context.acting.top,
            context.working,
          ),
          {
            action: { branch: name, kind: ACTION.worktree },
            label: `New worktree on ${name}`,
          },
        ]),
    ...rebaseAndMerge(context, remote, ref),
    ...deleteRemote(context, name),
  ];
};

const RESETS = Object.freeze(["soft", "mixed", HARD]);

/**
 * @param {string} sha
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
const commitItems = (sha, { acting, refs, working }) => {
  const branch = acting.branch ?? "HEAD";
  return [
    run(
      GIT_OP.cherryPick,
      [sha],
      `Cherry-pick into ${branch}`,
      acting.top,
      working,
    ),
    run(GIT_OP.revert, [sha], `Revert in ${branch}`, acting.top, working),
    ...RESETS.map((mode) =>
      run(
        GIT_OP.reset,
        [mode, sha],
        `Reset ${branch} here: ${mode}`,
        acting.top,
        working,
      ),
    ),
    {
      action: { at: sha, kind: ACTION.name, op: GIT_OP.branch, top: refs.repo },
      label: "New branch here…",
    },
    {
      action: { at: sha, kind: ACTION.name, op: GIT_OP.tag, top: refs.repo },
      label: "New tag here…",
    },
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
          ),
          run(
            sideFlag(state, SIDE.theirs),
            [path],
            "Keep theirs",
            acting.top,
            working,
          ),
          run(GIT_OP.resolve, [path], "Mark resolved", acting.top, working),
        ]),
  ];
};

/**
 * The branches merged into the base that no checkout has open, the base aside (forge-git.sh refs tells each).
 * @param {RepoRefs} refs
 */
export const cleanable = (refs) =>
  refs.local.filter(({ merged }) => merged).map(({ name }) => name);

/** @param {MenuContext} context @returns {GitMenuItem[]} */
const localItems = (context) => {
  const merged = cleanable(context.refs);
  if (!merged.length) return [];
  const label = `Delete ${counted(merged.length, "merged branch", "merged branches")}`;
  return [run(GIT_OP.clean, merged, label, context.refs.repo, context.working)];
};

/**
 * @param {string} ref the stash's place
 * @param {string} sha the commit read there
 * @param {MenuContext} context
 * @returns {GitMenuItem[]}
 */
// By its place and the commit read there: every checkout and session shares the stack, which moves meanwhile.
const stashItems = (ref, sha, context) => [
  run(
    GIT_OP.stashApply,
    [ref, sha],
    `Apply ${ref}`,
    context.acting.top,
    context.working,
  ),
  run(
    GIT_OP.stashDrop,
    [ref, sha],
    `Drop ${ref}`,
    context.refs.repo,
    context.working,
  ),
];

/** What a right click offers, by what it lands on. @type {{ readonly [K in TargetKind]: (target: GitTargetFields[K], context: MenuContext) => GitMenuItem[] }} */
const ITEMS = Object.freeze({
  [TARGET.branch]: ({ name }, context) => {
    const branch = context.refs.local.find((one) => one.name === name);
    return branch === undefined ? [] : branchItems(branch, context);
  },
  [TARGET.commit]: ({ sha }, context) => commitItems(sha, context),
  [TARGET.conflict]: ({ path }, context) => conflictItems(path, context),
  [TARGET.local]: (_target, context) => localItems(context),
  [TARGET.remote]: ({ name }, context) => remoteItems(name, context),
  [TARGET.stash]: ({ ref, sha }, context) => stashItems(ref, sha, context),
});

/**
 * What a right click offers on a target, only what applies: nothing that talks to origin without one; a branch another
 * checkout has open shows that checkout's space rather than being switched to or deleted.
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
          key: `stash:${stash.ref}`,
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

/** @type {Record<AskKind, (command: GitCommand) => Omit<AskText, "title">>} */
const ASK_TEXT = {
  [ASK.agent]: () => ({
    confirm: "Go ahead",
    lines: [
      "It rewrites the branch of the checkout an AI session is at work in, under the files it is changing.",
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
    lines: [
      `${args.at(0) ?? "The branch"} has commits pushed nowhere: they are lost with it.`,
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
  const { confirm, lines } = ASK_TEXT[ask.kind](command);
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
 * An order the menu or the dialog leaves for the panel: a command, in a repository, under a fresh id, and when it was
 * left.
 * @typedef {GitCommand & { id: string, repo: string, at: number }} GitOrder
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
