// Make an "Export for bot" file safe to upload (see src/publish/botListMerge.js).
//
//   node scripts/botSafePayload.mjs <bot-list-export.json> --rows <Bot_Rows_*.json> --out <dir>
//
// <bot-list-export.json>: a FRESH export of THR Scheduling Knowledge ({ items: [...] }
// or an array of list items). <Bot_Rows_*.json>: the file "Export for bot" downloaded.
// Writes into <dir>: payload.json (changes to rows the list has), payload_ROLLBACK.json
// (its undo), new_rows.json + new_rows_ROLLBACK.json (rows the list does not have yet;
// check each one is not another name for an existing exam before uploading), held.csv (differences for a person to decide, not sent) and summary.json.
// It only writes files: nothing is uploaded and no list or database is changed.
/* global process */
import fs from 'node:fs';
import path from 'node:path';
import { heldToCsv, mergeWithList } from '../src/publish/botListMerge.js';
import { parseArgs, readJson } from './lib/publishDb.mjs';

const args = parseArgs(process.argv.slice(2));
const [listPath] = args._;
const { rows: rowsPath, out } = args.opts;
if (!listPath || !rowsPath || !out) {
  console.error('Usage: node scripts/botSafePayload.mjs <bot-list-export.json> --rows <Bot_Rows_*.json> --out <dir>');
  process.exit(1);
}
const listJson = readJson(listPath);
const listItems = Array.isArray(listJson) ? listJson : (listJson.items || listJson.value || []);
if (!listItems.some((it) => it?.RowKey && it.RecordType === 'Exam')) {
  console.error(`${path.basename(listPath)} has no exam rows with a RowKey, so it is not a usable export of THR Scheduling Knowledge. Nothing was written.`);
  process.exit(1);
}
const rows = readJson(rowsPath).map((r) => (typeof r.b === 'string' ? JSON.parse(r.b) : r));
// LastVerified is the day the cards were exported (the rows carry it), not the day this runs.
const exportDate = String(rows.find((r) => r.LastVerified)?.LastVerified || new Date().toISOString()).slice(0, 10);
const res = mergeWithList({ rows, listItems, exportDate });

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'payload.json'), JSON.stringify(res.payload, null, 1));
fs.writeFileSync(path.join(out, 'payload_ROLLBACK.json'), JSON.stringify(res.rollback, null, 1));
fs.writeFileSync(path.join(out, 'new_rows.json'), JSON.stringify(res.newRows, null, 1));
fs.writeFileSync(path.join(out, 'new_rows_ROLLBACK.json'), JSON.stringify(res.newRowsRollback, null, 1));
fs.writeFileSync(path.join(out, 'held.csv'), heldToCsv(res.held));
const summary = { listExport: path.basename(listPath), listExportedAt: listJson.exportedAt || null, rowsFile: path.basename(rowsPath), ...res.counts, sent: res.sent };
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(res.counts, null, 1));
console.log(`Wrote ${out}/payload.json (${res.payload.length} rows), payload_ROLLBACK.json, new_rows.json (${res.newRows.length}), held.csv (${res.held.length} items), summary.json. Nothing was uploaded.`);
