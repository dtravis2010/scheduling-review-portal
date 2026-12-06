import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildChangesExport, cardPublishStatus, formatManifest } from './changes.js';
import { canonicalHtml, cardHash } from './canonical.js';

test('status: changed, approved, approval void, ready', () => {
  assert.deepEqual(cardPublishStatus('h2', { publishedHash: 'h1', approvedHash: 'h2' }),
    { changed: true, neverPublished: false, approved: true, approvalVoid: false, ready: true });
  // Edited after approval: the approval no longer matches the content.
  const edited = cardPublishStatus('h3', { publishedHash: 'h1', approvedHash: 'h2' });
  assert.equal(edited.approved, false);
  assert.equal(edited.approvalVoid, true);
  assert.equal(edited.ready, false);
  // Published already: nothing to export even though it is approved.
  assert.equal(cardPublishStatus('h2', { publishedHash: 'h2', approvedHash: 'h2' }).ready, false);
  // Never published (new card) counts as changed.
  assert.equal(cardPublishStatus('h1', undefined).changed, true);
  // Hash not computed yet: nothing is claimed.
  assert.equal(cardPublishStatus('', { publishedHash: 'x' }).changed, false);
});

test('Export changes keeps only approved AND changed cards of the page', async () => {
  const html = (t) => `<div style="color&#58;red;">${t}<br /></div>`;
  const procedures = [
    { Procedure: 'CT A_SCH', ModalityId: 1, Entity0Id: 24, Scheduling_x0020_Instructions: html('a2') },
    { Procedure: 'CT B_SCH', ModalityId: 1, Entity0Id: 24, Scheduling_x0020_Instructions: html('b') },
    { Procedure: 'CT C_SCH', ModalityId: 1, Scheduling_x0020_Instructions: html('c2') },
    { Procedure: 'CT D/E_SCH', ModalityId: 1, Scheduling_x0020_Instructions: html('d') },
    { Procedure: 'CT A_CR', ModalityId: 1, Clinical_x0020_Review_x0020_Notes: html('cr') },
  ];
  const hashes = {};
  for (const p of procedures) hashes[p.Procedure.replace(/\//g, '-')] = await cardHash(p.Scheduling_x0020_Instructions || p.Clinical_x0020_Review_x0020_Notes);
  const publishState = {
    'CT A_SCH': { publishedHash: 'old', approvedHash: hashes['CT A_SCH'], approvedBy: 'Elizabeth Flores', approvedAt: '2026-12-08T10:00:00Z' },
    'CT B_SCH': { publishedHash: hashes['CT B_SCH'], approvedHash: hashes['CT B_SCH'] },
    'CT C_SCH': { publishedHash: 'old', approvedHash: 'stale' },
    'CT A_CR': { publishedHash: 'old', approvedHash: hashes['CT A_CR'] },
  };
  const { rows, manifest } = buildChangesExport({ procedures, page: 'SCH', hashes, publishState });
  assert.deepEqual(rows.map((r) => r.Procedure), ['CT A_SCH']);
  assert.deepEqual(Object.keys(rows[0]), ['Entity0Id', 'ModalityId', 'Procedure', 'Scheduling_x0020_Instructions', 'Clinical_x0020_Review_x0020_Notes', 'ContentHash']);
  assert.equal(rows[0].Scheduling_x0020_Instructions, canonicalHtml(html('a2')));
  assert.equal(rows[0].Scheduling_x0020_Instructions, '<div style="color:red">a2<br></div>');
  assert.equal(rows[0].ContentHash, await cardHash(rows[0].Scheduling_x0020_Instructions));
  assert.equal(rows[0].Clinical_x0020_Review_x0020_Notes, '');
  assert.equal(manifest.unchanged, 1);
  assert.deepEqual(manifest.approvalVoid, ['CT C_SCH']);
  assert.deepEqual(manifest.changedNotApproved, ['CT D/E_SCH']);
  const text = formatManifest(manifest, 'Update_SCH_changes_2026-12-08.json');
  assert.match(text, /CT A_SCH — approved by Elizabeth Flores 2026-12-08/);
  assert.match(text, /approval void/);

  const cr = buildChangesExport({ procedures, page: 'CR', hashes, publishState });
  assert.deepEqual(cr.rows.map((r) => r.Procedure), ['CT A_CR']);
  assert.equal(cr.rows[0].Scheduling_x0020_Instructions, canonicalHtml(html('cr')));
});
