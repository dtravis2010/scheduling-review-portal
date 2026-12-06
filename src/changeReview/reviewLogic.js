// reviewLogic.js — pure helpers for the Change review page (#change-review).
// A reviewer goes through groups of suggested card fixes one item at a time and
// answers Approve / Change / Skip. Answers are stored per item in Firestore
// (reviewDecisions/{itemId}); a group "approve all remaining" just writes an
// Approve for every item still unanswered, so every answer is explicit.

export const CHOICES = ['approve', 'change', 'skip'];

export const CHOICE_LABEL = { approve: 'Approve', change: 'Change', skip: 'Skip' };

export const PRIORITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

/** Items of a group, optionally only High priority. */
export const visibleItems = (group, highOnly = false) =>
  (group?.items || []).filter((i) => !highOnly || i.priority === 'high');

/** { answered, total, approve, change, skip } for a list of items. */
export const progress = (items, decisions) => {
  const out = { answered: 0, total: items.length, approve: 0, change: 0, skip: 0 };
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
  if (!CHOICES.includes(choice)) return 'Pick Approve, Change or Skip.';
  if (!String(by || '').trim()) return 'Type your name first (top of the page).';
  if (choice === 'change' && !String(note || '').trim()) return 'Say what it should say instead.';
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
