// @vitest-environment jsdom
// Extra words in a facility answer ("NO - except weekends") survive every path
// that builds a card again: a save in the editor, the copy to the matching
// card, Rebuild every card and Compare. Once the answer changes, the words come
// off and the person is told.
import { describe, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({}));

const { buildCardHTML, buildCRCardHTML } = await import('./cardBuilder');
const { parseCard, parseCRCard } = await import('./cardParser');
const { readCard } = await import('./cardRead');
const { planSave, buildCard } = await import('./review/card/savePlan');
const { rebuildOne } = await import('./pages/rebuildRun');
const { buildBotPayload } = await import('./botExport');
const { FacilityTable } = await import('./editor/FacilityTable');
const { describeEditorChanges } = await import('./editor/changes');

const LINKS = { THA: { sch: '', cr: '' }, THB: { sch: '', cr: '' }, THD: { sch: '', cr: '' } };
const matrix = (a = {}) => ['THA', 'THB', 'THD'].map((e) => ({ entity: e, performs: a[e] || 'YES', notes: a[`${e}note`] || '' }));
const sch = (a = {}) => buildCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix(a), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] }, LINKS);
const cr = (a = {}) => buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix(a), epicOrderables: [], tipSheets: [], standardCRNotes: '' }, LINKS);
// The stored card says "NO - except weekends" for THB.
const worded = (html, code = 'THB', from = 'NO', to = 'NO - except weekends') =>
  html.replace(new RegExp(`(${code}[\\s\\S]*?<strong>)${from}(</strong>)`), `$1${to}$2`);
const cellOf = (html, code) => html.match(new RegExp(`${code}[\\s\\S]*?<strong>([^<]*)</strong>`))[1];
const rowOf = (page, html, code) => readCard(page, html).entityMatrix.find((r) => r.entity === code);

describe('reading and building a card', () => {
  test('the reader keeps the words next to the answer; a bare answer gets none', () => {
    const html = worded(sch({ THB: 'NO' }));
    expect(rowOf('SCH', html, 'THB')).toEqual({ entity: 'THB', performs: 'NO', notes: '', performsText: 'NO - except weekends' });
    expect(rowOf('SCH', html, 'THA')).toEqual({ entity: 'THA', performs: 'YES', notes: '' });
  });

  test.each([['SCH', sch, parseCard, buildCardHTML], ['CR', cr, parseCRCard, buildCRCardHTML]])(
    '%s card: building again writes the words back', (_p, make, parse, build) => {
      const html = worded(make({ THB: 'NO' }));
      expect(build(parse(html), LINKS)).toBe(html);
    },
  );

  test('a card without extra words builds exactly as before', () => {
    const html = sch({ THB: 'NO', THD: 'OOS' });
    expect(buildCardHTML(parseCard(html), LINKS)).toBe(html);
  });

  test('words that no longer say the answer are left off', () => {
    const row = { ...rowOf('SCH', worded(sch({ THB: 'NO' })), 'THB'), performs: 'YES' };
    const html = buildCardHTML({ ...parseCard(sch()), entityMatrix: matrix().map((r) => (r.entity === 'THB' ? row : r)) }, LINKS);
    expect(cellOf(html, 'THB')).toBe('YES');
  });
});

describe('saving in the editor', () => {
  const stored = () => worded(sch({ THB: 'NO' }));
  const siblingOf = (html) => ({ Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: html });
  const plan = (value, start, sibling) => planSave({
    page: 'SCH', examName: 'CT HEAD', value, start, savedMatrix: start.entityMatrix, baseHtml: stored(), contentHTML: stored(),
    sibling, entityLinks: LINKS,
  });

  test('changing another part of the card keeps the words', () => {
    const start = readCard('SCH', stored());
    const value = { ...start, sharedEntityNotes: ['Bring a list of medicines.'] };
    expect(plan(value, start, null).syncPlan).toBeNull();
    expect(cellOf(buildCard('SCH', value, LINKS), 'THB')).toBe('NO - except weekends');
  });

  test('changing that facility\'s answer drops the words, and the list of changes says so', () => {
    const start = readCard('SCH', stored());
    const value = { ...start, entityMatrix: start.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'YES' } : r)) };
    expect(cellOf(buildCard('SCH', value, LINKS), 'THB')).toBe('YES');
    expect(describeEditorChanges(start, value, 'SCH')).toContainEqual(expect.objectContaining({
      before: 'Not offered (card says “NO - except weekends”)', after: 'Offered',
    }));
    // Changing it back before saving brings the words back.
    const back = { ...value, entityMatrix: value.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'NO' } : r)) };
    expect(cellOf(buildCard('SCH', back, LINKS), 'THB')).toBe('NO - except weekends');
  });

  test('the copy to the matching card keeps that card\'s words for other facilities', () => {
    const start = readCard('SCH', sch());
    const value = { ...start, entityMatrix: start.entityMatrix.map((r) => (r.entity === 'THD' ? { ...r, performs: 'NO' } : r)) };
    const sibling = siblingOf(worded(cr({ THB: 'NO' })));
    const { syncPlan, question } = plan(value, start, sibling);
    expect(syncPlan.updated).toEqual(['THD']);
    expect(syncPlan.wordsDropped).toEqual([]);
    const sibHtml = buildCard('CR', { ...syncPlan.sibParsed, entityMatrix: syncPlan.matrix }, LINKS);
    expect(cellOf(sibHtml, 'THB')).toBe('NO - except weekends');
    expect(cellOf(sibHtml, 'THD')).toBe('NO');
    expect(question.details.join('\n')).not.toMatch(/except weekends/);
  });

  test('a changed answer copied over the matching card\'s words drops them, and the question says so', () => {
    const start = readCard('SCH', sch({ THB: 'NO' }));
    const value = { ...start, entityMatrix: start.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'YES' } : r)) };
    const { syncPlan, question } = plan(value, start, siblingOf(worded(cr({ THB: 'NO' }))));
    expect(syncPlan.wordsDropped).toEqual([{ entity: 'THB', words: 'NO - except weekends' }]);
    const sibHtml = buildCard('CR', { ...syncPlan.sibParsed, entityMatrix: syncPlan.matrix }, LINKS);
    expect(cellOf(sibHtml, 'THB')).toBe('YES');
    expect(question.details.join('\n')).toMatch(/On the clinical review card, .*THB.* says “NO - except weekends”\. Those words go with the old answer/);
  });
});

describe('Rebuild every card', () => {
  test.each([['SCH', 'CT HEAD_SCH', 'Scheduling_x0020_Instructions', sch], ['CR', 'CT HEAD_CR', 'Clinical_x0020_Review_x0020_Notes', cr]])(
    '%s card with extra words is left as it is', (_p, id, field, make) => {
      const html = worded(make({ THB: 'NO' }));
      expect(rebuildOne({ id, data: { [field]: html } }, LINKS)).toEqual({ result: 'same' });
    },
  );

  test('a new facility is still added, and the words stay', () => {
    const html = worded(sch({ THB: 'NO' }));
    const out = rebuildOne({ id: 'CT HEAD_SCH', data: { Scheduling_x0020_Instructions: html } }, { ...LINKS, THC: { sch: '', cr: '' } });
    expect(out.result).toBe('changed');
    expect(cellOf(out.newHTML, 'THB')).toBe('NO - except weekends');
    expect(rowOf('SCH', out.newHTML, 'THC')).toMatchObject({ performs: 'YES' });
  });
});

describe('Find an exam and Export for bot read the same answer', () => {
  test('the bot rows are the same whether or not the answer has extra words', () => {
    const payload = (schHtml) => buildBotPayload({
      dbProcedures: [
        { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: schHtml },
        { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: cr({ THB: 'NO' }) },
      ],
      oosProcedures: [],
    });
    const strip = (p) => JSON.stringify(p, (k, v) => (k === 'LastVerified' ? undefined : v));
    expect(payload(sch({ THB: 'NO' })).rows).toHaveLength(1);
    expect(strip(payload(worded(sch({ THB: 'NO' }))))).toBe(strip(payload(sch({ THB: 'NO' }))));
  });
});

describe('the editor shows the words', () => {
  const Harness = ({ start }) => {
    const [value, setValue] = useState(start);
    return <FacilityTable rows={value.entityMatrix} baseline={start} entityLinks={LINKS} edit={setValue} offerUndo={() => {}} />;
  };

  test('kept while the answer stays, and a warning once it changes', async () => {
    render(<Harness start={readCard('SCH', worded(sch({ THB: 'NO' })))} />);
    expect(screen.getByText(/shows this answer as “NO - except weekends”\. Those words stay when you save\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /THB.*: Offered$/ }));
    expect(screen.queryByText(/Those words stay when you save/)).toBeNull();
    expect(screen.getByText(/showed “NO - except weekends”\. Those words go with the old answer, so they come off when you save\./)).toBeInTheDocument();
  });
});
