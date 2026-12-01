// @vitest-environment jsdom
// Export for bot: two different cards that botExportNameMap.json maps to one
// title (MRA ABDOMEN and MRA ABDOMEN W RUNOFF -> "MRA ABDOMEN") stay separate.
import { describe, expect, test } from 'vitest';
import fixture from './lookup/test/liveCards.fixture.json';
import { buildBotPayload } from './botExport';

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

