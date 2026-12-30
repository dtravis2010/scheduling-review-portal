// src/availability/overviewCsv.js: the current view as a file Excel opens. Pure.
import { PAGES, readCell } from './overviewData.js';

// Same rule as the comments file in src/App.jsx: quotes doubled, and a leading
// = + - @ (or tab / carriage return) gets a ' so a spreadsheet shows the text
// instead of running it as a formula.
export const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const UNREADABLE = 'Could not read this card';

/**
 * Exam, type, one column per facility, then the notes and the disagreements,
 * one per line inside their cell. Cards that can't be read come last and say so.
 */
export const overviewCsv = ({ rows, unreadable = [], facilities, page }) => {
  const header = ['Exam', 'Exam type', ...facilities.map((f) => f.label), 'Notes', 'Where the two cards disagree'];
  const lines = [header];
  for (const row of rows) {
    const cells = facilities.map((f) => ({ f, cell: readCell(row, f.code, page) }));
    const notes = cells.filter((c) => c.cell.note).map((c) => `${c.f.label}: ${c.cell.note}`);
    if (row[page].status === 'oos') notes.push(`Out of scope for every facility.${row[page].reason ? ` ${row[page].reason}` : ''}`);
    lines.push([
      row.baseName, row.type, ...cells.map((c) => c.cell.word), notes.join('\n'),
      cells.filter((c) => c.cell.both).map((c) => `${c.f.label}: ${c.cell.both}`).join('\n'),
    ]);
  }
  for (const row of unreadable) {
    lines.push([row.baseName, row.type, ...facilities.map(() => UNREADABLE), '', '']);
  }
  // The byte order mark makes Excel read the file as UTF-8.
  return `\uFEFF${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
};

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

export const csvFileName = (page, facility = null, date = today()) =>
  ['where-exams-are-offered', facility?.code, PAGES[page].label.replace(/\s+/g, '-'), date]
    .filter(Boolean).join('-').toLowerCase().concat('.csv');

export const downloadCsv = (text, fileName) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
