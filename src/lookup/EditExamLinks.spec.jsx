// "Edit this exam": the links use the stored card names, which can hold "/".
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import EditExamLinks from './EditExamLinks';

afterEach(cleanup);
const hrefs = () => screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

describe('EditExamLinks', () => {
  it('links to each card the exam has', () => {
    render(<EditExamLinks exam={{ cards: { SCH: 'CT ABD/PLV', CR: 'CT ABD/PLV' } }} />);
    expect(hrefs()).toEqual([
      ['Scheduling card', '#review/scheduling/CT%20ABD%2FPLV/edit'],
      ['Clinical review card', '#review/clinical-review/CT%20ABD%2FPLV/edit'],
    ]);
  });

  it('links an out-of-scope exam to that list', () => {
    render(<EditExamLinks exam={{ outOfScope: true }} />);
    expect(hrefs()).toEqual([['Out of scope list', '#review/out-of-scope']]);
  });

  it('shows nothing when the card names aren’t known', () => {
    const { container } = render(<EditExamLinks exam={{ name: 'CT HEAD' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
