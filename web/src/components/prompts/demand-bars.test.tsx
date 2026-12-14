import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import type { PromptDemandDetail } from '@/lib/prompt-demand-level';
import { DemandBars, DemandKeywordsCard } from './demand-bars';

/**
 * Demand's bars and card (owner, 2026-12-14): green bars from Google
 * searches, and a card with the prompt, the Google keywords its topic is
 * searched as, each one's monthly searches and their total. No AI searches.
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

const render = (node: React.ReactNode) =>
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });

const detail = (over: Partial<PromptDemandDetail> = {}): PromptDemandDetail => ({
  bars: 4,
  level: 'high',
  total: 10_560,
  keywords: [
    { keyword: 'project planning tool', searches: 4400 },
    { keyword: 'project planning software', searches: 2900 },
    { keyword: 'spreadsheet alternative', searches: 1900 },
    { keyword: 'project timeline tool', searches: 880 },
    { keyword: 'planning spreadsheet', searches: 480 },
  ],
  ...over,
});

describe('DemandBars', () => {
  it('fills as many of the 5 bars as it has, and says so', () => {
    render(<DemandBars bars={3} />);
    const bars = container.querySelector('[role="img"]')!;
    expect(bars.getAttribute('aria-label')).toBe('Demand: 3 of 5');
    const filled = [...bars.children].filter((b) => b.className.includes('bg-emerald-600'));
    expect(bars.children).toHaveLength(5);
    expect(filled).toHaveLength(3);
  });
});

describe('DemandKeywordsCard', () => {
  it('shows the prompt, its Google keywords with their searches, and their total', () => {
    render(
      <DemandKeywordsCard
        prompt="alternatives to spreadsheets for project planning"
        detail={detail()}
      />,
    );
    const text = container.textContent!;
    expect(text).toContain('alternatives to spreadsheets for project planning');
    expect(text).toContain('On Google, people search this topic as');
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows).toEqual([
      'project planning tool4,400',
      'project planning software2,900',
      'spreadsheet alternative1,900',
      'project timeline tool880',
      'planning spreadsheet480',
    ]);
    expect(text).toContain('Together10,560 a month');
    expect(text).toContain(
      'People who search these on Google are likely to ask AI this prompt too.',
    );
    expect(text).toContain('Google Keyword Planner data · more searched than most of your prompts');
    expect(text).not.toMatch(/AI searches|Estimate/);
  });

  it('calls one bar a niche, and keywords without searches a dash', () => {
    render(
      <DemandKeywordsCard
        prompt="retro for a remote design team"
        detail={detail({
          bars: 1,
          level: 'low',
          total: 140,
          keywords: [
            { keyword: 'remote retrospective', searches: 140 },
            { keyword: 'design retro', searches: null },
          ],
        })}
      />,
    );
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows).toEqual(['remote retrospective140', 'design retro—']);
    expect(container.textContent).toContain('A niche topic');
    expect(container.textContent).toContain('among your least searched prompts');
  });

  it('says when its keywords have too few searches to count', () => {
    render(
      <DemandKeywordsCard
        prompt=""
        detail={detail({
          bars: 0,
          level: 'low',
          total: 0,
          keywords: [{ keyword: 'rare phrase', searches: null }],
        })}
      />,
    );
    expect(container.textContent).toContain(
      'These keywords have too few Google searches to count.',
    );
    expect(container.textContent).toContain('Google Keyword Planner data');
    expect(container.textContent).not.toContain('·');
  });
});
