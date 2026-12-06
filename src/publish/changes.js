// changes.js — which cards go into "Export changes", and the per-card status
// badges. Pure functions over plain data so they are unit-tested without
// Firestore.
//
// Per-card publish state (Firestore `publishState/{procedure doc id}`):
//   publishedHash  cardHash of what SharePoint holds (seeded from the list backup,
//                  then set by scripts/verifyPublished.mjs after each flow run)
//   approvedHash   cardHash the approver signed off on
//   approvedBy     free-text approver name (the live portal has no sign-in)
//   approvedAt     ISO time of the approval
// An edit changes the card's hash, so an older approval no longer matches and
// is void without anyone clearing it.

import { canonicalHtml, portalCardHtml } from './canonical.js';
import { toDocId } from '../docIds.js';

export const APPROVER_SUGGESTIONS = {
  SCH: ['Elizabeth Flores'],
  CR: ['Priscilla Adjamine', 'Jenna Walters-Child'],
};

/**
 * Status of one card.
 * changed       current hash differs from what was last published (or never published)
 * approved      the approval covers exactly the current content
 * approvalVoid  there is an approval, but for different content (edited since)
 * ready         approved AND changed — goes into "Export changes"
 */
export const cardPublishStatus = (currentHash, state) => {
  const s = state || {};
  const known = !!currentHash;
  const changed = known && s.publishedHash !== currentHash;
  const approved = known && !!s.approvedHash && s.approvedHash === currentHash;
  const approvalVoid = known && !!s.approvedHash && s.approvedHash !== currentHash;
  return {
    changed,
    neverPublished: !s.publishedHash,
    approved,
    approvalVoid,
    ready: changed && approved,
  };
};

/**
 * Build the "Export changes" rows for one page (SCH or CR).
 * @param {object} args
 * @param {Array} args.procedures  procedure docs (Firestore `procedures`)
 * @param {'SCH'|'CR'} args.page
 * @param {Record<string,string>} args.hashes       doc id → current cardHash
 * @param {Record<string,object>} args.publishState doc id → publish state
 * @returns {{ rows: Array, manifest: object }}
 */
export const buildChangesExport = ({ procedures, page, hashes, publishState }) => {
  const suffix = `_${page}`;
  const manifest = { page, exported: [], changedNotApproved: [], approvalVoid: [], unchanged: 0, missingHash: [] };
  const rows = [];
  const cards = (procedures || [])
    .filter((p) => p?.Procedure && p.Procedure.endsWith(suffix))
    .sort((a, b) => a.Procedure.localeCompare(b.Procedure));
  for (const p of cards) {
    const id = toDocId(p.Procedure);
    const hash = hashes?.[id];
    if (!hash) { manifest.missingHash.push(p.Procedure); continue; }
    const state = publishState?.[id] || {};
    const st = cardPublishStatus(hash, state);
    if (!st.changed) { manifest.unchanged++; continue; }
    if (!st.approved) {
      (st.approvalVoid ? manifest.approvalVoid : manifest.changedNotApproved).push(p.Procedure);
      continue;
    }
    rows.push({
      Entity0Id: p.Entity0Id ?? 24,
      ModalityId: p.ModalityId,
      Procedure: p.Procedure,
      // Stored HTML in SharePoint-canonical form — no rebuild, so what is sent is
      // exactly what was approved (canonicalHtml is idempotent, so its hash is
      // the card's hash).
      Scheduling_x0020_Instructions: canonicalHtml(portalCardHtml(p)),
      Clinical_x0020_Review_x0020_Notes: '',
      ContentHash: hash,
    });
    manifest.exported.push({
      procedure: p.Procedure,
      approvedBy: state.approvedBy || '',
      approvedAt: state.approvedAt || '',
      firstPublish: !state.publishedHash,
      hash: hash.slice(0, 12),
    });
  }
  return { rows, manifest };
};

/** Human-readable manifest for the alert after "Export changes". */
export const formatManifest = (manifest, fileName) => {
  const list = (items, max = 15) =>
    items.slice(0, max).map((x) => `  • ${x}`).join('\n') + (items.length > max ? `\n  …and ${items.length - max} more` : '');
  const parts = [];
  if (fileName) parts.push(`File: ${fileName}`);
  parts.push(`${manifest.exported.length} card${manifest.exported.length === 1 ? '' : 's'} approved and changed (exported):`);
  if (manifest.exported.length) {
    parts.push(list(manifest.exported.map((e) =>
      `${e.procedure} — approved by ${e.approvedBy || '?'}${e.approvedAt ? ` ${e.approvedAt.slice(0, 10)}` : ''}${e.firstPublish ? ' (new to the list)' : ''}`)));
  }
  if (manifest.changedNotApproved.length) parts.push(`\nChanged but NOT approved (not exported): ${manifest.changedNotApproved.length}\n${list(manifest.changedNotApproved, 8)}`);
  if (manifest.approvalVoid.length) parts.push(`\nEdited after approval — approval void (not exported): ${manifest.approvalVoid.length}\n${list(manifest.approvalVoid, 8)}`);
  if (manifest.staleLinks?.length) parts.push(`\nEntity links out of date on ${manifest.staleLinks.length} exported card(s) — run "Regenerate All Cards" and re-approve if the links matter:\n${list(manifest.staleLinks, 8)}`);
  if (manifest.missingHash.length) parts.push(`\nNo hash yet (try again in a moment): ${manifest.missingHash.length}`);
  parts.push(`\nUnchanged since publish: ${manifest.unchanged}`);
  return parts.join('\n');
};
