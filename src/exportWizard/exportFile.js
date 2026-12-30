// exportFile.js — which rows go in the file, and what the file is called.
//
// The rows themselves come from buildBotPayload (src/botExport.js) and the
// "changed" test from changedBotPayload (src/publish/botHash.js). Neither is
// repeated here: the file has to stay exactly what those two produce.
import { changedBotPayload } from '../publish/botHash.js';

export const EVERYTHING = 'everything';
export const CHANGED = 'changed';

export const exportFileName = (choice, exportDate) =>
  `Bot_Rows_${choice === CHANGED ? 'changes_' : ''}${exportDate}.json`;

// False when the site owner has never recorded what the bot's list holds; then
// every row counts as changed.
export const hasRecord = (botPublishState) =>
  Object.values(botPublishState || {}).some((entry) => !!entry?.publishedHash);

const SLICE = 40;
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * changedBotPayload over all the rows, a slice at a time, so the page can draw
 * in between. Same rows in the same order as one call over the whole list.
 * onProgress(done, total) runs after each slice; isCancelled() stops the work
 * (the result is then null).
 */
export const changedRowsInSlices = async ({ rows, payload, botPublishState, onProgress, isCancelled }) => {
  const keep = [];
  let unchanged = 0;
  for (let start = 0; start < rows.length; start += SLICE) {
    const end = Math.min(start + SLICE, rows.length);
    const part = await changedBotPayload({
      rows: rows.slice(start, end), payload: payload.slice(start, end), botPublishState,
    });
    if (isCancelled?.()) return null;
    keep.push(...part.payload);
    unchanged += part.unchanged;
    onProgress?.(end, rows.length);
    await nextTask();
    if (isCancelled?.()) return null;
  }
  return { payload: keep, unchanged };
};
