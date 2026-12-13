// The mod's own log: every error the mod catches goes to the console, which nobody sees in the app, and to a file every
// copy of the mod writes, which keeps the last lines (log.js) to read when a view misbehaves.
import { checking, home } from "herdr";
import { appendLine, logLine } from "../log.js";
import { serially } from "../rewrite.js";
import { rewriteTextFile } from "./rewrite.js";

/** @typedef {import("../log.js").ReportError} ReportError */

// forge: the default folder only, as the inbox's (bridges/inbox.js).
const logFile = () => `${home()}/.local/state/forgerdr/mod.log`;

// How many times a line is tried while a copy of another build of the mod (the dev copy, one from before a reload)
// writes the log in between.
const WRITE_TRIES = 3;

// At module scope on purpose: every copy of this build shares it, so their lines go one after another and never race.
const inTurn = serially();

/**
 * Adds an error's line to the log. Rejects, saying why, when it cannot.
 * @param {number} at
 * @param {string} where
 * @param {unknown} error
 * @returns {Promise<void>}
 */
const appendToLog = async (at, where, error) => {
  const line = logLine(at, where, error);
  const rewritten = await rewriteTextFile(
    logFile(),
    (before) => appendLine(before, line),
    WRITE_TRIES,
  );
  if ("refused" in rewritten) throw rewritten.refused;
};

/**
 * Logs an error to the console and to the log file. Returns at once, from synchronous code too, and never throws: the
 * line waits its turn as a promise, and an error the file cannot take stays on the console only.
 * @type {ReportError}
 */
export const logError = (where, error) => {
  console.error(`forgerdr ${where}:`, error);
  if (checking()) return;
  const at = Date.now();
  inTurn(() => appendToLog(at, where, error)).catch((refused) =>
    console.error("forgerdr: the log could not be written", refused),
  );
};
