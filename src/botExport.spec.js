// @vitest-environment jsdom
// Export for bot: two different cards that botExportNameMap.json maps to one
// title (MRA ABDOMEN and MRA ABDOMEN W RUNOFF -> "MRA ABDOMEN") stay separate.
import { describe, expect, test } from 'vitest';
import fixture from './lookup/test/liveCards.fixture.json';
import { buildBotPayload, cleanText } from './botExport';
import { parseCRCard } from './cardParser';
import { buildCRCardHTML } from './cardBuilder';

const renamed = (from, to) =>
  fixture.procedures
    .filter((p) => p.Procedure.startsWith(`${from}_`))
    .map((p) => JSON.parse(JSON.stringify(p).replaceAll(from, to)));

describe('Export for bot keeps different cards apart', () => {
  test('two cards mapped to one title become two rows with the same fields', () => {
    const procedures = [...renamed('MRI BRAIN', 'MRA ABDOMEN W RUNOFF'), ...renamed('MRI BRAIN', 'MRA ABDOMEN')];
    const { rows, stats } = buildBotPayload({ dbProcedures: procedures, oosProcedures: {} });
    expect(rows.map((r) => r.Title).sort()).toEqual(['MRA ABDOMEN', 'MRA ABDOMEN W RUNOFF']);
    expect(rows.map((r) => r.RowKey).sort()).toEqual(['EXAM-MRA-ABDOMEN', 'EXAM-MRA-ABDOMEN-W-RUNOFF']);
    // The canonical row comes from the card that is really named MRA ABDOMEN.
    expect(rows.find((r) => r.Title === 'MRA ABDOMEN').SourceDocument).not.toContain('RUNOFF');
    expect(stats.merges).toEqual([]);
    expect(stats.separated).toHaveLength(1);
    const examRow = buildBotPayload({ dbProcedures: fixture.procedures, oosProcedures: {} }).rows.find((r) => r.RecordType === 'Exam');
    const fields = Object.keys(examRow).sort();
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(fields);
  });
});


describe('Export for bot text the list can read', () => {
  const { rows } = buildBotPayload({ dbProcedures: fixture.procedures, oosProcedures: {} });
  const exams = rows.filter((r) => r.RecordType === 'Exam');

  test('clinical review text leads with the card overview and has no empty orderable line', () => {
    const withCr = exams.filter((r) => r.ClinicalReviewNotes);
    expect(withCr.length).toBeGreaterThan(0);
    for (const r of withCr) expect(r.ClinicalReviewNotes.split('\n')).not.toContain('- ');
    let checked = 0;
    for (const p of fixture.procedures.filter((x) => x.Procedure.endsWith('_CR'))) {
      const about = cleanText(parseCRCard(p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions || '').modalityDescription || '');
      const row = exams.find((r) => r.SourceDocument.includes(p.Procedure));
      if (!about || !row) continue;
      expect(row.ClinicalReviewNotes.split('\n')[0]).toBe(about);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  test('clinical review text keeps the description paragraph as well as Standard CR notes', () => {
    const cr = fixture.procedures.find((x) => x.Procedure.endsWith('_CR'));
    const html = cr.Clinical_x0020_Review_x0020_Notes;
    const parsed = parseCRCard(html);
    const data = { ...parsed, description: 'Prep paragraph for the test.', standardCRNotes: parsed.standardCRNotes || 'Standard notes for the test.' };
    const procedures = fixture.procedures.map((p) => (p === cr ? { ...p, Clinical_x0020_Review_x0020_Notes: buildCRCardHTML({ ...data, procedureName: cr.Procedure.replace(/_CR$/, '') }) } : p));
    const row = buildBotPayload({ dbProcedures: procedures, oosProcedures: {} }).rows.find((r) => r.SourceDocument.includes(cr.Procedure));
    const lines = row.ClinicalReviewNotes.split('\n');
    expect(lines).toContain('Prep paragraph for the test.');
    expect(lines).toContain(cleanText(data.standardCRNotes).split('\n')[0]);
  });

  test('a NOT OFFERED note is written as the reason, never after "->"', () => {
    const procedures = fixture.procedures.map((p) => JSON.parse(JSON.stringify(p)));
    const sch = procedures.find((p) => p.Procedure.endsWith('_SCH'));
    const html = sch.Scheduling_x0020_Instructions;
    // Turn the first YES in the facility table into NO with a note.
    sch.Scheduling_x0020_Instructions = html.replace(/<strong>YES<\/strong>(<\/span><\/td><td[^>]*>)[^<]*</, '<strong>NO</strong>$1Refer to another site - no scanner here<');
    const row = buildBotPayload({ dbProcedures: procedures, oosProcedures: {} }).rows.find((r) => r.SourceDocument.includes(sch.Procedure));
    const line = row.EntityExceptions.split('\n').find((l) => l.includes('NOT OFFERED'));
    expect(line).toMatch(/^[A-Z]+: NOT OFFERED - Refer to another site, no scanner here$/);
  });
});
