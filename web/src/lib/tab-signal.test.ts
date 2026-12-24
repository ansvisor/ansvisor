import { describe, expect, it } from 'vitest';
import { needsYouCount, signalTitle } from './tab-signal';

describe('the browser tab’s live signal (mockup idea 16)', () => {
  it('counts what waits for you or broke, not new results or work in progress', () => {
    expect(
      needsYouCount({ actions: 'yellow', integrations: 'red', insights: 'green', agents: 'grey' }),
    ).toBe(2);
    expect(needsYouCount({})).toBe(0);
  });

  it('puts the count before the title once, and takes it off at 0', () => {
    expect(signalTitle('Action Center · Ansvisor', 1)).toBe('(1) Action Center · Ansvisor');
    expect(signalTitle('(1) Action Center · Ansvisor', 3)).toBe('(3) Action Center · Ansvisor');
    expect(signalTitle('(3) Action Center · Ansvisor', 0)).toBe('Action Center · Ansvisor');
    expect(signalTitle('Visibility · Ansvisor', 0)).toBe('Visibility · Ansvisor');
  });
});
