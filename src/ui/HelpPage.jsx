// HelpPage.jsx (#help): how to update an exam, and what the words on the site
// mean. Describe only what the site does; no policy, names or contacts here.
import { REVIEW_HASH } from './routes';
import './shell.css';

const FLOW_NAME = 'Load THR Scheduling Knowledge (upload JSON)';

const WORDS = [
  ['Facility', 'A place that does exams. Shown as the name, then its code: Allen (THA).'],
  ['Scheduling card', 'What schedulers read for an exam: visit types, instructions and where it is offered.'],
  ['Clinical review card', 'What clinical review reads for the same exam: review notes, order names and tip sheets.'],
  ['Offered', 'The facility does this exam and we schedule it.'],
  ['Not offered', 'The facility does not do this exam.'],
  ['Out of scope', 'We don’t schedule it. Transfer the call to the entity schedulers.'],
  ['Scheduling and Clinical review disagree', 'The two cards for one exam give different answers for the same facility.'],
  ['Review done', 'Someone has checked this card and ticked it off.'],
  ['Changed since it was last sent', 'The card here is newer than the copy in SharePoint.'],
  ['Approved to send', 'The card may go in the next file for SharePoint. Editing the card cancels the approval.'],
  ['Export for bot', 'Downloads one file with every card and the out of scope list. The Teams chat bot answers from it once it is uploaded.'],
];

export default function HelpPage({ isSample = false }) {
  return (
    <main className="help-page">
      <h1>Help</h1>
      {isSample && (
        <p className="sample-banner" role="note">
          <strong>This is a preview with made-up exams.</strong> The steps below are for the live site.
        </p>
      )}
      <section className="ui-panel" aria-labelledby="help-steps">
        <h2 id="help-steps">How to update an exam</h2>
        <ol className="help-steps">
          <li>
            <strong>Find it</strong>
            Search in <a href="#find">Find an exam</a>, then pick a card under “Edit this exam”. You can also
            search in <a href={REVIEW_HASH}>Edit exams</a>.
          </li>
          <li>
            <strong>Edit it</strong>
            Change where it is offered, the notes or the instructions.
          </li>
          <li>
            <strong>Save it</strong>
            Everyone who uses this site sees the change. If you changed a facility’s answer, the exam’s other
            card is updated to match.
          </li>
          <li>
            <strong>Check it</strong>
            Open the exam in Find an exam and press “Check for updates”. If something is wrong, History can
            bring back an earlier version.
          </li>
          <li>
            <strong>Export for bot</strong>
            In Edit exams, press “Export for bot”. A file downloads to your computer. The bot does not know
            about your change yet.
          </li>
          <li>
            <strong>Upload the file</strong>
            In Power Automate, run the flow named “{FLOW_NAME}” and give it that file.
          </li>
        </ol>
      </section>
      <section className="ui-panel" aria-labelledby="help-words">
        <h2 id="help-words">What the words mean</h2>
        <dl className="help-words">
          {WORDS.map(([word, meaning]) => (
            <div key={word} className="help-word">
              <dt>{word}</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
