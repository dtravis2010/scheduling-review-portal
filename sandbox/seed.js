// sandbox/seed.js — starting contents for the sandbox database (see firestore.js).
//
// Everything here is practice data. The exam names and exam types come from the
// two card files already in this repository (src/data.json, src/Batch_MRI.json);
// the cards themselves are rebuilt with the site's own card builder so they have
// the same layout as the cards on the real site (a facility table with an answer
// and a note per facility). The answers, notes, codes, links, review marks and
// history are made up and follow fixed patterns, so every reset gives the same
// data.
//
// What the patterns produce (85 exams, two cards each):
//   - most exams: offered at most facilities, one to three "NO" or "OOS" rows,
//     a few rows with notes
//   - every sixth exam: offered at every facility
//   - five exams: the whole card marked out of scope (both cards)
//   - one exam: no facility offers it
//   - eight exams: the scheduling card and the clinical review card disagree
//     about one facility
//   - two exams keep the old card layout from the files, so the screens can be
//     checked against a card that has no facility table

import ctCards from '../src/data.json';
import mriCards from '../src/Batch_MRI.json';
import { DEFAULT_ENTITIES } from '../src/cardParser.js';
import { buildCardHTML, buildCRCardHTML } from '../src/cardBuilder.js';
import {
  STANDARD_STAT_BULLETS,
  STANDARD_ASAP_BULLETS,
  STANDARD_SPECIAL_NEEDS_BULLETS,
} from '../src/standardCallouts.js';
import { toDocId } from '../src/docIds.js';

const OOS = [
  ['ANAL ULTRASOUND', 5], ['BARIUM ENEMA', 3], ['BONE DENSITY (DEXA)', 6], ['BREAST BIOPSY', 6],
  ['CT GUIDED BIOPSY', 1], ['ECHOCARDIOGRAM', 4], ['HYSTEROSALPINGOGRAM (HSG)', 3], ['LUMBAR PUNCTURE', 8],
  ['MRI BRAIN FUNCTIONAL', 2], ['MYELOGRAM', 8], ['NM THYROID UPTAKE', 7], ['PARACENTESIS', 8],
  ['PET CT', 7], ['STEREOTACTIC BREAST BIOPSY', 6], ['THORACENTESIS', 8], ['X-RAY (ALL)', 3],
];

const TIP_SHEETS = [
  ['CT Contrast Allergy Premedication', 'ct-contrast-allergy'],
  ['CT Renal Function (eGFR) Guidelines', 'ct-renal-function'],
  ['MRI Implant Safety Screening', 'mri-implant-safety'],
  ['MRI Sedation and Claustrophobia', 'mri-sedation'],
  ['Have You Seen Me (Protocol Lookup)', 'have-you-seen-me'],
];
const tipSheetUrl = (slug) => `https://example.org/tip-sheets/${slug}.pdf`;

// Same short names the site uses when it creates a new card.
const MODALITY_SHORT = { 1: 'CT', 2: 'MRI', 3: 'GI / Fluoro', 4: 'Vascular Ultrasound', 5: 'Ultrasound' };

// These two keep the old layout exactly as it is in the files.
const OLD_LAYOUT = new Set(['BONE SCAN (NM)', 'PACEMAKER CARD EXAMPLES']);

// The old-layout cards are copied from the repository's data files as they
// are, so take any email address out of their text.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const withoutAddresses = (row) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'string' ? v.replace(EMAIL, 'name@example.org') : v]));

const flip = (answer) => (answer === 'YES' ? 'NO' : 'YES');

// The answer for exam i at facility j. Fixed arithmetic, no randomness.
const answerFor = (i, j) => {
  if (i % 6 === 0) return 'YES';
  const h = (i * 31 + j * 17) % 29;
  if (h === 0 || h === 7) return 'NO';
  if (h === 13) return 'OOS';
  return 'YES';
};

const noteFor = (answer, i, j) => {
  if (answer === 'NO') return (i + j) % 3 === 0 ? 'Sample note: not done at this facility.' : '';
  if (answer === 'OOS') return 'Sample note: scheduled by the facility. Transfer the caller.';
  return (i * 3 + j) % 37 === 0 ? 'Sample note: weekdays only.' : '';
};

const matrixFor = (i, noneOffer) => DEFAULT_ENTITIES.map((entity, j) => {
  const performs = noneOffer ? 'NO' : answerFor(i, j);
  return { entity, performs, notes: noneOffer ? '' : noteFor(performs, i, j) };
});

const sampleCode = (i, k) => `IMG${1000 + i * 3 + k}`;
// Five digits that are not real billing codes.
const sampleCpt = (i, k) => `000${10 + i}`.slice(-5).replace(/.$/, String(k));

const orderOptionsFor = (name, i) => {
  const rows = [{
    visitType: `${name} WITHOUT CONTRAST`, code: sampleCode(i, 0), cpt: sampleCpt(i, 0),
    contrast: 'Without', instructions: 'Sample instruction: no prep needed.',
  }];
  if (i % 2 === 0) rows.push({
    visitType: `${name} WITH CONTRAST`, code: sampleCode(i, 1), cpt: sampleCpt(i, 1),
    contrast: 'With', instructions: 'Sample instruction: nothing to eat for 4 hours before the exam.',
  });
  if (i % 5 === 0) rows.push({
    visitType: `${name} WITH AND WITHOUT CONTRAST`, code: sampleCode(i, 2), cpt: sampleCpt(i, 2),
    contrast: 'With and without', instructions: 'Sample instruction: recent kidney lab result needed.',
  });
  return rows;
};

const buildPair = (name, modalityId, i, entityLinks) => {
  const modality = MODALITY_SHORT[modalityId] || 'CT';
  const wholeCardOos = i % 17 === 5;
  const noneOffer = i === 40;
  const disagree = !wholeCardOos && !noneOffer && i % 10 === 3;

  const schMatrix = matrixFor(i, noneOffer);
  const crMatrix = schMatrix.map((row, j) => (
    disagree && j === i % DEFAULT_ENTITIES.length
      ? { ...row, performs: flip(row.performs === 'OOS' ? 'NO' : row.performs), notes: '' }
      : { ...row }
  ));

  const shared = {
    outOfScope: wholeCardOos,
    outOfScopeReason: wholeCardOos && i % 2 === 0 ? 'Sample reason: scheduled by the facility. Transfer the caller.' : '',
    procedureName: name,
    modality,
    modalityDescription: i % 9 === 4 ? 'Sample description of the exam type.' : '',
    headerImage: '',
  };

  const sch = {
    ...shared,
    orderOptions: orderOptionsFor(name, i),
    sharedEntityNotes: i % 4 === 0 ? ['Sample shared note: ask the patient to arrive 15 minutes early.'] : [],
    entityMatrix: schMatrix,
    stat: [...STANDARD_STAT_BULLETS],
    asap: [...STANDARD_ASAP_BULLETS],
    specialNeeds: [...STANDARD_SPECIAL_NEEDS_BULLETS],
  };

  const sheet = TIP_SHEETS[i % TIP_SHEETS.length];
  const cr = {
    ...shared,
    description: `Sample description for ${name}. Practice data only.`,
    epicOrderables: orderOptionsFor(name, i).map((row) => ({
      orderableName: row.visitType, contrast: row.contrast, epicId: row.code,
    })),
    tipSheets: i % 3 === 0 ? [{ title: sheet[0], link: tipSheetUrl(sheet[1]) }] : [],
    standardCRNotes: i % 2 === 1
      ? '- Sample note: check the order for the side of the body.\n- Sample note: confirm contrast allergy history.'
      : '',
    entityMatrix: crMatrix,
  };

  const base = { Entity0Id: 24, ModalityId: modalityId };
  return [
    { ...base, Procedure: `${name}_SCH`, Scheduling_x0020_Instructions: buildCardHTML(sch, entityLinks), Clinical_x0020_Review_x0020_Notes: '' },
    { ...base, Procedure: `${name}_CR`, Scheduling_x0020_Instructions: '', Clinical_x0020_Review_x0020_Notes: buildCRCardHTML(cr, entityLinks) },
  ];
};

export const seedSandbox = (Timestamp) => {
  const hoursAgo = (h) => new Timestamp(Date.now() - h * 3600 * 1000);

  const entityLinks = {};
  for (const code of DEFAULT_ENTITIES) {
    entityLinks[code] = {
      sch: `https://example.org/entity/${code.toLowerCase()}/scheduling`,
      cr: `https://example.org/entity/${code.toLowerCase()}/clinical-review`,
    };
  }

  // Exam names and exam types from the card files; old-layout rows kept aside.
  const fileRows = [...ctCards, ...mriCards].filter((row) => row && row.Procedure);
  const exams = new Map();
  for (const row of fileRows) {
    const m = row.Procedure.match(/^(.*)_(SCH|CR)$/);
    if (m && !exams.has(m[1])) exams.set(m[1], row.ModalityId);
  }

  const procedures = {};
  [...exams.keys()].sort().forEach((name, i) => {
    if (OLD_LAYOUT.has(name)) {
      for (const row of fileRows) {
        if (row.Procedure === `${name}_SCH` || row.Procedure === `${name}_CR`) procedures[toDocId(row.Procedure)] = withoutAddresses(row);
      }
      return;
    }
    for (const row of buildPair(name, exams.get(name), i, entityLinks)) procedures[toDocId(row.Procedure)] = row;
  });
  const ids = Object.keys(procedures).sort();

  // A realistic spread: about a third already reviewed, a few with comments.
  const reviews = {};
  ids.forEach((id, i) => {
    if (i % 3 === 0) reviews[id] = { comment: '', isFinished: true };
    else if (i % 11 === 0) reviews[id] = { comment: 'Please confirm the weekend hours with the facility before this goes out.', isFinished: false };
  });

  const oosProcedures = {};
  for (const [name, modalityId] of OOS) oosProcedures[toDocId(name)] = { name, modalityId };

  const tipSheets = {};
  for (const [displayName, slug] of TIP_SHEETS) {
    tipSheets[slug] = { displayName, url: tipSheetUrl(slug), modality: displayName.startsWith('MRI') ? 'MRI' : 'CT' };
  }

  const firstSch = ids.find((id) => id.endsWith('_SCH')) || ids[0];
  const auditLog = {
    sample1: { coll: 'reviews', docId: firstSch, label: firstSch, action: 'update', before: { isFinished: false }, after: { isFinished: true }, ts: hoursAgo(30) },
    sample2: { coll: 'oosProcedures', docId: 'PET CT', label: 'PET CT', action: 'create', before: null, after: { name: 'PET CT', modalityId: 7 }, ts: hoursAgo(52) },
    sample3: { coll: 'entityLinks', docId: 'THA', label: 'THA', action: 'update', before: { sch: '' }, after: { sch: 'https://example.org/entity/tha/scheduling' }, ts: hoursAgo(100) },
  };

  const reviewItems = {
    'sample-sch-1': {
      id: 'sample-sch-1', order: 1, page: 'SCH', name: 'Sample group: wording fixes',
      description: 'Made-up examples so the Change review page has something to show in the sandbox.',
      items: [
        { id: 'sample-sch-1-a', exam: 'CT HEAD', priority: 'High', issue: 'STAT line names an old phone extension.', old: 'Call ext. 1234 before scheduling STAT.', now: 'Call ext. 1234 before scheduling STAT.', fix: 'Call the facility CT desk before scheduling STAT.' },
        { id: 'sample-sch-1-b', exam: 'CT ABDOMEN', priority: 'Medium', issue: 'Prep text repeats the same sentence twice.', old: 'NPO 4 hours. NPO 4 hours.', now: 'NPO 4 hours. NPO 4 hours.', fix: 'NPO 4 hours.' },
        { id: 'sample-sch-1-c', exam: 'MRI BRAIN', priority: 'Low', issue: 'Spelling.', old: 'Screeening form required.', now: 'Screeening form required.', fix: 'Screening form required.' },
      ],
    },
    'sample-cr-1': {
      id: 'sample-cr-1', order: 1, page: 'CR', name: 'Sample group: clinical review notes',
      description: 'Made-up examples for the clinical review page.',
      items: [
        { id: 'sample-cr-1-a', exam: 'CT CHEST THORAX', priority: 'High', issue: 'Contrast rule is missing the eGFR cutoff.', old: 'Check labs.', now: 'Check labs.', fix: 'Check eGFR within 30 days for contrast orders.' },
        { id: 'sample-cr-1-b', exam: 'MRI CARDIAC', priority: 'Medium', issue: 'Tip sheet title is out of date.', old: 'See cardiac sheet.', now: 'See cardiac sheet.', fix: 'See the MRI Cardiac tip sheet.' },
      ],
    },
  };

  return {
    procedures,
    reviews,
    entityLinks,
    oosProcedures,
    tipSheets,
    publishState: {},
    botPublishState: {},
    auditLog,
    reviewItems,
    reviewDecisions: {},
  };
};
