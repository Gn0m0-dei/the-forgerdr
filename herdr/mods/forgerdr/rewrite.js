// Changing a text file that every copy of the mod may write: read it, change it, write it only if it still holds what
// was read, again when another copy wrote in between; and a queue so the changes one place makes never race each
// other. Pure, the file given as its read and write: Node tests it (test/herdr-mod.test.mjs).

/**
 * How a rewrite ended: the text written, or why the last try was refused.
 * @typedef {{ text: string } | { refused: unknown }} Rewrite
 */

/**
 * Rewrites a file, up to `tries` times while its write is refused. A read that fails, or a change that throws, rejects.
 * @param {() => Promise<string | null>} read the file's text; null when there is none
 * @param {(text: string, expected: string | null) => Promise<unknown>} write refused unless the file still holds expected
 * @param {(before: string | null) => string} change
 * @param {number} tries
 * @returns {Promise<Rewrite>}
 */
export const rewrite = async (read, write, change, tries) => {
  /** @type {unknown} */
  let refused = null;
  for (let tried = 0; tried < tries; tried += 1) {
    const before = await read();
    const text = change(before);
    try {
      await write(text, before);
      return { text };
    } catch (error) {
      refused = error;
    }
  }
  return { refused };
};

/**
 * A queue: each job given starts once the one before has settled, and its promise is the job's own.
 * @returns {<T>(job: () => Promise<T>) => Promise<T>}
 */
export const serially = () => {
  /** @type {Promise<unknown>} */
  let last = Promise.resolve();
  return (job) => {
    const run = last.then(job);
    last = Promise.allSettled([run]);
    return run;
  };
};
