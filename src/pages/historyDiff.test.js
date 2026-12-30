import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffWords, shortenSame } from './historyDiff.js';

const side = (segs, drop) => segs.filter((s) => s.type !== drop).map((s) => s.text).join('');

test('diffWords keeps every word of both texts', () => {
  const pairs = [
    ['Call before 9 am today', 'Call after 10 am today'],
    ['', 'new text'], ['old text', ''], ['same', 'same'], ['', ''],
    ['one\ntwo three\nfour', 'one\n2 3\nfour five'],
    ['a b c d', 'd c b a'],
  ];
  for (const [before, after] of pairs) {
    const segs = diffWords(before, after);
    assert.equal(side(segs, 'add'), before);
    assert.equal(side(segs, 'del'), after);
  }
});

test('neighbouring word changes read as one change', () => {
  assert.deepEqual(diffWords('Call the old desk now', 'Call the new team now'), [
    { type: 'same', text: 'Call the ' },
    { type: 'del', text: 'old desk' },
    { type: 'add', text: 'new team' },
    { type: 'same', text: ' now' },
  ]);
});

test('a small change in a very long text is still compared', () => {
  const long = Array.from({ length: 5000 }, (_, i) => `w${i}`).join(' ');
  assert.equal(diffWords(long, long.replace('w2500', 'CHANGED')).filter((s) => s.type !== 'same').length, 2);
});

test('texts with nothing in common beyond the size limit give null', () => {
  const words = (p) => Array.from({ length: 1000 }, (_, i) => `${p}${i}`).join(' ');
  assert.equal(diffWords(words('a'), words('b')), null);
});

test('shortenSame leaves out long unchanged text but never a change', () => {
  const pad = 'word '.repeat(200);
  const segs = shortenSame(diffWords(`${pad}old ${pad}`, `${pad}new ${pad}`));
  assert.deepEqual(segs.map((s) => s.type), ['gap', 'same', 'del', 'add', 'same', 'gap']);
  assert.ok(segs[1].text.length <= 120);
});
