import { describe, expect, it } from 'vitest';
import { foldGrid, rankWithYou } from './grid-rank';

type C =
  | { name: string; score: number | null; visiblePrompts: number }
  | { name: string; none: true };

const items: C[] = [
  { name: 'Otterly', score: 31, visiblePrompts: 40 },
  { name: 'Semrush', score: 62, visiblePrompts: 80 },
  { name: 'Profound', score: 48, visiblePrompts: 12 },
  { name: 'Scrunch', score: 70, visiblePrompts: 3 },
  { name: 'Peec', none: true },
];
const statsOf = (c: C) => ('none' in c ? null : c);
const names = (entries: ReturnType<typeof rankWithYou<C>>) =>
  entries.map((e) => `${e.rank ?? '-'}:${e.item?.name ?? 'You'}${e.lowSample ? ' (low)' : ''}`);

describe('the Competitors grid by Visibility score, You in its place (UX audit CP-06)', () => {
  it('ranks highest first with You among them, then low samples and no data unranked', () => {
    const entries = rankWithYou(items, statsOf, (c) => c.name, { score: 55, visiblePrompts: 60 });
    expect(names(entries)).toEqual([
      '1:Semrush',
      '2:You',
      '3:Profound',
      '4:Otterly',
      '-:Scrunch (low)',
      '-:Peec',
    ]);
  });

  it('puts You first on a tie, and last with no score yet', () => {
    expect(
      names(
        rankWithYou(items.slice(0, 2), statsOf, (c) => c.name, { score: 62, visiblePrompts: 30 }),
      ),
    ).toEqual(['1:You', '2:Semrush', '3:Otterly']);
    expect(names(rankWithYou(items.slice(0, 2), statsOf, (c) => c.name, null))).toEqual([
      '1:Semrush',
      '2:Otterly',
      '-:You',
    ]);
  });
});

describe('the grid folded to its first 12 competitors (the owner’s mockup)', () => {
  const many = Array.from({ length: 19 }, (_, i) => ({
    name: `C${i + 1}`,
    score: 90 - i,
    visiblePrompts: 40,
  }));
  const ranked = (you: number) =>
    rankWithYou(
      many,
      (c) => c,
      (c) => c.name,
      { score: you, visiblePrompts: 40 },
    );
  const shownNames = (entries: ReturnType<typeof foldGrid<(typeof many)[number]>>['shown']) =>
    entries.map((e) => e.item?.name ?? 'You');

  it('shows the first 12 by rank, You in its place, and hides the other 7', () => {
    const { shown, hidden } = foldGrid(ranked(85), () => false, false);
    expect(shownNames(shown)).toEqual([
      ...['C1', 'C2', 'C3', 'C4', 'C5', 'You'],
      ...['C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12'],
    ]);
    expect(hidden).toBe(7);
  });

  it('always shows You, even ranked below the fold', () => {
    const { shown, hidden } = foldGrid(ranked(1), () => false, false);
    expect(shownNames(shown).at(-1)).toBe('You');
    expect(shown).toHaveLength(13);
    expect(hidden).toBe(7);
  });

  it('keeps the open competitor when it is folded away, and shows all when open', () => {
    const folded = foldGrid(ranked(85), (c) => c.name === 'C17', false);
    expect(shownNames(folded.shown).at(-1)).toBe('C17');
    expect(folded.hidden).toBe(6);
    const open = foldGrid(ranked(85), () => false, true);
    expect(open.shown).toHaveLength(20);
    expect(open.hidden).toBe(7);
  });

  it('folds nothing with 12 competitors or fewer', () => {
    const { shown, hidden } = foldGrid(ranked(85).slice(0, 13), () => false, false);
    expect(shown).toHaveLength(13);
    expect(hidden).toBe(0);
  });
});
