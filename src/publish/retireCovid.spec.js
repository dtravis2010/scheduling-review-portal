// @vitest-environment jsdom
/* global process */
// COVID STATUS callout removal: the stored-HTML surgery must remove only the
// COVID box and leave a card identical to what the editor now builds.
// Set PUBLISH_DATA_DIR (folder holding firestore/procedures.json) to also run
// it over every real SCH card.
import { describe, expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pairs from './publishPairs.fixture.json';
import { removeCovidCallout } from './retireCovid';
import { canonicalHtml, canonicalText } from './canonical';
import { parseCard } from '../cardParser';
import { buildCardHTML } from '../cardBuilder';

const COVID_TEXT = canonicalText(
  '<div>COVID STATUS</div><ul>'
  + "<li>Ask for the patient's COVID status when scheduling 10 days or less out.</li>"
  + '<li>If they answer yes, document the date of the positive result in the Appt. Notes.</li>'
  + '<li>If the patient can wear a mask and symptoms are improving, schedule 5 days out from the date of symptom onset or from the date they tested positive.</li>'
  + '<li>If the patient cannot wear a mask or symptoms are not improving, schedule 10 days out from symptom onset or from date they tested positive.</li></ul>'
);

// Checks one stored card; returns a list of problems (empty = OK).
const checkCard = (stored) => {
  const problems = [];
  const r = removeCovidCallout(stored);
  if (!r.changed) return [`not changed: ${r.reason}`];
  if (/COVID/i.test(r.html)) problems.push('still mentions COVID');
  // Visible text: old text with the COVID block taken out.
  const before = canonicalText(stored);
  const after = canonicalText(r.html);
  if (before.replace(COVID_TEXT, ' ').replace(/\s+/g, ' ').trim() !== after.replace(/\s+/g, ' ').trim()) {
    problems.push('visible text changed beyond the COVID box');
  }
  // Every parsed field other than covid is unchanged.
  const { covid: _covid, ...oldFields } = parseCard(stored);
  const newFields = parseCard(r.html);
  if (JSON.stringify(oldFields) !== JSON.stringify(newFields)) problems.push('parsed fields changed');
  return problems;
};

describe('removeCovidCallout', () => {
  test('removes the COVID box from a real SCH card and keeps everything else', () => {
    const sch = pairs.filter((p) => p.procedure.endsWith('_SCH') && p.portalHtml.includes('COVID STATUS'));
    expect(sch.length).toBeGreaterThan(0);
    for (const p of sch) expect(checkCard(p.portalHtml), p.procedure).toEqual([]);
  });

  test('a card without the callout is left alone', () => {
    const r = removeCovidCallout('<div>no callout here</div>');
    expect(r.changed).toBe(false);
  });

  test('is idempotent', () => {
    const p = pairs.find((x) => x.procedure.endsWith('_SCH') && x.portalHtml.includes('COVID STATUS'));
    const once = removeCovidCallout(p.portalHtml).html;
    expect(removeCovidCallout(once)).toEqual({ html: once, changed: false, reason: 'no COVID STATUS callout' });
  });

  test('new cards are built without COVID STATUS', () => {
    const html = buildCardHTML({ procedureName: 'X', modality: 'CT', specialNeeds: ['a'], covid: ['old'] });
    expect(html).not.toMatch(/COVID/);
    expect(html).toContain('Special Needs');
  });

  const dir = process.env.PUBLISH_DATA_DIR;
  const file = dir && join(dir, 'firestore', 'procedures.json');
  test.runIf(!!file && existsSync(file))('every real SCH card', () => {
    const procedures = JSON.parse(readFileSync(file, 'utf8'));
    const bad = [];
    let n = 0;
    let sameAsBuilder = 0;
    for (const p of procedures) {
      if (!p.Procedure.endsWith('_SCH')) continue;
      n++;
      const stored = p.Scheduling_x0020_Instructions || '';
      const problems = checkCard(stored);
      if (problems.length) bad.push(`${p.Procedure}: ${problems.join('; ')}`);
      const after = removeCovidCallout(stored).html;
      if (canonicalHtml(buildCardHTML(parseCard(after))) === canonicalHtml(after)) sameAsBuilder++;
    }
    console.log(`COVID removal over ${n} SCH cards: ${n - bad.length} clean, ${bad.length} with problems; ${sameAsBuilder} identical to the new builder output`);
    if (bad.length) console.log(bad.join('\n'));
    expect(bad).toEqual([]);
  }, 120_000);
});
