import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CONCURRENCY,
  DEFAULT_MAX_CALLS,
  FIRST_FAILS,
  dayRange,
  exitCodeOf,
  fileProgress,
  parseArgs,
  run,
} from './reanalyze-sentiment.js';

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
    save: async (state) => {
      progress.saves++;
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

describe('reanalyze-sentiment', () => {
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
    expect(exitCodeOf(result)).toBe(0);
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
    expect(exitCodeOf(result)).toBe(1);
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
    expect(first.lines.at(-1)).toContain('Stopped at --max-calls 3. Run the same command again');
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
});

describe('parseArgs', () => {
  it('needs --from, and runs through today by default with the default cap', () => {
    expect(() => parseArgs([], TODAY)).toThrow('--from is required');
    expect(parseArgs(['--from', '2026-12-12'], TODAY)).toMatchObject({
      from: '2026-12-12',
      to: TODAY,
      brandId: null,
      dryRun: false,
      maxCalls: DEFAULT_MAX_CALLS,
    });
  });

  it('reads every option, in both spellings', () => {
    expect(
      parseArgs(
        ['--from=2026-12-12', '--to', '2026-12-13', '--brand', 'b1', '--dry-run', '--max-calls=20'],
        TODAY,
      ),
    ).toMatchObject({
      from: '2026-12-12',
      to: '2026-12-13',
      brandId: 'b1',
      dryRun: true,
      maxCalls: 20,
    });
  });

  it('refuses a bad day, a range backwards, a bad cap and an unknown option', () => {
    expect(() => parseArgs(['--from', '2026-02-30'], TODAY)).toThrow("--from isn't a day");
    expect(() => parseArgs(['--from', '2026-13-01'], TODAY)).toThrow("--from isn't a day");
    expect(() => parseArgs(['--from', '2026-12-14', '--to', '2026-12-12'], TODAY)).toThrow(
      'is after --to',
    );
    expect(() => parseArgs(['--from', '2026-12-12', '--max-calls', '0'], TODAY)).toThrow(
      '--max-calls',
    );
    expect(() => parseArgs(['--from', '2026-12-12', '--force'], TODAY)).toThrow(
      'Unknown option: --force',
    );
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

describe('fileProgress', () => {
  it('starts empty without a file, and reads back what it saved', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reanalyze-sentiment-'));
    try {
      const path = join(dir, 'progress.json');
      const progress = fileProgress(path);
      expect(await progress.load()).toEqual({ brands: {} });
      await progress.save({ brands: { b1: { done: ['2026-12-12'] } } });
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
        brands: { b1: { done: ['2026-12-12'] } },
      });
      expect(await progress.load()).toEqual({ brands: { b1: { done: ['2026-12-12'] } } });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
