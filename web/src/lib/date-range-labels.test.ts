import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import tr from '../../messages/tr.json';
import ja from '../../messages/ja.json';
import {
  rangePresetPhrase,
  rangePresetShortLabel,
  type CommonTranslator,
} from './date-range-labels';

/**
 * A date range preset in the viewer's language: the value ('24h', '7d') stays,
 * the words change. Seen on prod: Turkish read "24h · 7d" on the buttons and
 * "last 24 hours boyunca" in the Runs column's tooltip.
 */

const PRESETS = ['24h', '7d', '30d', '90d', 'all', 'custom'];

function words(locale: string, messages: typeof en) {
  // The pages hand the helpers next-intl's `common` translator as it comes.
  const common = createTranslator({
    locale,
    messages,
    namespace: 'common',
  }) as unknown as CommonTranslator;
  const tips = createTranslator({ locale, messages, namespace: 'prompts.columns.tips' });
  const columns = createTranslator({ locale, messages, namespace: 'prompts.columns' });
  return { common, tips, columns };
}

describe('rangePresetShortLabel', () => {
  it('keeps the compact English labels', () => {
    const { common } = words('en', en);
    expect(PRESETS.map((p) => rangePresetShortLabel(p, common))).toEqual([
      '24h',
      '7d',
      '30d',
      '90d',
      'All',
      'Custom',
    ]);
  });

  it('reads Turkish and Japanese abbreviations', () => {
    const { common } = words('tr', tr as unknown as typeof en);
    expect(PRESETS.map((p) => rangePresetShortLabel(p, common))).toEqual([
      '24s',
      '7g',
      '30g',
      '90g',
      'Tümü',
      'Özel',
    ]);
    const ja_ = words('ja', ja as unknown as typeof en).common;
    expect(rangePresetShortLabel('24h', ja_)).toBe('24時間');
    expect(rangePresetShortLabel('7d', ja_)).toBe('7日');
  });

  it('leaves an unknown preset as it came', () => {
    expect(rangePresetShortLabel('ytd', words('en', en).common)).toBe('ytd');
  });
});

describe('rangePresetPhrase', () => {
  it('says the window in English', () => {
    const { common } = words('en', en);
    expect(rangePresetPhrase('24h', common)).toBe('last 24 hours');
    expect(rangePresetPhrase('7d', common)).toBe('last 7 days');
    expect(rangePresetPhrase('custom', common)).toBe('selected range');
    expect(rangePresetPhrase('all', common)).toBe('all time');
  });

  it('says the window in Turkish, so the Runs tooltip reads as one language', () => {
    const { common, tips } = words('tr', tr as unknown as typeof en);
    expect(rangePresetPhrase('24h', common)).toBe('son 24 saat');
    expect(rangePresetPhrase('30d', common)).toBe('son 30 gün');
    expect(rangePresetPhrase('all', common)).toBe('tüm zamanlar');
    expect(tips('runs', { range: rangePresetPhrase('24h', common) })).toBe(
      'son 24 saat içinde toplanan yanıtlar: prompt her sorulduğunda her AI platformundan bir yanıt. 5 platform, günde bir kez = günde 5.',
    );
  });

  it('gives a Runs cell its sum', () => {
    const enWords = words('en', en).columns;
    expect(enWords('runsCell.even', { platforms: 5, times: 2, runs: 10 })).toBe(
      '5 platforms × 2 = 10',
    );
    expect(enWords('runsCell.uneven', { platforms: 5, runs: 9 })).toBe(
      '9 answers from 5 platforms',
    );
    const trWords = words('tr', tr as unknown as typeof en).columns;
    expect(trWords('runsCell.even', { platforms: 5, times: 2, runs: 10 })).toBe(
      '5 platform × 2 kez = 10',
    );
  });
});
