// EditorPanel: the scheduling and clinical review card forms.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EditorPanel from './EditorPanel';
import { buildCardHTML, buildCRCardHTML } from './cardBuilder';
import { parseCard, parseCRCard } from './cardParser';
import { describeEditorChanges } from './editor/changes';
import { ORDERABLES_BANK } from './orderablesBank';
import { STANDARD_STAT_BULLETS } from './standardCallouts';
import FeedbackHost from './ui/FeedbackHost';
import { getSnapshot, resetFeedback } from './ui/feedback';

beforeEach(resetFeedback);
afterEach(cleanup);

const opt = (visitType, extra = {}) => ({ visitType, code: '', cpt: '', contrast: '', instructions: '', ...extra });
const schValue = {
  outOfScope: false,
  outOfScopeReason: '',
  procedureName: 'CT HEAD WO CONTRAST',
  modality: 'CT',
  modalityDescription: '',
  headerImage: '/sites/x/head.jpg',
  orderOptions: [opt('CT HEAD', { code: '123', cpt: '70450', contrast: 'None' }), opt('With contrast', { code: '124' })],
  sharedEntityNotes: ['Bring prior images'],
  entityMatrix: [
    { entity: 'THAL', performs: 'YES', notes: '' },
    { entity: 'THB', performs: 'OOS', notes: '' },
    { entity: 'THSW', performs: 'NO', notes: 'Closed weekends, see [Prep](https://x.example/a)' },
  ],
  stat: ['Call the tech'],
  asap: ['Same day ok'],
  specialNeeds: ['Wheelchair ok'],
};
const crValue = {
  outOfScope: false,
  outOfScopeReason: '',
  procedureName: 'CT HEAD',
  modality: 'CT',
  modalityDescription: '',
  headerImage: '',
  description: 'A picture of the head without contrast.',
  epicOrderables: [{ orderableName: 'A', contrast: '', epicId: '1' }],
  tipSheets: [{ title: 'Prep', link: 'https://x.example/prep' }],
  standardCRNotes: 'Check the order.\n- One\n- Two',
  entityMatrix: [{ entity: 'THA', performs: 'YES', notes: '' }],
};

// Holds state like the card does, so the editor re-renders on change.
const Harness = ({ initial, onChange = () => {}, ...props }) => {
  const [value, setValue] = useState(initial);
  return <EditorPanel {...props} value={value} onChange={(v) => { setValue(v); onChange(v); }} />;
};
const show = async (initial = schValue, props = {}) => {
  const onChange = vi.fn();
  const user = userEvent.setup();
  const view = render(<><FeedbackHost /><Harness initial={initial} onChange={onChange} {...props} /></>);
  if (props.openAll !== false) await user.click(screen.getByRole('button', { name: 'Open all' }));
  return { user, onChange, last: () => onChange.mock.lastCall[0], ...view };
};
const press = (user, name) => user.click(screen.getByRole('button', { name }));
const answers = (v) => v.entityMatrix.map((r) => r.performs);

describe('sections', () => {
  it('opens Basics and Where it is offered; closed sections say what they hold', async () => {
    await show(schValue, { openAll: false });
    expect(screen.getByLabelText('Exam name')).toHaveValue('CT HEAD WO CONTRAST');
    expect(screen.getByRole('textbox', { name: 'Note for Southwest (THSW)' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Visit type, order option 1')).toBeNull();
    expect(screen.getByText('2 order options')).toBeInTheDocument();
    expect(screen.getByText('STAT orders: 1 · ASAP: 1 · Special needs: 1')).toBeInTheDocument();
    expect(screen.getByText('Header picture')).toBeInTheDocument();
  });

  it('Jump to opens the section and moves the focus to it', async () => {
    const { user } = await show(schValue, { openAll: false });
    await press(user, 'Jump to Order options');
    expect(screen.getByRole('button', { name: 'Order options' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Order options' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Visit type, order option 1')).toHaveValue('CT HEAD');
    await press(user, 'Order options');
    expect(screen.queryByLabelText('Visit type, order option 1')).toBeNull();
  });

  it('labels every scheduling field', async () => {
    await show();
    for (const name of ['Exam name', 'Exam type', 'CPT codes, order option 1', 'Instructions, order option 2', 'Header picture address', 'Text under the exam type', 'Facility code', 'Find a facility', 'STAT orders, bullet 1', 'Notes for every facility, bullet 1']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
  });

  it('labels every clinical review field', async () => {
    await show(crValue, { kind: 'CR' });
    expect(screen.getByLabelText('Description')).toHaveValue(crValue.description);
    expect(screen.getByLabelText('Notes')).toHaveValue(crValue.standardCRNotes);
    expect(screen.getByLabelText('Orderable name, orderable 1')).toHaveValue('A');
    expect(screen.getByLabelText('Title, tip sheet 1')).toHaveValue('Prep');
  });
});

describe('out of scope switch', () => {
  it('shows the reason, hides the rest, and gives it back when turned off', async () => {
    const { user, last } = await show();
    const box = screen.getByRole('checkbox', { name: 'This exam is out of scope at every facility' });
    await user.click(box);
    expect(screen.getByLabelText('Reason shown on the out of scope banner')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Order options' })).toBeNull();
    // Saved, reopened and turned off: the card is what it was.
    const reopened = parseCard(buildCardHTML(last()));
    expect(buildCardHTML({ ...reopened, outOfScope: false })).toBe(buildCardHTML(schValue));
    await user.click(box);
    expect(last()).toEqual(schValue);
  });
});

describe('facility table', () => {
  it('is a radio group per facility, named with the facility, tick shown by CSS on the checked one', async () => {
    await show();
    const group = screen.getByRole('radiogroup', { name: 'Is this exam offered at Southwest (THSW)?' });
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    expect(within(group).getByRole('radio', { name: 'Southwest (THSW): Not offered' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Burleson (THB): Out of scope' })).toBeChecked();
    expect(screen.getByText('1 offered · 1 not offered · 1 out of scope')).toBeInTheDocument();
  });

  it('changes the answer by click and with the arrow keys, storing YES / NO / OOS', async () => {
    const { user, last } = await show();
    await user.click(screen.getByRole('radio', { name: 'Alliance (THAL): Out of scope' }));
    expect(answers(last())).toEqual(['OOS', 'OOS', 'NO']);
    await user.keyboard('{ArrowLeft}');
    expect(answers(last())).toEqual(['NO', 'OOS', 'NO']);
    expect(screen.getByRole('radio', { name: 'Alliance (THAL): Not offered' })).toHaveFocus();
  });

  it('filters by name or code', async () => {
    const { user } = await show();
    await user.type(screen.getByLabelText('Find a facility'), 'southw');
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getByText('(showing 1 of 3)')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Find a facility'));
    await user.type(screen.getByLabelText('Find a facility'), 'zz');
    expect(screen.getByText(/No facility on this card matches/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set the 0 shown to Offered' })).toBeDisabled();
  });

  it('sets all, or only the rows shown, and undoes just that', async () => {
    const { user, last } = await show();
    await press(user, 'Set all to Offered');
    expect(answers(last())).toEqual(['YES', 'YES', 'YES']);
    expect(screen.getByText('Set 2 facilities to Offered.')).toBeInTheDocument();
    // Work done after the bulk change survives Undo.
    await user.type(screen.getByLabelText('Note for Alliance (THAL)'), 'kept');
    await user.click(screen.getByRole('radio', { name: 'Burleson (THB): Not offered' }));
    await press(user, 'Undo');
    expect(answers(last())).toEqual(['YES', 'NO', 'NO']);
    expect(last().entityMatrix[0].notes).toBe('kept');

    await user.type(screen.getByLabelText('Find a facility'), 'thal');
    await press(user, 'Set the 1 shown to Not offered');
    expect(answers(last())).toEqual(['NO', 'NO', 'NO']);
  });

  it('marks what changed since the editor opened, and only with a baseline', async () => {
    const { user } = await show(schValue, { baseline: structuredClone(schValue) });
    expect(screen.queryByText('Changed')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Alliance (THAL): Not offered' }));
    await user.type(screen.getByLabelText('Note for Alliance (THAL)'), 'x');
    const row = screen.getByLabelText('Note for Alliance (THAL)').closest('li');
    expect(within(row).getByText('Changed')).toBeInTheDocument();
    expect(row).toHaveTextContent('was Offered, note edited');
    expect(screen.getAllByText('Changed')).toHaveLength(1);
    expect(screen.getByText('2 changes')).toBeInTheDocument();
    cleanup();
    const plain = await show();
    await plain.user.click(screen.getByRole('radio', { name: 'Alliance (THAL): Not offered' }));
    expect(screen.queryByText('Changed')).toBeNull();
  });

  it('reports a duplicate facility inline', async () => {
    const { user, onChange } = await show();
    await user.type(screen.getByLabelText('Facility code'), 'thal{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Alliance (THAL) is already on this card.');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says which listed facilities saving would add, and can add them now', async () => {
    const { user, last } = await show(schValue, { entityLinks: { THAL: {}, THB: {}, THSW: {}, THA: {} } });
    expect(screen.getByText(/Not on this card yet: Allen \(THA\)\. Saving adds it as Offered/)).toBeInTheDocument();
    await press(user, 'Add now to choose');
    expect(last().entityMatrix.at(-1)).toEqual({ entity: 'THA', performs: 'YES', notes: '' });
    expect(screen.queryByText(/Not on this card yet/)).toBeNull();
  });
});

describe('a card with no facility table', () => {
  const said = 'This card has no facility table';

  it('says so at the top and above the facility table, without taking the focus', async () => {
    const { user } = await show(schValue, { facilitiesAssumed: true, openAll: false });
    expect(document.body).toHaveFocus();
    const notes = screen.getAllByRole('note', { name: said });
    expect(notes).toHaveLength(2);
    expect(notes[0]).toHaveTextContent('Every facility below starts as Offered. An older layout may list its facilities in the card’s text, so check that, then set each one before you save.');
    expect(notes[1].closest('section')).toHaveAccessibleName("Where it's offered");
    // Closing the section leaves the one at the top.
    await press(user, "Where it's offered");
    expect(screen.getAllByRole('note', { name: said })).toHaveLength(1);
  });

  it('is on clinical review cards too, and not while the card is out of scope', async () => {
    const { user } = await show(crValue, { kind: 'CR', facilitiesAssumed: true });
    expect(screen.getAllByRole('note', { name: said })).toHaveLength(2);
    await user.click(screen.getByRole('checkbox', { name: /out of scope at every facility/ }));
    expect(screen.queryByRole('note', { name: said })).toBeNull();
  });

  it('is absent by default', async () => {
    await show();
    expect(screen.queryByRole('note', { name: said })).toBeNull();
  });
});

describe('one-line fields', () => {
  it('wrap long text but never hold a line break', async () => {
    const { user, last } = await show();
    const box = screen.getByLabelText('Visit type, order option 1');
    expect(box.tagName).toBe('TEXTAREA');
    await user.clear(box);
    await user.type(box, 'CT ABD{Enter}');
    expect(last().orderOptions[0].visitType).toBe('CT ABD');
    await user.paste('\r\nAND\r\nPELVIS\n');
    expect(last().orderOptions[0].visitType).toBe('CT ABD AND PELVIS');
  });
});

describe('rows that can be added, moved and removed', () => {
  it('order options: add, type, reorder with the focus following, remove and undo', async () => {
    const { user, last } = await show();
    await press(user, 'Add an order option');
    expect(screen.getByLabelText('Visit type, order option 3')).toHaveFocus();
    await user.keyboard('Third');
    expect(last().orderOptions[2]).toEqual(opt('Third'));

    await press(user, "Move 'Third' up");
    expect(last().orderOptions.map((r) => r.visitType)).toEqual(['CT HEAD', 'Third', 'With contrast']);
    expect(screen.getByRole('button', { name: "Move 'Third' up" })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(last().orderOptions[0].visitType).toBe('Third');
    // At the top "up" is off, so the focus goes to "down" instead of being lost.
    expect(screen.getByRole('button', { name: "Move 'Third' up" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Move 'Third' down" })).toHaveFocus();

    await press(user, "Remove 'CT HEAD'");
    expect(last().orderOptions.map((r) => r.visitType)).toEqual(['Third', 'With contrast']);
    await user.type(screen.getByLabelText('Exam name'), '!');
    await press(user, 'Undo');
    expect(last().orderOptions[1]).toEqual(schValue.orderOptions[0]);
    expect(last().procedureName).toBe('CT HEAD WO CONTRAST!');
  });

  it('Undo still works after its section was closed, and is gone once the editor closes', async () => {
    const { user, last, unmount } = await show();
    await press(user, "Remove 'Bring prior images'");
    expect(screen.getByText('No notes: the card will not show this box.')).toBeInTheDocument();
    await press(user, 'Close all');
    await press(user, 'Undo');
    expect(last().sharedEntityNotes).toEqual(['Bring prior images']);
    await press(user, 'Open all');
    await press(user, "Remove 'Bring prior images'");
    expect(getSnapshot().toasts).toHaveLength(1);
    unmount();
    expect(getSnapshot().toasts).toHaveLength(0);
  });

  it('shows the standard bullets before replacing anything, then offers Undo', async () => {
    const { user, onChange, last } = await show();
    await press(user, 'See the standard wording for STAT orders');
    expect(screen.getByText(STANDARD_STAT_BULLETS[0])).toBeInTheDocument();
    expect(screen.getByText('Using it replaces the 1 bullet in this box.')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    await press(user, 'Use standard bullets for STAT orders');
    expect(last().stat).toEqual(STANDARD_STAT_BULLETS);
    expect(screen.getByText('This is the standard wording.')).toBeInTheDocument();
    await press(user, 'Undo');
    expect(last().stat).toEqual(['Call the tech']);
  });
});

describe('clinical review pickers', () => {
  const bank = [
    { id: 'a', displayName: 'CT Allergy', category: 'CT', url: 'https://x.example/allergy' },
    { id: 'b', displayName: 'Prep', category: 'General', url: 'https://x.example/prep' },
  ];

  it('tip sheets: search, see what is already on the card, add with the keyboard', async () => {
    const { user, last } = await show(crValue, { kind: 'CR', tipSheetsBank: bank });
    const box = screen.getByRole('combobox', { name: 'Add from the shared tip sheets' });
    await user.click(box);
    const taken = screen.getByRole('option', { name: /Prep/ });
    expect(taken).toHaveAttribute('aria-disabled', 'true');
    expect(taken).toHaveTextContent('On this card');
    await user.type(box, 'aller{ArrowDown}{Enter}');
    expect(last().tipSheets).toEqual([...crValue.tipSheets, { title: 'CT Allergy', link: 'https://x.example/allergy' }]);
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });

  it('says when an address will not become a link', async () => {
    const { user } = await show(crValue, { kind: 'CR' });
    const box = screen.getByLabelText('Web address, tip sheet 1');
    await user.clear(box);
    expect(screen.getByText(/No address yet/)).toBeInTheDocument();
    await user.type(box, 'www.x.example');
    expect(screen.getByText(/Use the full address/)).toBeInTheDocument();
  });

  it('Epic orderables: only this exam type until asked, and picking fills all three fields', async () => {
    const { user, last } = await show(crValue, { kind: 'CR' });
    const mri = ORDERABLES_BANK.find((o) => o.modalityBucket === 'MRI');
    const box = screen.getByRole('combobox', { name: 'Add an Epic orderable' });
    await user.type(box, mri.epicId);
    expect(screen.queryByRole('option')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /Search every exam type/ }));
    await user.click(box);
    await user.click(screen.getByRole('option', { name: new RegExp(mri.epicId) }));
    expect(last().epicOrderables[1]).toEqual({ orderableName: mri.fullName, contrast: mri.contrast, epicId: mri.epicId });
  });

  it('typing the exact name of a known orderable fills in its ID', async () => {
    const { user, last } = await show(crValue, { kind: 'CR' });
    const known = ORDERABLES_BANK.find((o) => o.modalityBucket === 'CT');
    const box = screen.getByLabelText('Orderable name, orderable 1');
    await user.clear(box);
    await user.click(box);
    await user.paste(known.fullName.toLowerCase());
    expect(last().epicOrderables[0]).toMatchObject({ orderableName: known.fullName, epicId: known.epicId });
  });

  it('warns when the description is too short to survive the next edit', async () => {
    const { user } = await show(crValue, { kind: 'CR' });
    const box = screen.getByLabelText('Description');
    await user.clear(box);
    await user.type(box, 'Too short');
    expect(screen.getByText(/use 21 to 999 characters/)).toBeInTheDocument();
    expect(parseCRCard(buildCRCardHTML({ ...crValue, description: 'Too short' })).description).toBe('');
  });
});

describe('an untouched form changes nothing', () => {
  const cases = [
    ['scheduling', 'SCH', parseCard, buildCardHTML, schValue],
    ['empty scheduling', 'SCH', parseCard, buildCardHTML, { procedureName: 'X', modality: 'CT', entityMatrix: [] }],
    ['out-of-scope scheduling', 'SCH', parseCard, buildCardHTML, { ...schValue, outOfScope: true, outOfScopeReason: 'Call IR' }],
    ['clinical review', 'CR', parseCRCard, buildCRCardHTML, crValue],
  ];
  it.each(cases)('%s card', async (_name, kind, parse, build, value) => {
    const html = build(parse(build(value)));
    const opened = parse(html);
    const { user, onChange } = await show(opened, { kind, baseline: opened });
    for (const b of screen.queryAllByRole('textbox')) { await user.click(b); await user.tab(); }
    await press(user, 'Close all');
    // Never called, and the value it was given was not altered in place.
    expect(onChange).not.toHaveBeenCalled();
    expect(build(opened)).toBe(html);
  });

  it('typing keeps the shape: same fields, only the edited one differs', async () => {
    const { user, last } = await show();
    await user.type(screen.getByLabelText('Note for Burleson (THB)'), 'n');
    expect(Object.keys(last())).toEqual(Object.keys(schValue));
    expect({ ...last(), entityMatrix: schValue.entityMatrix }).toEqual(schValue);
    expect(last().entityMatrix[1]).toEqual({ entity: 'THB', performs: 'OOS', notes: 'n' });
  });
});

describe('describeEditorChanges', () => {
  it('uses the facility names people know', () => {
    const now = structuredClone(schValue);
    now.entityMatrix[0].performs = 'NO';
    now.entityMatrix[1].performs = 'YES';
    expect(describeEditorChanges(schValue, now, 'SCH')).toEqual([
      { label: 'Alliance (THAL)', before: 'Offered', after: 'Not offered' },
      { label: 'Burleson (THB)', before: 'Out of scope', after: 'Offered' },
    ]);
    expect(describeEditorChanges(schValue, structuredClone(schValue), 'SCH')).toEqual([]);
  });
});
