// canonical.js — SharePoint-canonical card HTML and its content hash.
//
// SharePoint rewrites rich-text HTML on save (docs/sharepoint-rich-text-findings):
// it wraps the field in <div class="ExternalClass…">, the old flow adds
// <p class="editor-paragraph">, <br /> becomes <br>, entities are decoded,
// same-tenant URLs become site-relative, ":" in styles is stored as &#58; and a
// trailing ";" is added to every style, and trailing spaces inside elements are
// trimmed. Raw strings therefore never match. canonicalHtml() maps both the
// portal's HTML and SharePoint's stored HTML onto one form, and cardHash() is the
// SHA-256 of that form, so "changed since publish" is a hash comparison.
//
// Pure string code (no DOM), so it runs the same in the browser, in Vitest and in
// the Node scripts under scripts/.

const TENANT_ORIGIN = /https?:\/\/txhealth\.sharepoint\.com(?=\/)/gi;

// Entities that must stay encoded so the markup stays well-formed.
const KEEP = { amp: '&amp;', lt: '&lt;', gt: '&gt;', quot: '&quot;' };
const KEEP_CODES = { 38: '&amp;', 60: '&lt;', 62: '&gt;', 34: '&quot;' };

// Named entities seen in (or likely in) the cards. Unknown names are left as is.
const NAMED = {
  nbsp: '\u00A0', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', rsquo: '\u2019',
  lsquo: '\u2018', rdquo: '\u201D', ldquo: '\u201C', bull: '\u2022', middot: '\u00B7',
  apos: "'", copy: '\u00A9', reg: '\u00AE', trade: '\u2122', deg: '\u00B0', times: '\u00D7',
  rarr: '\u2192', larr: '\u2190', harr: '\u2194', uarr: '\u2191', darr: '\u2193', ge: '\u2265', le: '\u2264',
  plusmn: '\u00B1', frac12: '\u00BD', frac14: '\u00BC', frac34: '\u00BE', sect: '\u00A7', para: '\u00B6',
  check: '\u2713', cross: '\u2717', laquo: '\u00AB', raquo: '\u00BB', micro: '\u00B5', eacute: '\u00E9',
};

const decodeEntities = (s) =>
  s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (KEEP_CODES[code]) return KEEP_CODES[code];
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m;
      return String.fromCodePoint(code);
    }
    const name = body; // entity names are case-sensitive
    if (KEEP[name]) return KEEP[name];
    if (Object.prototype.hasOwnProperty.call(NAMED, name)) return NAMED[name];
    return m;
  })
  // A bare "&" (e.g. in an href query string) is what SharePoint stores as &amp;.
  .replace(/&(?!(?:amp|lt|gt|quot);|#\d+;|#[xX][0-9a-fA-F]+;|[a-zA-Z][a-zA-Z0-9]*;)/g, '&amp;');

// style="a:b; c:d;" → style="a:b;c:d" (":" literal, no trailing ";", tidy spacing).
const normalizeStyle = (value) =>
  value
    .split(';')
    .map((decl) => decl.trim())
    .filter(Boolean)
    .map((decl) => {
      const i = decl.indexOf(':');
      if (i < 0) return decl;
      return `${decl.slice(0, i).trim()}:${decl.slice(i + 1).trim()}`;
    })
    .join(';');

// Strip the SharePoint/flow wrappers: any number of leading ExternalClass divs and
// editor-paragraph <p>s, each with its matching closing tag at the very end.
const stripWrappers = (html) => {
  let s = html.trim();
  for (;;) {
    const ext = s.match(/^<div class="ExternalClass[0-9A-Za-z]*">/);
    if (ext && /<\/div>$/.test(s)) { s = s.slice(ext[0].length, -'</div>'.length).trim(); continue; }
    const p = s.match(/^<p class="editor-paragraph">/);
    if (p) {
      // An empty editor-paragraph followed by content (seen on old rows) is just dropped.
      if (s.startsWith('<p class="editor-paragraph"></p>')) { s = s.slice('<p class="editor-paragraph"></p>'.length).trim(); continue; }
      if (/<\/p>$/.test(s)) { s = s.slice(p[0].length, -'</p>'.length).trim(); continue; }
    }
    return s;
  }
};

/**
 * SharePoint-canonical form of a card's HTML. Idempotent:
 * canonicalHtml(canonicalHtml(x)) === canonicalHtml(x).
 */
export const canonicalHtml = (html) => {
  if (html === null || html === undefined) return '';
  let s = String(html).replace(/\r\n?/g, '\n');
  s = stripWrappers(s);
  s = decodeEntities(s);
  // Void <br> in its HTML (not XHTML) spelling.
  s = s.replace(/<br\s*\/?\s*>/gi, '<br>');
  // Style attributes: ":" literal (the &#58; is already decoded), no trailing ";".
  s = s.replace(/\sstyle="([^"]*)"/gi, (m, v) => ` style="${normalizeStyle(v)}"`);
  s = s.replace(/\sstyle='([^']*)'/gi, (m, v) => ` style="${normalizeStyle(v)}"`);
  // Same-tenant absolute URLs become site-relative, as SharePoint stores them.
  s = s.replace(TENANT_ORIGIN, '');
  // Whitespace: collapse runs and trim it at the start
  // and end of an element's content (SharePoint trims both on save).
  s = s.replace(/[ \t\n\f\v]+/g, ' ');
  s = s.replace(/\s+(<\/[a-zA-Z][^>]*>)/g, '$1');
  s = s.replace(/(<(?!br>)[a-zA-Z][^>]*>)\s+/g, '$1');
  return s.trim();
};

/** Visible text of canonical HTML, for content-loss checks (no DOM needed). */
export const canonicalText = (html) =>
  canonicalHtml(html)
    .replace(/<br>/g, ' ')
    .replace(/<\/?(?:div|p|li|tr|td|th|table|ul|ol|h[1-6])\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256 hex of a string (Web Crypto: browsers and Node 20+). */
export const sha256Hex = async (text) => {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto (crypto.subtle) is not available');
  return toHex(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
};

/** Content hash of a card: SHA-256 hex of its canonical HTML. */
export const cardHash = (html) => sha256Hex(canonicalHtml(html));

/** The card HTML a portal procedure doc holds (CR cards fall back to the SCH field). */
export const portalCardHtml = (p) => {
  if (!p?.Procedure) return '';
  return p.Procedure.endsWith('_CR')
    ? (p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions || '')
    : (p.Scheduling_x0020_Instructions || '');
};

/** Strip zero-width characters and outer spaces from a SharePoint Procedure title. */
export const cleanProcedureName = (name) => String(name || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
