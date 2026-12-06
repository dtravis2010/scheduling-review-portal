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

/** Records for "approve all remaining" in a group (only unanswered items). */
export const approveRemaining = ({ group, items, decisions, by, at }) =>
  items
    .filter((i) => !decisions[i.id])
    .map((item) => decisionRecord({ item, group, choice: 'approve', note: '', by, at }));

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
