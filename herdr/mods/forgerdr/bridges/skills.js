// The repository skills each Claude session in a herdr terminal has in its context, which hooks/skills.sh keeps in
// ~/.local/state/forgerdr/skills/<terminal>.json: the pane headers and their skills popup read their terminal's and watch
// the folder. The format is tested from bash (test/skills.test.sh), and the hook's output against its parser (skills.js)
// from Node (test/herdr-mod.test.mjs).
import { home, readTextFile } from "herdr";
import { SKILLS, sameSkills, skillsOf } from "../skills.js";
import { followFolder } from "./follow.js";
import { logError } from "./log.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Task} Task */
/** @typedef {import("../log.js").ReportError} ReportError */
/** @typedef {import("../skills.js").LoadedSkill} LoadedSkill */

// A herdr terminal's id ("t5"), as the hook checks it: the only text a file's path is built from.
const TERMINAL = /^[A-Za-z0-9_-]+$/;

// forge: the default folder only; a mod cannot read XDG_STATE_HOME or FORGE_SKILLS_DIR, which forge_skills_dir
// honours, so with either set the hook and the pane headers part ways, as the usage bar's do.
export const skillsFolder = () => `${home()}/${SKILLS.folder}`;

/**
 * A terminal's skills: null when it has no file (or its id is not a terminal's), none when its file is broken or cannot
 * be read. Never throws: what goes wrong is logged with the file's path, so the sessions' lines can be told apart.
 * @param {string} terminal
 * @returns {Promise<LoadedSkill[] | null>}
 */
export const readSkills = async (terminal) => {
  if (!TERMINAL.test(terminal)) return null;
  const file = `${skillsFolder()}/${terminal}.json`;
  /** @type {ReportError} */
  const report = (where, error) => logError(`${where}: ${file}`, error);
  try {
    return skillsOf(await readTextFile(file), report);
  } catch (error) {
    report("skills: the skills file could not be opened", error);
    return [];
  }
};

/**
 * Reads a terminal's skills now and again on every change in their folder, until the copy closes, handing `take` the
 * first read and then each one that differs from the last it was handed, and drawing the copy again after it: the hook
 * touches the folder on every tool call of every session, while a list rarely changes.
 * @param {AsyncContext} cx
 * @param {string} terminal
 * @param {(skills: LoadedSkill[] | null) => void} take
 * @returns {Task}
 */
export const followSkills = (cx, terminal, take) => {
  /** @type {LoadedSkill[] | null | undefined} the read last handed to take, undefined before the first */
  let handed;
  return followFolder(
    cx,
    {
      folder: skillsFolder(),
      read: () => readSkills(terminal),
      what: `the skills of ${terminal}`,
    },
    (skills) => {
      if (handed !== undefined && sameSkills(handed, skills)) return false;
      handed = skills;
      take(skills);
    },
  );
};
