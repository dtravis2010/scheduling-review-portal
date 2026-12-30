// src/review/page/uploadCards.js — "Add or replace cards from a file": check the
// file, say what it would do, write it. Returned results are drawn by ResultPanel.
import { doc, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import { logBulk } from '../../audit';
import { isValidDocId, toDocId } from '../../docIds';
import { cardPublishStatus } from '../../publish/changes';
import { plainError } from '../../reviewHelpers';
import { cardLabel, plural, shortList } from './resultText';

const refused = (fileName, text, items = []) => ({
  error: {
    tone: 'problem',
    title: `Nothing was added from \u201c${fileName}\u201d`,
    text,
    sections: items.length ? [{ heading: 'Names to fix', items }] : [],
  },
});

/** Reads and checks the whole file before anything is written. */
export const readCardFile = async (file) => {
  let data;
  const text = await file.text();
  try {
    data = JSON.parse(text);
  } catch (e) {
    return refused(file.name, `This isn\u2019t a card file, or it is damaged. (Details: ${e.message})`);
  }
  if (!Array.isArray(data)) return refused(file.name, 'The file must hold a list of cards.');
  const notCards = data.filter((i) => i === null || typeof i !== 'object' || Array.isArray(i)).length;
  if (notCards > 0) {
    return refused(file.name, `${plural(notCards, 'entry is', 'entries are')} not a card. Fix the file and try again.`);
  }
  const items = data.filter((i) => i.Procedure);
  if (items.length === 0) return refused(file.name, 'No cards with a \u201cProcedure\u201d name were found in the file.');
  // Every page finds a card by `${exam name}_${SCH|CR}`, so a name without that
  // ending would be saved where nothing can reach it. Reject the file. Same for
  // names the database refuses.
  const invalid = items.filter((i) =>
    typeof i.Procedure !== 'string' || !/_(SCH|CR)$/.test(i.Procedure) || !isValidDocId(toDocId(i.Procedure)));
  if (invalid.length > 0) {
    return refused(
      file.name,
      `${plural(invalid.length, 'card has', 'cards have')} a name that can\u2019t be used. Each \u201cProcedure\u201d name must be text that ends in _SCH or _CR.`,
      shortList(invalid.map((i) => JSON.stringify(i.Procedure)), 5),
    );
  }
  return { items };
};

/** Reviewer comments this upload would clear. They exist nowhere else, so History keeps a copy. */
export const commentsToClear = (items, reviewsDB) =>
  items.flatMap((i) => {
    const comment = reviewsDB[toDocId(i.Procedure)]?.comment;
    return comment ? [{ procedure: i.Procedure, comment }] : [];
  });

/** The question to ask before writing (confirmDialog options). */
export const uploadQuestion = ({ fileName, items, dbProcedures, listReady, reviewsDB, cardHashes, publishState }) => {
  const stored = new Set(dbProcedures.filter((p) => p?.Procedure).map((p) => toDocId(p.Procedure)));
  const names = [...new Map(items.map((i) => [toDocId(i.Procedure), i.Procedure])).entries()];
  const replaced = names.filter(([id]) => stored.has(id)).map(([, name]) => cardLabel(name));
  const added = names.length - replaced.length;
  const approved = names.filter(([id]) => cardPublishStatus(cardHashes[id], publishState[id]).approved).length;
  const comments = commentsToClear(items, reviewsDB).length;
  const details = [];
  if (!listReady) {
    details.push('The cards on this page haven\u2019t finished loading, so it can\u2019t say which ones already exist. Any that do will be replaced.');
  } else {
    if (replaced.length) details.push(`Replaces ${plural(replaced.length, 'card')} already here: ${shortList(replaced, 20).join(', ')}`);
    if (added) details.push(`Adds ${plural(added, 'new card')}`);
  }
  details.push('Every card in the file goes back to \u201cTo review\u201d');
  if (comments) details.push(`Clears ${plural(comments, 'reviewer comment')} (History keeps a copy)`);
  details.push('Cards whose content changes show as changed since they were last sent to SharePoint and lose any approval');
  if (approved) details.push(`${plural(approved, 'of these cards is', 'of these cards are')} approved to send right now`);
  const overwrites = replaced.length > 0 || !listReady;
  return {
    title: `${overwrites ? 'Add or replace' : 'Add'} ${plural(names.length, 'card')} from this file?`,
    body: `\u201c${fileName}\u201d holds ${plural(items.length, 'card')}. This changes the live guidance right away.`,
    details,
    confirmLabel: overwrites ? 'Replace cards' : `Add ${plural(names.length, 'card')}`,
    tone: overwrites ? 'danger' : 'default',
  };
};

const CHUNK = 200; // two writes per card, and a batch holds 500

/** Writes the cards. Returns the result to show; onProgress(savedSoFar). */
export const writeCards = async ({ fileName, items, clearedComments, onProgress }) => {
  let count = 0;
  try {
    for (let i = 0; i < items.length; i += CHUNK) {
      const chunk = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const id = toDocId(item.Procedure);
        batch.set(doc(db, 'procedures', id), item, { merge: true });
        batch.set(doc(db, 'reviews', id), { comment: '', isFinished: false }, { merge: true });
      }
      await batch.commit();
      count += chunk.length;
      onProgress?.(count);
    }
  } catch (e) {
    console.error(e);
    if (count === 0) return { ...refused(fileName, plainError(e)).error };
    return {
      tone: 'problem',
      title: `Only ${count} of ${items.length} cards were saved`,
      text: `The other ${items.length - count} were not saved. ${plainError(e)}`,
      sections: [{ heading: 'What to do', items: ['Choose the same file again to finish. The cards already saved are just written again.'] }],
    };
  } finally {
    // Earlier chunks stay saved even if a later one fails: History records what landed.
    if (count > 0) {
      await logBulk('procedures', `Batch JSON upload (${count} procedures)`, {
        proceduresUploaded: count,
        reviewsCleared: count,
        clearedComments,
      });
    }
  }
  return {
    tone: 'ok',
    title: `Saved ${plural(count, 'card')} from \u201c${fileName}\u201d`,
    text: 'Reviewer comments were cleared for those cards. History keeps a copy.',
  };
};
