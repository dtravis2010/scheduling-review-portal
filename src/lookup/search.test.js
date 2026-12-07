// Run with `npm test` (Node's built-in test runner, no extra packages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchExams, protocolsFor, tokenize, pickSelectedExam, spellOut } from './search.js';
import { SAMPLE_EXAMS, FACILITIES, CATEGORIES } from './sampleExams.js';

const ids = (query, opts = {}) =>
  searchExams(SAMPLE_EXAMS, { query, ...opts }).results.map((r) => r.exam.id);

test('plain "CT lower extremity" finds the parent exam and never MAKO', () => {
  for (const q of ['CT lower extremity', 'ct lower extremity', 'CT LOWER EXTREMITY WO CONTRAST', 'ct lower', 'lower extremity']) {
    const found = ids(q);
    assert.ok(found.includes('ct-lower-extremity'), `${q} should find CT Lower Extremity`);
    assert.ok(!found.includes('ct-mako'), `${q} must not match MAKO`);
  }
  assert.equal(ids('CT lower extremity')[0], 'ct-lower-extremity');
});

test('generic CT and body-part wording does not match MAKO', () => {
  for (const q of ['ct', 'ct knee', 'ct hip', 'knee', 'hip', 'ct leg', 'ct ankle', 'ct lower extremity wo']) {
    assert.ok(!ids(q).includes('ct-mako'), `${q} must not match MAKO`);
  }
});

test('MAKO wording finds the MAKO protocol first', () => {
  for (const q of ['mako', 'MAKO', 'ct mako', 'mako knee', 'robotic knee planning', 'mak']) {
    assert.equal(ids(q)[0], 'ct-mako', `${q} should rank MAKO first`);
  }
});

test('protocol orderables are not searchable (MAKO shares the parent order name)', () => {
  const mako = SAMPLE_EXAMS.find((e) => e.id === 'ct-mako');
  const parent = SAMPLE_EXAMS.find((e) => e.id === 'ct-lower-extremity');
  assert.ok(parent.orderables.includes(mako.orderables[0]), 'fixture: shared orderable');
  assert.deepEqual(ids(mako.orderables[0]), ['ct-lower-extremity']);
});

test('same rule holds for MRI Brain vs the seizure protocol', () => {
  assert.ok(!ids('mri brain').includes('mri-brain-seizure'));
  assert.ok(!ids('MRI BRAIN WO CONTRAST').includes('mri-brain-seizure'));
  assert.equal(ids('seizure')[0], 'mri-brain-seizure');
  assert.equal(ids('epilepsy mri')[0], 'mri-brain-seizure');
});

test('ranking: name beats alias beats orderable', () => {
  const r = searchExams(SAMPLE_EXAMS, { query: 'mri brain' }).results;
  assert.equal(r[0].exam.id, 'mri-brain');
  assert.equal(r[0].matchedOn, 'name');

  const alias = searchExams(SAMPLE_EXAMS, { query: 'barium swallow' }).results;
  assert.equal(alias[0].exam.id, 'fluoro-esophagram');
  assert.equal(alias[0].matchedOn, 'alias');

  const orderable = searchExams(SAMPLE_EXAMS, { query: 'tomo' }).results;
  assert.equal(orderable[0].exam.id, 'mammo-screening');
  assert.equal(orderable[0].matchedOn, 'orderable');

  // "lower extremity" hits two names; the CT one and the venous one both rank as name matches.
  const both = searchExams(SAMPLE_EXAMS, { query: 'lower extremity' }).results;
  assert.ok(both.every((m) => m.matchedOn === 'name'));
});

test('common wording (aliases) finds the right exam', () => {
  assert.equal(ids('dvt study')[0], 'us-venous-lower-extremity');
  assert.equal(ids('bone scan')[0], 'nm-bone-scan');
  assert.equal(ids('mammo')[0], 'mammo-screening');
  assert.equal(ids('ct belly')[0], 'ct-abdomen-pelvis');
});

test('partial words and case are forgiving', () => {
  assert.equal(ids('Ct Abd')[0], 'ct-abdomen-pelvis');
  assert.equal(ids('ultras abd')[0], 'us-abdomen-complete');
  assert.deepEqual(tokenize('CT HEAD W/O'), ['ct', 'head', 'wo']);
});

test('no match returns an empty list', () => {
  assert.deepEqual(ids('pet scan'), []);
});

test('empty query lists every exam alphabetically', () => {
  const found = ids('');
  assert.equal(found.length, SAMPLE_EXAMS.length);
  const names = searchExams(SAMPLE_EXAMS, {}).results.map((r) => r.exam.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

test('category filter narrows results', () => {
  const found = searchExams(SAMPLE_EXAMS, { category: 'MRI' }).results;
  assert.ok(found.length > 0);
  assert.ok(found.every((r) => r.exam.category === 'MRI'));
  assert.deepEqual(ids('lower extremity', { category: 'Vascular Ultrasound' }), ['us-venous-lower-extremity']);
});

test('facility filter keeps offered/limited exams and reports the rest', () => {
  const lks = searchExams(SAMPLE_EXAMS, { query: 'mako', facilityId: 'LKS' });
  assert.deepEqual(lks.results, []);
  assert.deepEqual(lks.notOfferedAtFacility.map((r) => r.exam.id), ['ct-mako']);

  assert.deepEqual(ids('mako', { facilityId: 'NGM' }), ['ct-mako']);
  assert.deepEqual(ids('mako', { facilityId: 'CHI' }), ['ct-mako'], 'limited still counts as offered');

  // Parent offered everywhere even where MAKO is not.
  assert.deepEqual(ids('ct lower extremity', { facilityId: 'LKS' }), ['ct-lower-extremity']);
});

test('"transfer" (entity schedules it) stays listed for that facility; "no" is hidden', () => {
  const exam = (id, availability) => ({
    id, kind: 'exam', name: id, category: 'CT', aliases: [id], orderables: [], scheduling: [], clinicalReview: [],
    facilities: [{ facilityId: 'THD', availability, note: '' }],
  });
  const exams = [exam('bagel transfer', 'transfer'), exam('bagel no', 'no')];
  const r = searchExams(exams, { query: 'bagel', facilityId: 'THD' });
  assert.deepEqual(r.results.map((m) => m.exam.id), ['bagel transfer']);
  assert.deepEqual(r.notOfferedAtFacility.map((m) => m.exam.id), ['bagel no']);
});

test('facility and category filters combine', () => {
  const r = searchExams(SAMPLE_EXAMS, { facilityId: 'CHI', category: 'Vascular Ultrasound' });
  assert.deepEqual(r.results, []);
  assert.deepEqual(r.notOfferedAtFacility.map((m) => m.exam.id), ['us-venous-lower-extremity']);
});

test('parent exam lists its special protocols', () => {
  assert.deepEqual(protocolsFor(SAMPLE_EXAMS, 'ct-lower-extremity').map((e) => e.id), ['ct-mako']);
  assert.deepEqual(protocolsFor(SAMPLE_EXAMS, 'ct-head'), []);
});

test('sample data is well-formed', () => {
  const facilityIds = new Set(FACILITIES.map((f) => f.id));
  const examIds = new Set(SAMPLE_EXAMS.map((e) => e.id));
  assert.equal(examIds.size, SAMPLE_EXAMS.length, 'unique ids');
  for (const e of SAMPLE_EXAMS) {
    assert.ok(CATEGORIES.includes(e.category), `${e.id} category`);
    assert.ok(Array.isArray(e.aliases) && Array.isArray(e.orderables), `${e.id} lists`);
    assert.deepEqual(new Set(e.facilities.map((f) => f.facilityId)), facilityIds, `${e.id} covers every facility`);
    for (const f of e.facilities) assert.ok(['yes', 'no', 'limited'].includes(f.availability));
    if (e.kind === 'protocol') assert.ok(examIds.has(e.parentId), `${e.id} parent exists`);
  }
});

test('regression: "ct a/p" finds CT Abdomen and Pelvis only, not MAKO', () => {
  assert.deepEqual(ids('ct a/p'), ['ct-abdomen-pelvis']);
  // One- and two-letter words must match a whole word, never the start of one.
  for (const q of ['ct p', 'ct k', 'ct h', 'ct m', 'ct ma']) {
    assert.ok(!ids(q).includes('ct-mako'), `${q} must not match MAKO`);
  }
  assert.equal(ids('ct mak')[0], 'ct-mako', 'three letters still work as a prefix');
});

test('regression: opening a protocol link after a search opens that protocol', () => {
  // Searching "knee" shows MRI Knee and CT Lower Extremity, but not MAKO.
  const { results } = searchExams(SAMPLE_EXAMS, { query: 'knee' });
  assert.ok(!results.some((r) => r.exam.id === 'ct-mako'));
  // Clicking the MAKO link on CT Lower Extremity must open MAKO, not a result by position.
  assert.equal(pickSelectedExam(SAMPLE_EXAMS, 'ct-mako', results).id, 'ct-mako');
  assert.equal(pickSelectedExam(SAMPLE_EXAMS, 'ct-lower-extremity', []).id, 'ct-lower-extremity');
  // Nothing picked: top result.
  assert.equal(pickSelectedExam(SAMPLE_EXAMS, '', results).id, results[0].exam.id);
  assert.equal(pickSelectedExam(SAMPLE_EXAMS, '', []), null);
});

// --- Wording normalization, typos and filler words --------------------------

const neverMako = [
  'ct knee', 'ct lower extremity', 'ct ext lower', 'CT EXT LOWER WO CON LT', 'ct lwr ext',
  'ct lower extremities', 'ct knees', 'ct lower extremity wo contrast left', 'ct lower extremity scan',
  'ct lowr extremity', 'ct lower extremty', 'ct lower extremity w/o contrast bilat', 'ct a/p',
  'ct c/a/p', 'ct hip exam', 'ct leg w/o contrast', 'extremty', 'lower extremity study',
  'knees', 'ct contrast', 'ct left', 'ct bilateral', 'ct lower extremity test',
];

test('HARD RULE: abbreviations, plurals, typos and filler never surface MAKO', () => {
  for (const q of neverMako) {
    assert.ok(!ids(q).includes('ct-mako'), `${q} must not match MAKO`);
  }
  assert.deepEqual(ids('ct a/p'), ['ct-abdomen-pelvis']);
});

test('HARD RULE: a misspelled protocol word does not make a protocol distinctive', () => {
  // "makko" is one typo away from "mako", but only a correctly spelled word
  // that belongs to the protocol (not its parent) can surface it.
  assert.ok(!ids('makko').includes('ct-mako'));
  assert.ok(!ids('ct makko knee').includes('ct-mako'));
  assert.ok(!ids('siezure').includes('mri-brain-seizure'));
  // Once a real distinctive word is there, other words may carry a typo.
  assert.equal(ids('mako kneee')[0], 'ct-mako');
});

test('HARD RULE: generic MRI Brain wording never surfaces the seizure protocol', () => {
  for (const q of ['mr brain', 'brain mri scan', 'mri brain without contrast', 'magnetic resonance brain w/o', 'mri brian', 'mri brain exam']) {
    const found = ids(q);
    assert.equal(found[0], 'mri-brain', `${q} should find MRI Brain first`);
    assert.ok(!found.includes('mri-brain-seizure'), `${q} must not match the seizure protocol`);
  }
});

test('order-style abbreviations and everyday wording mean the same thing', () => {
  const cases = {
    'us abd': 'us-abdomen-complete',
    'sono abdomen': 'us-abdomen-complete',
    'abdominal ultrasound': 'us-abdomen-complete',
    'ultrasound abd': 'us-abdomen-complete',
    'ct abd pel': 'ct-abdomen-pelvis',
    'ct abdomen pelvis': 'ct-abdomen-pelvis',
    'ct a/p': 'ct-abdomen-pelvis',
    'ct lower ext': 'ct-lower-extremity',
    'ct lwr extremity': 'ct-lower-extremity',
    'ct upper ext': 'ct-upper-extremity',
    'mr brain': 'mri-brain',
    'magnetic resonance brain': 'mri-brain',
    'mr lumbar spine': 'mri-lumbar-spine',
    'mammography': 'mammo-screening',
    'mammo screening': 'mammo-screening',
    'cat scan head': 'ct-head',
    'nm bone': 'nm-bone-scan',
    'ct leg w/o contrast': 'ct-lower-extremity',
    'mri knee left': 'mri-knee',
    'mri knee lt': 'mri-knee',
    'venous doppler lower ext bilat': 'us-venous-lower-extremity',
    'venous dop lower extremity': 'us-venous-lower-extremity',
  };
  for (const [q, id] of Object.entries(cases)) assert.equal(ids(q)[0], id, q);
});

test('abbreviation matches count as exact (rank as high as the spelled-out name)', () => {
  const r = searchExams(SAMPLE_EXAMS, { query: 'ct lower ext' }).results[0];
  assert.equal(r.exam.id, 'ct-lower-extremity');
  assert.equal(r.matchedOn, 'name');
  assert.equal(r.typo, false);
});

test('plurals match the single word', () => {
  assert.deepEqual(ids('knees').slice(0, 2).sort(), ['ct-lower-extremity', 'mri-knee']);
  assert.equal(ids('mri knees')[0], 'mri-knee');
  assert.equal(ids('bone scans')[0], 'nm-bone-scan');
  assert.equal(ids('mammograms')[0], 'mammo-screening');
  // Words ending in -is / -us are not plurals.
  assert.equal(ids('pelvis')[0], 'ct-abdomen-pelvis');
  assert.equal(ids('venous')[0], 'us-venous-lower-extremity');
});

test('filler words and order modifiers do not cause zero results', () => {
  assert.equal(ids('ct head scan')[0], 'ct-head');
  assert.equal(ids('brain mri exam')[0], 'mri-brain');
  assert.equal(ids('barium swallow test')[0], 'fluoro-esophagram');
  assert.equal(ids('mri brain without contrast')[0], 'mri-brain');
  // Filler alone, or with an unknown word, still finds nothing.
  assert.deepEqual(ids('pet scan'), []);
  assert.deepEqual(ids('scan'), ['nm-bone-scan'], 'a filler word typed alone must match literally');
  assert.deepEqual(ids('xray'), []);
});

test('one typo in a long word is forgiven, ranked below correct spellings', () => {
  assert.equal(ids('mamogram')[0], 'mammo-screening');
  assert.equal(ids('ultrasund abdomen')[0], 'us-abdomen-complete');
  assert.equal(ids('brian mri')[0], 'mri-brain');
  assert.equal(ids('esophogram')[0], 'fluoro-esophagram');
  assert.equal(ids('ct lowr extremity')[0], 'ct-lower-extremity', 'a 4-letter word may miss one letter');
  const typo = searchExams(SAMPLE_EXAMS, { query: 'extremty' }).results;
  assert.ok(typo.length > 0 && typo.every((m) => m.typo && m.score < 40), 'typo matches rank below any exact match');
  // Short words get no typo tolerance; prefixes still work.
  assert.deepEqual(ids('ct hed'), []);
  assert.deepEqual(ids('pet'), []);
  assert.equal(ids('kne mri')[0], 'mri-knee');
});

test('tokenize rewrites common multi-word and slash forms', () => {
  assert.deepEqual(tokenize('CT A/P'), ['ct', 'abdomen', 'pelvis']);
  assert.deepEqual(tokenize('ct c/a/p'), ['ct', 'chest', 'abdomen', 'pelvis']);
  assert.deepEqual(tokenize('X-ray chest'), ['xray', 'chest']);
  assert.deepEqual(tokenize('x ray chest'), ['xray', 'chest']);
  assert.deepEqual(tokenize('Magnetic Resonance Imaging brain'), ['mri', 'brain']);
});

test('spellOut gives the spelled-out form of an abbreviation', () => {
  assert.equal(spellOut('EXT'), 'extremity');
  assert.equal(spellOut('abd'), 'abdomen');
  assert.equal(spellOut('BRAIN'), 'BRAIN');
});

// --- Real-style card names (order-style wording, as live QA found them) -----
// Small synthetic records shaped like liveExams.js output. Names follow the
// real cards; orderables and guidance are made up.

const card = (name, extra = {}) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  kind: 'exam',
  name,
  category: 'Other',
  aliases: [name.toLowerCase()],
  orderables: [],
  facilities: [],
  ...extra,
});

const CARDS = [
  card('CT EXT LOWER', { orderables: ['CT EXT LOWER WO CON LT', 'CT EXT LOWER WO CON RT'] }),
  card('CT EXT LOWER MAKO BOLLINGER', { kind: 'protocol', parentId: 'ct-ext-lower', orderables: ['CT EXT LOWER WO CON LT'] }),
  card('CT EXT LOWER PROPHECY ANKLE', { kind: 'protocol', parentId: 'ct-ext-lower', orderables: ['CT EXT LOWER WO CON RT'] }),
  card('CT EXT UPPER'),
  card('CT HEAD'),
  card('CT PELVIS'),
  card('CT ABDOMEN & PELVIS'),
  card('CT CHEST ABDOMEN & PELVIS'),
  card('CT SPINE LUMBAR'),
  card('CT HEART CALCIUM SCORE'),
  card('CT VIRTUAL COLONOSCOPY'),
  card('CTA CHEST'),
  card('CTA PELVIS'),
  card('MRI BRAIN'),
  card('MRI EXT LOWER JNT'),
  card('MRI EXT UPPER JNT'),
  card('MRA HEAD'),
  card('MAMMOGRAM - SCREENING'),
  card('US ABDOMEN COMPLETE'),
  card('US DOP VEIN EXT'),
  card('XR CHEST'),
  card('NM PET CT SKULL TO THIGH'),
  card('FL MECKLES SCAN'),
  card('US THORANCENTESIS'),
  card('ESOPHAGEAL IMPEDENCE'),
];

const cardNames = (query) => searchExams(CARDS, { query }).results.map((r) => r.exam.name);
const topCard = (query) => cardNames(query)[0];

test('real cards: body parts find the EXT LOWER / EXT UPPER / BRAIN card', () => {
  assert.equal(topCard('ct knee'), 'CT EXT LOWER');
  assert.equal(topCard('ct hip'), 'CT EXT LOWER');
  assert.equal(topCard('mri knee'), 'MRI EXT LOWER JNT');
  assert.equal(topCard('mri shoulder'), 'MRI EXT UPPER JNT');
  assert.equal(topCard('ct wrist'), 'CT EXT UPPER');
  assert.equal(topCard('mri head'), 'MRI BRAIN');
  assert.equal(topCard('ct brain'), 'CT HEAD');
  assert.deepEqual(cardNames('knee'), ['CT EXT LOWER', 'MRI EXT LOWER JNT']);
  // A real word in the name still outranks a body-part match.
  assert.equal(topCard('head'), 'CT HEAD');
});

test('HARD RULE (real cards): body parts never make a protocol distinctive', () => {
  // "ankle" is in the PROPHECY name, but it is also CT EXT LOWER wording.
  assert.deepEqual(cardNames('ct ankle'), ['CT EXT LOWER']);
  assert.deepEqual(cardNames('ankle'), ['CT EXT LOWER', 'MRI EXT LOWER JNT']);
  for (const q of ['ct knee', 'ct hip', 'ct leg', 'ct lower extremity', 'ct ext lower', 'CT EXT LOWER WO CON LT', 'ct lowr extremity', 'ct a/p', 'ct ankles', 'ct ankle wo contrast left']) {
    const found = cardNames(q);
    assert.ok(!found.some((n) => /MAKO|PROPHECY/.test(n)), `${q} must not match a protocol: ${found}`);
  }
  assert.equal(topCard('prophecy'), 'CT EXT LOWER PROPHECY ANKLE');
  assert.equal(topCard('ct prophecy ankle'), 'CT EXT LOWER PROPHECY ANKLE');
  assert.equal(topCard('mako'), 'CT EXT LOWER MAKO BOLLINGER');
  assert.ok(!cardNames('prophesy').includes('CT EXT LOWER PROPHECY ANKLE'), 'a misspelled protocol word is not enough');
});

test('real cards: short words match whole words only (a/p, pe)', () => {
  assert.equal(topCard('ct a/p'), 'CT ABDOMEN & PELVIS');
  assert.ok(!cardNames('ct a/p').includes('CT PELVIS'));
  assert.equal(topCard('ct ap'), 'CT ABDOMEN & PELVIS');
  assert.ok(!cardNames('ct ap').includes('CT PELVIS'));
  assert.equal(topCard('cap'), 'CT CHEST ABDOMEN & PELVIS');
  assert.equal(topCard('ct c/a/p'), 'CT CHEST ABDOMEN & PELVIS');
  assert.deepEqual(cardNames('cta pe'), ['CTA CHEST']);
  assert.deepEqual(cardNames('ct p'), [], 'a single letter never matches the start of a word');
});

test('real cards: shorthand finds the card', () => {
  const cases = {
    'ct l spine': 'CT SPINE LUMBAR',
    'pe study': 'CTA CHEST',
    'dvt': 'US DOP VEIN EXT',
    'venous doppler': 'US DOP VEIN EXT',
    'cac': 'CT HEART CALCIUM SCORE',
    'calcium score': 'CT HEART CALCIUM SCORE',
    'x-ray chest': 'XR CHEST',
    'chest xray': 'XR CHEST',
    'abdominal ultrasound': 'US ABDOMEN COMPLETE',
    'pet ct': 'NM PET CT SKULL TO THIGH',
    'pet/ct': 'NM PET CT SKULL TO THIGH',
    'ct angio chest': 'CTA CHEST',
    'mammogram screening': 'MAMMOGRAM - SCREENING',
  };
  for (const [q, name] of Object.entries(cases)) assert.equal(topCard(q), name, q);
});

test('real cards: typos both ways (query or card misspelled)', () => {
  assert.equal(topCard('mri brian'), 'MRI BRAIN');
  assert.equal(topCard('mamo'), 'MAMMOGRAM - SCREENING');
  assert.equal(topCard('colonscopy'), 'CT VIRTUAL COLONOSCOPY');
  // Card names with a misspelling are found by the correct spelling.
  assert.equal(topCard('meckels'), 'FL MECKLES SCAN');
  assert.equal(topCard('thoracentesis'), 'US THORANCENTESIS');
  assert.equal(topCard('esophageal impedance'), 'ESOPHAGEAL IMPEDENCE');
});

// --- Shorthand schedulers type (names and order names as on the real cards) ---
const SHORTHAND_CARDS = [
  card('US GALLBLADDER', { category: 'US General' }),
  card('US ABDOMEN COMPLETE', { category: 'US General', orderables: ['US ABDOMEN', 'US ABDOMEN LIMITED'] }),
  card('MAMMOGRAM - DIAGNOSTIC', { category: 'Mammo/Breast' }),
  card('MAMMOGRAM - SCREENING', { category: 'Mammo/Breast' }),
  card('US DOP VEIN EXT BIL', { category: 'US Vascular', orderables: ['US DOPLR VEIN EXT BILAT', 'US DOPLR VEIN EXT UNI LT'] }),
  card('US DOPPLER ART EXT UPPER', { category: 'US Vascular' }),
  card('US TRANSVAGINAL', { category: 'US General', orderables: ['US TRANSVAGINAL NON OB'] }),
  card('US SCROTUM/TESTICLE', { category: 'US General', orderables: ['US SCROTUM / TESTICLE'] }),
  card('GI ESOPHAGUS', { category: 'Fluoro/GI', orderables: ['GI ESOPHAGUS BARIUM SWALLOW'] }),
  card('HEPATOBILIARY SCAN (HIDA)', { category: 'NM', outOfScope: true }),
  card('THYROID UPTAKE', { category: 'NM', outOfScope: true }),
  card('US THYROID OR NECK', { category: 'US General' }),
  card('PET SCAN', { category: 'PET', outOfScope: true }),
  card('CT CHEST', { category: 'CT' }),
  card('CTA CHEST', { category: 'CTA', orderables: ['CTA CHEST W/WO CONT'] }),
  card('CT THORAX LUNG SCREEN', { category: 'CT', orderables: ['CT LOW DOSE LUNG SCREEN WO CONT'] }),
  card('CT ABDOMEN & PELVIS', { category: 'CT' }),
  card('CT CHEST ABDOMEN & PELVIS', { category: 'CT' }),
  card('CT HEAD', { category: 'CT' }),
  card('BONE SCAN (NM)', { category: 'NM', outOfScope: true }),
  card('GU CYSTOURETHROGRAM VOIDING', { category: 'Fluoro/GI' }),
  card('GI SMALL BOWEL SERIES', { category: 'Fluoro/GI' }),
  card('DEXA (BONE DENSITY)', { category: 'DEXA' }),
];
const short = (query) => searchExams(SHORTHAND_CARDS, { query }).results.map((r) => r.exam.name);

test('shorthand finds the card it is booked as', () => {
  const cases = {
    'ruq us': 'US GALLBLADDER',
    'us ruq': 'US GALLBLADDER',
    'dx mammo': 'MAMMOGRAM - DIAGNOSTIC',
    'le venous': 'US DOP VEIN EXT BIL',
    'venous doppler legs': 'US DOP VEIN EXT BIL',
    'lle venous doppler': 'US DOP VEIN EXT BIL',
    'tv us': 'US TRANSVAGINAL',
    tvus: 'US TRANSVAGINAL',
    'scrotal us': 'US SCROTUM/TESTICLE',
    'testicular ultrasound': 'US SCROTUM/TESTICLE',
    esophagram: 'GI ESOPHAGUS',
    'nm hida': 'HEPATOBILIARY SCAN (HIDA)',
    'pet ct': 'PET SCAN',
    'pet/ct': 'PET SCAN',
    'ct chest pe': 'CTA CHEST',
    'ct pe': 'CTA CHEST',
    ldct: 'CT THORAX LUNG SCREEN',
    'low dose ct chest': 'CT THORAX LUNG SCREEN',
    'ct kub': 'CT ABDOMEN & PELVIS',
    'kidney stone': 'CT ABDOMEN & PELVIS',
    'stone protocol': 'CT ABDOMEN & PELVIS',
    bonescan: 'BONE SCAN (NM)',
    'nm bone scan': 'BONE SCAN (NM)',
    vcug: 'GU CYSTOURETHROGRAM VOIDING',
    sbft: 'GI SMALL BOWEL SERIES',
    dxa: 'DEXA (BONE DENSITY)',
    'gb us': 'US GALLBLADDER',
  };
  for (const [q, name] of Object.entries(cases)) assert.equal(short(q)[0], name, q);
  // RUQ also offers the limited abdomen, below the gallbladder.
  assert.deepEqual(short('ruq us'), ['US GALLBLADDER', 'US ABDOMEN COMPLETE']);
});

test('shorthand stays narrow', () => {
  // Leg wording never finds an arm card, and the reverse.
  assert.ok(!short('le venous').includes('US DOPPLER ART EXT UPPER'));
  assert.deepEqual(short('ue arterial'), ['US DOPPLER ART EXT UPPER']);
  // Kidney stone is the CT A/P, not the CT chest/abdomen/pelvis.
  assert.deepEqual(short('ct kub'), ['CT ABDOMEN & PELVIS']);
  // "nm" is only left out on a nuclear medicine card: no US thyroid for "nm thyroid".
  assert.deepEqual(short('nm thyroid'), ['THYROID UPTAKE']);
  // "ct" without PE wording finds a CTA card only below every CT card.
  const ctChest = short('ct chest');
  const firstCta = ctChest.findIndex((n) => n.startsWith('CTA'));
  assert.equal(ctChest[0], 'CT CHEST');
  assert.ok(ctChest.slice(firstCta).every((n) => n.startsWith('CTA')), ctChest.join(', '));
  // No X-ray cards: chest X-ray shorthand finds nothing rather than a CT.
  assert.deepEqual(short('cxr'), []);
  assert.deepEqual(short('chest xray'), []);
});

test('shorthand never makes a protocol distinctive', () => {
  for (const q of ['le', 'leg', 'ct leg', 'ct le', 'ct kub', 'stone protocol', 'ct ext lower protocol']) {
    assert.ok(!cardNames(q).some((n) => /MAKO|PROPHECY/.test(n)), `${q} must not match a protocol`);
  }
});

test('accented and pasted characters match', () => {
  for (const q of ['ÇT héad', 'ＣＴ　ＨＥＡＤ', 'ct he​ad', 'ct head', 'CT HE­AD']) {
    assert.equal(short(q)[0], 'CT HEAD', JSON.stringify(q));
  }
  assert.deepEqual(tokenize('Mammogram – Diagnóstico'), ['mammogram', 'diagnostico']);
});
