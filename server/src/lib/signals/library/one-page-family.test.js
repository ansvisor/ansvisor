import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The onePage family raises citations_on_one_page from own_cited_pages (00812). */

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../../config/supabase.js', () => ({
  default: { rpc: (name, params) => db.rpc(name, params) },
}));
vi.mock('../../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { LIBRARY_FAMILIES } = await import('./detect.js');
const { default: definition } =
  await import('../../action-center/definitions/p11-second-cited-page.js');

const GUIDE = 'https://www.acme.example/guide/';
const HOME = 'https://acme.example/';
const PRICING = 'https://acme.example/pricing';
const BLOG = 'https://acme.example/blog/tents';

const page = (url, answers, over = {}) => ({ url, answers, prompts: 9, shared: 0, ...over });
const full = (over = {}) => ({
  answers: 100,
  pageCount: 6,
  pages: [
    page(GUIDE, 46, { shared: 9 }),
    page(HOME, 30, { shared: 8 }),
    page(BLOG, 20, { shared: 1 }),
    page(PRICING, 12, { shared: 5 }),
  ],
  topPrompts: [
    { id: 'p1', text: 'best boots', answers: 30 },
    { id: 'p2', text: 'warm boots', answers: 16 },
  ],
  ...over,
});
/** The two halves: the same page first, its address without www in one of them. */
const half = (url = 'https://acme.example/guide', answers = 23, of = 50) => ({
  answers: of,
  pageCount: 5,
  pages: [page(url, answers)],
});

let reads;
let owned;
let stopped;
const run = () =>
  LIBRARY_FAMILIES.find((f) => f.name === 'onePage').run({
    brandId: 'b1',
    now: new Date('2026-12-30T05:00:00Z'),
    ownedCitations: async () => owned,
    stoppedPages: async () => stopped,
  });

beforeEach(() => {
  reads = [full(), half(), half()];
  owned = [];
  stopped = [];
  db.rpc.mockReset();
  db.rpc.mockImplementation(async () => ({ data: reads.shift() ?? null, error: null }));
});

describe('the onePage family', () => {
  it('raises one signal, with the page, its share and prompts, and the page to strengthen', async () => {
    const found = await run();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      kind: 'citations_on_one_page',
      dedupKey: 'citations_on_one_page',
      previousValue: null,
      currentValue: 46,
      payload: {
        entity: 'prompts',
        url: GUIDE,
        // The same prompts cite it more than the blog, and a home page is never it.
        secondUrl: PRICING,
        prompts: 9,
        targets: [
          { id: 'p1', label: 'best boots' },
          { id: 'p2', label: 'warm boots' },
        ],
      },
    });
    expect(
      db.rpc.mock.calls.map(([, p]) => [p.p_from.slice(0, 10), p.p_until.slice(0, 10)]),
    ).toEqual([
      ['2026-11-30', '2026-12-30'],
      ['2026-11-30', '2026-12-15'],
      ['2026-12-15', '2026-12-30'],
    ]);

    // The action works on the second page.
    const payload = definition.payload(new Map([['citations_on_one_page', found]]));
    expect(payload).toMatchObject({
      targetEntity: 'prompts',
      targetCount: 2,
      pages: [PRICING],
      mainPage: GUIDE,
    });
  });

  it('needs it to hold in both halves of the 30 days', async () => {
    reads = [full(), half(BLOG), half()];
    expect(await run()).toEqual([]);
    // A brand tracked for a few days has nothing in the first half.
    reads = [full(), { answers: 0, pageCount: 0, pages: [] }, half()];
    expect(await run()).toEqual([]);
    reads = [full(), half(), half(undefined, 19)];
    expect(await run()).toEqual([]);
  });

  it('says nothing with few answers, few pages or no page that leads, and reads once', async () => {
    for (const over of [{ answers: 49 }, { pageCount: 2 }, { answers: 200 }, { pages: [] }]) {
      db.rpc.mockClear();
      reads = [full(over)];
      expect(await run()).toEqual([]);
      expect(db.rpc).toHaveBeenCalledTimes(1);
    }
  });

  it('says nothing when a second page carries as much already', async () => {
    reads = [full({ pages: [page(GUIDE, 46), page(PRICING, 41)] }), half(), half()];
    expect(await run()).toEqual([]);
  });

  it('leaves a page losing its citations to its own signal', async () => {
    stopped = [{ url: 'https://acme.example/guide' }];
    expect(await run()).toEqual([]);
    stopped = [];
    reads = [full(), half(), half()];
    owned = [{ url: 'https://acme.example/guide', prev_citations: 10, cur_citations: 4 }];
    expect(await run()).toEqual([]);
  });

  it('raises nothing on a database before 00812', async () => {
    reads = [full({ topPrompts: undefined }), half(), half()];
    expect(await run()).toEqual([]);
  });
});
