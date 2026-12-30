// src/review/page/exportCards.js — the SharePoint card files and the comments
// spreadsheet. File contents are fixed: the flow that reads them depends on them.
import { cardHash, portalCardHtml } from '../../publish/canonical';
import { buildChangesExport } from '../../publish/changes';
import { compareRebuild, fullExportHtml } from '../../publish/roundTrip';
import { cardKey } from './cardIndex';
import { PAGE_CARD, plural, shortList } from './resultText';

const today = () => new Date().toISOString().slice(0, 10);
const examName = (procedure) => procedure.replace(/_(SCH|CR)$/, '');
const UPLOAD_STEP = 'Upload this file to the Power Automate flow that updates the Scheduling Reference list.';
const ADMIN_NOTE = 'For the portal owner: run scripts/verifyPublished.mjs on a fresh list export to record what was sent.';

const download = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
export const downloadCardFile = (rows, fileName) =>
  download(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }), fileName);

// ---- approved changes ----------------------------------------------------------

/**
 * Only cards that are approved AND changed since they were last sent: stored
 * HTML in SharePoint form plus ContentHash. "Sent" is recorded afterwards by
 * scripts/verifyPublished.mjs, not by this button.
 */
export const planChanges = ({ page, dbProcedures, cardHashes, publishState, entityLinks }) => {
  const { rows, manifest } = buildChangesExport({ procedures: dbProcedures, page, hashes: cardHashes, publishState });
  // Cards go out as approved, so ones whose facility links are out of date are named.
  const staleLinks = Object.keys(entityLinks).length === 0 ? [] : rows
    .filter((r) => {
      const c = compareRebuild(dbProcedures.find((p) => p.Procedure === r.Procedure), entityLinks);
      return c.linksChanged && !c.textChanged;
    })
    .map((r) => examName(r.Procedure));
  return { page, rows, manifest, staleLinks, fileName: `Update_${page}_changes_${today()}.json` };
};

export const changesQuestion = ({ page, rows }) => ({
  title: `Download ${plural(rows.length, `approved ${PAGE_CARD[page]} card`)} for SharePoint?`,
  body: 'This makes a file to upload. Nothing changes in SharePoint until it is uploaded.',
  details: shortList(rows.map((r) => examName(r.Procedure)), 20),
  confirmLabel: `Download ${plural(rows.length, 'card')}`,
});

export const changesResult = ({ page, rows, manifest, staleLinks, fileName }) => {
  const sections = [];
  if (rows.length) {
    sections.push({
      heading: 'Next',
      items: [UPLOAD_STEP, 'Tell the portal owner once it is uploaded. Until then these cards keep showing as approved to send.'],
    });
    sections.push({
      heading: `In the file (${rows.length})`,
      items: shortList(manifest.exported.map((e) =>
        `${examName(e.procedure)}: approved by ${e.approvedBy || 'someone'}${e.approvedAt ? ` on ${e.approvedAt.slice(0, 10)}` : ''}${e.firstPublish ? ' (new to the list)' : ''}`), 15),
    });
  }
  const leftOut = (heading, names) => {
    if (names.length) sections.push({ heading: `${heading} (${names.length})`, items: shortList(names.map(examName), 8) });
  };
  leftOut('Left out: changed but not approved', manifest.changedNotApproved);
  leftOut('Left out: edited after approval, so it must be approved again', manifest.approvalVoid);
  leftOut('Left out: still being checked. Wait a few seconds and try again', manifest.missingHash);
  if (staleLinks.length) {
    sections.push({
      heading: `Facility links are out of date on ${plural(staleLinks.length, 'card')} in the file`,
      items: [...shortList(staleLinks, 8), 'If the links matter, open and save each card to refresh them, then approve it again.'],
    });
  }
  sections.push({
    heading: 'Also',
    items: [
      `${plural(manifest.unchanged, 'card has', 'cards have')} not changed since last sent.`,
      'The out of scope list is not part of this file. Download it from the Out of scope list section.',
    ],
  });
  return {
    tone: rows.length ? 'ok' : 'info',
    title: rows.length ? `Downloaded ${fileName}` : `No ${PAGE_CARD[page]} card is both approved and changed`,
    text: rows.length ? '' : 'Nothing was downloaded.',
    sections,
    note: rows.length ? ADMIN_NOTE : '',
  };
};

// ---- every card (emergency) ------------------------------------------------------

export const everyCard = (page, dbProcedures) => dbProcedures.filter((p) => p.Procedure && p.Procedure.endsWith(`_${page}`));

export const everyCardQuestion = (page, count) => ({
  title: `Emergency: download all ${plural(count, `${PAGE_CARD[page]} card`)}?`,
  body: 'Once this file is uploaded, every one of these cards is overwritten in SharePoint, approved or not. For normal updates use \u201cSend approved card changes to SharePoint\u201d.',
  confirmLabel: `Download all ${plural(count, 'card')}`,
  tone: 'danger',
});

/**
 * Sends the stored HTML (a rebuild loses text on some cards) unless a rebuild
 * only refreshes facility links. The Clinical_x0020_Review_x0020_Notes column is
 * a legacy field that must always be empty in the file, otherwise the flow
 * ignores the clinical review HTML and silently writes blanks.
 */
export const buildEveryCard = async (cards, entityLinks) => {
  let rebuilt = 0;
  const items = [];
  for (const p of cards) {
    let html;
    try {
      const out = fullExportHtml(p, entityLinks);
      html = out.html;
      if (out.source === 'rebuilt') rebuilt++;
    } catch (err) {
      console.warn(`Export: could not check ${p.Procedure}, using stored HTML`, err);
      html = portalCardHtml(p);
    }
    items.push({
      Entity0Id: p.Entity0Id ?? 24,
      ModalityId: p.ModalityId,
      Procedure: p.Procedure,
      Scheduling_x0020_Instructions: html,
      Clinical_x0020_Review_x0020_Notes: '',
      ContentHash: await cardHash(html),
    });
  }
  return { items, rebuilt };
};

export const everyCardFile = (page) => `Update_${page}_${today()}.json`;

export const everyCardResult = ({ page, fileName, count, rebuilt }) => ({
  tone: 'ok',
  title: `Downloaded ${fileName}`,
  text: `All ${plural(count, `${PAGE_CARD[page]} card`)}: ${rebuilt} with refreshed facility links, ${count - rebuilt} exactly as saved.`,
  sections: [{ heading: 'Next', items: [UPLOAD_STEP, 'Tell the portal owner once it is uploaded.'] }],
  note: ADMIN_NOTE,
});

// ---- reviewer comments -------------------------------------------------------------

// Spreadsheet cell: quotes doubled, and a leading = + - @ (or tab / carriage
// return) neutralised with a ' so Excel shows the text instead of running it.
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export const downloadComments = (groups, reviewsDB, page) => {
  const pageLabel = page === 'SCH' ? 'Scheduling' : 'Clinical Review';
  const lines = groups.map((group) => {
    const review = reviewsDB[cardKey(group.baseName, page)] || {};
    return `${[group.baseName, pageLabel, review.isFinished ? 'Yes' : 'No', review.comment || ''].map(csvCell).join(',')}\n`;
  });
  // BOM so Excel opens the file as UTF-8 instead of mangling accents and symbols.
  download(
    new Blob([`\uFEFFProcedure,Page,Finished,Comment\n${lines.join('')}`], { type: 'text/csv;charset=utf-8;' }),
    'scheduling-review-data.csv',
  );
};
