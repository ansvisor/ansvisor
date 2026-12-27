import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import { GUIDE_TOPICS, topicsOf } from '@/lib/guide-topics';
import { CLIPS } from './guide-clip';

const topics = topicsOf(Object.keys(GUIDE_TOPICS)).map(({ topic }) => topic);

it('every topic has a clip', () => {
  expect(Object.keys(CLIPS).sort()).toEqual(topics.map((topic) => topic.id).sort());
});

describe.each(Object.entries(CLIPS))('the %s clip', (id, { beats, Scene }) => {
  it('shows what its pointer presses, in words the messages have', () => {
    const problems: string[] = [];
    beats.forEach(({ at }, beat) => {
      const html = renderToStaticMarkup(
        <NextIntlClientProvider
          locale="en"
          messages={en}
          timeZone="UTC"
          onError={(error) => problems.push(error.message)}
        >
          <Scene beat={beat} />
        </NextIntlClientProvider>,
      );
      if (at) expect(html, `beat ${beat}`).toContain(`data-at="${at}"`);
    });
    expect(problems).toEqual([]);
  });

  it('belongs to one topic, and shows only steps it has, in order', () => {
    const topic = topics.find((each) => each.id === id);
    const steps = beats.map((beat) => beat.step);
    expect(steps).toEqual([...steps].sort());
    expect(Math.max(...steps)).toBeLessThanOrEqual(topic!.steps);
  });
});
