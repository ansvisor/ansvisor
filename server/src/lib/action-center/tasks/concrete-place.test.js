import { describe, expect, it, vi } from 'vitest';

// loadDefinitions reaches sources.js, which imports the admin client.
vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { loadDefinitions } from '../definitions/index.js';
import { actionFacts, concreteTask } from './concrete.js';

/**
 * The country, platform and paid overlap tasks name the region or platform
 * an action is about, how often AI names the brand there against the best
 * one or last week, the prompts behind it, and a paid overlap's Google Ads
 * spend (AC queue 6, 12-10). Before, the country and paid ones named nothing.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const work = { prompts: [{ id: P1, text: 'best crm for agencies' }], pages: [], targetPages: [] };
const task = (key, facts, locale = 'en') => concreteTask(key, facts, locale);

const country = (w = work, signal = {}) =>
  actionFacts(
    { targetEntity: 'regions', targetCount: 1, targets: [{ id: 'DE', label: 'DE' }], region: 'DE' },
    [
      {
        id: 's',
        kind: 'country_gap',
        previous_value: 48,
        current_value: 12.5,
        payload: { region: 'DE', bestRegion: 'US-CA' },
        ...signal,
      },
    ],
    w,
  );
const platform = (kind, signal) =>
  actionFacts(
    {
      targetEntity: 'platforms',
      targetCount: 1,
      targets: [{ id: signal.payload.platform }],
      platform: signal.payload.platform,
    },
    [{ id: 's', kind, ...signal }],
    work,
  );
const gap = () =>
  platform('platform_gap', {
    previous_value: 60,
    current_value: 20,
    payload: { platform: 'perplexity-web', bestPlatform: 'chatgpt-web' },
  });
const drop = () =>
  platform('platform_drop', {
    previous_value: 42,
    current_value: 18.4,
    payload: { platform: 'gemini-web' },
  });
const paidTargets = [
  {
    id: P1,
    label: 'best crm for agencies',
    spend: [{ currencyCode: 'EUR', amount: 1830.4 }],
    previousSpend: [{ currencyCode: 'EUR', amount: 920 }],
    clicks: 412,
    terms: ['crm agencies', 'agency crm'],
  },
];
const paid = (targets = paidTargets) =>
  actionFacts(
    { targetEntity: 'prompts', targetCount: 1, targets: [{ id: P1, label: targets[0].label }] },
    [{ id: 's', kind: 'paid_overlap', payload: { targets } }],
    null,
  );

describe('country steps', () => {
  it('name the region, the best one, both rates and the prompts behind the gap', () => {
    expect(task('analyze_country_gap', country())).toEqual({
      title: 'See why AI names you less in Germany',
      where: 'AI answers to “best crm for agencies”',
      how: [
        'You’re named in 12.5% of AI answers in Germany, against 48% in California',
        'Start with the prompts AI answers in Germany without naming you: “best crm for agencies”',
        'Compare their answers in Germany and California: note the sources and brands each one cites',
        'Check that your pages speak to Germany: local prices, delivery, languages and examples',
      ],
      doneWhen: 'You know what the answers in Germany cite that your pages don’t cover.',
    });
  });

  it('check the rate rises past the one measured when the action opened', () => {
    expect(task('validate_country_visibility', country())).toEqual({
      title: 'Check that AI names you more in Germany',
      where: 'AI answers to “best crm for agencies”',
      how: [
        'Wait two weeks after your changes are live',
        'Compare with when the action opened: You’re named in 12.5% of AI answers in Germany, against 48% in California',
      ],
      doneWhen: 'You’re named in more than 12.5% of AI answers in Germany.',
    });
  });

  it('still name the region with no prompts read and no rates kept', () => {
    const facts = country(null, { previous_value: null, current_value: null });
    expect(task('analyze_country_gap', facts)).toMatchObject({
      where: 'Prompts',
      how: [
        'Compare their answers in Germany and California: note the sources and brands each one cites',
        'Check that your pages speak to Germany: local prices, delivery, languages and examples',
      ],
    });
    expect(task('validate_country_visibility', facts).doneWhen).toBe(
      'AI answers in Germany name you more often than when the action opened.',
    );
  });

  it('name the region in the locale', () => {
    const out = task('analyze_country_gap', country(), 'de');
    expect(out.title).toContain('Deutschland');
    expect(out.how[0]).toContain('12,5');
  });
});

describe('platform steps', () => {
  it('name the rate against the best platform', () => {
    expect(task('analyze_platform_gap', gap()).how[0]).toBe(
      'Perplexity names or cites you on 20% of your prompts, against 60% on ChatGPT',
    );
  });

  it("name last week's rate and this week's after a drop, and check against it", () => {
    expect(task('analyze_platform_gap', drop()).how[0]).toBe(
      'Gemini named you in 42% of its answers the week before, and in 18.4% this week',
    );
    expect(task('validate_platform_visibility', drop()).how).toEqual([
      'After the next runs, open Gemini’s answers',
      'Note whether you are named',
      'Compare with when the action opened: Gemini named you in 42% of its answers the week before, and in 18.4% this week',
    ]);
  });
});

describe('paid overlap steps', () => {
  it('name the prompt, its spend in its currency, its clicks and its terms', () => {
    expect(task('review_paid_overlap', paid())).toEqual({
      title: 'Review your Google Ads spend on “best crm for agencies”',
      where: 'Ads',
      how: [
        'Your Google Ads spend on its search terms rose from €920 to €1,830 in the last 30 days',
        'Those ads got 412 clicks',
        'The search terms: “crm agencies” and “agency crm”',
        'AI answers already name you near the top for it: check whether the ads bring sales those answers don’t',
        'Lower the bids or pause the terms for two weeks, and watch your sales',
      ],
      doneWhen: 'You’ve decided to keep, lower or pause the spend on “best crm for agencies”.',
    });
  });

  it('name the prompt alone when no spend was kept', () => {
    const out = task('review_paid_overlap', paid([{ id: P1, label: 'best crm for agencies' }]));
    expect(out.how).toEqual([
      'AI answers already name you near the top for it: check whether the ads bring sales those answers don’t',
      'Lower the bids or pause the terms for two weeks, and watch your sales',
    ]);
  });
});

describe('every country, platform and paid overlap kind names a working step', async () => {
  const definitions = await loadDefinitions();
  const kinds = {
    expand_country_visibility: country,
    expand_platform_visibility: gap,
    protect_platform_visibility: () =>
      platform('platform_slipping', {
        previous_value: 40,
        current_value: 31,
        payload: { platform: 'chatgpt-web' },
      }),
    recover_platform_visibility: drop,
    review_paid_overlap: () => paid(),
  };
  for (const [id, facts] of Object.entries(kinds)) {
    it(id, () => {
      const definition = definitions.find((d) => d.id === id);
      const keys = definition.tasks.flatMap((t) => (typeof t === 'string' ? [t] : t.branch.flat()));
      const named = keys.map((key) => task(key, facts())).filter(Boolean);
      expect(named.length).toBeGreaterThan(1);
      for (const out of named) {
        expect([out.title, out.where, ...out.how, out.doneWhen].join(' ')).not.toMatch(
          /\{|\}|undefined|null|NaN/,
        );
      }
    });
  }
});
