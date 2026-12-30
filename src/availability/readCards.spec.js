// Reading real cards (built by the site's own card builder).
import { expect, test } from 'vitest';
import { buildCardHTML, buildCRCardHTML } from '../cardBuilder';
import { DEFAULT_ENTITIES } from '../cardParser';
import { readCr, readSch } from './readCards';

const data = (extra) => ({
  procedureName: 'CT HEAD', modality: 'CT', orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [],
  epicOrderables: [], tipSheets: [], standardCRNotes: '', entityMatrix: [{ entity: 'THA', performs: 'NO', notes: 'Call first' }], ...extra,
});

test('reads both kinds of card, once per card', () => {
  const html = buildCardHTML(data());
  expect(readSch(html).entityMatrix).toEqual([{ entity: 'THA', performs: 'NO', notes: 'Call first' }]);
  expect(readSch(html)).toBe(readSch(html));
  expect(readCr(buildCRCardHTML(data())).entityMatrix).toHaveLength(1);
  expect(readSch(buildCardHTML(data({ outOfScope: true }))).outOfScope).toBe(true);
});

test('a card that really says Offered everywhere is believed', () => {
  const everywhere = DEFAULT_ENTITIES.map((entity) => ({ entity, performs: 'YES', notes: '' }));
  expect(readSch(buildCardHTML(data({ entityMatrix: everywhere }))).entityMatrix).toHaveLength(DEFAULT_ENTITIES.length);
});

test('a card with no facility table is not read as Offered everywhere', () => {
  expect(readSch('').entityMatrix).toBeNull();
  expect(readSch('<p>Call the department.</p>').entityMatrix).toBeNull();
  expect(readCr('<table><tr><td>Entity performs</td></tr></table>').entityMatrix).toBeNull();
});
