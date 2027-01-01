// botExport.js — "Export for bot".
// Turns the portal's cards + Out-of-Scope list into rows for the SharePoint list
// "THR Scheduling Knowledge" (the one store the THR Connect bot reads). The file it
// produces is uploaded to the Power Automate flow "Load THR Scheduling Knowledge
// (upload JSON)", which creates or updates rows by RowKey. Rules, reference terms,
// sites and entity rules are NOT exported here (the portal does not own them), so
// those rows in the list are never touched by this file.
//
// Row shape, key derivation and the Entity-exceptions grammar mirror
// outputs/2026-09-17_one_list_design/load/validate_and_merge.py in the bot repo —
// keep the two in step.

import { parseCard, parseCRCard } from './cardParser';
import { OOS_MODALITY_NAME } from './modalities';
import NAME_MAP from './botExportNameMap.json';

// Portal card names were seeded from the Test list; the bot list uses the Entity Master's
// canonical titles. This map (from the entity-master sync decisions) keeps RowKeys aligned so
// a portal export UPDATES the migrated row instead of creating a near-duplicate.
const normName = (v) => String(v || '').replace(ZERO_WIDTH_SRC, '').toUpperCase().trim().replace(/_(SCH|CR)$/, '').replace(/[^A-Z0-9]+/g, ' ').trim();
const canonicalTitle = (name) => NAME_MAP[normName(name)] || null;

export const CODES = [
  'THA', 'THAL', 'THAMH', 'THAZ', 'THB', 'THC', 'THD', 'THDN', 'THF', 'THFM',
  'THFW', 'THHEB', 'THK', 'THP', 'THPS', 'THRW', 'THS', 'THSW', 'THWP', 'THPPIC',
];
const CODE_SET = new Set(CODES);
const ENTITY_ALIASES = {
  AMH: 'THAMH', ARLINGTON: 'THAMH', 'ARLINGTON MEMORIAL': 'THAMH',
  HEB: 'THHEB', BEDFORD: 'THHEB',
  PLANO: 'THP', 'PRESBY PLANO': 'THP',
  PPIC: 'THPPIC', PIC: 'THPPIC', 'PLANO PIC': 'THPPIC', 'PLANO PEDIATRIC': 'THPPIC',
  'PLANO PEDIATRIC IMAGING CENTER': 'THPPIC', PLANOPEDIATRICIMAGINGCENTER: 'THPPIC', THPLANOPEDIATRICIMAGINGCENTER: 'THPPIC',
  BURLESON: 'THB', THBURLESON: 'THB',
  PRESBY: 'THD', 'PRESBY DALLAS': 'THD', DALLAS: 'THD',
  DENTON: 'THDN', ALLEN: 'THA', ALLIANCE: 'THAL', AZLE: 'THAZ', CLEBURNE: 'THC',
  FRISCO: 'THF', 'FLOWER MOUND': 'THFM', 'FORT WORTH': 'THFW', FW: 'THFW', HARRIS: 'THFW',
  KAUFMAN: 'THK', ROCKWALL: 'THRW', STEPHENVILLE: 'THS', SOUTHWEST: 'THSW',
  PROSPER: 'THPS', THPROSPER: 'THPS', 'WILLOW PARK': 'THWP', WILLOWPARK: 'THWP', THWILLOWPARK: 'THWP',
};

// Portal ModalityId → list Modality choice. Name prefixes refine it below.
const LIST_MODALITY = { 1: 'CT', 2: 'MRI', 3: 'Fluoro/GI', 4: 'US Vascular', 5: 'US General', 6: 'Mammo/Breast', 7: 'NM', 8: 'IR' };
const MODALITY_CHOICES = new Set(['All', 'CT', 'CTA', 'MRI', 'MRA', 'US General', 'US Vascular', 'Mammo/Breast', 'NM', 'PET', 'Fluoro/GI', 'X-ray', 'DEXA', 'IR', 'Cardiac', 'Other']);

const ZERO_WIDTH_SRC = /\u200B|\u200C|\u200D|\uFEFF/g;
const ZERO_WIDTH = ZERO_WIDTH_SRC;
const BLOCK_TAG = /<\s*\/?\s*(?:br|p|div|li|tr|h[1-6]|ul|ol|table|thead|tbody)\b[^>]*>/gi;
const MD_LINK = /\[([^\]]+)\]\([^)]*\)/g;

// Plain text only: block tags → newline, entities decoded, zero-width dropped, whitespace collapsed.
export const cleanText = (value) => {
  if (value === null || value === undefined) return '';
  let s = String(value).replace(ZERO_WIDTH, '').replace(/\r\n?/g, '\n').replace(BLOCK_TAG, '\n');
  // DOMParser builds an inert document: unlike innerHTML on a live element it
  // never fetches the cards' <img> sources or runs inline handlers. Same text.
  const parsed = new DOMParser().parseFromString(s, 'text/html');
  s = (parsed.body?.textContent || '').replace(ZERO_WIDTH, '').replace(/\u00A0/g, ' ').replace(MD_LINK, '$1');
  const out = [];
  for (const raw of s.split('\n')) {
    const ln = raw.replace(/[ \t\f\v]+/g, ' ').trim();
    if (ln === '' && out.length && out[out.length - 1] === '') continue;
    out.push(ln);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  while (out.length && out[0] === '') out.shift();
  return out.join('\n');
};

export const slug = (text) => String(text).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const normToken = (phrase) => String(phrase).replace(ZERO_WIDTH, '').toUpperCase().replace(/[^A-Z0-9/\-\s]/g, '').replace(/\s+/g, ' ').trim();
export const mapCode = (tok) => {
  const t = String(tok || '').trim().toUpperCase().replace(/\s+/g, ' ').replace(/^\.+|\.+$/g, '');
  if (CODE_SET.has(t)) return t;
  return ENTITY_ALIASES[t] || null;
};

const today = () => new Date().toISOString().slice(0, 10);

// One detail string for an exceptions line: no newlines, no ' - ' / ' -> ' that the
// grammar would read as separators, ≤ 200 chars is the design's soft limit.
const detail = (text) => cleanText(text).replace(/\n+/g, '; ').replace(/\s+(?:-|--|—)\s+/g, ', ').replace(/\s*(?:->|→)\s*/g, ' to ').trim();

const refineModality = (name, base) => {
  const n = (name || '').toUpperCase();
  if (/^CTA\b/.test(n)) return 'CTA';
  if (/^(MRA|MRV)\b/.test(n)) return 'MRA';
  if (/^(DEXA|BONE DENSITY|DXA)\b/.test(n)) return 'DEXA';
  if (/^(NM|NUC)\b/.test(n)) return 'NM';
  if (/^PET\b/.test(n)) return 'PET';
  if (/^(MAMMO|MAMMOGRAM|BREAST|BC |US BREAST)/.test(n)) return 'Mammo/Breast';
  if (/^(XR|X-RAY|XRAY)\b/.test(n)) return 'X-ray';
  return MODALITY_CHOICES.has(base) ? base : 'Other';
};

const contrastChoice = (values) => {
  const vs = [...new Set(values.map(v => cleanText(v).toUpperCase()).filter(Boolean))];
  if (vs.length === 0) return '';
  const cls = (v) => {
    if (/W\s*\/\s*WO|WWO|WITH\s*(AND|&)\s*WITHOUT|WITHOUT\b.*\bWITH\b|\bWITH\b.*\bWITHOUT/.test(v)) return 'With & without';
    if (/^(WO|W\/O|WITHOUT|NO CONTRAST|NONE)\b/.test(v)) return 'Without';
    if (/^(W|WITH)\b/.test(v)) return 'With';
    if (/PER ORDER|AS ORDERED/.test(v)) return 'Per order';
    return null;
  };
  const mapped = [...new Set(vs.map(cls))];
  if (mapped.length === 1 && mapped[0]) return mapped[0];
  if (mapped.length > 1 && !mapped.includes(null)) return 'Per order';
  return '';
};

const matchKey = (title, aliasesLine1) => {
  const toks = [];
  const seen = new Set();
  for (const p of [title, ...String(aliasesLine1 || '').split('|')]) {
    const t = normToken(p);
    if (t && !seen.has(t)) { seen.add(t); toks.push(t); }
  }
  const mk = `|${toks.join('|')}|`;
  return mk.length > 255 ? '' : mk;
};

const baseNameOf = (procedure) => String(procedure || '').replace(/\/+/g, '-').replace(/_(SCH|CR)$/, '');

// ---------- Exam rows from the portal's SCH/CR card pairs ----------
const buildExamRow = (base, schHtml, crHtml, exportDate, modalityId, { useCanonical = true } = {}) => {
  const issues = [];
  const warnings = [];
  const parsed = parseCard(schHtml || '');
  let cr = null;
  try { cr = crHtml ? parseCRCard(crHtml) : null; } catch { cr = null; }

  const name = cleanText(parsed.procedureName || base).toUpperCase().replace(/\n.*/s, '').trim() || base.toUpperCase();
  const canon = useCanonical ? canonicalTitle(parsed.procedureName || base) : null;
  const title = canon || name;
  const modality = refineModality(title, LIST_MODALITY[modalityId] || (MODALITY_CHOICES.has(parsed.modality) ? parsed.modality : ''));

  if (parsed.outOfScope) {
    const answer = cleanText(parsed.outOfScopeReason) || `${name} is out of scope for Enterprise Scheduling at all entities — transfer to the entity schedulers.`;
    return {
      row: {
        Title: title, RecordType: 'Out of scope', Modality: modality, Aliases: [...new Set([title, name])].join('|'),
        Answer: answer, Audience: 'Both', Priority: 1, Status: 'Active', LastVerified: exportDate,
        SourceDocument: `Portal card ${base} (OOS banner, exported ${exportDate})`,
        RowKey: `OOS-${slug(title)}`, MatchKey: matchKey(title, [...new Set([title, name])].join('|')),
      }, issues,
    };
  }

  // Aliases: the name plus every visit type and Epic orderable name on the card.
  const aliasSet = new Set([title, name]);
  for (const o of parsed.orderOptions || []) { const v = normToken(o.visitType); if (v) aliasSet.add(v); }
  for (const o of (cr && cr.epicOrderables) || []) { const v = normToken(o.orderableName); if (v) aliasSet.add(v); }
  const aliases = [...aliasSet].join('|');

  // Entity matrix → Offered at pills + exception lines (grammar: CODE: VERB - detail -> referral).
  const offered = [];
  const lines = [];
  for (const m of parsed.entityMatrix || []) {
    const code = mapCode(m.entity);
    if (!code) { issues.push(`unknown entity code "${m.entity}"`); continue; }
    const note = detail(m.notes || '');
    if (m.performs === 'YES') {
      offered.push(code);
      if (note) lines.push(`${code}: RESTRICTED - ${note}`);
    } else if (m.performs === 'OOS') {
      const extra = /^TRANSFER TO (THE )?ENTIT(Y|IES)\.?$/i.test(note) ? '' : note;
      lines.push(`${code}: ENTITY SCHEDULES${extra ? ` - ${extra}` : ''} -> transfer to entity schedulers`);
    } else if (note) {
      // The note is a reason, not a referral: after "->" the list expects entity codes.
      lines.push(`${code}: NOT OFFERED - ${note}`);
    }
    if (note.length > 200) warnings.push(`${code} note > 200 chars`);
  }
  offered.sort((a, b) => CODES.indexOf(a) - CODES.indexOf(b));
  lines.sort();

  // Scheduling instructions: description, visit types, shared entity notes (plain text).
  const sched = [];
  const desc = cleanText(parsed.modalityDescription || '');
  if (desc) sched.push(desc);
  if ((parsed.orderOptions || []).length) {
    sched.push('Visit types:');
    for (const o of parsed.orderOptions) {
      const parts = [cleanText(o.visitType), o.code ? `(${cleanText(o.code)})` : '', o.cpt ? `CPT ${cleanText(o.cpt)}` : '', o.contrast ? `— ${cleanText(o.contrast)}` : '', o.instructions ? `— ${cleanText(o.instructions)}` : ''];
      sched.push(`- ${parts.filter(Boolean).join(' ')}`);
    }
  }
  if ((parsed.sharedEntityNotes || []).length) {
    sched.push('Shared entity notes:');
    for (const b of parsed.sharedEntityNotes) sched.push(`- ${cleanText(b)}`);
  }

  // Clinical review notes: Standard CR Notes + Epic orderables + tip sheets (plain text).
  // The card's overview paragraph comes first (the list rows have always led with it).
  const crn = [];
  if (cr) {
    // Overview banner, description paragraph and Standard CR notes, in card order, each once.
    for (const part of [cr.modalityDescription, cr.description, cr.standardCRNotes]) {
      const text = cleanText(part || '');
      if (text && !crn.includes(text)) crn.push(text);
    }
    const orderables = (cr.epicOrderables || [])
      .map((o) => [cleanText(o.orderableName), o.contrast ? `(${cleanText(o.contrast)})` : '', o.epicId ? cleanText(o.epicId) : ''].filter(Boolean).join(' '))
      .filter(Boolean);
    if (orderables.length) {
      crn.push('Epic orderables:');
      for (const o of orderables) crn.push(`- ${o}`);
    }
    if ((cr.tipSheets || []).length) {
      crn.push('Pertinent tip sheets:');
      for (const t of cr.tipSheets) crn.push(`- ${cleanText(t.title)}`);
    }
  }

  const contrast = contrastChoice((parsed.orderOptions || []).map(o => o.contrast));
  if (!offered.length && !lines.length) issues.push('no entity offers it and no exception lines');

  const row = {
    Title: title, RecordType: 'Exam', Modality: modality, Aliases: aliases,
    OfferedAt: offered, EntityExceptions: lines.join('\n'),
    SchedulingInstructions: sched.join('\n'), ClinicalReviewNotes: crn.join('\n'),
    Audience: 'Both', Priority: 500, LastVerified: exportDate,
    SourceDocument: `Portal cards ${base}_SCH / ${base}_CR (exported ${exportDate})`,
    RowKey: `EXAM-${slug(title)}`, MatchKey: matchKey(title, aliases),
    Status: issues.length ? 'Needs review' : 'Active',
    ReviewNote: [...issues, ...warnings].join('; ').slice(0, 255),
  };
  if (contrast) row.Contrast = contrast;
  if (!row.MatchKey) row.ReviewNote = [row.ReviewNote, 'MatchKey overflow — stage-3 scan'].filter(Boolean).join('; ').slice(0, 255);
  return { row, issues };
};

// ---------- Out-of-scope rows from the portal's OOS list ----------
const buildOosRows = (oosProcedures, exportDate) => {
  const rows = [];
  for (const [key, v] of Object.entries(oosProcedures || {})) {
    const name = cleanText(v?.name || key).toUpperCase();
    if (!name) continue;
    const bucket = OOS_MODALITY_NAME[v?.modalityId] || '';
    const modality = refineModality(name, LIST_MODALITY[v?.modalityId] || (bucket === 'CT' ? 'CT' : 'Other'));
    rows.push({
      Title: name, RecordType: 'Out of scope', Modality: modality, Aliases: name,
      Answer: `Out of scope for Enterprise Scheduling. ${name} is scheduled by the entity — transfer to the entity schedulers.`,
      Audience: 'Both', Priority: 1, Status: 'Active', LastVerified: exportDate,
      SourceDocument: `Portal Out of Scope list (exported ${exportDate})`,
      RowKey: `OOS-${slug(name)}`, MatchKey: matchKey(name, name),
    });
  }
  return rows;
};

// ---------- Payload for the load flow: [{k, t, b}] ----------
const toPayload = (rows) => rows.map(r => {
  const body = {};
  for (const [k, v] of Object.entries(r)) {
    if (v === '' || v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    body[k] = v;
  }
  return { k: r.RowKey, t: r.Title, b: JSON.stringify(body) };
});

/**
 * Build the bot payload from the live Firestore state.
 * @returns {{ payload: Array<{k:string,t:string,b:string}>, stats: object }}
 */
export const buildBotPayload = ({ dbProcedures, oosProcedures }) => {
  const exportDate = today();
  const groups = new Map();
  for (const p of dbProcedures || []) {
    if (!p?.Procedure || !/_(SCH|CR)$/.test(p.Procedure)) continue;
    const base = baseNameOf(p.Procedure);
    if (base === 'OUT_OF_SCOPE_PROCEDURES') continue; // folded OOS row — the OOS list is the source
    const g = groups.get(base) || { sch: '', cr: '', modalityId: null };
    if (p.ModalityId && !g.modalityId) g.modalityId = p.ModalityId;
    if (p.Procedure.endsWith('_SCH')) g.sch = p.Scheduling_x0020_Instructions || '';
    else g.cr = p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions || '';
    groups.set(base, g);
  }
  const rows = [];
  const skipped = [];
  const merges = [];
  const separated = [];
  const seenKeys = new Set();
  const sourceOf = new Map(); // RowKey -> { base, g, ownName } so a row can be rebuilt
  const ownNameOf = (base, g) => buildExamRow(base, g.sch, g.cr, exportDate, g.modalityId, { useCanonical: false }).row.Title;
  for (const [base, g] of groups) {
    if (!g.sch) { skipped.push(`${base}: no SCH card`); continue; }
    try {
      let { row } = buildExamRow(base, g.sch, g.cr, exportDate, g.modalityId);
      const existing = rows.find(r => r.RowKey === row.RowKey);
      if (existing) {
        // Two different portal cards map to one canonical title (e.g. MRA ABDOMEN and
        // MRA ABDOMEN W RUNOFF). Folding them kept only one card's availability, so keep
        // them as separate rows: the card whose own name is the title keeps it (else the
        // first one), and the other is exported under its own card name.
        const src = sourceOf.get(existing.RowKey);
        const newOwn = ownNameOf(base, g);
        if (newOwn === existing.Title && src && src.ownName !== existing.Title) {
          const moved = buildExamRow(src.base, src.g.sch, src.g.cr, exportDate, src.g.modalityId, { useCanonical: false }).row;
          if (!seenKeys.has(moved.RowKey)) {
            rows[rows.indexOf(existing)] = moved;
            seenKeys.add(moved.RowKey);
            sourceOf.set(moved.RowKey, src);
            sourceOf.set(row.RowKey, { base, g, ownName: newOwn });
            rows.push(row);
            separated.push(`${src.base} -> ${moved.Title}`);
            continue;
          }
        } else {
          const own = buildExamRow(base, g.sch, g.cr, exportDate, g.modalityId, { useCanonical: false }).row;
          if (!seenKeys.has(own.RowKey)) {
            seenKeys.add(own.RowKey);
            sourceOf.set(own.RowKey, { base, g, ownName: newOwn });
            rows.push(own);
            separated.push(`${base} -> ${own.Title}`);
            continue;
          }
        }
        // Same name twice: keep the first card's content, fold the second card's names into Aliases.
        const merged = [...new Set([...existing.Aliases.split('|'), ...row.Aliases.split('|')].filter(Boolean))];
        existing.Aliases = merged.join('|');
        existing.MatchKey = matchKey(existing.Title, existing.Aliases);
        existing.SourceDocument += `; also ${base}_SCH / ${base}_CR`;
        merges.push(`${base} -> ${existing.Title}`);
        continue;
      }
      seenKeys.add(row.RowKey);
      sourceOf.set(row.RowKey, { base, g, ownName: ownNameOf(base, g) });
      rows.push(row);
    } catch (err) {
      skipped.push(`${base}: ${err?.message || err}`);
    }
  }
  for (const r of buildOosRows(oosProcedures, exportDate)) {
    if (seenKeys.has(r.RowKey)) { skipped.push(`${r.Title}: OOS duplicate of an exam row`); continue; }
    seenKeys.add(r.RowKey);
    rows.push(r);
  }
  const stats = {
    exams: rows.filter(r => r.RecordType === 'Exam').length,
    outOfScope: rows.filter(r => r.RecordType === 'Out of scope').length,
    needsReview: rows.filter(r => r.Status === 'Needs review').length,
    skipped,
    merges,
    separated,
    exportDate,
  };
  return { payload: toPayload(rows), rows, stats };
};

export const downloadJson = (obj, fileName) => {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
