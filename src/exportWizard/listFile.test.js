import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseListFile } from './listFile.js';

const HEAD = 'Title,RowKey,Record type,Aliases,Offered at,Entity exceptions,Scheduling instructions,Clinical review notes,Status,MatchKey,Last verified';

test('CSV: quoted commas, quotes and line breaks survive', () => {
  assert.deepEqual(parseCsv('a,"b, ""c""\nd",e\r\n1,2,3\n'), [['a', 'b, "c"\nd', 'e'], ['1', '2', '3']]);
});

test('a SharePoint CSV becomes list items with internal names', () => {
  const csv = `\ufeff${HEAD}\nCT HEAD,EXAM-1,Exam,HEAD CT|CTH,"THA;#THF",,"Line one\nLine two",,Active\n`;
  const r = parseListFile(csv, 'THR Scheduling Knowledge.csv');
  assert.equal(r.error, '');
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.items[0].OfferedAt, ['THA', 'THF']);
  assert.equal(r.items[0].SchedulingInstructions, 'Line one\nLine two');
  assert.equal(r.items[0].RecordType, 'Exam');
});

test('missing columns are named as SharePoint shows them', () => {
  const r = parseListFile('Title,RowKey\nCT HEAD,EXAM-1\n', 'list.csv');
  assert.ok(r.missing.includes('Offered at'));
  assert.ok(r.missing.includes('Record type'));
});

test('a site download and a file with no exams are refused', () => {
  assert.match(parseListFile('[{"k":"A","t":"A","b":"{}"}]', 'Bot_Rows.json').error, /Export for bot/);
  assert.match(parseListFile(`${HEAD}\nX,R-1,Rule,,,,,,Active,,\n`, 'l.csv').error, /no exam rows/);
  assert.match(parseListFile('', 'l.csv').error, /empty/);
});
