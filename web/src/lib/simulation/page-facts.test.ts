import { expect, it } from 'vitest';
import { factsOn } from './page-facts';
import type { OwnPage, PageSays } from './results';

const page = (says: Record<string, PageSays> | null, over = {}): OwnPage['pages'][number] => ({
  url: 'https://shop.example/a',
  answers: 1,
  ...(says && { facts: Object.entries(says).map(([need, is]) => ({ need, says: is })) }),
  ...over,
});
const on = (pages: OwnPage['pages'], needs: string[]) =>
  factsOn(pages, needs)?.map((f) => `${f.need} ${f.says}`);

it('takes several pages as one, what to add first', () => {
  const pages = [
    page({ A: 'missing', B: 'yes', C: 'missing', D: 'unsure' }),
    page({ A: 'missing', B: 'missing', C: 'no', D: 'missing' }),
  ];
  expect(on(pages, ['B', 'A', 'C', 'D', 'A'])).toEqual(['A missing', 'C no', 'D unsure', 'B yes']);
});

it('says nothing is missing while a page was not read, or a need not asked', () => {
  expect(on([page({ A: 'missing' }), page(null, { state: 'unread' })], ['A'])).toEqual([
    'A unsure',
  ]);
  expect(on([page({ A: 'missing' }), page(null, { state: 'gone' })], ['A'])).toEqual(['A missing']);
  expect(on([page({ A: 'yes' })], ['New'])).toEqual(['New unsure']);
  expect(on([page(null), page(null, { state: 'gone' })], ['A'])).toBeUndefined();
  expect(on([], ['A'])).toBeUndefined();
});
