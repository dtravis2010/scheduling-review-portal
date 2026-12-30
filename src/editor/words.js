// src/editor/words.js — the words the card editor uses for stored answers, and
// small text helpers shared by the form and the list of changes.

export const ANSWERS = [
  { key: 'YES', word: 'Offered', tone: 'ok' },
  { key: 'NO', word: 'Not offered', tone: 'attention' },
  { key: 'OOS', word: 'Out of scope', tone: 'problem' },
];

// A blank answer is saved as YES by the card builder, so it reads "Offered".
export const answerWord = (performs) => {
  const key = String(performs || 'YES').toUpperCase();
  return ANSWERS.find((a) => a.key === key)?.word || key;
};

// "1 order option", "3 order options"
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Long text cut to fit in a button name or a message.
export const short = (text, max = 48) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

// "18 offered · 1 not offered · 1 out of scope" (answers nobody has are left out)
export const countAnswers = (rows = []) => {
  const parts = ANSWERS
    .map(({ word }) => [rows.filter((r) => answerWord(r.performs) === word).length, word.toLowerCase()])
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`);
  return parts.length ? parts.join(' · ') : 'No facilities listed';
};
