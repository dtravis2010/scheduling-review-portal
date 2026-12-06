// Record what a flow run actually published: read a FRESH export of the Test
// Scheduling Reference list and set publishState.publishedHash on every portal
// card whose SharePoint copy now hashes the same as the portal's. This replaces
// a manual "Mark published" button — published means "the list holds it".
//
//   node scripts/verifyPublished.mjs <fresh-sharepoint-export.json> --procedures <procedures.json>
//   node scripts/verifyPublished.mjs <fresh-sharepoint-export.json> --write    (emulator)
//
// Dry run is the default and writes nothing. Without --procedures the portal
// cards and publishState are read from Firestore (read-only in a dry run).
// Writing needs --write; without FIRESTORE_EMULATOR_HOST it would hit the
// PRODUCTION project and also needs --production.
// Cards that were approved but still differ from the list are listed: the flow
// did not write them (or SharePoint changed them, e.g. a data: image).
/* global process */
import { basename } from 'node:path';
import { cardHash, portalCardHtml } from '../src/publish/canonical.js';
import { sharePointCards } from '../src/publish/sharepointExport.js';
import { toDocId } from '../src/docIds.js';
import { listSample, parseArgs, readCollection, readJson, writeMerged, writeMode } from './lib/publishDb.mjs';

const args = parseArgs(process.argv.slice(2));
const [exportPath] = args._;
if (!exportPath) {
  console.error('Usage: node scripts/verifyPublished.mjs <fresh-sharepoint-export.json> [--procedures <file>] [--dry-run | --write [--production]]');
  process.exit(1);
}
const { write, emulator } = writeMode(args);

const exported = readJson(exportPath);
const { cards, duplicates } = sharePointCards(exported);
const checkedAt = exported?.meta?.pulledAt || new Date().toISOString();

let procedures;
let publishState = {};
if (args.opts.procedures) {
  const procs = readJson(args.opts.procedures);
  procedures = Array.isArray(procs) ? procs : Object.values(procs);
} else {
  procedures = Object.values(await readCollection('procedures'));
}
if (!args.opts.procedures || write) publishState = await readCollection('publishState');

const patches = {};
const alreadyRecorded = [];
const nowPublished = [];
const approvedNotPublished = [];
const differs = [];
const missing = [];
for (const p of procedures) {
  if (!p?.Procedure || !/_(SCH|CR)$/.test(p.Procedure)) continue;
  const id = toDocId(p.Procedure);
  const sp = cards.get(p.Procedure);
  const state = publishState[id] || {};
  const hash = await cardHash(portalCardHtml(p));
  if (!sp) { missing.push(p.Procedure); continue; }
  const spHash = await cardHash(sp.html);
  if (spHash !== hash) {
    if (state.approvedHash === hash) approvedNotPublished.push(p.Procedure);
    else differs.push(p.Procedure);
    continue;
  }
  if (state.publishedHash === hash) { alreadyRecorded.push(p.Procedure); continue; }
  nowPublished.push(p.Procedure);
  patches[id] = {
    procedure: p.Procedure,
    publishedHash: hash,
    publishedAt: sp.modified || checkedAt,
    publishedSource: `verify:${basename(exportPath)}`,
  };
}

const total = alreadyRecorded.length + nowPublished.length;
console.log(`SharePoint export: ${basename(exportPath)} (${cards.size} all-entity cards, read ${checkedAt})`);
console.log(`Portal cards: ${procedures.length}. SharePoint matches the portal on ${total} (${((100 * total) / procedures.length).toFixed(1)}%).`);
console.log(`  already recorded as published: ${alreadyRecorded.length}`);
console.log(`  newly published (publishedHash to set): ${nowPublished.length}${nowPublished.length ? `\n${listSample(nowPublished)}` : ''}`);
if (approvedNotPublished.length) console.log(`Approved but NOT in the list as approved: ${approvedNotPublished.length}\n${listSample(approvedNotPublished)}`);
if (differs.length) console.log(`Differ from the list (not approved): ${differs.length}\n${listSample(differs)}`);
if (missing.length) console.log(`Not in the list: ${missing.length}\n${listSample(missing)}`);
if (duplicates.length) console.log(`More than one all-entity row in the list (skipped): ${duplicates.length}\n${listSample(duplicates)}`);

if (!write) {
  console.log(`\nDry run: nothing written.${args.opts.procedures ? ' (publishState not read: counts treat every match as new.)' : ''}`);
  process.exit(0);
}
const n = await writeMerged('publishState', patches);
console.log(`\nSet publishedHash on ${n} docs (${emulator ? 'emulator' : 'PRODUCTION'}).`);
process.exit(0);
