import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, OTHER_BRAND, PERSON, brewline, faqDb } from './__fixtures__/faq-db.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { forgetInventories } = await import('./page-list.js');
const { PlanLimitError } = await import('../plan-guard.js');
const { startSets, discardSet, readSets, removeQuestion, addSpare, editQuestion, itemById } =
  await import('./store.js');
const { runSuggestions } = await import('./suggest-run.js');
const { runFaqWorker } = await import('./worker.js');

/**
 * Questions for a run of pages (#3867): 10 and 5 a page, none twice,
 * a page failing alone, a workspace's pages waiting bounded, and what a person may change.
 */

const ONE = 'https://brewline.example/products/one';
const DUO = 'https://brewline.example/products/duo';
const TOPICS =
  'noise,warranty,cleaning,descaling,grinder,capacity,wattage,colours,delivery,returns,filters,steam,height,pods,pressure,recycling,spares,timer'.split(
    ',',
  );
const questions = (name, n = TOPICS.length) =>
  TOPICS.slice(0, n).map((topic) => ({
    question: `What about ${topic} on the ${name}?`,
    sources: [],
    needs_info: false,
  }));

let read;
let suggest;
let searchesOf;
const deps = (db) => ({
  db,
  read,
  suggest,
  searchesOf,
  fanouts: async () => [],
  followUpsOf: async () => [],
});
const worker = (db) =>
  runFaqWorker({
    db,
    jobs: [
      {
        statuses: ['queued', 'measuring'],
        run: (sets) => runSuggestions(sets, deps(db)),
        stuck: { status: 'failed' },
      },
    ],
  });

beforeEach(() => {
  forgetInventories();
  read = vi.fn().mockResolvedValue({
    title: 'Brewline One',
    text: 'words '.repeat(60),
    questions: ['Is it made of steel?'],
  });
  suggest = vi.fn(async ({ page }) => questions(page.name));
  searchesOf = vi.fn().mockResolvedValue([]);
});

describe('a run', () => {
  it('gives each page 10 questions and 5 spares, the most searched first', async () => {
    const { db, rows } = faqDb(brewline());
    const google = [{ query: 'brewline one timer', volume: 500 }];
    searchesOf.mockResolvedValue(google);
    suggest.mockImplementation(async ({ page }) =>
      questions(page.name).map((q, i) =>
        i === 17 ? { ...q, sources: [{ type: 'google', volume: 500, text: 'timer' }] } : q,
      ),
    );
    const started = await startSets(BRAND, [{ url: ONE }, { url: DUO }], { userId: PERSON, db });
    expect(started).toEqual({ started: 2, reopened: 0, busy: 0 });
    await worker(db);

    expect(searchesOf).toHaveBeenCalledWith(BRAND, expect.objectContaining({ languageCode: 'en' }));
    expect(suggest.mock.calls[0][0].google).toBe(google);
    const sets = await readSets(BRAND, { db });
    expect(sets.map((s) => s.status)).toEqual(['review', 'review']);
    for (const set of sets) {
      expect(set.items.filter((i) => i.kind === 'chosen')).toHaveLength(10);
      expect(set.items.filter((i) => i.kind === 'spare')).toHaveLength(5);
      expect(set.page.existing).toBe(1);
    }
    expect(sets[0].items[0].sources[0]).toMatchObject({ type: 'google', volume: 500 });
    expect(rows('faq_sets').every((s) => s.claimed_at === null)).toBe(true);
  });

  it('tells the model what the page and the brand’s other pages answer', async () => {
    const { db } = faqDb(brewline());
    await startSets(BRAND, [{ url: ONE }], { db });
    await worker(db);
    await startSets(BRAND, [{ url: DUO }], { db });
    await worker(db);
    const input = suggest.mock.calls[1][0];
    expect(input.answered).toEqual(['Is it made of steel?']);
    expect(input.taken).toContain('What about noise on the Brewline One?');
  });

  it('gives a question two pages were suggested to one of them', async () => {
    const { db } = faqDb(brewline());
    suggest.mockImplementation(async () => questions('machine', 12));
    await startSets(BRAND, [{ url: ONE }, { url: DUO }], { db });
    await worker(db);
    const [one, duo] = await readSets(BRAND, { db });
    const chosen = (set) => set.items.filter((i) => i.kind === 'chosen').map((i) => i.question);
    expect(chosen(one).filter((q) => chosen(duo).includes(q))).toEqual([]);
  });

  it('fails a page alone, and says why', async () => {
    const { db } = faqDb(brewline());
    suggest.mockImplementation(async ({ page }) => {
      if (page.name === 'Brewline One') throw new PlanLimitError('No budget left', 429);
      return questions(page.name);
    });
    await startSets(BRAND, [{ url: ONE }, { url: DUO }], { db });
    await worker(db);
    expect((await readSets(BRAND, { db })).map((s) => [s.status, s.error])).toEqual([
      ['failed', 'ai_budget'],
      ['review', null],
    ]);
  });

  it('stops when the AI budget ends, and keeps what is done', async () => {
    const pages = Array.from({ length: 12 }, (_, i) => ({ url: `${ONE}-${i}` }));
    const { db } = faqDb(brewline());
    let calls = 0;
    suggest.mockImplementation(async ({ page }) => {
      calls += 1;
      if (calls > 2) throw new PlanLimitError('No budget left', 429);
      return questions(page.name);
    });
    await startSets(BRAND, pages, { db });
    await worker(db);
    const sets = await readSets(BRAND, { db });
    expect(sets.filter((s) => s.status === 'review')).toHaveLength(2);
    expect(sets.filter((s) => s.error === 'ai_budget')).toHaveLength(10);
    // Only the ones under way asked; the rest weren't read either.
    expect(calls).toBeLessThan(8);
    expect(read.mock.calls.length).toBeLessThan(8);
  });

  it('stops asking after three tries', async () => {
    const { db } = faqDb(brewline());
    suggest.mockRejectedValue(new Error('down'));
    await startSets(BRAND, [{ url: ONE }], { db });
    await worker(db);
    expect(suggest).toHaveBeenCalledTimes(3);
    expect((await readSets(BRAND, { db }))[0]).toMatchObject({ status: 'failed', error: 'failed' });
  });

  it('goes on from the questions kept, without asking again', async () => {
    const { db } = faqDb(brewline());
    await startSets(BRAND, [{ url: ONE }], { db });
    await worker(db);
    // As a server that stopped before ranking leaves it.
    const { data } = await db.from('faq_sets').select('*');
    await db.from('faq_sets').update({ status: 'measuring' }).eq('id', data[0].id);
    await worker(db);
    expect(suggest).toHaveBeenCalledTimes(1);
    expect((await readSets(BRAND, { db }))[0].status).toBe('review');
  });

  it('never suggests again for a page whose questions wait, or were discarded', async () => {
    const { db } = faqDb(brewline());
    await startSets(BRAND, [{ url: ONE }], { db });
    const kept = { started: 0, reopened: 0, busy: 1 };
    expect(await startSets(BRAND, [{ url: ONE }], { db })).toEqual(kept);
    await worker(db);
    expect(await startSets(BRAND, [{ url: ONE }], { db })).toEqual(kept);

    const [before] = await readSets(BRAND, { db });
    await discardSet(BRAND, before.id, { db });
    expect(await readSets(BRAND, { db })).toEqual([]);
    expect((await startSets(BRAND, [{ url: ONE }], { db })).reopened).toBe(1);
    await worker(db);
    expect((await readSets(BRAND, { db }))[0].items).toEqual(before.items);
    expect(suggest).toHaveBeenCalledTimes(1);
  });

  it('discards only what waits, of its own brand', async () => {
    const { db, rows } = faqDb(brewline());
    await startSets(BRAND, [{ url: ONE }], { db });
    const [{ id }] = rows('faq_sets');
    await expect(discardSet(BRAND, id, { db })).rejects.toMatchObject({ code: 'not_in_review' });
    await worker(db);
    await expect(discardSet(OTHER_BRAND, id, { db })).rejects.toMatchObject({ status: 409 });
    expect(rows('faq_sets')[0].status).toBe('review');
  });

  it('has 50 pages of a workspace waiting at most, all of a run or none', async () => {
    const { db, rows } = faqDb(brewline());
    const pages = (from, n) => Array.from({ length: n }, (_, i) => ({ url: `${ONE}-${from + i}` }));
    await startSets(BRAND, pages(0, 48), { db });
    await expect(startSets(BRAND, pages(48, 3), { db })).rejects.toMatchObject({
      code: 'open_limit',
      extra: { limit: 50, remaining: 2 },
    });
    expect(rows('faq_sets')).toHaveLength(48);
    expect((await startSets(BRAND, pages(48, 2), { db })).started).toBe(2);
    // Asked for already: nothing new, so nothing refused.
    expect((await startSets(BRAND, pages(0, 3), { db })).busy).toBe(3);
  });

  it('keeps the pinned questions of a published FAQ and asks none of it again', async () => {
    const { db, rows } = faqDb(brewline());
    await startSets(BRAND, [{ url: ONE }], { db });
    await worker(db);
    const [set] = rows('faq_sets');
    set.status = 'published';
    const first = rows('faq_items').find((i) => i.kind === 'chosen');
    Object.assign(first, { pinned: true, answer: 'Quiet.', answer_state: 'ready' });
    suggest.mockImplementation(async () =>
      questions('grinder of Brewline').map((q) => ({ ...q, question: `${q.question} More?` })),
    );
    await startSets(BRAND, [{ url: ONE }], { db });
    await worker(db);
    expect(suggest.mock.calls[1][0].answered).toContain(first.question);
    const sets = await readSets(BRAND, { db });
    expect(sets.map((s) => s.status)).toEqual(['published', 'review']);
    const chosen = sets[1].items.filter((i) => i.kind === 'chosen');
    expect(chosen).toHaveLength(10);
    expect(chosen[0]).toMatchObject({ question: first.question, pinned: true, answer: 'Quiet.' });
  });
});

describe('what a person changes', () => {
  const ready = async () => {
    const box = faqDb(brewline());
    await startSets(BRAND, [{ url: ONE }], { db: box.db });
    await worker(box.db);
    return box;
  };
  const of = async (db) => (await readSets(BRAND, { db }))[0].items;

  it('puts the first spare where a removed question was', async () => {
    const { db } = await ready();
    const before = await of(db);
    const spare = before.find((i) => i.kind === 'spare');
    await removeQuestion(await itemById(before[2].id, { db }), { db });
    const after = await of(db);
    expect(after.filter((i) => i.kind === 'chosen')).toHaveLength(10);
    expect(after.find((i) => i.id === spare.id)).toMatchObject({ kind: 'chosen', position: 2 });
    expect(after.some((i) => i.id === before[2].id)).toBe(false);
  });

  it('adds a spare only while there is room', async () => {
    const { db } = await ready();
    const spare = (await of(db)).find((i) => i.kind === 'spare');
    await expect(addSpare(await itemById(spare.id, { db }), { db })).rejects.toMatchObject({
      code: 'full',
    });
  });

  it('drops the measured sources of a question it rewords, and refuses once approved', async () => {
    const { db, rows } = await ready();
    const [first] = await of(db);
    await editQuestion(await itemById(first.id, { db }), 'Is it quiet at night?', { db });
    expect((await of(db))[0]).toMatchObject({
      question: 'Is it quiet at night?',
      sources: [{ type: 'you' }],
    });
    rows('faq_sets')[0].status = 'approved';
    await expect(
      editQuestion(await itemById(first.id, { db }), 'Is it loud at night?', { db }),
    ).rejects.toMatchObject({ code: 'not_in_review', status: 409 });
  });

  it('finds nothing for a bad id', async () => {
    const { db } = await ready();
    await expect(itemById('nope', { db })).rejects.toMatchObject({ status: 404 });
  });
});
