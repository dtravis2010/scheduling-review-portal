// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import PublishBadges from './PublishBadges';

afterEach(cleanup);

const textFor = (hash, state) => [...render(<PublishBadges hash={hash} state={state} />).container.children].map((c) => c.textContent);
const approval = { approvedHash: 'h2', approvedBy: 'Elizabeth Flores', approvedAt: '2026-12-01T15:00:00Z' };
const VOID = 'Approval no longer applies: the card was edited after it was approved';

describe('where a card stands with SharePoint', () => {
  test.each([
    ['hash still being worked out', undefined, {}, []],
    ['never sent', 'h1', undefined, ['Not sent yet']],
    ['edited since it was sent', 'h2', { publishedHash: 'h1' }, ['Changed since it was last sent']],
    ['approved as it is now', 'h2', { publishedHash: 'h1', ...approval }, ['Approved to send by Elizabeth Flores on 12/1/2026']],
    ['edited after approval', 'h3', { publishedHash: 'h1', ...approval }, ['Changed since it was last sent', VOID]],
    ['sent and unchanged', 'h1', { publishedHash: 'h1', approvedHash: 'h1' }, ['Up to date in SharePoint']],
  ])('%s', (_name, hash, state, expected) => {
    expect(textFor(hash, state)).toEqual(expected);
  });
});
