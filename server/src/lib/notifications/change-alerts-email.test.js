import { describe, expect, it } from 'vitest';
import { MAX_ITEMS, changeLine, dayLabel, renderChangeAlertsEmail } from './change-alerts-email.js';

const rivals = new Map([['c1', 'Peec AI']]);

const change = (over = {}) => ({
  platform: 'gemini-web',
  competitorId: null,
  metric: 'visibility',
  window: '3d',
  current: 29.8,
  baseline: 41.2,
  change: -11.4,
  currentAnswers: 1240,
  baselineAnswers: 9000,
  ...over,
});

describe('changeLine', () => {
  it('words a fall of the brand’s own score', () => {
    expect(changeLine(change(), rivals, 'en')).toBe(
      'Gemini: your Visibility score fell 11.4 pts, 41.2 → 29.8 (last 3 days, 1,240 answers).',
    );
  });

  it('words a rival’s rise in a share, with a % sign', () => {
    expect(
      changeLine(
        change({
          competitorId: 'c1',
          metric: 'share_of_voice',
          window: '7d',
          current: 30.1,
          baseline: 18,
          change: 12.1,
        }),
        rivals,
        'en',
      ),
    ).toBe(
      "Gemini: Peec AI's share of voice rose 12.1 pts, 18% → 30.1% (last 7 days, 1,240 answers).",
    );
  });

  it('says a higher average position got worse', () => {
    expect(
      changeLine(
        change({ metric: 'average_position', current: 3.3, baseline: 2.1, change: 1.2 }),
        rivals,
        'en',
      ),
    ).toContain('average position got worse by 1.2 places, 2.1 → 3.3');
    expect(
      changeLine(
        change({ metric: 'average_position', current: 1.5, baseline: 3, change: -1.5 }),
        rivals,
        'en',
      ),
    ).toContain('average position improved by 1.5 places');
  });
});

describe('renderChangeAlertsEmail', () => {
  it('lists the biggest changes first and counts the rest', () => {
    const changes = Array.from({ length: MAX_ITEMS + 2 }, (_, i) =>
      change({ change: -(10 + i), platform: i % 2 ? 'chatgpt' : 'gemini' }),
    );
    const mail = renderChangeAlertsEmail(
      { brand: 'Acme', day: '2026-12-24', changes, competitors: rivals },
      'en',
    );
    expect(mail.subject).toBe('Acme: 10 sharp changes in AI answers');
    expect(mail.html).toContain('10 sharp changes for Acme');
    expect(mail.html).toContain('last run on Dec 24');
    expect(mail.html.indexOf('fell 19 pts')).toBeLessThan(mail.html.indexOf('fell 18 pts'));
    expect(mail.html).not.toContain('fell 10 pts');
    expect(mail.html).toContain('And 2 more changes on Brand Visibility.');
    expect(mail.html).toContain('/dashboard/insights');
    expect(mail.html).toContain('utm_campaign=change_alerts');
  });

  it('writes one change in the singular', () => {
    const mail = renderChangeAlertsEmail(
      { brand: 'Acme', day: '2026-12-24', changes: [change()], competitors: rivals },
      'en',
    );
    expect(mail.subject).toBe('Acme: 1 sharp change in AI answers');
    expect(mail.html).toContain('A sharp change for Acme');
  });
});

describe('dayLabel', () => {
  it('writes the day in the reader’s language', () => {
    expect(dayLabel('2026-12-24', 'en')).toBe('Dec 24');
  });
});
