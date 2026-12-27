import { readdirSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import { SETTINGS_SECTIONS } from '@/app/[locale]/(dashboard)/dashboard/settings/_sections';
import { GUIDE_NAMES, GUIDE_TOPICS, topicsOf } from './guide-topics';
import { GUIDE_WALKS, topicAfter, walkStart } from './guide-walks';

const topics = topicsOf(Object.keys(GUIDE_TOPICS)).map(({ topic }) => topic);
const words = en.guide.topics as Record<string, Record<string, string>>;

/** Topics whose words don't name everything that is lit. */
const WHERE_TO_LOOK = ['csv', 'auto', 'data', 'google', 'cCalFile', 'mIntOwnGoogle', 'mPagesAudit'];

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
      if (WHERE_TO_LOOK.includes(id)) continue;
      expect(words[id][`s${step}`], `${id} ${step}`).toContain(`{${name}}`);
    }
  });

  it('starts on a page that is there', () => {
    const root = join(process.cwd(), 'src/app/[locale]/(dashboard)');
    const pages = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('page.tsx'))
      .map((file) => {
        const parts = dirname(file).split(sep);
        return `/${parts.filter((part) => !part.startsWith('(')).join('/')}`;
      });
    const sections: readonly string[] = SETTINGS_SECTIONS;
    const gone = Object.keys(GUIDE_WALKS).filter((id) => {
      const page = walkStart(id)!.split('?')[0];
      const section = page.split('/dashboard/settings/')[1];
      return !pages.includes(page) && !(section && sections.includes(section));
    });
    expect(gone).toEqual([]);
  });

  it('lights a place on the page at every stop', () => {
    const wordsOnly = Object.entries(GUIDE_WALKS).flatMap(([id, stops]) =>
      stops.filter((stop) => !stop.name && !stop.at).map((stop) => `${id} ${stop.step}`),
    );
    expect(wordsOnly).toEqual([]);
  });

  it('offers the next topic of the same tab, and none after the last', () => {
    expect(topicAfter('own')).toBe('pause');
    expect(topicAfter('data')).toBeUndefined();
  });
});
