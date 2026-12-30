// Before / after for one field of a change.
import { useMemo, useState } from 'react';
import { diffWords, shortenSame } from './historyDiff';
import { fieldLabel, valueText } from './historyText';

const Side = ({ tone, children }) => (
  <div className={`history-side history-side--${tone}`}>
    <span className="history-side-label">{tone === 'del' ? '− Removed' : '+ Added'}</span>
    <div className="history-text">{children}</div>
  </div>
);

// Line breaks and spaces before the changed words stay outside the mark, so
// the sign sits next to the first word.
const Edit = ({ seg }) => {
  const words = seg.text.trimStart();
  const lead = seg.text.slice(0, seg.text.length - words.length);
  if (!words) return seg.type === 'add' ? lead : null;
  const removed = seg.type === 'del';
  const Mark = removed ? 'del' : 'ins';
  return (
    <>
      {lead}
      <Mark className={removed ? 'history-del' : 'history-add'}>
        <span aria-hidden="true">{removed ? '−' : '+'}</span>
        <span className="ui-visually-hidden">{removed ? 'Removed: ' : 'Added: '}</span>
        {words}
      </Mark>
    </>
  );
};

const Words = ({ before, after }) => {
  // Memoized: comparing two long cards is slow, and the list redraws on every
  // search keystroke.
  const segs = useMemo(() => diffWords(before, after), [before, after]);
  const brief = useMemo(() => segs && shortenSame(segs), [segs]);
  const [full, setFull] = useState(false);
  if (!segs) return <><Side tone="del">{before}</Side><Side tone="add">{after}</Side></>;
  const canShorten = brief.some((s) => s.type === 'gap');
  return (
    <>
      <p className="history-key">
        <span className="history-del">− Removed</span> <span className="history-add">+ Added</span>
      </p>
      <div className="history-text history-text--box" tabIndex={0} role="group" aria-label="Wording with changes marked">
        {(full ? segs : brief).map((seg, i) => {
          if (seg.type === 'same') return <span key={i}>{seg.text}</span>;
          if (seg.type === 'gap') return <span key={i} className="history-gap">[unchanged text not shown]</span>;
          return <Edit key={i} seg={seg} />;
        })}
      </div>
      {canShorten && (
        <button type="button" className="ui-btn ui-btn--quiet" aria-expanded={full} onClick={() => setFull((v) => !v)}>
          {full ? 'Show only the changes' : 'Show the full text'}
        </button>
      )}
    </>
  );
};

export default function FieldChange({ field, record }) {
  const beforeRaw = record.before?.[field];
  const afterRaw = record.after?.[field];
  const [before, after] = useMemo(
    () => [valueText(field, beforeRaw, record.coll), valueText(field, afterRaw, record.coll)],
    [field, beforeRaw, afterRaw, record.coll],
  );
  const short = [before, after].every((t) => t.length <= 80 && !t.includes('\n'));

  let body;
  if (!record.before) body = <Side tone="add">{after || 'Blank'}</Side>;
  else if (!record.after) body = <Side tone="del">{before || 'Blank'}</Side>;
  else if (short || !before || !after) body = <><Side tone="del">{before || 'Blank'}</Side><Side tone="add">{after || 'Blank'}</Side></>;
  else if (before === after) body = <p>The wording is the same. Only the layout or a link changed.</p>;
  else body = <Words before={before} after={after} />;

  return (
    <div className="history-field">
      <h4 className="pages-h4">{fieldLabel(field)}</h4>
      {body}
    </div>
  );
}
