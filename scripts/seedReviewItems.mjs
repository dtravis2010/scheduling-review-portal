// Load review groups for the Change review page (#change-review) into Firestore reviewItems/{groupId}.
//
//   node scripts/seedReviewItems.mjs <review-items.json>                        (dry run)
//   node scripts/seedReviewItems.mjs <review-items.json> --write [--production]
//
// <review-items.json> is an array of { id, order, name, description, items: [{ id, exam, priority, issue, old, now, fix }] }.
// The items hold internal card text, so they live in Firestore, not in this (public) repository.
// Answers (reviewDecisions) are never touched; re-seeding keeps them, matched by item id.
/* global process */
import { parseArgs, readJson, writeMode } from './lib/publishDb.mjs';

const args = parseArgs(process.argv.slice(2));
const [file] = args._;
if (!file) { console.error('Usage: node scripts/seedReviewItems.mjs <review-items.json> [--write [--production]]'); process.exit(1); }
const { write, emulator } = writeMode(args);
const groups = readJson(file);
const ids = new Set();
for (const g of groups) {
  if (!g.id || !Array.isArray(g.items)) throw new Error(`bad group ${g.id}`);
  for (const i of g.items) {
    if (!i.id || ids.has(i.id)) throw new Error(`missing or duplicate item id ${i.id}`);
    ids.add(i.id);
  }
  const bytes = Buffer.byteLength(JSON.stringify(g));
  if (bytes > 900_000) throw new Error(`group ${g.id} is ${bytes} bytes (Firestore limit 1 MB)`);
  console.log(`${g.id}: ${g.items.length} items (${Math.round(bytes / 1024)} KB)`);
}
console.log(`${groups.length} groups, ${ids.size} items.`);
if (!write) { console.log('Dry run: nothing written.'); process.exit(0); }
const { doc, setDoc } = await import('firebase/firestore');
const { openDb } = await import('./lib/publishDb.mjs');
const db = await openDb();
for (const g of groups) await setDoc(doc(db, 'reviewItems', g.id), g);
console.log(`Wrote ${groups.length} groups to reviewItems (${emulator ? 'emulator' : 'PRODUCTION'}).`);
process.exit(0);
