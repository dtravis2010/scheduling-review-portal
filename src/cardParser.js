// cardParser.js
// Parse v11/v12 card HTML strings into structured objects the editor binds to.
// SCH cards are parsed by parseCard(); CR cards by parseCRCard(). Both fall back gracefully
// on missing sections so legacy or partial HTML still produces a usable structure.

import { OOS_PRESERVED_MARKER } from './cardBuilder';
import { classifyPerforms, extraWording } from './performsText.js';

export const DEFAULT_ENTITIES = [
  'THA', 'THAL', 'THAMH', 'THAZ', 'THB', 'THC', 'THD', 'THDN', 'THF', 'THFM',
  'THFW', 'THHEB', 'THK', 'THP', 'THPPIC', 'THPS', 'THRW', 'THS', 'THSW', 'THWP'
];

// Stored card HTML is parsed in a separate, inert document (no browsing
// context), never in the page itself: an <img onerror> or similar handler in
// a stored card cannot run, and no image or other resource is fetched. The
// fragment is parsed exactly as before (a <div>'s innerHTML), so the editor
// sees the same structure.
let inertDoc = null;
const inertDiv = (html) => {
  if (!inertDoc) inertDoc = document.implementation.createHTMLDocument('');
  const div = inertDoc.createElement('div');
  div.innerHTML = html;
  return div;
};

const stripTags = (html) => {
  if (!html) return '';
  const tmp = inertDiv(html);
  return (tmp.textContent || tmp.innerText || '').replace(/\s+/g, ' ').trim();
};

const innerHTMLOf = (el) => (el ? el.innerHTML : '');

const findTableContaining = (root, ...needles) => {
  const tables = root.querySelectorAll('table');
  for (const t of tables) {
    const text = (t.textContent || '').toLowerCase();
    if (needles.every(n => text.includes(n.toLowerCase()))) return t;
  }
  return null;
};

const findHeadingByText = (root, text) => {
  const target = text.toLowerCase().trim();
  const divs = root.querySelectorAll('div, p, span');
  for (const d of divs) {
    const t = (d.textContent || '').trim().toLowerCase();
    if (t === target) return d;
  }
  return null;
};

const parseOrderOptions = (table) => {
  if (!table) return [];
  const rows = [];
  const trs = table.querySelectorAll('tr');
  for (let i = 1; i < trs.length; i++) {
    const tds = trs[i].querySelectorAll('td');
    if (tds.length === 0) continue;
    rows.push({
      visitType: stripTags(innerHTMLOf(tds[0])),
      code: stripTags(innerHTMLOf(tds[1])),
      cpt: stripTags(innerHTMLOf(tds[2])),
      contrast: stripTags(innerHTMLOf(tds[3])),
      instructions: stripTags(innerHTMLOf(tds[4]))
    });
  }
  return rows;
};

const parseEpicOrderables = (table) => {
  if (!table) return [];
  const rows = [];
  const trs = table.querySelectorAll('tr');
  for (let i = 1; i < trs.length; i++) {
    const tds = trs[i].querySelectorAll('td');
    if (tds.length < 3) continue;
    rows.push({
      orderableName: stripTags(innerHTMLOf(tds[0])),
      contrast: stripTags(innerHTMLOf(tds[1])),
      epicId: stripTags(innerHTMLOf(tds[2]))
    });
  }
  return rows;
};

const parseTipSheets = (table) => {
  if (!table) return [];
  const rows = [];
  const trs = table.querySelectorAll('tr');
  for (let i = 1; i < trs.length; i++) {
    const tds = trs[i].querySelectorAll('td');
    if (tds.length < 2) continue;
    const title = stripTags(innerHTMLOf(tds[0]));
    const linkEl = tds[1].querySelector('a');
    const link = linkEl ? (linkEl.getAttribute('href') || '') : '';
    rows.push({ title, link });
  }
  return rows;
};

// Pull notes out of a <td>, converting any <a href="…">label</a> into
// markdown-style `[label](url)` so the URL round-trips through parse → build.
// Decodes the SharePoint colon-encoding (&#58;) back to literal ':' so the
// stored note matches what the user originally typed.
const notesCellToMarkdown = (td) => {
  if (!td) return '';
  let html = innerHTMLOf(td);
  html = html.replace(/<a\s+[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/gi, (_m, href, label) => {
    const decoded = href.replace(/&#58;/g, ':');
    return `[${label}](${decoded})`;
  });
  return stripTags(html);
};

// An element's text with its crossed-out parts (marked data-struck) as ~~text~~.
const withStruckParts = (el) => {
  const copy = el.cloneNode(true);
  for (const part of [...copy.querySelectorAll('[data-struck]')]) {
    if (part.parentElement?.closest('[data-struck]')) continue;
    const t = (part.textContent || '').replace(/\s+/g, ' ');
    const [, lead, inner, trail] = t.match(/^(\s*)(.*?)(\s*)$/);
    part.replaceWith(copy.ownerDocument.createTextNode(inner ? `${lead}~~${inner}~~${trail}` : t));
  }
  return copy.textContent || '';
};

const answerCellText = (td) => {
  if (!td) return '';
  const copy = td.cloneNode(true);
  copy.innerHTML = copy.innerHTML.replace(/<br\b[^>]*>|<\/(?:p|div|li)>/gi, ' ');
  // Crossed-out text is kept as ~~text~~, so a rebuild still shows it crossed
  // out. Marked first, written after the links below.
  for (const el of copy.querySelectorAll('s, strike, del, [style*="line-through" i]')) el.setAttribute('data-struck', '1');
  // Each web link becomes [label](address), whatever formatting is inside it.
  for (const a of [...copy.querySelectorAll('a')]) {
    // Scheme in lower case and ( ) and spaces percent-encoded (same address),
    // so the reader, the builder and [label](address) all recognise it.
    const href = (a.getAttribute('href') || '').trim()
      .replace(/^https?:/i, (m) => m.toLowerCase())
      .replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');
    // Crossed-out parts of the label stay crossed out (unless the whole link,
    // or something around it, is crossed out already).
    const struckAround = a.hasAttribute('data-struck') || a.parentElement?.closest('[data-struck]');
    const text = (struckAround ? a.textContent : withStruckParts(a) || '').replace(/\s+/g, ' ');
    // Spaces at the label's edges stay outside the link ("NO " + "except"),
    // and brackets in it are escaped (\[ \]) so [label](address) holds them.
    const [, lead, label, trail] = text.match(/^(\s*)(.*?)(\s*)$/);
    if (label && /^https?:\/\/[^\s)]+$/i.test(href)) {
      const md = label.replace(/[\\[\]]/g, (c) => `\\${c}`);
      // A link that is itself crossed out stays crossed out.
      const link = a.hasAttribute('data-struck') && !a.parentElement?.closest('[data-struck]') ? `~~[${md}](${href})~~` : `[${md}](${href})`;
      a.replaceWith(copy.ownerDocument.createTextNode(`${lead}${link}${trail}`));
    }
  }
  // Then crossed-out text (links inside it already written as [label](address)).
  for (const el of [...copy.querySelectorAll('[data-struck]')]) {
    if (el.parentElement?.closest('[data-struck]')) continue;
    const text = (el.textContent || '').replace(/\s+/g, ' ');
    const [, lead, inner, trail] = text.match(/^(\s*)(.*?)(\s*)$/);
    el.replaceWith(copy.ownerDocument.createTextNode(inner ? `${lead}~~${inner}~~${trail}` : text));
  }
  return (copy.textContent || '').replace(/\s+/g, ' ').trim();
};

const parseEntityMatrix = (table) => {
  const rows = [];
  const seen = new Set();
  if (table) {
    const trs = table.querySelectorAll('tr');
    for (let i = 1; i < trs.length; i++) {
      const tds = trs[i].querySelectorAll('td');
      if (tds.length < 3) continue;
      const entity = stripTags(innerHTMLOf(tds[0])).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!entity || seen.has(entity)) continue;
      seen.add(entity);
      // The answer cell as written: a line break or block counts as a space
      // ("NO - except<br>weekends"), and a link is kept as [label](url), as in notes.
      const said = answerCellText(tds[1]);
      // The answer is read exactly as before (the cell's plain text), so Find
      // an exam and Export for bot don't change; the words are only kept.
      const performs = classifyPerforms(stripTags(innerHTMLOf(tds[1])));
      let notes = notesCellToMarkdown(tds[2]);
      if (notes === '—' || notes === '-' || notes === '–') notes = '';
      // Words beyond the bare answer ("NO - except weekends") are kept so
      // building the card again writes them back (see performsText.js).
      const performsText = extraWording(said);
      rows.push(performsText ? { entity, performs, notes, performsText, wordsFor: performs } : { entity, performs, notes });
    }
  }
  if (rows.length === 0) {
    return DEFAULT_ENTITIES.map(e => ({ entity: e, performs: 'YES', notes: '' }));
  }
  return rows;
};

// Find a colored callout box by its heading text, return the bullets inside it
const parseBulletBox = (root, headingText) => {
  const heading = findHeadingByText(root, headingText);
  if (!heading) return [];
  let cur = heading;
  for (let walked = 0; walked < 5 && cur; walked++) {
    const ul = cur.parentElement?.querySelector('ul');
    if (ul) {
      return Array.from(ul.querySelectorAll('li')).map(li => stripTags(innerHTMLOf(li)));
    }
    cur = cur.parentElement;
  }
  return [];
};

// Parse the Shared Entity Notes box (above the Entity Matrix). It has a heading like
// "Shared Entity Notes — apply to all performing entities" and contains a UL.
const parseSharedEntityNotes = (root) => {
  const divs = root.querySelectorAll('div');
  for (const d of divs) {
    const txt = (d.textContent || '').toLowerCase();
    if (txt.includes('shared entity notes')) {
      const ul = d.querySelector('ul');
      if (ul) {
        return Array.from(ul.querySelectorAll('li')).map(li => stripTags(innerHTMLOf(li)));
      }
    }
  }
  return [];
};

const parseHeaderImage = (root) => {
  const img = root.querySelector('img');
  return img ? (img.getAttribute('src') || '') : '';
};

const parseProcedureName = (root) => {
  const divs = root.querySelectorAll('div');
  for (const d of divs) {
    const style = d.getAttribute('style') || '';
    if (/font-size\s*[:&#58;]\s*32px/.test(style)) {
      return stripTags(innerHTMLOf(d));
    }
  }
  return '';
};

// Returns { modality, modalityDescription }. The modality banner has a Label "Modality"
// followed by a bold value, optionally followed by a longer description block.
const parseModality = (root) => {
  const heading = findHeadingByText(root, 'Modality');
  if (!heading) return { modality: '', modalityDescription: '' };

  const parent = heading.parentElement;
  if (!parent) return { modality: '', modalityDescription: '' };

  const valueDivs = parent.querySelectorAll('div');
  const texts = Array.from(valueDivs)
    .map(d => stripTags(innerHTMLOf(d)))
    .filter(t => t && t.toLowerCase() !== 'modality');

  const modality = texts[0] || '';
  const modalityDescription = texts.slice(1).join(' ').trim();
  return { modality, modalityDescription };
};

// Headings that identify a NON-description section. If a div we're inspecting
// contains one of these as the exact text of any descendant span/div/p,
// we know it's a different callout/table section and skip it. Prevents the
// description scan from grabbing the Standard CR Notes callout body, etc.
const NON_DESCRIPTION_HEADINGS = new Set([
  'Standard CR Notes',
  'Epic Orderables / Exam Variants',
  'Pertinent Tip Sheets',
  'Entity Matrix',
  'Order Options',
  'Shared Entity Notes',
  'STAT Orders',
  'ASAP / Same Day / Next Day (Non-STAT)',
  'Special Needs',
  'COVID STATUS', // retired callout; kept so older cards still parse cleanly
]);

// Parse the description paragraph that lives in CR cards between the modality banner
// and the Epic Orderables table. It's just the first non-table div in that region.
const parseDescription = (root) => {
  const sectionDivs = root.querySelectorAll('div');
  for (const d of sectionDivs) {
    const style = d.getAttribute('style') || '';
    if (!style.includes('padding') || !style.includes('36px')) continue;
    if (d.querySelector('table')) continue;
    if (d.querySelector('div')) {
      const inner = d.querySelector('div');
      const innerStyle = inner.getAttribute('style') || '';
      if (innerStyle.includes('text-transform') && innerStyle.includes('uppercase')) continue;
    }
    // Skip sections that contain a known section heading (Standard CR Notes, etc).
    const headingHit = [...d.querySelectorAll('div, span, p')].some((el) =>
      NON_DESCRIPTION_HEADINGS.has((el.textContent || '').trim())
    );
    if (headingHit) continue;
    const text = stripTags(innerHTMLOf(d));
    if (text.length > 20 && text.length < 1000) return text;
  }
  return '';
};

// Detect a procedure-level Out of Scope banner. We render it as a centered orange box
// containing the literal phrase "OUT OF SCOPE — ALL ENTITIES" — that's the marker.
const parseOutOfScope = (root) => {
  const text = (root.textContent || '').toUpperCase();
  if (!text.includes('OUT OF SCOPE') || !text.includes('ALL ENTITIES')) {
    return { outOfScope: false, outOfScopeReason: '' };
  }
  // Pull the reason text — the body div sits right after the title div in our banner.
  const divs = root.querySelectorAll('div');
  for (const d of divs) {
    const t = (d.textContent || '').trim().toUpperCase();
    if (t === 'OUT OF SCOPE — ALL ENTITIES' || t === 'OUT OF SCOPE - ALL ENTITIES' || t === 'OUT OF SCOPE — ALL ENTITIES') {
      const next = d.nextElementSibling;
      const reason = next ? stripTags(innerHTMLOf(next)) : '';
      return { outOfScope: true, outOfScopeReason: reason };
    }
  }
  return { outOfScope: true, outOfScopeReason: '' };
};

// Strip out any modality-warning banners (added by cardBuilder.modalityWarningBanner)
// before parsing the rest. The warning is auto-generated from MODALITY_WARNINGS at
// build time based on data.modality, NOT a stored field — so we don't want it to
// leak into description / standardCRNotes / anywhere else on round-trip.
const removeModalityWarnings = (root) => {
  const banners = root.querySelectorAll('[data-modality-warning="1"]');
  banners.forEach((b) => b.remove());
};

// Read the hidden data island that OOS cards carry (see cardBuilder.oosPreservedData).
// Returns the full structured fields so an OOS card round-trips its content and can be
// restored if Out of Scope is later unchecked. Returns null when absent or unparseable
// (e.g. legacy OOS cards saved before this was added — those simply can't be recovered).
const readPreservedData = (root) => {
  const el = root.querySelector(`[${OOS_PRESERVED_MARKER}]`);
  if (!el) return null;
  try {
    const parsed = JSON.parse(el.textContent || '');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

// ─────────── Public parsers ───────────

export const parseCard = (htmlString) => {
  const tmp = inertDiv(htmlString || '');
  removeModalityWarnings(tmp);
  const { modality, modalityDescription } = parseModality(tmp);
  const oos = parseOutOfScope(tmp);

  // OOS cards carry a hidden payload of their full structure — restore it so the
  // editor shows the real tables and a later un-OOS save rebuilds the full card.
  if (oos.outOfScope) {
    const preserved = readPreservedData(tmp);
    if (preserved) {
      return { ...preserved, outOfScope: true, outOfScopeReason: oos.outOfScopeReason };
    }
  }

  return {
    outOfScope: oos.outOfScope,
    outOfScopeReason: oos.outOfScopeReason,
    procedureName: parseProcedureName(tmp),
    modality,
    modalityDescription,
    headerImage: parseHeaderImage(tmp),
    orderOptions: parseOrderOptions(findTableContaining(tmp, 'Visit Type', 'CPT')),
    sharedEntityNotes: parseSharedEntityNotes(tmp),
    entityMatrix: parseEntityMatrix(findTableContaining(tmp, 'Entity', 'Performs')),
    stat: parseBulletBox(tmp, 'STAT Orders'),
    asap: parseBulletBox(tmp, 'ASAP / Same Day / Next Day (Non-STAT)'),
    specialNeeds: parseBulletBox(tmp, 'Special Needs')
  };
};

export const parseCRCard = (htmlString) => {
  const tmp = inertDiv(htmlString || '');
  removeModalityWarnings(tmp);
  const { modality, modalityDescription } = parseModality(tmp);
  const oos = parseOutOfScope(tmp);

  // OOS cards carry a hidden payload of their full structure — restore it so the
  // editor shows the real tables and a later un-OOS save rebuilds the full card.
  if (oos.outOfScope) {
    const preserved = readPreservedData(tmp);
    if (preserved) {
      return { ...preserved, outOfScope: true, outOfScopeReason: oos.outOfScopeReason };
    }
  }

  // Standard CR Notes lives in a section with that heading
  const standardCRNotesHeading = findHeadingByText(tmp, 'Standard CR Notes');
  let standardCRNotes = '';
  if (standardCRNotesHeading) {
    // Two layout shapes are supported on round-trip:
    //   OLD (pre-callout): heading is a <div>, content is its sibling <div>.
    //   NEW (callout):     heading is a <span> inside a headRow <div>; siblings of that
    //                      row are paragraph <div>s and <ul> blocks. Bullet items become
    //                      "- text" lines so the textarea can re-edit them as markdown.
    if (standardCRNotesHeading.tagName === 'SPAN') {
      const row = standardCRNotesHeading.parentElement;
      const box = row && row.parentElement;
      if (box) {
        const lines = [];
        for (const child of box.children) {
          if (child === row) continue;
          if (child.tagName === 'UL') {
            for (const li of child.querySelectorAll('li')) {
              lines.push('- ' + (li.textContent || '').trim());
            }
          } else {
            lines.push(child.textContent || '');
          }
        }
        standardCRNotes = lines.join('\n').trim();
      }
    } else {
      const next = standardCRNotesHeading.nextElementSibling;
      standardCRNotes = next ? (next.textContent || '').trim() : '';
    }
  }

  return {
    outOfScope: oos.outOfScope,
    outOfScopeReason: oos.outOfScopeReason,
    procedureName: parseProcedureName(tmp),
    modality,
    modalityDescription,
    headerImage: parseHeaderImage(tmp),
    description: parseDescription(tmp),
    epicOrderables: parseEpicOrderables(findTableContaining(tmp, 'Orderable', 'Epic')),
    tipSheets: parseTipSheets(findTableContaining(tmp, 'Title', 'Link')),
    standardCRNotes,
    entityMatrix: parseEntityMatrix(findTableContaining(tmp, 'Entity', 'Performs'))
  };
};
