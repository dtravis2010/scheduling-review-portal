// settle.js — makes an exam's two cards give the same answer for facilities
// they disagree about. Pure: works out what to write; the page writes it.
import { facilityAnswersNotOnCard } from '../../cardLayout';
import { readCard } from '../../cardRead';
import { facilityLabel } from '../../lookup/liveExams';
import { matrixMismatches } from '../../matrixMismatches';
import { applyPerforms } from '../../performsSync';
import { cardPublishStatus } from '../../publish/changes';
import { canonicalText } from '../../publish/canonical';
import { linkTargets } from '../../publish/roundTrip';
import { answerWords, approvalWho, cardKind, pageName } from '../../reviewHelpers';
import { buildCard } from '../card/savePlan';

export const FIELD = { SCH: 'Scheduling_x0020_Instructions', CR: 'Clinical_x0020_Review_x0020_Notes' };
export const PAGES = ['SCH', 'CR'];
export const key = (entity) => String(entity || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const itemOf = (group, page) => (page === 'SCH' ? group?.schItem : group?.crItem);

/** The card's stored HTML, read the same way the editor's answer copy reads it. */
export const storedHtml = (page, item) => (page === 'SCH'
  ? (item?.Scheduling_x0020_Instructions || '')
  : (item?.Clinical_x0020_Review_x0020_Notes || item?.Scheduling_x0020_Instructions || ''));

/**
 * One card as Compare sees it: { page, item, html, parsed, problem }.
 * problem: '' when its facility answers can be compared and changed here,
 * otherwise why not (missing, unreadable, no facility table, out of scope).
 * A card with no facility table has answers the reader filled in for every
 * facility; those are nobody's answers, so they are never shown or used.
 */
export const readSide = (group, page) => {
  const item = itemOf(group, page);
  if (!item) return { page, item: null, html: '', parsed: null, problem: `This exam has no ${cardKind(page)}.` };
  const html = storedHtml(page, item);
  let parsed = null;
  try { parsed = readCard(page, html); } catch { /* below */ }
  if (!parsed) return { page, item, html, parsed: null, problem: `The ${cardKind(page)} can’t be read here. Open it in its editor.` };
  if (parsed.outOfScope) return { page, item, html, parsed, problem: `The ${cardKind(page)} is marked out of scope.`, outOfScope: true };
  if (facilityAnswersNotOnCard(html, parsed)) {
    return { page, item, html, parsed, problem: `The ${cardKind(page)} has no facility table, so it gives no facility answers to compare. Set them in its editor.` };
  }
  return { page, item, html, parsed, problem: '' };
};

/** Both cards, and where they disagree (only when both give real answers). */
export const compareExam = (group) => {
  const sides = { SCH: readSide(group, 'SCH'), CR: readSide(group, 'CR') };
  const comparable = !sides.SCH.problem && !sides.CR.problem;
  const notes = (page) => new Map((sides[page].parsed?.entityMatrix || []).map((r) => [key(r.entity), (r.notes || '').trim()]));
  const schNotes = notes('SCH');
  const crNotes = notes('CR');
  // The answer cell as written, when it says more than YES / NO / OOS
  // ("NO - except weekends"): those words would be lost by a settle.
  const wording = (page) => (comparable ? facilityRows(sides[page].html).byEntity : new Map());
  const schWords = wording('SCH');
  const crWords = wording('CR');
  const extra = (words, k, code) => {
    const said = words.get(k)?.answer || '';
    return said && said !== code ? said : '';
  };
  const mismatches = comparable
    ? matrixMismatches(sides.SCH.parsed.entityMatrix, sides.CR.parsed.entityMatrix).map((m) => {
      const k = key(m.entity);
      return {
        ...m,
        schNote: schNotes.get(k) || '',
        crNote: crNotes.get(k) || '',
        schWording: extra(schWords, k, m.sch),
        crWording: extra(crWords, k, m.cr),
      };
    })
    : [];
  return { sides, comparable, mismatches };
};

// The card outside its facility table: that table is rebuilt from the
// answers (current facility links, alphabetical rows), which is expected.
// Returns { text, links, format } for comparing two versions of a card.
let inertDoc = null;
// The facility table, found the way the card parser finds it (cardParser.js
// findTableContaining): the first table that mentions Entity and Performs.
const facilityTable = (root) => [...root.querySelectorAll('table')]
  .find((t) => { const text = (t.textContent || '').toLowerCase(); return text.includes('entity') && text.includes('performs'); });
const FORMAT_TAGS = 'img, b, strong, em, i, u, mark, font';
const outsideFacilityTable = (html) => {
  inertDoc ||= document.implementation.createHTMLDocument('');
  const root = inertDoc.createElement('div');
  root.innerHTML = html || '';
  facilityTable(root)?.remove();
  const rest = root.innerHTML;
  return {
    text: canonicalText(rest),
    links: linkTargets(rest).join('\n'),
    format: [...root.querySelectorAll(FORMAT_TAGS)].map((n) => n.tagName).sort().join(','),
  };
};

// Each facility row as people read it, to spot a rebuild changing a row it
// should only copy: { entity key -> { cells, answer, note, shape, links } },
// plus `rows`, the number of data rows (merged rows count too).
const norm = (t) => String(t || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
const spacedText = (cell) => {
  if (!cell) return '';
  const copy = cell.cloneNode(true);
  copy.innerHTML = copy.innerHTML.replace(/<br\b[^>]*>|<\/(?:p|div|li)>/gi, ' ');
  return copy.textContent;
};
// The formatting inside an answer cell, by kind, as a sorted list: what a
// rebuild must keep. Crossed out (any way it is written) is one kind; links
// are compared on their own, so a link's own underline doesn't count; the
// builder's colored bold wrapper (span > strong) doesn't either.
const answerFormat = (cell) => {
  if (!cell) return '';
  const kinds = [];
  for (const el of cell.querySelectorAll('*')) {
    const tag = el.tagName.toLowerCase();
    const style = (el.getAttribute('style') || '').toLowerCase();
    if (tag === 'a') { if (style.includes('line-through')) kinds.push('struck'); continue; }
    if (['s', 'strike', 'del'].includes(tag) || style.includes('line-through')) kinds.push('struck');
    else if (['br', 'li', 'p', 'div'].includes(tag)) kinds.push('break');
    else if (tag === 'u' || style.includes('underline')) kinds.push('underline');
    else if (['ins', 'em', 'i', 'b', 'mark', 'font', 'sup', 'sub'].includes(tag)) kinds.push(tag);
  }
  return kinds.sort().join(',');
};
const facilityRows = (html) => {
  inertDoc ||= document.implementation.createHTMLDocument('');
  const root = inertDoc.createElement('div');
  root.innerHTML = html || '';
  const out = { rows: 0, byEntity: new Map() };
  const table = facilityTable(root);
  if (table) {
    // The first row is the header, whether it uses <th> or <td> (as the parser reads it).
    [...table.querySelectorAll('tr')].slice(1).forEach((tr) => {
      const cells = [...tr.querySelectorAll('td')];
      if (!cells.length) return;
      out.rows += 1;
      const noteCell = cells[2];
      let note = norm(noteCell?.textContent);
      if (/^[-–—]$/.test(note)) note = ''; // a dash is an empty note
      // Like the parser: rows with fewer than 3 cells are skipped, and the
      // first row for a facility is the one that counts.
      const k = key(cells[0].textContent);
      if (cells.length < 3 || !k || out.byEntity.has(k)) return;
      out.byEntity.set(k, {
        cells: cells.length,
        // A line break inside the answer reads as a space, as on the card reader.
        answer: norm(spacedText(cells[1])).toUpperCase(),
        // Line breaks and links inside the answer cell, which a rebuild must keep too.
        // Formatting too (strikethrough, italics…): the builder writes only
        // its own colored bold, so a rebuild would lose any other.
        answerShape: answerFormat(cells[1]),
        answerLinks: cells[1] ? linkTargets(cells[1].innerHTML).join('\n') : '',
        note,
        // Line breaks, bullets and paragraphs inside a note.
        shape: note ? noteCell.querySelectorAll('br, li, p, div').length : 0,
        links: note ? linkTargets(noteCell.innerHTML).join('\n') : '',
      });
    });
  }
  return out;
};

// Does the rebuilt facility table say what the stored one does, apart from
// the chosen answers? Row order, facility address links and dash notes don't count.
const rowChanges = (beforeHtml, afterHtml, chosen) => {
  const was = facilityRows(beforeHtml);
  const now = facilityRows(afterHtml);
  if (was.rows !== now.rows) return true;
  for (const [k, r] of was.byEntity) {
    const n = now.byEntity.get(k);
    if (!n || n.cells !== r.cells || n.note !== r.note || n.shape !== r.shape || n.links !== r.links) return true;
    if (!chosen.has(k) && (n.answer !== r.answer || n.answerShape !== r.answerShape || n.answerLinks !== r.answerLinks)) return true;
  }
  return false;
};

// What rebuilding a card would change besides its facility answers: text,
// links or formatting outside the facility table that the card reader
// doesn't keep, and facilities the builder adds or drops to follow the
// Facilities page. Returns plain phrases, [] when none.
const sideEffects = (page, side, entityLinks, chosen = new Map()) => {
  const out = [];
  let rebuilt;
  try { rebuilt = buildCard(page, side.parsed, entityLinks); } catch { return ['its layout can’t be rebuilt']; }
  const before = (side.parsed.entityMatrix || []).map((r) => key(r.entity)).sort().join(',');
  let after = '';
  try { after = (readCard(page, rebuilt).entityMatrix || []).map((r) => key(r.entity)).sort().join(','); } catch { /* counted below */ }
  if (before !== after) out.push('facilities would be added to or taken off its facility table, to match the Facilities page');
  else {
    // The facility table as it would be stored with the chosen answers.
    let withAnswers = rebuilt;
    try {
      const { matrix } = applyPerforms(side.parsed.entityMatrix || [], chosen);
      withAnswers = buildCard(page, { ...side.parsed, entityMatrix: matrix }, entityLinks);
    } catch { /* compared as is */ }
    if (rowChanges(side.html, withAnswers, chosen)) out.push('other facility rows (their answer wording, notes, line breaks or links) would change');
  }
  const was = outsideFacilityTable(side.html);
  const now = outsideFacilityTable(rebuilt);
  if (was.links !== now.links) out.push('some links on it would change');
  if (was.text !== now.text) out.push('some of its other text would change');
  if (was.format !== now.format) out.push('some bold, italic or pictures would be lost');
  return out;
};

/**
 * choices: [{ entity, answer }] (answer: 'YES' | 'NO' | 'OOS').
 * Returns { writes: [{ page, procedure, field, before, html, entities }], blocked: [{ page, reason }] }.
 * A card already giving every chosen answer gets no write, so its approval stands.
 * A card whose rebuild would change more than those answers is blocked: the
 * editor shows the whole change, so the person is sent there.
 */
export const planSettle = ({ group, choices, entityLinks }) => {
  const { sides, comparable } = compareExam(group);
  const writes = [];
  const blocked = [];
  if (!comparable) {
    for (const p of PAGES) if (sides[p].problem) blocked.push({ page: p, reason: sides[p].problem });
    return { writes, blocked };
  }
  // An answer with extra words can't be copied or replaced by a bare answer
  // without losing them: that facility is changed in the editor. Checked on
  // the cards as they are now for every chosen facility, whether or not the
  // cards still disagree about it.
  const chosenKeys = new Set(choices.map((c) => key(c.entity)));
  const worded = new Map();
  for (const page of PAGES) {
    const parsedRows = new Map((sides[page].parsed.entityMatrix || []).map((r) => [key(r.entity), r.performs]));
    const cells = facilityRows(sides[page].html).byEntity;
    for (const k of chosenKeys) {
      const said = cells.get(k)?.answer || '';
      if (said && parsedRows.has(k) && said !== parsedRows.get(k)) {
        if (!worded.has(k)) worded.set(k, []);
        worded.get(k).push(`the ${cardKind(page)} says “${said}”`);
      }
    }
  }
  for (const c of choices) {
    const said = worded.get(key(c.entity));
    if (said) blocked.push({ page: 'SCH', reason: `For ${facilityLabel(c.entity)}, ${said.join(' and ')}. Those words would be lost here, so change this facility in the card’s editor instead.` });
  }
  if (blocked.length) return { writes, blocked };
  const changes = new Map(choices.map((c) => [key(c.entity), { entity: c.entity, performs: c.answer }]));
  for (const page of PAGES) {
    const side = sides[page];
    const rows = side.parsed.entityMatrix || [];
    // Only facilities this card lists and answers differently.
    const mine = new Map([...changes].filter(([k, c]) => rows.some((r) => key(r.entity) === k && r.performs !== c.performs)));
    if (!mine.size) continue;
    const extra = sideEffects(page, side, entityLinks, mine);
    if (extra.length) {
      blocked.push({ page, reason: `Saving the ${cardKind(page)} here would change more than its facility answer: ${extra.join('; ')}. Make this change in its editor instead, and check the card after saving.` });
      continue;
    }
    const { matrix, updated } = applyPerforms(rows, mine);
    if (!updated.length) continue;
    const data = { ...side.parsed, procedureName: side.parsed.procedureName || group.baseName, entityMatrix: matrix };
    writes.push({
      page, procedure: side.item.Procedure, field: FIELD[page], before: side.html, html: buildCard(page, data, entityLinks), entities: updated,
    });
  }
  return { writes, blocked };
};

/** A plan, reduced to what the person agreed to: which cards, from what, to what. */
export const planKey = (plan) => JSON.stringify(plan.writes.map((w) => [w.page, w.before, w.html]));

const quote = (text) => `“${text.length > 120 ? `${text.slice(0, 117)}…` : text}”`;

/**
 * The question asked before the writes. approvals: { SCH, CR } of { hash, state }.
 * notes: { SCH, CR } of Map(entityKey -> note) so the person sees a note that
 * stays beside the new answer. changedMeanwhile: say the card changed since.
 */
export const settleQuestion = ({ examName, choices, writes, approvals = {}, notes = {}, changedMeanwhile = false }) => {
  const lines = choices.map((c) => {
    const kept = PAGES
      .map((p) => [p, notes[p]?.get(key(c.entity))])
      .filter(([, n]) => n)
      .map(([p, n]) => ` Note on the ${pageName(p).toLowerCase()} card stays: ${quote(n)}`);
    return `${facilityLabel(c.entity)}: ${answerWords(c.answer)}.${kept.join('')}`;
  });
  const ended = writes
    .filter((w) => cardPublishStatus(approvals[w.page]?.hash, approvals[w.page]?.state).approved)
    .map((w) => `The ${cardKind(w.page)} was approved to send by ${approvalWho(approvals[w.page].state)}. This change ends that approval.`);
  const one = writes.length === 1;
  const changed = writes.map((w) => `the ${cardKind(w.page)}`).join(' and ');
  return {
    title: changedMeanwhile ? 'The card changed while you were deciding' : 'Make both cards say the same?',
    body: `${changedMeanwhile ? 'Someone saved a change to it just now. Check again. ' : ''}This changes ${changed} for ${examName}, so both cards say:`,
    details: [...lines, ...ended],
    confirmLabel: one ? `Change the ${cardKind(writes[0].page)}` : 'Change both cards',
    cancelLabel: 'Cancel',
  };
};
