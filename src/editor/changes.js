// src/editor/changes.js — say, in plain words, what an edit changed.
//
//   describeEditorChanges(baseline, value, kind) -> [{ label, before, after }]
//
// `baseline` is the editor value when the editor opened, `value` what it holds
// now (both the shape parseCard / parseCRCard return), `kind` is 'SCH' or 'CR'.
// Returns one entry per changed field, in the order the editor shows them,
// with short, human-readable before / after text ('' when there was none).
// An empty array means nothing changed.
//
// PLACEHOLDER: the card editor work replaces this body. The signature and the
// return shape above are fixed; other screens already call it.
export const describeEditorChanges = (baseline, value, kind = 'SCH') => {
  void baseline; void value; void kind;
  return [];
};
