// EditExamLinks.jsx: "Edit this exam" on an exam's page (live builds only).
// Opens the exam's own cards in Edit exams with the editor open; an
// out-of-scope entry has no card, so it opens that list.
import { reviewHash } from '../ui/routes';

const CARDS = [
  { page: 'SCH', label: 'Scheduling card' },
  { page: 'CR', label: 'Clinical review card' },
];

export default function EditExamLinks({ exam }) {
  const links = exam.outOfScope
    ? [{ href: reviewHash('OOS'), label: 'Out of scope list' }]
    : CARDS.filter((c) => exam.cards?.[c.page])
      .map((c) => ({ href: reviewHash(c.page, exam.cards[c.page], { edit: true }), label: c.label }));
  if (!links.length) return null;
  return (
    <div className="edit-links" role="group" aria-label="Edit this exam">
      <span aria-hidden="true">Edit this exam:</span>
      {links.map((l) => (
        <a key={l.href} className="ui-btn" href={l.href} aria-label={`Edit this exam: ${l.label}`}>
          {l.label}
        </a>
      ))}
    </div>
  );
}
