// settle.js — makes an exam's two cards give the same answer for facilities
// they disagree about. Pure: works out what to write; the page writes it.
import { facilityAnswersNotOnCard } from '../../cardLayout';
import { readCard } from '../../cardRead';
import { facilityLabel } from '../../lookup/liveExams';
import { applyPerforms } from '../../performsSync';
import { cardPublishStatus } from '../../publish/changes';
import { answerWords, approvalWho, cardKind } from '../../reviewHelpers';
import { buildCard } from '../card/savePlan';

export const FIELD = { SCH: 'Scheduling_x0020_Instructions', CR: 'Clinical_x0020_Review_x0020_Notes' };
const key = (entity) => String(entity || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The card's stored HTML, read the same way the editor's answer copy reads it. */
export const storedHtml = (page, item) => (page === 'SCH'
  ? (item?.Scheduling_x0020_Instructions || '')
  : (item?.Clinical_x0020_Review_x0020_Notes || item?.Scheduling_x0020_Instructions || ''));

/**
 * Can this card's facility answers be changed from the compare page? Not when
 * it has no facility table (its answers would be made up for every other
 * facility) or its layout can't be read. Returns '' or the reason.
 */
export const cantSettle = (page, item) => {
  if (!item) return `There is no ${cardKind(page)}.`;
  const html = storedHtml(page, item);
  let parsed;
  try { parsed = readCard(page, html); } catch { return `The ${cardKind(page)} can’t be read. Open it in the editor.`; }
  if (facilityAnswersNotOnCard(html, parsed)) return `The ${cardKind(page)} has no facility table. Set its answers in its editor.`;
  return '';
};

/**
 * choices: [{ entity, answer }] (answer: 'YES' | 'NO' | 'OOS').
 * Returns { writes: [{ page, procedure, field, html, entities }], blocked: [{ page, reason }] }.
 * A card already giving every chosen answer gets no write, so its approval stands.
 */
export const planSettle = ({ group, choices, entityLinks }) => {
  const changes = new Map(choices.map((c) => [key(c.entity), { entity: c.entity, performs: c.answer }]));
  const writes = [];
  const blocked = [];
  for (const page of ['SCH', 'CR']) {
    const item = page === 'SCH' ? group.schItem : group.crItem;
    if (!item) continue;
    const html = storedHtml(page, item);
    let parsed;
    try { parsed = readCard(page, html); } catch { parsed = null; }
    const rows = parsed?.entityMatrix || [];
    // Only facilities this card lists and answers differently.
    const mine = new Map([...changes].filter(([k, c]) => rows.some((r) => key(r.entity) === k && r.performs !== c.performs)));
    if (!mine.size) continue;
    const reason = cantSettle(page, item);
    if (reason) {
      blocked.push({ page, reason });
      continue;
    }
    const { matrix, updated } = applyPerforms(rows, mine);
    if (!updated.length) continue;
    const data = { ...parsed, procedureName: parsed.procedureName || group.baseName, entityMatrix: matrix };
    writes.push({ page, procedure: item.Procedure, field: FIELD[page], html: buildCard(page, data, entityLinks), entities: updated });
  }
  return { writes, blocked };
};

/** The question asked before the writes. approvals: { SCH, CR } of { hash, state }. */
export const settleQuestion = ({ examName, choices, writes, approvals = {} }) => {
  const details = choices.map((c) => `${facilityLabel(c.entity)}: ${answerWords(c.answer)}`);
  const changed = writes.map((w) => `the ${cardKind(w.page)}`).join(' and ');
  const ended = writes
    .filter((w) => cardPublishStatus(approvals[w.page]?.hash, approvals[w.page]?.state).approved)
    .map((w) => `The ${cardKind(w.page)} was approved to send by ${approvalWho(approvals[w.page].state)}. This change ends that approval.`);
  return {
    title: 'Make both cards say the same?',
    body: `This changes ${changed} for ${examName}. Both cards will say:`,
    details: [...details, ...ended],
    confirmLabel: 'Save on both cards',
    cancelLabel: 'Cancel',
  };
};
