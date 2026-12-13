import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { TrafficDateWindow } from '@/lib/actions/traffic';
import { summarizeSurvey } from '@/lib/traffic-survey';
import type { Brand } from '@/types';

/**
 * AI Traffic › Conversions › By the survey (00613): the thank-you survey's
 * answers in the page's range, the AI share and the no-click count; no card
 * while the survey is off and nothing was answered.
 */

const getTrafficSurvey = vi.fn();
vi.mock('@/lib/actions/traffic', () => ({}));
vi.mock('@/lib/traffic-reads', () => ({
  getTrafficSurvey: (...args: unknown[]) => getTrafficSurvey(...args),
}));

const { SurveyCard } = await import('./_survey-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const WEEK: TrafficDateWindow = { dateFrom: '2026-12-05T00:00:00.000Z' };

const brand = (over: Partial<Brand> = {}): Brand => ({
  id: 'b1',
  organizationId: 'o1',
  name: 'Acme',
  slug: 'acme',
  trackingCode: 'abc123',
  shoppingModeEnabled: false,
  industry: 'Technology',
  isActive: true,
  domains: [],
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  conversionsEnabled: true,
  surveyEnabled: true,
  ...over,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  getTrafficSurvey.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(over: Partial<Brand> = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SurveyCard brand={brand(over)} dateWindow={WEEK} rangeLabel="Last 7 days" />
      </NextIntlClientProvider>,
    );
  });
}

const text = () => container.textContent ?? '';
const rows = () =>
  [...container.querySelectorAll('li')].map((li) =>
    [...li.querySelectorAll(':scope > span')].map((s) => s.textContent),
  );

describe('SurveyCard', () => {
  it('shows each answer’s share, the AI share and how many came without a click', async () => {
    getTrafficSurvey.mockResolvedValue(
      summarizeSurvey([
        { answer: 'chatgpt', ai_visit: false, answers: 3 },
        { answer: 'chatgpt', ai_visit: true, answers: 1 },
        { answer: 'google', ai_visit: false, answers: 5 },
        { answer: 'other', ai_visit: false, answers: 6 },
        { answer: 'perplexity', ai_visit: false, answers: 1 },
      ]),
    );
    await render();

    expect(getTrafficSurvey).toHaveBeenCalledWith('b1', WEEK);
    expect(text()).toContain('By the survey');
    expect(text()).toContain('16 answers');
    expect(text()).toContain('Last 7 days');
    expect(rows()).toEqual([
      ['Google', '', '31%'],
      ['ChatGPT', '', '25%'],
      ['Perplexity', '', '6%'],
      ['Other', '', '38%'],
    ]);
    expect(text()).toContain(
      '31% named an AI assistant (5 people). 4 of them came without a click.',
    );
    // The AI answers' bars stand out.
    const bars = [...container.querySelectorAll('li span span')];
    expect(bars.map((b) => b.className.includes('bg-violet-500'))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('says so when no one named an AI assistant', async () => {
    getTrafficSurvey.mockResolvedValue(
      summarizeSurvey([{ answer: 'google', ai_visit: false, answers: 2 }]),
    );
    await render();
    expect(text()).toContain('No one named an AI assistant in this range.');
    expect(text()).not.toContain('without a click');
  });

  it('waits for answers while the survey is on', async () => {
    getTrafficSurvey.mockResolvedValue(summarizeSurvey([]));
    await render();
    expect(text()).toContain('No answers in this range yet.');
  });

  it('shows nothing with the survey off and no answers', async () => {
    getTrafficSurvey.mockResolvedValue(summarizeSurvey([]));
    await render({ surveyEnabled: false });
    expect(container.innerHTML).toBe('');
    // Conversions off: the snippet doesn't ask, whatever the survey says.
    await render({ conversionsEnabled: false });
    expect(container.innerHTML).toBe('');
  });

  it('keeps the answers it has after the survey is turned off', async () => {
    getTrafficSurvey.mockResolvedValue(
      summarizeSurvey([{ answer: 'gemini', ai_visit: false, answers: 1 }]),
    );
    await render({ surveyEnabled: false });
    expect(text()).toContain('1 answer');
    expect(text()).toContain('Gemini');
  });

  it('says when the answers couldn’t be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    getTrafficSurvey.mockRejectedValue(new Error('boom'));
    await render();
    expect(text()).toContain("Couldn't load the survey answers.");
    error.mockRestore();
  });
});
