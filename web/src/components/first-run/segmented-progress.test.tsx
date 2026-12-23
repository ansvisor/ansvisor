import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import type { PlatformFill } from '@/lib/first-run-fill';
import { orderedPlatforms, SegmentedProgress } from './segmented-progress';

/**
 * The first run's bar: one segment per platform, ChatGPT, Gemini and Google
 * AI Overviews first, each saying how far its answers are.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const fill = (id: string, label: string, done: number, total = 10): PlatformFill => ({
  id,
  label,
  done,
  total,
});

async function draw(platforms: PlatformFill[]) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SegmentedProgress platforms={platforms} />
      </NextIntlClientProvider>,
    );
  });
  return container;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('orderedPlatforms', () => {
  it('puts ChatGPT, Gemini and Google AI Overviews first, unknown ones last in their order', () => {
    const ids = orderedPlatforms([
      fill('mystery-b', 'B', 0),
      fill('perplexity-web', 'Perplexity', 0),
      fill('google-aio', 'Google AI Overviews', 0),
      fill('mystery-a', 'A', 0),
      fill('gemini-web', 'Gemini', 0),
      fill('chatgpt-web', 'ChatGPT', 0),
    ]).map((p) => p.id);
    expect(ids.slice(0, 3)).toEqual(['chatgpt-web', 'gemini-web', 'google-aio']);
    expect(ids.indexOf('perplexity-web')).toBe(3);
    expect(ids.slice(-2)).toEqual(['mystery-b', 'mystery-a']);
  });
});

describe('SegmentedProgress', () => {
  it('draws a segment per platform with its state and count under it', async () => {
    const el = await draw([
      fill('gemini-web', 'Gemini', 3),
      fill('chatgpt-web', 'ChatGPT', 10),
      fill('perplexity-web', 'Perplexity', 0),
    ]);
    const segments = [...el.querySelectorAll('[data-state]')];
    expect(segments.map((s) => s.getAttribute('data-state'))).toEqual([
      'done',
      'arriving',
      'waiting',
    ]);
    expect(segments.map((s) => s.textContent)).toEqual([
      'ChatGPT10/10',
      'Gemini3/10',
      'Perplexity0/10',
    ]);
    const widths = segments.map((s) => (s.querySelector('[style]') as HTMLElement).style.width);
    expect(widths).toEqual(['100%', '30%', '0%']);
  });

  it('moves the names to a legend under the bar past six platforms', async () => {
    const ids = [
      'chatgpt-web',
      'gemini-web',
      'google-aio',
      'google-aimode',
      'perplexity-web',
      'copilot-web',
      'grok-web',
    ];
    const el = await draw(ids.map((id, i) => fill(id, id, i)));
    const segments = [...el.querySelectorAll('[data-state]')];
    expect(segments).toHaveLength(7);
    // The segments carry no names; the legend lists all seven in the same order.
    expect(segments.every((s) => s.textContent === '')).toBe(true);
    const legend = el.querySelectorAll('ul')[1];
    const order = orderedPlatforms(ids.map((id) => fill(id, id, 0))).map((p) => p.id);
    expect([...legend.querySelectorAll('li')].map((li) => li.textContent?.split(/\d/)[0])).toEqual(
      order,
    );
  });

  it('reads its own width: names under the segments when they fit, else in the legend', async () => {
    const ids = ['chatgpt-web', 'gemini-web', 'google-aio', 'perplexity-web'];
    const el = await draw(ids.map((id) => fill(id, id, 1)));
    expect(el.querySelector('[data-testid="first-run-progress"]')?.className).toContain(
      '@container',
    );
    // Four names need about 44rem: below it they sit in the legend instead.
    const under = [...el.querySelectorAll('[data-slot="segment-label"]')];
    expect(under).toHaveLength(4);
    expect(under.every((u) => u.className.includes('@min-[44rem]:block'))).toBe(true);
    const legend = el.querySelector('[data-slot="segment-legend"]');
    expect(legend?.className).toContain('@min-[44rem]:hidden');
    expect(legend?.querySelectorAll('li')).toHaveLength(4);
  });

  it('keeps the name of a single platform under its segment, with no legend', async () => {
    const el = await draw([fill('chatgpt-web', 'ChatGPT', 3)]);
    expect(el.querySelector('[data-slot="segment-legend"]')).toBeNull();
    expect(el.querySelector('[data-slot="segment-label"]')?.textContent).toBe('ChatGPT3/10');
  });

  it('draws nothing without platforms', async () => {
    expect((await draw([])).textContent).toBe('');
  });
});
