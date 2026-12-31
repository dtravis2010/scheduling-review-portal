// src/editor/diff.js — works out what an edit changed (see changes.js for the
// contract). Kept free of React, the DOM and the facility names list, so it
// runs under Node's own test runner; `facilityName(code)` is passed in.
import { answerWord } from './words.js';
import { keptWording } from '../performsText.js';

const text = (v) => (v === undefined || v === null ? '' : String(v));

const bulletText = (items) => (items.length > 1 ? items.map((b) => `• ${b || '(blank)'}`).join('\n') : (items[0] === '' ? '(blank)' : items[0] || ''));

// The items of `list` left over once each item of `other` has cancelled one equal item.
const leftOver = (list, other) => {
  const pool = [...other];
  return list.filter((item) => {
    const at = pool.indexOf(item);
    if (at < 0) return true;
    pool.splice(at, 1);
    return false;
  });
};

// One entry for a whole bullet list: only the bullets that differ, or the full
// list when the same bullets are in a different order.
const bulletChanges = (label, was = [], now = []) => {
  const before = (was || []).map(text);
  const after = (now || []).map(text);
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  const gone = leftOver(before, after);
  const added = leftOver(after, before);
  if (!gone.length && !added.length) return [{ label: `${label} (order)`, before: bulletText(before), after: bulletText(after) }];
  return [{ label, before: bulletText(gone), after: bulletText(added) }];
};

const isSame = (fields, a, b) => fields.every(([key]) => text(a[key]) === text(b[key]));
const describeRow = (fields, row) =>
  fields.filter(([key]) => text(row[key]).trim()).map(([key, name]) => `${name}: ${text(row[key])}`).join('; ') || '(blank row)';

// Table rows (order options, Epic orderables, tip sheets): added, removed,
// changed, or put in a different order. `fields` is [[key, visible name], …];
// the first one is the row's name and is used to recognise the same row.
const rowChanges = (noun, pluralNoun, fields, was = [], now = []) => {
  const before = was || [];
  const after = now || [];
  const nameKey = fields[0][0];
  const matchOf = new Map(); // index in `after` -> index in `before`
  const free = new Set(before.keys());
  const pair = (test) => {
    after.forEach((row, i) => {
      if (matchOf.has(i)) return;
      const j = [...free].find((k) => test(before[k], row, k, i));
      if (j === undefined) return;
      matchOf.set(i, j);
      free.delete(j);
    });
  };
  pair((a, b, j, i) => i === j && isSame(fields, a, b));
  pair((a, b) => isSame(fields, a, b));
  pair((a, b) => text(a[nameKey]).trim() !== '' && text(a[nameKey]) === text(b[nameKey]));
  // A renamed row: it still shares another filled-in value (its code, ID or link).
  pair((a, b) => fields.slice(1).some(([key]) => text(a[key]).trim() !== '' && text(a[key]) === text(b[key])));
  // Same number of rows: whatever is left in the same place was retyped.
  if (before.length === after.length) pair((_a, _b, j, i) => i === j);

  const label = (row, i) => (text(row[nameKey]).trim() ? `${noun} "${text(row[nameKey]).trim()}"` : `${noun} ${i + 1}`);
  const out = [];
  after.forEach((row, i) => {
    const j = matchOf.get(i);
    if (j === undefined) {
      out.push({ label: label(row, i), before: '', after: describeRow(fields, row) });
      return;
    }
    const old = before[j];
    const changed = fields.filter(([key]) => text(old[key]) !== text(row[key]));
    if (!changed.length) return;
    const show = (r) => changed.map(([key, name]) => `${name}: ${text(r[key]) || '(blank)'}`).join('; ');
    out.push({ label: label(text(old[nameKey]).trim() ? old : row, i), before: show(old), after: show(row) });
  });
  [...free].sort((a, b) => a - b).forEach((j) => {
    out.push({ label: label(before[j], j), before: describeRow(fields, before[j]), after: '' });
  });
  const order = [...matchOf.entries()].sort((a, b) => a[0] - b[0]).map(([, j]) => j);
  if (order.some((j, n) => n > 0 && j < order[n - 1])) {
    const names = (rows) => rows.map((r, i) => text(r[nameKey]).trim() || `row ${i + 1}`).join(', ');
    out.push({ label: `${pluralNoun} (order)`, before: names(before), after: names(after) });
  }
  return out;
};

// "Not offered (card says “NO - except weekends”)", or just the answer word.
const withWords = (row) => {
  const words = keptWording(row);
  return words ? `${answerWord(row.performs)} (card says “${words}”)` : answerWord(row.performs);
};

const facilityChanges = (was = [], now = [], facilityName) => {
  const before = new Map((was || []).map((r) => [r.entity, r]));
  const after = new Set((now || []).map((r) => r.entity));
  const out = [];
  for (const row of now || []) {
    const old = before.get(row.entity);
    const name = facilityName(row.entity);
    if (!old || answerWord(old.performs) !== answerWord(row.performs)) {
      // Extra words on the old answer ("NO - except weekends") come off with it.
      out.push({ label: name, before: old ? withWords(old) : '', after: answerWord(row.performs) });
    }
    if (text(old?.notes) !== text(row.notes)) {
      out.push({ label: `${name} note`, before: text(old?.notes), after: text(row.notes) });
    }
  }
  for (const row of was || []) {
    if (!after.has(row.entity)) out.push({ label: facilityName(row.entity), before: withWords(row), after: '' });
  }
  return out;
};

export const ORDER_FIELDS = [
  ['visitType', 'Visit type'], ['code', 'Code'], ['cpt', 'CPT codes'], ['contrast', 'Contrast'], ['instructions', 'Instructions'],
];
export const EPIC_FIELDS = [['orderableName', 'Orderable name'], ['contrast', 'Contrast'], ['epicId', 'Epic ID']];
export const TIP_FIELDS = [['title', 'Title'], ['link', 'Link']];

// Returns [{ section, label, before, after }] in the order the editor shows
// the sections; `section` is the id of the editor section it belongs to.
export const diffEditor = (baseline, value, kind = 'SCH', facilityName = (code) => code) => {
  if (!baseline || !value) return [];
  const out = [];
  const put = (section, entries) => entries.forEach((e) => out.push({ section, ...e }));
  const field = (key, label) => (text(baseline[key]) === text(value[key])
    ? [] : [{ label, before: text(baseline[key]), after: text(value[key]) }]);

  put('basics', field('procedureName', 'Exam name'));
  put('basics', field('modality', 'Exam type'));
  const wasOut = !!baseline.outOfScope;
  const isOut = !!value.outOfScope;
  if (wasOut !== isOut) put('basics', [{ label: 'Out of scope', before: wasOut ? 'On' : 'Off', after: isOut ? 'On' : 'Off' }]);
  // The reason is only on the card while the switch is on.
  if (wasOut || isOut) put('basics', field('outOfScopeReason', 'Out of scope reason'));

  put('facilities', facilityChanges(baseline.entityMatrix, value.entityMatrix, facilityName));

  if (kind === 'CR') {
    put('about', field('description', 'About this exam'));
    put('epic', rowChanges('Epic orderable', 'Epic orderables', EPIC_FIELDS, baseline.epicOrderables, value.epicOrderables));
    put('tips', rowChanges('Tip sheet', 'Tip sheets', TIP_FIELDS, baseline.tipSheets, value.tipSheets));
    put('crnotes', field('standardCRNotes', 'Standard clinical review notes'));
  } else {
    put('orders', rowChanges('Order option', 'Order options', ORDER_FIELDS, baseline.orderOptions, value.orderOptions));
    put('shared', bulletChanges('Notes for every facility', baseline.sharedEntityNotes, value.sharedEntityNotes));
    put('callouts', bulletChanges('STAT orders', baseline.stat, value.stat));
    put('callouts', bulletChanges('ASAP, same day and next day', baseline.asap, value.asap));
    put('callouts', bulletChanges('Special needs', baseline.specialNeeds, value.specialNeeds));
  }

  put('more', field('modalityDescription', 'Text under the exam type'));
  put('more', field('headerImage', 'Header picture address'));
  return out;
};
