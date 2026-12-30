// EditorPanel.jsx — the form that edits a scheduling card (kind="SCH") or a
// clinical review card (kind="CR"). The sections live in src/editor/.
//
//   value     what parseCard / parseCRCard returned; onChange gets the same shape
//   baseline  optional: the value when the editor opened, to mark what changed
import { useMemo } from 'react';
import { STANDARD_STAT_BULLETS, STANDARD_ASAP_BULLETS, STANDARD_SPECIAL_NEEDS_BULLETS } from './standardCallouts';
import { Basics, MoreOptions } from './editor/Basics';
import { BulletList } from './editor/BulletList';
import { changesBySection } from './editor/changes';
import { EpicOrderables } from './editor/EpicOrderables';
import { FacilityTable } from './editor/FacilityTable';
import { useEdit, useUndo } from './editor/hooks';
import { OrderOptions } from './editor/OrderOptions';
import { TextField } from './editor/parts';
import { Sections } from './editor/Sections';
import { TipSheets } from './editor/TipSheets';
import { countAnswers, plural, short } from './editor/words';
import './ui/tokens.css';
import './editor/editor.css';

const START_OPEN = ['basics', 'facilities'];

// The card reader only recognises this text again when it is 21 to 999
// characters long; outside that it shows on the card but the next edit loses it.
const aboutCaution = (text) => {
  const n = String(text || '').replace(/\s+/g, ' ').trim().length;
  if (!n || (n > 20 && n < 1000)) return '';
  return `${n <= 20 ? 'Too short' : 'Too long'} to be kept: use 21 to 999 characters, or this text is lost the next time the card is edited.`;
};

const CALLOUTS = [
  { field: 'stat', title: 'STAT orders', standard: STANDARD_STAT_BULLETS },
  { field: 'asap', title: 'ASAP, same day and next day', standard: STANDARD_ASAP_BULLETS },
  { field: 'specialNeeds', title: 'Special needs', standard: STANDARD_SPECIAL_NEEDS_BULLETS },
];
// The card reader takes the next bullets it finds when one of these boxes is empty.
const EMPTY_BOX_CAUTION = 'To keep it that way, add one bullet that says N/A. An empty box can pick up another box’s bullets the next time this card is edited.';

const schedulingSections = (value, tools) => {
  const { orderOptions = [], sharedEntityNotes = [] } = value;
  const anyBullets = sharedEntityNotes.length > 0 || CALLOUTS.some((c) => value[c.field]?.length);
  return [
    {
      id: 'orders',
      title: 'Order options',
      where: 'The table near the top of the card: visit type, code, CPT codes, contrast and instructions.',
      summary: orderOptions.length ? plural(orderOptions.length, 'order option') : 'None',
      content: <OrderOptions rows={orderOptions} {...tools} />,
    },
    {
      id: 'shared',
      title: 'Notes for every facility',
      where: 'The blue box above the facility table. It applies to every facility that offers the exam.',
      summary: sharedEntityNotes.length ? plural(sharedEntityNotes.length, 'note') : 'None',
      content: (
        <BulletList field="sharedEntityNotes" name="Notes for every facility" bullets={sharedEntityNotes} empty="No notes: the card will not show this box." {...tools} />
      ),
    },
    {
      id: 'callouts',
      title: 'STAT, ASAP and special needs',
      where: 'The three colored boxes at the bottom of the card.',
      summary: CALLOUTS.map((c) => `${c.title.split(',')[0]}: ${(value[c.field] || []).length || 'none'}`).join(' · '),
      content: CALLOUTS.map((c) => (
        <BulletList key={c.field} {...c} bullets={value[c.field] || []} empty="No bullets: the card will show “N/A” in this box." caution={anyBullets ? EMPTY_BOX_CAUTION : ''} {...tools} />
      )),
    },
  ];
};

const clinicalSections = (value, tools, setField, tipSheetsBank) => {
  const { epicOrderables = [], tipSheets = [] } = value;
  return [
    {
      id: 'about',
      title: 'About this exam',
      where: 'The paragraph under the green band at the top of the card.',
      summary: short(value.description, 80) || 'Nothing written',
      content: (
        <TextField multiline label="Description" placeholder="A brief description of the exam" value={value.description} onChange={(v) => setField('description', v)} caution={aboutCaution(value.description)} />
      ),
    },
    {
      id: 'epic',
      title: 'Epic orderables',
      where: 'The table of orderable names, contrast and Epic IDs.',
      summary: epicOrderables.length ? plural(epicOrderables.length, 'orderable') : 'None',
      content: <EpicOrderables rows={epicOrderables} modality={value.modality} {...tools} />,
    },
    {
      id: 'tips',
      title: 'Tip sheets',
      where: 'The table of tip sheets, each with an “Open Tip Sheet” button.',
      summary: tipSheets.length ? plural(tipSheets.length, 'tip sheet') : 'None',
      content: <TipSheets rows={tipSheets} bank={tipSheetsBank || []} {...tools} />,
    },
    {
      id: 'crnotes',
      title: 'Standard clinical review notes',
      where: 'The blue box above the facility table.',
      summary: short(value.standardCRNotes, 80) || 'Nothing written',
      content: (
        <TextField
          multiline
          className="ed-tall"
          label="Notes"
          hint="Leave a blank line to start a new paragraph. Start a line with a dash and a space (- ) to make a bullet."
          value={value.standardCRNotes}
          onChange={(v) => setField('standardCRNotes', v)}
        />
      ),
    },
  ];
};

const EditorPanel = ({ value, onChange, kind = 'SCH', tipSheetsBank = [], entityLinks = null, baseline = null }) => {
  const edit = useEdit(value, onChange);
  const offerUndo = useUndo();
  const tools = { edit, offerUndo };
  const setField = (key, next) => edit((v) => ({ ...v, [key]: next }));
  const matrix = value.entityMatrix || [];

  const changed = useMemo(() => {
    const counts = {};
    for (const c of changesBySection(baseline, value, kind)) counts[c.section] = (counts[c.section] || 0) + 1;
    return counts;
  }, [baseline, value, kind]);

  const basics = {
    id: 'basics',
    title: 'Basics',
    where: 'The top of the card.',
    summary: [short(value.procedureName) || 'No exam name', value.modality, value.outOfScope && 'out of scope at every facility'].filter(Boolean).join(' · '),
    content: <Basics value={value} setField={setField} />,
  };
  const more = {
    id: 'more',
    title: 'More options',
    where: 'Rarely needed. Both show at the top of the card.',
    summary: [value.modalityDescription && 'Text under the exam type', value.headerImage && 'Header picture'].filter(Boolean).join(' · ') || 'Nothing filled in',
    content: <MoreOptions value={value} setField={setField} />,
  };
  const facilities = {
    id: 'facilities',
    title: "Where it's offered",
    where: 'The facility table on the card.',
    summary: countAnswers(matrix),
    content: <FacilityTable rows={matrix} baseline={baseline} entityLinks={entityLinks} {...tools} />,
  };
  // An out-of-scope card shows only its top and the notice, so only those are offered.
  const middle = value.outOfScope ? [] : [
    facilities,
    ...(kind === 'CR' ? clinicalSections(value, tools, setField, tipSheetsBank) : schedulingSections(value, tools)),
  ];
  const sections = [basics, ...middle, more].map((s) => ({ ...s, changes: changed[s.id] || 0 }));

  return (
    <div className="ed">
      <Sections sections={sections} startOpen={START_OPEN} />
    </div>
  );
};

export default EditorPanel;
