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
export const classifyPerforms = (rawText) => {
  const t = (rawText || '').toUpperCase().trim();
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
  return classifyPerforms(words) === answer ? words : '';
};
