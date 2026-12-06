import { describe, expect, test } from 'vitest';
import {
  deleteConfirmText, matchesPublishFilter, matrixMismatches, mismatchSummary, plainError,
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
    expect(mismatchSummary(out)).toBe('TH SW: Scheduling YES, Clinical Review NO\nTHC: Scheduling NO, Clinical Review OOS');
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
  test('nothing beyond this unapproved card: no confirm', () => {
    expect(saveConfirmText({ cardName: 'CT HEAD_SCH' })).toBeNull();
  });

  test('approved card: says the approval is voided', () => {
    const text = saveConfirmText({
      cardName: 'CT HEAD_SCH',
      thisApproval: { approvedBy: 'Elizabeth Flores', approvedAt: '2026-12-01T15:00:00Z' },
    });
    expect(text).toContain('CT HEAD_SCH was approved for publish by Elizabeth Flores on 12/1/2026');
    expect(text).toContain('voids that approval');
  });

  test('Performs change reaching an approved sibling names the entities and the approval', () => {
    const text = saveConfirmText({
      cardName: 'CT HEAD_SCH', siblingName: 'CT HEAD_CR', siblingPage: 'CR',
      siblingUpdated: ['THA', 'THSW'],
      siblingApproval: { approvedBy: 'Priscilla Adjamine' },
    });
    expect(text).toContain('YES / NO / OOS for THA, THSW on the Clinical Review card (CT HEAD_CR)');
    expect(text).toContain('CT HEAD_CR was approved by Priscilla Adjamine; that approval will be voided.');
  });

  test('sibling approval is only mentioned when the sibling is touched', () => {
    const text = saveConfirmText({
      cardName: 'CT HEAD_SCH', siblingName: 'CT HEAD_CR', siblingApproval: { approvedBy: 'Jenna' },
      storedChanged: true,
    });
    expect(text).toContain('Someone else saved CT HEAD_SCH');
    expect(text).not.toContain('Jenna');
  });

  test('out of scope lists both effects', () => {
    const text = saveConfirmText({
      cardName: 'CT HEAD_CR', siblingName: 'CT HEAD_SCH', siblingPage: 'SCH',
      oosOverwritesSibling: true, oosMarksDone: true,
    });
    expect(text).toContain('Out of scope is also set on the Scheduling card (CT HEAD_SCH).');
    expect(text).toContain('Both cards will be marked "Review done".');
  });
});

describe('plain-language messages', () => {
  test('Firestore error codes', () => {
    expect(plainError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' })).toMatch(/don't have permission/);
    expect(plainError({ code: 'unavailable' })).toMatch(/No connection/);
    expect(plainError(new Error('boom'))).toBe('Something went wrong. Try again; if it keeps happening, tell the portal owner. (Details: boom)');
  });

  test('delete wording: History can restore, SharePoint is not changed', () => {
    const text = deleteConfirmText('CT HEAD_SCH');
    expect(text).toContain('Delete CT HEAD_SCH from the portal?');
    expect(text).toContain('SharePoint list is NOT removed');
    expect(text).toContain('History');
    expect(text).not.toMatch(/cannot be undone/i);
  });
});
