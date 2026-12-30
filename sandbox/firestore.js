// sandbox/firestore.js — an in-browser stand-in for `firebase/firestore`.
//
// Used ONLY by `npm run dev:sandbox` (vite.config.js swaps the import when
// VITE_SANDBOX=1). It lets the live-mode screens (Find an exam on real-shaped
// cards, Edit / Review, Out of Scope, Entity Links, History, Change review)
// run on this computer with no connection to the real database: every read and
// write goes to a copy kept in this browser tab's localStorage.
//
// It implements just the parts of the Firestore API this app calls. It is not
// part of any production build.

import { seedSandbox } from './seed.js';

const STORAGE_KEY = 'srp-sandbox-db-v3';

// ---- values -----------------------------------------------------------------

export class Timestamp {
  constructor(ms) {
    this.ms = ms;
    this.seconds = Math.floor(ms / 1000);
    this.nanoseconds = (ms % 1000) * 1e6;
  }
  toDate() { return new Date(this.ms); }
  toMillis() { return this.ms; }
  static now() { return new Timestamp(Date.now()); }
  static fromDate(d) { return new Timestamp(d.getTime()); }
  static fromMillis(ms) { return new Timestamp(ms); }
}

const SERVER_TS = { __sentinel: 'serverTimestamp' };
const DELETE_FIELD = { __sentinel: 'deleteField' };
export const serverTimestamp = () => SERVER_TS;
export const deleteField = () => DELETE_FIELD;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Timestamp) && !(v instanceof Date);

const clone = (v) => {
  if (v instanceof Timestamp) return new Timestamp(v.ms);
  if (v instanceof Date) return new Timestamp(v.getTime());
  if (Array.isArray(v)) return v.map(clone);
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
  return v;
};

// Resolve sentinels and drop undefined, the way a server write would.
const resolveValue = (v) => {
  if (v === SERVER_TS) return Timestamp.now();
  if (v instanceof Date) return new Timestamp(v.getTime());
  if (v instanceof Timestamp) return new Timestamp(v.ms);
  if (Array.isArray(v)) return v.map(resolveValue);
  if (isPlain(v)) {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined || x === DELETE_FIELD) continue;
      out[k] = resolveValue(x);
    }
    return out;
  }
  return v;
};

// ---- storage ----------------------------------------------------------------

const encode = (v) => JSON.stringify(v, (_k, x) => (x instanceof Timestamp ? { __ts: x.ms } : x));
const decode = (s) => JSON.parse(s, (_k, x) => (x && typeof x === 'object' && typeof x.__ts === 'number' ? new Timestamp(x.__ts) : x));

const load = () => {
  try {
    if (new URLSearchParams(window.location.search).has('sandbox-reset')) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return decode(raw);
  } catch { /* fall through to a fresh seed */ }
  return null;
};

// { [collectionName]: { [docId]: data } }
let data = load();
if (!data) {
  data = {};
  for (const [coll, docs] of Object.entries(seedSandbox(Timestamp))) {
    data[coll] = {};
    for (const [id, d] of Object.entries(docs)) data[coll][id] = resolveValue(d);
  }
}

let saveTimer = null;
const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { window.localStorage.setItem(STORAGE_KEY, encode(data)); } catch { /* over quota: keep in memory only */ }
  }, 150);
};
persist();

// Handy from the browser console while testing.
if (typeof window !== 'undefined') {
  window.__sandboxDb = {
    get data() { return data; },
    reset() { window.localStorage.removeItem(STORAGE_KEY); window.location.reload(); },
  };
}

// ---- refs and queries -------------------------------------------------------

let autoId = 0;
const newId = () => `sbx${Date.now().toString(36)}${(autoId++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const getFirestore = () => ({ sandbox: true });
export const connectFirestoreEmulator = () => {};

export const collection = (_dbOrRef, ...path) => ({ kind: 'collection', path: path.join('/') });

export const doc = (first, ...rest) => {
  if (first && first.kind === 'collection') {
    return { kind: 'doc', coll: first.path, id: rest[0] ?? newId() };
  }
  const id = rest[rest.length - 1];
  const coll = rest.slice(0, -1).join('/');
  return { kind: 'doc', coll, id: String(id) };
};

export const orderBy = (field, dir = 'asc') => ({ op: 'orderBy', field, dir });
export const limit = (n) => ({ op: 'limit', n });
export const where = (field, cmp, value) => ({ op: 'where', field, cmp, value });
export const query = (source, ...constraints) => ({
  kind: 'query',
  path: source.path,
  constraints: [...(source.constraints || []), ...constraints],
});

const fieldOf = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const sortKey = (v) => (v instanceof Timestamp ? v.ms : v);
const compare = (a, b) => {
  const x = sortKey(a);
  const y = sortKey(b);
  if (x === y) return 0;
  if (x === undefined || x === null) return -1;
  if (y === undefined || y === null) return 1;
  return x < y ? -1 : 1;
};
const matches = (value, cmp, want) => {
  switch (cmp) {
    case '==': return compare(value, want) === 0;
    case '!=': return compare(value, want) !== 0;
    case '<': return compare(value, want) < 0;
    case '<=': return compare(value, want) <= 0;
    case '>': return compare(value, want) > 0;
    case '>=': return compare(value, want) >= 0;
    case 'in': return Array.isArray(want) && want.some((w) => compare(value, w) === 0);
    case 'array-contains': return Array.isArray(value) && value.some((v) => compare(v, want) === 0);
    default: return true;
  }
};

const docSnap = (coll, id) => {
  const stored = data[coll]?.[id];
  return {
    id,
    ref: { kind: 'doc', coll, id },
    exists: () => stored !== undefined,
    data: () => (stored === undefined ? undefined : clone(stored)),
    get: (field) => (stored === undefined ? undefined : clone(fieldOf(stored, field))),
    metadata: { fromCache: false, hasPendingWrites: false },
  };
};

const querySnap = (source) => {
  let rows = Object.keys(data[source.path] || {}).map((id) => docSnap(source.path, id));
  let max = Infinity;
  for (const c of source.constraints || []) {
    if (c.op === 'where') rows = rows.filter((r) => matches(fieldOf(data[source.path][r.id], c.field), c.cmp, c.value));
  }
  const orders = (source.constraints || []).filter((c) => c.op === 'orderBy');
  if (orders.length) {
    // Like Firestore, a document without the ordered field is left out.
    rows = rows.filter((r) => orders.every((o) => fieldOf(data[source.path][r.id], o.field) !== undefined));
    rows.sort((a, b) => {
      for (const o of orders) {
        const d = compare(fieldOf(data[source.path][a.id], o.field), fieldOf(data[source.path][b.id], o.field));
        if (d) return o.dir === 'desc' ? -d : d;
      }
      return 0;
    });
  }
  for (const c of source.constraints || []) if (c.op === 'limit') max = Math.min(max, c.n);
  if (rows.length > max) rows = rows.slice(0, max);
  return {
    docs: rows,
    size: rows.length,
    empty: rows.length === 0,
    metadata: { fromCache: false, hasPendingWrites: false },
    forEach: (fn) => rows.forEach((r) => fn(r)),
    docChanges: () => rows.map((r, i) => ({ type: 'added', doc: r, oldIndex: -1, newIndex: i })),
  };
};

// ---- listeners --------------------------------------------------------------

const listeners = new Set();
const snapFor = (target) => (target.kind === 'doc' ? docSnap(target.coll, target.id) : querySnap(target));
const collOf = (target) => (target.kind === 'doc' ? target.coll : target.path);

const notify = (colls) => {
  persist();
  // After the current task, like a server round trip, so a save's own promise
  // resolves before its listener fires.
  setTimeout(() => {
    for (const l of [...listeners]) {
      if (!listeners.has(l) || !colls.has(collOf(l.target))) continue;
      try { l.next(snapFor(l.target)); } catch (e) { console.error('[sandbox] listener failed', e); }
    }
  }, 0);
};

export const onSnapshot = (target, ...rest) => {
  const fns = rest.filter((x) => typeof x === 'function');
  const observer = rest.find((x) => x && typeof x === 'object' && typeof x.next === 'function');
  const next = observer ? observer.next.bind(observer) : fns[0];
  const l = { target, next };
  listeners.add(l);
  setTimeout(() => { if (listeners.has(l)) next(snapFor(target)); }, 30);
  return () => listeners.delete(l);
};

// ---- reads and writes -------------------------------------------------------

const tick = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 20));

export const getDoc = (ref) => tick(docSnap(ref.coll, ref.id));
export const getDocs = (source) => tick(querySnap(source));

const mergeInto = (target, patch) => {
  for (const [k, v] of Object.entries(patch)) {
    if (v === DELETE_FIELD) { delete target[k]; continue; }
    if (v === undefined) continue;
    if (isPlain(v) && v !== SERVER_TS) {
      if (!isPlain(target[k])) target[k] = {};
      mergeInto(target[k], v);
    } else {
      target[k] = resolveValue(v);
    }
  }
};

const applySet = (ref, value, options) => {
  data[ref.coll] ||= {};
  if (options && (options.merge || options.mergeFields)) {
    data[ref.coll][ref.id] ||= {};
    mergeInto(data[ref.coll][ref.id], value);
  } else {
    data[ref.coll][ref.id] = resolveValue(value);
  }
};

// updateDoc: top-level keys may be dotted paths; a plain object replaces the field.
const applyUpdate = (ref, patch) => {
  const target = data[ref.coll]?.[ref.id];
  if (!target) throw Object.assign(new Error(`[sandbox] No document to update: ${ref.coll}/${ref.id}`), { code: 'not-found' });
  for (const [path, v] of Object.entries(patch)) {
    const keys = path.split('.');
    let o = target;
    for (const k of keys.slice(0, -1)) { if (!isPlain(o[k])) o[k] = {}; o = o[k]; }
    const last = keys[keys.length - 1];
    if (v === DELETE_FIELD) delete o[last];
    else if (v !== undefined) o[last] = resolveValue(v);
  }
};

const applyDelete = (ref) => { if (data[ref.coll]) delete data[ref.coll][ref.id]; };

export const setDoc = async (ref, value, options) => {
  applySet(ref, value, options);
  notify(new Set([ref.coll]));
  return tick();
};
export const updateDoc = async (ref, patch) => {
  applyUpdate(ref, patch);
  notify(new Set([ref.coll]));
  return tick();
};
export const deleteDoc = async (ref) => {
  applyDelete(ref);
  notify(new Set([ref.coll]));
  return tick();
};
export const addDoc = async (collRef, value) => {
  const ref = { kind: 'doc', coll: collRef.path, id: newId() };
  applySet(ref, value);
  notify(new Set([ref.coll]));
  return tick(ref);
};

export const writeBatch = () => {
  const ops = [];
  const batch = {
    set: (ref, value, options) => { ops.push(() => applySet(ref, value, options)); ops.colls.add(ref.coll); return batch; },
    update: (ref, patch) => { ops.push(() => applyUpdate(ref, patch)); ops.colls.add(ref.coll); return batch; },
    delete: (ref) => { ops.push(() => applyDelete(ref)); ops.colls.add(ref.coll); return batch; },
    commit: async () => {
      ops.forEach((fn) => fn());
      notify(ops.colls);
      return tick();
    },
  };
  ops.colls = new Set();
  return batch;
};

export const runTransaction = async (_db, fn) => {
  const colls = new Set();
  const tx = {
    get: async (ref) => docSnap(ref.coll, ref.id),
    set: (ref, value, options) => { applySet(ref, value, options); colls.add(ref.coll); return tx; },
    update: (ref, patch) => { applyUpdate(ref, patch); colls.add(ref.coll); return tx; },
    delete: (ref) => { applyDelete(ref); colls.add(ref.coll); return tx; },
  };
  const result = await fn(tx);
  notify(colls);
  return result;
};
