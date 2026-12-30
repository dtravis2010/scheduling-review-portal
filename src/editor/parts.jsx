// src/editor/parts.jsx — the small pieces every section of the card editor uses.
import { useId, useLayoutEffect, useRef } from 'react';

// Browsers that can size a text box to its content do it in editor.css.
const cssSizesText = typeof CSS !== 'undefined' && !!CSS.supports?.('field-sizing', 'content');

export const GrowingText = ({ value, className = '', ...rest }) => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (cssSizesText || !el) return;
    el.style.height = 'auto';
    if (el.scrollHeight) el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} rows={1} className={`ui-textarea ed-grow ${className}`} value={value ?? ''} {...rest} />;
};

// A labelled text field. `context` is read out after the label but not shown
// ("Code, order option 2"), so repeated fields can be told apart. `caution` is
// advice, not an error: nothing here stops a card from being saved.
export const TextField = ({ label, context = '', hint, caution, value, onChange, multiline = false, className = '', ...rest }) => {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, caution && `${id}-caution`].filter(Boolean).join(' ') || undefined;
  const Box = multiline ? GrowingText : 'input';
  return (
    <div className={`ui-field ${className}`}>
      <label className="ui-label" htmlFor={id}>
        {label}{context && <span className="ui-visually-hidden">, {context}</span>}
      </label>
      {hint && <div className="ui-hint" id={`${id}-hint`}>{hint}</div>}
      <Box
        {...(multiline ? {} : { type: 'text', className: 'ui-input' })}
        id={id}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={describedBy}
        {...rest}
      />
      {caution && <div className="ed-caution" id={`${id}-caution`}>{caution}</div>}
    </div>
  );
};

// Move up / Move down / Remove for one row of a list.
export const RowTools = ({ name, index, count, onMove, onRemove }) => (
  <div className="ed-tools">
    <button type="button" className="ui-btn ed-icon-btn" data-act="up" disabled={index === 0} onClick={() => onMove(index, -1)} aria-label={`Move ${name} up`} title="Move up">
      <span aria-hidden="true">↑</span>
    </button>
    <button type="button" className="ui-btn ed-icon-btn" data-act="down" disabled={index === count - 1} onClick={() => onMove(index, 1)} aria-label={`Move ${name} down`} title="Move down">
      <span aria-hidden="true">↓</span>
    </button>
    <button type="button" className="ui-btn ui-btn--danger" data-act="remove" onClick={() => onRemove(index)} aria-label={`Remove ${name}`}>
      Remove
    </button>
  </div>
);

export const Said = ({ children }) => <div className="ui-visually-hidden" role="status">{children}</div>;

export const Empty = ({ children }) => <p className="ed-empty">{children}</p>;
