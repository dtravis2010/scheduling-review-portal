// Run with `npm test`. Ranking and query wording fixes, on small made-up exam
// lists (card-style names, no real card content).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchExams, sameNameWords } from './search.js';

let n = 0;
const ex = (name, extra = {}) => ({
  id: `x-${(n += 1)}`,
  kind: 'exam',
  name,
  category: extra.category || name.split(' ')[0],
  aliases: [name.toLowerCase()],
  orderables: [],
  facilities: [],
  ...extra,
});

const top = (exams, query) => searchExams(exams, { query }).results.map((m) => m.exam.name);

test('ties: fewest extra name words first, words in brackets not counted (FE-01)', () => {
  const exams = [ex('CT NECK GIZMO 4D'), ex('CT NECK SOFT'), ex('CT VENOGRAM (HEAD, NECK, EXTREMITY)'), ex('CT VENOGRAM AORTA RUNOFF')];
  assert.deepEqual(top(exams, 'ct neck').slice(0, 2), ['CT NECK SOFT', 'CT NECK GIZMO 4D']);
  assert.equal(top(exams, 'ct venogram')[0], 'CT VENOGRAM (HEAD, NECK, EXTREMITY)');
});

test('ties: an exam card before the out-of-scope entry of the same weight (FE-01)', () => {
  const exams = [ex('ANAL WIDGET', { outOfScope: true }), ex('ZETA WIDGET')];
  assert.deepEqual(top(exams, 'widget'), ['ZETA WIDGET', 'ANAL WIDGET']);
  // With no search words the list stays in name order.
  assert.deepEqual(top(exams, ''), ['ANAL WIDGET', 'ZETA WIDGET']);
});

test('a spelling-guess match with every name word matched leads the other guesses (FE-09)', () => {
  const exams = [ex('CT ABDOMEN & PELVIS'), ex('CT CHEST ABDOMEN & PELVIS'), ex('CT PELVIS')];
  const r = searchExams(exams, { query: 'ct pelivs' }).results;
  assert.equal(r[0].exam.name, 'CT PELVIS');
  assert.ok(r.every((m) => m.typo && m.score < 35));
});

test('"lower/upper extremity" find a no-side extremity card, like le/ue (FE-04)', () => {
  const exams = [ex('US DOP VEIN EXT BIL'), ex('US DOPPLER ART EXT UPPER')];
  assert.equal(top(exams, 'us venous doppler lower extremity')[0], 'US DOP VEIN EXT BIL');
  assert.equal(top(exams, 'venous doppler left lower extremity')[0], 'US DOP VEIN EXT BIL');
  // An arm card never answers leg wording.
  assert.ok(!top(exams, 'doppler lower extremity').includes('US DOPPLER ART EXT UPPER'));
});

test('order modifiers wwo / non con / iv / oral / gad / r / l are optional (FE-05)', () => {
  const exams = [ex('MRI BRAIN'), ex('CT HEAD'), ex('CT ABDOMEN & PELVIS'), ex('MRI EXT LOWER JNT')];
  for (const [q, name] of [
    ['mri brain wwo', 'MRI BRAIN'], ['mri brain gad', 'MRI BRAIN'], ['mri brain w/ gad', 'MRI BRAIN'],
    ['ct head non con', 'CT HEAD'], ['ct head noncon', 'CT HEAD'], ['ct head non-contrast', 'CT HEAD'],
    ['ct abd/pelvis w/ iv contrast', 'CT ABDOMEN & PELVIS'], ['ct abd pel w oral contrast', 'CT ABDOMEN & PELVIS'],
    ['mri r knee', 'MRI EXT LOWER JNT'], ['mri l knee', 'MRI EXT LOWER JNT'],
  ]) assert.equal(top(exams, q)[0], name, q);
});

test('a typed word that starts with an abbreviated card word finds it (FE-07)', () => {
  const exams = [ex('US ELASTOGRAPH'), ex('US FETAL BIOPHYS PROFILE'), ex('GI COLON AIR'), ex('CT COLONOSCOPY')];
  assert.equal(top(exams, 'us elastography')[0], 'US ELASTOGRAPH');
  assert.equal(top(exams, 'biophysical profile')[0], 'US FETAL BIOPHYS PROFILE');
  // A whole short word doesn't catch a much longer misspelled one.
  assert.equal(top(exams, 'colonscopy')[0], 'CT COLONOSCOPY');
});

test('"ct" also finds CTA cards, below the CT ones; slash shorthand (FE-10)', () => {
  const exams = [ex('CT AORTA'), ex('CTA AORTA'), ex('CTA HEAD & NECK'), ex('VENTILATION LUNG SCAN (VQ)'), ex('MRI SPINE LUMBAR')];
  assert.deepEqual(top(exams, 'ct aorta'), ['CT AORTA', 'CTA AORTA']);
  assert.equal(top(exams, 'cta h/n')[0], 'CTA HEAD & NECK');
  assert.equal(top(exams, 'v/q')[0], 'VENTILATION LUNG SCAN (VQ)');
  assert.equal(top(exams, 'mri l/s spine')[0], 'MRI SPINE LUMBAR');
});

test('everyday words with one meaning on the cards (FE-13)', () => {
  const exams = [
    ex('US DOPPLER CAROTID'), ex('CT HEART CALCIUM'), ex('ECHOGRAM'), ex('DEXA (BONE DENSITY)'),
    ex('US VESSEL MAP DIALYSIS'), ex('CT LUMBAR PUNCTURE'), ex('GASTRIC EMPTYING SCAN'),
  ];
  for (const [q, name] of [
    ['carotid duplex', 'US DOPPLER CAROTID'], ['cardiac ct', 'CT HEART CALCIUM'], ['echocardiogram', 'ECHOGRAM'],
    ['bone densitometry', 'DEXA (BONE DENSITY)'], ['vessel mapping', 'US VESSEL MAP DIALYSIS'], ['lp', 'CT LUMBAR PUNCTURE'],
    ['ges', 'GASTRIC EMPTYING SCAN'],
  ]) assert.equal(top(exams, q)[0], name, q);
});

test('a 4-5 digit code typed with words is left out (FE-19)', () => {
  const exams = [ex('CT HEAD'), ex('CT EXT LOWER')];
  assert.deepEqual(top(exams, 'ct head 70450'), ['CT HEAD']);
  assert.deepEqual(top(exams, 'ct ankle cpt 73700'), ['CT EXT LOWER']);
  // A code alone still finds nothing (the page says codes aren't searchable).
  assert.deepEqual(top(exams, '70450'), []);
});

test('a misspelled body part finds its cards, as a spelling guess (FE-06)', () => {
  const exams = [ex('MRI EXT UPPER JNT'), ex('MRI EXT LOWER JNT'), ex('CT EXT LOWER')];
  for (const [q, name] of [['mri sholder', 'MRI EXT UPPER JNT'], ['mri knnee', 'MRI EXT LOWER JNT'], ['ct anckle', 'CT EXT LOWER']]) {
    const r = searchExams(exams, { query: q }).results;
    assert.equal(r[0]?.exam.name, name, q);
    assert.ok(r[0].typo, `${q} is a spelling guess`);
  }
});

test('protocol word plus routine-exam words finds the protocol, and the safety rule still holds (FE-15)', () => {
  const lumbar = ex('CT SPINE LUMBAR');
  const cervical = ex('CT SPINE CERVICAL');
  const mazor = ex('CT SPINE ROBOT', { kind: 'protocol', parentId: lumbar.id, alsoUnder: [cervical.id] });
  const exams = [lumbar, cervical, mazor];
  assert.deepEqual(top(exams, 'ct lumbar robot'), ['CT SPINE ROBOT']);
  for (const q of ['ct lumbar', 'ct spine', 'ct spine lumbar wo', 'ct lumbar spine']) {
    assert.ok(!top(exams, q).includes('CT SPINE ROBOT'), q);
  }
});

test('names with the same words compare equal (used to flag out-of-scope conflicts)', () => {
  assert.ok(sameNameWords('RECTAL US', 'US RECTAL'));
  assert.ok(sameNameWords('ANAL ULTRASOUND', 'US ANAL'));
  assert.ok(!sameNameWords('US RECTAL', 'US PROSTATE'));
  assert.ok(!sameNameWords('', ''));
});
