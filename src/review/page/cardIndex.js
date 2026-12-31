// src/review/page/cardIndex.js — turns the stored cards into the exams the list
// shows: one entry per exam, its visible text for the search box, and where its
// two cards disagree. Parsing is cached per card, so a snapshot only pays for
// the cards that changed.
import { parseCard, parseCRCard } from '../../cardParser';
import { stripOOSPreserved } from '../../cardBuilder';
import { facilityAnswersNotOnCard } from '../../cardLayout';
import { matrixMismatches } from '../../reviewHelpers';

const CACHE_LIMIT = 3000;

// Visible text of a card: markup, the hidden out-of-scope data island and
// encodings like &amp; don't count. Parsed in an inert document (nothing in the
// card runs or loads).
const textCache = new Map();
let searchDoc = null;
export const visibleText = (html) => {
  if (!html) return '';
  let text = textCache.get(html);
  if (text === undefined) {
    if (textCache.size > CACHE_LIMIT) textCache.clear();
    if (!searchDoc) searchDoc = document.implementation.createHTMLDocument('');
    const div = searchDoc.createElement('div');
    div.innerHTML = stripOOSPreserved(html);
    div.querySelectorAll('style, script').forEach((n) => n.remove());
    text = (div.textContent || '').replace(/\s+/g, ' ').toLowerCase();
    textCache.set(html, text);
  }
  return text;
};

const parseCache = new Map();
const cachedParse = (parse, html) => {
  const key = `${parse === parseCard ? 'S' : 'C'}:${html}`;
  if (!parseCache.has(key)) {
    if (parseCache.size > CACHE_LIMIT) parseCache.clear();
    const parsed = parse(html);
    // noList: no facility table, so the parser filled in answers nobody gave.
    parseCache.set(key, { outOfScope: !!parsed.outOfScope, entityMatrix: parsed.entityMatrix || [], noList: facilityAnswersNotOnCard(html, parsed) });
  }
  return parseCache.get(key);
};

/** One group per exam ({ baseName, schItem, crItem, … }), in stored order. */
export const groupExams = (dbProcedures) => {
  const groups = new Map();
  for (const item of dbProcedures) {
    if (!item?.Procedure) continue;
    const baseName = item.Procedure.replace(/_CR$|_SCH$/, '');
    if (!groups.has(baseName)) {
      groups.set(baseName, { baseName, schItem: null, crItem: null, Entity0Id: item.Entity0Id, ModalityId: item.ModalityId });
    }
    groups.get(baseName)[item.Procedure.endsWith('_CR') ? 'crItem' : 'schItem'] = item;
  }
  return [...groups.values()];
};

/**
 * Facilities whose answer differs between each exam's two cards
 * (baseName → [{ entity, sch, cr }]). Exams where either card is out of scope,
 * or has no facility table (its answers are made up), are skipped.
 */
export const findMismatches = (groups) => {
  const out = {};
  for (const { baseName, schItem, crItem } of groups) {
    // schItem also holds a card with neither suffix; only a real pair compares.
    if (!schItem?.Procedure.endsWith('_SCH') || !crItem) continue;
    try {
      const sch = cachedParse(parseCard, schItem.Scheduling_x0020_Instructions || '');
      const cr = cachedParse(parseCRCard, crItem.Clinical_x0020_Review_x0020_Notes || crItem.Scheduling_x0020_Instructions || '');
      if (sch.outOfScope || cr.outOfScope || sch.noList || cr.noList) continue;
      const list = matrixMismatches(sch.entityMatrix, cr.entityMatrix);
      if (list.length) out[baseName] = list;
    } catch (e) {
      console.warn(`Couldn't compare ${baseName} cards:`, e);
    }
  }
  return out;
};

export const cardKey = (baseName, page) => `${baseName}_${page}`.replace(/\//g, '-');

/** An exam name as typed in an address, made comparable with a stored one. */
export const sameNameKey = (name) => String(name || '').replace(/\//g, '-').replace(/\s+/g, ' ').trim().toUpperCase();
