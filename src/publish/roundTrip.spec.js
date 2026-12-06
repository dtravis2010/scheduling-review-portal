// @vitest-environment jsdom
/* global process */
// Round-trip safety of the old export path (parseCard/parseCRCard → buildCardHTML/
// buildCRCardHTML). Always runs on the six whole production cards in
// src/lookup/test (the publish-pair fixture has matrix rows cut, so a rebuild
// would refill them); set PUBLISH_DATA_DIR to the
// folder holding firestore/procedures.json to run it over every real card:
//   PUBLISH_DATA_DIR=/path/to/data npx vitest run src/publish/roundTrip.spec.js
// Result on the 2026-12-06 snapshot (368 cards): visible text changes on 1 card
// (CCTA/CT HEART ANGIO/CT CARDIAC_CR loses a free-text line), which is why the
// exports send the stored HTML instead of a rebuild.
import { describe, expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pairs from './publishPairs.fixture.json';
import liveCards from '../lookup/test/liveCards.fixture.json';
import { compareRebuild, fullExportHtml } from './roundTrip';
import { canonicalHtml, cardHash } from './canonical';
import { DEFAULT_ENTITIES } from '../cardParser';

const asProc = (p) => (p.procedure.endsWith('_CR')
  ? { Procedure: p.procedure, Clinical_x0020_Review_x0020_Notes: p.portalHtml }
  : { Procedure: p.procedure, Scheduling_x0020_Instructions: p.portalHtml });

describe('parse → rebuild round trip', () => {
  test('whole real cards keep their visible text through a rebuild', () => {
    expect(liveCards.procedures).toHaveLength(6);
    for (const p of liveCards.procedures) {
      const c = compareRebuild(p, {});
      expect(c.error, p.procedure).toBeUndefined();
      expect(c.textChanged, p.procedure).toBe(false);
    }
  });

  test('a free-text line the parser has no field for is lost by a rebuild', () => {
    const p = liveCards.procedures.find((x) => x.Procedure === 'MRI BRAIN_CR');
    // A block the parser has no field for, like the "test test" line on the CCTA _CR card.
    const html = p.Clinical_x0020_Review_x0020_Notes;
    const at = html.indexOf('<table');
    const marked = `${html.slice(0, at)}<div style="padding:18px 36px">ORPHAN LINE</div>${html.slice(at)}`;
    const c = compareRebuild({ ...p, Clinical_x0020_Review_x0020_Notes: marked }, {});
    expect(c.textChanged).toBe(true);
  });

  test('the full export uses stored HTML unless only entity links would change', async () => {
    const p = asProc(pairs[0]);
    const stored = fullExportHtml(p, {});
    expect(stored.source).toBe('stored');
    expect(await cardHash(stored.html)).toBe(await cardHash(pairs[0].portalHtml));
  });

  test('a changed entity URL makes the full export use the rebuild', () => {
    const p = liveCards.procedures.find((x) => x.Procedure === 'MRI BRAIN_SCH');
    // entityLinks is also the entity list, so give every entity a (new) URL.
    const links = Object.fromEntries(DEFAULT_ENTITIES.map((e) => [e, { sch: `/sites/NEW/${e}.aspx`, cr: `/sites/NEW/${e}.aspx` }]));
    const out = fullExportHtml(p, links);
    expect(out.source).toBe('rebuilt');
    expect(out.html).toContain('href="/sites/NEW/THF.aspx"');
    expect(out.html).toBe(canonicalHtml(out.html));
  });

  const dir = process.env.PUBLISH_DATA_DIR;
  const file = dir && join(dir, 'firestore', 'procedures.json');
  test.runIf(!!file && existsSync(file))('every real card: report text loss on rebuild', () => {
    const procedures = JSON.parse(readFileSync(file, 'utf8'));
    const lost = [];
    let htmlChanged = 0;
    for (const p of procedures) {
      const c = compareRebuild(p, {});
      if (c.textChanged) lost.push(p.Procedure + (c.error ? ` (${c.error})` : ''));
      if (c.rebuilt && canonicalHtml(c.rebuilt) !== canonicalHtml(p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions)) htmlChanged++;
    }
    console.log(`round trip over ${procedures.length} cards: visible text changed on ${lost.length}; canonical HTML changed on ${htmlChanged}`);
    if (lost.length) console.log(lost.join('\n'));
    expect(lost.length).toBeLessThanOrEqual(1);
  }, 120_000);
});
