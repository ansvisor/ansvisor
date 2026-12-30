import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The topics a model picks for a keyword list's groups, and what stands when it can't. */

vi.mock('../config/supabase.js', () => ({ default: {} }));
const reserveAiBudget = vi.fn();
vi.mock('./plan-guard.js', () => ({ reserveAiBudget }));
const generateObject = vi.fn();
vi.mock('ai', async (original) => ({ ...(await original()), generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('./logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const { GROUPS_PER_PICK, pickRequest, pickSystem, pickTopics, topicsFromAnswer } =
  await import('./keyword-topic-picks.js');
const { MAX_NEW_TOPICS } = await import('./keyword-topics.js');

const group = (...texts) => ({ keywords: texts.map((text) => ({ text, volume: null })) });
const own = [
  { id: 'a', name: 'Car models' },
  { id: 'b', name: 'Motorbikes' },
];
const answer = (...topics) => ({
  groups: topics.map((topic, i) => ({ group: `G${i + 1}`, topic })),
});

describe('topicsFromAnswer', () => {
  const read = (given, count, room = 10) => {
    const topics = [...own];
    const groups = Array.from({ length: count }, () => group('x'));
    return { picked: topicsFromAnswer({ answer: given, groups, topics, room }), topics };
  };

  it('reads a topic by its id, by its name in any case, or as a new one shared by name', () => {
    const { picked, topics } = read(answer('T1', 'motorbikes', 'Land', 'land'), 4);
    expect(picked.map((t) => t.name)).toEqual(['Car models', 'Motorbikes', 'Land', 'Land']);
    expect(picked.map((t) => t.id)).toEqual(['a', 'b', null, null]);
    expect(topics).toHaveLength(3);
  });

  it('leaves out an id it was not given, a new topic past the room, and an empty name', () => {
    expect(read(answer('T9', 'Land', 'Boats', ' '), 4, 1).picked).toEqual([
      null,
      { id: null, name: 'Land' },
      null,
      null,
    ]);
  });

  it('ignores a group it was not given', () => {
    const given = {
      groups: [
        { group: 'G7', topic: 'T1' },
        { group: 'x', topic: 'T1' },
      ],
    };
    expect(read(given, 1).picked).toEqual([null]);
  });
});

describe('the request', () => {
  it('names the topics and quotes the keywords', () => {
    const text = pickRequest({
      brand: { name: 'Acme' },
      topics: own,
      groups: [group('honda civic', 'say "hi"')],
    });
    expect(text).toContain('T1: "Car models"');
    expect(text).toContain('G1: "honda civic", "say \\"hi\\""');
  });

  it('allows no new topic once the list has made its share', () => {
    expect(pickSystem({ langName: 'Turkish', room: 3 })).toContain('at most 3 new topics');
    expect(pickSystem({ langName: 'Turkish', room: 0 })).toContain('No new topic may be made');
  });
});

describe('pickTopics', () => {
  const hold = { charge: vi.fn(), release: vi.fn() };
  const args = (groups) => ({
    groups,
    topics: own,
    byWords: groups.map(() => ({ id: 'b', name: 'Motorbikes' })),
    brand: { name: 'Acme', description: '' },
    langName: 'English',
    orgId: 'o1',
    feature: 'keyword_import',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    generateObject.mockReset();
    reserveAiBudget.mockReset().mockResolvedValue(hold);
  });

  it('takes the model’s topic, keeps the words’ where it gave none, and charges the call', async () => {
    generateObject
      .mockResolvedValueOnce({ object: answer('T1', 'T9'), usage: { inputTokens: 5 } })
      .mockResolvedValue({ object: { groups: [] }, usage: {} });
    const got = await pickTopics(args([group('honda civic'), group('scooter')]));
    expect(got).toEqual([
      { id: 'a', name: 'Car models' },
      { id: 'b', name: 'Motorbikes' },
    ]);
    expect(hold.charge).toHaveBeenCalledWith({ inputTokens: 5 });
    expect(hold.release).toHaveBeenCalled();
  });

  it('keeps the words’ topics when the AI budget is spent, with no call made', async () => {
    reserveAiBudget.mockRejectedValue(Object.assign(new Error('spent'), { status: 429 }));
    const got = await pickTopics(args([group('honda civic')]));
    expect(got).toEqual([{ id: 'b', name: 'Motorbikes' }]);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('keeps them when the model fails, and lets the hold go', async () => {
    generateObject.mockRejectedValue(new Error('no key'));
    const got = await pickTopics(args([group('honda civic')]));
    expect(got).toEqual([{ id: 'b', name: 'Motorbikes' }]);
    expect(hold.release).toHaveBeenCalled();
  });

  it('counts new topics over all its calls', async () => {
    const names = Array.from({ length: GROUPS_PER_PICK }, (_, i) => `Subject${i}`);
    // The groups past the ten are asked about again, among the topics there are.
    generateObject.mockImplementation(async ({ system }) => ({
      object: answer(...(system.includes('No new topic') ? names.map(() => 'T1') : names)),
      usage: {},
    }));
    const groups = Array.from({ length: GROUPS_PER_PICK * 2 }, () => group('x'));
    const got = await pickTopics(args(groups));
    expect(generateObject).toHaveBeenCalledTimes(3);
    expect(new Set(got.filter((t) => !t.id).map((t) => t.name)).size).toBe(MAX_NEW_TOPICS);
  });
});
