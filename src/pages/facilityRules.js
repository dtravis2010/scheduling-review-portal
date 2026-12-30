// facilityRules.js — what counts as a usable facility code and page address.

const CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/;

// '' when the code can be added, otherwise what is wrong with it.
export const codeProblem = (code, existing) => {
  if (!code) return 'Enter a facility code.';
  if (!CODE_RE.test(code)) return 'Use 2 to 10 letters and numbers, starting with a letter, with no spaces.';
  if (existing.includes(code)) return `${code} is already on the list.`;
  return '';
};

// A link must be a full web address (https:// or http://). Anything else
// (javascript:, a bare path, a typo) is refused before it can reach a card.
// Returns '' when the value is fine (blank means "no link").
export const linkProblem = (value) => {
  const v = String(value || '').trim();
  if (!v) return '';
  let url;
  try { url = new URL(v); } catch { url = null; }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return 'Enter a full web address starting with https:// (or http://), or leave it blank.';
  }
  return '';
};
