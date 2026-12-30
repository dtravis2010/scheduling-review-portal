// src/editor/Basics.jsx — exam name, exam type and the out-of-scope switch,
// plus the rarely used header fields that sit under "More options".
import { useId } from 'react';
import { DEFAULT_OOS_REASON } from '../review/shared';
import { TextField } from './parts';

export const Basics = ({ value, setField }) => {
  const id = useId();
  const isOut = !!value.outOfScope;
  return (
    <>
      <div className="ed-pair">
        <TextField
          label="Exam name"
          hint="The large title at the top of the card."
          value={value.procedureName}
          onChange={(v) => setField('procedureName', v)}
          caution={String(value.procedureName || '').trim() ? '' : 'Blank: the card will have no title.'}
        />
        <TextField
          label="Exam type"
          hint="The green band under the title."
          placeholder="For example CT or MRI"
          value={value.modality}
          onChange={(v) => setField('modality', v)}
          caution={String(value.modality || '').trim() ? '' : 'Blank: the card will not show an exam type.'}
        />
      </div>
      <div className={`ed-switch ${isOut ? 'ed-switch--on' : ''}`}>
        <label>
          <input
            type="checkbox"
            checked={isOut}
            onChange={(e) => setField('outOfScope', e.target.checked)}
            aria-describedby={`${id}-what`}
          />
          <span>This exam is out of scope at every facility</span>
        </label>
        <p id={`${id}-what`} className="ui-hint">
          When this is on, the card shows only an out of scope notice; the rest of the card is kept and comes back when you turn this off.
        </p>
        {isOut && (
          <TextField
            multiline
            label="Reason shown on the out of scope banner"
            hint={`Leave it blank to show: “${DEFAULT_OOS_REASON}”`}
            value={value.outOfScopeReason}
            onChange={(v) => setField('outOfScopeReason', v)}
          />
        )}
      </div>
    </>
  );
};

export const MoreOptions = ({ value, setField }) => (
  <>
    <TextField
      multiline
      label="Text under the exam type"
      hint="An extra sentence in the green band."
      placeholder="For example: CCTA utilizes contrast dye to visualize coronary arteries"
      value={value.modalityDescription}
      onChange={(v) => setField('modalityDescription', v)}
    />
    <TextField
      label="Header picture address"
      hint="The picture at the top right of the card. Leave it blank for no picture."
      placeholder="/sites/…/my-image.jpg"
      value={value.headerImage}
      onChange={(v) => setField('headerImage', v)}
    />
  </>
);
