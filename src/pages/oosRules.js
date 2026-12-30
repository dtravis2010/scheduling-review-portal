// oosRules.js — rules and small helpers for the Out of scope list, kept apart
// from the screens so they can be tested on their own.
//
// Each exam is one saved record, filed under its name in capitals with "/"
// swapped for "-" (docIds.js), holding { name, modalityId }.

import { toDocId, isValidDocId } from '../docIds.js';
import { OOS_MODALITY_NAME } from '../modalities.js';

export const EXAM_TYPES = Object.entries(OOS_MODALITY_NAME).map(([id, label]) => ({ id: Number(id), label }));
export const examTypeLabel = (id) => OOS_MODALITY_NAME[id || 1] || `Type ${id}`;

export const cleanName = (raw) => String(raw || '').trim().toUpperCase();
export const nameKey = (name) => toDocId(name.trim());

// '' when the name can go on the list, otherwise what is wrong with it.
export const nameProblem = (name) => {
  if (!name) return 'Enter an exam name.';
  if (name.endsWith('_SCH') || name.endsWith('_CR')) return 'Leave off the _SCH or _CR ending. Use the exam name only.';
  if (!isValidDocId(nameKey(name))) return 'That name can’t be used. Try a different one.';
  return '';
};

// The saved records as a list, A to Z. `key` is the id the record is really filed under.
export const listEntries = (oosProcedures) =>
  Object.entries(oosProcedures || {})
    .map(([key, record]) => ({ key, name: record?.name || key, modalityId: record?.modalityId || 1, record }))
    .sort((a, b) => a.name.localeCompare(b.name));

export const findOnList = (oosProcedures, name) => {
  const key = nameKey(name);
  const record = oosProcedures?.[key];
  return record ? { key, name: record.name || key, modalityId: record.modalityId || 1, record } : null;
};

// Names already on the list that contain what has been typed so far.
export const similarOnList = (entries, name, max = 3) =>
  (name.length < 3 ? [] : entries.filter((e) => e.name !== name && e.name.includes(name)).slice(0, max));

// One name per line -> what will be added and what will be skipped, and why.
export const readPastedList = (text, oosProcedures) => {
  const add = [];
  const skip = [];
  const seen = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const name = cleanName(line);
    if (!name) continue;
    const key = nameKey(name);
    const problem = nameProblem(name);
    if (problem) skip.push({ name, reason: problem });
    else if (oosProcedures?.[key]) skip.push({ name, reason: 'Already on the list.' });
    else if (seen.has(key)) skip.push({ name, reason: 'In your list more than once.' });
    else {
      seen.add(key);
      add.push({ key, name });
    }
  }
  return { add, skip };
};

// [{ id, label, entries }], in the same order as the exam type menu.
export const groupByType = (entries) => {
  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.modalityId)) groups.set(e.modalityId, []);
    groups.get(e.modalityId).push(e);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([id, list]) => ({ id, label: examTypeLabel(id), entries: list }));
};
