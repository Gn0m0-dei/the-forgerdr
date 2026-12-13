// What the Start work dialog (roles/start.js) starts: a forge's work as its mode takes it (issues and work items a
// field each, OpenSpec changes, ideas), the pull requests to review, the checkout to audit, the preview of what each
// item starts, and the sessions that start them, which run the forgerdr skills a human would type; and what it says of
// OpenSpec in a forge: the notes of its read, and its init in each repository that has none. Pure: Node tests it
// (test/herdr-mod.test.mjs).
import { backlogOf, backlogParts, MODE, modeKind } from "./modes.js";

/** @typedef {import("herdr").SpaceInfo} SpaceInfo */
/** @typedef {import("./forges.js").PlaceGit} PlaceGit */

/**
 * A pasted line that names a pull request or a work item.
 * @typedef {object} Link
 * @property {"github" | "gitlab" | "azure"} provider
 * @property {"pr" | "item"} kind
 * @property {string} id
 * @property {string} url as pasted, without its query or fragment
 * @property {string} [project] GitHub and GitLab: owner/repo or group/.../repo
 * @property {string} [org] Azure DevOps: https://dev.azure.com/<org>, lowercase
 * @property {string} [repo] its repository's name; an Azure work item has none
 */

/** @typedef {{ kind: "skip", line: string, reason: string }} Skipped */

/**
 * What forge-start.sh info says of a forge's origin.
 * @typedef {object} Origin
 * @property {string} provider github, gitlab, azure, unknown or none
 * @property {string} [project]
 * @property {string} [org]
 * @property {string} [repo]
 */

/**
 * Where the work items start and how far they go alone: here, in the checkout shown, or each in a worktree of its own,
 * whose dev server starts with it unless dev is off; manual stops for the human at every step, auto only at the gates.
 * @typedef {{ where: "here" | "worktrees", flow: "manual" | "auto", dev: boolean }} Way
 */

/**
 * A row of the preview: a change, an item or a pull request that starts, with what starts it, or a skipped line.
 * @typedef {object} PreviewRow
 * @property {"change" | "item" | "pr" | "security" | "skip"} kind
 * @property {string} label
 * @property {string} action
 * @property {string} [value] what the skill is given: a change's name, a URL or a checkout's folder
 * @property {string} [folder] the parent folder a change was read from, where its work starts
 */

/**
 * Where a tab opens: its space and the folder its terminal starts in.
 * @typedef {{ space: string, folder: string }} Place
 */

/**
 * A checkout of the forge, its main one or a worktree: where it is and its branch.
 * @typedef {Place & { branch: string }} Checkout
 */

/**
 * A session to open, as a tab running its argv: in the space shown, in its folder when one is given, in the main
 * checkout (main) or where at says.
 * @typedef {{ name: string, argv: string[], main?: boolean, at?: Place, folder?: string }} Launch
 */

// forge-prompt.sh's command line: the modes Start work opens and the flags they take.
const PROMPT_LINE = Object.freeze({
  flag: Object.freeze({ cwd: "--cwd", item: "--item", mod: "--mod" }),
  mode: Object.freeze({ review: "review", security: "security" }),
});

/** @typedef {typeof PROMPT_LINE.mode[keyof typeof PROMPT_LINE.mode]} PromptMode */

const AZURE_HOST =
  /^https?:\/\/(?:[^@/]+@)?dev\.azure\.com\/([^/]+)\/([^/]+)\//;
const AZURE_LEGACY =
  /^https?:\/\/([^./]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/]+)\//;

/** @param {string} text */
const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * A pasted line read as a pull request or a work item, or why it is skipped.
 * @param {string} line
 * @returns {Link | Skipped}
 */
export const linkOf = (line) => {
  const given = line.trim();
  const url = given.replace(/[?#].*$/, "");
  const github =
    /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(pull|issues)\/(\d+)\/?$/.exec(
      url,
    );
  if (github !== null) {
    const [, owner, repo, kind, id] = github;
    return {
      id,
      kind: kind === "pull" ? "pr" : "item",
      project: `${owner}/${repo}`,
      provider: "github",
      repo,
      url,
    };
  }
  const gitlab =
    /^https?:\/\/[^/]*gitlab[^/]*\/(.+?)\/-\/(merge_requests|issues)\/(\d+)\/?$/.exec(
      url,
    );
  if (gitlab !== null) {
    const [, project, kind, id] = gitlab;
    return {
      id,
      kind: kind === "merge_requests" ? "pr" : "item",
      project,
      provider: "gitlab",
      repo: project.split("/").at(-1) ?? project,
      url,
    };
  }
  const azure = AZURE_HOST.exec(url) ?? AZURE_LEGACY.exec(url);
  if (azure !== null) {
    const org = `https://dev.azure.com/${azure[1].toLowerCase()}`;
    const rest = url.slice(azure[0].length);
    const pr = /^_git\/([^/]+)\/pullrequest\/(\d+)\/?$/.exec(rest);
    if (pr !== null)
      return {
        id: pr[2],
        kind: "pr",
        org,
        provider: "azure",
        repo: decoded(pr[1]),
        url,
      };
    const item = /^_workitems\/edit\/(\d+)\/?$/.exec(rest);
    if (item !== null)
      return { id: item[1], kind: "item", org, provider: "azure", url };
  }
  return { kind: "skip", line: given, reason: "not a supported URL" };
};

/**
 * Whether a link is the forge's to start: a pull request or an issue of its repository, or a work item of any Azure
 * DevOps organization when the forge is on Azure DevOps (forgerdr names an item of another organization EXT-<id>).
 * @param {Link} link
 * @param {Origin} origin
 */
export const belongsTo = (link, origin) => {
  if (link.provider !== origin.provider) return false;
  const same = (
    /** @type {string | undefined} */ a,
    /** @type {string | undefined} */ b,
  ) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase() && a !== undefined;
  if (link.provider === "azure")
    return (
      link.kind === "item" ||
      (same(link.org, origin.org) && same(link.repo, origin.repo))
    );
  return same(link.project, origin.project);
};

/** @param {Link} link */
const labelOf = (link) =>
  link.provider === "azure" && link.kind === "item"
    ? `AB#${link.id}`
    : `${link.repo}#${link.id}`;

/**
 * The flags of the skill that works the items, as typed after its name: a worktree's dev server only matters there.
 * @param {Way} way
 */
const wayFlags = ({ flow, where, dev }) =>
  `${flow === "auto" ? " --auto" : ""}${where === "worktrees" && !dev ? " --no-dev" : ""}`;

/** @param {Way} way */
const workAction = (way) =>
  `${way.where === "worktrees" ? "worktree · /forgerdr:worktree" : "here · /forgerdr:workitem"}${wayFlags(way)}`;

/** @param {boolean | undefined} mine */
const reviewAction = (mine) =>
  `review · /forgerdr:review${mine === undefined ? "" : mine ? "-own" : "-other"}`;

/**
 * The changes picked in an OpenSpec forge, each worked as the way says; from the parent folder they were read from,
 * when they were.
 * @param {string[]} names
 * @param {Way} way
 * @param {string} [folder]
 * @returns {PreviewRow[]}
 */
export const changeRows = (names, way, folder) =>
  names.map((name) => ({
    action: workAction(way),
    kind: "change",
    label: name,
    value: name,
    ...(folder === undefined ? {} : { folder }),
  }));

// How many paths a note of what keeps OpenSpec from working names before it counts the rest.
const NOTE_PATHS = 3;

/**
 * The notes an OpenSpec forge's work tab shows of what keeps OpenSpec from working in it, a line for each kind and
 * text: its first paths, relative to the forge's folder, and how many more; what is wrong; the fix.
 * @param {import("./bridges/forge.js").OpenspecNote[]} notes
 * @param {string} folder
 * @returns {string[]}
 */
export const openspecNoteLines = (notes, folder) =>
  [
    ...Map.groupBy(notes, ({ kind, what, fix }) =>
      [kind, what, fix].join("\t"),
    ).values(),
  ].map((group) => {
    const [{ what, fix }] = group;
    const paths = group.map(({ path }) =>
      path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path,
    );
    const rest = paths.length - NOTE_PATHS;
    return `${paths.slice(0, NOTE_PATHS).join(", ")}${rest > 0 ? ` and ${rest} more` : ""}: ${what}. Fix: ${fix}.`;
  });

/**
 * A repository OpenSpec can be set up in, as forge-start.sh changes names it in the openspec mode where there is none
 * yet: each of a parent folder none of whose repositories has it, or the repository read alone.
 * @typedef {{ name: string, path: string }} OpenspecRepo
 */

/**
 * What forge-start.sh openspec-init answers once OpenSpec is set up in a repository: its folder, its name and the base
 * branch it is on, where its new openspec/ is to be committed.
 * @typedef {{ ok: boolean, repo: string, name: string, base: string }} OpenspecInit
 */

/**
 * @param {unknown} value
 * @returns {value is OpenspecRepo}
 */
const isOpenspecRepo = (value) =>
  value !== null &&
  typeof value === "object" &&
  "name" in value &&
  typeof value.name === "string" &&
  "path" in value &&
  typeof value.path === "string";

/**
 * The repositories a failure of forge-start.sh changes offers to set OpenSpec up in; none when it names none.
 * @param {unknown} repos the failure's
 * @returns {OpenspecRepo[]}
 */
export const openspecRepos = (repos) =>
  Array.isArray(repos) ? repos.filter(isOpenspecRepo) : [];

/** @typedef {import("./bridges/forge.js").Loaded<OpenspecInit>} InitResult */

/** @typedef {{ [S in InitResult["state"]]: Extract<InitResult, { state: S }> }} InitResultOf */

/**
 * What Start work says of an init of OpenSpec by how it stands: where it is set up and where to commit it, or why it
 * was not, with its fix; nothing while it runs.
 * @type {{ [S in InitResult["state"]]: (result: InitResultOf[S]) => string }}
 */
const INIT_LINE = Object.freeze({
  error: ({ error, fix }) => [error, fix].filter(Boolean).join(" "),
  loading: () => "",
  ready: ({ value }) =>
    `OpenSpec is set up in ${value.name}: commit its new openspec/ on ${value.base}.`,
});

/**
 * What Start work says once OpenSpec was set up in a repository, or why it was not.
 * @template {InitResult["state"]} S
 * @param {InitResultOf[S] & { state: S }} result
 */
export const openspecInitLine = (result) => INIT_LINE[result.state](result);

// How much of a repository's name its init button shows before it cuts the rest short.
const INIT_NAME = 24;

/**
 * The label of the button that sets OpenSpec up in a repository, a long name cut short.
 * @param {string} name
 */
export const openspecInitLabel = (name) =>
  `Init OpenSpec in ${name.length > INIT_NAME ? `${name.slice(0, INIT_NAME - 1).toWellFormed()}…` : name}`;

/**
 * The lines of a text, trimmed, without the empty ones.
 * @param {string} text
 */
export const linesOf = (text) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

// What separates items: spaces, lines and the | between a skill's arguments, none of which a URL or an id holds.
const SEPARATOR = Object.freeze({ any: /[\s|]+/, last: /[\s|]$/ });

/**
 * The items in a field's text, in order.
 * @param {string} text
 */
export const itemsOf = (text) =>
  text.split(SEPARATOR.any).filter((item) => item !== "");

/**
 * @typedef {object} FieldSplit
 * @property {string} stays
 * @property {string[]} follow the new fields' items, "" for the empty one
 */

/**
 * A field's text after a change, as fields that take one item each: the first item stays, the others go a field each
 * after it, in order (fieldsAfter), and a separator after an item opens an empty one, as Enter does.
 * @param {string} text
 * @returns {FieldSplit}
 */
export const splitField = (text) => {
  const [stays = "", ...more] = itemsOf(text);
  return {
    follow: stays !== "" && SEPARATOR.last.test(text) ? [...more, ""] : more,
    stays,
  };
};

/**
 * A list of fields with new ones right after one of them, in order: where the fields a field opens go, by a separator
 * typed or pasted in it or by Enter, so a middle field's keep their place.
 * @template {{ id: number }} F
 * @param {F[]} fields
 * @param {number} after the id of the field that opens them
 * @param {F[]} added
 * @returns {F[]}
 */
export const fieldsAfter = (fields, after, added) =>
  fields.toSpliced(
    fields.findIndex((field) => field.id === after) + 1,
    0,
    ...added,
  );

/**
 * What a list of fields gives the preview, as one field gave it: its items, a line each, the empty fields left out.
 * @param {string[]} values
 */
export const fieldsText = (values) => values.flatMap(itemsOf).join("\n");

/**
 * A work item's or an issue's URL from its number, in a forge's backlog; empty without one.
 * @param {import("./modes.js").ModeKind} kind
 * @param {string} backlog
 * @param {string} id
 */
const itemUrl = (kind, backlog, id) => {
  if (backlog === "") return "";
  if (kind === MODE.azure) return `${backlog}/_workitems/edit/${id}`;
  return kind === MODE.gitlab
    ? `${backlog}/-/issues/${id}`
    : `${backlog}/issues/${id}`;
};

// A number names an issue of one repository: in a parent folder of several, of the backlog the forge names.
const NEEDS_BACKLOG =
  "a number needs the forge's backlog: name it in Forge mode, or paste the URL";

/**
 * A forge's work as its mode takes it, a line each, with what starts it: on GitHub and GitLab the issues of its
 * backlog by URL or number (#12), on Azure DevOps its work items by URL or id (1234, AB#1234), a number completed with
 * the backlog (modes.js). A line it cannot start is skipped and says why; an item given twice starts once.
 * A parent folder of repositories takes the issues of any of them (info.repos), a number only with a backlog named.
 * @param {string} text
 * @param {import("./modes.js").ModeInfo & Origin & { host?: string, repos?: Origin[] }} info
 * @param {Way} way
 * @returns {PreviewRow[]}
 */
export const workRows = (text, info, way) => {
  const kind = modeKind(info.mode);
  const azure = kind === MODE.azure;
  const backlog = backlogOf(info);
  // The repository the issues are of, as a link names it.
  const home = { project: backlogParts(backlog).path, provider: kind };
  // The repositories of a parent folder, each a home of its own issues.
  const homes = [home, ...(info.repos ?? [])];
  const what = azure ? "a work item URL or id" : "an issue URL or number";
  /** @type {PreviewRow[]} */
  const rows = [];
  const seen = new Set();
  /** @param {Link} link */
  const add = (link) => {
    if (seen.has(link.url)) return;
    seen.add(link.url);
    rows.push({
      action: workAction(way),
      kind: "item",
      label: labelOf(link),
      value: link.url,
    });
  };
  for (const line of linesOf(text)) {
    const id = (azure ? /^(?:AB)?#?(\d+)$/i : /^#?(\d+)$/).exec(line)?.[1];
    if (id !== undefined) {
      const link = linkOf(itemUrl(kind, backlog, id));
      if (link.kind !== "skip") {
        add(link);
        continue;
      }
      if (backlog === "" && (info.repos ?? []).length > 0) {
        rows.push({ action: NEEDS_BACKLOG, kind: "skip", label: line });
        continue;
      }
    }
    const link = linkOf(line);
    if (link.kind === "skip") {
      rows.push({ action: `not ${what}`, kind: "skip", label: line });
    } else if (link.kind === "pr") {
      rows.push({
        action: "a pull request: review it in Review",
        kind: "skip",
        label: labelOf(link),
      });
    } else if (
      azure
        ? link.provider !== "azure"
        : !homes.some((one) => belongsTo(link, one))
    ) {
      rows.push({
        action: azure
          ? `not ${what}`
          : "another repository: start it from its forge",
        kind: "skip",
        label: labelOf(link),
      });
    } else {
      add(link);
    }
  }
  return rows;
};

/**
 * The pull requests to review, a URL a line, of any provider whatever the forge's mode: the review picks its CLI by
 * the URL. A line that is not a pull request is skipped and says why.
 * @param {string} text
 * @returns {PreviewRow[]}
 */
export const reviewRows = (text) => {
  /** @type {PreviewRow[]} */
  const rows = [];
  const seen = new Set();
  for (const line of linesOf(text)) {
    const link = linkOf(line);
    if (link.kind === "skip") {
      rows.push({ action: link.reason, kind: "skip", label: link.line });
      continue;
    }
    if (link.kind !== "pr") {
      rows.push({
        action: "not a pull request: start it in the work tab",
        kind: "skip",
        label: labelOf(link),
      });
      continue;
    }
    if (seen.has(link.url)) continue;
    seen.add(link.url);
    rows.push({
      action: reviewAction(undefined),
      kind: "pr",
      label: labelOf(link),
      value: link.url,
    });
  }
  return rows;
};

/**
 * The session a skill runs in, for work given as one line: its items separated by |.
 * @param {string[]} work
 * @param {Way} way
 * @returns {Launch}
 */
const workLaunch = (work, way) => {
  const skill = way.where === "worktrees" ? "worktree" : "workitem";
  return {
    argv: ["claude", `/forgerdr:${skill}${wayFlags(way)} ${work.join(" | ")}`],
    name: `forgerdr ${skill}`,
  };
};

/**
 * The prompt tab that runs one of forge-prompt.sh's modes given what it needs, and closes, its views in the copy of the
 * mod given.
 * @param {string} prompt forge-prompt.sh
 * @param {PromptMode} mode
 * @param {string | undefined} mod
 * @param {string[]} args
 * @returns {Launch}
 */
const promptLaunch = (prompt, mode, mod, args) => ({
  argv: [
    "bash",
    prompt,
    mode,
    ...(mod === undefined ? [] : [PROMPT_LINE.flag.mod, mod]),
    ...args,
  ],
  name: `forgerdr ${mode}`,
});

/**
 * What starts the preview's rows: a session that works the changes and items (as /forgerdr:worktree or
 * /forgerdr:workitem would be typed), one per parent folder changes were read from, opened in it, and one for the
 * rest; and one prompt tab that opens a review per pull request, as the review key does, each in a tab of its own with
 * its view in the copy of the mod given.
 * @param {PreviewRow[]} rows
 * @param {Way} way
 * @param {string} prompt forge-prompt.sh, which runs the reviews and closes its tab
 * @param {string} [mod] the copy of the forgerdr mod the review views run in
 * @returns {Launch[]}
 */
export const startLaunches = (rows, way, prompt, mod) => {
  const given = (/** @type {PreviewRow} */ row) => row.value ?? "";
  const work = rows.filter(
    (row) => row.kind === "change" || row.kind === "item",
  );
  const prs = rows.filter((row) => row.kind === "pr").map(given);
  return [
    ...[...Map.groupBy(work, (row) => row.folder ?? "").entries()].map(
      ([folder, group]) => ({
        ...workLaunch(group.map(given), way),
        ...(folder === "" ? {} : { folder }),
      }),
    ),
    ...(prs.length === 0
      ? []
      : [promptLaunch(prompt, PROMPT_LINE.mode.review, mod, prs)]),
  ];
};

/**
 * Where a launch's tab opens: where it says, else in the main checkout for a main launch, else in the space shown, in
 * its folder when it has one.
 * @param {Launch} launch
 * @param {Place} shown
 * @param {Place} main
 * @returns {Place}
 */
export const launchPlace = (launch, shown, main) =>
  launch.at ??
  (launch.main ? main : { ...shown, folder: launch.folder ?? shown.folder });

/**
 * A forge's checkouts, in its spaces' order, each on its branch as git last told it, else as the app knows it, where
 * it is as folderOf says: a space outside git, or nowhere yet, has none.
 * @param {SpaceInfo[]} spaces the forge's
 * @param {Record<string, PlaceGit | null>} git by space id
 * @param {(space: SpaceInfo) => string} folderOf
 * @returns {Checkout[]}
 */
export const checkoutsOf = (spaces, git, folderOf) =>
  spaces.flatMap((space) => {
    const branch = git[space.id]?.branch ?? space.branch;
    const folder = folderOf(space);
    return branch && folder ? [{ branch, folder, space: space.id }] : [];
  });

/**
 * The checkout to audit: the space's given (the one shown at first, then the one picked), else the forge's first,
 * else none.
 * @param {Checkout[]} checkouts
 * @param {string} space
 * @returns {Checkout | undefined}
 */
export const pickedCheckout = (checkouts, space) =>
  checkouts.find((one) => one.space === space) ?? checkouts.at(0);

/**
 * A checkout as the human tells it from the others: its folder's name.
 * @param {Checkout} checkout
 */
export const checkoutName = (checkout) => checkout.folder.split("/").at(-1);

/**
 * The preview of an audit: the checkout picked, audited on its branch with the work item given, or why nothing is.
 * @param {Checkout | undefined} pick
 * @param {string} item
 * @returns {PreviewRow[]}
 */
export const securityRows = (pick, item) => {
  if (pick === undefined)
    return [
      {
        action: "no checkout of this forge known on this computer",
        kind: "skip",
        label: "nothing to audit",
      },
    ];
  const id = item.trim();
  return [
    {
      action: `security · /forgerdr:security on ${pick.branch}${id ? ` · ${id}` : ""}`,
      kind: "security",
      label: checkoutName(pick),
      value: pick.folder,
    },
  ];
};

/**
 * What starts an audit: one prompt tab in the checkout picked, which opens its security session parked behind its view
 * (forge-prompt.sh security), with the work item when one is given.
 * @param {Checkout | undefined} pick
 * @param {string} item
 * @param {string} prompt forge-prompt.sh
 * @param {string} [mod] the copy of the forgerdr mod the security view runs in
 * @returns {Launch[]}
 */
export const securityLaunches = (pick, item, prompt, mod) => {
  if (pick === undefined) return [];
  const id = item.trim();
  const { flag, mode } = PROMPT_LINE;
  return [
    {
      ...promptLaunch(prompt, mode.security, mod, [
        flag.cwd,
        pick.folder,
        ...(id ? [flag.item, id] : []),
      ]),
      at: { folder: pick.folder, space: pick.space },
    },
  ];
};

// How long a session's title is, as forgerdr cuts a branch's slug.
const TITLE = 40;

/**
 * A session's title from an idea: its words, cut short at a word under 40 characters (a single long word at 40).
 * @param {string} idea
 */
export const titleOf = (idea) => {
  const words = idea.trim();
  if (words.length <= TITLE) return words;
  const cut = words.slice(0, TITLE + 1).replace(/\s*\S*$/, "");
  return cut === "" ? words.slice(0, TITLE) : cut;
};

/**
 * What starts the ideas: with a spec, a spec session each in the main checkout (/forgerdr:spec); without, one session
 * that works them all, here or in worktrees. An idea is one line, and a | in it would split it in two items.
 * @param {string[]} ideas
 * @param {Way & { spec: boolean }} way
 * @returns {Launch[]}
 */
export const ideaLaunches = (ideas, way) => {
  const clean = ideas
    .map((idea) =>
      idea
        .replace(/\s*\n\s*/g, " ")
        .replaceAll("|", "/")
        .trim(),
    )
    .filter((idea) => idea !== "");
  if (clean.length === 0) return [];
  if (!way.spec) return [workLaunch(clean, way)];
  return clean.map((idea) => {
    const title = titleOf(idea);
    return {
      argv: [
        "env",
        `FORGE_SESSION_TITLE=${title}`,
        "claude",
        `/forgerdr:spec ${idea}`,
      ],
      main: true,
      name: title,
    };
  });
};
