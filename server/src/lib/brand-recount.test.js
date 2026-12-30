import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A brand's answers counted again after its names change (00575): a day of
 * answers at a time, only changed rows written, then the rollups of the days
 * that changed refreshed and the web's cache dropped.
 */

const db = vi.hoisted(() => ({ brand: null, answers: [], reads: [], writes: [], fail: null }));

vi.mock('../config/supabase.js', () => {
  const builder = (table) => {
    const q = { table, filters: {}, range: null, update: null };
    const answer = () => {
      if (table === 'brands') return { data: db.brand, error: null };
      if (table === 'brand_domains') return { data: [{ domain: 'acme.com' }], error: null };
      if (table === 'competitors') return { data: [], error: null };
      if (table !== 'prompt_results') return { data: null, error: null };
      if (q.update) {
        db.writes.push({ id: q.filters.id, brandId: q.filters.brand_id, ...q.update });
        return { error: null };
      }
      db.reads.push({ from: q.filters.gte, to: q.filters.lt, range: q.range });
      if (db.fail && q.filters.gte.startsWith(db.fail)) {
        return { data: null, error: { message: 'timeout' } };
      }
      const rows = db.answers
        .filter((r) => r.created_at >= q.filters.gte && r.created_at < q.filters.lt)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { data: rows.slice(q.range[0], q.range[1] + 1), error: null };
    };
    const chain = {
      select: () => chain,
      update: (values) => {
        q.update = values;
        return chain;
      },
      eq: (column, value) => {
        q.filters[column] = value;
        return chain;
      },
      gte: (_c, value) => {
        q.filters.gte = value;
        return chain;
      },
      lt: (_c, value) => {
        q.filters.lt = value;
        return chain;
      },
      not: () => chain,
      order: () => chain,
      range: (from, to) => {
        q.range = [from, to];
        return chain;
      },
      maybeSingle: async () => answer(),
      then: (resolve, reject) => Promise.resolve(answer()).then(resolve, reject),
    };
    return chain;
  };
  return { default: { from: (table) => builder(table) } };
});

const refreshInsightsDaily = vi.fn();
const refreshCitationsDaily = vi.fn();
const refreshMentionsDaily = vi.fn();
const refreshPerceptionSnapshots = vi.fn();
const refreshLostSnapshot = vi.fn();
const requestVisibilityCacheDrop = vi.fn();
const analyzeSentimentAI = vi.fn();
const noteSentimentResult = vi.fn();
vi.mock('./sentiment.js', () => ({ analyzeSentimentAI: (...a) => analyzeSentimentAI(...a) }));
vi.mock('./sentiment-failures.js', () => ({
  noteSentimentResult: (...a) => noteSentimentResult(...a),
}));
vi.mock('./brand-aliases-read.js', () => ({ readBrandAliases: async () => db.aliases ?? [] }));
vi.mock('./competitor-aliases.js', async () => ({
  readMergedCompetitors: async () => [],
  withMergedNames: (await import('./merged-names.js')).withMergedNames,
}));
vi.mock('./insights-rollups.js', async (importOriginal) => ({
  utcDay: (await importOriginal()).utcDay,
  refreshInsightsDaily: (...a) => refreshInsightsDaily(...a),
}));
vi.mock('./citations-rollups.js', async (importOriginal) => ({
  ...(await importOriginal()),
  refreshCitationsDaily: (...a) => refreshCitationsDaily(...a),
}));
vi.mock('./mentions-rollups.js', () => ({
  refreshMentionsDaily: (...a) => refreshMentionsDaily(...a),
  refreshPerceptionSnapshots: (...a) => refreshPerceptionSnapshots(...a),
}));
vi.mock('./lost-snapshot.js', () => ({
  refreshLostSnapshot: (...a) => refreshLostSnapshot(...a),
}));
vi.mock('./visibility-prewarm.js', () => ({
  requestVisibilityCacheDrop: (...a) => requestVisibilityCacheDrop(...a),
}));

const {
  RECOUNT_ANALYSES,
  RECOUNT_PAGE,
  recountBrand,
  recountRange,
  resetBrandRecounts,
  startBrandRecount,
} = await import('./brand-recount.js');

/** A stored answer, counted when the brand was named otherwise. */
const answer = (id, createdAt, text, mentionCount = 0) => ({
  id,
  created_at: createdAt,
  response: text,
  citations: [],
  sentiment: 'neutral',
  mention_count: mentionCount,
  visibility_score: 0,
  mention_position: null,
  mentioned_entity_count: 0,
  competitor_mentions: [],
});

beforeEach(() => {
  db.brand = { name: 'Lacoste (Eren)' };
  db.aliases = [];
  db.answers = [];
  db.reads = [];
  db.writes = [];
  db.fail = null;
  for (const fn of [
    refreshInsightsDaily,
    refreshCitationsDaily,
    refreshMentionsDaily,
    refreshPerceptionSnapshots,
    refreshLostSnapshot,
  ]) {
    fn.mockReset().mockResolvedValue(true);
  }
  requestVisibilityCacheDrop.mockReset().mockResolvedValue(undefined);
  analyzeSentimentAI.mockReset().mockResolvedValue({ sentiment: 'neutral' });
  noteSentimentResult.mockReset();
  resetBrandRecounts();
});

describe('recountRange', () => {
  it('is the last 90 UTC days, today included', () => {
    expect(recountRange('2026-12-01')).toEqual(['2026-09-03', '2026-12-01']);
    expect(recountRange('2026-12-01', 3)).toEqual(['2026-11-29', '2026-12-01']);
  });
});

describe('recountBrand', () => {
  it('reads a day of answers at a time and writes only the rows whose counts change', async () => {
    db.answers = [
      answer('a1', '2026-11-29T10:00:00Z', 'Lacoste makes the best polos.'),
      answer('a2', '2026-11-29T11:00:00Z', 'Nothing about polos here.'),
      answer('a3', '2026-12-01T09:00:00Z', 'Lacoste, then others.'),
    ];

    const result = await recountBrand('b1', { today: '2026-12-01', days: 3, pauseMs: 0 });

    expect(db.reads.map((r) => r.from)).toEqual([
      '2026-12-01T00:00:00Z',
      '2026-11-30T00:00:00Z',
      '2026-11-29T00:00:00Z',
    ]);
    expect(db.reads.every((r) => r.range[0] === 0 && r.range[1] === RECOUNT_PAGE - 1)).toBe(true);
    expect(db.writes.map((w) => [w.id, w.brandId, w.mention_count, w.mention_position])).toEqual([
      ['a3', 'b1', 1, 1],
      ['a1', 'b1', 1, 1],
    ]);
    expect(result).toEqual({
      written: 2,
      dayFrom: '2026-11-29',
      dayTo: '2026-12-01',
      refreshed: true,
    });
    // The days that changed, every rollup the Visibility pages read, then the cache.
    expect(refreshInsightsDaily).toHaveBeenCalledWith('b1', '2026-11-29', '2026-12-01');
    expect(refreshCitationsDaily).toHaveBeenCalledWith('b1', '2026-11-29', '2026-12-01');
    expect(refreshMentionsDaily).toHaveBeenCalledWith('b1', '2026-11-29', '2026-12-01');
    expect(refreshPerceptionSnapshots).toHaveBeenCalledWith('b1');
    expect(refreshLostSnapshot).toHaveBeenCalledWith('b1');
    expect(requestVisibilityCacheDrop).toHaveBeenCalledWith('b1');
  });

  it('counts the other names too, and writes nothing when run again', async () => {
    db.brand = { name: 'Eren Giyim A.Ş.' };
    db.aliases = ['Lacoste'];
    db.answers = [answer('a1', '2026-12-01T10:00:00Z', 'Lacoste makes the best polos.')];

    await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    expect(db.writes).toHaveLength(1);

    db.answers = [{ ...db.answers[0], ...db.writes[0] }];
    db.writes = [];
    refreshInsightsDaily.mockClear();
    const again = await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    expect(again).toMatchObject({ written: 0, refreshed: null });
    expect(db.writes).toEqual([]);
    expect(refreshInsightsDaily).not.toHaveBeenCalled();
  });

  it('pages through a busy day', async () => {
    db.answers = Array.from({ length: RECOUNT_PAGE + 5 }, (_, i) =>
      answer(`a${String(i).padStart(4, '0')}`, '2026-12-01T10:00:00Z', 'Lacoste.'),
    );
    const result = await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    expect(db.reads.map((r) => r.range)).toEqual([
      [0, RECOUNT_PAGE - 1],
      [RECOUNT_PAGE, 2 * RECOUNT_PAGE - 1],
    ]);
    expect(result.written).toBe(RECOUNT_PAGE + 5);
  });

  it('leaves the thread to other requests after every answer', async () => {
    db.answers = Array.from({ length: 20 }, (_, i) =>
      answer(`a${String(i).padStart(4, '0')}`, '2026-12-01T10:00:00Z', 'Lacoste.'),
    );
    let turns = 0;
    const timer = setInterval(() => (turns += 1), 0);
    await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    clearInterval(timer);
    expect(turns).toBeGreaterThanOrEqual(15);
  });

  it('refreshes 90 days a couple of weeks per call', async () => {
    db.answers = [
      answer('a1', '2026-09-03T10:00:00Z', 'Lacoste.'),
      answer('a2', '2026-12-01T10:00:00Z', 'Lacoste.'),
    ];
    await recountBrand('b1', { today: '2026-12-01', pauseMs: 0 });
    expect(db.reads).toHaveLength(90);
    const calls = refreshInsightsDaily.mock.calls.map(([, from, to]) => [from, to]);
    expect(calls[0]).toEqual(['2026-09-03', '2026-09-16']);
    expect(calls.at(-1)[1]).toBe('2026-12-01');
    expect(calls).toHaveLength(7);
  });

  it('still refreshes the days it wrote when another day fails, and says it failed', async () => {
    db.answers = [answer('a1', '2026-12-01T10:00:00Z', 'Lacoste.')];
    db.fail = '2026-11-30';
    const result = await recountBrand('b1', { today: '2026-12-01', days: 2, pauseMs: 0 });
    expect(result).toBeNull();
    expect(db.writes).toHaveLength(1);
    expect(refreshInsightsDaily).toHaveBeenCalledWith('b1', '2026-12-01', '2026-12-01');
  });

  it('reads the sentiment of the answers that name the brand only now', async () => {
    db.answers = [
      answer('new', '2026-12-01T10:00:00Z', 'Lacoste makes the best polos.'),
      answer('old', '2026-12-01T11:00:00Z', 'Lacoste, Lacoste.', 1),
      answer('none', '2026-12-01T12:00:00Z', 'Nothing here.'),
    ];
    await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    const neutral = db.writes.find((w) => w.id === 'new').visibility_score;
    expect(analyzeSentimentAI.mock.calls.map(([text]) => text)).toEqual([
      'Lacoste makes the best polos.',
    ]);

    db.writes = [];
    analyzeSentimentAI.mockResolvedValue({ sentiment: 'positive' });
    await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    const written = db.writes.find((w) => w.id === 'new');
    expect(written).toMatchObject({ sentiment: 'positive', visibility_score: neutral + 8 });
    expect(db.writes.find((w) => w.id === 'old')?.sentiment).toBeUndefined();
  });

  it('keeps an answer neutral when its analysis fails, and stops asking after a few', async () => {
    analyzeSentimentAI.mockResolvedValue({ sentiment: 'neutral', failed: true, error: 'x' });
    db.answers = Array.from({ length: 30 }, (_, i) =>
      answer(`a${String(i).padStart(4, '0')}`, '2026-12-01T10:00:00Z', 'Lacoste.'),
    );
    await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    expect(analyzeSentimentAI).toHaveBeenCalledTimes(5);
    expect(noteSentimentResult).toHaveBeenCalledTimes(5);
    expect(db.writes).toHaveLength(30);
    expect(db.writes.every((w) => w.sentiment === undefined)).toBe(true);
  });

  it('reads the newest answers first, up to a cap', async () => {
    db.answers = [
      ...Array.from({ length: RECOUNT_ANALYSES }, (_, i) =>
        answer(`b${String(i).padStart(4, '0')}`, '2026-12-01T10:00:00Z', 'Lacoste today.'),
      ),
      answer('a1', '2026-11-30T10:00:00Z', 'Lacoste yesterday.'),
    ];
    await recountBrand('b1', { today: '2026-12-01', days: 2, pauseMs: 0 });
    expect(analyzeSentimentAI).toHaveBeenCalledTimes(RECOUNT_ANALYSES);
    expect(analyzeSentimentAI.mock.calls.every(([text]) => text === 'Lacoste today.')).toBe(true);
    expect(db.writes).toHaveLength(RECOUNT_ANALYSES + 1);
  });

  it('asks no model for a demo brand or one whose sentiment is off', async () => {
    db.answers = [answer('a1', '2026-12-01T10:00:00Z', 'Lacoste.')];
    for (const off of [{ is_demo: true }, { sentiment_enabled: false }]) {
      db.brand = { name: 'Lacoste', ...off };
      await recountBrand('b1', { today: '2026-12-01', days: 1, pauseMs: 0 });
    }
    expect(db.writes).toHaveLength(2);
    expect(analyzeSentimentAI).not.toHaveBeenCalled();
  });

  it('does nothing for a brand that is gone', async () => {
    db.brand = null;
    expect(await recountBrand('b1', { today: '2026-12-01', days: 1 })).toBeNull();
    expect(db.reads).toEqual([]);
  });
});

describe('startBrandRecount', () => {
  it('runs one at a time per brand, once more for a save made meanwhile', async () => {
    db.answers = [answer('a1', '2026-12-01T10:00:00Z', 'Lacoste.')];
    const options = { today: '2026-12-01', days: 1, pauseMs: 0 };

    const first = startBrandRecount('b1', options);
    const second = startBrandRecount('b1', options);
    const third = startBrandRecount('b1', options);
    expect(first.started).toBe(true);
    expect(second.started).toBe(false);
    expect(third.started).toBe(false);

    await first.done;
    // The running one, then one more for the two asked meanwhile.
    expect(db.reads).toHaveLength(2);
    expect(startBrandRecount('b1', options).started).toBe(true);
  });
});
