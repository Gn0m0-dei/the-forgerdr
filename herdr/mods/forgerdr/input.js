// What a comment field does on submit. Pure: Node tests it (test/herdr-review.test.mjs).

/** @typedef {import("gpui-base").InputEvent} InputEvent */
/** @typedef {import("gpui-base").TextareaState} TextareaState */
/** @typedef {import("gpui-kit").Context} Context */

/**
 * A Textarea's submit handler for a comment, which can run over several lines. A Textarea writes a line break for Enter
 * and for Shift+Enter before it reports the submit: Enter saves, without the break it wrote, and Shift+Enter saves
 * nothing, leaving its break as a new line.
 *
 * @param {TextareaState} state
 * @param {(cx: Context) => void} save
 * @returns {(event: InputEvent, cx: Context) => void}
 */
export const saveUnlessShift = (state, save) => (event, cx) => {
  if (event.shift) return;
  const { start } = state.selected_range();
  if (state.value().slice(start - 1, start) === "\n") {
    state.set_selected_range({ end: start, start: start - 1 });
    state.replace("");
  }
  save(cx);
};
