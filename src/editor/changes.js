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
// Several changed bullets in one list come back as lines ("• …\n• …"), so show
// before / after with `white-space: pre-line`.
import { facilityLabel } from '../lookup/liveExams.js';
import { diffEditor } from './diff.js';

// The same list with the editor section each change belongs to (for the form).
export const changesBySection = (baseline, value, kind = 'SCH') => diffEditor(baseline, value, kind, facilityLabel);

export const describeEditorChanges = (baseline, value, kind = 'SCH') =>
  changesBySection(baseline, value, kind).map(({ label, before, after }) => ({ label, before, after }));
