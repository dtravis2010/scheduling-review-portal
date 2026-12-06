// botHash.js — content hash of one "THR Scheduling Knowledge" (bot list) row.
//
// Same idea as cardHash for the scheduler cards: a row is "changed" when the hash
// of what the portal would send differs from the hash of what the list holds.
// LastVerified and SourceDocument carry the export date, so they are left out —
// otherwise every row would look changed every day. The same function hashes a
// row from the portal (buildBotPayload rows / payload bodies) and an item read
// back from the list, so list-side representations are normalised here.

import { sha256Hex } from './canonical.js';

export const BOT_HASH_FIELDS = [
  'Title', 'RecordType', 'Modality', 'Aliases', 'OfferedAt', 'EntityExceptions',
  'SchedulingInstructions', 'ClinicalReviewNotes', 'Answer', 'Contrast', 'Audience',
  'Priority', 'Status', 'MatchKey', 'ReviewNote',
];

const norm = (v) => {
  if (v === null || v === undefined) return '';
  // SharePoint REST returns multi-choice values as { results: [...] } (verbose) or an array.
  if (v && typeof v === 'object' && Array.isArray(v.results)) v = v.results;
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean).sort().join('|');
  return String(v).replace(/\r\n?/g, '\n').trim();
};

/** The normalised field values the bot hash covers, in a fixed order. */
export const botHashInput = (row) => JSON.stringify(BOT_HASH_FIELDS.map((f) => norm(row?.[f])));

/** SHA-256 hex of a bot row's content (export-date fields excluded). */
export const botRowHash = (row) => sha256Hex(botHashInput(row));

/** Firestore doc id for a RowKey in `botPublishState` (RowKeys are A–Z, 0–9 and dashes). */
export const botStateId = (rowKey) => String(rowKey || '').replace(/\//g, '-');

/**
 * Changed-only bot export: keep the payload entries whose row hash differs from
 * botPublishState[RowKey].publishedHash (or that were never published). Row
 * shape is untouched; `rows` and `payload` are buildBotPayload's, same order.
 */
export const changedBotPayload = async ({ rows, payload, botPublishState }) => {
  const keep = [];
  let unchanged = 0;
  for (let i = 0; i < rows.length; i++) {
    const hash = await botRowHash(rows[i]);
    if (botPublishState?.[botStateId(rows[i].RowKey)]?.publishedHash === hash) unchanged++;
    else keep.push(payload[i]);
  }
  return { payload: keep, unchanged };
};
