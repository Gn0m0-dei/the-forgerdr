// rewrite.js on a file of this machine, through readTextFile and writeTextFile.
import { readTextFile, writeTextFile } from "herdr";
import { rewrite } from "../rewrite.js";

/** @typedef {import("../rewrite.js").Rewrite} Rewrite */

/**
 * Rewrites a text file, up to `tries` times while another copy of the mod writes it in between.
 * @param {string} path
 * @param {(before: string | null) => string} change
 * @param {number} tries
 * @returns {Promise<Rewrite>}
 */
export const rewriteTextFile = (path, change, tries) =>
  rewrite(
    () => readTextFile(path),
    (text, expected) => writeTextFile(path, text, expected),
    change,
    tries,
  );
