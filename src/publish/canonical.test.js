// Canonical card HTML and its hash, on real card pairs: the portal's HTML and
// what SharePoint stored for the same card must hash the same. Runs under Node's
// test runner (no DOM), the same way the scripts in scripts/ use this module.
// Fixture: 7 real cards (portal snapshot + Test Scheduling Reference backup,
// 2026-12-06), with the middle entity-matrix rows cut from both sides alike to
// keep it small. MRI DEFOGRAM_CR really differs (YES on the portal, NO in
// SharePoint for one entity) and must NOT match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canonicalHtml, canonicalText, cardHash, sha256Hex } from './canonical.js';

const pairs = JSON.parse(readFileSync(new URL('./publishPairs.fixture.json', import.meta.url), 'utf8'));

test('portal and SharePoint HTML of the same card hash the same', async () => {
  for (const p of pairs) {
    const same = (await cardHash(p.portalHtml)) === (await cardHash(p.sharepointHtml));
    assert.equal(same, p.sameContent, p.procedure);
  }
  assert.ok(pairs.filter((p) => p.sameContent).length >= 5);
  assert.ok(pairs.some((p) => !p.sameContent), 'fixture keeps one real difference');
});

test('canonical form is idempotent, so the exported HTML hashes to the card hash', async () => {
  for (const p of pairs) {
    for (const html of [p.portalHtml, p.sharepointHtml]) {
      const c = canonicalHtml(html);
      assert.equal(canonicalHtml(c), c, p.procedure);
      assert.equal(await cardHash(c), await cardHash(html));
    }
  }
});

test('SharePoint rewrite patterns are normalised', () => {
  const portal = '<div style="color&#58;#003366;padding&#58;4px">A&mdash;B &#x27;x&#x27;<br />'
    + '<a href="https://txhealth.sharepoint.com/sites/VCC/a.aspx?x=1&y=2">link </a></div>';
  const sharepoint = '<div class="ExternalClassABC123"><p class="editor-paragraph">'
    + '<div style="color&#58;#003366;padding&#58;4px;">A—B \'x\'<br>'
    + '<a href="/sites/VCC/a.aspx?x=1&amp;y=2">link</a></div></p></div>';
  assert.equal(canonicalHtml(portal), canonicalHtml(sharepoint));
  assert.equal(
    canonicalHtml(portal),
    '<div style="color:#003366;padding:4px">A—B \'x\'<br><a href="/sites/VCC/a.aspx?x=1&amp;y=2">link</a></div>',
  );
});

test('kept entities stay encoded; bare text whitespace collapses', () => {
  assert.equal(canonicalHtml('<p>a &lt;b&gt; &amp; &quot;c&quot; &#60;</p>'), '<p>a &lt;b&gt; &amp; &quot;c&quot; &lt;</p>');
  assert.equal(canonicalHtml('<div>\n  one\n\n two  </div>'), '<div>one two</div>');
  assert.equal(canonicalHtml('<div class="ExternalClassX"><p class="editor-paragraph"></p><div>x</div></div>'), '<div>x</div>');
  assert.equal(canonicalHtml(null), '');
});

test('a real content change changes the hash; visible text ignores markup', async () => {
  const a = '<div style="color:red"><strong>YES</strong></div>';
  assert.notEqual(await cardHash(a), await cardHash(a.replace('YES', 'NO')));
  assert.equal(canonicalText('<div>A<br />B</div><p>&amp; C</p>'), 'A B & C');
});

test('sha256Hex matches a known vector', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
