import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, OTHER_BRAND, brewline, faqDb } from './__fixtures__/faq-db.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../catalog/category-pages.js', async (original) => ({
  ...(await original()),
  brandSite: async () => ({ domains: ['brewline.example'] }),
}));
const { checkLive, pageResults, showsFaq, sweepLivePages } = await import('./live.js');
const { pinQuestion } = await import('./store.js');

const URL_ = 'https://brewline.example/espresso';
const SET = '00000000-0000-4000-8000-000000000001';
const OLD = '00000000-0000-4000-8000-000000000002';
const item = (set_id, question, over = {}) => ({
  id: `${set_id}-${question}`,
  set_id,
  brand_id: BRAND,
  kind: 'chosen',
  position: 0,
  question,
  answer: 'Yes.',
  answer_state: 'ready',
  ...over,
});
const day = (iso) => Date.parse(`${iso}T12:00:00Z`);
const html = (...questions) => `<main>${questions.map((q) => `<h3>${q}</h3>`).join('')}</main>`;

let box;
const seed = (over = {}) =>
  faqDb(
    brewline({
      faq_pages: [
        { id: 'pg', brand_id: BRAND, url: URL_, name: 'Espresso', page_type: 'category' },
      ],
      faq_sets: [
        {
          id: SET,
          brand_id: BRAND,
          page_id: 'pg',
          status: 'sent',
          sent_at: new Date().toISOString(),
          external: null,
        },
      ],
      faq_items: [
        item(SET, 'Is it quiet?'),
        item(SET, 'What’s the size?'),
        item(SET, 'Is it new?'),
      ],
      ...over,
    }),
  );
beforeEach(() => {
  box = seed();
});
const status = (id = SET) => box.rows('faq_sets').find((s) => s.id === id).status;

describe('showsFaq', () => {
  it('finds two of the questions in what a reader sees', () => {
    const questions = ['Is it quiet?', 'What’s the size?', 'Is it new?'];
    expect(showsFaq("<b>Is it</b> <i>quiet?</i><dt>What's the size?</dt>", questions)).toBe(true);
    expect(showsFaq(html('Is it quiet?'), questions)).toBe(false);
    expect(showsFaq(html('Is it quiet?'), ['Is it quiet?'])).toBe(true);
    expect(showsFaq(`<script>${html(...questions)}</script>`, questions)).toBe(false);
    expect(showsFaq(html('x'), [])).toBe(false);
  });
});

describe('checking the live page', () => {
  it('marks a FAQ published once it is there', async () => {
    const read = vi.fn(async () => ({ html: html('Nothing yet') }));
    expect(await checkLive(BRAND, [SET], { db: box.db, read })).toEqual({
      published: 0,
      unread: 0,
    });
    expect(status()).toBe('sent');
    read.mockResolvedValue({ html: html('Is it quiet?', 'What’s the size?') });
    expect(await checkLive(BRAND, [SET], { db: box.db, read })).toEqual({
      published: 1,
      unread: 0,
    });
    expect(status()).toBe('published');
  });

  it('says a page couldn’t be read, and reads no other brand’s', async () => {
    const read = vi.fn().mockRejectedValue(new Error('timeout'));
    expect(await checkLive(BRAND, [SET], { db: box.db, read })).toEqual({
      published: 0,
      unread: 1,
    });
    read.mockClear();
    await checkLive(OTHER_BRAND, [SET], { db: box.db, read });
    expect(read).not.toHaveBeenCalled();
  });

  it('doesn’t take the questions kept from the published FAQ for the new one', async () => {
    box = seed();
    box.rows('faq_sets').push({ id: OLD, brand_id: BRAND, page_id: 'pg', status: 'published' });
    box.rows('faq_items').push(item(OLD, 'Is it quiet?'), item(OLD, 'What’s the size?'));
    const read = vi.fn(async () => ({ html: html('Is it quiet?', 'What’s the size?') }));
    await checkLive(BRAND, [SET], { db: box.db, read });
    expect([status(OLD), status()]).toEqual(['published', 'sent']);
    read.mockResolvedValue({ html: html('Is it quiet?', 'Is it new?') });
    await checkLive(BRAND, [SET], { db: box.db, read });
    expect([status(OLD), status()]).toEqual(['replaced', 'published']);
  });

  it('sweeps what was sent or downloaded, once a day', async () => {
    const read = vi.fn(async () => ({ html: '' }));
    await sweepLivePages({ db: box.db, read });
    await sweepLivePages({ db: box.db, read });
    expect(read).toHaveBeenCalledTimes(1);
    await sweepLivePages({ db: box.db, read, now: Date.now() + 86_400_000 });
    expect(read).toHaveBeenCalledTimes(2);
    await sweepLivePages({ db: box.db, read, now: Date.now() + 200 * 86_400_000 });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('leaves answers nobody sent or downloaded', async () => {
    Object.assign(box.rows('faq_sets')[0], { status: 'ready', sent_at: null });
    const read = vi.fn();
    await sweepLivePages({ db: box.db, read });
    expect(read).not.toHaveBeenCalled();
  });
});

describe('results', () => {
  const pair = { cur: 14, prev: 16 };
  const data = {
    citations: pair,
    prompts: pair,
    aiVisits: pair,
    gscClicks: pair,
    trackedSince: '2026-01-01',
    visitsSince: '2026-10-20',
    gscSince: '2026-01-01',
    gscUntil: '2026-12-11',
  };
  beforeEach(() => {
    box = seed({ results: [data] });
    Object.assign(box.rows('faq_sets')[0], {
      status: 'published',
      published_at: '2026-11-12T09:00:00Z',
    });
  });

  it('come once 30 whole days have passed', async () => {
    const early = await pageResults(BRAND, SET, { db: box.db, now: day('2026-12-12') });
    expect(early).toMatchObject({ readyOn: '2026-12-13', results: null });
    const { results } = await pageResults(BRAND, SET, { db: box.db, now: day('2026-12-13') });
    expect(results.citations).toEqual(pair);
  });

  it('compare only what was measured in both windows, and wait for Google’s last days', async () => {
    const { results } = await pageResults(BRAND, SET, { db: box.db, now: day('2026-12-13') });
    expect(results.aiVisits).toEqual({ cur: 14, prev: null });
    expect(results.googleClicks).toBeNull();
    box.rows('results')[0].gscUntil = '2026-12-12';
    box.rows('results')[0].visitsSince = null;
    const later = await pageResults(BRAND, SET, { db: box.db, now: day('2026-12-16') });
    expect(later.results.googleClicks).toEqual(pair);
    expect(later.results.aiVisits).toBeNull();
  });

  it('are only the brand’s own', async () => {
    await expect(pageResults(OTHER_BRAND, SET, { db: box.db })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('a published question is kept for the next FAQ', async () => {
    const row = box.rows('faq_items')[0];
    await pinQuestion({ ...row, faq_sets: { status: 'published' } }, true, { db: box.db });
    expect(row.pinned).toBe(true);
    await expect(
      pinQuestion({ ...row, faq_sets: { status: 'review' } }, true, { db: box.db }),
    ).rejects.toMatchObject({ code: 'not_published' });
  });
});
