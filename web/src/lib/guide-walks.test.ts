import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import { GUIDE_NAMES, GUIDE_TOPICS, topicsOf } from './guide-topics';
import { GUIDE_WALKS, topicAfter, walkStart } from './guide-walks';

const topics = topicsOf(Object.keys(GUIDE_TOPICS)).map(({ topic }) => topic);
const words = en.guide.topics as Record<string, Record<string, string>>;

describe('doing a Guide topic together', () => {
  it('is there for every topic with a page', () => {
    const withPage = topics.filter((topic) => topic.href).map((topic) => topic.id);
    expect(Object.keys(GUIDE_WALKS).sort()).toEqual(withPage.sort());
    for (const id of withPage) expect(walkStart(id), id).toMatch(/^\/dashboard\//);
  });

  it.each(Object.entries(GUIDE_WALKS))('%s goes through its steps in order', (id, stops) => {
    const { steps } = topics.find((topic) => topic.id === id)!;
    const order = stops.map((stop) => stop.step);
    expect(order).toEqual([...order].sort());
    // Pausing starts at its second step: the first is for one prompt only.
    expect(order[0]).toBe(id === 'pause' ? 2 : 1);
    expect(order.at(-1)).toBe(steps);
    for (const { name, step } of stops) {
      if (!name) continue;
      expect(GUIDE_NAMES[name], name).toBeTruthy();
      // What is lit is what the card's words are about, or for these where to look.
      if (['csv', 'auto', 'data'].includes(id)) continue;
      expect(words[id][`s${step}`], `${id} ${step}`).toContain(`{${name}}`);
    }
  });

  it('offers the next topic of the same tab, and none after the last', () => {
    expect(topicAfter('own')).toBe('pause');
    expect(topicAfter('data')).toBeUndefined();
  });
});
