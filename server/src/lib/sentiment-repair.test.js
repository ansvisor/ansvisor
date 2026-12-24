import { describe, expect, it, vi } from 'vitest';
import {
  CONCURRENCY,
  DEFAULT_MAX_CALLS,
  FIRST_FAILS,
  dayRange,
  isUtcDay,
  run,
  supabaseStore,
} from './sentiment-repair.js';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const TODAY = '2026-12-14';

/** An answer naming the brand, saved neutral: its text says what the stub model answers. */
const answer = (id, day, text, extra = {}) => ({
  id,
  brand_id: 'b1',
  day,
  response: text,
  sentiment: 'neutral',
  mention_count: 2,
  visibility_score: 50,
  ...extra,
});

/** The database run() reads and writes, in memory. */
function fakeStore({ brands = [{ id: 'b1', name: 'Acme', is_demo: false }], answers, refresh }) {
  const rows = new Map(answers.map((a) => [a.id, { ...a }]));
  const calls = { writes: [], refresh: [], days: [] };
  const isCandidate = (a, brandId) =>
    a.brand_id === brandId && a.sentiment === 'neutral' && a.mention_count > 0;
  const store = {
    brands: async (brandId) => brands.filter((b) => !brandId || b.id === brandId),
    countCandidates: async (brandId, from, until) =>
      [...rows.values()].filter((a) => isCandidate(a, brandId) && a.day >= from && a.day < until)
        .length,
    brandInfo: async (brand) => ({ brandName: brand.name, domains: ['acme.com'], aliases: [] }),
    candidateIds: async (brandId, day) => {
      calls.days.push(day);
      return [...rows.values()]
        .filter((a) => isCandidate(a, brandId) && a.day === day)
        .map((a) => a.id);
    },
    corrected: async (ids) => new Set(ids.filter((id) => rows.get(id)?.corrected)),
    rows: async (ids) => ids.map((id) => rows.get(id)).filter((a) => a?.sentiment === 'neutral'),
    write: async (id, sentiment, visibilityScore) => {
      const row = rows.get(id);
      if (row.sentiment !== 'neutral') return false;
      row.sentiment = sentiment;
      row.visibility_score = visibilityScore;
      calls.writes.push([id, sentiment, visibilityScore]);
      return true;
    },
    refresh: async (brandId, from, to) => {
      calls.refresh.push([brandId, from, to]);
      return refresh?.() ?? { insights: true, citations: true, mentions: true };
    },
  };
  return { store, rows, calls };
}

/** A copy, as the file would read back. */
const clone = (value) => JSON.parse(JSON.stringify(value));

/** Progress kept in memory, as the file keeps it. */
function memoryProgress(initial = { brands: {} }) {
  let kept = clone(initial);
  const progress = {
    saves: 0,
    load: async () => clone(kept),
    calls: [],
    save: async (state, totals) => {
      progress.saves++;
      progress.calls.push(clone(totals));
      kept = clone(state);
    },
    get state() {
      return kept;
    },
  };
  return progress;
}

/** The stub model: "great" is positive, "bad" negative, "fail" throws, the rest neutral. */
const stubModel = () =>
  vi.fn(async (text) => {
    if (text.includes('fail')) throw new Error('401 No auth credentials found');
    if (text.includes('great')) return { sentiment: 'positive', confidence: 0.9, reason: '' };
    if (text.includes('bad')) return { sentiment: 'negative', confidence: 0.9, reason: '' };
    return { sentiment: 'neutral', confidence: 0.9, reason: '' };
  });

const opts = (extra = {}) => ({
  from: '2026-12-12',
  to: TODAY,
  brandId: null,
  dryRun: false,
  maxCalls: DEFAULT_MAX_CALLS,
  ...extra,
});

async function reanalyse({ store, analyze = stubModel(), progress = memoryProgress(), ...extra }) {
  const lines = [];
  const result = await run(opts(extra), {
    store,
    analyze,
    progress,
    log: (line) => lines.push(line),
    now: () => NOW,
  });
  return { result, lines, analyze, progress };
}

describe('run', () => {
  it('writes each new verdict with the sentiment bonus swapped, then refreshes the days', async () => {
    const { store, rows, calls } = fakeStore({
      answers: [
        answer('a1', '2026-12-12', 'Acme is great'),
        answer('a2', '2026-12-12', 'Acme is bad'),
        answer('a3', '2026-12-13', 'Acme is listed'),
        // Not the answers the outage saved: no mention, or not neutral.
        answer('a4', '2026-12-12', 'great but unnamed', { mention_count: 0 }),
        answer('a5', '2026-12-12', 'great', { sentiment: 'positive', visibility_score: 58 }),
      ],
    });

    const { result, lines, analyze } = await reanalyse({ store });

    expect(analyze).toHaveBeenCalledTimes(3);
    // The brand as tracking analyses it: its name, domains and other names.
    expect(analyze).toHaveBeenCalledWith('Acme is great', {
      brandName: 'Acme',
      domains: ['acme.com'],
      aliases: [],
    });
    // 50 held the neutral bonus (7): positive's is 15, negative's 0.
    expect(calls.writes).toEqual([
      ['a1', 'positive', 58],
      ['a2', 'negative', 43],
    ]);
    expect(rows.get('a3').sentiment).toBe('neutral');
    expect(calls.refresh).toEqual([['b1', '2026-12-12', '2026-12-12']]);
    expect(result).toMatchObject({
      checked: 3,
      positive: 1,
      negative: 1,
      unchanged: 1,
      failed: 0,
      stopped: null,
    });
    expect(lines).toContain(
      'Answers checked: 3 — changed: 2 (to positive 1, to negative 1), ' +
        'unchanged (still neutral): 1, failed (left as they are): 0',
    );
    expect(lines.at(-1)).toBe('Done.');
  });

  it('leaves an answer whose analysis fails untouched, counts it, and keeps its day open', async () => {
    const { store, rows, calls } = fakeStore({
      answers: [
        answer('a1', '2026-12-12', 'Acme is great'),
        answer('a2', '2026-12-12', 'fail'),
        answer('a3', '2026-12-13', 'Acme is listed'),
      ],
    });
    const progress = memoryProgress();

    const { result, lines } = await reanalyse({ store, progress });

    expect(result).toMatchObject({ checked: 3, positive: 1, unchanged: 1, failed: 1 });
    expect(rows.get('a2')).toMatchObject({ sentiment: 'neutral', visibility_score: 50 });
    expect(calls.writes).toEqual([['a1', 'positive', 58]]);
    // 12-12 has a failure to retry; 12-13 is finished; today never is.
    expect(progress.state.brands.b1.done).toEqual(['2026-12-13']);
    expect(lines.at(-1)).toBe('1 answer(s) failed: run again to retry them.');
  });

  it('stops, writing nothing, when the first answers all fail', async () => {
    const answers = Array.from({ length: 12 }, (_, i) => answer(`a${i}`, '2026-12-12', 'fail'));
    const { store, calls } = fakeStore({ answers });

    const { result, lines, analyze, progress } = await reanalyse({ store });

    expect(FIRST_FAILS).toBeLessThanOrEqual(CONCURRENCY);
    expect(analyze).toHaveBeenCalledTimes(CONCURRENCY);
    expect(calls.writes).toEqual([]);
    expect(calls.refresh).toEqual([]);
    expect(progress.state.brands.b1.done).toEqual([]);
    expect(result).toMatchObject({ stopped: 'failing', failed: CONCURRENCY });
    expect(lines.at(-1)).toBe(
      'STOPPED: the first 5 analyses all failed, so the sentiment models still fail ' +
        '(last error: 401 No auth credentials found). Failed answers were left as they are. ' +
        'Check DECIDER_PROVIDER, SENTIMENT_MODEL and their keys, then run again.',
    );
  });

  it('says the models still fail when a small cap is all it ran and every call failed', async () => {
    const answers = Array.from({ length: 5 }, (_, i) => answer(`a${i}`, '2026-12-12', 'fail'));
    const { store } = fakeStore({ answers });

    const { result } = await reanalyse({ store, maxCalls: 2 });

    expect(result).toMatchObject({ stopped: 'failing', checked: 2 });
  });

  it('stops when the models start failing again mid-run, and refreshes what it wrote', async () => {
    const answers = [
      answer('ok', '2026-12-12', 'great'),
      ...Array.from({ length: 60 }, (_, i) => answer(`f${i}`, '2026-12-12', 'fail')),
    ];
    const { store, calls } = fakeStore({ answers });

    const { result } = await reanalyse({ store });

    expect(result.stopped).toBe('failing');
    expect(result.checked).toBeLessThan(answers.length);
    expect(calls.writes).toEqual([['ok', 'positive', 58]]);
    expect(calls.refresh).toEqual([['b1', '2026-12-12', '2026-12-12']]);
  });

  it('only counts on a dry run: no model call, no write, no refresh, no progress', async () => {
    const { store, calls } = fakeStore({
      answers: [
        answer('a1', '2026-12-12', 'great'),
        answer('a2', '2026-12-13', 'bad'),
        answer('a3', '2026-12-13', 'meh'),
      ],
    });

    const { result, lines, analyze, progress } = await reanalyse({ store, dryRun: true });

    expect(analyze).not.toHaveBeenCalled();
    expect(calls.writes).toEqual([]);
    expect(calls.refresh).toEqual([]);
    expect(progress.saves).toBe(0);
    expect(result.toCheck).toBe(3);
    expect(lines).toContain('  b1 (Acme): 3 to analyse (2026-12-12 1, 2026-12-13 2)');
    expect(lines.at(-1)).toBe(
      'Dry run: 3 answer(s) to analyse across 1 brand(s); 0 corrected by a person (skipped); ' +
        '0 brand-day(s) already finished. Nothing analysed or written.',
    );
  });

  it('skips the brand-days it finished when run again, and the answers that stayed neutral', async () => {
    const { store, calls } = fakeStore({
      answers: [
        answer('a1', '2026-12-12', 'great'),
        answer('a2', '2026-12-12', 'meh'),
        answer('a3', TODAY, 'meh'),
      ],
    });
    const progress = memoryProgress();
    await reanalyse({ store, progress });
    expect(progress.state.brands.b1.done).toEqual(['2026-12-12', '2026-12-13']);
    calls.days.length = 0;

    const again = await reanalyse({ store, progress });

    expect(calls.days).toEqual([TODAY]);
    expect(again.analyze).not.toHaveBeenCalled();
    expect(again.result).toMatchObject({ checked: 0, daysSkipped: 2 });
    // Today's neutral answer was analysed once; a new one today would be.
    expect(progress.state.brands.b1.neutral[TODAY]).toEqual(['a3']);
  });

  it('goes on from the cap when run again', async () => {
    const answers = Array.from({ length: 5 }, (_, i) => answer(`a${i}`, '2026-12-12', 'great'));
    const { store, calls } = fakeStore({ answers });
    const progress = memoryProgress();

    const first = await reanalyse({ store, progress, maxCalls: 3 });
    expect(first.result).toMatchObject({ stopped: 'cap', positive: 3 });
    expect(first.lines.at(-1)).toContain('Stopped at the cap of 3 answers. Run again');
    expect(calls.refresh).toEqual([['b1', '2026-12-12', '2026-12-12']]);
    expect(progress.state.brands.b1.done).toEqual([]);

    const second = await reanalyse({ store, progress, maxCalls: 3 });
    expect(second.analyze).toHaveBeenCalledTimes(2);
    expect(second.result).toMatchObject({ stopped: null, positive: 2 });
    expect(progress.state.brands.b1.done).toContain('2026-12-12');
  });

  it('skips demo brands and answers a person corrected', async () => {
    const { store, calls } = fakeStore({
      brands: [
        { id: 'demo', name: 'Demo', is_demo: true },
        { id: 'b1', name: 'Acme', is_demo: false },
      ],
      answers: [
        answer('d1', '2026-12-12', 'great', { brand_id: 'demo' }),
        answer('a1', '2026-12-12', 'great', { corrected: true }),
        answer('a2', '2026-12-12', 'bad'),
      ],
    });

    const { result, analyze } = await reanalyse({ store });

    expect(analyze).toHaveBeenCalledTimes(1);
    expect(calls.writes).toEqual([['a2', 'negative', 43]]);
    expect(result.corrected).toBe(1);
  });

  it('skips a brand whose sentiment staff turned off (00622)', async () => {
    const { store, calls } = fakeStore({
      brands: [
        { id: 'off', name: 'Off', is_demo: false, sentiment_enabled: false },
        { id: 'b1', name: 'Acme', is_demo: false, sentiment_enabled: true },
      ],
      answers: [
        answer('o1', '2026-12-12', 'great', { brand_id: 'off' }),
        answer('a1', '2026-12-12', 'bad'),
      ],
    });

    const { analyze } = await reanalyse({ store });

    expect(analyze).toHaveBeenCalledTimes(1);
    expect(calls.writes).toEqual([['a1', 'negative', 43]]);
  });

  it('keeps a day open while its rollups did not refresh, and refreshes it when run again', async () => {
    let refreshed = false;
    const { store, calls } = fakeStore({
      answers: [answer('a1', '2026-12-12', 'great')],
      refresh: () => ({ insights: refreshed, citations: true, mentions: true }),
    });
    const progress = memoryProgress();

    const first = await reanalyse({ store, progress });
    expect(first.result.refreshFailed).toBe(1);
    expect(progress.state.brands.b1.done).not.toContain('2026-12-12');
    expect(progress.state.brands.b1.unrefreshed).toEqual(['2026-12-12']);

    refreshed = true;
    await reanalyse({ store, progress });
    expect(calls.refresh).toEqual([
      ['b1', '2026-12-12', '2026-12-12'],
      ['b1', '2026-12-12', '2026-12-12'],
    ]);
    expect(progress.state.brands.b1.done).toContain('2026-12-12');
    expect(progress.state.brands.b1.unrefreshed).toEqual([]);
  });

  it('hands the saver the totals so far, after each batch and each brand', async () => {
    const { store } = fakeStore({
      answers: [
        answer('a1', '2026-12-12', 'Acme is listed'),
        answer('a2', '2026-12-13', 'Acme is great'),
      ],
    });
    const progress = memoryProgress();

    await reanalyse({ store, progress });

    // A batch a day, then the brand's end: the staff page's progress.
    expect(progress.calls).toEqual([
      expect.objectContaining({ checked: 1, unchanged: 1 }),
      expect.objectContaining({ checked: 2, positive: 1 }),
      expect.objectContaining({ checked: 2, positive: 1 }),
    ]);
  });
});

describe('dayRange', () => {
  it('lists every UTC day, across a month end', () => {
    expect(dayRange('2026-11-30', '2026-12-02')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });
});

describe('isUtcDay', () => {
  it('takes a real day written YYYY-MM-DD, and nothing else', () => {
    expect(isUtcDay('2026-12-12')).toBe(true);
    expect(isUtcDay('2028-02-29')).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-01', '12/12/2026', '', null, 20261212]) {
      expect(isUtcDay(bad)).toBe(false);
    }
  });
});

/** A service client that records each query's calls and answers `answer(table, calls)`. */
function recordingDb(answer) {
  const queries = [];
  return {
    queries,
    from(table) {
      const calls = [];
      queries.push({ table, calls });
      const chain = new Proxy(
        {},
        {
          get(_target, name) {
            if (name === 'then') {
              return (resolve, reject) =>
                Promise.resolve(answer(table, calls)).then(resolve, reject);
            }
            return (...args) => {
              calls.push([name, ...args]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  };
}

describe('supabaseStore', () => {
  const deps = { readBrandAliases: vi.fn(async () => ['Acme Co']), refreshBrandDays: vi.fn() };

  it('writes a verdict only while the answer is still neutral, and says whether it did', async () => {
    let data = [{ id: 'a1' }];
    const db = recordingDb(() => ({ data, error: null }));
    const store = supabaseStore(db, deps);

    expect(await store.write('a1', 'positive', 58)).toBe(true);
    expect(db.queries[0]).toEqual({
      table: 'prompt_results',
      calls: [
        ['update', { sentiment: 'positive', visibility_score: 58 }],
        ['eq', 'id', 'a1'],
        ['eq', 'sentiment', 'neutral'],
        ['select', 'id'],
      ],
    });
    data = [];
    expect(await store.write('a1', 'negative', 43)).toBe(false);
  });

  it('counts only the neutral answers naming the brand, in the days asked', async () => {
    const db = recordingDb(() => ({ count: 7, error: null }));

    expect(await supabaseStore(db, deps).countCandidates('b1', '2026-12-12', '2026-12-14')).toBe(7);
    expect(db.queries[0].calls).toEqual([
      ['select', 'id', { count: 'exact', head: true }],
      ['eq', 'brand_id', 'b1'],
      ['eq', 'sentiment', 'neutral'],
      ['gt', 'mention_count', 0],
      ['gte', 'created_at', '2026-12-12T00:00:00Z'],
      ['lt', 'created_at', '2026-12-14T00:00:00Z'],
    ]);
  });

  it('reads the brand as tracking does: its name, domains and other names', async () => {
    const db = recordingDb(() => ({ data: [{ domain: 'acme.com' }], error: null }));

    expect(await supabaseStore(db, deps).brandInfo({ id: 'b1', name: 'Acme' })).toEqual({
      brandName: 'Acme',
      domains: ['acme.com'],
      aliases: ['Acme Co'],
    });
    expect(deps.readBrandAliases).toHaveBeenCalledWith('b1');
  });

  it('throws a database error with a code, rather than reading it as no rows', async () => {
    const db = recordingDb(() => ({ data: null, error: { code: '42501', message: 'denied' } }));

    await expect(supabaseStore(db, deps).candidateIds('b1', '2026-12-12')).rejects.toThrow(
      'denied',
    );
  });
});
