// retireCovid.js — remove the retired COVID STATUS callout from a stored SCH card.
//
// SCH cards used to end with a two-column row: Special Needs (left) and
// COVID STATUS (right). The COVID box no longer has to be shown (Dec 2026), so
// the row becomes a single full-width Special Needs box, the same markup
// cardBuilder.js now builds. This works on the STORED HTML (string surgery, no
// parse → rebuild), so nothing else on the card changes. Pure string code: runs
// in the browser and in Node without a DOM.

const HEADING = 'COVID STATUS';
// Styles may be stored with ':' or SharePoint's '&#58;'.
const C = '(?::|&#58;)';
const ROW_START = new RegExp(`<div style="padding${C}20px 36px;border-bottom${C}1px solid #eee;?">\\s*<table\\b`, 'gi');
const LEFT_TD = new RegExp(`<td style="width${C}50%;vertical-align${C}top;padding-right${C}10px;?">`, 'i');

/**
 * @param {string} html stored SCH card HTML
 * @returns {{ html: string, changed: boolean, reason?: string }}
 */
export const removeCovidCallout = (html) => {
  const src = String(html || '');
  const at = src.indexOf(`>${HEADING}<`);
  if (at < 0) return { html: src, changed: false, reason: 'no COVID STATUS callout' };
  if (src.indexOf(`>${HEADING}<`, at + 1) >= 0) return { html: src, changed: false, reason: 'more than one COVID STATUS heading' };

  // The row that holds the COVID box: last row-start before the heading.
  let rowStart = -1;
  let rowOpen = '';
  for (const m of src.matchAll(ROW_START)) {
    if (m.index > at) break;
    rowStart = m.index;
    rowOpen = m[0].slice(0, m[0].indexOf('>') + 1);
  }
  if (rowStart < 0) return { html: src, changed: false, reason: 'row wrapper not found' };

  const rowEndTag = '</td></tr></table></div>';
  const rowEnd = src.indexOf(rowEndTag, at);
  if (rowEnd < 0) return { html: src, changed: false, reason: 'row end not found' };
  const row = src.slice(rowStart, rowEnd + rowEndTag.length);

  const td = row.match(LEFT_TD);
  if (!td) return { html: src, changed: false, reason: 'left column not found' };
  const leftStart = td.index + td[0].length;
  const split = row.indexOf('</td><td', leftStart);
  if (split < 0) return { html: src, changed: false, reason: 'column split not found' };
  const leftBox = row.slice(leftStart, split);
  const rightCol = row.slice(split);
  if (!leftBox.includes('>Special Needs<')) return { html: src, changed: false, reason: 'left box is not Special Needs' };
  if (!rightCol.includes(`>${HEADING}<`)) return { html: src, changed: false, reason: 'COVID box not in right column' };

  const replacement = `${rowOpen}${leftBox}</div>`;
  return { html: src.slice(0, rowStart) + replacement + src.slice(rowStart + row.length), changed: true };
};
