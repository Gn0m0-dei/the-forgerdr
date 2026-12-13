// The design's tokens read from the herdr app's theme, so the look follows the user's theme; the brand's colours
// never do. Whether the look moves is part of it too: the human can turn motion off (bridges/motion.js).
import { shared, theme } from "herdr";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("herdr").Status} Status */
/** @typedef {import("../syntax.js").SyntaxKind} SyntaxKind */

export const FONT = Object.freeze({
  display: "Silkscreen",
  mono: "Maple Mono NF",
  ui: "Pixelify Sans",
});

/** @typedef {keyof typeof FONT} Face */

/** @satisfies {Record<string, Color>} */
export const BRAND = Object.freeze({
  ash: "#9a96a0",
  coin: "#f4d35e",
  ember: "#ff6b1a",
  emberDeep: "#b8380c",
  emberHot: "#ffb347",
  forgeGold: "#e5a93b",
  glow: "#40251d",
  ink: "#0d0d12",
  inkSoft: "#0d0d1266",
  smoke: "#5d5a66",
  whiteHot: "#fff3d6",
});

// The colour of each kind of code run but plain, which takes the text's: the IDE theme's syntax colours
// (herdr/ttt/themes/forge-night.json), which the diffs share with the IDE; test/herdr-changes.test.mjs keeps them equal.
// forge: colour only, where the theme also makes comments and quotes italic and headings and bold text bold: kit/text.js
// text takes no style; give it one (gpui-kit has .italic() and .font_weight()) and copy the theme's flags with these.
// forge: forge-night's colours whatever herdr's theme, so on a light one (win98) bold, italic, punctuation and variable
// runs come out faint; pick a second set by the theme's background, or read the colours from the theme, if that matters.
/** @satisfies {Record<Exclude<SyntaxKind, typeof import("../syntax.js").SYNTAX_KIND.plain>, Color>} */
export const SYNTAX = Object.freeze({
  attribute: "#f5b43c",
  bold: "#f7f1e8",
  builtin: "#5fd7d7",
  code: "#8fcf7a",
  comment: "#6e6876",
  constant: "#ff8296",
  decorator: "#a9e394",
  escape: "#8ef0ee",
  function: "#6fa8ff",
  heading: "#6fa8ff",
  interpolation: "#c792ea",
  italic: "#f7f1e8",
  keyword: "#c792ea",
  link: "#6fa8ff",
  namespace: "#f2de6e",
  number: "#f5b43c",
  operator: "#5fd7d7",
  parameter: "#f0607a",
  property: "#92c0ff",
  punctuation: "#cfc7bb",
  quote: "#6e6876",
  regexp: "#8ef0ee",
  selector: "#f0607a",
  string: "#8fcf7a",
  tag: "#f0607a",
  type: "#f2de6e",
  variable: "#cfc7bb",
});

// The shared key that turns the look's motion off when false; only bridges/motion.js writes it.
export const MOTION_KEY = "forgerdr.motion";

/** Whether the look moves: yes, unless the human turned motion off. */
export const motionOn = () => shared(MOTION_KEY) !== false;

/** @type {Color} */
export const NONE = "#00000000";

// How faint a control draws while it cannot be used: a button waiting on work, one with nothing to act on yet.
export const DIM = 0.45;

export const TONE = Object.freeze({
  done: "done",
  failed: "failed",
  needs: "needs",
  quiet: "quiet",
  working: "working",
});

/** @typedef {typeof TONE[keyof typeof TONE]} Tone */

export const tokens = () => {
  // The app gives every theme colour as #rrggbb, the form its elements take.
  const t = /** @type {Record<string, Color>} */ (theme());
  // Three levels of grey under everything: bg0 the shelf (the top bar, behind cards), chrome the open forge's frame,
  // bg1 the terminals'.
  return {
    accent: t.accent,
    bg0: t.canvas,
    bg1: t.background,
    bg2: t.surface,
    bg3: t.raised,
    chrome: t.chrome,
    done: t.done,
    failed: t.ansi1,
    fg: t.foreground,
    // The colours the Git panel's lanes take in turn (git-panel.js GRAPH.colours of them).
    lanes: [t.ansi3, t.ansi4, t.ansi2, t.ansi5, t.ansi6, t.accent],
    line: t.border,
    muted: t.muted,
    needs: t.blocked,
    ok: t.ansi2,
    onAccent: t.accent_foreground,
    selected: t.selected,
    working: t.working,
  };
};

/**
 * A theme colour seen through: the same colour at an opacity from 0 to 1.
 * @param {Color} colour #rrggbb, as the app gives every theme colour
 * @param {number} opacity
 * @returns {Color}
 */
export const withAlpha = (colour, opacity) =>
  `#${colour.slice(1, 7)}${Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")}`;

/**
 * @param {Tone} tone
 * @returns {Color}
 */
export const toneColour = (tone) =>
  tone === TONE.quiet ? tokens().muted : tokens()[tone];

/** @type {Partial<Record<Status | "failed", Tone>>} */
const STATUS_TONE = {
  blocked: TONE.needs,
  done: TONE.done,
  failed: TONE.failed,
  working: TONE.working,
};

/**
 * The tone of an agent status as the herdr app reports it, or forgerdr's own failed.
 * @param {Status | "failed" | null} status
 * @returns {Tone}
 */
export const toneOf = (status) => STATUS_TONE[status] ?? TONE.quiet;

/** @type {Record<Tone, string>} */
export const CHIP_LABEL = {
  done: "DONE ^ ^",
  failed: "CRACKED",
  needs: "NEEDS YOU !",
  quiet: "READY",
  working: "FORGING",
};

/** @type {Record<Tone, string>} */
export const AGENT_LABEL = {
  done: "DONE",
  failed: "CRACKED",
  needs: "NEEDS",
  quiet: "READY",
  working: "FORGING",
};
