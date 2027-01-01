// listFile.js — read a copy of the bot's list (THR Scheduling Knowledge) that
// a supervisor exported from SharePoint, so the export can be checked against it.
//
// Accepts the CSV from SharePoint's "Export to CSV" (column display names such
// as "Offered at" or internal names such as "OfferedAt") and the JSON the site
// owner's tools write ({ items: [...] } or an array of rows).

// Column name, letters and digits only, lower case -> the list's internal name.
const COLUMNS = {
  title: 'Title', rowkey: 'RowKey', recordtype: 'RecordType', category: 'Category', modality: 'Modality',
  entity: 'Entity', aliases: 'Aliases', matchkey: 'MatchKey', priority: 'Priority', offeredat: 'OfferedAt',
  entityexceptions: 'EntityExceptions', contrast: 'Contrast', orderrules: 'OrderRules',
  schedulinginstructions: 'SchedulingInstructions', clinicalreviewnotes: 'ClinicalReviewNotes', answer: 'Answer',
  audience: 'Audience', status: 'Status', lastverified: 'LastVerified', reviewnote: 'ReviewNote', modified: 'Modified',
};

/** Columns the check cannot do without, with the name SharePoint shows. */
export const NEEDED_COLUMNS = [
  ['RowKey', 'RowKey'], ['Title', 'Title'], ['RecordType', 'Record type'], ['Aliases', 'Aliases'],
  ['OfferedAt', 'Offered at'], ['EntityExceptions', 'Entity exceptions'],
  ['SchedulingInstructions', 'Scheduling instructions'], ['ClinicalReviewNotes', 'Clinical review notes'], ['Status', 'Status'],
  // Without these the undo file could not put them back, and a name held only in MatchKey would be missed.
  ['MatchKey', 'MatchKey'], ['LastVerified', 'Last verified'],
];

const key = (name) => COLUMNS[String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '')] || null;

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
};

// Multi-choice cells: a JSON/REST array, or text separated by ; , or ;# (SharePoint).
const choices = (v) => {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (v && Array.isArray(v.results)) return choices(v.results);
  return String(v ?? '').split(/;#|[;,\n]/).map((x) => x.trim()).filter(Boolean);
};

const normalise = (raw) => {
  const item = {};
  for (const [name, value] of Object.entries(raw || {})) {
    const k = key(name);
    if (k && !(k in item)) item[k] = value === '' ? null : value;
  }
  if ('OfferedAt' in item) item.OfferedAt = choices(item.OfferedAt);
  return item;
};

/**
 * @returns {{ items, exportedAt, missing: string[], error: string }}
 * `missing` holds the SharePoint names of needed columns the file lacks.
 */
export const parseListFile = (text, fileName = '') => {
  const fail = (error) => ({ items: [], exportedAt: null, missing: [], error });
  let raws;
  let exportedAt = null;
  let columns;
  const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return fail('The file is empty.');
  if (/\.json$/i.test(fileName) || /^[[{]/.test(trimmed)) {
    let json;
    try { json = JSON.parse(trimmed); } catch { return fail('The file could not be read as JSON.'); }
    raws = Array.isArray(json) ? json : (json.items || json.value || []);
    exportedAt = Array.isArray(json) ? null : json.exportedAt || null;
    if (!Array.isArray(raws)) return fail('The file has no rows.');
    // A download from this site's "Export for bot" is not the list.
    if (raws.length && 'k' in raws[0] && 'b' in raws[0]) return fail('This is a file from this site’s “Export for bot”, not the bot’s list.');
    columns = new Set(raws.flatMap((r) => Object.keys(r || {}).map(key).filter(Boolean)));
  } else {
    const rows = parseCsv(trimmed);
    if (rows.length < 2) return fail('The file has no rows.');
    const head = rows[0];
    raws = rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
    columns = new Set(head.map(key).filter(Boolean));
  }
  const missing = NEEDED_COLUMNS.filter(([k]) => !columns.has(k)).map(([, shown]) => shown);
  const items = raws.map(normalise).filter((it) => it.Title || it.RowKey);
  if (!missing.length && !items.some((it) => it.RecordType === 'Exam' && it.RowKey)) {
    return { items: [], exportedAt, missing: [], error: 'The file has no exam rows, so it does not look like the bot’s list.' };
  }
  return { items, exportedAt, missing, error: '' };
};
