// Seed publishState.publishedHash from a SharePoint list backup, so the first
// "Export changes" only sends cards that really differ from what the list holds.
//
//   node scripts/seedPublishedHashes.mjs <sharepoint-backup.json> [--procedures <procedures.json>] [--dry-run]
//   node scripts/seedPublishedHashes.mjs <sharepoint-backup.json> --write   (emulator: FIRESTORE_EMULATOR_HOST set)
//
// Dry run is the default: it prints counts and touches no database. With
// --procedures (a Firestore `procedures` snapshot) it also reports how many
// portal cards already match the list and would show as unchanged.
// Writing needs --write; without FIRESTORE_EMULATOR_HOST it would hit the
// PRODUCTION project and also needs --production. Existing publishedHash values
// are kept unless --force is given. Approval fields are never touched.
/* global process */
import { basename } from 'node:path';
import { cardHash, portalCardHtml } from '../src/publish/canonical.js';
import { sharePointCards } from '../src/publish/sharepointExport.js';
import { toDocId } from '../src/docIds.js';
import { listSample, parseArgs, readCollection, readJson, writeMerged, writeMode } from './lib/publishDb.mjs';

const args = parseArgs(process.argv.slice(2));
const [backupPath] = args._;
if (!backupPath) {
  console.error('Usage: node scripts/seedPublishedHashes.mjs <sharepoint-backup.json> [--procedures <file>] [--dry-run | --write [--production]] [--force]');
  process.exit(1);
}
const { write, emulator } = writeMode(args);

const backup = readJson(backupPath);
const { cards, duplicates } = sharePointCards(backup);
const publishedAt = backup?.meta?.pulledAt || new Date().toISOString();
const source = `seed:${basename(backupPath)}`;

const seeds = {};
for (const [name, { html }] of cards) {
  seeds[toDocId(name)] = { procedure: name, publishedHash: await cardHash(html), publishedAt, publishedSource: source };
}
const sch = Object.values(seeds).filter((s) => s.procedure.endsWith('_SCH')).length;
console.log(`SharePoint backup: ${basename(backupPath)} (pulled ${publishedAt})`);
console.log(`All-entity cards found: ${cards.size} (${sch} _SCH, ${cards.size - sch} _CR)`);
if (duplicates.length) console.log(`Skipped, more than one all-entity row: ${duplicates.length}\n${listSample(duplicates)}`);

if (args.opts.procedures) {
  const procs = readJson(args.opts.procedures);
  const list = Array.isArray(procs) ? procs : Object.values(procs);
  let same = 0;
  const differs = [];
  const notInList = [];
  for (const p of list) {
    if (!p?.Procedure) continue;
    const seed = seeds[toDocId(p.Procedure)];
    if (!seed) { notInList.push(p.Procedure); continue; }
    if ((await cardHash(portalCardHtml(p))) === seed.publishedHash) same++;
    else differs.push(p.Procedure);
  }
  console.log(`\nPortal cards: ${list.length}. Match the list: ${same} (${((100 * same) / list.length).toFixed(1)}%).`);
  if (differs.length) console.log(`Differ from the list (will show "Changed since publish"): ${differs.length}\n${listSample(differs)}`);
  if (notInList.length) console.log(`Not in the list (never published): ${notInList.length}\n${listSample(notInList)}`);
}

if (!write) {
  console.log(`\nDry run: would set publishedHash on ${Object.keys(seeds).length} publishState docs. Nothing written.`);
  process.exit(0);
}

const existing = await readCollection('publishState');
const patches = {};
let kept = 0;
for (const [id, s] of Object.entries(seeds)) {
  if (existing[id]?.publishedHash && !args.flags.has('force')) { kept++; continue; }
  patches[id] = s;
}
const n = await writeMerged('publishState', patches);
console.log(`\nWrote publishedHash on ${n} docs (${emulator ? 'emulator' : 'PRODUCTION'}); kept ${kept} existing.`);
process.exit(0);
