// src/availability/ExamList.jsx: the phone version of the grid. Pick an exam to
// see each facility's answer, stacked.
import { useState } from 'react';
import { ANSWERS, PAGES, readCell } from './overviewData';
import { AnswerMark, CellNotes } from './pieces';

const summaryOf = (row, facilities, page) => {
  if (row[page].status === 'oos') return 'Out of scope for every facility';
  const offered = facilities.filter((f) => readCell(row, f.code, page).answer === 'YES').length;
  return `Offered at ${offered} of ${facilities.length}`;
};

const ExamAnswers = ({ row, facilities, page }) => {
  if (row[page].status === 'oos') return row[page].reason ? <p className="av-note">{row[page].reason}</p> : null;
  const cells = facilities.map((f) => ({ f, cell: readCell(row, f.code, page) }));
  // What is not offered comes first: it is the shorter list and the usual question.
  return ['NO', 'OOS', 'NONE', 'YES'].map((answer) => {
    const list = cells.filter((c) => c.cell.answer === answer);
    return list.length > 0 && (
      <div key={answer} className="av-answer-group">
        <h4><AnswerMark answer={answer} /> {ANSWERS[answer].word} ({list.length})</h4>
        <ul>
          {list.map(({ f, cell }) => <li key={f.code}>{f.label}<CellNotes cell={cell} /></li>)}
        </ul>
      </div>
    );
  });
};

export default function ExamList({ rows, facilities, page, onEditExam }) {
  const [open, setOpen] = useState('');
  return (
    <section aria-labelledby="av-exams-title">
      <h3 id="av-exams-title" className="av-pick-title">Pick an exam</h3>
      <ul className="av-exams">
        {rows.map((row) => {
          const isOpen = open === row.baseName;
          return (
            <li key={row.baseName}>
              <button type="button" className="av-exam-toggle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : row.baseName)}>
                <span className="av-exam-name">{row.baseName}</span>
                <span className="av-exam-summary">{summaryOf(row, facilities, page)}{row.disagree ? '. Cards disagree' : ''}</span>
              </button>
              {isOpen && (
                <div className="av-exam-body">
                  <button
                    type="button" className="ui-btn" onClick={() => onEditExam(row.baseName, page)}
                    aria-label={`Edit the ${PAGES[page].card} for ${row.baseName}`}
                  >
                    Edit the {PAGES[page].card}
                  </button>
                  <ExamAnswers row={row} facilities={facilities} page={page} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
