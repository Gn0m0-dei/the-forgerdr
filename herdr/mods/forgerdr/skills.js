// The repository skills a Claude session has in its context, as hooks/skills.sh keeps them for its herdr terminal: where,
// which pane header shows them, what its chip says, and the size of the popup that lists them. Pure: Node tests it
// (test/herdr-mod.test.mjs), against the hook's own output too.
import { counted } from "./format.js";

/** @typedef {import("./log.js").ReportError} ReportError */
/** @typedef {Pick<import("herdr").PaneInfo, "app" | "terminal">} SkillsPane */

/**
 * A repository skill in a session's context.
 * @typedef {object} LoadedSkill
 * @property {string} name its folder's name
 * @property {string} repo its repository's folder name: the one that holds its .claude, or a worktree's main clone's
 * @property {string} path its folder
 */

/**
 * A skill as the file holds it, each field checked before it is trusted.
 * @typedef {{ name?: unknown, repo?: unknown, path?: unknown } | null} SkillEntry
 */

/** @typedef {{ skills?: SkillEntry[] } | null} SkillsFile */

/** @typedef {{ width: number, height: number }} SkillsMenuSize */

/** @type {(text: string) => SkillsFile} */
const parseSkillsFile = JSON.parse;

// The app a Claude Code session reports to herdr, the only one whose pane header counts skills, and the folder under the
// home folder the hook keeps a file per terminal in when nothing moves it (forge_skills_dir in bin/forge-lib.sh).
export const SKILLS = Object.freeze({
  app: "claude-code",
  folder: ".local/state/forgerdr/skills",
});

// The popup's measures: a row's height, the most rows it shows (its list scrolls past them), the menu's padding, its
// border on both sides, a row's padding on each side, the room between a skill's name and its repo, and the bounds of
// its width.
// forge: an average glyph's width stands in for measuring the text; measure it once the runtime can.
export const SKILLS_MENU = Object.freeze({
  border: 4,
  gap: 16,
  glyph: 7.2,
  item: 10,
  least: 240,
  most: 480,
  pad: 5,
  row: 30,
  rows: 12,
});

/**
 * @param {SkillEntry} entry
 * @returns {LoadedSkill[]} the skill with only its own fields, none when one is missing or not text
 */
const skillOf = (entry) => {
  const { name, repo, path } = entry ?? {};
  return typeof name === "string" &&
    typeof repo === "string" &&
    typeof path === "string"
    ? [{ name, path, repo }]
    : [];
};

/**
 * A terminal's skills: null when it has no file, none when the file is not in its shape.
 * @param {string | null} text the file's
 * @param {ReportError} report
 * @returns {LoadedSkill[] | null}
 */
export const skillsOf = (text, report) => {
  if (text === null) return null;
  try {
    const skills = parseSkillsFile(text)?.skills;
    return Array.isArray(skills) ? skills.flatMap(skillOf) : [];
  } catch (error) {
    // The hook replaces the file whole, so text that is not JSON is a broken file: it shows no skills.
    report("skills: the skills file could not be read", error);
    return [];
  }
};

/**
 * Whether two reads of a terminal's skills show the same: the same skills in the same order, or no file in both. Each
 * skill comes from skillsOf with its fields in one order, so their text compares them.
 * @param {LoadedSkill[] | null} one
 * @param {LoadedSkill[] | null} other
 */
export const sameSkills = (one, other) =>
  JSON.stringify(one) === JSON.stringify(other);

/**
 * The skills a pane header shows: those read for its terminal while a Claude Code session runs in it; null when it shows
 * no chip.
 * @param {SkillsPane} pane
 * @param {string | null} followed the terminal they were read for
 * @param {LoadedSkill[] | null} skills
 * @returns {LoadedSkill[] | null}
 */
export const headerSkills = ({ app, terminal }, followed, skills) =>
  app === SKILLS.app && terminal === followed ? skills : null;

/** @param {number} count */
export const skillsLabel = (count) => counted(count, "SKILL", "SKILLS");

/**
 * The popup's size: a row per skill (one when there are none, SKILLS_MENU.rows at most), as wide as its longest name
 * and repo need.
 * @param {LoadedSkill[]} skills
 * @returns {SkillsMenuSize}
 */
export const skillsMenuSize = (skills) => {
  const longest = Math.max(
    0,
    ...skills.map(({ name, repo }) => name.length + repo.length),
  );
  const width =
    longest * SKILLS_MENU.glyph +
    SKILLS_MENU.gap +
    (SKILLS_MENU.item + SKILLS_MENU.pad) * 2 +
    SKILLS_MENU.border;
  return {
    height:
      Math.min(SKILLS_MENU.rows, Math.max(1, skills.length)) * SKILLS_MENU.row +
      SKILLS_MENU.pad * 2 +
      SKILLS_MENU.border,
    width: Math.round(
      Math.min(SKILLS_MENU.most, Math.max(SKILLS_MENU.least, width)),
    ),
  };
};
