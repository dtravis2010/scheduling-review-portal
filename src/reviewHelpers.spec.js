import { describe, expect, test } from 'vitest';
import {
  deleteConfirmText, discardConfirmText, matchesPublishFilter, matrixMismatches, mismatchLines, plainError,
  sameEditorState, saveConfirmText,
} from './reviewHelpers';

const m = (...rows) => rows.map(([entity, performs]) => ({ entity, performs, notes: '' }));

describe('nothing-changed check for the card editor', () => {
  test('same content is equal, any change is not', () => {
    const a = { procedureName: 'CT HEAD', entityMatrix: m(['THA', 'YES']) };
    expect(sameEditorState(a, structuredClone(a))).toBe(true);
    expect(sameEditorState(a, { ...a, entityMatrix: m(['THA', 'NO']) })).toBe(false);
    expect(sameEditorState(a, null)).toBe(false);
  });
});

describe('SCH vs CR disagreement', () => {
  test('lists entities whose answers differ; entities on one card only are ignored', () => {
    const sch = m(['THA', 'YES'], ['TH SW', 'yes'], ['THC', 'NO'], ['THX', 'YES']);
    const cr = m(['THA', 'YES'], ['THSW', 'NO'], ['THC', 'OOS']);
    const out = matrixMismatches(sch, cr);
    expect(out).toEqual([
      { entity: 'TH SW', sch: 'YES', cr: 'NO' },
      { entity: 'THC', sch: 'NO', cr: 'OOS' },
    ]);
    expect(mismatchLines(out)).toEqual([
      'TH SW: Scheduling says Offered, Clinical review says Not offered',
      'Cleburne (THC): Scheduling says Not offered, Clinical review says Out of scope',
    ]);
    expect(mismatchLines(undefined)).toEqual([]);
  });

  test('no disagreement, or missing matrices', () => {
    expect(matrixMismatches(m(['THA', 'YES']), m(['THA', 'YES']))).toEqual([]);
    expect(matrixMismatches(undefined, undefined)).toEqual([]);
  });
});

describe('publish-state filter', () => {
  const changedUnapproved = { publishedHash: 'h1' };
  const ready = { publishedHash: 'h1', approvedHash: 'h2' };
  const voided = { publishedHash: 'h1', approvedHash: 'h0' };
  const published = { publishedHash: 'h2' };
  test.each([
    ['all', changedUnapproved, true],
    ['needsApproval', changedUnapproved, true],
    ['needsApproval', ready, false],
    ['needsApproval', voided, true],
    ['approvalVoid', voided, true],
    ['approvalVoid', ready, false],
    ['ready', ready, true],
    ['ready', changedUnapproved, false],
    ['published', published, true],
    ['published', ready, false],
  ])('%s with %o → %s', (filter, state, expected) => {
    expect(matchesPublishFilter(filter, 'h2', state)).toBe(expected);
  });

  test('a card whose hash is still being calculated only shows under "all"', () => {
    expect(matchesPublishFilter('all', undefined, {})).toBe(true);
    expect(matchesPublishFilter('needsApproval', undefined, {})).toBe(false);
  });
});

describe('save confirmation', () => {
  const ask = (a) => saveConfirmText({ examName: 'CT HEAD', page: 'SCH', ...a });

  test('nothing beyond this unapproved card: no question, even with changes to list', () => {
    expect(ask({})).toBeNull();
    expect(ask({ changes: [{ label: 'STAT', before: '', after: 'x' }] })).toBeNull();
  });

  test('approved card: says who approved it and that the approval ends', () => {
    const q = ask({ thisApproval: { approvedBy: 'Elizabeth Flores', approvedAt: '2026-12-01T15:00:00Z' } });
    expect(q.title).toBe('Save the scheduling card for CT HEAD?');
    expect(q.details).toHaveLength(1);
    expect(q.details[0]).toContain('approved to send by Elizabeth Flores on 12/1/2026');
    expect(q.details[0]).toContain('approval will no longer apply');
    expect(q).toMatchObject({ confirmLabel: 'Save card', tone: 'default' });
  });

  test('an answer copied to an approved matching card names the facilities and the approval', () => {
    const q = ask({ siblingUpdated: ['THA', 'THB'], siblingApproval: { approvedBy: 'Priscilla Adjamine' } });
    expect(q.details).toEqual([
      'The same answer is copied to the clinical review card for Allen (THA), Burleson (THB).',
      'The clinical review card was approved to send by Priscilla Adjamine. That approval will no longer apply.',
    ]);
    expect(q.confirmLabel).toBe('Save both cards');
  });

  test("the matching card's approval is only mentioned when that card is touched", () => {
    const q = ask({ siblingApproval: { approvedBy: 'Jenna' }, storedChanged: true });
    expect(q.details).toEqual([expect.stringContaining('Someone else saved this card')]);
    expect(q).toMatchObject({ confirmLabel: 'Replace their version', tone: 'danger' });
  });

  test('out of scope lists both effects', () => {
    const q = ask({ page: 'CR', oosOverwritesSibling: true, oosMarksDone: true });
    expect(q.title).toBe('Save the clinical review card for CT HEAD?');
    expect(q.details).toEqual([
      'The scheduling card also becomes out of scope for every facility.',
      'Both cards will be marked Review done.',
    ]);
    expect(q.tone).toBe('danger');
  });

  test('a different out-of-scope reason on the matching card is quoted, or just mentioned when blank', () => {
    expect(ask({ oosOverwritesSibling: true, oosReasonReplaced: 'Old' }).details[0]).toContain('already out of scope with a different reason ("Old")');
    expect(ask({ oosOverwritesSibling: true, oosReasonReplaced: '' }).details[0]).toContain('with a different reason. It will get');
  });

  test('the edits follow the consequences, shortened and capped', () => {
    const changes = Array.from({ length: 10 }, (_, i) => ({ label: `Field ${i}`, before: '', after: 'y'.repeat(200) }));
    const { details } = ask({ siblingUpdated: ['THA'], changes });
    expect(details).toHaveLength(10);
    expect(details[1]).toBe(`Your change: Field 0, from blank to ${'y'.repeat(77)}…`);
    expect(details.at(-1)).toBe('…and 2 more changes');
  });

  test('filled-in facility answers get their own question, with the other consequences in it', () => {
    const filledIn = { offered: 18, notOffered: 1, outOfScope: 1, wasOutOfScope: false };
    const plain = ask({ filledIn });
    expect(plain).toMatchObject({ title: 'Save these facility answers?', confirmLabel: 'Save these answers', cancelLabel: 'Go back and check', details: [] });
    expect(plain.body).toBe('This card had no facility table, so the editor started every facility as Offered. Saving stores: Offered at 18, Not offered at 1, Out of scope at 1.');
    expect(ask({ filledIn, storedChanged: true })).toMatchObject({ tone: 'danger', details: [expect.stringContaining('Someone else saved')] });
  });

  test('answers that are not copied are mentioned, but are no reason to ask', () => {
    expect(ask({ notCopied: ['THA'] })).toBeNull();
    expect(ask({ notCopied: ['THA'], storedChanged: true }).details[1]).toContain('Not copied to the clinical review card, which has no facility table: Allen (THA).');
  });

  test('discard names the card and what is lost', () => {
    const q = discardConfirmText('CT HEAD', 'CR', [{ label: 'Notes', before: 'a', after: 'b' }]);
    expect(q).toMatchObject({ title: 'Discard your changes to the clinical review card for CT HEAD?', confirmLabel: 'Discard changes', tone: 'danger' });
    expect(q.details).toEqual(['Your change: Notes, from a to b']);
  });
});

describe('plain-language messages', () => {
  test('Firestore error codes', () => {
    expect(plainError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' })).toMatch(/don't have permission/);
    expect(plainError({ code: 'unavailable' })).toMatch(/No connection/);
    expect(plainError(new Error('boom'))).toBe('Something went wrong. Try again; if it keeps happening, tell the portal owner. (Details: boom)');
  });

  test('delete wording: History can restore, SharePoint and the matching card are kept', () => {
    const q = deleteConfirmText('CT HEAD', 'SCH', { keepsSibling: true });
    expect(q).toMatchObject({ title: 'Delete the scheduling card for CT HEAD?', confirmLabel: 'Delete scheduling card', tone: 'danger' });
    expect(q.body).toContain('History');
    const text = q.details.join(' ');
    expect(text).toContain('Kept: the row in the SharePoint list');
    expect(text).toContain('Kept: the clinical review card');
    expect(text).not.toMatch(/cannot be undone/i);
    expect(deleteConfirmText('CT HEAD', 'SCH').details.join(' ')).not.toContain('clinical review card');
  });
});
