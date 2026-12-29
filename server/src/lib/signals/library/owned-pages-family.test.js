import { describe, expect, it, vi } from 'vitest';

/**
 * The owned pages family (#3648): "lost" is Citations › Decay's Stopped, read
 * from the daily rollups (citation_url_decay), with the pages the same
 * prompts cite since (citation_url_decay_detail); "slipping" stays the
 * week-on-week read, for pages not already lost. Only stored citations.
 */

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../../config/supabase.js', () => {
  const rows = { data: [{ domain: 'acme.example' }], error: null };
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: async () => rows,
  };
  return {
    default: { rpc: (name, params) => db.rpc(name, params), from: () => query },
  };
});
vi.mock('../../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { LIBRARY_FAMILIES } = await import('./detect.js');
const NOW = new Date('2026-12-22T05:00:00Z');
const START = Date.parse('2026-11-23T00:00:00Z');
const dayAt = (i) => new Date(START + i * 86_400_000).toISOString().slice(0, 10);

const LOST = 'https://acme.example/guides/boots';
const SLIPPING = 'https://acme.example/blog/tents';
const THEIRS = 'https://rival.example/guides/boots';
/** Cited 3 a day for two weeks, then not at all. */
const stoppedDays = Array.from({ length: 14 }, (_, i) => dayAt(i));

function reads() {
  db.rpc.mockImplementation(async (name, params) => {
    if (name === 'ae_owned_citations') {
      return {
        data: [
          // The other read may show the same page with www and a closing slash.
          { url: 'https://www.acme.example/guides/boots/', prev_citations: 9, cur_citations: 0 },
          { url: SLIPPING, prev_citations: 10, cur_citations: 4 },
        ],
        error: null,
      };
    }
    if (name === 'citation_url_decay') {
      expect(params).toMatchObject({ p_day_from: '2026-11-23', p_day_to: '2026-12-22' });
      return {
        data: {
          days: Array.from({ length: 30 }, (_, i) => ({ day: dayAt(i), answers: 20 })),
          urls: [
            { url: LOST, url_ids: [7, 8], days: stoppedDays, counts: stoppedDays.map(() => 3) },
            // A competitor's page that stopped too: not the brand's, no signal.
            { url: THEIRS, days: stoppedDays, counts: stoppedDays.map(() => 3) },
          ],
        },
        error: null,
      };
    }
    if (name === 'citation_url_decay_detail') {
      expect(params).toMatchObject({ p_url: LOST, p_url_ids: [7, 8] });
      return {
        data: {
          pairs: [
            {
              prompt_id: 'p1',
              prompt_text: 'how to waterproof boots',
              model: 'chatgpt-web',
              recent: 0,
            },
            { prompt_id: 'p2', prompt_text: 'boot care tips', model: 'perplexity-web', recent: 2 },
          ],
          replacements: [
            {
              urls: [
                { url: THEIRS, citations: 5 },
                { url: 'https://forum.example/t/1', citations: 2 },
              ],
            },
            { urls: [{ url: THEIRS, citations: 1 }] },
          ],
        },
        error: null,
      };
    }
    throw new Error(`unexpected ${name}`);
  });
}

describe('the ownedPages family', () => {
  it("raises lost for the brand's stopped pages, with what is cited there now", async () => {
    reads();
    const family = LIBRARY_FAMILIES.find((f) => f.name === 'ownedPages');
    const found = await family.run({ brandId: 'b1', now: NOW });

    const lost = found.find((s) => s.kind === 'owned_page_citation_lost');
    expect(lost.payload.targets).toEqual([
      {
        id: LOST,
        label: LOST,
        before: 21,
        now: 0,
        peakDay: dayAt(13),
        lastCited: dayAt(13),
        prompts: [{ id: 'p1', text: 'how to waterproof boots' }],
        platforms: ['chatgpt-web'],
        citedInstead: [THEIRS, 'https://forum.example/t/1'],
      },
    ]);
    // The lost page isn't also slipping.
    const slipping = found.find((s) => s.kind === 'page_citation_slipping');
    expect(slipping.payload.targets.map((x) => x.id)).toEqual([SLIPPING]);
  });

  it('raises no lost signal when no owned page stopped', async () => {
    reads();
    db.rpc.mockImplementation(async (name) => {
      if (name === 'ae_owned_citations') return { data: [], error: null };
      if (name === 'citation_url_decay') return { data: { days: [], urls: [] }, error: null };
      throw new Error(`unexpected ${name}`);
    });
    const family = LIBRARY_FAMILIES.find((f) => f.name === 'ownedPages');
    expect(await family.run({ brandId: 'b1', now: NOW })).toEqual([]);
  });
});
