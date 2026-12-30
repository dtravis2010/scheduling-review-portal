// A card with no facility table parses as "offered at every facility". These
// checks tell that filled-in answer apart from one the card really gives.
import { describe, expect, it } from 'vitest';
import { buildCardHTML, buildCRCardHTML, stripOOSPreserved } from './cardBuilder';
import { parseCard, parseCRCard, DEFAULT_ENTITIES } from './cardParser';
import { facilityAnswersAssumed, facilityAnswersNotOnCard, hasFacilityTable, isParserDefaultMatrix, markFacilitiesNotSet } from './cardLayout';

const matrix = (answer = () => 'YES') =>
  DEFAULT_ENTITIES.map((entity, i) => ({ entity, performs: answer(i), notes: '' }));

const schCard = (over = {}) => buildCardHTML({
  procedureName: 'CT SAMPLE',
  modality: 'CT',
  orderOptions: [{ visitType: 'CT SAMPLE', code: 'IMG1', cpt: '00001', contrast: 'Without', instructions: 'None' }],
  sharedEntityNotes: [],
  entityMatrix: matrix(),
  stat: ['Call first'],
  asap: ['Next day'],
  specialNeeds: ['None'],
  ...over,
}, {});

const OLD_LAYOUT = '<div><h2>BONE SCAN</h2><p>NOT OFFERED AT (19): every facility but one.</p><ul><li>Call first</li></ul></div>';

describe('facilityAnswersAssumed', () => {
  it('is true for a card with no facility table', () => {
    const parsed = parseCard(OLD_LAYOUT);
    expect(isParserDefaultMatrix(parsed.entityMatrix)).toBe(true);
    expect(hasFacilityTable(OLD_LAYOUT)).toBe(false);
    expect(facilityAnswersAssumed(OLD_LAYOUT, parsed)).toBe(true);
  });

  it('is true for an empty card', () => {
    expect(facilityAnswersAssumed('', parseCRCard(''))).toBe(true);
  });

  it('is false when the card itself says every facility offers the exam', () => {
    const html = schCard();
    expect(hasFacilityTable(html)).toBe(true);
    expect(facilityAnswersAssumed(html, parseCard(html))).toBe(false);
  });

  it('is false when the card gives its own answers', () => {
    const html = schCard({ entityMatrix: matrix((i) => (i === 3 ? 'NO' : 'YES')) });
    expect(facilityAnswersAssumed(html, parseCard(html))).toBe(false);
  });

  it('is false for a card that is out of scope everywhere', () => {
    const html = schCard({ outOfScope: true, outOfScopeReason: 'Scheduled by the facility' });
    expect(facilityAnswersAssumed(html, parseCard(html))).toBe(false);
  });

  it('an out of scope card that kept its contents gives its own answers, even when all are Offered', () => {
    for (const entityMatrix of [matrix(), matrix((i) => (i === 3 ? 'NO' : 'YES'))]) {
      const html = schCard({ outOfScope: true, outOfScopeReason: 'Scheduled by the facility', entityMatrix });
      const parsed = parseCard(html);
      expect(parsed.outOfScope).toBe(true);
      expect(hasFacilityTable(html)).toBe(false);
      expect(facilityAnswersNotOnCard(html, parsed)).toBe(false);
    }
  });

  it('an out of scope card with no kept contents has no answers of its own, but is not counted while out of scope', () => {
    const html = stripOOSPreserved(schCard({ outOfScope: true, outOfScopeReason: 'Scheduled by the facility' }));
    const parsed = parseCard(html);
    expect(parsed.outOfScope).toBe(true);
    expect(facilityAnswersNotOnCard(html, parsed)).toBe(true);
    expect(facilityAnswersAssumed(html, parsed)).toBe(false);
  });

  it('an out of scope card remembers that nobody set its answers, whatever they are, and saves back the same', () => {
    const data = { ...parseCard(OLD_LAYOUT), outOfScope: true, outOfScopeReason: 'r', entityMatrix: matrix((i) => (i === 3 ? 'NO' : 'YES')) };
    const html = buildCardHTML(markFacilitiesNotSet(data, true), {});
    const parsed = parseCard(html);
    expect(facilityAnswersNotOnCard(html, parsed)).toBe(true);
    expect(facilityAnswersAssumed(html, parsed)).toBe(false);
    expect(buildCardHTML(markFacilitiesNotSet(parsed, true), {})).toBe(html);
    // Set by someone, or back in scope: the mark goes.
    expect(markFacilitiesNotSet(parsed, false).facilitiesNotSet).toBeUndefined();
    expect(markFacilitiesNotSet({ ...parsed, outOfScope: false }, true).facilitiesNotSet).toBeUndefined();
    // A card that never had the mark is passed through untouched.
    expect(markFacilitiesNotSet(data, false)).toBe(data);
  });

  it('reads a clinical review card the same way', () => {
    const html = buildCRCardHTML({
      procedureName: 'CT SAMPLE',
      modality: 'CT',
      description: 'A sample description that is long enough to be read back.',
      epicOrderables: [{ orderableName: 'CT SAMPLE', contrast: 'Without', epicId: 'IMG1' }],
      tipSheets: [],
      standardCRNotes: '',
      entityMatrix: matrix(),
    }, {});
    expect(facilityAnswersAssumed(html, parseCRCard(html))).toBe(false);
  });
});
