// sandbox/seed.js — starting contents for the sandbox database (see firestore.js).
//
// Cards come from the two card files already in this repository
// (src/data.json, src/Batch_MRI.json). Everything else here is made up for
// testing: links point at example.org, review answers and history are samples.

import ctCards from '../src/data.json';
import mriCards from '../src/Batch_MRI.json';
import { DEFAULT_ENTITIES } from '../src/cardParser.js';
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

export const seedSandbox = (Timestamp) => {
  const hoursAgo = (h) => new Timestamp(Date.now() - h * 3600 * 1000);

  const procedures = {};
  for (const row of [...ctCards, ...mriCards]) {
    if (!row || !row.Procedure) continue;
    procedures[toDocId(row.Procedure)] = { ...row };
  }
  const ids = Object.keys(procedures).sort();

  // A realistic spread: about a third already reviewed, a few with comments.
  const reviews = {};
  ids.forEach((id, i) => {
    if (i % 3 === 0) reviews[id] = { comment: '', isFinished: true };
    else if (i % 11 === 0) reviews[id] = { comment: 'Please confirm the weekend hours with the entity before this goes out.', isFinished: false };
  });

  const entityLinks = {};
  for (const code of DEFAULT_ENTITIES) {
    entityLinks[code] = {
      sch: `https://example.org/entity/${code.toLowerCase()}/scheduling`,
      cr: `https://example.org/entity/${code.toLowerCase()}/clinical-review`,
    };
  }

  const oosProcedures = {};
  for (const [name, modalityId] of OOS) oosProcedures[toDocId(name)] = { name, modalityId };

  const tipSheets = {};
  for (const [displayName, slug] of TIP_SHEETS) {
    tipSheets[slug] = { displayName, url: `https://example.org/tip-sheets/${slug}.pdf`, modality: displayName.startsWith('MRI') ? 'MRI' : 'CT' };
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
        { id: 'sample-sch-1-a', exam: 'CT HEAD', priority: 'High', issue: 'STAT line names an old phone extension.', old: 'Call ext. 1234 before scheduling STAT.', now: 'Call ext. 1234 before scheduling STAT.', fix: 'Call the entity CT desk before scheduling STAT.' },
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
