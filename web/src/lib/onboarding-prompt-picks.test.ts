import { describe, expect, it } from 'vitest';
import {
  canPickMore,
  clearPicks,
  defaultPickCount,
  mixedByStage,
  pickAll,
  pickedCount,
  promptRoom,
  tipLimit,
  withDefaultPicks,
} from './onboarding-prompt-picks';

const group = (topic: string, n: number) => ({
  topic,
  prompts: Array.from({ length: n }, (_, i) => `${topic} ${i + 1}`),
});
const tickedPerTopic = (groups: ReturnType<typeof withDefaultPicks>) =>
  groups.map((g) => g.prompts.filter((p) => p.picked).length);

describe('withDefaultPicks', () => {
  it('ticks 15 a topic at a time, so every topic starts with some', () => {
    const picks = withDefaultPicks(Array.from({ length: 7 }, (_, i) => group(`t${i}`, 5)));
    expect(tickedPerTopic(picks)).toEqual([3, 2, 2, 2, 2, 2, 2]);
    expect(pickedCount(picks)).toBe(15);
    // The first prompts of each topic, in order.
    expect(picks[1].prompts.map((p) => p.picked)).toEqual([true, true, false, false, false]);
  });

  it('ticks everything when there are fewer than 15', () => {
    const picks = withDefaultPicks([group('a', 5), group('b', 3), group('c', 0)]);
    expect(tickedPerTopic(picks)).toEqual([5, 3, 0]);
    expect(pickedCount(picks)).toBe(8);
  });

  it('keeps every prompt offered, ticked or not', () => {
    const picks = withDefaultPicks([group('a', 5), group('b', 5)], 4);
    expect(picks.map((g) => g.prompts.length)).toEqual([5, 5]);
    expect(tickedPerTopic(picks)).toEqual([2, 2]);
  });
});

describe('the default ticks and the plan', () => {
  it('ticks 15, or the room left on the plan when it is less', () => {
    expect(defaultPickCount(promptRoom({ maxPrompts: 50, used: 0 }))).toBe(15);
    expect(defaultPickCount(promptRoom({ maxPrompts: 50, used: 40 }))).toBe(10);
    expect(defaultPickCount(promptRoom({ maxPrompts: 50, used: 60 }))).toBe(0);
  });

  it('ticks 15 when the room is unknown or unlimited', () => {
    expect(promptRoom(null)).toBeNull();
    expect(promptRoom({ maxPrompts: -1, used: 300 })).toBeNull();
    expect(defaultPickCount(null)).toBe(15);
  });

  it('spreads a capped count across the topics too', () => {
    const picks = withDefaultPicks(
      Array.from({ length: 7 }, (_, i) => group(`t${i}`, 5)),
      defaultPickCount(10),
    );
    expect(tickedPerTopic(picks)).toEqual([2, 2, 2, 1, 1, 1, 1]);
  });
});

describe('Select all and Clear', () => {
  const picks = (ticked: boolean[][]) =>
    ticked.map((row, i) => ({
      topic: `t${i}`,
      prompts: row.map((picked, j) => ({ text: `t${i} ${j + 1}`, picked })),
    }));

  it('ticks every prompt when the plan has room or no limit', () => {
    const groups = picks([
      [true, false, false],
      [false, false],
    ]);
    expect(tickedPerTopic(pickAll(groups, null))).toEqual([3, 2]);
    expect(tickedPerTopic(pickAll(groups, 50))).toEqual([3, 2]);
  });

  it("ticks up to the plan's room, a topic at a time, keeping the ticked ones", () => {
    const groups = picks([
      [true, false, false],
      [false, false, false],
      [false, false],
    ]);
    const all = pickAll(groups, 4);
    expect(pickedCount(all)).toBe(4);
    expect(all.map((g) => g.prompts.map((p) => p.picked))).toEqual([
      [true, true, false],
      [true, false, false],
      [true, false],
    ]);
    // Nothing more past the room.
    expect(pickAll(all, 4)).toEqual(all);
  });

  it("ticks one topic's prompts in order, within the room", () => {
    const groups = picks([
      [true, false],
      [false, false, false],
    ]);
    expect(tickedPerTopic(pickAll(groups, null, 1))).toEqual([1, 3]);
    expect(pickAll(groups, 3, 1)[1].prompts.map((p) => p.picked)).toEqual([true, true, false]);
  });

  it('unticks every prompt, or one topic’s', () => {
    const groups = picks([
      [true, true],
      [true, false],
    ]);
    expect(pickedCount(clearPicks(groups))).toBe(0);
    expect(tickedPerTopic(clearPicks(groups, 0))).toEqual([0, 1]);
    // The prompts offered stay.
    expect(clearPicks(groups).map((g) => g.prompts.length)).toEqual([2, 2]);
  });

  it('says whether Select all would tick anything', () => {
    const groups = picks([
      [true, true],
      [true, false],
    ]);
    expect(canPickMore(groups, null)).toBe(true);
    expect(canPickMore(groups, 3)).toBe(false);
    expect(canPickMore(groups, 50, 0)).toBe(false);
    expect(canPickMore(groups, 50, 1)).toBe(true);
    expect(canPickMore(pickAll(groups, null), null)).toBe(false);
  });
});

describe('tipLimit', () => {
  it("gives the plan's prompt cap once it is read, so a trial's tips say its own", () => {
    expect(tipLimit({ maxPrompts: 25, used: 0 })).toEqual({ limit: 'known', prompts: 25 });
    expect(tipLimit({ maxPrompts: 250, used: 40 })).toEqual({ limit: 'known', prompts: 250 });
  });

  it('names no number while unread or unlimited', () => {
    expect(tipLimit(null)).toEqual({ limit: 'none', prompts: 0 });
    expect(tipLimit({ maxPrompts: -1, used: 3 })).toEqual({ limit: 'none', prompts: 0 });
  });
});

/**
 * Setup's prompts are written Mixed (owner, 11 Dec 2026): a third of each
 * funnel stage, in stage order. Mixed by stage in turn, the ones ticked
 * first cover Learn, Compare and Choose, and each keeps its stage.
 */
describe('prompts written for funnel stages', () => {
  const staged = (topic: string) => ({
    topic,
    prompts: ['L1', 'C1', 'C2', 'B1', 'B2'].map((p) => `${topic} ${p}`),
    stages: ['learn', 'compare', 'compare', 'choose', 'choose'] as const,
  });

  it('puts one of each stage first, then the rest in turn', () => {
    const { prompts, stages } = staged('T');
    expect(mixedByStage(prompts, [...stages]).map((p) => p.stage)).toEqual([
      'learn',
      'compare',
      'choose',
      'compare',
      'choose',
    ]);
    expect(mixedByStage(prompts, [...stages]).map((p) => p.text)).toEqual([
      'T L1',
      'T C1',
      'T B1',
      'T C2',
      'T B2',
    ]);
  });

  it('keeps the order without stages, and puts a stageless prompt last in its turn', () => {
    expect(mixedByStage(['a', 'b'])).toEqual([
      { text: 'a', stage: null },
      { text: 'b', stage: null },
    ]);
    expect(mixedByStage(['a', 'b', 'c'], ['choose', null, 'learn']).map((p) => p.text)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });

  it('ticks every stage first in each topic, and each prompt keeps its stage', () => {
    const groups = ['A', 'B', 'C', 'D', 'E'].map((t) => {
      const g = staged(t);
      return { ...g, stages: [...g.stages] };
    });
    const picks = withDefaultPicks(groups, 15);
    for (const topic of picks) {
      expect(topic.prompts.filter((p) => p.picked).map((p) => p.stage)).toEqual([
        'learn',
        'compare',
        'choose',
      ]);
    }
    // Select all and Clear keep each prompt's stage.
    expect(pickAll(picks, null)[0].prompts.map((p) => p.stage)).toEqual(
      picks[0].prompts.map((p) => p.stage),
    );
    expect(clearPicks(picks)[0].prompts.map((p) => p.stage)).toEqual(
      picks[0].prompts.map((p) => p.stage),
    );
  });

  it('adds no stage key to prompts written without one', () => {
    expect(withDefaultPicks([group('T', 2)])[0].prompts[0]).toEqual({ text: 'T 1', picked: true });
  });
});
