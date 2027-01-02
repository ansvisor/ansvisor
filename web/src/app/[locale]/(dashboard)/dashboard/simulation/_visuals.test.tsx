// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../../../../../messages/en.json';
import { ExampleWords } from '@/components/early-access/example-words';
import { HundredAgents } from './_hundred';
import { StepNav } from './_setup-parts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});
const show = (children: ReactNode) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {children}
      </NextIntlClientProvider>,
    ),
  );

it('numbers the steps, ticks the done ones and shows a start on the last', () => {
  const steps = ['prompts', 'platforms', 'personas', 'start'].map((id, i) => ({
    id,
    name: id,
    note: '',
    done: i < 1,
  }));
  show(<StepNav steps={steps} current="platforms" onOpen={vi.fn()} />);
  const marks = [...box.querySelectorAll('[data-slot=step-mark]')];
  expect(marks.map((m) => m.textContent)).toEqual(['', '2', '3', '']);
  expect(marks[0].querySelector('.lucide-check')).not.toBeNull();
  expect(marks[3].querySelector('.lucide-play')).not.toBeNull();
  show(<StepNav steps={steps} current="prompts" onOpen={vi.fn()} />);
  expect(box.querySelector('[data-slot=step-mark]')!.textContent).toBe('1');
});

it('draws a figure for each of 100 agents, the gained ones apart', () => {
  const count = (state: string) => box.querySelectorAll(`[data-agent=${state}]`).length;
  show(<HundredAgents share={10.4} after={24} />);
  expect([count('kept'), count('gained'), count('rest')]).toEqual([10, 14, 76]);
  show(<HundredAgents share={10} after={4} />);
  expect([count('kept'), count('gained'), count('rest')]).toEqual([4, 0, 96]);
});

it('names Nike in the example, and keeps every other text', () => {
  const Words = () => {
    const t = useTranslations('simulation');
    return (
      <>
        {t('results.you')} | {t('results.bofu.you')} | {t('results.others')}
      </>
    );
  };
  show(<Words />);
  expect(box.textContent).toBe(`You | chose you | ${en.simulation.results.others}`);
  show(
    <ExampleWords area="simulation">
      <Words />
    </ExampleWords>,
  );
  expect(box.textContent).toBe(`Nike | chose Nike | ${en.simulation.results.others}`);
});

it('only replaces texts the page has', () => {
  const check = (over: object, texts: object, path = '') => {
    for (const [key, value] of Object.entries(over)) {
      const was = (texts as Record<string, unknown>)[key];
      expect(typeof was, path + key).toBe(typeof value);
      if (typeof value === 'object') check(value, was as object, `${path}${key}.`);
    }
  };
  check(en.simulation.example, en.simulation);
});
