// An empty STAT / ASAP / Special needs box must read back empty, so building
// the card again never fills it with another box's bullets.
import { describe, expect, it } from 'vitest';
import { buildCardHTML } from './cardBuilder';
import { parseCard, DEFAULT_ENTITIES } from './cardParser';
import { emptyBulletBoxes, readCard, readSchCard } from './cardRead';

const card = (over = {}) => ({
  procedureName: 'CT SAMPLE',
  modality: 'CT',
  orderOptions: [{ visitType: 'CT SAMPLE', code: 'IMG1', cpt: '00001', contrast: 'Without', instructions: 'None' }],
  sharedEntityNotes: ['Applies everywhere'],
  entityMatrix: DEFAULT_ENTITIES.map((entity) => ({ entity, performs: 'YES', notes: '' })),
  stat: ['Stat one', 'Stat two'],
  asap: ['Asap one', 'Asap two', 'Asap three'],
  specialNeeds: ['Needs one'],
  ...over,
});

const html = (over) => buildCardHTML(card(over), {});

describe('readSchCard', () => {
  it('reads a full card exactly as the parser does', () => {
    const full = html();
    expect(emptyBulletBoxes(full)).toEqual([]);
    expect(readSchCard(full)).toEqual(parseCard(full));
  });

  it('reads an empty STAT box as empty, where the parser returns the ASAP bullets', () => {
    const stored = html({ stat: [] });
    expect(parseCard(stored).stat).toEqual(['Asap one', 'Asap two', 'Asap three']); // the trap
    const read = readSchCard(stored);
    expect(read.stat).toEqual([]);
    expect(read.asap).toEqual(['Asap one', 'Asap two', 'Asap three']);
    expect(read.specialNeeds).toEqual(['Needs one']);
  });

  it('reads an empty ASAP box and an empty Special needs box as empty', () => {
    const read = readSchCard(html({ asap: [], specialNeeds: [] }));
    expect(read.stat).toEqual(['Stat one', 'Stat two']);
    expect(read.asap).toEqual([]);
    expect(read.specialNeeds).toEqual([]);
  });

  it('reads all three empty boxes as empty', () => {
    const read = readSchCard(html({ stat: [], asap: [], specialNeeds: [] }));
    expect([read.stat, read.asap, read.specialNeeds]).toEqual([[], [], []]);
  });

  it('keeps a bullet that says N/A', () => {
    const read = readSchCard(html({ stat: ['N/A'] }));
    expect(read.stat).toEqual(['N/A']);
  });

  it('saving what was read gives back the same card', () => {
    for (const over of [{ stat: [] }, { asap: [] }, { specialNeeds: [] }, { stat: [], asap: [], specialNeeds: [] }, {}]) {
      const stored = html(over);
      expect(buildCardHTML(readSchCard(stored), {})).toBe(stored);
    }
  });

  it('leaves a card in an older layout to the parser', () => {
    const old = '<div><h3>STAT Orders</h3><p>N/A today</p><ul><li>Call first</li></ul></div>';
    expect(emptyBulletBoxes(old)).toEqual([]);
    expect(readSchCard(old)).toEqual(parseCard(old));
  });

  it('readCard picks the reader for the card', () => {
    const stored = html({ stat: [] });
    expect(readCard('SCH', stored).stat).toEqual([]);
    expect(readCard('CR', '')).toBeTruthy();
  });
});
