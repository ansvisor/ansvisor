import { describe, expect, it } from 'vitest';
import {
  canPickMore,
  clearPicks,
  defaultPickCount,
  keepTopicPrompts,
  mixedByStage,
  pickAll,
  pickedCount,
  promptRoom,
  addTopicChoice,
  sameTopics,
  tipLimit,
  topicsWithoutPrompts,
  withDefaultPicks,
  pickOrigin,
} from './onboarding-prompt-picks';

const group = (topic: string, n: number) => ({
  topic,
  prompts: Array.from({ length: n }, (_, i) => `${topic} ${i + 1}`),
});
const tickedPerTopic = (groups: ReturnType<typeof withDefaultPicks>) =>
  groups.map((g) => g.prompts.filter((p) => p.picked).length);

describe('withDefaultPicks', () => {
  it('ticks 18 a topic at a time, so every topic starts with some', () => {
    const picks = withDefaultPicks(Array.from({ length: 7 }, (_, i) => group(`t${i}`, 5)));
    expect(tickedPerTopic(picks)).toEqual([3, 3, 3, 3, 2, 2, 2]);
    expect(pickedCount(picks)).toBe(18);
    // The first prompts of each topic, in order.
    expect(picks[4].prompts.map((p) => p.picked)).toEqual([true, true, false, false, false]);
  });

  it('ticks everything when there are fewer than 18', () => {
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
  it('ticks 18, or the room left on the plan when it is less', () => {
    expect(defaultPickCount(promptRoom({ maxPrompts: 50, used: 0 }))).toBe(18);
    expect(defaultPickCount(promptRoom({ maxPrompts: 50, used: 40 }))).toBe(10);
    expect(defaultPickCount(promptRoom({ maxPrompts: 50, used: 60 }))).toBe(0);
  });

  it('ticks 18 when the room is unknown or unlimited', () => {
    expect(promptRoom(null)).toBeNull();
    expect(promptRoom({ maxPrompts: -1, used: 300 })).toBeNull();
    expect(defaultPickCount(null)).toBe(18);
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

/**
 * Back on Topics, then Continue (owner, 12 Dec 2026): the prompts made
 * already stay as they are, and only topics with none yet get new ones.
 */
describe('going back to Topics', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'];
  /** The step as first made: six topics of five prompts, 18 ticked. */
  const made = () => withDefaultPicks(six.map((t) => group(t, 5)));

  it('writes prompts only for topics with none on the step, an empty group included', () => {
    const groups = [...made().slice(0, 2), { topic: 'c', prompts: [] }];
    expect(topicsWithoutPrompts(groups, ['a', 'b', 'c', 'g'])).toEqual(['c', 'g']);
    expect(topicsWithoutPrompts(made(), six)).toEqual([]);
  });

  it('saves the topics again only when they changed', () => {
    expect(sameTopics(null, six)).toBe(false);
    expect(sameTopics(six, [...six].reverse())).toBe(true);
    expect(sameTopics(six, six.slice(1))).toBe(false);
    expect(sameTopics(six, [...six.slice(1), 'g'])).toBe(false);
  });

  it('keeps the same topics as they are: ticks and prompts typed in', () => {
    const groups = made();
    groups[0].prompts[0].picked = false;
    groups[1].prompts.push({ text: 'my own', picked: true });
    const kept = keepTopicPrompts(groups, six);
    expect(kept).toEqual(groups);
    expect(kept[0]).toBe(groups[0]);
    expect(pickedCount(kept)).toBe(18);
  });

  it('drops the groups of topics no longer selected, and follows the order selected', () => {
    const kept = keepTopicPrompts(made(), ['c', 'a']);
    expect(kept.map((g) => g.topic)).toEqual(['c', 'a']);
    expect(tickedPerTopic(kept)).toEqual([3, 3]);
  });

  it('adds a new topic in its place, ticked as its share of the first ticks', () => {
    const kept = keepTopicPrompts(made(), [...six, 'g'], [group('g', 5)], 50);
    expect(kept.map((g) => g.topic)).toEqual([...six, 'g']);
    // 18 spread over seven topics: three each for the first four, two for the rest.
    expect(tickedPerTopic(kept)).toEqual([3, 3, 3, 3, 3, 3, 2]);
    // Two kept: 18 spread over three topics of five is five each, so the new one gets five.
    const between = keepTopicPrompts(made(), ['a', 'g', 'b'], [group('g', 5)], 50);
    expect(between.map((g) => g.topic)).toEqual(['a', 'g', 'b']);
    expect(tickedPerTopic(between)).toEqual([3, 5, 3]);
  });

  it("ticks no new prompt past the plan's room", () => {
    expect(tickedPerTopic(keepTopicPrompts(made(), [...six, 'g'], [group('g', 5)], 19))).toEqual([
      3, 3, 3, 3, 3, 3, 1,
    ]);
    expect(tickedPerTopic(keepTopicPrompts(made(), [...six, 'g'], [group('g', 5)], 10))).toEqual([
      3, 3, 3, 3, 3, 3, 0,
    ]);
  });

  it('ticks as at first when nothing was made yet', () => {
    const written = six.map((t) => group(t, 5));
    expect(keepTopicPrompts([], six, written, 10)).toEqual(
      withDefaultPicks(written, defaultPickCount(10)),
    );
    expect(keepTopicPrompts([], six, written, null)).toEqual(withDefaultPicks(written));
  });

  it('takes a group written under another name in its turn, and any extra after the rest', () => {
    const kept = keepTopicPrompts(made().slice(0, 1), ['a', 'f'], [group('F', 2), group('g', 1)]);
    expect(kept.map((g) => g.topic)).toEqual(['a', 'F', 'g']);
  });

  it('gives a new topic an empty group when none was written, keeping the rest', () => {
    const kept = keepTopicPrompts(made(), ['a', 'g']);
    expect(kept.map((g) => g.topic)).toEqual(['a', 'g']);
    expect(kept[1].prompts).toEqual([]);
    expect(tickedPerTopic(kept)).toEqual([3, 0]);
  });
});

describe('pickOrigin', () => {
  it('says whether a prompt was typed, came from a file or was written by the set-up', () => {
    expect(pickOrigin({ text: 'a', picked: true, typed: true }, 'CRM')).toEqual({
      source: 'manual',
    });
    expect(pickOrigin({ text: 'a', picked: true, fromFile: true }, 'CRM')).toEqual({
      source: 'import',
    });
    expect(pickOrigin({ text: 'a', picked: true }, 'CRM')).toEqual({
      source: 'setup',
      detail: 'CRM',
    });
  });
});

describe('addTopicChoice', () => {
  it('ticks a typed topic, the listed one when it is there already', () => {
    const add = (typed: string, ticked: string[] = []) => {
      const { listed, selected } = addTopicChoice(['Beans', 'Brewing'], new Set(ticked), typed);
      return [listed, [...selected]];
    };
    expect(add(' Gifts ')).toEqual([['Beans', 'Brewing', 'Gifts'], ['Gifts']]);
    expect(add('beans')).toEqual([['Beans', 'Brewing'], ['Beans']]);
    expect(add('  ', ['Beans'])).toEqual([['Beans', 'Brewing'], ['Beans']]);
  });

  it('leaves the list as it is with no room left', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `T${i}`);
    expect(addTopicChoice(ten, new Set(ten), 'More')).toEqual({
      listed: ten,
      selected: new Set(ten),
    });
  });
});
