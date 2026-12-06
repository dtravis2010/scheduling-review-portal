// Remove the retired COVID STATUS callout from every stored _SCH card.
//
//   node scripts/retireCovidCallout.mjs --procedures <procedures.json> [--out <dir>]   (dry run, offline)
//   node scripts/retireCovidCallout.mjs [--out <dir>]                                  (dry run, reads Firestore)
//   node scripts/retireCovidCallout.mjs --write [--production] [--out <dir>]          (writes)
//
// Dry run is the default and touches no database. It writes, into --out
// (default ./covid-retire-<date>):
//   backup.json   the current Scheduling_x0020_Instructions of every card it would change
//   changes.json  per card: procedure, doc id, old/new content hash, chars removed
// A write always re-reads the live cards from Firestore (never from a file),
// saves backup.json first, then sets only Scheduling_x0020_Instructions on the
// changed docs and adds one auditLog record per card (so History can restore it).
// Without FIRESTORE_EMULATOR_HOST a write hits PRODUCTION and also needs
// --production. publishState is not touched: the changed cards then show as
// "Changed since publish" and go out through "Export changes" after approval.
/* global process */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeCovidCallout } from '../src/publish/retireCovid.js';
import { cardHash } from '../src/publish/canonical.js';
import { toDocId } from '../src/docIds.js';
import { listSample, openDb, parseArgs, readCollection, readJson, writeMode } from './lib/publishDb.mjs';

const argv = process.argv.slice(2);
const outAt = argv.indexOf('--out');
const outDir = outAt >= 0 ? argv.splice(outAt, 2)[1] : `covid-retire-${new Date().toISOString().slice(0, 10)}`;
const args = parseArgs(argv);
const { write, emulator } = writeMode(args);

let source;
let procs;
if (args.opts.procedures && !write) {
  source = args.opts.procedures;
  const raw = readJson(source);
  procs = (Array.isArray(raw) ? raw : Object.values(raw)).map((p) => ({ id: p._id || toDocId(p.Procedure), ...p }));
} else {
  if (args.opts.procedures) console.log('--procedures ignored: a write always reads the live cards.');
  source = emulator ? 'Firestore emulator' : 'Firestore PRODUCTION (read)';
  const coll = await readCollection('procedures');
  procs = Object.entries(coll).map(([id, p]) => ({ id, ...p }));
}

const changes = [];
const backup = [];
const skipped = [];
let sch = 0;
for (const p of procs) {
  if (!String(p.Procedure || '').endsWith('_SCH')) continue;
  sch++;
  const old = p.Scheduling_x0020_Instructions || '';
  const r = removeCovidCallout(old);
  if (!r.changed) { skipped.push(`${p.Procedure} (${r.reason})`); continue; }
  backup.push({ id: p.id, Procedure: p.Procedure, Scheduling_x0020_Instructions: old });
  changes.push({
    id: p.id,
    procedure: p.Procedure,
    oldHash: await cardHash(old),
    newHash: await cardHash(r.html),
    charsRemoved: old.length - r.html.length,
    newHtml: r.html,
  });
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'backup.json'), JSON.stringify({ source, takenAt: new Date().toISOString(), cards: backup }, null, 1));
writeFileSync(join(outDir, 'changes.json'), JSON.stringify(changes.map(({ newHtml: _h, ...c }) => c), null, 1));

console.log(`Source: ${source}`);
console.log(`_SCH cards: ${sch}. COVID box to remove: ${changes.length}. Left alone: ${skipped.length}.`);
if (skipped.length) console.log(listSample(skipped));
console.log(`Backup and change list: ${outDir}/backup.json, ${outDir}/changes.json`);

if (!write) {
  console.log('\nDry run: nothing written.');
  process.exit(0);
}

const { doc, writeBatch, collection, serverTimestamp } = await import('firebase/firestore');
const db = await openDb();
for (let i = 0; i < changes.length; i += 200) {
  const batch = writeBatch(db);
  for (const c of changes.slice(i, i + 200)) {
    const before = backup.find((b) => b.id === c.id).Scheduling_x0020_Instructions;
    batch.set(doc(db, 'procedures', c.id), { Scheduling_x0020_Instructions: c.newHtml }, { merge: true });
    batch.set(doc(collection(db, 'auditLog')), {
      coll: 'procedures', docId: c.id, label: c.procedure, action: 'update',
      before: { Scheduling_x0020_Instructions: before },
      after: { Scheduling_x0020_Instructions: c.newHtml },
      note: 'COVID STATUS callout retired',
      ts: serverTimestamp(),
    });
  }
  await batch.commit();
}
console.log(`\nUpdated ${changes.length} _SCH cards (${emulator ? 'emulator' : 'PRODUCTION'}).`);
process.exit(0);
