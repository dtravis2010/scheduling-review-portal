// Shared by the publish-state scripts: argument parsing and Firestore access.
// Firestore is only opened when a script needs it. With FIRESTORE_EMULATOR_HOST
// set it talks to the local emulator; otherwise it is the PRODUCTION project
// (scheduling-review), so writes there need --write AND --production.
/* global process */
import { readFileSync } from 'node:fs';

export const parseArgs = (argv) => {
  const args = { _: [], flags: new Set(), opts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--procedures' || a === '--rows' || a === '--out') args.opts[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) args.flags.add(a.slice(2));
    else args._.push(a);
  }
  return args;
};

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** Resolve write mode; exits on an unsafe combination. */
export const writeMode = (args) => {
  const write = args.flags.has('write') && !args.flags.has('dry-run');
  const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  if (write && !emulator && !args.flags.has('production')) {
    console.error('Refusing to write: no FIRESTORE_EMULATOR_HOST, so this would write to PRODUCTION.\n'
      + 'Add --production only after a backup and with the OK to write production.');
    process.exit(2);
  }
  return { write, emulator };
};

let dbPromise = null;
export const openDb = () => {
  if (!dbPromise) {
    dbPromise = (async () => {
      const emulator = process.env.FIRESTORE_EMULATOR_HOST;
      if (!emulator) return (await import('../../src/firebase.js')).db; // production project
      const { initializeApp } = await import('firebase/app');
      const { getFirestore, connectFirestoreEmulator } = await import('firebase/firestore');
      const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-scheduling-review' }, 'publish-scripts');
      const db = getFirestore(app);
      const [host, port] = emulator.split(':');
      connectFirestoreEmulator(db, host, Number(port));
      return db;
    })();
  }
  return dbPromise;
};

/** Every doc of a collection as { id → data }. */
export const readCollection = async (name) => {
  const { collection, getDocs } = await import('firebase/firestore');
  const snap = await getDocs(collection(await openDb(), name));
  const out = {};
  snap.forEach((d) => { out[d.id] = d.data(); });
  return out;
};

/** Merge-write { id → patch } in batches of 400. */
export const writeMerged = async (name, patches) => {
  const { doc, writeBatch } = await import('firebase/firestore');
  const db = await openDb();
  const entries = Object.entries(patches);
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(db);
    for (const [id, patch] of entries.slice(i, i + 400)) batch.set(doc(db, name, id), patch, { merge: true });
    await batch.commit();
  }
  return entries.length;
};

export const listSample = (items, max = 20) =>
  items.slice(0, max).map((x) => `  - ${x}`).join('\n') + (items.length > max ? `\n  ... and ${items.length - max} more` : '');
