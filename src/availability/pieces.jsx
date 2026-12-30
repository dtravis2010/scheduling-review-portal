// src/availability/pieces.jsx: small parts the views share.
import { ANSWERS, noteParts } from './overviewData';

export const NoteText = ({ note }) => noteParts(note).map((part, i) => (part.href
  ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer">{part.text}<span className="ui-visually-hidden"> (opens in a new tab)</span></a>
  : <span key={i}>{part.text}</span>));

export const AnswerMark = ({ answer }) => (
  <span className={`av-mark av-mark--${ANSWERS[answer].tone}`} aria-hidden="true">{ANSWERS[answer].symbol}</span>
);

export const NoteIcon = () => (
  <svg className="av-note-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M2 2h12v9H7l-3 3v-3H2z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M4.5 5h7M4.5 8h5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

/** The note and the two cards' answers for one exam at one facility, in words. */
export const CellNotes = ({ cell }) => (
  <>
    {cell.both && <p className="av-both"><span className="ui-chip ui-chip--attention">Cards disagree</span> {cell.both}</p>}
    {cell.note && <p className="av-note"><strong>Note:</strong> <NoteText note={cell.note} /></p>}
  </>
);
