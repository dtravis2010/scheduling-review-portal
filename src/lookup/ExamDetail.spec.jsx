// @vitest-environment jsdom
// The exam guidance panel: availability summary, needs-review notice, Copy
// guidance, and the special-protocol callouts, on live-style and sample data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExamDetail from './ExamDetail';
import fixture from './test/liveCards.fixture.json';
import { cardsToExams, LIVE_FACILITIES } from './liveExams';
import { FACILITIES as SAMPLE_FACILITIES, SAMPLE_EXAMS } from './sampleExams';

afterEach(cleanup);

const codes = LIVE_FACILITIES.map((f) => f.id);
const liveExam = (overrides = {}, availability = {}) => ({
  id: 'x',
  kind: 'exam',
  name: 'CT TEST',
  category: 'CT',
  aliases: ['ct test'],
  orderables: [],
  scheduling: ['Book a 30-minute slot.'],
  clinicalReview: ['No contrast.'],
  facilities: codes.map((c) => ({ facilityId: c, availability: 'yes', note: '', ...availability[c] })),
  ...overrides,
});

const show = (exam, { exams = [exam], facilities = LIVE_FACILITIES, facilityId = '', onOpenExam = () => {} } = {}) =>
  render(
    <ExamDetail exam={exam} exams={exams} facilities={facilities} facilityId={facilityId} onOpenExam={onOpenExam} />,
  );

const where = () => screen.getByRole('region', { name: 'Where it’s offered' });

describe('availability summary', () => {
  it('says offered everywhere when there are no exceptions', () => {
    show(liveExam());
    expect(within(where()).getByText('Offered at all 20 facilities.')).toBeInTheDocument();
  });

  it('puts the exceptions first, grouped by note', () => {
    const referral = 'Schedule at THP.';
    show(
      liveExam({}, {
        THK: { availability: 'no', note: referral },
        THD: { availability: 'no', note: referral },
        THF: { availability: 'limited', note: 'Weekdays only.' },
      }),
    );
    const region = within(where());
    expect(region.getByText('Offered at 18 of 20 facilities.')).toBeInTheDocument();
    const items = region.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('Limited at Frisco (THF): Weekdays only.');
    expect(items[1]).toContain('Not offered at Presby Dallas (THD), Kaufman (THK): Schedule at THP.');
  });

  it('names the few places a rare exam is offered', () => {
    const avail = Object.fromEntries(codes.slice(2).map((c) => [c, { availability: 'no' }]));
    show(liveExam({}, avail));
    const region = within(where());
    expect(region.getByText(`Offered at only 2 of 20 facilities: ${LIVE_FACILITIES[0].name}, ${LIVE_FACILITIES[1].name}.`)).toBeInTheDocument();
    expect(region.getByText('Not offered at the other 18')).toBeInTheDocument();
  });

  it('collapses the 20-row table and opens it for few facilities', () => {
    show(liveExam());
    expect(screen.getByText('Every facility (20)').closest('details')).not.toHaveAttribute('open');
    cleanup();
    const sample = SAMPLE_EXAMS.find((e) => e.id === 'ct-mako');
    show(sample, { exams: SAMPLE_EXAMS, facilities: SAMPLE_FACILITIES });
    expect(screen.getByText(`Every facility (${SAMPLE_FACILITIES.length})`).closest('details')).toHaveAttribute('open');
  });

  it('shows out-of-scope cards as "transfer the call", never "not offered"', () => {
    const exams = cardsToExams(fixture);
    show(exams.find((e) => e.name === 'ANAL ULTRASOUND'), { exams });
    expect(screen.getByRole('note')).toHaveTextContent('We don’t schedule this exam. Transfer to the entity schedulers.');
    const region = within(where());
    expect(region.getByText('We don’t schedule this exam. Transfer the call to the entity schedulers.')).toBeInTheDocument();
    expect(region.getByText('All facilities')).toBeInTheDocument();
    expect(region.queryByText(/Not offered/)).toBeNull();
    expect(screen.getAllByText('Transfer').length).toBeGreaterThan(0);
  });

  it('lists "facility schedules it" places as a transfer, apart from not offered', () => {
    const transfer = 'Transfer the call to the entity schedulers.';
    show(
      liveExam({}, {
        THK: { availability: 'transfer', note: transfer },
        THD: { availability: 'transfer', note: transfer },
        THB: { availability: 'no', note: '' },
      }),
      { facilityId: 'THD' },
    );
    const region = within(where());
    expect(region.getByText('Offered at 17 of 20 facilities.')).toBeInTheDocument();
    const items = region.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toMatch(/Transfer call The facility schedules it at Presby Dallas \(THD\), Kaufman \(THK\): Transfer the call/);
    expect(items[1]).toContain('Not offered at Burleson (THB).');
    expect(screen.getByText(/at Presby Dallas \(THD\)/, { selector: 'p' })).toHaveTextContent('Transfer at Presby Dallas (THD). Transfer the call');
  });

  it('shows an informational note on an offered facility as Offered', () => {
    show(liveExam({}, { THK: { availability: 'yes', note: 'There are No Age Limits at THK' } }), { facilityId: 'THK' });
    const region = within(where());
    expect(region.getByText('Offered at all 20 facilities (1 has a note).')).toBeInTheDocument();
    expect(region.getByRole('listitem')).toHaveTextContent('Offered at Kaufman (THK): There are No Age Limits at THK');
    expect(screen.getByText(/at Kaufman \(THK\)/, { selector: 'p' })).toHaveTextContent('Offered at Kaufman (THK). There are No Age Limits at THK');
  });

  it('says where else to send the patient when the chosen facility doesn’t do it', () => {
    show(
      liveExam({}, Object.fromEntries(codes.filter((c) => !['THA', 'THDN'].includes(c)).map((c) => [c, { availability: 'no' }]))),
      { facilityId: 'THK' },
    );
    expect(screen.getByText('Offered at:').closest('p')).toHaveTextContent('Offered at: Allen (THA), Denton (THDN).');
  });

  it('shows the one-line answer near the top with a jump to the details', async () => {
    show(liveExam({}, { THK: { availability: 'no' } }));
    const top = document.querySelector('.avail-top');
    expect(top).toHaveTextContent('Offered at 19 of 20 facilities.');
    await userEvent.click(within(top).getByRole('button', { name: 'Where it’s offered' }));
    expect(screen.getByRole('heading', { level: 3, name: 'Where it’s offered' })).toHaveFocus();
  });

  it('marks the chosen facility’s row in words, not only colour', () => {
    show(liveExam(), { facilityId: 'THK' });
    const row = screen.getByText('Kaufman (THK)', { selector: 'th' }).closest('tr');
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(row).toHaveTextContent('(your facility)');
  });
});

describe('notes from the cards', () => {
  it('links a cut-off note to its full text, or says it is cut off', () => {
    show(
      liveExam({}, {
        THF: { note: 'Only with a Stealth, Bra...', noteUrl: 'https://example.com/thf' },
        THA: { note: 'Refer the patient to THAL...' },
      }),
      { facilityId: 'THF' },
    );
    const answer = document.querySelector('.facility-answer');
    const link = within(answer).getByRole('link', { name: /See full note/ });
    expect(link).toHaveAttribute('href', 'https://example.com/thf');
    expect(link).toHaveAttribute('target', '_blank');
    expect(within(where()).getAllByText(/cut off in the card/).length).toBeGreaterThan(0);
  });

  it('shows the Clinical Review card’s note for the chosen facility', () => {
    show(liveExam({}, { THSW: { crNote: 'Does not image patients under 16.' } }), { facilityId: 'THSW' });
    expect(document.querySelector('.facility-answer')).toHaveTextContent('Clinical review: Does not image patients under 16.');
    expect(within(where()).getByText(/Offered at Southwest \(THSW\)/)).toBeInTheDocument();
  });

  it('warns on the facility answer only when the cards disagree in a way that matters', () => {
    const exam = liveExam({}, {
      THSW: { crAvailability: 'no' },
      THK: { availability: 'no', crAvailability: 'yes' },
      THD: { availability: 'no', crAvailability: 'transfer' },
    });
    show(exam, { facilityId: 'THSW' });
    expect(screen.getByText(/Clinical Review card says Not offered at Southwest \(THSW\)\. Check with clinical review before booking\./)).toBeInTheDocument();
    // No exam-wide banner.
    expect(screen.queryByText(/cards disagree/)).toBeNull();
    cleanup();
    show(exam, { facilityId: 'THK' });
    expect(document.querySelector('.facility-answer')).toHaveTextContent('Clinical Review card says Offered at Kaufman (THK). Check with clinical review before sending the patient elsewhere.');
    cleanup();
    show(exam, { facilityId: 'THD' });
    expect(document.querySelector('.facility-answer')).not.toHaveTextContent('Clinical Review card');
  });

  it('shows out-of-scope transfer wording once, not on every block', () => {
    const exams = cardsToExams(fixture);
    const oos = exams.find((e) => e.name === 'ANAL ULTRASOUND');
    show(oos, { exams, facilityId: 'THK' });
    expect(screen.queryByRole('note')).toBeNull();
    expect(document.querySelector('.avail-top')).toBeNull();
  });
});

describe('guidance formatting', () => {
  it('shows lines ending in ":" as sub-headings, not bullets, and keeps repeated lines', () => {
    show(liveExam({
      scheduling: ['Book a 30-minute slot.', 'Visit types:', 'CT TEST WO (123)'],
      clinicalReview: ['Eligibility:', 'Age 50 to 77.', 'Diagnosis rules:', 'Age 50 to 77.'],
    }));
    expect(screen.getByRole('heading', { level: 4, name: 'Visit types' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Eligibility' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Diagnosis rules' })).toBeInTheDocument();
    const bullets = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(bullets).toContain('CT TEST WO (123)');
    expect(bullets).not.toContain('Visit types:');
    expect(bullets.filter((b) => b === 'Age 50 to 77.')).toHaveLength(2);
  });

  it('moves Epic orderables out of the clinical review and says when there are no notes', () => {
    show(liveExam({ clinicalReview: ['Epic orderables:', 'CT TEST (CAT123)'] }));
    const grid = document.querySelector('.guidance-grid');
    expect(within(grid).getByText('No clinical review notes on this card.')).toBeInTheDocument();
    expect(within(grid).queryByText('CT TEST (CAT123)')).toBeNull();
    expect(within(document.querySelector('.matching-details')).getByText('CT TEST (CAT123)')).toBeInTheDocument();
  });

  it('links tip sheets in place of the plain list', () => {
    show(liveExam({
      clinicalReview: ['No contrast.', 'Pertinent tip sheets:', 'MRI Tip Sheet', 'Old Sheet'],
      tipSheets: [{ title: 'MRI Tip Sheet', url: 'https://example.com/mri' }, { title: 'Old Sheet', url: '' }],
    }));
    expect(screen.getByRole('link', { name: /MRI Tip Sheet/ })).toHaveAttribute('href', 'https://example.com/mri');
    expect(screen.getByText('Old Sheet').tagName).toBe('LI');
    expect(screen.queryByRole('heading', { name: 'Pertinent tip sheets' })).toBeNull();
  });
});

describe('needs review and review date', () => {
  it('warns when guidance needs review', () => {
    show(liveExam({ needsReview: true }));
    expect(screen.getByRole('note')).toHaveTextContent('This guidance is marked as needing review. Double-check it before booking.');
    // No "no review date" noise when the card has no date.
    expect(screen.queryByText(/review date/)).toBeNull();
  });

  it('shows no warning otherwise', () => {
    show(liveExam({ lastReviewed: '2026-09-02' }));
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('Guidance last reviewed September 2, 2026.')).toBeInTheDocument();
  });
});

describe('special protocols', () => {
  const exams = cardsToExams(fixture);
  const mako = exams.find((e) => e.name === 'CT EXT LOWER MAKO BOLLINGER');
  const parent = exams.find((e) => e.name === 'CT EXT LOWER');

  it('a protocol points back to its parent exam', async () => {
    const onOpenExam = vi.fn();
    show(mako, { exams, onOpenExam });
    expect(screen.getByText('This is a special protocol, not a routine exam.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'CT EXT LOWER' }));
    expect(onOpenExam).toHaveBeenCalledWith(parent.id);
  });

  it('the parent exam points to its protocol', () => {
    show(parent, { exams });
    expect(screen.getByText('Has a special protocol with different rules:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'CT EXT LOWER MAKO BOLLINGER' })).toBeInTheDocument();
  });
});

describe('Copy guidance', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('copies plain text and says so', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show(liveExam({ needsReview: true }, { THK: { availability: 'no', note: 'Send to THA.' } }), { facilityId: 'THK' });
    await user.click(screen.getByRole('button', { name: 'Copy guidance' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Copied');
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('CT TEST');
    expect(text).toContain('needing review');
    expect(text).toContain('At Kaufman (THK): Not offered. Send to THA.');
    expect(text).toContain('Scheduling\n- Book a 30-minute slot.');
    expect(text).toContain('Clinical review\n- No contrast.');
    expect(text).toContain('Offered at 19 of 20 facilities.');
    expect(text).toContain('- Not offered at Kaufman (THK): Send to THA.');
    expect(text).toContain('Offered at: Allen (THA)');
  });

  it('copies the Clinical Review note, disagreement and tip sheet links', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show(
      liveExam(
        { tipSheets: [{ title: 'MRI Tip Sheet', url: 'https://example.com/mri' }] },
        { THSW: { crAvailability: 'no', crNote: 'Under 16 not imaged.' } },
      ),
      { facilityId: 'THSW' },
    );
    await user.click(screen.getByRole('button', { name: 'Copy guidance' }));
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('Clinical review note for Southwest (THSW): Under 16 not imaged.');
    expect(text).toContain('Clinical Review card says Not offered at Southwest (THSW). Check with clinical review before booking.');
    expect(text).toContain('- MRI Tip Sheet: https://example.com/mri');
  });

  it('fails gracefully without a clipboard', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    document.execCommand = undefined;
    show(liveExam());
    await user.click(screen.getByRole('button', { name: 'Copy guidance' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t copy');
  });
});
