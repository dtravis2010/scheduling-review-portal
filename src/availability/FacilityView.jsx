// src/availability/FacilityView.jsx: one facility's exams as three plain lists.
import { useMemo } from 'react';
import { ANSWERS, facilityStory, PAGES } from './overviewData';
import { AnswerMark, CellNotes } from './pieces';

const GROUPS = ['YES', 'NO', 'OOS', 'NONE'];

const Item = ({ row, cell, page, onEditExam }) => {
  const card = row[page];
  return (
    <li>
      <button type="button" className="av-exam" onClick={() => onEditExam(row.baseName, page)} aria-label={`Edit the ${PAGES[page].card} for ${row.baseName}`}>
        {row.baseName}
      </button>
      {card.status === 'oos' && <p className="av-note">Out of scope for every facility.{card.reason ? ` ${card.reason}` : ''}</p>}
      <CellNotes cell={cell} />
    </li>
  );
};

export default function FacilityView({ rows, facilities, facility, onFacility, page, onEditExam }) {
  const story = useMemo(() => (facility ? facilityStory(rows, facility.code, page) : null), [rows, facility, page]);
  return (
    <div className="av-facility">
      <div className="ui-field av-facility-pick">
        <label className="ui-label" htmlFor="av-facility">Facility</label>
        <select id="av-facility" className="ui-select" value={facility?.code || ''} onChange={(e) => onFacility(e.target.value)}>
          <option value="">Pick a facility</option>
          {facilities.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
        </select>
      </div>
      {!story && <p className="av-empty">Pick a facility to see what it offers and what it does not.</p>}
      {story && (
        <div className="av-lists">
          {/* The last group is only drawn when a card leaves this facility out. */}
          {GROUPS.filter((g) => g !== 'NONE' || story.NONE.length > 0).map((answer) => (
            <details key={answer} className="av-list" open>
              <summary><AnswerMark answer={answer} /><h3>{ANSWERS[answer].word} ({story[answer].length})</h3></summary>
              {story[answer].length === 0 ? <p className="av-none">No exams in this list.</p> : (
                <ul aria-label={`${ANSWERS[answer].word} at ${facility.label}`}>
                  {story[answer].map(({ row, cell }) => <Item key={row.baseName} row={row} cell={cell} page={page} onEditExam={onEditExam} />)}
                </ul>
              )}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
