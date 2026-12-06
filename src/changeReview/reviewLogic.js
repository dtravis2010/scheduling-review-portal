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

/** { answered, total, approve, change, skip } for a list of items. */
export const progress = (items, decisions) => {
  const out = { answered: 0, total: items.length, approve: 0, change: 0, comment: 0, skip: 0 };
  for (const i of items) {
    const d = decisions[i.id];
    if (d && CHOICES.includes(d.choice)) {
      out.answered++;
      out[d.choice]++;
    }
  }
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

/** True when the suggested "fix" is a question for the reviewer, not text to put on the card. */
export const isQuestion = (item) => /\?\s*$/.test(String(item?.fix || '').trim());

/** What each button does for this item, in plain words. */
export const choiceHelp = (item) => (isQuestion(item)
  ? {
    approve: 'The new card is right. Leave it as it is.',
    change: 'Type the answer. We will update the card to match it.',
    comment: 'Tell us what to do, in your own words. We work out the edit and show it before anything changes.',
    skip: 'Not sure, or not yours to answer. Nothing changes and it stays open.',
  }
  : {
    approve: item?.fix ? 'Put the suggested fix on the card.' : 'Fix the problem described above.',
    change: 'Type what the card should say instead. We will use your words.',
    comment: 'e.g. "only on the scheduling card". We work out the edit and show it before anything changes.',
    skip: 'Not sure, or leave it for later. Nothing changes on the card.',
  });

/**
 * Preview of the card text after a choice.
 * kind: 'replace' (before → after), 'add' (new text, nothing there now),
 * 'same' (card stays as it is), 'described' (fix is the action described in the issue).
 */
export const previewFor = (item, choice, note = '') => {
  const now = String(item?.now || '').trim();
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
  if (isQuestion(item)) return { kind: 'same', before: now, after: now, message: 'Nothing changes. You are saying the card is already right.' };
  if (!item?.fix) return { kind: 'described', before: now, after: '', message: 'The problem described above gets fixed on the card.' };
  return { kind: now ? 'replace' : 'add', before: now, after: String(item.fix).trim(), message: now ? 'The suggested fix replaces what the card says now.' : 'The suggested fix is added to the card.' };
};
