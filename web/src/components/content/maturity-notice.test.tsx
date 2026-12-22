import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import trMessages from '../../../messages/tr.json';
import { MaturityNotice, PreviewBadge } from './maturity-notice';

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

function render(props: ComponentProps<typeof MaturityNotice>, locale: 'en' | 'tr' = 'en') {
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={locale === 'tr' ? trMessages : messages}>
        <MaturityNotice {...props} />
      </NextIntlClientProvider>,
    ),
  );
}

const notice = () => container.querySelector('[role="status"]');
const lines = () => [...container.querySelectorAll('[role="status"] p')].map((p) => p.textContent);
const tip = () => container.querySelector('[data-slot="info-tip-text"]')?.textContent ?? '';

const STORE_WORDS =
  /\b(product|products|category|categories|cart|shop|shopper|shoppers|store|sell)\b/i;

describe('MaturityNotice in the first week', () => {
  it('says the ranking is a preview, x of 7 days in, and that any can be started', () => {
    render({ maturity: { state: 'preview', days: 2, need: 7 }, siteType: 'b2b' });
    expect(notice()?.getAttribute('data-maturity')).toBe('preview');
    // The (i)'s explanation follows, as screen readers read it.
    expect(lines()[0]).toMatch(/^Preview · 2\/7 days(For now|$)/);
    expect(lines()[1]).toBe(
      'The ranking firms up with AI answers in 5 days. You can start any of them now.',
    );
  });

  it('keeps how it is ranked behind the (i)', () => {
    render({ maturity: { state: 'preview', days: 6, need: 7 }, siteType: null });
    const button = container.querySelector('[data-slot="info-tip"]');
    expect(button?.getAttribute('aria-label')).toBe('How the preview is ranked');
    expect(tip()).toContain('ranked on demand');
    expect(tip()).toContain('answers on 7 days on each platform');
    expect(lines()[1]).toContain('in 1 day.');
  });

  it('says it firms up at the next run once the days are in', () => {
    render({ maturity: { state: 'preview', days: 7, need: 7 }, siteType: null });
    expect(lines()[1]).toContain('at the next run');
  });

  it.each([
    ['ecommerce', 'For a store, demand is how often shoppers ask AI'],
    ['b2b', 'For a B2B company, demand is how often buyers ask AI'],
    ['b2c', 'For a consumer service, demand is how often people ask AI'],
    ['app', 'For an app, demand is how often people ask AI'],
    [null, 'Demand is how often people ask AI the questions you track.'],
  ])('explains demand for a %s site in its own words', (siteType, example) => {
    render({ maturity: { state: 'preview', days: 1, need: 7 }, siteType });
    expect(tip()).toContain(example);
    // Store words only for a store.
    if (siteType !== 'ecommerce') expect(tip()).not.toMatch(STORE_WORDS);
  });

  it('reads in Turkish as the mockup has it', () => {
    render({ maturity: { state: 'preview', days: 2, need: 7 }, siteType: null }, 'tr');
    expect(lines()[0]).toMatch(/^Ön izleme · 2\/7 gün(Şimdilik|$)/);
  });
});

describe('MaturityNotice once firm', () => {
  const firm = (moves: ComponentProps<typeof MaturityNotice>['maturity']) => moves;

  it('says it firmed up and names the biggest move with its reason', () => {
    render({
      maturity: firm({
        state: 'firm',
        need: 7,
        firmedAt: '2026-12-09T00:00:00.000Z',
        moves: [
          {
            id: 'o1',
            title: 'Setup checklist guide',
            from: 2,
            to: 3,
            prompts: 4,
            seen: 2,
            competitor: null,
          },
          { id: 'o2', title: 'Other', from: 3, to: 2, prompts: 3, seen: 0, competitor: null },
        ],
      }),
      siteType: 'b2c',
    });
    expect(notice()?.getAttribute('data-maturity')).toBe('firm');
    expect(lines()[0]).toBe('Firm · 7 days of answers');
    expect(lines()[1]).toBe(
      '“Setup checklist guide” moved down from #2 to #3: you already show up for 2 of its 4 prompts. 1 more opportunity changed place.',
    );
  });

  it('names who shows up instead when a need moved up', () => {
    render({
      maturity: {
        state: 'firm',
        need: 7,
        firmedAt: '2026-12-09T00:00:00.000Z',
        moves: [
          {
            id: 'o1',
            title: 'Pricing questions',
            from: 4,
            to: 1,
            prompts: 1,
            seen: 0,
            competitor: 'rival.test',
          },
        ],
      },
      siteType: null,
    });
    expect(lines()[1]).toBe(
      "“Pricing questions” moved up from #4 to #1: you don't show up for its prompt yet; rival.test does.",
    );
  });

  it('leaves the move line out when nothing moved', () => {
    render({
      maturity: { state: 'firm', need: 7, firmedAt: '2026-12-09T00:00:00.000Z', moves: [] },
      siteType: null,
    });
    expect(lines()).toEqual(['Firm · 7 days of answers']);
  });

  it('reads in Turkish as the mockup has it', () => {
    render(
      {
        maturity: {
          state: 'firm',
          need: 7,
          firmedAt: '2026-12-09T00:00:00.000Z',
          moves: [{ id: 'o1', title: 'X', from: 2, to: 3, prompts: 4, seen: 2, competitor: null }],
        },
        siteType: null,
      },
      'tr',
    );
    expect(lines()[0]).toBe('Kesinleşti · 7 günlük yanıt');
    expect(lines()[1]).toBe(
      "“X” 2. sıradan 3. sıraya indi: zaten 4 Prompt'un 2 tanesinde görünüyorsunuz.",
    );
  });
});

describe('MaturityNotice with nothing to say', () => {
  it('renders nothing', () => {
    render({ maturity: null, siteType: 'b2b' });
    expect(container.innerHTML).toBe('');
  });
});

describe('PreviewBadge', () => {
  it('is a gray "Preview" mark that says why on hover', () => {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <PreviewBadge />
        </NextIntlClientProvider>,
      ),
    );
    const badge = container.firstElementChild!;
    expect(badge.textContent).toBe('Preview');
    expect(badge.getAttribute('title')).toContain('Ranked on demand');
    expect(badge.className).toContain('text-muted-foreground');
  });
});
