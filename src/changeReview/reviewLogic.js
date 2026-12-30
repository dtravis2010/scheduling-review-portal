// reviewLogic.js — pure helpers for the Change review page (#change-review).
// A reviewer goes through groups of suggested card fixes one item at a time and
// answers Approve / Change / Skip. Answers are stored per item in Firestore
// (reviewDecisions/{itemId}); a group "approve all remaining" just writes an
// Approve for every item still unanswered, so every answer is explicit.

// 'comment' = instructions for whoever applies the answers (e.g. "this belongs on the scheduling card"),
// not literal card text. It is evaluated and turned into card edits, which are shown before any write.
export const CHOICES = ['approve', 'change', 'comment', 'skip'];

export const CHOICE_LABEL = { approve: 'Approve', change: 'Change', comment: 'Comment', skip: 'Skip' };

/** Choices whose note is required. */
export const NEEDS_NOTE = ['change', 'comment'];

export const PRIORITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

/** Items of a group, optionally only High priority. */
export const visibleItems = (group, highOnly = false) =>
  (group?.items || []).filter((i) => !highOnly || i.priority === 'high');

/**
 * { answered, total, approve, change, comment, skip, decided } for a list of items.
 * answered counts every saved answer (a Skip too); decided leaves the skips out.
 */
export const progress = (items, decisions) => {
  const out = { answered: 0, total: items.length, approve: 0, change: 0, comment: 0, skip: 0, decided: 0 };
  for (const i of items) {
    const d = decisions[i.id];
    if (d && CHOICES.includes(d.choice)) {
      out.answered++;
      out[d.choice]++;
    }
  }
  out.decided = out.answered - out.skip;
  return out;
};

/** Index of the first unanswered item at or after `from` (wraps), or -1 if all answered. */
export const nextUnanswered = (items, decisions, from = 0) => {
  const n = items.length;
  for (let k = 0; k < n; k++) {
    const idx = (from + k) % n;
    if (!decisions[items[idx].id]) return idx;
  }
  return -1;
};

/** Validate one answer before it is saved. Returns an error message or ''. */
export const validateAnswer = ({ choice, note, by }) => {
  if (!CHOICES.includes(choice)) return 'Pick Approve, Change, Comment or Skip.';
  if (!String(by || '').trim()) return 'Type your name first (top of the page).';
  if (choice === 'change' && !String(note || '').trim()) return 'Say what it should say instead.';
  if (choice === 'comment' && !String(note || '').trim()) return 'Type your comment first.';
  return '';
};

/** The decision record stored for one item. */
export const decisionRecord = ({ item, group, choice, note, by, at }) => ({
  itemId: item.id,
  groupId: group.id,
  exam: item.exam,
  choice,
  note: String(note || '').trim(),
  by: String(by || '').trim(),
  at,
  asQuestion: isQuestion(item), // how the item was shown when answered (Approve on a question = card is right)
});

/** Items with no saved answer at all (a Skip counts as an answer). "Approve all remaining" writes exactly these. */
export const unansweredItems = (items, decisions) => items.filter((i) => !decisions?.[i.id]);

/** Records for "approve all remaining" in a group (only items with no saved answer; skipped items stay skipped). */
export const approveRemaining = ({ group, items, decisions, by, at }) =>
  unansweredItems(items, decisions)
    .map((item) => decisionRecord({ item, group, choice: 'approve', note: '', by, at }));

// ---- Protecting saved answers ----

const clean = (s) => String(s ?? '').trim();

/** Names match when equal after trimming, ignoring upper/lower case. */
export const sameName = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

/** True when saving this answer would store exactly what is already saved (same choice, note and name). */
export const isSameAnswer = (current, { choice, note, by }) =>
  !!current && current.choice === choice && clean(current.note) === clean(note) && sameName(current.by, by);

/**
 * Why saving over `current` needs a yes from the reviewer first, or '' when it does not:
 * 'other' = someone else (or an unknown name) saved it; 'note' = it would replace a typed Change/Comment.
 */
export const replaceReason = (current, { choice, note, by }) => {
  if (!current) return '';
  if (!sameName(current.by, by)) return 'other';
  if (clean(current.note) && (current.choice !== choice || clean(current.note) !== clean(note))) return 'note';
  return '';
};

/** The question asked before replacing a saved answer. */
export const replaceQuestion = (current, choice, reason) => {
  const saved = `${CHOICE_LABEL[current?.choice] || 'an answer'}${clean(current?.note) ? ` (“${clean(current.note)}”)` : ''}`;
  const who = clean(current?.by);
  const first = reason === 'other'
    ? `${who || 'Someone'} already answered ${saved}.`
    : `You already saved ${saved}.`;
  return `${first} Replace it with your ${CHOICE_LABEL[choice] || choice}?`;
};

const PREVIOUS_FIELDS = ['choice', 'note', 'by', 'at'];

/** The saved answer as kept in `previous`: one level only (never its own `previous`), no other fields. */
export const previousOf = (current) => {
  if (!current) return null;
  const out = {};
  for (const k of PREVIOUS_FIELDS) if (current[k] !== undefined && current[k] !== null) out[k] = current[k];
  return Object.keys(out).length ? out : null;
};

/** Adds `previous` (the answer this one replaces) to a record; leaves the key out when nothing is replaced. */
export const withPrevious = (record, current) => {
  const previous = previousOf(current);
  return previous ? { ...record, previous } : record;
};

/** True when two saved answers are the same answer (used to spot a change between a question and its yes). */
export const sameSaved = (a, b) =>
  (!a && !b) || (!!a && !!b && PREVIOUS_FIELDS.every((k) => (a[k] ?? '') === (b[k] ?? '')));

/** Plain-language reason a save failed (no raw database messages). */
export const saveErrorText = (e) => {
  const code = String(e?.code || '');
  if (/permission-denied|unauthenticated/.test(code)) return 'the database did not accept it';
  if (/unavailable|deadline-exceeded|network/.test(code) || /network|offline|internet/i.test(String(e?.message || ''))) {
    return 'the connection dropped';
  }
  return 'something went wrong';
};

// ---- Keeping your place ----

/**
 * Index in `items` of the item with id `itemId`. When it is not shown (High-priority filter) the next shown
 * item after it in the group is used (else the one before); when it is gone, the old index (kept in range).
 */
export const positionFor = (group, items, itemId, lastIndex = 0) => {
  if (!items.length) return 0;
  const at = items.findIndex((i) => i.id === itemId);
  if (at >= 0) return at;
  const all = group?.items || [];
  const k = all.findIndex((i) => i.id === itemId);
  if (k >= 0) {
    const shown = new Map(items.map((i, n) => [i.id, n]));
    for (let j = k + 1; j < all.length; j++) if (shown.has(all[j].id)) return shown.get(all[j].id);
    for (let j = k - 1; j >= 0; j--) if (shown.has(all[j].id)) return shown.get(all[j].id);
  }
  return Math.min(Math.max(Number(lastIndex) || 0, 0), items.length - 1);
};

/** Groups for one page: 'SCH' (scheduling, the default for groups without a page) or 'CR'. */
export const groupsForPage = (groups, page = 'SCH') =>
  (groups || []).filter((g) => (g.page || 'SCH') === page);

// ---- What the suggested fix is (question, edit instructions or card text) ----

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', middot: '·',
};

/** Decodes HTML entities (&amp;quot; &#x27; &amp;amp; …) in one pass, so "&amp;amp;quot;" becomes "&amp;quot;". */
export const decodeEntities = (s) => String(s ?? '').replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  }
  return NAMED[e.toLowerCase()] ?? m;
});

/** "(not on card)" in the current text means the card has nothing about this. */
const NOT_ON_CARD = /^\(?\s*not on (?:the )?card\s*\)?\.?$/i;

/** A note for the reviewers written into the fix ("\n\nDustin's note: …", or the whole fix). Never card text. */
const NOTE_RE = /(?:^|\n[ \t]*\n)[ \t]*Dustin['’]s note:[ \t]*/i;

/** Splits the reviewers' note off the fix: { fix, note } (both trimmed, '' when absent). */
export const splitNote = (fix) => {
  const s = String(fix ?? '');
  const m = NOTE_RE.exec(s);
  if (!m) return { fix: s.trim(), note: '' };
  return { fix: s.slice(0, m.index).trim(), note: s.slice(m.index + m[0].length).trim() };
};

/**
 * The item as it is shown: entities decoded, "(not on card)" as empty, the reviewers' note split off the fix.
 * Saved answers keep using the stored item (id, exam) unchanged.
 */
export const shownItem = (item) => {
  const { fix, note } = splitNote(item?.fix);
  const now = decodeEntities(item?.now).trim();
  return {
    ...item,
    exam: decodeEntities(item?.exam),
    issue: decodeEntities(item?.issue),
    old: decodeEntities(item?.old),
    now: NOT_ON_CARD.test(now) ? '' : now,
    fix: decodeEntities(fix),
    note: decodeEntities(note),
  };
};

/** Text in quotes ("…" or “…”) is card wording, so a "?" inside it does not make the fix a question. */
const withoutQuoted = (s) => s.replace(/"[^"]*"|“[^”]*”/g, '');

/**
 * True when the suggested "fix" is a question for the reviewer, not text to put on the card:
 * a "?" anywhere outside quoted card wording, or only a note from Dustin and no fix.
 */
export const isQuestion = (item) => {
  const s = shownItem(item);
  if (!s.fix) return !!s.note;
  return /\?/.test(withoutQuoted(s.fix));
};

/** Words that start instructions for whoever edits the card (not wording schedulers read). */
const EDIT_START = new RegExp('^(?:'
  + ['add', 'remove', 'change', 'update', 'delete', 'replace', 'set', 'confirm', 'restore', 'align', 'merge', 'move',
    'correct', 'fix', 'retire', 'rename', 'mark', 'copy', 'drop', 'combine', 'split', 'reword', 'rewrite',
    'supply', 'regenerate', 'please', 'legacy', 'per legacy', 'all entities', 'all others', 'performing:',
    'only th[a-z]+(?:(?:,| and) th[a-z]+)* (?:\\| )?(?:yes|no)', '(?:sch|cr) (?:follows|th[a-z]+ (?:yes|no))'].join('|')
  + ')(?![a-z])', 'i');
/** Mentions of the old rows the fix came from ("legacy", "row 2994", "per rows …") are notes for the editor. */
const SOURCE_REF = /\blegacy\b|\brows? \d{2,}|\bper rows?\b|\(per \d/i;
/** "THFW note: …", "THD and THFM note: …": describes a note to put on the card. */
const NOTE_FOR = /^[A-Z][A-Za-z/&,\s]{0,40}\bnotes?:/;

/** True when the fix is instructions for an edit (or a short fragment of a much longer card text). */
export const isEditInstruction = (item) => {
  const s = shownItem(item);
  if (!s.fix) return false;
  if (EDIT_START.test(s.fix) || NOTE_FOR.test(s.fix) || SOURCE_REF.test(s.fix)) return true;
  return s.now.length >= 60 && s.fix.length * 2 < s.now.length;
};

/**
 * How the suggested fix is shown, which is what Approve means:
 * 'question' (Approve = the card is already right), 'described' (no fix text: fix the problem described),
 * 'edit' (instructions: we apply the edit to the card), 'replace' (the fix replaces the card text) or
 * 'add' (the fix is added; nothing on the card now).
 */
export const fixKind = (item) => {
  if (isQuestion(item)) return 'question';
  const s = shownItem(item);
  if (!s.fix) return 'described';
  if (isEditInstruction(item)) return 'edit';
  return s.now ? 'replace' : 'add';
};

/** True for tip-sheet items (clinical review): the "old" text comes from a tip sheet, not an old SharePoint row. */
export const isTipSheet = (item) => /^tip-/i.test(String(item?.id || '')) || /\(tip sheet #/i.test(String(item?.exam || ''));

/** What each button does for this item, in plain words. */
export const choiceHelp = (item) => {
  const kind = fixKind(item);
  if (kind === 'question') {
    return {
      approve: 'The new card is right. Leave it as it is.',
      change: 'Type the answer. We will update the card to match it.',
      comment: 'Tell us what to do, in your own words. We work out the edit and show it before anything changes.',
      skip: 'Not sure, or not yours to answer. Nothing changes and it stays open.',
    };
  }
  return {
    approve: kind === 'edit' ? 'Make the suggested edit to the card.'
      : kind === 'described' ? 'Fix the problem described above.' : 'Put the suggested fix on the card.',
    change: 'Type what the card should say instead. We will use your words.',
    comment: 'e.g. "only on the scheduling card". We work out the edit and show it before anything changes.',
    skip: 'Not sure, or leave it for later. Nothing changes on the card.',
  };
};

/**
 * Preview of the card text after a choice.
 * kind: 'replace' (before → after), 'add' (new text, nothing there now), 'edit' (card now + the edit we apply),
 * 'same' (card stays as it is), 'described' (fix is the action described in the issue).
 */
export const previewFor = (item, choice, note = '') => {
  const s = shownItem(item);
  const now = s.now;
  const typed = String(note || '').trim();
  if (choice === 'skip') return { kind: 'same', before: now, after: now, message: 'Nothing changes. The card stays as it is now.' };
  if (choice === 'comment') {
    return {
      kind: 'review', before: now, after: typed,
      message: typed
        ? 'Your comment is read as instructions, not card text. We work out the card edits (which card, what wording) and show them before anything is written.'
        : 'Type your comment below. It is read as instructions, not as the card text.',
    };
  }
  if (choice === 'change') {
    if (!typed) return { kind: 'empty', before: now, after: '', message: 'Type below and the preview updates as you go.' };
    return { kind: now ? 'replace' : 'add', before: now, after: typed, message: 'Your words go on the card.' };
  }
  const kind = fixKind(item);
  if (kind === 'question') return { kind: 'same', before: now, after: now, message: 'Nothing changes. You are saying the card is already right.' };
  if (kind === 'described') return { kind: 'described', before: now, after: '', message: 'The problem described above gets fixed on the card.' };
  if (kind === 'edit') {
    return {
      kind: 'edit', before: now, after: s.fix,
      message: 'Suggested edit (we apply it to the card). These are instructions, not the exact card wording: we make the edit and show the result before anything goes to SharePoint.',
    };
  }
  return { kind, before: now, after: s.fix, message: now ? 'The suggested fix replaces what the card says now.' : 'The suggested fix is added to the card.' };
};
