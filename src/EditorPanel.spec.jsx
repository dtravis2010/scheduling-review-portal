// EditorPanel: keyboard / screen-reader behaviour of the SCH and CR editors.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EditorPanel from './EditorPanel';

afterEach(cleanup);

const schValue = {
  procedureName: 'CT HEAD WO CONTRAST',
  modality: 'CT',
  orderOptions: [{ visitType: 'CT HEAD', code: '123', cpt: '70450', contrast: 'None', instructions: '' }],
  sharedEntityNotes: ['Bring prior images'],
  entityMatrix: [
    { entity: 'THAL', performs: 'YES', notes: '' },
    { entity: 'THSW', performs: 'NO', notes: 'Closed weekends' },
  ],
  stat: ['Call the tech'],
  asap: ['Same day ok'],
  specialNeeds: ['Wheelchair ok'],
};

// Holds state like App does, so the editor re-renders on change.
const Harness = ({ initial, kind = 'SCH', onChange = () => {} }) => {
  const [value, setValue] = useState(initial);
  return <EditorPanel kind={kind} value={value} onChange={(v) => { setValue(v); onChange(v); }} />;
};

describe('EditorPanel', () => {
  it('gives every SCH field a label', () => {
    render(<Harness initial={schValue} />);
    expect(screen.getByLabelText('Procedure Name')).toHaveValue('CT HEAD WO CONTRAST');
    expect(screen.getByLabelText('Modality (short)')).toHaveValue('CT');
    expect(screen.getByLabelText('Header Image URL (optional)')).toBeInTheDocument();
    expect(screen.getByLabelText('Modality / Description blurb')).toBeInTheDocument();
    expect(screen.getByLabelText('Visit type, row 1')).toHaveValue('CT HEAD');
    expect(screen.getByLabelText('CPT codes, row 1')).toHaveValue('70450');
    expect(screen.getByLabelText('STAT Orders bullets, bullet 1')).toHaveValue('Call the tech');
    expect(screen.getByLabelText('THSW notes')).toHaveValue('Closed weekends');
    expect(screen.getByLabelText('New entity code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete bullet 1 from STAT Orders bullets' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove THAL from this card' })).toBeInTheDocument();
  });

  it('labels CR-only fields', () => {
    render(<Harness kind="CR" initial={{ procedureName: 'X', description: 'd', standardCRNotes: 'n', epicOrderables: [{ orderableName: 'A', contrast: '', epicId: '1' }], tipSheets: [{ title: 'Prep', link: '' }], entityMatrix: [] }} />);
    expect(screen.getByLabelText('Description / Overview')).toHaveValue('d');
    expect(screen.getByLabelText('Standard CR Notes')).toHaveValue('n');
    expect(screen.getByLabelText('Orderable name, row 1')).toHaveValue('A');
    expect(screen.getByLabelText('Tip sheet title, row 1')).toHaveValue('Prep');
    expect(screen.getByRole('button', { name: 'Delete tip sheet "Prep"' })).toBeInTheDocument();
  });

  it('labels the Out of Scope reason', async () => {
    const user = userEvent.setup();
    render(<Harness initial={schValue} />);
    await user.click(screen.getByRole('checkbox', { name: /OUT OF SCOPE for all entities/ }));
    expect(screen.getByLabelText('Reason / instruction shown on the Out of Scope banner')).toBeInTheDocument();
  });

  it('shows YES / NO / OOS as a radio group per entity, with the choice not by colour alone', () => {
    render(<Harness initial={schValue} />);
    const group = screen.getByRole('radiogroup', { name: 'Does THSW perform this exam?' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    const no = within(group).getByRole('radio', { name: 'THSW: No, does not perform this exam' });
    expect(no).toHaveAttribute('aria-checked', 'true');
    expect(no).toHaveTextContent('✓');
    expect(no.style.borderStyle).toBe('solid');
    const yes = within(group).getByRole('radio', { name: 'THSW: Yes, performs this exam' });
    expect(yes).toHaveAttribute('aria-checked', 'false');
    expect(yes).not.toHaveTextContent('✓');
    expect(yes.style.borderStyle).toBe('dashed');
    // Only the chosen option is a Tab stop.
    expect(no).toHaveAttribute('tabindex', '0');
    expect(yes).toHaveAttribute('tabindex', '-1');
  });

  it('changes the answer by click and with arrow keys', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={schValue} onChange={onChange} />);
    const group = () => screen.getByRole('radiogroup', { name: 'Does THAL perform this exam?' });
    await user.click(within(group()).getByRole('radio', { name: /THAL: Out of scope/ }));
    expect(onChange.mock.lastCall[0].entityMatrix[0].performs).toBe('OOS');

    within(group()).getByRole('radio', { checked: true }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange.mock.lastCall[0].entityMatrix[0].performs).toBe('YES');
    expect(within(group()).getByRole('radio', { name: /THAL: Yes/ })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(onChange.mock.lastCall[0].entityMatrix[0].performs).toBe('OOS');
  });

  it('reports a duplicate entity inline instead of a pop-up', async () => {
    const user = userEvent.setup();
    render(<Harness initial={schValue} />);
    await user.type(screen.getByLabelText('New entity code'), 'thal{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('THAL is already on this card.');
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
  });

  it('uses responsive layout classes instead of fixed grids', () => {
    const { container } = render(<Harness initial={schValue} />);
    expect(container.querySelectorAll('.ep-pair').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.ep-entity-row')).toHaveLength(2);
    expect(container.querySelector('style').textContent).toMatch(/@media \(max-width: 760px\)/);
    expect(container.querySelector('[style*="grid-template-columns: 1fr 1fr"]')).toBeNull();
  });
});
