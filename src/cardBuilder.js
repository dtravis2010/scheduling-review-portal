// cardBuilder.js
// Build v12 card HTML from a structured object. Two card kinds:
//   - SCH (Scheduling Instructions) — Order Options + Shared Entity Notes + Entity Matrix
//                                     + STAT/ASAP/Special Needs callouts
//   - CR  (Clinical Review Notes)   — Epic Orderables + Pertinent Tip Sheets
//                                     + Standard CR Notes + Entity Matrix
// Both share Header / Modality banner / Entity Matrix / Report footer.
//
// IMPORTANT: SharePoint requires colons in inline styles to be encoded as &#58;
// (otherwise it strips them). This builder handles that automatically.

import { keptWording, LINK_RE, unescapeLabel } from './performsText.js';

const C = '&#58;';

const esc = (s) => {
  if (s === undefined || s === null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
};

const styleAttr = (css) => css.replace(/:/g, C);

const safeHref = (raw) => {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!/^(https?:\/\/|mailto:|\/)/i.test(trimmed)) return '';
  return esc(trimmed);
};

// Render a notes string with markdown-style links — `[label](https://…)` becomes
// a clickable anchor. Non-link text is HTML-escaped. Used in the Entity Matrix
// notes column so an entity row can include a tip-sheet hyperlink.
// Colons in href URLs are encoded as &#58; to match the SharePoint-safe pattern
// already used elsewhere in this builder.
// Notes use [label](address) with a plain label (no ] inside). Answer words
// use the escaped form from performsText.js (answerWithLinks below).
const NOTE_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
const notesWithLinks = (text, linkRe = NOTE_LINK_RE, labelOf = (l) => l, ampersands = false) => {
  if (!text) return '';
  const linkStyle = styleAttr('color:#0077c8;text-decoration:underline');
  const re = new RegExp(linkRe.source, 'g');
  const parts = [];
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(esc(text.slice(last, m.index)));
    const label = labelOf(m[1]);
    // Quotes and angle brackets escaped so the address can't end the attribute;
    // '&' is left as is, so stored links build exactly as before.
    const url = (ampersands ? m[2].replace(/&/g, '&amp;') : m[2]).replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/:/g, C); // SharePoint-safe colon encoding in href
    parts.push(`<a href="${url}" target="_blank" rel="noopener" style="${linkStyle}">${esc(label)}</a>`);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(esc(text.slice(last)));
  return parts.join('');
};

// Answer links come from the decoded address, so '&' is escaped too: an
// address holding "&lt;" stays "&lt;" instead of turning into "<".
// ~~text~~ is written crossed out again.
// Only "~~" in the words and link labels counts, never inside an address.
const STRUCK = '\u0001';
const markStruck = (text) => {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(LINK_RE.source, 'g'))) {
    out.push(text.slice(last, m.index).replaceAll('~~', STRUCK));
    out.push(`[${m[1].replaceAll('~~', STRUCK)}](${m[2]})`);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last).replaceAll('~~', STRUCK));
  return out.join('');
};
const answerWithLinks = (text) => notesWithLinks(markStruck(text), LINK_RE, unescapeLabel, true)
  .replace(new RegExp(`${STRUCK}([^${STRUCK}]+)${STRUCK}`, 'g'), '<s>$1</s>')
  .replaceAll(STRUCK, '~~');

// ─────────── Shared sections ───────────

const headerSection = (procedureName, headerImage, label) => {
  const titleStyle = styleAttr('padding:24px 36px;vertical-align:middle');
  const labelStyle = styleAttr('font-size:11px;color:#a3c4e0;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:2px');
  const titleTextStyle = styleAttr('font-size:32px;font-weight:700;color:#ffffff;margin-bottom:8px');
  const accentStyle = styleAttr('height:3px;width:60px;background:#009543;border-radius:2px');
  const imgCellStyle = styleAttr('padding:16px 28px 16px 0;vertical-align:middle;text-align:right;width:200px');
  const imgStyle = styleAttr('max-width:180px;max-height:120px;border-radius:8px;background:#ffffff;padding:4px;box-shadow:0 2px 6px rgba(0,0,0,0.15)');
  const imgCell = headerImage
    ? `<td style="${imgCellStyle}"><img src="${esc(headerImage)}" alt="${esc(procedureName)}" style="${imgStyle}" /></td>`
    : `<td style="${imgCellStyle}"></td>`;
  return `<div style="${styleAttr('background:#003366;padding:0')}"><table style="${styleAttr('width:100%;border-collapse:collapse')}"><tr><td style="${titleStyle}"><div style="${labelStyle}">${esc(label)}</div><div style="${titleTextStyle}">${esc(procedureName)}</div><div style="${accentStyle}"></div></td>${imgCell}</tr></table></div>`;
};

// Modality banner with optional description text alongside the modality name.
// If `description` is provided, it shows below the modality in a slightly larger size.
const modalityBanner = (modality, description) => {
  const wrap = styleAttr('background:#e8f5e9;border-bottom:2px solid #009543;padding:14px 36px');
  const lbl = styleAttr('font-size:11px;color:#003366;font-weight:700;letter-spacing:1px;text-transform:uppercase');
  const val = styleAttr('font-size:16px;color:#003366;font-weight:700;margin-top:2px');
  const desc = styleAttr('font-size:14px;color:#003366;font-weight:500;margin-top:6px;line-height:1.5');
  const descBlock = description && description.trim()
    ? `<div style="${desc}">${esc(description)}</div>`
    : '';
  return `<div style="${wrap}"><div style="${lbl}">Modality</div><div style="${val}">${esc(modality || '')}</div>${descBlock}</div>`;
};

// Modality-level standard warnings — a prominent orange callout shown directly
// under the modality banner on every card whose modality matches. Centralized
// here so wording can be edited in one place and bulk-applied via the inject
// script. Match patterns are case-insensitive substrings against data.modality
// (so "MRI" hits MRI/MRA modality strings).
export const MODALITY_WARNINGS = [
  {
    match: ['MRI', 'MRA'],
    text: 'MRIs/MRAs ARE RARELY DONE JUST WITH CONTRAST. PLEASE OBTAIN A REVISED ORDER FOR WITH AND WITHOUT. IF YOU HAVE QUESTIONS, PLEASE CONSULT A SUPERVISOR.',
  },
];

export const MODALITY_WARNING_MARKER = 'data-modality-warning="1"';

export const modalityWarningBanner = (modality) => {
  if (!modality) return '';
  const m = String(modality).toUpperCase();
  const hit = MODALITY_WARNINGS.find((w) => w.match.some((p) => m.includes(p)));
  if (!hit) return '';
  const wrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const box = styleAttr('background:#fff4e5;border-left:8px solid #e65100;border-radius:6px;padding:16px 22px');
  const row = styleAttr('display:table;width:100%');
  const iconCell = styleAttr('display:table-cell;vertical-align:top;width:42px;padding-right:14px');
  const icon = styleAttr('background:#e65100;color:#ffffff;font-size:18px;font-weight:800;width:32px;height:32px;border-radius:50%;text-align:center;line-height:32px');
  const textCell = styleAttr('display:table-cell;vertical-align:middle');
  const text = styleAttr('font-size:14px;color:#993d00;line-height:1.55;font-weight:700;letter-spacing:0.3px');
  // The data-attribute marker lets the inject script detect (and re-inject) idempotently.
  return `<div style="${wrap}" ${MODALITY_WARNING_MARKER}><div style="${box}"><div style="${row}"><div style="${iconCell}"><div style="${icon}">!</div></div><div style="${textCell}"><div style="${text}">${esc(hit.text)}</div></div></div></div></div>`;
};

// Three-state entity matrix: YES (green), NO (red), OOS (orange).
// Status rendered as colored bold text (matches the live SharePoint pattern).
// `kind` is 'SCH' or 'CR' — picks which side of the entity link to use.
// `entityLinks` is an optional map { THA: { sch: '...', cr: '...' }, ... }.
//   • When a URL exists for an entity, the abbreviation cell becomes a
//     clickable hyperlink. Missing/empty URLs render as plain text.
//   • When entityLinks has any keys, it ALSO serves as the canonical entity
//     list — the matrix is rebuilt to contain exactly those entities, sorted
//     alphabetically, with each row's performs/notes preserved from the input
//     `rows` (or defaulted to YES/empty if the entity is new).
//   • When entityLinks is null/empty, the input `rows` are rendered as-is —
//     keeps backwards compatibility for headless scripts that don't load the
//     canonical list.
const entityMatrixSection = (rows, kind = 'SCH', entityLinks = null) => {
  // If a canonical entity list is provided, rebuild the row set so:
  //   1. Every canonical entity appears (new entities propagate automatically).
  //   2. Order is strictly alphabetical (independent of save history).
  //   3. Per-entity performs/notes are preserved from the input rows.
  //   4. Legacy entities not in the canonical list are dropped.
  let displayRows = rows || [];
  if (entityLinks && Object.keys(entityLinks).length > 0) {
    const canonical = Object.keys(entityLinks).sort();
    const byEntity = {};
    for (const r of displayRows) byEntity[r.entity] = r;
    displayRows = canonical.map(e => byEntity[e] || { entity: e, performs: 'YES', notes: '' });
  }
  // Hide when there's no matrix at all (vs. the default 20-entity case which
  // is informative even with all-YES rows).
  if (!displayRows || displayRows.length === 0) return '';
  const wrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const heading = styleAttr('font-size:13px;font-weight:800;color:#003366;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px');
  const tableStyle = styleAttr("width:100%;border-collapse:collapse;border:1px solid #e0e0e0;font-family:'Segoe UI', Arial, Helvetica, sans-serif;margin-top:12px");
  const headerRowStyle = styleAttr('background:#003366;color:#ffffff');
  const th = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:90px');
  const thCenter = styleAttr('text-align:center;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:110px');
  const thNotes = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366');
  const tdEntity = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-weight:700;color:#003366');
  const tdStatus = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:center');
  const tdNotes = styleAttr('padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:left');
  const entityLinkStyle = styleAttr('color:#003366;text-decoration:underline');

  const colorFor = (status) => {
    if (status === 'YES') return '#009543';
    if (status === 'NO') return '#ed0033';
    if (status === 'OOS') return '#ff6600';
    return '#888';
  };

  // Wrap entity abbreviation in <a> when a URL is configured for the kind.
  const sideKey = kind === 'CR' ? 'cr' : 'sch';
  const entityCellInner = (entity) => {
    const link = entityLinks && entityLinks[entity];
    const url = link && link[sideKey];
    if (!url) return esc(entity);
    const safeUrl = String(url).replace(/:/g, C);
    return `<a href="${safeUrl}" target="_blank" rel="noopener" style="${entityLinkStyle}">${esc(entity)}</a>`;
  };

  const headerHTML = `<tr style="${headerRowStyle}"><th style="${th}">Entity</th><th style="${thCenter}">Performs</th><th style="${thNotes}">Entity Notes</th></tr>`;
  const rowsHTML = displayRows.map((r, idx) => {
    const stripe = styleAttr(`background:${idx % 2 === 0 ? '#ffffff' : '#f8f9fa'}`);
    const status = (r.performs || 'YES').toUpperCase();
    const colorStyle = styleAttr(`color:${colorFor(status)}`);
    // The card's own words ("NO - except weekends") while they still say this answer.
    const statusCell = `<span style="${colorStyle}"><strong>${keptWording(r) ? answerWithLinks(keptWording(r)) : esc(status)}</strong></span>`;
    const notesText = r.notes && r.notes.trim() ? notesWithLinks(r.notes) : '<br />';
    return `<tr style="${stripe}"><td style="${tdEntity}">${entityCellInner(r.entity)}</td><td style="${tdStatus}">${statusCell}</td><td style="${tdNotes}">${notesText}</td></tr>`;
  }).join('');

  return `<div style="${wrap}"><div style="${heading}">Entity Matrix</div><table style="${tableStyle}">${headerHTML}${rowsHTML}</table></div>`;
};

// Report Issue footer — mailto link to THRES Communications. Subject line
// changes based on which kind of card the user is viewing so the receiving
// inbox can route SCH vs CR feedback differently.
//   SCH card → subject "EPSI SCH"
//   CR card  → subject "EPSI CR"
const reportFooter = (kind = 'SCH') => {
  const wrap = styleAttr('text-align:center;padding:10px 0');
  const p = styleAttr('font-size:12px;color:#888;margin:0 0 8px');
  const a = styleAttr('display:inline-block;background:#003366;color:#fff;padding:8px 24px;border-radius:8px;font-size:13px;font-weight:600;text-decoration:none;border-bottom:3px solid #001a33');
  const subject = kind === 'CR' ? 'EPSI%20CR' : 'EPSI%20SCH';
  return `<div style="${wrap}"><p style="${p}"><em>To report a scheduling instruction issue, include the Exam, Entity, and Notes.</em></p><a href="mailto${C}THRESCommunications@texashealth.org?subject=${subject}&body=Entity%3A%0AExam%3A%0ANotes%3A" style="${a}">Report Issue</a></div>`;
};

// Shared Entity Notes — small blue-tinted callout block above the Entity Matrix.
// Empty array → returns empty string.
const sharedEntityNotesBlock = (bullets) => {
  if (!bullets || bullets.length === 0) return '';
  const box = styleAttr('margin:12px 0 0;background:#eef4fb;border:1px solid #c2d7eb;border-left:4px solid #0077c8;border-radius:6px;padding:12px 16px');
  const head = styleAttr('font-size:11px;color:#0077c8;font-weight:800;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px');
  const ul = styleAttr('margin:0;padding-left:18px;font-size:13px;line-height:1.6;color:#333');
  const lis = bullets.map(b => `<li>${esc(b)}</li>`).join('');
  return `<div style="${box}"><div style="${head}">Shared Entity Notes &mdash; apply to all performing entities</div><ul style="${ul}">${lis}</ul></div>`;
};

// ─────────── SCH-specific sections ───────────

const orderOptionsSection = (rows, sharedEntityNotes) => {
  // Hide the section when there are no order options AND no shared entity
  // notes to display (avoids rendering an empty Visit Type / Code header table).
  const noRows = !rows || rows.length === 0;
  const noNotes = !sharedEntityNotes || sharedEntityNotes.length === 0;
  if (noRows && noNotes) return '';
  const sectionWrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const tableStyle = styleAttr("width:100%;border-collapse:collapse;border:1px solid #e0e0e0;font-family:'Segoe UI', Arial, Helvetica, sans-serif");
  const headerRow = styleAttr('background:#003366;color:#ffffff');
  const th = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366');
  const thCenter = styleAttr('text-align:center;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:70px');
  const thWide = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:220px');
  const thMed = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:200px');
  const td = styleAttr('padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:left');
  const tdCenter = styleAttr('padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:center');
  const tdMono = styleAttr("padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-family:Consolas, 'Courier New', monospace");
  const tdName = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-weight:700;color:#003366');

  const headerHTML = `<tr style="${headerRow}"><th style="${th}">Visit Type</th><th style="${thCenter}">Code</th><th style="${thWide}">CPT Codes</th><th style="${thMed}">Contrast</th><th style="${th}">Instructions</th></tr>`;
  const rowsHTML = rows.map((r, idx) => {
    const stripeStyle = styleAttr(`background:${idx % 2 === 0 ? '#ffffff' : '#f8f9fa'}`);
    const codeCell = `<strong>${esc(r.code)}</strong>`;
    return `<tr style="${stripeStyle}"><td style="${tdName}">${esc(r.visitType)}</td><td style="${tdCenter}">${codeCell}</td><td style="${tdMono}">${esc(r.cpt)}</td><td style="${td}">${esc(r.contrast)}</td><td style="${td}">${esc(r.instructions)}</td></tr>`;
  }).join('');

  const noteBlock = sharedEntityNotesBlock(sharedEntityNotes);
  // Suppress the empty table when there are no order rows; only the shared
  // entity notes block remains visible.
  const tableHTML = noRows ? '' : `<table style="${tableStyle}">${headerHTML}${rowsHTML}</table>`;
  return `<div style="${sectionWrap}">${tableHTML}${noteBlock}</div>`;
};

const calloutBox = (heading, color, bullets) => {
  const wrap = styleAttr(`background:${color.bg};border:2px solid ${color.border};border-radius:10px;padding:16px 18px`);
  const head = styleAttr(`font-size:13px;font-weight:800;color:${color.label};text-transform:uppercase;letter-spacing:1px;margin-bottom:8px`);
  const ulStyle = styleAttr('margin:0;padding-left:18px;font-size:13px;line-height:1.6;color:#333');
  const empty = styleAttr('font-size:14px;line-height:1.7;color:#333');
  const body = bullets && bullets.length
    ? `<ul style="${ulStyle}">${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>`
    : `<div style="${empty}">N/A</div>`;
  return `<div style="${wrap}"><div style="${head}">${esc(heading)}</div>${body}</div>`;
};

const fullWidthRow = (box) => {
  const wrap = styleAttr('padding:20px 36px;border-bottom:1px solid #eee');
  return `<div style="${wrap}">${box}</div>`;
};

const sideBySideRow = (leftBox, rightBox) => {
  const wrap = styleAttr('padding:20px 36px;border-bottom:1px solid #eee');
  const tbl = styleAttr('width:100%;border-collapse:collapse');
  const tdL = styleAttr('width:50%;vertical-align:top;padding-right:10px');
  const tdR = styleAttr('width:50%;vertical-align:top;padding-left:10px');
  return `<div style="${wrap}"><table style="${tbl}"><tr><td style="${tdL}">${leftBox}</td><td style="${tdR}">${rightBox}</td></tr></table></div>`;
};

// ─────────── CR-specific sections ───────────

const descriptionBlock = (text) => {
  if (!text || !text.trim()) return '';
  const wrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const body = styleAttr('font-size:14px;color:#333;line-height:1.6');
  return `<div style="${wrap}"><div style="${body}">${esc(text)}</div></div>`;
};

const epicOrderablesSection = (rows) => {
  // Hide the entire section when there's nothing to display — keeps unstyled
  // placeholder tables out of partially-filled cards.
  if (!rows || rows.length === 0) return '';
  const sectionWrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const heading = styleAttr('font-size:13px;font-weight:800;color:#003366;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px');
  const tableStyle = styleAttr("width:100%;border-collapse:collapse;border:1px solid #e0e0e0;font-family:'Segoe UI', Arial, Helvetica, sans-serif");
  const headerRow = styleAttr('background:#003366;color:#ffffff');
  const th = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366');
  const thCenter = styleAttr('text-align:center;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:140px');
  const thMono = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:180px');
  const tdName = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-weight:700;color:#003366');
  const tdCenter = styleAttr('padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:center');
  const tdMono = styleAttr("padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-family:Consolas, 'Courier New', monospace");

  const headerHTML = `<tr style="${headerRow}"><th style="${th}">Orderable Name</th><th style="${thCenter}">Contrast</th><th style="${thMono}">Epic ID</th></tr>`;
  const rowsHTML = rows.map((r, idx) => {
    const stripe = styleAttr(`background:${idx % 2 === 0 ? '#ffffff' : '#f8f9fa'}`);
    return `<tr style="${stripe}"><td style="${tdName}">${esc(r.orderableName)}</td><td style="${tdCenter}">${esc(r.contrast)}</td><td style="${tdMono}">${esc(r.epicId)}</td></tr>`;
  }).join('');

  return `<div style="${sectionWrap}"><div style="${heading}">Epic Orderables / Exam Variants</div><table style="${tableStyle}">${headerHTML}${rowsHTML}</table></div>`;
};

const tipSheetsSection = (rows) => {
  // Hide the entire section when there's no tip sheet content. Previous behavior
  // rendered "No tip sheets linked yet." which clutters partially-filled cards.
  if (!rows || rows.length === 0) return '';
  const sectionWrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const heading = styleAttr('font-size:13px;font-weight:800;color:#003366;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px');
  const tableStyle = styleAttr("width:100%;border-collapse:collapse;border:1px solid #e0e0e0;font-family:'Segoe UI', Arial, Helvetica, sans-serif");
  const headerRow = styleAttr('background:#003366;color:#ffffff');
  const thTitle = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366');
  const thLink = styleAttr('text-align:center;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366;width:180px');
  const tdTitle = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-weight:700;color:#003366');
  const tdLink = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:center');
  const linkBtn = styleAttr('display:inline-block;background:#0077c8;color:#ffffff;padding:6px 16px;border-radius:6px;font-size:12px;font-weight:600;text-decoration:none');
  const noLink = styleAttr('color:#888;font-style:italic');

  const headerHTML = `<tr style="${headerRow}"><th style="${thTitle}">Title</th><th style="${thLink}">Link</th></tr>`;
  const rowsHTML = rows.map((r, idx) => {
    const stripe = styleAttr(`background:${idx % 2 === 0 ? '#ffffff' : '#f8f9fa'}`);
    const href = safeHref(r.link);
    const linkCell = href
      ? `<a href="${href}" target="_blank" rel="noopener" style="${linkBtn}">Open Tip Sheet</a>`
      : `<span style="${noLink}">No link</span>`;
    return `<tr style="${stripe}"><td style="${tdTitle}">${esc(r.title)}</td><td style="${tdLink}">${linkCell}</td></tr>`;
  }).join('');

  return `<div style="${sectionWrap}"><div style="${heading}">Pertinent Tip Sheets</div><table style="${tableStyle}">${headerHTML}${rowsHTML}</table></div>`;
};

const standardCRNotesSection = (text) => {
  if (!text || !text.trim()) return '';
  const wrap = styleAttr('padding:20px 36px;border-bottom:1px solid #eee');
  const box = styleAttr('background:#e8f1f9;border-left:8px solid #003366;border-radius:6px;padding:20px 24px;box-shadow:0 1px 2px rgba(0,0,0,0.04)');
  const headRow = styleAttr('display:flex;align-items:center;margin-bottom:12px');
  const badge = styleAttr('display:inline-block;background:#003366;color:#ffffff;font-size:11px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border-radius:3px;margin-right:10px');
  const head = styleAttr('font-size:13px;font-weight:800;color:#003366;text-transform:uppercase;letter-spacing:1.2px');
  const para = styleAttr('font-size:14px;color:#1a1a1a;line-height:1.7;white-space:pre-wrap;font-weight:500;margin:0');
  const ulStyle = styleAttr('font-size:14px;color:#1a1a1a;line-height:1.7;font-weight:500;margin:0;padding-left:22px');
  const liStyle = styleAttr('margin:4px 0');

  // Group consecutive lines: a line starting with "- " or "* " becomes a bullet item;
  // any other line is plain text. Consecutive bullet lines are folded into a single <ul>.
  // Plain lines are joined with \n inside a div with white-space:pre-wrap so paragraph
  // breaks render. This lets the textarea round-trip mixed bullets + paragraphs.
  const lines = text.split(/\r?\n/);
  const segments = [];
  let buf = [];
  let bufKind = null;
  const flush = () => {
    if (!buf.length) return;
    if (bufKind === 'bullet') {
      const items = buf.map((l) => `<li style="${liStyle}">${esc(l.replace(/^[-*]\s+/, ''))}</li>`).join('');
      segments.push(`<ul style="${ulStyle}">${items}</ul>`);
    } else {
      segments.push(`<div style="${para}">${esc(buf.join('\n'))}</div>`);
    }
    buf = [];
    bufKind = null;
  };
  for (const line of lines) {
    const kind = /^[-*]\s+/.test(line) ? 'bullet' : 'plain';
    if (bufKind && kind !== bufKind) flush();
    buf.push(line);
    bufKind = kind;
  }
  flush();

  const body = segments.join('');
  return `<div style="${wrap}"><div style="${box}"><div style="${headRow}"><span style="${badge}">CR</span><span style="${head}">Standard CR Notes</span></div>${body}</div></div>`;
};

// Big orange "Out of Scope for all entities" banner. Used when a procedure is flagged
// outOfScope=true at the top level — the card collapses to header + modality + this banner.
const outOfScopeBanner = (reason) => {
  const wrap = styleAttr('padding:32px 36px;border-bottom:1px solid #eee');
  const box = styleAttr('background:#fff3e0;border:2px solid #e65100;border-radius:12px;padding:28px 32px;text-align:center');
  const label = styleAttr('font-size:12px;color:#e65100;font-weight:800;text-transform:uppercase;letter-spacing:2px;margin-bottom:10px');
  const title = styleAttr('font-size:28px;color:#e65100;font-weight:800;margin-bottom:14px;letter-spacing:0.5px');
  const body = styleAttr('font-size:16px;color:#5d3a00;line-height:1.6;font-weight:500');
  const defaultReason = 'This procedure is Out of Scope for all entities. Transfer to entities.';
  const text = (reason && reason.trim()) ? reason : defaultReason;
  return `<div style="${wrap}"><div style="${box}"><div style="${label}">Status</div><div style="${title}">OUT OF SCOPE &mdash; ALL ENTITIES</div><div style="${body}">${esc(text)}</div></div></div>`;
};

// Hidden, inert data island embedded in OOS cards. The visible card collapses
// to just the banner, but this carries the full structured fields (Order
// Options, Entity Matrix, Tip Sheets, CR Notes, etc.) so unchecking Out of
// Scope later restores the original content instead of dropping it. It is
// display:none escaped JSON text — never rendered, never executed. The OOS
// flags themselves are omitted so a restore doesn't immediately re-collapse.
// Shared marker for the island — cardParser derives its querySelector from
// this, and stripOOSPreserved removes it for search/diff display, so the
// attribute string lives in exactly one place.
export const OOS_PRESERVED_MARKER = 'data-oos-preserved="1"';

// Remove the hidden island from card HTML. Used anywhere the HTML is treated
// as searchable/displayable text (App search, History diffs) so the escaped
// JSON payload never leaks into what users see or match against. The island
// body is esc()'d JSON, so it can never contain a raw '<'.
const OOS_PRESERVED_RE = new RegExp(`<div\\s+${OOS_PRESERVED_MARKER}[^>]*>[^<]*</div>`, 'gi');
export const stripOOSPreserved = (html) =>
  html ? String(html).replace(OOS_PRESERVED_RE, '') : '';

const oosPreservedData = (data) => {
  if (!data) return '';
  const rest = { ...data };
  delete rest.outOfScope;
  delete rest.outOfScopeReason;
  return `<div ${OOS_PRESERVED_MARKER} style="${styleAttr('display:none')}">${esc(JSON.stringify(rest))}</div>`;
};

// ─────────── Card builders ───────────

const cardShell = (innerSections, kind = 'SCH') => {
  const outerWrap = styleAttr("font-family:'Segoe UI', Arial, Helvetica, sans-serif;max-width:1400px;margin:0 auto");
  const topAccent = styleAttr('background:#003366;height:6px;border-radius:12px 12px 0 0');
  const cardBox = styleAttr('background:#ffffff;border:1px solid #e0e0e0;border-top:none;border-radius:0 0 12px 12px;overflow:hidden;margin-bottom:20px');
  return `<div style="${outerWrap}"><div style="${topAccent}"></div><div style="${cardBox}">${innerSections}</div>${reportFooter(kind)}</div>`;
};

// `entityLinks` (optional) — passed through to entityMatrixSection so each
// entity abbreviation becomes a clickable hyperlink to the appropriate
// (SCH or CR) entity reference page. Pass an object like
//   { THA: { sch: 'https://…', cr: 'https://…' }, … }
// from the React App layer; it stays optional so headless callers (scripts)
// can omit it and get plain-text entity cells (backwards compatible).
export const buildCardHTML = (data, entityLinks = null) => {
  // Note: modality warning banners are CR-side only. SCH cards intentionally
  // skip them — schedulers see the warning when they review the CR card.
  if (data.outOfScope) {
    const sections = [
      headerSection(data.procedureName, data.headerImage, 'SCHEDULING INSTRUCTIONS'),
      modalityBanner(data.modality, data.modalityDescription),
      outOfScopeBanner(data.outOfScopeReason),
      oosPreservedData(data)
    ].join('');
    return cardShell(sections, 'SCH');
  }

  const orange = { bg: '#fff3e0', border: '#e65100', label: '#e65100' };
  const blue = { bg: '#e3f2fd', border: '#0077c8', label: '#0077c8' };
  const green = { bg: '#f0f7f3', border: '#009543', label: '#009543' };

  const statasap = sideBySideRow(
    calloutBox('STAT Orders', orange, data.stat),
    calloutBox('ASAP / Same Day / Next Day (Non-STAT)', blue, data.asap)
  );
  // COVID STATUS callout retired Dec 2026; Special Needs now spans the full width.
  const specialNeeds = fullWidthRow(calloutBox('Special Needs', green, data.specialNeeds));

  const sections = [
    headerSection(data.procedureName, data.headerImage, 'SCHEDULING INSTRUCTIONS'),
    modalityBanner(data.modality, data.modalityDescription),
    orderOptionsSection(data.orderOptions || [], data.sharedEntityNotes || []),
    entityMatrixSection(data.entityMatrix || [], 'SCH', entityLinks),
    statasap,
    specialNeeds
  ].join('');

  return cardShell(sections, 'SCH');
};

export const buildCRCardHTML = (data, entityLinks = null) => {
  if (data.outOfScope) {
    const sections = [
      headerSection(data.procedureName, data.headerImage, 'CLINICAL REVIEW NOTES'),
      modalityBanner(data.modality, data.modalityDescription),
      modalityWarningBanner(data.modality),
      outOfScopeBanner(data.outOfScopeReason),
      oosPreservedData(data)
    ].join('');
    return cardShell(sections, 'CR');
  }
  const sections = [
    headerSection(data.procedureName, data.headerImage, 'CLINICAL REVIEW NOTES'),
    modalityBanner(data.modality, data.modalityDescription),
    modalityWarningBanner(data.modality),
    descriptionBlock(data.description || ''),
    epicOrderablesSection(data.epicOrderables || []),
    tipSheetsSection(data.tipSheets || []),
    standardCRNotesSection(data.standardCRNotes || ''),
    entityMatrixSection(data.entityMatrix || [], 'CR', entityLinks)
  ].join('');

  return cardShell(sections, 'CR');
};

// ─────────── Consolidated OOS card ───────────
//
// Build the single-row "Out of Scope Procedures" SharePoint card from a flat
// list of { name, modalityId } objects. Replaces the older pattern of one
// OOS-flagged card per procedure. Renders one alphabetized table with
// Procedure + Modality columns — no per-modality grouping. Default
// disposition shown to schedulers is "Transfer to entities".

const OOS_MODALITY_LABEL = {
  1: 'CT / NM',
  2: 'MRI',
  3: 'GI / Fluoros',
  4: 'Vascular Ultrasound',
  5: 'Non-Vascular Ultrasound',
  6: "Women's Services",
};

export const buildOOSCardHTML = (oosList = []) => {
  // Single alphabetized list — modality is just a column, not a grouping.
  const sorted = [...oosList].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '')
  );
  const total = sorted.length;

  // ── Header ──
  const headerWrap = styleAttr('padding:24px 36px;background:#003366;color:#ffffff;border-bottom:6px solid #009543');
  const headerKicker = styleAttr('font-size:11px;font-weight:800;color:#a8c4dd;letter-spacing:2px;text-transform:uppercase;margin-bottom:6px');
  const headerTitle = styleAttr("font-size:26px;font-weight:800;color:#ffffff;letter-spacing:0.5px;font-family:'Segoe UI', Arial, Helvetica, sans-serif;margin:0");
  const headerSub = styleAttr('font-size:13px;color:#a8c4dd;margin-top:8px;letter-spacing:1px');
  const header = `<div style="${headerWrap}"><div style="${headerKicker}">Scheduling Instructions</div><div style="${headerTitle}">OUT OF SCOPE PROCEDURES</div><div style="${headerSub}">ALL ENTITIES &middot; ${total} ${total === 1 ? 'PROCEDURE' : 'PROCEDURES'}</div></div>`;

  // ── Orange callout ──
  const calloutWrap = styleAttr('padding:18px 36px;background:#fff4e5;border-left:6px solid #e65100;border-bottom:1px solid #eee');
  const calloutText = styleAttr('font-size:14px;color:#993d00;line-height:1.6;font-weight:600');
  const callout = `<div style="${calloutWrap}"><div style="${calloutText}">These procedures are out of scope for all THR entities. Do not schedule centrally &mdash; transfer the order to the entity scheduler.</div></div>`;

  // ── Description block ──
  const descWrap = styleAttr('padding:16px 36px;background:#f8f9fa;border-bottom:1px solid #eee');
  const descText = styleAttr('font-size:13px;color:#333;line-height:1.6');
  const desc = `<div style="${descWrap}"><div style="${descText}">The following ${total} ${total === 1 ? 'procedure is' : 'procedures are'} not scheduled by central scheduling at any of the 20 THR entities. Use this list as the consolidated reference instead of looking up each procedure individually. Listed alphabetically.</div></div>`;

  // ── Single alphabetized table ──
  const tableWrap = styleAttr('padding:18px 36px;border-bottom:1px solid #eee');
  const tableStyle = styleAttr("width:100%;border-collapse:collapse;border:1px solid #e0e0e0;font-family:'Segoe UI', Arial, Helvetica, sans-serif");
  const thBg = styleAttr('background:#003366;color:#ffffff');
  const thStyle = styleAttr('text-align:left;padding:10px 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #003366');
  const tdName = styleAttr('padding:10px 12px;font-size:13px;line-height:1.5;border:1px solid #e0e0e0;text-align:left;font-weight:700;color:#003366');
  const tdMod = styleAttr('padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:left');
  const tdDispo = styleAttr('padding:10px 12px;font-size:13px;color:#333;line-height:1.5;border:1px solid #e0e0e0;text-align:left');
  const dispoSpan = styleAttr('color:#888;font-style:italic');

  const rows = sorted.map((p, idx) => {
    const rowBg = styleAttr(idx % 2 === 0 ? 'background:#ffffff' : 'background:#f8f9fa');
    const modLabel = OOS_MODALITY_LABEL[Number(p.modalityId)] || '';
    return `<tr style="${rowBg}"><td style="${tdName}">${esc(p.name)}</td><td style="${tdMod}">${esc(modLabel)}</td><td style="${tdDispo}"><span style="${dispoSpan}">Transfer to entities</span></td></tr>`;
  }).join('');

  const table = `<div style="${tableWrap}"><table style="${tableStyle}"><tr style="${thBg}"><th style="${thStyle}">Procedure</th><th style="${thStyle};width&#58;28%">Modality</th><th style="${thStyle};width&#58;32%">Disposition</th></tr>${rows}</table></div>`;

  // ── Footer ──
  const footerWrap = styleAttr('padding:18px 36px;background:#f8f9fa;border-top:1px solid #eee;text-align:center;font-size:12px;color:#666');
  const footerLink = styleAttr('color:#003366;text-decoration:none;font-weight:600');
  const footer = `<div style="${footerWrap}">Need to update this list? Contact the VCC Clinical Review team. <a href="mailto&#58;THRESCommunications@texashealth.org" style="${footerLink}">Report an issue</a></div>`;

  // ── Shell ──
  const outerWrap = styleAttr("max-width:980px;margin:0 auto;background:#ffffff;border:1px solid #d0d7de;border-radius:8px;overflow:hidden;font-family:'Segoe UI', Arial, Helvetica, sans-serif");
  const topAccent = styleAttr('height:6px;background:#003366');

  return `<div style="${outerWrap}"><div style="${topAccent}"></div>${header}${callout}${desc}${table}${footer}</div>`;
};

