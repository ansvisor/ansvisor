import { describe, expect, it } from 'vitest';
import type { CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { RIVAL_COLORS, sovNextStep, sovRows, sovSlices, YOU_COLOR } from './share-of-voice-card';

const brand = (over: Partial<CompetitorComparisonEntry>) =>
  ({ isOwnBrand: false, totalMentions: 0, ...over }) as CompetitorComparisonEntry;

const brands = [
  brand({ name: 'Hoka', isOwnBrand: true, totalMentions: 21, shareChange: 3, leadPrompts: 9 }),
  brand({ name: 'Nike', competitorId: 'n', totalMentions: 24, shareChange: -2, leadPrompts: 11 }),
  brand({ name: 'Brooks', competitorId: 'b', totalMentions: 16, leadPrompts: 6 }),
  brand({ name: 'Asics', competitorId: 'a', totalMentions: 12, leadPrompts: 3 }),
  brand({ name: 'NB', competitorId: 'nb', totalMentions: 9, leadPrompts: 2 }),
  brand({ name: 'Saucony', competitorId: 's', totalMentions: 10, leadPrompts: 0 }),
  brand({ name: 'On', competitorId: 'o', totalMentions: 8, leadPrompts: 0 }),
];

describe('sovRows', () => {
  it('ranks every brand by its share of all mentions, yours in ink and rivals in earth tones', () => {
    const rows = sovRows(brands)!;
    expect(rows.map((r) => [r.name, Math.round(r.share)])).toEqual([
      ['Nike', 24],
      ['Hoka', 21],
      ['Brooks', 16],
      ['Asics', 12],
      ['Saucony', 10],
      ['NB', 9],
      ['On', 8],
    ]);
    expect(rows[1]).toMatchObject({ color: YOU_COLOR, change: 3, leads: 9 });
    expect(rows[0].color).toBe(RIVAL_COLORS[0]);
  });

  it('is null when no brand is named', () => {
    expect(sovRows([brand({ name: 'Hoka', isOwnBrand: true })])).toBeNull();
  });
});

describe('sovSlices', () => {
  it('names the top five, yours always among them, and puts the rest in Others', () => {
    const slices = sovSlices(sovRows(brands)!);
    expect(slices.map((s) => s.name)).toEqual(['Nike', 'Hoka', 'Brooks', 'Asics', 'Saucony', null]);
    expect(Math.round(slices.at(-1)!.share)).toBe(17);

    const low = sovSlices(
      sovRows([
        ...brands.filter((b) => !b.isOwnBrand),
        brand({ name: 'Me', isOwnBrand: true, totalMentions: 1 }),
      ])!,
    );
    expect(low.filter((s) => s.name !== null).map((s) => s.name)).toEqual([
      'Nike',
      'Brooks',
      'Asics',
      'Saucony',
      'Me',
    ]);
  });
});

describe('sovNextStep', () => {
  it('names the rival leading on the most prompts when it leads on more than you', () => {
    expect(sovNextStep(sovRows(brands)!)).toEqual({ name: 'Nike', prompts: 11 });
  });

  it('says nothing when you lead on as many, or the leads were not read', () => {
    expect(
      sovNextStep(sovRows(brands.map((b) => (b.isOwnBrand ? { ...b, leadPrompts: 11 } : b)))!),
    ).toBeNull();
    expect(sovNextStep(sovRows(brands.map((b) => ({ ...b, leadPrompts: null })))!)).toBeNull();
  });
});
