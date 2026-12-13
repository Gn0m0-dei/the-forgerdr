// The lines of the mod's own log, which bridges/log.js keeps in a file. Pure: Node tests it (test/herdr-mod.test.mjs).

export const LOG = Object.freeze({
  // A line's length in UTF-16 units. readTextFile reads 1 MiB, counted in bytes, and UTF-8 takes at most 3 bytes for a
  // unit (4 for a pair of them), so the whole log stays under it.
  lineChars: 600,
  // How many lines the log keeps: the newest.
  lines: 500,
});

/** Something that reports an error: where it happened, in the log's words, and the error. @typedef {(where: string, error: unknown) => void} ReportError */

/**
 * What an error says: an Error's message, a string as it is, anything else as JSON when it has some.
 * @param {unknown} error
 * @returns {string}
 */
const textOf = (error) => {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
};

/** @param {string} line @returns {string} */
const capped = (line) =>
  line.length > LOG.lineChars
    ? `${line.slice(0, LOG.lineChars - 1).toWellFormed()}…`
    : line;

/**
 * An error as one line of the log: when, where and what.
 * @param {number} at milliseconds since the epoch
 * @param {string} where
 * @param {unknown} error
 * @returns {string}
 */
export const logLine = (at, where, error) =>
  capped(
    `${new Date(at).toISOString()} ${where}: ${textOf(error)}`.replace(
      /\r?\n/g,
      " ",
    ),
  );

/**
 * The log with one more line, keeping the last LOG.lines.
 * @param {string | null} before the log as it was; null when there is none
 * @param {string} line
 * @returns {string}
 */
export const appendLine = (before, line) =>
  `${[...(before ?? "").split("\n").filter(Boolean), line].slice(-LOG.lines).join("\n")}\n`;
