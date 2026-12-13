// The design's tokens read from the herdr app's theme, so the look follows the user's theme; the brand's colours
// never do. Whether the look moves is part of it too: the human can turn motion off (bridges/motion.js).
import { shared, theme } from "herdr";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("herdr").Status} Status */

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
