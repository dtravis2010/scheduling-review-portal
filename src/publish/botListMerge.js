// botListMerge.js — make an "Export for bot" file safe to upload.
//
// The flow "Load THR Scheduling Knowledge (upload JSON)" finds each row by
// RowKey and overwrites every column the row body names. The list holds more
// than the cards: names added for the bot's matching, referral lines, wording
// added by hand since September. A plain export would erase that.
//
// mergeWithList() compares the export's rows with a fresh export of the list
// and keeps only changes that add to the list:
//   - new names (Aliases, and MatchKey while it fits in 255 characters);
//   - Scheduling / Clinical review text when the card's text still holds every
//     line the list has (only formatting differs, or the card adds lines);
//   - new rows whose names no list row already uses: returned apart (newRows,
//     newRowsRollback), so a person can check them before a second upload.
// Everything else that differs is "held": listed for a person to decide, and
// not sent. Title, record type, status, priority, audience, source and review
// note are never sent for a row the list already has.
//
// It also returns the undo file: the list's current values for every field it
// sends (new rows are set to Retired), in the same { k, t, b } format.

const up = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
const names = (...vals) => {
  const out = [];
  for (const v of vals) for (const n of String(v ?? '').split(/[|\n]/)) { const t = up(n); if (t) out.push(t); }
  return out;
};
// The bot matches names as normToken() in src/botExport.js makes them (kept in
// step here: that file can't be imported by the node scripts).
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const tok = (v) => String(v ?? '').replace(ZERO_WIDTH, '').toUpperCase().replace(/[^A-Z0-9/\-\s]/g, '').replace(/\s+/g, ' ').trim();
const tokens = (...vals) => names(...vals).map(tok).filter(Boolean);
const codes = (v) => (Array.isArray(v) ? v : (v && Array.isArray(v.results) ? v.results : [])).map(up).filter(Boolean);
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// The list's older text format, as the site writes it: pipe tables become
// "- " lines, and the shared notes heading loses "(all performing entities)".
// Any other note on that heading (say "(THA only)") is kept, so it counts as
// a line the card would drop. Only for comparing.
const listLines = (text) => {
  const out = [];
  let table = null;
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const s = raw.trim();
    if (!s) continue;
    if (/^Visit Type \| Code \|/i.test(s)) { out.push('VISIT TYPES:'); table = 'visit'; continue; }
    if (/^Orderable Name \| Contrast \| Epic ID$/i.test(s)) { table = 'epic'; continue; }
    if (/^Shared entity notes(?: \(all performing entities\))?:$/i.test(s)) { out.push('SHARED ENTITY NOTES:'); table = 'shared'; continue; }
    if (/^Epic orderables:$/i.test(s)) { out.push('EPIC ORDERABLES:'); table = null; continue; }
    if (table === 'visit' && s.includes('|')) {
      const [name, code, cpt, contrast, ...rest] = s.split('|').map((c) => c.trim());
      const instr = rest.join(' | ');
      out.push(up(['-', name, code && `(${code})`, cpt && `CPT ${cpt}`, contrast && `— ${contrast}`, instr && `— ${instr}`].filter(Boolean).join(' ')));
      continue;
    }
    if (table === 'epic' && s.includes('|')) {
      const [name, contrast, id] = s.split('|').map((c) => c.trim());
      out.push(up(['-', name, contrast && `(${contrast})`, id].filter(Boolean).join(' ')));
      continue;
    }
    out.push(up(table === 'shared' && !s.startsWith('- ') ? `- ${s}` : s));
  }
  return out;
};
const siteLines = (text) => String(text ?? '').split('\n').map(up).filter((l) => l && l !== '-');
const cutOff = (text) => /(?:\.\.\.|…)\s*$/m.test(String(text ?? ''));

// How the card's text relates to the list's: 'same' (maybe formatted
// differently), 'adds' (every list line is still there, in the same order,
// as many times, with new lines between), or 'drops'.
export const compareText = (listText, siteText) => {
  const L = listLines(listText);
  const S = siteLines(siteText);
  const missing = [];
  let i = 0;
  for (const l of L) {
    const at = S.indexOf(l, i);
    if (at < 0) missing.push(l);
    else i = at + 1;
  }
  if (missing.length) return { kind: 'drops', missing };
  return { kind: L.length === S.length ? 'same' : 'adds', missing: [] };
};

const exceptionLines = (text) => String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map(up).filter(Boolean).sort();

const MATCHKEY_MAX = 255;
const listStamp = (exportDate) => `${exportDate}T06:00:00Z`;
const short = (v, n = 300) => { const s = Array.isArray(v) ? v.join(', ') : String(v ?? ''); return s.length > n ? `${s.slice(0, n)}…` : s; };

/**
 * @param {object} p
 * @param {object[]} p.rows       buildBotPayload().rows (or the parsed bodies of a Bot_Rows file)
 * @param {object[]} p.listItems  items of a fresh THR Scheduling Knowledge export
 * @param {string}   p.exportDate YYYY-MM-DD
 * @returns {{ payload, rollback, newRows, newRowsRollback, sent, held, unchanged, counts }}
 */
export const mergeWithList = ({ rows, listItems, exportDate }) => {
  const byKey = new Map();
  // Normalised name -> the list row (or, once sent, the site row) that answers to it.
  const nameOwner = new Map();
  for (const it of listItems || []) {
    if (it?.RowKey) byKey.set(it.RowKey, it);
    for (const n of tokens(it?.Title, it?.Aliases, it?.MatchKey)) if (!nameOwner.has(n)) nameOwner.set(n, it);
  }
  // With no list rows to compare against, every card would look new and its
  // full row would be sent: refuse instead.
  if (!byKey.size) throw new Error('The list file has no rows with a RowKey, so it is not a usable copy of the bot’s list.');
  const payload = [];
  const rollback = [];
  const newRows = [];
  const newRowsRollback = [];
  const sent = [];
  const held = [];
  const unchanged = [];
  const hold = (row, it, field, reason, listValue, siteValue) => held.push({
    RowKey: row.RowKey, Title: it?.Title || row.Title, field, reason,
    list: short(listValue), site: short(siteValue), listModified: String(it?.Modified || '').slice(0, 10),
  });

  for (const row of rows || []) {
    const it = byKey.get(row.RowKey);
    if (!it) {
      const own = [...new Set(tokens(row.Title, row.Aliases, row.MatchKey))];
      const clash = own.map((n) => nameOwner.get(n)).find(Boolean);
      if (clash) { hold(row, null, 'new row', `a list row already uses this name: ${clash.Title} (${clash.RecordType || 'new row'}, ${clash.Status || 'not sent'}, ${clash.RowKey || 'no key'})`, '', row.Title); continue; }
      for (const n of own) nameOwner.set(n, row);
      const body = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));
      newRows.push({ k: row.RowKey, t: row.Title, b: JSON.stringify(body) });
      newRowsRollback.push({ k: row.RowKey, t: row.Title, b: JSON.stringify({ Status: 'Retired' }) });
      continue;
    }

    const body = {};
    const undo = {};
    const put = (f, v) => { body[f] = v; undo[f] = it[f] ?? null; };

    // Fields the list owns: reported when the card disagrees, never sent.
    if (up(row.Title) !== up(it.Title)) hold(row, it, 'Title', 'the card names the exam differently', it.Title, row.Title);
    if (row.RecordType !== it.RecordType) hold(row, it, 'RecordType', 'different kind of row', it.RecordType, row.RecordType);
    if (row.RecordType === 'Exam' && row.Modality && up(row.Modality) !== up(it.Modality)) hold(row, it, 'Modality', 'different modality', it.Modality, row.Modality);
    if (row.Status && row.Status !== it.Status) hold(row, it, 'Status', 'the status is changed in the list, not by an upload', it.Status, row.Status);

    // Names: only added, never removed. Compared the way the bot matches them
    // (normalised), so "CT HEAD (STROKE)" and "CT HEAD STROKE" are one name.
    const have = new Set(tokens(it.Title, it.Aliases, it.MatchKey));
    const fresh = [];
    const seen = new Set();
    for (const n of names(row.Title, row.Aliases)) {
      const t = tok(n);
      if (t && !have.has(t) && !seen.has(t)) { seen.add(t); fresh.push([n, t]); }
    }
    // A name another row already answers to (in the list, or sent for another
    // row in this file) would make the two rows compete.
    const taken = fresh.filter(([, t]) => nameOwner.has(t) && nameOwner.get(t) !== it);
    if (taken.length) hold(row, it, 'Aliases', 'names another row already uses', taken.map(([n, t]) => `${n} (${nameOwner.get(t).Title})`).join(' / '), '');
    const added = fresh.filter(([, t]) => !nameOwner.has(t) || nameOwner.get(t) === it);
    if (added.length) {
      for (const [, t] of added) nameOwner.set(t, it);
      put('Aliases', [...names(it.Aliases), ...added.map(([n]) => n)].filter((n, i, a) => a.indexOf(n) === i).join('|'));
      if (it.MatchKey) {
        const mk = `${String(it.MatchKey).replace(/\|+$/, '')}|${added.map(([, t]) => t).join('|')}|`;
        if (mk.length <= MATCHKEY_MAX) put('MatchKey', mk);
      }
    }

    if (row.RecordType === 'Exam') {
      if (!sameSet(codes(row.OfferedAt), codes(it.OfferedAt))) {
        const L = codes(it.OfferedAt);
        const S = codes(row.OfferedAt);
        hold(row, it, 'OfferedAt', 'card and list disagree on which facilities offer it',
          `only in list: ${L.filter((c) => !S.includes(c)).join(', ') || '-'}`, `only on card: ${S.filter((c) => !L.includes(c)).join(', ') || '-'}`);
      }
      const le = exceptionLines(it.EntityExceptions);
      const se = exceptionLines(row.EntityExceptions);
      if (le.join('\n') !== se.join('\n')) {
        hold(row, it, 'EntityExceptions', cutOff(row.EntityExceptions) ? 'facility notes differ (some card notes are cut off with "...")' : 'facility notes differ',
          le.filter((l) => !se.includes(l)).join(' / '), se.filter((l) => !le.includes(l)).join(' / '));
      }
      if (row.Contrast && up(row.Contrast) !== up(it.Contrast)) hold(row, it, 'Contrast', 'different contrast', it.Contrast, row.Contrast);
    }

    for (const f of ['SchedulingInstructions', 'ClinicalReviewNotes']) {
      if (!row[f]) {
        if (row.RecordType === 'Exam' && String(it[f] ?? '').trim()) hold(row, it, f, 'the card has no text here, the list does', it[f], '');
        continue;
      }
      const c = compareText(it[f], row[f]);
      if (c.kind === 'same') continue;
      if (c.kind === 'drops') { hold(row, it, f, 'the card text would remove lines the list has', c.missing.join(' / '), ''); continue; }
      if (cutOff(row[f])) { hold(row, it, f, 'the card text has a cut-off line', '', row[f]); continue; }
      put(f, row[f]);
    }
    // Out of scope answers from the site are a fixed sentence; the list's own wording stays.

    const fields = Object.keys(body);
    if (!fields.length) { unchanged.push(row.RowKey); continue; }
    put('LastVerified', listStamp(exportDate));
    payload.push({ k: it.RowKey, t: it.Title, b: JSON.stringify(body) });
    rollback.push({ k: it.RowKey, t: it.Title, b: JSON.stringify(undo) });
    sent.push({ RowKey: it.RowKey, Title: it.Title, fields });
  }

  const count = (arr, key) => arr.reduce((a, x) => { a[x[key]] = (a[x[key]] || 0) + 1; return a; }, {});
  const rowsHeld = new Set(held.map((h) => h.RowKey)).size;
  return {
    payload, rollback, newRows, newRowsRollback, sent, held, unchanged,
    counts: {
      rows: (rows || []).length, send: payload.length, newRows: newRows.length,
      unchanged: unchanged.length, rowsWithHeldItems: rowsHeld, heldByField: count(held, 'field'),
    },
  };
};

const HELD_COLUMNS = ['RowKey', 'Title', 'field', 'reason', 'list', 'site', 'listModified'];
// A cell that starts like a formula (= + - @) gets a leading apostrophe, so a
// spreadsheet shows it as text and never runs it.
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The held items as CSV (with a byte-order mark so Excel reads it as UTF-8). */
export const heldToCsv = (held) =>
  `\ufeff${[HELD_COLUMNS.join(','), ...(held || []).map((h) => HELD_COLUMNS.map((c) => csvCell(h[c])).join(','))].join('\n')}\n`;
