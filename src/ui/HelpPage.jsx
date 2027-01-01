// HelpPage.jsx (#help): how to update an exam, and what the words on the site
// mean. Describe only what the site does; no policy, names or contacts here.
import { REVIEW_HASH } from './routes';
import './shell.css';

const FLOW_NAME = 'Load THR Scheduling Knowledge (upload JSON)';
const LIST_NAME = 'THR Scheduling Knowledge';

const WORDS = [
  ['Facility', 'A place that does exams. Shown as the name, then its code: Allen (THA).'],
  ['Scheduling card', 'What schedulers read for an exam: visit types, instructions and where it is offered.'],
  ['Clinical review card', 'What clinical review reads for the same exam: review notes, order names and tip sheets.'],
  ['Offered', 'The facility does this exam and we schedule it.'],
  ['Not offered', 'The facility does not do this exam.'],
  ['Out of scope', 'We don’t schedule it. Transfer the call to the entity schedulers.'],
  ['Scheduling and Clinical review disagree', 'The two cards for one exam give different answers for the same facility.'],
  ['Review done', 'Someone has checked this card and ticked it off.'],
  ['Changed since last sent to SharePoint', 'The card here is newer than the copy in SharePoint.'],
  ['Approved to send', 'The card may go in the next file for SharePoint. Editing the card ends the approval.'],
  ['Export for bot', 'Makes one file from the cards and the out of scope list. The Teams chat bot answers from it once it is uploaded.'],
];

export default function HelpPage({ isSample = false, isLive = false }) {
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
            {isLive ? (
              <>Open <a href={REVIEW_HASH}>Edit exams</a>, pick the Scheduling or Clinical review tab, search for the exam, then press “Edit” on its card.</>
            ) : (
              <>
                Search in <a href="#find">Find an exam</a>, then pick a card under “Edit this exam”. You can also
                search in <a href={REVIEW_HASH}>Edit exams</a>.
              </>
            )}
          </li>
          <li>
            <strong>Edit it</strong>
            The card opens for editing. Change where it is offered, the notes or the instructions.
          </li>
          <li>
            <strong>Save it</strong>
            Press “Save” or “Save and close”. Everyone who uses this site sees the change. If you changed a facility’s answer, the exam’s other
            card is updated to match.
          </li>
          <li>
            <strong>Check it</strong>
            {isLive
              ? 'Search for the exam again in Edit exams and read the card. If something is wrong, open History in Edit exams and put back the earlier version.'
              : 'Open the exam in Find an exam and press “Check for updates”. If something is wrong, open History in Edit exams and put back the earlier version.'}
          </li>
          <li>
            <strong>Export for bot</strong>
            First, in SharePoint, open the list “{LIST_NAME}” and choose Export, then Export to CSV. Then, in Edit
            exams, press “Export for bot” and choose that file. The panel compares your cards with the list, so the
            file only adds to what the list has. Check what will be sent, then download the files. The bot does not
            know about your change until the file is uploaded.
          </li>
          <li>
            <strong>Upload the file</strong>
            In Power Automate, open the flow named “{FLOW_NAME}” and upload the file to it. Keep the undo file,
            and send the site owner the list of things held back.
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
