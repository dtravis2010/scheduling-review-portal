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
const { planSettle } = await import('./review/compare/settle');
const { dropStaleWording, staleWordingEntities } = await import('./performsText');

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
    expect(rowOf('SCH', html, 'THB')).toEqual({ entity: 'THB', performs: 'NO', notes: '', performsText: 'NO - except weekends', wordsFor: 'NO' });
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

describe('review fixes', () => {
  const groupOf = (schHtml, crHtml) => ({
    baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
    schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: schHtml },
    crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: crHtml },
  });

  test('a line break inside the answer reads as a space', () => {
    const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'NO - except<br>weekends');
    expect(rowOf('SCH', html, 'THB').performsText).toBe('NO - except weekends');
    expect(cellOf(buildCardHTML(parseCard(html), LINKS), 'THB')).toBe('NO - except weekends');
  });

  test('a link inside the answer is kept', () => {
    const link = '<a href="https&#58;//example.org/hours">except weekends</a>';
    const html = sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, `$1NO - ${link}$2`);
    const row = rowOf('SCH', html, 'THB');
    expect(row).toMatchObject({ performs: 'NO', performsText: 'NO - [except weekends](https://example.org/hours)' });
    const rebuilt = buildCardHTML(parseCard(html), LINKS);
    expect(rebuilt).toMatch(/THB[\s\S]*?<strong>NO - <a href="https&#58;\/\/example\.org\/hours"[^>]*>except weekends<\/a><\/strong>/);
  });

  test('Compare: settling another facility is blocked when it would lose a line break in an answer', () => {
    const g = groupOf(sch({ THD: 'NO' }), worded(cr({ THB: 'NO' }), 'THB', 'NO', 'NO - except<br>weekends'));
    const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
    expect(plan.writes).toEqual([]);
    expect(plan.blocked[0].reason).toMatch(/other facility rows/);
  });

  test('Compare: settling another facility keeps a link in an answer', () => {
    const link = '<a href="https&#58;//example.org/hours" target="_blank" rel="noopener" style="color&#58;#0077c8;text-decoration&#58;underline">except weekends</a>';
    const g = groupOf(sch({ THD: 'NO' }), cr({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, `$1NO - ${link}$2`));
    const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
    expect(plan.blocked).toEqual([]);
    expect(plan.writes[0].html).toContain(`NO - ${link}`);
  });
});

describe('after a save, dropped words stay dropped', () => {
  test('words for a changed answer are forgotten; kept ones stay', () => {
    const start = readCard('SCH', worded(worded(sch({ THB: 'NO', THD: 'NO' })), 'THD', 'NO', 'NO - mornings'));
    const saved = { ...start, entityMatrix: start.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'YES' } : r)) };
    expect([...staleWordingEntities(saved)]).toEqual(['THB']);
    const after = dropStaleWording(saved);
    expect(after.entityMatrix.find((r) => r.entity === 'THB').performsText).toBeUndefined();
    expect(after.entityMatrix.find((r) => r.entity === 'THD').performsText).toBe('NO - mornings');
    // Changing THB back to NO now saves a bare NO.
    const back = { ...after, entityMatrix: after.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'NO' } : r)) };
    expect(cellOf(buildCard('SCH', back, LINKS), 'THB')).toBe('NO');
  });
});

describe('second review fixes', () => {
  test('a link address never decides the answer', () => {
    const link = (label, url) => `<a href="${url}">${label}</a>`;
    const yesUrl = sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, `$1${link('NO - except weekends', 'https&#58;//example.org/yes')}$2`);
    expect(rowOf('SCH', yesUrl, 'THB').performs).toBe('NO');
    expect(buildCardHTML(parseCard(yesUrl), LINKS)).toMatch(/THB[\s\S]*?<strong><a href="https&#58;\/\/example\.org\/yes"[^>]*>NO - except weekends<\/a><\/strong>/);
    const oos = sch({ THB: 'OOS' }).replace(/(THB[\s\S]*?<strong>)OOS(<\/strong>)/, `$1${link('OUT OF SCOPE', 'https&#58;//example.org/info')}$2`);
    expect(rowOf('SCH', oos, 'THB').performs).toBe('OOS');
  });

  test('a quote in a link address cannot leave the href', () => {
    const html = sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, '$1NO - <a href="https&#58;//example.org/&quot;onmouseover=&quot;evil&quot;">hours</a>$2');
    const rebuilt = buildCardHTML(parseCard(html), LINKS);
    const doc = document.implementation.createHTMLDocument('');
    doc.body.innerHTML = rebuilt;
    const a = [...doc.querySelectorAll('a')].find((n) => n.textContent === 'hours');
    expect(a).toBeTruthy();
    expect(a.getAttribute('onmouseover')).toBeNull();
  });

  test('words dropped by a save stay dropped even if the answer was changed back during it', () => {
    const start = readCard('SCH', worded(sch({ THB: 'NO' })));
    const saved = { ...start, entityMatrix: start.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'YES' } : r)) };
    const stale = staleWordingEntities(saved);
    const meanwhile = { ...saved, entityMatrix: saved.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs: 'NO' } : r)) };
    const now = dropStaleWording(meanwhile, stale);
    expect(now.entityMatrix.find((r) => r.entity === 'THB')).toEqual({ entity: 'THB', performs: 'NO', notes: '' });
  });
});

describe('closer look at answer links', () => {
  test('a link with bold text inside is kept', () => {
    const html = sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, '$1NO - <a href="https&#58;//example.org/hours"><b>except</b> weekends</a>$2');
    expect(rowOf('SCH', html, 'THB').performsText).toBe('NO - [except weekends](https://example.org/hours)');
    expect(buildCardHTML(parseCard(html), LINKS)).toMatch(/THB[\s\S]*?NO - <a href="https&#58;\/\/example\.org\/hours"[^>]*>except weekends<\/a>/);
  });
});

describe('fourth review: link addresses', () => {
  const linked = (href) => sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, `$1<a href="${href}">NO - except weekends</a>$2`);
  test('an upper-case scheme reads and builds like a lower-case one', () => {
    const html = linked('HTTPS&#58;//example.org/yes');
    expect(rowOf('SCH', html, 'THB')).toMatchObject({ performs: 'NO', performsText: '[NO - except weekends](https://example.org/yes)' });
    expect(buildCardHTML(parseCard(html), LINKS)).toMatch(/THB[\s\S]*?<strong><a href="https&#58;\/\/example\.org\/yes"[^>]*>NO - except weekends<\/a><\/strong>/);
  });
  test('an address with ( ) keeps its link', () => {
    const html = linked('https&#58;//example.org/docs/hours_(weekends)');
    expect(rowOf('SCH', html, 'THB')).toMatchObject({ performs: 'NO', performsText: '[NO - except weekends](https://example.org/docs/hours_%28weekends%29)' });
    expect(buildCardHTML(parseCard(html), LINKS)).toContain('<a href="https&#58;//example.org/docs/hours_%28weekends%29"');
  });
});

describe('fifth review: formatting inside another answer', () => {
  test('Compare: settling another facility keeps strikethrough in an answer', () => {
    const g = {
      baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
      schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: sch({ THD: 'NO' }) },
      crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: worded(cr({ THB: 'NO' }), 'THB', 'NO', '<s>YES</s> NO') },
    };
    const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
    expect(plan.blocked).toEqual([]);
    expect(plan.writes[0].html).toMatch(/THB[\s\S]*?<strong><s>YES<\/s> NO<\/strong>/);
  });
});

describe('sixth review: a line break with attributes', () => {
  test('<br class="x"> reads as a space too', () => {
    const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'NO - except<br class="x" style="clear&#58;both">weekends');
    expect(rowOf('SCH', html, 'THB').performsText).toBe('NO - except weekends');
  });
});

describe('seventh review: link label edges and brackets', () => {
  const cell = (inner) => sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, `$1${inner}$2`);
  test('a space at the end of a link label stays a space', () => {
    const html = cell('<a href="https&#58;//example.org/hours">NO </a>except YES on weekends');
    const row = rowOf('SCH', html, 'THB');
    expect(row.performs).toBe('NO');
    expect(row.performsText).toBe('[NO](https://example.org/hours) except YES on weekends');
    expect(buildCardHTML(parseCard(html), LINKS)).toMatch(/THB[\s\S]*?<strong><a [^>]*>NO<\/a> except YES on weekends<\/strong>/);
  });
  test('brackets in a link label are kept', () => {
    const html = cell('NO - <a href="https&#58;//example.org/hours">see [weekend] hours</a>');
    expect(rowOf('SCH', html, 'THB').performs).toBe('NO');
    expect(buildCardHTML(parseCard(html), LINKS)).toMatch(/<a href="https&#58;\/\/example\.org\/hours"[^>]*>see \[weekend\] hours<\/a>/);
  });
});

test('note links build as before: labels with backslashes are left as written', () => {
  const html = buildCardHTML({ ...parseCard(sch()), entityMatrix: matrix({ THAnote: '[C:\\](https://example.org/h) and [\\\\server\\share](https://example.org/s)' }) }, LINKS);
  expect(html).toMatch(/<a href="https&#58;\/\/example\.org\/h"[^>]*>C:\\<\/a>/);
  expect(html).toMatch(/<a href="https&#58;\/\/example\.org\/s"[^>]*>\\\\server\\share<\/a>/);
});

test('an answer link address keeps its & entities through any number of rebuilds', () => {
  const html = sch({ THB: 'NO' }).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, '$1NO - <a href="https&#58;//example.org/?q=&amp;lt;b&amp;x=1">hours</a>$2');
  const once = buildCardHTML(parseCard(html), LINKS);
  const twice = buildCardHTML(parseCard(once), LINKS);
  const href = (h) => { const d = document.implementation.createHTMLDocument(''); d.body.innerHTML = h; return [...d.querySelectorAll('a')].find((a) => a.textContent === 'hours').getAttribute('href'); };
  expect(href(once)).toBe('https://example.org/?q=&lt;b&x=1');
  expect(twice).toBe(once);
});

test('Compare: a crossed-out answer written with a style keeps it crossed out', () => {
  const g = {
    baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
    schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: sch({ THD: 'NO' }) },
    crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: worded(cr({ THB: 'NO' }), 'THB', 'NO', '<span style="text-decoration&#58;line-through">YES</span> NO') },
  };
  const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
  expect(plan.blocked).toEqual([]);
  expect(plan.writes[0].html).toMatch(/THB[\s\S]*?<strong><s>YES<\/s> NO<\/strong>/);
});

test('Compare: other formatting inside another answer (italics) still blocks', () => {
  const g = {
    baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
    schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: sch({ THD: 'NO' }) },
    crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: worded(cr({ THB: 'NO' }), 'THB', 'NO', 'NO - <em>weekends</em>') },
  };
  const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
  expect(plan.writes).toEqual([]);
  expect(plan.blocked[0].reason).toMatch(/other facility rows/);
});

describe('crossed-out words in an answer', () => {
  const struck = (inner) => worded(sch({ THB: 'NO' }), 'THB', 'NO', inner);
  test.each([
    ['<s>', '<s>YES</s> NO - weekends only'],
    ['a line-through style', '<span style="text-decoration&#58;line-through">YES</span> NO - weekends only'],
  ])('%s stays crossed out through a save or rebuild', (_l, inner) => {
    const html = struck(inner);
    const row = rowOf('SCH', html, 'THB');
    expect(row.performsText).toBe('~~YES~~ NO - weekends only');
    const rebuilt = buildCardHTML(parseCard(html), LINKS);
    expect(rebuilt).toMatch(/THB[\s\S]*?<strong><s>YES<\/s> NO - weekends only<\/strong>/);
    // Building again changes nothing more.
    expect(buildCardHTML(parseCard(rebuilt), LINKS)).toBe(rebuilt);
    // Rebuild every card keeps it.
    expect(rebuildOne({ id: 'CT HEAD_SCH', data: { Scheduling_x0020_Instructions: rebuilt } }, LINKS)).toEqual({ result: 'same' });
  });
  test('the answer it reads is the same as before (Find an exam and Export for bot unchanged)', () => {
    expect(rowOf('SCH', struck('<s>YES</s> NO - weekends only'), 'THB').performs)
      .toBe(rowOf('SCH', struck('YES NO - weekends only'), 'THB').performs);
  });
});

describe('crossed-out links', () => {
  test.each([
    ['a link with a line-through style', 'NO - <a href="https&#58;//example.org/hours" style="text-decoration&#58;line-through">except weekends</a>'],
    ['a link inside <s>', 'NO - <s><a href="https&#58;//example.org/hours">except weekends</a></s>'],
  ])('%s stays a crossed-out link', (_l, inner) => {
    const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', inner);
    expect(rowOf('SCH', html, 'THB')).toMatchObject({ performs: 'NO', performsText: 'NO - ~~[except weekends](https://example.org/hours)~~' });
    expect(buildCardHTML(parseCard(html), LINKS)).toMatch(/THB[\s\S]*?<strong>NO - <s><a href="https&#58;\/\/example\.org\/hours"[^>]*>except weekends<\/a><\/s><\/strong>/);
  });
  test('Compare: settling another facility keeps a crossed-out link crossed out', () => {
    const g = {
      baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
      schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: sch({ THD: 'NO' }) },
      crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: worded(cr({ THB: 'NO' }), 'THB', 'NO', 'NO - <a href="https&#58;//example.org/hours" style="text-decoration&#58;line-through">except weekends</a>') },
    };
    const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
    expect(plan.blocked).toEqual([]);
    expect(plan.writes[0].html).toMatch(/THB[\s\S]*?<s><a [^>]*>except weekends<\/a><\/s>/);
  });
  test('Compare: strikethrough turned into underline would block', () => {
    const g = {
      baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
      schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: sch({ THD: 'NO' }) },
      crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: worded(cr({ THB: 'NO' }), 'THB', 'NO', 'NO - <u>weekends</u>') },
    };
    expect(planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} }).writes).toEqual([]);
  });
});

test('"~~" inside a link address is left alone', () => {
  const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'NO - <a href="https&#58;//example.org/~~weekends~~">hours</a>');
  const rebuilt = buildCardHTML(parseCard(html), LINKS);
  expect(rebuilt).toContain('<a href="https&#58;//example.org/~~weekends~~"');
  expect(rebuilt).not.toMatch(/<s>weekends<\/s>/);
});

test('partly crossed-out link label keeps the crossed-out part', () => {
  const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'NO - <a href="https&#58;//example.org/hours"><s>except weekends</s> only</a>');
  expect(rowOf('SCH', html, 'THB').performsText).toBe('NO - [~~except weekends~~ only](https://example.org/hours)');
  const rebuilt = buildCardHTML(parseCard(html), LINKS);
  expect(rebuilt).toMatch(/<a href="https&#58;\/\/example\.org\/hours"[^>]*><s>except weekends<\/s> only<\/a>/);
  expect(buildCardHTML(parseCard(rebuilt), LINKS)).toBe(rebuilt);
});


describe('independent review fixes', () => {
  test('crossed out with an upper-case style stays crossed out', () => {
    const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'NO - <span style="TEXT-DECORATION&#58;LINE-THROUGH">except weekends</span>');
    expect(rowOf('SCH', html, 'THB').performsText).toBe('NO - ~~except weekends~~');
    expect(buildCardHTML(parseCard(html), LINKS)).toMatch(/<strong>NO - <s>except weekends<\/s><\/strong>/);
  });

  test('the answer is read exactly as before the change, and its words are kept', () => {
    // On main the cell's text ran together ("NoYes on weekends") and read as YES.
    const html = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'No<br>Yes on weekends');
    const row = rowOf('SCH', html, 'THB');
    expect(row.performs).toBe('YES');
    expect(row.performsText).toBe('No Yes on weekends');
    expect(cellOf(buildCardHTML(parseCard(html), LINKS), 'THB')).toBe('No Yes on weekends');
  });

  test('Export all (full) sends the stored card when a rebuild would drop a link in an answer', async () => {
    const { compareRebuild, fullExportHtml } = await import('./publish/roundTrip');
    const stored = worded(sch({ THB: 'NO' }), 'THB', 'NO', 'NO - <a href="mailto&#58;d@x.org">call desk</a>');
    const p = { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: stored };
    const newLinks = { ...LINKS, THA: { sch: 'https://example.org/tha', cr: '' } };
    expect(compareRebuild(p, newLinks).textChanged).toBe(true);
    expect(fullExportHtml(p, newLinks).source).toBe('stored');
    // A card whose only change is a facility link is still rebuilt.
    const plain = { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: sch({ THB: 'NO' }) };
    expect(fullExportHtml(plain, newLinks).source).toBe('rebuilt');
  });
});
