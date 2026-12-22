import { describe, expect, it } from 'vitest';
import {
  agentHelped,
  creditOf,
  feedResultOf,
  monthSoFar,
  parseEffortMinutes,
  promptsMovedUp,
  ringArcs,
  savedMinutesOf,
  savedTimeParts,
  thisMonthWork,
  type ActionWork,
  type CompletedActionRow,
  type PositionSummaryRow,
} from './insights-this-month';

const action = (over: Partial<CompletedActionRow> = {}): CompletedActionRow => ({
  id: 'a1',
  action_no: 12,
  brand_no: 3,
  kind: 'prompt_improve',
  category: 'growth',
  payload: {},
  completed_at: '2026-12-10T10:00:00Z',
  position_outcome: null,
  validation: null,
  ...over,
});

const work = (over: Partial<ActionWork> = {}): ActionWork => ({
  shipModes: [],
  agentRunDone: false,
  efforts: [],
  ...over,
});

const read = (platform: string, mentionPosition: number | null) => ({
  platform,
  state: 'mentioned',
  runs: 7,
  mentionedRuns: 7,
  mentionPosition,
});

describe('monthSoFar', () => {
  it('starts at the first of the month in local time and ends now', () => {
    const now = new Date(2026, 11, 18, 15, 30);
    const range = monthSoFar(now);
    expect(new Date(range.from).getDate()).toBe(1);
    expect(new Date(range.from).getMonth()).toBe(11);
    expect(new Date(range.from).getHours()).toBe(0);
    expect(range.to).toBe(now.toISOString());
  });
});

describe('parseEffortMinutes', () => {
  it.each([
    ['~2h', 120],
    ['~30 min', 30],
    ['1–2 hours', 60],
    ['~1 day', 480],
    ['~15 dk', 15],
    ['~2 sa', 120],
    ['1.5h', 90],
    ['~2 hrs.', 120],
  ])('reads %s as %i minutes', (text, minutes) => {
    expect(parseEffortMinutes(text)).toBe(minutes);
  });

  it.each([null, undefined, '', 'soon', 'a few hours', '~0h', '2 weeks'])(
    'leaves %s out',
    (text) => {
      expect(parseEffortMinutes(text as string | null)).toBeNull();
    },
  );
});

describe('creditOf and agentHelped', () => {
  it('credits an agent only when it shipped on its own', () => {
    expect(creditOf(work({ shipModes: ['automated'] }))).toBe('agent');
    expect(creditOf(work({ shipModes: ['assisted'] }))).toBe('you');
    expect(creditOf(work({ agentRunDone: true }))).toBe('you');
    expect(creditOf(undefined)).toBe('you');
  });

  it('counts an agent as having helped for an automated or assisted ship, or a finished run', () => {
    expect(agentHelped(work({ shipModes: ['automated'] }))).toBe(true);
    expect(agentHelped(work({ shipModes: ['assisted'] }))).toBe(true);
    expect(agentHelped(work({ agentRunDone: true }))).toBe(true);
    expect(agentHelped(work({ shipModes: ['manual'] }))).toBe(false);
    expect(agentHelped(undefined)).toBe(false);
  });
});

describe('feedResultOf', () => {
  it('shows the platform where the position rose most', () => {
    const result = feedResultOf(
      action({
        position_outcome: {
          measuredAt: '2026-12-15',
          final: false,
          platforms: [
            {
              platform: 'chatgpt',
              before: read('chatgpt', 6.2),
              after: read('chatgpt', 3.1),
              verdict: 'improved',
            },
            {
              platform: 'gemini',
              before: read('gemini', 4),
              after: read('gemini', 3),
              verdict: 'improved',
            },
            {
              platform: 'perplexity',
              before: read('perplexity', 9),
              after: read('perplexity', 2),
              verdict: 'declined',
            },
          ],
          summary: { total: 3, measurable: 3, improved: 2, declined: 1, avgBefore: 6, avgAfter: 3 },
        },
      }),
    );
    expect(result).toEqual({ kind: 'rank', platform: 'chatgpt', before: 6, after: 3 });
  });

  it('shows citations when they rose and no position did', () => {
    expect(
      feedResultOf(
        action({ validation: { metrics: [{ metric: 'citations', before: 0, after: 4 }] } }),
      ),
    ).toEqual({ kind: 'citations', before: 0, after: 4 });
  });

  it('says Measuring before anything has read it', () => {
    expect(feedResultOf(action())).toEqual({ kind: 'measuring' });
  });

  it('claims nothing when it was read and nothing rose', () => {
    expect(
      feedResultOf(
        action({ validation: { metrics: [{ metric: 'citations', before: 5, after: 5 }] } }),
      ),
    ).toBeNull();
    expect(
      feedResultOf(
        action({
          position_outcome: {
            measuredAt: '2026-12-15',
            platforms: [
              {
                platform: 'chatgpt',
                before: read('chatgpt', 3.4),
                after: read('chatgpt', 3.2),
                verdict: 'improved',
              },
            ],
            summary: {
              total: 1,
              measurable: 1,
              improved: 1,
              declined: 0,
              avgBefore: 3,
              avgAfter: 3,
            },
          },
        }),
      ),
    ).toBeNull();
  });
});

describe('savedMinutesOf', () => {
  it('adds the estimates of actions an agent did or helped with, and only those', () => {
    const map = new Map<string, ActionWork>([
      ['a', work({ shipModes: ['automated'], efforts: ['~2h', '~30 min', null] })],
      ['b', work({ agentRunDone: true, efforts: ['~1 day'] })],
      ['c', work({ shipModes: ['manual'], efforts: ['~5h'] })],
    ]);
    expect(savedMinutesOf([{ id: 'a' }, { id: 'b' }, { id: 'c' }], map)).toBe(150 + 480);
  });

  it('is null when nothing it counts has an estimate', () => {
    const map = new Map([['a', work({ shipModes: ['automated'], efforts: ['soon'] })]]);
    expect(savedMinutesOf([{ id: 'a' }], map)).toBeNull();
    expect(savedMinutesOf([], new Map())).toBeNull();
  });
});

const pos = (prompt: string, platform: string, avg: number, count = 4): PositionSummaryRow => ({
  prompt_id: prompt,
  platform,
  runs: count,
  mention_answers: count,
  position_sum: avg * count,
  position_count: count,
  entity_sum: 0,
  entity_count: 0,
});

describe('promptsMovedUp', () => {
  it('counts prompts whose rounded position rose, overall and per platform', () => {
    const current = [
      pos('p1', 'chatgpt', 3),
      pos('p1', 'gemini', 3),
      pos('p2', 'chatgpt', 5.6),
      pos('p3', 'chatgpt', 2),
      pos('p4', 'chatgpt', 1),
    ];
    const previous = [
      pos('p1', 'chatgpt', 6),
      pos('p1', 'gemini', 4),
      pos('p2', 'chatgpt', 5.8), // rounds to 6 both times: not a move
      pos('p3', 'chatgpt', 1), // went down
      // p4 is new this month: nothing to compare
    ];
    expect(promptsMovedUp(current, previous)).toEqual({
      count: 1,
      platforms: [
        { platform: 'chatgpt', count: 1 },
        { platform: 'gemini', count: 1 },
      ],
    });
  });

  it('is zero with nothing to compare', () => {
    expect(promptsMovedUp([], [])).toEqual({ count: 0, platforms: [] });
  });
});

describe('thisMonthWork', () => {
  it('counts, splits and lists the newest three', () => {
    const rows = [
      action({ id: 'a', completed_at: '2026-12-02T10:00:00Z' }),
      action({ id: 'b', completed_at: '2026-12-12T10:00:00Z' }),
      action({ id: 'c', completed_at: '2026-12-08T10:00:00Z' }),
      action({ id: 'd', completed_at: '2026-12-15T10:00:00Z' }),
    ];
    const map = new Map<string, ActionWork>([
      ['a', work({ shipModes: ['automated'], efforts: ['~1h'] })],
      ['d', work({ shipModes: ['automated', 'manual'] })],
    ]);
    const result = thisMonthWork({
      completed: rows,
      work: map,
      movedUp: null,
      open: 15,
      capped: false,
    });
    expect(result.completed).toBe(4);
    expect(result.byAgents).toBe(2);
    expect(result.withYou).toBe(2);
    expect(result.savedMinutes).toBe(60);
    expect(result.open).toBe(15);
    expect(result.recent.map((r) => r.id)).toEqual(['d', 'b', 'c']);
    expect(result.recent[0].credit).toBe('agent');
    expect(result.withAgentHelp).toBe(0);
  });

  it('counts the work an agent helped a person with, and lists the measured gains only', () => {
    const rows = [
      action({ id: 'helped', completed_at: '2026-12-10T10:00:00Z' }),
      action({
        id: 'cited',
        completed_at: '2026-12-11T10:00:00Z',
        validation: { metrics: [{ metric: 'citations', before: 1, after: 4 }] },
      }),
      action({ id: 'waiting', completed_at: '2026-12-12T10:00:00Z' }),
    ];
    const result = thisMonthWork({
      completed: rows,
      work: new Map([['helped', work({ shipModes: ['assisted'] })]]),
      movedUp: null,
      open: 0,
      capped: false,
    });
    expect(result.withAgentHelp).toBe(1);
    expect(result.measured.map((r) => [r.id, r.result])).toEqual([
      ['cited', { kind: 'citations', before: 1, after: 4 }],
    ]);
  });
});

describe('savedTimeParts', () => {
  it('shows minutes under an hour and whole hours from there', () => {
    expect(savedTimeParts(40)).toEqual({ value: 40, unit: 'minutes' });
    expect(savedTimeParts(0.2)).toEqual({ value: 1, unit: 'minutes' });
    expect(savedTimeParts(1320)).toEqual({ value: 22, unit: 'hours' });
    expect(savedTimeParts(90)).toEqual({ value: 2, unit: 'hours' });
  });
});

describe('ringArcs', () => {
  it('splits the circle by share, with gaps only when both show', () => {
    const both = ringArcs(1, 3, 100, 5);
    expect(both.agents).toBeCloseTo(22.5);
    expect(both.you).toBeCloseTo(67.5);
    expect(both.youOffset).toBeCloseTo(-27.5);
    expect(ringArcs(0, 2, 100)).toEqual({ agents: 0, you: 100, youOffset: -0 });
    expect(ringArcs(0, 0, 100)).toEqual({ agents: 0, you: 0, youOffset: 0 });
  });
});
