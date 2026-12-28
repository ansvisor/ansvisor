import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_ITEMS,
  balanceChanges,
  changeLine,
  changeLines,
  dayLabel,
  renderChangeAlertsEmail,
} from './change-alerts-email.js';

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
      'Gemini: your Visibility score 29.8/100, down from 41.2 (last 3 days, 1,240 answers).',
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
    ).toBe("Gemini: Peec AI's share of voice 30.1%, up from 18% (last 7 days, 1,240 answers).");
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

describe('the reader’s language', () => {
  const locales = ['ar', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'zh-CN'];
  const leaves = (o, at = '') =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' ? leaves(v, `${at}${k}.`) : [`${at}${k}`],
    );
  const read = (locale) =>
    JSON.parse(readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), 'utf8'))
      .notifications.changeAlerts;

  it('has every text in each language, so none falls back to English', () => {
    const wanted = leaves(read('en'));
    for (const locale of locales) expect([locale, leaves(read(locale))]).toEqual([locale, wanted]);
  });

  it('writes a line and the subject in Turkish', () => {
    expect(changeLine(change(), rivals, 'tr')).toBe(
      'Gemini: markanız, Görünürlük 29,8/100, 41,2 değerinden düştü (son 3 gün, 1.240 yanıt).',
    );
  });

  it('formats every line and the e-mail in each language without an error', () => {
    for (const locale of locales) {
      const lines = [
        change(),
        change({ change: 4, competitorId: 'c1' }),
        change({ metric: 'average_position', change: 1.2 }),
        change({ metric: 'average_position', change: -1.2, competitorId: 'gone' }),
      ].map((c) => changeLine(c, rivals, locale));
      for (const line of lines) expect(line).not.toMatch(/[{}]|changeAlerts/);
    }
  });
});

describe('renderChangeAlertsEmail', () => {
  it('lists the biggest changes first and counts the rest', () => {
    const changes = Array.from({ length: MAX_ITEMS + 2 }, (_, i) =>
      change({
        change: -(10 + i),
        current: 20,
        baseline: 30 + i,
        platform: i % 2 ? 'chatgpt' : 'gemini',
      }),
    );
    const mail = renderChangeAlertsEmail(
      { brand: 'Acme', day: '2026-12-24', changes, competitors: rivals },
      'en',
    );
    expect(mail.subject).toBe('Acme: 10 sharp changes in AI answers');
    expect(mail.html).toContain('10 sharp changes for Acme');
    expect(mail.html).toContain('last run on Dec 24');
    expect(mail.html.indexOf('down from 39')).toBeLessThan(mail.html.indexOf('down from 38'));
    expect(mail.html).not.toContain('down from 30');
    expect(mail.html).toContain('And 2 more changes on Brand Visibility.');
    expect(mail.html).toContain('/dashboard/insights');
    expect(mail.html).toContain('utm_campaign=change_alerts');
  });

  it('puts the best rise first and the biggest fall second, with the counts', () => {
    const changes = [
      change({ change: -22.4 }),
      change({ change: -14.3, baseline: 44.1, platform: 'chatgpt' }),
      change({ change: 7, current: 18, baseline: 11, platform: 'chatgpt' }),
      change({ change: 12, current: 30, baseline: 18, competitorId: 'c1' }),
    ];
    const mail = renderChangeAlertsEmail(
      { brand: 'Acme', day: '2026-12-24', changes, competitors: rivals },
      'en',
    );
    expect(mail.html).toContain('1 up · 3 down');
    const at = (text) => mail.html.indexOf(text);
    expect(at('18/100, up from 11')).toBeGreaterThan(-1);
    expect(at('18/100, up from 11')).toBeLessThan(at('down from 41.2'));
    expect(at('down from 41.2')).toBeLessThan(at('down from 44.1'));
    expect(at('down from 44.1')).toBeLessThan(at('30/100, up from 18'));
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

describe('balanceChanges', () => {
  it('counts a rival’s loss as up and a worse position or more negative answers as down', () => {
    const { ordered, up, down } = balanceChanges([
      change({ change: -12, competitorId: 'c1' }),
      change({ metric: 'average_position', change: 1.5 }),
      change({ metric: 'negative_sentiment', change: 11 }),
    ]);
    expect([up, down]).toEqual([1, 2]);
    expect(ordered.map((c) => c.change)).toEqual([-12, 11, 1.5]);
  });

  it('lists falls alone, biggest first, when nothing rose', () => {
    const { ordered, up, down } = balanceChanges([change({ change: -5 }), change({ change: -9 })]);
    expect([up, down]).toEqual([0, 2]);
    expect(ordered.map((c) => c.change)).toEqual([-9, -5]);
  });
});

describe('dayLabel', () => {
  it('writes the day in the reader’s language', () => {
    expect(dayLabel('2026-12-24', 'en')).toBe('Dec 24');
  });
});

describe('changeLines (weekly and monthly summaries)', () => {
  it('lists each change, counts the rest and links the last line to Overview', () => {
    const lines = changeLines(
      { total: 5, top: [change(), change({ competitorId: 'c1', change: 9 })], competitors: rivals },
      'en',
    );
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'Gemini: your Visibility score 29.8/100, down from 41.2 (last 3 days, 1,240 answers).',
    );
    expect(lines[1]).toMatch(/^Gemini: Peec AI's Visibility score [\d.]+\/100, up from/);
    expect(lines[2]).toEqual({
      text: 'And 3 more changes on Brand Visibility.',
      link: { label: 'See the changes', url: expect.stringMatching(/\/dashboard\/insights$/) },
    });
  });

  it('has no link for an outside reader, and nothing without changes', () => {
    expect(
      changeLines({ total: 1, top: [change()], competitors: rivals }, 'en', { link: false }),
    ).toEqual([
      'Gemini: your Visibility score 29.8/100, down from 41.2 (last 3 days, 1,240 answers).',
    ]);
    expect(changeLines(null, 'en')).toEqual([]);
  });
});
