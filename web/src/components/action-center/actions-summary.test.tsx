import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import {
  ActionsSummary,
  type ActionsSummaryCounts,
  type ActionsSummaryFocus,
} from './actions-summary';

/**
 * The Actions list's summary as four cards (the redesign), in its own words:
 * every number it showed before, the split as a bar screen readers read,
 * and each count that narrows the list a button saying whether it is on.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const counts: ActionsSummaryCounts = {
  open: 55,
  newSinceVisit: 5,
  top: 5,
  highest: 'critical',
  atRisk: 16,
  opportunities: 22,
  inProgress: 3,
  closedWeek: 0,
  refreshedWeek: 14,
};

function draw(
  over: Partial<ActionsSummaryCounts> = {},
  focus: ActionsSummaryFocus | null = null,
  onToggle = vi.fn(),
) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ActionsSummary counts={{ ...counts, ...over }} focus={focus} onToggle={onToggle} />
      </NextIntlClientProvider>,
    ),
  );
  return onToggle;
}

const openCard = () => container.querySelector('[data-actions-summary]')!;
const card = (name: string) =>
  container.querySelector<HTMLButtonElement>(`[data-summary-card="${name}"]`)!;
const lineButton = (prefix: string) =>
  [...openCard().querySelectorAll('button')].find((b) => b.textContent?.startsWith(prefix))!;

describe('ActionsSummary', () => {
  it('says how many are open, what is new, and this week’s counts on the first card', () => {
    draw();
    const text = openCard().textContent;
    expect(text).toContain('55open actions');
    expect(openCard().querySelector('[data-summary-new]')?.textContent).toBe(
      '5 new since your last visit',
    );
    expect(text).toContain('0 closed this week');
    expect(text).toContain('3 in progress');
    expect(openCard().querySelector('[data-refreshed]')?.textContent).toBe(
      '14 refreshed this week',
    );
    expect(lineButton('0 closed').title).toBe(
      'Completed or dismissed in the last 7 days. Click to list them.',
    );
  });

  it('shows no new pill on a first visit or with nothing new, and no refreshed count of 0', () => {
    draw({ newSinceVisit: null, refreshedWeek: 0, closedWeek: null });
    expect(openCard().querySelector('[data-summary-new]')).toBeNull();
    expect(openCard().querySelector('[data-refreshed]')).toBeNull();
    // Closed this week waits for its count.
    expect(openCard().textContent).not.toContain('closed this week');
    draw({ newSinceVisit: 0 });
    expect(openCard().querySelector('[data-summary-new]')).toBeNull();
  });

  it('draws at risk, opportunities and the rest as one bar, read as counts', () => {
    draw();
    const bar = openCard().querySelector<HTMLElement>('[role="img"]')!;
    expect(bar.getAttribute('aria-label')).toBe('16 at risk, 22 opportunities, 17 other');
    const [risk, growth, other] = [...bar.children] as HTMLElement[];
    expect(parseFloat(risk.style.width)).toBeCloseTo((16 / 55) * 100);
    expect(parseFloat(growth.style.width)).toBeCloseTo((22 / 55) * 100);
    expect(risk.className).toContain('dark:bg-red-400');
    expect(growth.className).toContain('dark:bg-green-400');
    expect(other.className).toContain('flex-1');
  });

  it('draws an empty bar with nothing open, and 0% shares', () => {
    draw({ open: 0, atRisk: 0, opportunities: 0, top: 0, highest: null, newSinceVisit: 0 });
    const bar = openCard().querySelector('[role="img"]')!;
    expect(bar.getAttribute('aria-label')).toBe('0 at risk, 0 opportunities, 0 other');
    expect(bar.children).toHaveLength(0);
    expect(card('atRisk').textContent).toContain('0% of open');
    expect(card('top').querySelector('[data-summary-highest]')).toBeNull();
  });

  it('starts with the top actions and the highest priority, in its colour', () => {
    draw();
    const top = card('top');
    expect(top.textContent).toContain('Start here');
    expect(top.textContent).toContain('5top actions');
    expect(top.textContent).toContain('Highest priority to work on next');
    const highest = top.querySelector<HTMLElement>('[data-summary-highest]')!;
    expect(highest.textContent).toBe('CriticalHighest priority across open actions: Critical');
    expect(highest.className).toContain('dark:text-red-400');
    // One top action reads in the singular.
    draw({ top: 1 });
    expect(card('top').textContent).toContain('1top action');
    expect(card('top').textContent).not.toContain('top actions');
  });

  it('gives at risk and opportunities their share of the open actions and what they are', () => {
    draw();
    expect(card('atRisk').textContent).toBe(
      'At Risk1629% of openRecover and Fix — visibility or traffic declining',
    );
    expect(card('opportunities').textContent).toBe(
      'Opportunities2240% of openHigh potential to grow',
    );
  });

  it('narrows the list from each card and from the line’s counts, and says which is on', () => {
    const onToggle = draw({}, 'atRisk');
    expect(card('atRisk').getAttribute('aria-pressed')).toBe('true');
    expect(card('top').getAttribute('aria-pressed')).toBe('false');
    for (const name of ['top', 'atRisk', 'opportunities']) {
      act(() => card(name).click());
      expect(onToggle).toHaveBeenLastCalledWith(name);
    }
    act(() => lineButton('0 closed').click());
    expect(onToggle).toHaveBeenLastCalledWith('closedWeek');
    act(() => lineButton('3 in progress').click());
    expect(onToggle).toHaveBeenLastCalledWith('inProgress');

    draw({}, 'closedWeek', onToggle);
    expect(lineButton('0 closed').getAttribute('aria-pressed')).toBe('true');
    expect(lineButton('3 in progress').getAttribute('aria-pressed')).toBe('false');
  });
});
