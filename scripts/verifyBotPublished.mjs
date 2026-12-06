// Bot-list counterpart of verifyPublished.mjs: after the flow "Load THR
// Scheduling Knowledge (upload JSON)" has run, read a FRESH export of the THR
// Scheduling Knowledge list and set botPublishState/{RowKey}.publishedHash for
// every row the list now holds exactly as the uploaded file had it.
//
//   node scripts/verifyBotPublished.mjs <bot-list-export.json> --rows <Bot_Rows_*.json>
//   node scripts/verifyBotPublished.mjs <bot-list-export.json> --rows <file> --write   (emulator)
//
// <bot-list-export.json>: { items: [...] } or an array of list items with the
// row fields (RowKey, Title, RecordType, ...). <Bot_Rows_*.json>: the file
// "Export for bot" downloaded ([{ k, t, b }]). Only RowKeys in that file are
// considered. Dry run is the default; writing needs --write, and without
// FIRESTORE_EMULATOR_HOST also --production.
/* global process */
import { basename } from 'node:path';
import { botRowHash, botStateId } from '../src/publish/botHash.js';
import { listSample, parseArgs, readJson, writeMerged, writeMode } from './lib/publishDb.mjs';

const args = parseArgs(process.argv.slice(2));
const [listPath] = args._;
if (!listPath || !args.opts.rows) {
  console.error('Usage: node scripts/verifyBotPublished.mjs <bot-list-export.json> --rows <Bot_Rows_*.json> [--dry-run | --write [--production]]');
  process.exit(1);
}
const { write, emulator } = writeMode(args);

const listJson = readJson(listPath);
const listItems = Array.isArray(listJson) ? listJson : (listJson.items || listJson.value || []);
const byKey = new Map();
for (const it of listItems) if (it?.RowKey) byKey.set(it.RowKey, it);

const sent = readJson(args.opts.rows);
const patches = {};
const matched = [];
const differs = [];
const missing = [];
for (const r of sent) {
  const body = typeof r.b === 'string' ? JSON.parse(r.b) : (r.b || r);
  const key = r.k || body.RowKey;
  const item = byKey.get(key);
  if (!item) { missing.push(key); continue; }
  const hash = await botRowHash(body);
  if ((await botRowHash(item)) !== hash) { differs.push(key); continue; }
  matched.push(key);
  patches[botStateId(key)] = { rowKey: key, publishedHash: hash, publishedAt: item.Modified || new Date().toISOString(), publishedSource: `verify:${basename(listPath)}` };
}

console.log(`Bot list export: ${basename(listPath)} (${byKey.size} rows with a RowKey). Uploaded file: ${basename(args.opts.rows)} (${sent.length} rows).`);
console.log(`List matches the uploaded row: ${matched.length}`);
if (differs.length) console.log(`List differs from the uploaded row: ${differs.length}\n${listSample(differs)}`);
if (missing.length) console.log(`Not in the list: ${missing.length}\n${listSample(missing)}`);
if (!write) {
  console.log(`\nDry run: would set publishedHash on ${matched.length} botPublishState docs. Nothing written.`);
  process.exit(0);
}
const n = await writeMerged('botPublishState', patches);
console.log(`\nSet publishedHash on ${n} botPublishState docs (${emulator ? 'emulator' : 'PRODUCTION'}).`);
process.exit(0);
