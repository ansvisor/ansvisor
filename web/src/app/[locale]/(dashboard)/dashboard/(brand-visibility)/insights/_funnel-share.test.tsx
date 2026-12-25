import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { funnelShare, type FunnelIntent } from '@/lib/insights-funnel';
import { FunnelShareCard } from './_funnel-share';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const intents: FunnelIntent[] = [
  { intent: 'how-to', prompts: 22, answers: 300, mentions: 60, competitors: { c1: 40 } },
  { intent: 'comparison', prompts: 9, answers: 120, mentions: 10, competitors: { c2: 10 } },
  { intent: 'best-top', prompts: 14, answers: 200, mentions: 18, competitors: { c1: 30, c2: 12 } },
  { intent: null, prompts: 3, answers: 30, mentions: 2, competitors: {} },
];

function render(
  rows: FunnelIntent[],
  names: Record<string, string> = { c1: 'Northbound' },
  previous?: FunnelIntent[],
) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <FunnelShareCard share={funnelShare(rows, previous)} names={names} />
      </NextIntlClientProvider>,
    ),
  );
}

const stage = (name: string) => container.querySelector(`[data-stage="${name}"]`)!;

describe('FunnelShareCard', () => {
  it('shows each stage with its prompts, your share and the leader’s', () => {
    render(intents);
    expect(container.textContent).toContain('Share of funnel');
    const learn = stage('learn');
    expect(learn.textContent).toContain('Learn · TOFU');
    expect(learn.textContent).toContain('22 prompts');
    expect(learn.textContent).toContain('You lead');
    const bars = [...learn.querySelectorAll('[data-slot="funnel-bar"]')].map((b) => b.textContent);
    expect(bars).toEqual(['You60.0%', 'Northbound40.0%']);
  });

  it('shows the gap where you’re behind, and names an unknown competitor generically', () => {
    render(intents);
    const choose = stage('choose');
    // 18 of 60: you 30%, Northbound 50%.
    expect(choose.querySelector('[data-slot="funnel-status"]')!.textContent).toBe('Behind');
    const compare = stage('compare');
    // A tie with c2, which isn't in the names: you lead.
    expect(compare.textContent).toContain('You lead');
    expect(compare.textContent).toContain('A competitor');
  });

  it('says how far behind the leader you are at Choose', () => {
    render(intents);
    expect(container.textContent).toContain(
      'At Choose, the stage closest to a purchase, Northbound has 50.0% of answers and you 30.0%.',
    );
  });

  it('says when you lead at Choose', () => {
    render([
      { intent: 'recommendation', prompts: 4, answers: 50, mentions: 9, competitors: { c1: 1 } },
    ]);
    expect(container.textContent).toContain('You lead at Choose, the stage closest to a purchase.');
  });

  it('counts the prompts with no stage yet, and explains the stages', () => {
    render(intents);
    expect(container.textContent).toContain(
      "3 answered prompts have no stage yet: their intent hasn't been read.",
    );
    expect(container.querySelector('details summary')!.textContent).toBe('How stages are assigned');
  });

  it('names each stage with its place in the funnel: TOFU, MOFU and BOFU', () => {
    render(intents);
    expect(stage('learn').textContent).toContain('Learn · TOFU');
    expect(stage('compare').textContent).toContain('Compare · MOFU');
    expect(stage('choose').textContent).toContain('Choose · BOFU');
    expect(container.querySelector('details')!.textContent).toContain(
      'Learn is the top of the funnel (TOFU), Compare the middle (MOFU) and Choose the bottom (BOFU).',
    );
  });

  it('marks a stage nobody was named at, and draws no bars there', () => {
    render([{ intent: 'how-to', prompts: 2, answers: 40, mentions: 0, competitors: {} }]);
    expect(stage('learn').textContent).toContain('No brand named');
    expect(stage('learn').querySelectorAll('[data-slot="funnel-bar"]')).toHaveLength(0);
    expect(stage('choose').textContent).toContain('0 prompts');
  });

  it('fades a stage with too few answers, without a gap', () => {
    render([{ intent: 'how-to', prompts: 1, answers: 5, mentions: 1, competitors: { c1: 3 } }]);
    const learn = stage('learn');
    expect(learn.querySelector('[data-slot="funnel-status"]')!.textContent).toBe('Low sample');
    expect(learn.querySelector('.opacity-50')).not.toBeNull();
  });

  it('shows your share’s change against the previous period beside it, in its tone', () => {
    render(intents, undefined, [
      { intent: 'how-to', prompts: 20, answers: 280, mentions: 50, competitors: { c1: 50 } },
      { intent: 'comparison', prompts: 9, answers: 100, mentions: 10, competitors: { c2: 10 } },
      { intent: 'best-top', prompts: 14, answers: 190, mentions: 20, competitors: { c1: 20 } },
    ]);
    const changes = (name: string) =>
      [...stage(name).querySelectorAll('[data-slot="funnel-change"]')].map((c) => c.textContent);
    // Learn 60% (50% before), Compare 50% (50%), Choose 30% (50%); the leader's column is empty.
    // What each share was before (#3815), never a change in points.
    expect(changes('learn')).toEqual(['was 50%', '']);
    expect(changes('compare')).toEqual(['was 50%', '']);
    expect(changes('choose')).toEqual(['was 50%', '']);
    expect(stage('learn').querySelector('[data-slot="funnel-change"]')!.className).toContain(
      'text-emerald-600',
    );
    expect(stage('choose').querySelector('[data-slot="funnel-change"]')!.className).toContain(
      'text-red-600',
    );
    expect(container.textContent).toContain(
      'Beside your share: what it was in the previous period.',
    );
  });

  it('has no change column without a previous period', () => {
    render(intents);
    expect(container.querySelectorAll('[data-slot="funnel-change"]')).toHaveLength(0);
    expect(container.textContent).not.toContain('against the previous period');
  });
});
