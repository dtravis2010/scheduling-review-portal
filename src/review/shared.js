// src/review/shared.js — small constants shared by the Edit / Review page
// (src/App.jsx) and the pieces under src/review/.

// Exam types in plain words, by stored ModalityId.
export const MODALITY_MAP = {
  1: 'CT and nuclear medicine',
  2: 'MRI',
  3: 'GI and fluoroscopy',
  4: 'Vascular ultrasound',
  5: 'General ultrasound',
};

// The facility list feeds every card save (the builder takes its facilities and
// links from it). Saving before it has loaded would strip every facility link
// from the card, so saves wait for it.
export const LINKS_NOT_READY_MSG = 'The facility list hasn\u2019t loaded yet, so this card can\u2019t be saved: saving now would remove its facility links. Wait a moment and try again, or reload the page.';

// The reason an out-of-scope banner shows: a blank reason shows the card
// builder's default text, so blank and the default count as the same reason.
export const DEFAULT_OOS_REASON = 'This procedure is Out of Scope for all entities. Transfer to entities.';
export const shownOosReason = (reason) => (reason || '').trim() || DEFAULT_OOS_REASON;
