// @vitest-environment jsdom
// Guidance panel notices added for real-card data problems: the CR overview,
// an empty card, shifted visit-type columns, out-of-scope conflicts and what a
// protocol's order names mean. Made-up records only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExamDetail from './ExamDetail';
import { LIVE_FACILITIES } from './liveExams';

afterEach(cleanup);

const rec = (overrides = {}) => ({
  id: 'x',
  kind: 'exam',
  name: 'CT WIDGET',
  category: 'CT',
  aliases: ['ct widget'],
  orderables: ['CT WIDGET WO'],
  scheduling: ['Book a 30-minute slot.'],
  clinicalReview: ['No contrast.'],
  facilities: LIVE_FACILITIES.map((f) => ({ facilityId: f.id, availability: 'yes', note: '' })),
  ...overrides,
});

const show = (exam, exams = [exam]) =>
  render(<ExamDetail exam={exam} exams={exams} facilities={LIVE_FACILITIES} facilityId="" onOpenExam={() => {}} />);

const copied = async () => {
  // userEvent.setup() puts in its own clipboard, so ours goes in after it.
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await user.click(screen.getByRole('button', { name: 'Copy guidance' }));
  return writeText.mock.calls[0][0];
};

describe('notices from the cards', () => {
  it('shows the CR overview as "About this exam" (DI-4), also in Copy guidance', async () => {
    show(rec({ about: ['"CT Widget" alone is not valid.', 'Patient lies on their back.'] }));
    expect(screen.getByRole('heading', { level: 3, name: 'About this exam' })).toBeInTheDocument();
    expect(screen.getByText('"CT Widget" alone is not valid.')).toBeInTheDocument();
    expect(screen.getByText('Patient lies on their back.')).toBeInTheDocument();
    expect(await copied()).toContain('About this exam\n"CT Widget" alone is not valid.\nPatient lies on their back.');
  });

  it('says plainly when a card has no scheduling instructions (DI-10)', async () => {
    show(rec({ scheduling: [] }));
    expect(screen.getByText('No scheduling instructions on this card yet.')).toBeInTheDocument();
    expect(await copied()).toContain('- No scheduling instructions on this card yet.');
  });

  it('does not claim an exam is offered everywhere when its card has no facility table', async () => {
    show(rec({ facilitiesNotSet: true, facilities: LIVE_FACILITIES.map((f) => ({ facilityId: f.id, availability: 'unknown', note: '' })) }));
    expect(screen.getByRole('note')).toHaveTextContent('Check with a supervisor before booking.');
    expect(screen.getAllByText('Where it’s offered has not been set on this card.').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Offered at all|Not offered at any/)).toBeNull();
    const text = await copied();
    expect(text).toContain('NOTE: This exam’s card does not list its facilities');
    expect(text).not.toMatch(/Offered at all|Not offered at any/);
  });

  it('warns when the visit-type columns look shifted (DI-5)', () => {
    show(rec({ columnsShifted: true }));
    expect(screen.getByRole('note')).toHaveTextContent('Visit type columns look shifted on this card; check with a supervisor.');
  });

  it('warns on both the exam card and the out-of-scope entry with the same name (DI-2)', () => {
    show(rec({ scopeConflict: true }));
    expect(screen.getByText('This exam is also on the out-of-scope list. Check with a supervisor.')).toBeInTheDocument();
    cleanup();
    show(rec({ outOfScope: true, scopeConflict: true }));
    expect(screen.getByText(/also has an exam card with scheduling instructions\. Check with a supervisor\./)).toBeInTheDocument();
  });

  it('shows no notices on an ordinary card', () => {
    show(rec());
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByText('About this exam')).not.toBeInTheDocument();
  });
});

describe('a protocol’s order names (FE-14)', () => {
  const parent = rec({ id: 'p', name: 'CT WIDGET', orderables: ['CT WIDGET WO', 'CT WIDGET W'] });
  const open = () => userEvent.setup().click(screen.getByText('How this exam is found and ordered'));

  it('says they are shared with the routine exam only when they all are', async () => {
    const protocol = rec({ id: 'q', name: 'CT WIDGET ROBOT', kind: 'protocol', parentId: 'p', orderables: ['CT WIDGET WO'] });
    show(protocol, [parent, protocol]);
    await open();
    expect(screen.getByText(/These are shared with CT WIDGET, so searching them shows CT WIDGET/)).toBeInTheDocument();
  });

  it('does not claim they are shared when they aren’t', async () => {
    const protocol = rec({ id: 'q', name: 'CT WIDGET ROBOT', kind: 'protocol', parentId: 'p', orderables: ['CT ROBOT PLAN'] });
    show(protocol, [parent, protocol]);
    await open();
    expect(screen.queryByText(/These are shared with/)).not.toBeInTheDocument();
    expect(screen.getByText(/Searching order names doesn’t find a special protocol; search its own name\./)).toBeInTheDocument();
  });
});
