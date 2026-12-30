import { describe, expect, it } from 'vitest';
import { dataHealthArgs, parseDataHealth, parseRepeatGaps, receivedPercent } from './data-health';

const NOW = new Date('2026-11-28T10:00:00Z');
const base = { datePreset: '7d' as const, dateFrom: '', dateTo: '', region: '', topic: '' };

describe('dataHealthArgs', () => {
  it('reads a whole-day preset as its UTC days, with no filters', () => {
    expect(dataHealthArgs(base, NOW)).toEqual({
      dayFrom: '2026-11-22',
      dayTo: '2026-11-28',
      region: undefined,
      topicId: undefined,
    });
  });

  it('passes the funnel stage on, when there is one', () => {
    expect(dataHealthArgs({ ...base, stage: 'choose' }, NOW)).toMatchObject({ stage: 'choose' });
    expect(dataHealthArgs({ ...base, stage: '' }, NOW)).not.toHaveProperty('stage');
    expect(
      dataHealthArgs({ ...base, datePreset: '24h', stage: 'learn' }, NOW, {
        runDays: { dayFrom: '2026-11-28', dayTo: '2026-11-28' },
        lastRunAt: '2026-11-28T03:19:38Z',
      }),
    ).toMatchObject({ stage: 'learn', completeTo: '2026-11-28' });
  });

  // Owner (30 Nov 2026): 233 prompts read as 474 expected answers, two days' worth.
  it('reads 24h as the last finished run: its days, all due, from the prompts there were then', () => {
    expect(
      dataHealthArgs({ ...base, datePreset: '24h' }, NOW, {
        runDays: { dayFrom: '2026-11-28', dayTo: '2026-11-28' },
        lastRunAt: '2026-11-28T03:19:38Z',
      }),
    ).toEqual({
      dayFrom: '2026-11-28',
      dayTo: '2026-11-28',
      completeTo: '2026-11-28',
      askedBefore: '2026-11-28T03:19:38Z',
      region: undefined,
      topicId: undefined,
    });
    // Only on the 24-hour view: a whole-day preset keeps its days.
    expect(
      dataHealthArgs(base, NOW, {
        runDays: { dayFrom: '2026-11-28', dayTo: '2026-11-28' },
        lastRunAt: '2026-11-28T03:19:38Z',
      }),
    ).not.toHaveProperty('completeTo');
  });

  it('counts the prompts tracked after the run once their answers are in', () => {
    const run = {
      runDays: { dayFrom: '2026-11-28', dayTo: '2026-11-28' },
      lastRunAt: '2026-11-28T03:19:38Z',
    };
    const args = (answersUntil: string | null) =>
      dataHealthArgs({ ...base, datePreset: '24h' }, NOW, { ...run, answersUntil });
    expect(args('2026-11-28T09:54:00Z')).toMatchObject({
      dayTo: '2026-11-28',
      completeTo: '2026-11-28',
      askedBefore: '2026-11-28T09:54:00Z',
    });
    // Nothing came after it: the run's own prompts.
    expect(args(null).askedBefore).toBe('2026-11-28T03:19:38Z');
    expect(args('2026-11-28T03:19:00Z').askedBefore).toBe('2026-11-28T03:19:38Z');
  });

  it("doesn't expect a second day from every prompt when one was tracked the day after the run", () => {
    expect(
      dataHealthArgs({ ...base, datePreset: '24h' }, NOW, {
        runDays: { dayFrom: '2026-11-27', dayTo: '2026-11-28' },
        lastRunAt: '2026-11-27T03:19:38Z',
        answersUntil: '2026-11-28T09:54:00Z',
      }),
    ).toMatchObject({
      dayFrom: '2026-11-27',
      dayTo: '2026-11-28',
      completeTo: '2026-11-27',
      askedBefore: '2026-11-28T09:54:00Z',
    });
  });

  it('reads 24h before the first run as the two UTC days it touches', () => {
    expect(dataHealthArgs({ ...base, datePreset: '24h' }, NOW)).toMatchObject({
      dayFrom: '2026-11-27',
      dayTo: '2026-11-28',
    });
    expect(
      dataHealthArgs({ ...base, datePreset: '24h' }, NOW, { runDays: null, lastRunAt: null }),
    ).toEqual({
      dayFrom: '2026-11-27',
      dayTo: '2026-11-28',
      region: undefined,
      topicId: undefined,
    });
  });

  it('leaves all time open, and passes a custom range, the region and the topic', () => {
    expect(dataHealthArgs({ ...base, datePreset: 'all' }, NOW)).toMatchObject({
      dayFrom: undefined,
      dayTo: undefined,
    });
    expect(
      dataHealthArgs(
        {
          datePreset: 'custom',
          dateFrom: '2026-11-01',
          dateTo: '2026-11-10',
          region: 'US',
          topic: '11111111-1111-4111-8111-111111111111',
        },
        NOW,
      ),
    ).toEqual({
      dayFrom: '2026-11-01',
      dayTo: '2026-11-10',
      region: 'US',
      topicId: '11111111-1111-4111-8111-111111111111',
    });
  });
});

describe('receivedPercent', () => {
  it('rounds to a whole percent', () => {
    expect(receivedPercent(98, 100)).toBe(98);
    expect(receivedPercent(2, 3)).toBe(67);
    expect(receivedPercent(10, 10)).toBe(100);
  });

  it('never shows 100% while answers are missing, nor 0% once one came in', () => {
    expect(receivedPercent(999, 1000)).toBe(99);
    expect(receivedPercent(1, 1000)).toBe(1);
    expect(receivedPercent(0, 1000)).toBe(0);
  });

  it('is null when nothing was expected, and capped at 100', () => {
    expect(receivedPercent(0, 0)).toBeNull();
    expect(receivedPercent(12, 10)).toBe(100);
  });
});

describe('parseDataHealth', () => {
  it('maps the rows, works out what is missing and sums the platforms', () => {
    const health = parseDataHealth([
      {
        platform: 'chatgpt-web',
        expected: '9',
        received: 8,
        last_answer_at: '2026-11-28T09:00:00Z',
      },
      { platform: 'google-aio', expected: 12, received: 3, last_answer_at: null },
    ]);
    expect(health.rows).toEqual([
      {
        platform: 'chatgpt-web',
        expected: 9,
        received: 8,
        caughtUp: 0,
        missing: 1,
        percent: 89,
        lastAnswerAt: '2026-11-28T09:00:00Z',
      },
      {
        platform: 'google-aio',
        expected: 12,
        received: 3,
        caughtUp: 0,
        missing: 9,
        percent: 25,
        lastAnswerAt: null,
      },
    ]);
    expect(health).toMatchObject({ expected: 21, received: 11, missing: 10, percent: 52 });
    // A read from before 00573 has no prompt counts.
    expect(health).toMatchObject({ prompts: 0, promptLocations: 0 });
  });

  it('takes the prompts and prompt locations behind the expected answers', () => {
    const health = parseDataHealth([
      {
        platform: 'chatgpt-web',
        expected: 237,
        received: 235,
        last_answer_at: null,
        prompts: '233',
        prompt_locations: 237,
      },
    ]);
    expect(health).toMatchObject({ prompts: 233, promptLocations: 237 });
  });

  it('counts the answers caught up the same day, never more than came in', () => {
    const health = parseDataHealth([
      {
        platform: 'chatgpt-web',
        expected: 100,
        received: 98,
        last_answer_at: null,
        caught_up: '6',
      },
      { platform: 'gemini-web', expected: 10, received: 3, last_answer_at: null, caught_up: 5 },
      { platform: 'google-aio', expected: 10, received: 10, last_answer_at: null },
    ]);
    expect(health.rows.map((r) => [r.platform, r.caughtUp, r.missing])).toEqual([
      ['chatgpt-web', 6, 2],
      ['gemini-web', 3, 7],
      ['google-aio', 0, 0],
    ]);
    // Missing is only what is still empty: caught-up answers are received.
    expect(health).toMatchObject({ caughtUp: 9, missing: 9 });
  });

  it('caps received at expected and drops platforms with nothing expected', () => {
    const health = parseDataHealth([
      { platform: 'chatgpt-web', expected: 5, received: 7, last_answer_at: null },
      { platform: 'gemini-web', expected: 0, received: 0, last_answer_at: null },
    ]);
    expect(health.rows).toHaveLength(1);
    expect(health.rows[0]).toMatchObject({ received: 5, missing: 0, percent: 100 });
  });

  it('is empty without rows', () => {
    expect(parseDataHealth(null)).toEqual({
      rows: [],
      expected: 0,
      received: 0,
      caughtUp: 0,
      missing: 0,
      percent: null,
      prompts: 0,
      promptLocations: 0,
    });
  });
});

describe('parseRepeatGaps (00693)', () => {
  it('splits repeated gaps from days with no answer shown, most days first', () => {
    const { gaps, noOverview } = parseRepeatGaps([
      {
        prompt_id: 'p1',
        prompt_text: 'a',
        platform: 'gemini-web',
        empty_days: '2',
        reason: 'failed',
        no_overview_days: 0,
        last_day: '2026-12-22',
      },
      {
        prompt_id: 'p2',
        prompt_text: 'b',
        platform: 'chatgpt-web',
        empty_days: 4,
        reason: null,
        no_overview_days: null,
        last_day: '2026-12-23',
      },
      {
        prompt_id: 'p3',
        prompt_text: null,
        platform: 'google-aio',
        empty_days: 1,
        reason: 'failed',
        no_overview_days: 3,
        last_day: '2026-12-23',
      },
    ]);
    expect(gaps.map((g) => [g.promptId, g.emptyDays, g.reason])).toEqual([
      ['p2', 4, 'no_answer'],
      ['p1', 2, 'failed'],
    ]);
    expect(noOverview.map((g) => [g.promptId, g.noOverviewDays, g.promptText])).toEqual([
      ['p3', 3, ''],
    ]);
  });

  it('reads nothing as empty lists', () => {
    expect(parseRepeatGaps(null)).toEqual({ gaps: [], noOverview: [] });
  });
});
