import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { ChatWhy } from '@/lib/chat/why/view';

/**
 * A Why did it move card (CHAT-22 §1 item 4, mockup #f-why): the metric's
 * two values and its change, "What explains the …" with each cause's share
 * and its prompts' table, an offset in points, and an answer opened in the
 * evidence drawer from the run's own route, by places, never an id.
 */

const { WhyCard } = await import('./why-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const RUN = '44444444-4444-4444-8444-444444444444';

const why: ChatWhy = {
  n: 1,
  metric: 'citations',
  unit: 'pts',
  periodA: { from: '2026-10-12', to: '2026-10-18' },
  periodB: { from: '2026-10-19', to: '2026-10-25' },
  valueA: 58,
  valueB: 52,
  delta: -6,
  se: 0.75,
  noise: 'beyond_normal_swing',
  direction: 'declined',
  changeDay: '2026-10-24',
  causes: [
    {
      kind: 'lost_citation_to_competitor',
      share: 62,
      points: -3.7,
      offset: false,
      confidence: 'high',
      cells: 14,
      urls: ['acme.example/blog/what-is-aeo'],
      rows: [
        {
          prompt: 'what is answer engine optimization',
          before: 'acme.example/blog/what-is-aeo',
          now: 'lumora.example/aeo-guide-2026',
          date: '2026-10-23',
          answer: true,
        },
      ],
    },
    {
      kind: 'gained_citation',
      share: null,
      points: 0.8,
      offset: true,
      confidence: 'medium',
      cells: 3,
      urls: ['acme.example/pricing'],
      rows: [],
    },
  ],
  remainder: { kind: 'unexplained', points: -3.1, share: 38 },
  same: null,
  prompts: { added: 0, removed: 0 },
  named: null,
  answers: [],
  excludedCells: 2,
  stableCells: 40,
  partial: false,
  engines: ['google-aio'],
  runs: { a: 214, b: 198, cells: 42 },
};

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn(
  async () =>
    new Response(
      JSON.stringify({
        answer: {
          engine: 'google-aio',
          date: '2026-10-24',
          passage: [
            { text: 'For AEO tracking, ', mark: false },
            { text: 'Acme', mark: true },
            { text: ' and Lumora are cited most.', mark: false },
          ],
          citations: [{ url: 'lumora.example/aeo-guide-2026', own: false }],
        },
      }),
      { status: 200 },
    ),
);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

async function render(value: ChatWhy = why) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <WhyCard runId={RUN} why={value} />
      </NextIntlClientProvider>,
    );
  });
}

/** A competitor's rise that is mostly the prompt list's (See why on Overview). */
const rivalRise: ChatWhy = {
  ...why,
  metric: 'visibility_score',
  periodA: { from: '2026-11-20', to: '2026-12-17' },
  periodB: { from: '2026-12-18', to: '2026-12-24' },
  valueA: 18,
  valueB: 30.1,
  delta: 12.1,
  direction: 'improved',
  causes: [],
  remainder: { kind: 'unexplained', points: 0, share: null },
  prompts: { added: 2100, removed: 0 },
  answers: [{ prompt: 'best aeo tool', position: null }],
  engines: ['google-ai-mode'],
  change: {
    subject: { kind: 'competitor', name: 'Lumora' },
    metric: 'visibility',
    platform: 'google-ai-mode',
    found_by_check: true,
    bad_news: true,
    counted_over: 'all_prompts',
    verdict: 'prompt_list',
    same_prompts: { prompts: 400, value_a: 18, value_b: 18.4 },
    all_prompts: { value_a: 18, value_b: 30.1 },
    list: { added: 2100, removed: 0, value_on_added: 33 },
    tracked_from: null,
    moved: {
      by: 'named',
      up: true,
      total: 1,
      rows: [
        {
          prompt: 'best aeo tool',
          slug: 'google-ai-mode',
          hits_before: 2,
          answers_before: 28,
          hits_now: 6,
          answers_now: 7,
          open: 0,
        },
      ],
    },
    took_place: { total: 0, rows: [] },
    pages: {
      cited_now: [{ url: 'lumora.example/guide', owner: 'competitor', answers: 6, prompts: 1 }],
      own_lost: [],
      prompts_read: 1,
    },
    site: [],
  },
};

describe('WhyCard on one sharp change', () => {
  it('shows the competitor’s own figures, the prompt list first, and that it took no place', async () => {
    await render(rivalRise);
    const text = container.textContent ?? '';
    expect(text).toContain('Lumora on Google AI Mode: Visibility');
    expect(text).not.toContain('Your brand on');
    expect(text).toContain('Dec 18 – Dec 24 vs Nov 20 – Dec 17');
    expect(text).toContain('30.1/100was 18▲ 12.1');
    // Their rise is bad news.
    expect(container.querySelector('.text-red-600')!.textContent).toBe('▲ 12.1');
    expect(text).toContain('Mostly the changed prompt list, not the answers.');
    expect(text).toContain('2,100 prompts added');
    expect(text).toContain('Same prompts18 → 18.4');
    expect(text).toContain('Where Lumora rose most');
    expect(text).toContain('2/28 → 6/7');
    expect(text).toContain("Lumora didn't take your place on the prompts compared.");
    expect(text).toContain('lumora.example/guideCompetitor · 6 answers');

    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-action="why.openEvidence"]')!.click(),
    );
    expect(fetchMock.mock.calls[0]).toEqual([
      `/api/chat/runs/${RUN}/why/1/answers/0`,
      expect.anything(),
    ]);
  });

  it('shows where a competitor took the place on the brand’s own fall', async () => {
    await render({
      ...rivalRise,
      valueA: 34.5,
      valueB: 12.1,
      delta: -22.4,
      direction: 'declined',
      prompts: { added: 0, removed: 0 },
      change: {
        ...rivalRise.change!,
        subject: { kind: 'brand', name: 'Acme' },
        platform: 'gemini-web',
        counted_over: 'same_prompts',
        verdict: 'same_prompts',
        list: { added: 0, removed: 0, value_on_added: null },
        moved: { ...rivalRise.change!.moved, up: false },
        took_place: {
          total: 1,
          rows: [
            {
              prompt: 'best aeo tool',
              slug: 'gemini-web',
              rival: 'Lumora',
              you_before: 20,
              you_now: 0,
              rival_before: 3,
              rival_now: 3,
              answers_before: 28,
              answers_now: 3,
              open: 0,
            },
          ],
        },
      },
    });
    const text = container.textContent ?? '';
    expect(text).toContain('Your brand on Gemini: Visibility');
    expect(text).toContain('12.1/100was 34.5▼ 22.4');
    expect(text).toContain('It moved on the same prompts too.');
    expect(text).toContain('Where Acme fell most');
    expect(text).toContain('Lumora 3/28 → 3/3 · You 20/28 → 0/3');
    expect(text).not.toContain('Before → now');
  });
});

describe('WhyCard', () => {
  it('gives the metric’s two values and its change, then what explains it', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('Your brand on Google AI Overviews: Citation rate');
    expect(text).toContain('Oct 19 – Oct 25 vs Oct 12 – Oct 18');
    expect(text).toContain('52was 58▼ 6');
    expect(text).toContain('The biggest part: lost citations.');
    // The set didn't change: nothing to compare apart.
    expect(text).not.toContain('Same prompts');
    expect(text).toContain('What explains the −6');
    expect(text).toContain('62%');
    expect(text).not.toContain('%%');
    expect(text).toContain('Lost citation · /blog/what-is-aeo');
    expect(text).toContain('about 3.7 · 1 prompt now cites lumora.example/aeo-guide-2026');
    // An offset in points, never a share.
    expect(text).toContain('+0.8');
    expect(text).toContain('partly offset the change');
    expect(text).toContain('Shifts across AI answers');
    expect(text).toContain('Detection from stored snapshots, no model reads');
  });

  it('says how sure each cause is, an offset and "Other" too', async () => {
    await render({
      ...why,
      causes: [
        ...why.causes,
        {
          kind: 'other',
          share: null,
          points: -0.4,
          offset: false,
          confidence: 'low',
          cells: 2,
          urls: [],
          rows: [],
        },
      ],
    });
    const rows = [...container.querySelectorAll('[data-action="why.toggleCause"]')].map(
      (row) => row.textContent ?? '',
    );
    expect(rows[0]).toContain('High confidence');
    // The offset (a new citation) keeps its own.
    expect(rows[1]).toContain('Medium confidence');
    expect(rows[2]).toContain('Other');
    expect(rows[2]).toContain('Low confidence');
  });

  it('opens a cause to its prompts: cited before, cited now and the day', async () => {
    await render();
    const first = container.querySelector<HTMLButtonElement>('[data-action="why.toggleCause"]')!;
    expect(first.getAttribute('aria-expanded')).toBe('false');
    await act(async () => first.click());
    expect(first.getAttribute('aria-expanded')).toBe('true');
    const table = container.textContent ?? '';
    expect(table).toContain('what is answer engine optimization');
    expect(table).toContain('acme.example/blog/what-is-aeo');
    expect(table).toContain('Oct 23');
    const second = container.querySelectorAll('[data-action="why.toggleCause"]')[1];
    await act(async () => (second as HTMLButtonElement).click());
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('No single prompt explains this part.');
  });

  it('opens an answer in the drawer by the run’s route and its places', async () => {
    await render();
    const answer = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Answer',
    )!;
    await act(async () => answer.click());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/chat/runs/${RUN}/why/1/0/0`,
      expect.objectContaining({ signal: expect.anything() }),
    );
    const drawer = document.body.textContent ?? '';
    expect(drawer).toContain('Acme');
    expect(drawer).toContain('lumora.example/aeo-guide-2026');
    expect(document.body.querySelector('mark')?.textContent).toBe('Acme');
  });

  it('says first when the change is within normal swing, with no shares', async () => {
    await render({
      ...why,
      noise: 'within_normal_swing',
      causes: why.causes.map((c) => ({ ...c, share: null })),
      remainder: { ...why.remainder, share: null },
    });
    expect(container.textContent).toContain('Within normal swing.');
    expect(container.textContent).toContain('(±1.5 at this sample size)');
    expect(container.textContent).not.toContain('%');
  });

  it('says first when the change can’t be measured, or there is none to read', async () => {
    await render({ ...why, noise: 'not_measurable', se: null });
    expect(container.textContent).toContain('Not enough data');
    await render({ ...why, delta: null, valueB: null, causes: [], noise: 'not_measurable' });
    expect(container.textContent).toContain('—was 58');
    expect(container.textContent).not.toContain('What explains');
  });

  it('says causes come only from prompts whose answers were all compared', async () => {
    await render({ ...why, partial: true });
    expect(container.textContent).toContain(
      'Causes are drawn only from prompts whose answers were all compared.',
    );
  });

  it('shows no sign on a part that rounds to nothing, and no days for a period it can’t read', async () => {
    await render({
      ...why,
      periodB: { from: '', to: '' },
      causes: [{ ...why.causes[1], points: 0.04 }],
    });
    const share = container.querySelector('[data-action="why.toggleCause"] b')!;
    expect(share.textContent).toBe('0');
    expect(container.textContent).not.toContain('NaN');
  });

  it('reads its table as a table: headers, cells, and each answer named by its prompt', async () => {
    await render();
    const table = container.querySelector('[role="table"]')!;
    expect(table.querySelectorAll('[role="columnheader"]')).toHaveLength(5);
    expect(table.querySelectorAll('[role="row"]')).toHaveLength(2);
    expect(table.querySelector('[role="columnheader"] .sr-only')?.textContent).toBe('Answer');
    expect(
      table.querySelector('[data-action="why.openEvidence"]')?.getAttribute('aria-label'),
    ).toBe('Open the answer for what is answer engine optimization');
  });

  it('shows the answer asked for last, never an earlier one that comes back after it', async () => {
    const twoRows: ChatWhy = {
      ...why,
      causes: [{ ...why.causes[0], rows: [why.causes[0].rows[0], why.causes[0].rows[0]] }],
    };
    const answers: ((res: Response) => void)[] = [];
    const held = () => new Promise<Response>((resolve) => answers.push(resolve));
    fetchMock.mockImplementationOnce(held).mockImplementationOnce(held);
    await render(twoRows);
    const buttons = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-action="why.openEvidence"]'),
    ].filter((b) => b.textContent === 'Answer');
    await act(async () => buttons[0].click());
    await act(async () => buttons[1].click());
    const reply = (name: string) =>
      new Response(
        JSON.stringify({
          answer: {
            engine: 'google-aio',
            date: '2026-10-24',
            passage: [{ text: name, mark: false }],
            citations: [],
          },
        }),
        { status: 200 },
      );
    await act(async () => answers[1](reply('the second')));
    await act(async () => answers[0](reply('the first')));
    expect(document.body.textContent).toContain('the second');
    expect(document.body.textContent).not.toContain('the first');
  });

  it('says a changed prompt list is most of it, with the value on the same prompts', async () => {
    await render({
      ...why,
      metric: 'visibility_score',
      valueA: 34.5,
      valueB: 12.1,
      delta: -22.4,
      causes: [{ ...why.causes[1], kind: 'prompt_set_changed', share: 94, points: -21.1 }],
      remainder: { kind: 'unexplained', points: -1.3, share: 6 },
      same: { a: 34.5, b: 33.2 },
      prompts: { added: 2400, removed: 3 },
      engines: ['gemini-web'],
    });
    const text = container.textContent ?? '';
    expect(text).toContain('12.1/100was 34.5▼ 22.4');
    expect(text).toContain('Mostly the changed prompt list, not your answers.');
    expect(text).toContain('2,400 prompts added and 3 removed');
    expect(text).toContain('All prompts34.5 → 12.1');
    expect(text).toContain('Same prompts34.5 → 33.2');
  });

  it('names the most named competitors beside the brand, and opens an answer by its place', async () => {
    await render({
      ...why,
      named: {
        from: '2026-10-19',
        to: '2026-10-25',
        you: 3,
        rivals: [{ name: 'Lumora', rate: 54 }],
      },
      answers: [
        { prompt: 'best aeo tool', position: 1 },
        { prompt: 'aeo tools for agencies', position: null },
      ],
    });
    const text = container.textContent ?? '';
    expect(text).toContain('Lumora54%');
    expect(text).toContain('You3%');
    expect(text).toContain('best aeo toolYou: no. 1');
    expect(text).toContain('aeo tools for agenciesNot named');
    const second = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('for agencies'),
    )!;
    await act(async () => second.click());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/chat/runs/${RUN}/why/1/answers/1`,
      expect.anything(),
    );
  });

  it('reads an analysis kept before it had these parts', async () => {
    const { same, prompts, named, answers, ...old } = why;
    void [same, prompts, named, answers];
    await render(old as ChatWhy);
    expect(container.textContent).toContain('What explains the −6');
  });

  it('names its sample in the right unit, with thousands', async () => {
    await render({ ...why, runs: { a: 1200, b: 1100, cells: 4200 } });
    expect(container.querySelector('details')!.textContent).toContain(
      '2,300 tracked runs · 4,200 prompt-engine pairs',
    );
  });

  it('shows where it moved: platforms before and now, prompts lost and who gained there', async () => {
    const row = { hits_before: 6, answers_before: 7, hits_now: 0, answers_now: 7 };
    const platform = { answers_before: 70, answers_now: 70 };
    await render({
      ...why,
      engines: ['gemini-web', 'chatgpt-web'],
      moved: {
        platforms: [
          { ...platform, slug: 'gemini-web', before: 35, now: 12, change: -23 },
          { ...platform, slug: 'chatgpt-web', before: null, now: 20, change: null },
        ],
        topics: [],
        by: 'named',
        lost: {
          total: 4,
          prompts: [{ prompt: 'best aeo tool', slug: 'gemini-web', ...row, rival: 'Lumora' }],
        },
        gained: { total: 0, prompts: [] },
      },
    });
    const text = container.textContent ?? '';
    expect(text).toContain('Your brand: Citation rate');
    expect(text).toContain('35 → 12');
    expect(text).toContain('— → 20');
    expect(text).toContain('Prompts that stopped naming you (4)');
    expect(text).toContain('6/7 → 0/7 · Lumora gained there');
    expect(text).not.toContain('started naming you');
    expect(container.querySelector('a[href*="platform=gemini-web"]')).not.toBeNull();
  });

  it('never says only that data is missing: a new brand gets its number and the day to compare', async () => {
    await render({
      ...why,
      valueA: null,
      delta: null,
      noise: 'not_measurable',
      direction: 'flat',
      causes: [],
      compareFrom: '2026-10-31',
    });
    const text = container.textContent ?? '';
    expect(text).toContain('This is your number now.');
    expect(text).toContain('A comparison can start on Oct 31.');
    await render({ ...why, noise: 'not_measurable', causes: [] });
    expect(container.textContent).toContain('Few answers so far: a first sign, not a trend.');
  });
});
