import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseOfRow, buildFindings, buildSummary, indexCards, plainReviewNote, rowLink } from './findings.js';

const exam = (title, base, extra = {}) => ({
  Title: title, RecordType: 'Exam', OfferedAt: ['THA'], Status: 'Active', ReviewNote: '', MatchKey: `|${title}|`,
  RowKey: `EXAM-${title}`, SourceDocument: `Portal cards ${base}_SCH / ${base}_CR (exported 2026-12-30)`, ...extra,
});
const listEntry = (title) => ({
  Title: title, RecordType: 'Out of scope', Status: 'Active', RowKey: `OOS-${title}`, MatchKey: `|${title}|`,
  SourceDocument: 'Portal Out of Scope list (exported 2026-12-30)',
});
const builtOf = (rows, stats = {}) => ({
  rows,
  stats: {
    exams: rows.filter((r) => r.RecordType === 'Exam').length,
    outOfScope: rows.filter((r) => r.RecordType !== 'Exam').length,
    needsReview: rows.filter((r) => r.Status === 'Needs review').length,
    skipped: [], merges: [], separated: [], ...stats,
  },
});
const cards = indexCards([
  { Procedure: 'CT HEAD_SCH' }, { Procedure: 'CT HEAD_CR' }, { Procedure: 'CT ABD/PLV_SCH' }, { Procedure: 'ONLY: CR_CR' }, {}, { Procedure: 'LOOSE' },
]);

test('cards are found by export name and keep their real name', () => {
  assert.deepEqual([...cards.keys()], ['CT HEAD', 'CT ABD-PLV', 'ONLY: CR']);
  assert.equal(cards.get('CT ABD-PLV').name, 'CT ABD/PLV');
});

test('a row links to its card editor, an out of scope entry to the list', () => {
  assert.equal(rowLink(exam('X', 'CT ABD-PLV'), cards), '#review/scheduling/CT%20ABD%2FPLV/edit');
  assert.equal(rowLink(listEntry('PET CT'), cards), '#review/out-of-scope');
  assert.equal(baseOfRow({ SourceDocument: 'Portal card CT HEAD (OOS banner, exported 2026-12-30)' }), 'CT HEAD');
  assert.equal(baseOfRow(exam('X', 'CT HEAD', { SourceDocument: 'Portal cards CT HEAD_SCH / CT HEAD_CR (exported 2026-12-30); also B_SCH / B_CR' })), 'CT HEAD');
});

test('summary: counts from the export; the rare lines only when they happened', () => {
  const rows = [exam('CT HEAD', 'CT HEAD'), listEntry('PET CT')];
  assert.deepEqual(buildSummary(builtOf(rows), cards).map((l) => [l.id, l.count]), [['exams', 1], ['outOfScope', 1], ['needsReview', 0]]);
  const all = buildSummary(builtOf(rows, { merges: ['CT ABD-PLV -> CT HEAD'], separated: ['CT HEAD -> CT HEAD'], skipped: ['ONLY: CR: no SCH card'] }), cards);
  assert.deepEqual(all.slice(3).map((l) => [l.id, l.count]), [['skipped', 1], ['merges', 1], ['separated', 1]]);
  assert.equal(all[4].items[0].name, 'CT ABD/PLV');
});

test('nothing to flag gives no findings', () => {
  assert.deepEqual(buildFindings(builtOf([exam('CT HEAD', 'CT HEAD'), listEntry('PET CT')]), cards), []);
});

test('left-out cards say why, and a name with a colon is read whole', () => {
  const built = builtOf([listEntry('PET CT')], { skipped: ['ONLY: CR: no SCH card', 'PET CT: OOS duplicate of an exam row', 'CT HEAD: boom'] });
  const [skipped] = buildFindings(built, cards);
  assert.equal(skipped.title, '3 items are left out of the file');
  assert.deepEqual(skipped.items.map((i) => [i.name, i.href]), [
    ['ONLY: CR', '#review/clinical-review/ONLY%3A%20CR/edit'],
    ['PET CT', '#review/out-of-scope'],
    ['CT HEAD', '#review/scheduling/CT%20HEAD/edit'],
  ]);
  assert.match(skipped.items[0].note, /no scheduling card/);
  assert.match(skipped.items[2].note, /could not be read \(boom\)/);
});

test('each finding comes from the rows', () => {
  const rows = [
    exam('A', 'CT HEAD', { Status: 'Needs review', ReviewNote: 'unknown entity code "ZZZ"' }),
    exam('B', 'CT HEAD', { OfferedAt: [] }),
    exam('PET CT', 'CT HEAD'),
    exam('D', 'CT HEAD', { ReviewNote: 'THA note > 200 chars; THF note > 200 chars' }),
    exam('E', 'CT HEAD', { MatchKey: '' }),
    listEntry('PET CT'),
  ];
  const found = Object.fromEntries(buildFindings(builtOf(rows), cards).map((f) => [f.id, f.items.map((i) => i.name)]));
  assert.deepEqual(found, { needsReview: ['A'], nowhere: ['B'], both: ['PET CT'], longNotes: ['D'], noMatchNames: ['E'] });
});

test('cards with no facility table are named, except out of scope rows', () => {
  const marked = indexCards([{ Procedure: 'CT HEAD_SCH' }, { Procedure: 'CT ABD/PLV_SCH' }], new Set(['CT ABD-PLV']));
  const rows = [exam('CT HEAD', 'CT HEAD'), exam('CT ABD/PLV', 'CT ABD-PLV'), listEntry('PET CT'),
    { ...listEntry('X'), SourceDocument: 'Portal card CT ABD-PLV (OOS banner, exported 2026-12-30)' }];
  const [finding, ...others] = buildFindings(builtOf(rows), marked);
  assert.deepEqual(others, []);
  assert.equal(finding.title, '1 exam has no facility table on the card');
  assert.match(finding.meaning, /offered at every facility/);
  assert.deepEqual(finding.items.map((i) => [i.name, i.href]), [['CT ABD/PLV', '#review/scheduling/CT%20ABD%2FPLV/edit']]);
});

test('a file with nothing from the out of scope list says so', () => {
  assert.deepEqual(buildFindings(builtOf([exam('CT HEAD', 'CT HEAD')]), cards).map((f) => f.id), ['noOutOfScopeList']);
});

test('review notes are put in plain words', () => {
  assert.equal(plainReviewNote('unknown entity code "ZZZ"; no entity offers it and no exception lines; THA note > 200 chars'),
    'The card lists a facility the export doesn\'t recognise: "ZZZ". No facility offers it and the card has no facility notes.');
  assert.equal(plainReviewNote(undefined), '');
});
