// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { applyPerforms, changedPerforms } from './performsSync';

const m = (...rows) => rows.map(([entity, performs, notes = '']) => ({ entity, performs, notes }));

describe('one shared Performs answer per entity', () => {
  test('only entities changed in this edit are copied to the other card', () => {
    const before = m(['THA', 'YES'], ['THB', 'NO'], ['THC', 'YES']);
    const after = m(['THA', 'NO'], ['THB', 'NO'], ['THC', 'YES', 'new note only']);
    const changes = changedPerforms(before, after);
    expect([...changes.keys()]).toEqual(['THA']);

    // The other card already disagreed on THB; nobody touched it, so it stays.
    const other = m(['THA', 'YES', 'CR note'], ['THB', 'YES'], ['THC', 'YES']);
    const { matrix, updated } = applyPerforms(other, changes);
    expect(updated).toEqual(['THA']);
    expect(matrix).toEqual(m(['THA', 'NO', 'CR note'], ['THB', 'YES'], ['THC', 'YES']));
  });

  test('an entity added on one card is added to the other with no note', () => {
    const changes = changedPerforms(m(['THA', 'YES']), m(['THA', 'YES'], ['THXYZ', 'OOS']));
    const { matrix, updated } = applyPerforms(m(['THA', 'YES', 'keep']), changes);
    expect(updated).toEqual(['THXYZ']);
    expect(matrix).toEqual(m(['THA', 'YES', 'keep'], ['THXYZ', 'OOS']));
  });

  test('nothing to do when the other card already agrees or nothing changed', () => {
    expect(changedPerforms(m(['THA', 'YES']), m(['THA', 'YES'])).size).toBe(0);
    const changes = changedPerforms(m(['THA', 'YES']), m(['THA', 'NO']));
    expect(applyPerforms(m(['tha', 'NO']), changes).updated).toEqual([]);
  });
});

// Round trip on a real card from the test fixture: only THA's Performs changes.
import fixture from './lookup/test/liveCards.fixture.json';
import { parseCRCard } from './cardParser';
import { buildCRCardHTML } from './cardBuilder';

describe('syncing onto a real Clinical Review card', () => {
  test('rebuilt card keeps everything except the changed Performs', () => {
    const p = fixture.procedures.find((x) => x.Procedure === 'CT EXT LOWER_CR');
    const cr = parseCRCard(p.Clinical_x0020_Review_x0020_Notes);
    const tha = cr.entityMatrix.find((r) => r.entity === 'THA');
    const flip = tha.performs === 'NO' ? 'YES' : 'NO';
    const { matrix, updated } = applyPerforms(cr.entityMatrix, new Map([['THA', { entity: 'THA', performs: flip }]]));
    expect(updated).toEqual(['THA']);
    const again = parseCRCard(buildCRCardHTML({ ...cr, entityMatrix: matrix }, []));
    expect(again.entityMatrix.find((r) => r.entity === 'THA').performs).toBe(flip);
    const strip = (c) => ({ ...c, entityMatrix: c.entityMatrix.filter((r) => r.entity !== 'THA') });
    const base = parseCRCard(buildCRCardHTML(cr, []));
    expect(strip(again)).toEqual(strip(base));
  });
});
