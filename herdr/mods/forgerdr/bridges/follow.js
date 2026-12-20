// A state folder forgerdr's scripts write (the inbox, the floor's flows), read again on every change in it: a mod cannot
// list a folder, so a script reads it, and watchFolder says when to.
import { watchFolder } from "herdr";
import { logError } from "./log.js";

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {import("gpui-kit").Task} Task */

/**
 * @template T
 * @typedef {object} FolderSource
 * @property {string} folder
 * @property {() => Promise<T>} read what a script says is in it
 * @property {string} what it holds, for the log
 */

// Before the folder exists, or while a watch cannot start, it is read again this often.
const RETRY = 5000;

/**
 * Reads a folder now and again on every change in it, handing each read to `take`, until the copy closes. The watch
 * starts before the read, so a change between them is not missed. A read that fails is logged and the last good one
 * stands. The copy is drawn again after each read unless `take` returns false, saying nothing it shows changed: every
 * redraw of a mod redraws the whole window, and a folder may change far more often than what is shown of it.
 * @template T
 * @param {AsyncContext} cx
 * @param {FolderSource<T>} source
 * @param {(read: T) => boolean | void} take
 * @returns {Task}
 */
export const followFolder = (cx, { folder, read, what }, take) =>
  cx.spawn(async (cx) => {
    for (;;) {
      const watch = watchFolder(folder);
      try {
        if (take(await read()) !== false) cx.notify();
      } catch (error) {
        logError(`${what} could not be read`, error);
      }
      try {
        await watch;
      } catch (error) {
        logError(`the folder of ${what} could not be watched`, error);
        await cx.sleep(RETRY);
      }
    }
  });
