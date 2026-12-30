// historyDiff.js — which words changed between two texts. Pure, no DOM.
// Segments: [{ type: 'same' | 'del' | 'add', text }].

const MAX_CELLS = 1500000; // above this the comparison is too slow to run in the page

const tokenize = (s) => s.match(/\S+|\s+/g) || [];

const makeOut = () => {
  const out = [];
  const push = (type, text) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text;
    else out.push({ type, text });
  };
  return { out, push };
};

// Two edits with only a space between them read better as one: "old words"
// becomes "new text", not word by word. Order inside a joined edit: removed, added.
const joinNeighbours = (segs) => {
  const { out, push } = makeOut();
  let del = '';
  let add = '';
  const flush = () => { push('del', del); push('add', add); del = ''; add = ''; };
  segs.forEach((seg, i) => {
    if (seg.type === 'del') del += seg.text;
    else if (seg.type === 'add') add += seg.text;
    else if (/^[ \t]+$/.test(seg.text) && (del || add) && segs[i + 1]) { del += seg.text; add += seg.text; }
    else { flush(); push('same', seg.text); }
  });
  flush();
  return out;
};

// Returns null when the texts are too long to compare word by word.
export const diffWords = (before, after) => {
  let a = tokenize(before);
  let b = tokenize(after);
  // Cards mostly match at both ends; only the middle needs comparing.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const head = a.slice(0, start).join('');
  const tail = end ? a.slice(a.length - end).join('') : '';
  a = a.slice(start, a.length - end);
  b = b.slice(start, b.length - end);
  const n = a.length;
  const m = b.length;
  if (n * m > MAX_CELLS) return null;

  const { out, push } = makeOut();
  push('same', head);
  if (n === 0 || m === 0) {
    push('del', a.join(''));
    push('add', b.join(''));
  } else {
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { push('same', a[i]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) push('del', a[i++]);
      else push('add', b[j++]);
    }
    while (i < n) push('del', a[i++]);
    while (j < m) push('add', b[j++]);
  }
  push('same', tail);
  return joinNeighbours(out);
};

// Cuts long unchanged stretches down to `keep` characters on each side of a
// change: { type: 'gap' } marks where text was left out.
export const shortenSame = (segs, keep = 120) => {
  const out = [];
  segs.forEach((seg, i) => {
    const first = i === 0;
    const last = i === segs.length - 1;
    const room = (first ? 0 : keep) + (last ? 0 : keep);
    if (seg.type !== 'same' || seg.text.length <= room + 80) { out.push(seg); return; }
    const words = (s, fromEnd) => (fromEnd ? s.replace(/^\S*\s/, '') : s.replace(/\s\S*$/, ''));
    if (!first) out.push({ type: 'same', text: words(seg.text.slice(0, keep), false) });
    out.push({ type: 'gap', text: '' });
    if (!last) out.push({ type: 'same', text: words(seg.text.slice(-keep), true) });
  });
  return out;
};
