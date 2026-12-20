// The repository skills a Claude session has in its context, listed in a popup that a click on the chip in its pane
// header opens beside the pointer (roles/pane.js): a row per skill, its name and its repo. It follows the session's
// skills while open, as the chip does (bridges/skills.js), and scrolls past the rows it opened with. Esc or a click
// beside it closes it; its rows do nothing.
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, openOverlay, props } from "herdr";
import { followSkills } from "../bridges/skills.js";
import { fill, text } from "../kit/text.js";
import { tokens } from "../kit/tokens.js";
import { MOD } from "../name.js";
import { SKILLS_MENU, skillsMenuSize } from "../skills.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("../skills.js").LoadedSkill} LoadedSkill */
/** @typedef {import("./role.js").Role} Role */
/** @typedef {{ terminal?: string, overlay?: string }} SkillsMenuProps */

/** @type {() => SkillsMenuProps | null} */
const readProps = props;

// What the popup says once the session has no repository skill left in its context (a /clear while it is open).
const EMPTY = "No repository skill in context";
// The most of a row a skill's repo takes: past it, the repo is cut short and its name keeps the rest.
const REPO_MOST = "50%";

/**
 * Opens the list of a session's skills where the pointer is, sized to the ones it has now.
 * @param {string} terminal the session's herdr terminal
 * @param {LoadedSkill[]} skills
 */
export const openSkillsMenu = (terminal, skills) =>
  openOverlay({
    ...skillsMenuSize(skills),
    kind: "popup",
    mod: MOD,
    props: { role: "skills-menu", terminal },
  });

/**
 * @param {LoadedSkill} skill
 * @param {ReturnType<typeof tokens>} k
 */
const skillRow = ({ name, repo }, k) =>
  h_flex()
    .flex_none()
    .h(SKILLS_MENU.row)
    .px(SKILLS_MENU.item)
    .items_center()
    .gap(SKILLS_MENU.gap)
    .child(fill(name, "ui", 13, k.fg))
    .child(text(repo, "ui", 12, k.muted).max_w(REPO_MOST).truncate());

/**
 * The rows, scrolling when there are more than fit; one that says there are none when the session has none.
 * @param {LoadedSkill[] | null} skills
 * @param {ReturnType<typeof tokens>} k
 */
const skillList = (skills, k) =>
  skills?.length
    ? v_flex()
        .id("skills-menu-list")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .children(skills.map((skill) => skillRow(skill, k)))
    : h_flex()
        .h(SKILLS_MENU.row)
        .px(SKILLS_MENU.item)
        .items_center()
        .child(fill(EMPTY, "ui", 13, k.muted));

/**
 * @param {AsyncContext} cx
 * @returns {Role}
 */
export const skillsMenu = (cx) => {
  const given = readProps() ?? {};
  // The popup takes the keyboard, so Esc closes it rather than reaching the session in the pane below.
  const handle = cx.focus_handle();
  handle.focus();
  /** @type {LoadedSkill[] | null | undefined} the session's skills: undefined until the first read, null while it keeps none */
  let skills;
  const following =
    given.terminal === undefined || checking()
      ? null
      : followSkills(cx, given.terminal, (read) => {
          skills = read;
        });

  /** @param {Context} _cx */
  const render = (_cx) => {
    const k = tokens();
    return v_flex()
      .id("skills-menu")
      .track_focus(handle)
      .size_full()
      .p(SKILLS_MENU.pad)
      .bg(k.bg1)
      .border(SKILLS_MENU.border / 2)
      .border_color(k.line)
      .on_key_down((event) => {
        if (event.key === "escape") closeOverlay(given.overlay ?? "");
      })
      .when(skills !== undefined, (el) => el.child(skillList(skills, k)));
  };

  return {
    close: () => {
      following?.cancel();
      handle.release();
    },
    render,
  };
};
