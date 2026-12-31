// performsText.js — a facility answer cell that says more than YES / NO / OOS,
// such as "NO - except weekends".
//
// The card reader keeps the cell as written in `performsText` (only when it
// differs from the bare answer), next to the YES / NO / OOS it reads from it in
// `performs`. The card builder writes those words back, so saving a card, the
// copy to the matching card and "Rebuild every card" keep them. Once the
// answer is changed, the words no longer go with it ("NO - except weekends"
// beside Offered), so they are left off and the save question says so.

// Three-state status classifier: handles colored bold text (YES/NO/OOS) and legacy badges.
// A kept link ("[except weekends](https://…)") counts by its label only.
// Brackets and backslashes in a label are escaped with a backslash.
export const LINK_RE = /\[((?:\\.|[^\]\\])+)\]\((https?:\/\/[^\s)]+)\)/g;
export const unescapeLabel = (label) => label.replace(/\\([\\[\]])/g, '$1');
// Crossed-out text is kept as ~~text~~ (see cardParser.js answerCellText).
export const STRUCK_RE = /~~(.+?)~~/g;
export const visibleText = (text) => String(text || '').replace(LINK_RE, (_m, label) => unescapeLabel(label)).replace(STRUCK_RE, '$1');

export const classifyPerforms = (rawText) => {
  const t = visibleText(rawText).toUpperCase().trim();
  if (!t) return 'YES';
  if (t.startsWith('OOS') || t.startsWith('OUT OF SCOPE')) return 'OOS';
  if (t === 'NO' || t.startsWith('NO ')) return 'NO';
  if (t.startsWith('YES')) return 'YES';
  // Fallback by membership
  if (t.includes('YES')) return 'YES';
  if (t.includes('NO')) return 'NO';
  if (t.includes('OOS')) return 'OOS';
  return 'YES';
};

// What the reader keeps from an answer cell's text: '' for a bare answer.
export const extraWording = (cellText) => {
  const t = String(cellText || '').replace(/\s+/g, ' ').trim();
  if (!t || ['YES', 'NO', 'OOS'].includes(t.toUpperCase())) return '';
  return t;
};

// The words a row's answer cell shows when it is stored, or '' for the bare
// answer: the card's own words, while they still say the row's answer.
export const keptWording = (row) => {
  const words = extraWording(row?.performsText);
  if (!words) return '';
  const answer = String(row?.performs || 'YES').toUpperCase();
  // `wordsFor`: the answer the card gave with these words when it was read.
  const said = row?.wordsFor ? String(row.wordsFor).toUpperCase() : classifyPerforms(words);
  return said === answer ? words : '';
};

// The editor value without words that went with an answer since changed, for
// after a save: they are off the stored card, so changing the answer back
// later must not bring them back. `only`: these entities, whatever their
// answer is now (edits made while the save was on its way).
export const dropStaleWording = (value, only = null) => {
  if (!value?.entityMatrix) return value;
  let changed = false;
  const entityMatrix = value.entityMatrix.map((r) => {
    // Listed entities lose their words whatever the answer is now: they are
    // off the stored card, even if the answer was changed back meanwhile.
    if (!r.performsText || (only ? !only.has(r.entity) : keptWording(r))) return r;
    changed = true;
    const { performsText: _gone, wordsFor: _for, ...rest } = r;
    return rest;
  });
  return changed ? { ...value, entityMatrix } : value;
};

// Entities whose words are off the card in this value (see dropStaleWording).
export const staleWordingEntities = (value) => new Set((value?.entityMatrix || [])
  .filter((r) => r.performsText && !keptWording(r)).map((r) => r.entity));
