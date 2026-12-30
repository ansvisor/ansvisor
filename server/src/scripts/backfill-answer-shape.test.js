import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { dayNeedsFilling, fillDay, parseArgs, shapeUpdate } =
  await import('./backfill-answer-shape.js');

const brandInfo = { brandName: 'Acme', domains: [], aliases: [] };
const competitors = [{ id: 'c1', name: 'Rival', domain: '' }];
const context = { brandInfo, competitors };
const words = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' ');
const answer = (over = {}) => ({
  id: 'r1',
  created_at: '2026-12-01T03:00:00Z',
  response: `Acme ${words} Rival`,
  citations: [],
  sentiment: 'positive',
  mention_count: 1,
  mention_place: null,
  mention_forms: null,
  language_mismatch: null,
  prompts: { text: 'What is the best office coffee?' },
  competitor_mentions: [{ competitor_id: 'c1', name: 'Rival', mention_count: 1 }],
  ...over,
});

/** A fake client: `rows` answer prompt_results, `probe` the rollups. */
function fakeDb({ rows = [], probe = () => [] } = {}) {
  const updates = [];
  const rpc = vi.fn(async () => ({ error: null }));
  const from = (table) => {
    const q = { after: null, patch: null, id: null, max: Infinity };
    const chain = {
      select: () => chain,
      gte: () => chain,
      lt: () => chain,
      or: () => chain,
      order: () => chain,
      eq: (c, v) => ((q.id = c === 'id' ? v : q.id), chain),
      gt: (c, v) => ((q.after = c === 'id' ? v : q.after), chain),
      limit: (n) => ((q.max = n), chain),
      update: (patch) => ((q.patch = patch), chain),
      then: (resolve) => {
        if (q.patch) {
          updates.push([q.id, q.patch]);
          return resolve({ error: null });
        }
        const all = table === 'prompt_results' ? rows : probe(table);
        const data = all.filter((r) => !q.after || r.id > q.after).slice(0, q.max);
        return resolve({ data, error: null });
      },
    };
    return chain;
  };
  return { from, rpc, updates };
}

describe('backfill-answer-shape', () => {
  it('reads its flags', () => {
    expect(parseArgs([])).toEqual({ dryRun: false, brand: null, days: null });
    expect(parseArgs(['--dry-run', '--brand', 'b1', '--days', '60'])).toEqual({
      dryRun: true,
      brand: 'b1',
      days: 60,
    });
    expect(() => parseArgs(['--days', 'week'])).toThrow();
    expect(() => parseArgs(['--brand'])).toThrow();
    expect(() => parseArgs(['--brand', '--dry-run'])).toThrow();
  });

  it('writes only the language, places and forms, yours and each competitor’s', () => {
    expect(shapeUpdate(answer(), brandInfo, competitors)).toEqual({
      answer_language: null,
      language_mismatch: false,
      mention_place: 'beginning',
      mention_forms: ['text'],
      competitor_mentions: [
        {
          competitor_id: 'c1',
          name: 'Rival',
          mention_count: 1,
          mention_place: 'end',
          mention_forms: ['text'],
        },
      ],
    });
  });

  it('has nothing to write once written, or when nobody is named', () => {
    const next = shapeUpdate(answer(), brandInfo, competitors);
    expect(shapeUpdate({ ...answer(), ...next }, brandInfo, competitors)).toBeNull();
    const nobody = answer({ mention_count: 0, competitor_mentions: [], language_mismatch: false });
    expect(shapeUpdate(nobody, brandInfo, competitors)).toBeNull();
  });

  it('marks an answer in another language than its prompt, naming you or not', () => {
    const response =
      'Evde taze kahve içmek istiyorsanız bakmaya değer üç hizmet var. İlki küçük ofisler için en iyi seçenek, çünkü istediğiniz zaman ara verebilirsiniz ve fiyatı uygun. İkincisinde daha çok çeşit var ama kargo daha uzun sürüyor.';
    const row = answer({ response, mention_count: 0, competitor_mentions: [] });
    expect(shapeUpdate(row, brandInfo, [])).toEqual({
      answer_language: 'tr',
      language_mismatch: true,
    });
    // A prompt that is gone: read, and not marked.
    expect(shapeUpdate({ ...row, prompts: null }, brandInfo, [])).toEqual({
      answer_language: 'tr',
      language_mismatch: false,
    });
  });

  it('fills the forms of an answer whose place was read before them', () => {
    const next = shapeUpdate(answer({ mention_place: 'end' }), brandInfo, []);
    expect(next.mention_forms).toEqual(['text']);
  });

  it('marks a name today’s rule no longer finds, so the day can finish', () => {
    const row = answer({ response: words });
    const next = shapeUpdate(row, brandInfo, []);
    expect(next.mention_place).toBe('unknown');
    expect(next.mention_forms).toEqual(['unknown']);
    expect(next.competitor_mentions[0].mention_place).toBe('unknown');
  });

  it('pages through a day, then refreshes its rollups', async () => {
    const rows = Array.from({ length: 201 }, (_, i) =>
      answer({ id: `r${String(i).padStart(3, '0')}` }),
    );
    const db = fakeDb({ rows });
    const totals = { written: 0, samples: [] };
    await fillDay(db, 'b1', '2026-12-01', context, { dryRun: false, pauseMs: 0 }, totals);
    expect(totals.written).toBe(201);
    expect(new Set(db.updates.map(([id]) => id)).size).toBe(201);
    expect(db.rpc).toHaveBeenCalledWith('refresh_mentions_daily', {
      p_brand_id: 'b1',
      p_day_from: '2026-12-01',
      p_day_to: '2026-12-01',
    });
  });

  it('writes and refreshes nothing on a dry run', async () => {
    const db = fakeDb({ rows: [answer()] });
    const totals = { written: 0, samples: [] };
    await fillDay(db, 'b1', '2026-12-01', context, { dryRun: true, pauseMs: 0 }, totals);
    expect(totals).toEqual({ written: 1, samples: ['r1: beginning, text'] });
    expect(db.updates).toEqual([]);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('asks the rollups whether a day has anything left', async () => {
    const db = { rpc: vi.fn(async () => ({ data: false, error: null })) };
    expect(await dayNeedsFilling(db, 'b1', '2026-12-01')).toBe(false);
    expect(db.rpc).toHaveBeenCalledWith('answer_shape_unread', {
      p_brand_id: 'b1',
      p_day: '2026-12-01',
    });
    db.rpc.mockResolvedValue({ data: true, error: null });
    expect(await dayNeedsFilling(db, 'b1', '2026-12-01')).toBe(true);
    db.rpc.mockResolvedValue({ data: null, error: { code: '42883', message: 'no function' } });
    await expect(dayNeedsFilling(db, 'b1', '2026-12-01')).rejects.toThrow('no function');
  });
});
