// src/review/page/useFileActions.js — the "More" menu's file actions: ask, do,
// and report on the page. `latest` is a ref to the page's current data, so what
// is written after a question matches the cards as they are then.
import { useState } from 'react';
import { confirmDialog, toast } from '../../ui/feedback';
import { plainError } from '../../reviewHelpers';
import {
  buildEveryCard, changesQuestion, changesResult, downloadCardFile, downloadComments,
  everyCard, everyCardFile, everyCardQuestion, everyCardResult, planChanges,
} from './exportCards';
import { commentsToClear, readCardFile, uploadQuestion, writeCards } from './uploadCards';
import { plural } from './resultText';

const SLOW_MS = 30000;

export const useFileActions = (latest) => {
  const [result, setResult] = useState(null); // see ResultPanel
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(null); // { done, total, slow } while cards are being saved

  const upload = async (input) => {
    const file = input.files[0];
    if (!file) return;
    setIsUploading(true);
    setResult(null);
    let slowTimer = null;
    try {
      const { error, items } = await readCardFile(file);
      if (error) {
        setResult(error);
        return;
      }
      const { dbProcedures, isLoading, isOffline, connectionError, reviewsDB, cardHashes, publishState } = latest.current;
      const listReady = !isLoading && !isOffline && !connectionError;
      if (!(await confirmDialog(uploadQuestion({ fileName: file.name, items, dbProcedures, listReady, reviewsDB, cardHashes, publishState })))) return;
      setProgress({ done: 0, total: items.length, slow: false });
      slowTimer = setTimeout(() => setProgress((p) => p && { ...p, slow: true }), SLOW_MS);
      setResult(await writeCards({
        fileName: file.name,
        items,
        // Read after the question: a comment saved while it was open is kept in History too.
        clearedComments: commentsToClear(items, latest.current.reviewsDB),
        onProgress: (done) => setProgress((p) => p && { ...p, done }),
      }));
    } catch (e) {
      console.error(e);
      setResult({
        tone: 'problem',
        title: 'The cards were not all added',
        text: `${plainError(e)} Some cards may already be saved. Check History.`,
      });
    } finally {
      clearTimeout(slowTimer);
      setProgress(null);
      setIsUploading(false);
      input.value = ''; // so the same file can be picked again
    }
  };

  const sendChanges = async (page) => {
    const { dbProcedures, cardHashes, publishState, entityLinks } = latest.current;
    const plan = planChanges({ page, dbProcedures, cardHashes, publishState, entityLinks });
    if (plan.rows.length > 0) {
      if (!(await confirmDialog(changesQuestion(plan)))) return;
      downloadCardFile(plan.rows, plan.fileName);
    }
    setResult(changesResult(plan));
  };

  const sendEveryCard = async (page) => {
    const { dbProcedures, entityLinks } = latest.current;
    const cards = everyCard(page, dbProcedures);
    if (!(await confirmDialog(everyCardQuestion(page, cards.length)))) return;
    try {
      const { items, rebuilt } = await buildEveryCard(cards, entityLinks);
      const fileName = everyCardFile(page);
      downloadCardFile(items, fileName);
      setResult(everyCardResult({ page, fileName, count: items.length, rebuilt }));
    } catch (e) {
      console.error(e);
      setResult({ tone: 'problem', title: 'Couldn\u2019t make the file', text: `Nothing was downloaded. ${plainError(e)}` });
    }
  };

  const saveComments = (page, groups) => {
    downloadComments(groups, latest.current.reviewsDB, page);
    toast(`Downloaded the comments for ${plural(groups.length, 'exam')}.`, { tone: 'ok' });
  };

  return { result, dismissResult: () => setResult(null), isUploading, progress, upload, sendChanges, sendEveryCard, saveComments };
};
