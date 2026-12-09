import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { LostAnswers, LostCell, LostPrompts } from '@/lib/lost-prompts';
import { LostView } from './_lost-view';

const getLostAnswers = vi.fn();
vi.mock('@/lib/visibility-reads', () => ({
  getLostAnswers: (...args: unknown[]) => getLostAnswers(...args),
}));
vi.mock('@/lib/actions/team', () => ({ listBrandMembers: () => Promise.resolve([]) }));
vi.mock('@/lib/actions/kpi-pins', () => ({
  readKpiPins: () => Promise.resolve(null),
  saveKpiPins: () => Promise.resolve(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => void) => fn }),
}));
// The New action form: what it opens with is what these tests read.
const sheet = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('@/components/action-center/new-action-sheet', () => ({
  NewActionSheet: (props: Record<string, unknown>) => {
    sheet.props = props;
    return props.open ? <div data-testid="new-action-sheet" /> : null;
  },
}));
const panel = vi.hoisted(() => ({
  current: null as null | {
    available: boolean;
    open: boolean;
    fill: (text: string) => void;
    toggle: () => void;
  },
}));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPanel: () => panel.current,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const gone: LostCell = {
  promptId: '11111111-1111-4111-8111-111111111111',
  text: 'What are the best coffee subscriptions in 2026?',
  platform: 'chatgpt-web',
  kind: 'gone',
  before: { answers: 7, mentions: 7, position: 2 },
  now: { answers: 7, mentions: 0, position: null },
  rival: { competitorId: 'c1', name: 'Northbound Roasters', mentions: 5, beforeMentions: 0 },
};
const dropped: LostCell = {
  promptId: '22222222-2222-4222-8222-222222222222',
  text: 'Which coffee subscription lets you skip a delivery?',
  platform: 'gemini-web',
  kind: 'dropped',
  before: { answers: 7, mentions: 7, position: 1 },
  now: { answers: 7, mentions: 7, position: 3 },
  rival: { competitorId: 'c2', name: 'Kettle & Crate', mentions: 4, beforeMentions: 1 },
};
const third: LostCell = {
  ...gone,
  promptId: '33333333-3333-4333-8333-333333333333',
  text: 'Is a coffee bean subscription worth it?',
};
const data: LostPrompts = {
  complete: true,
  asOf: '2026-12-08',
  cells: [gone, third, dropped],
  lastWeekLost: 4,
  regained: 2,
};

const answers: LostAnswers = {
  brandTerms: ['Brewline Coffee', 'brewline.example'],
  before: {
    id: 'r-before',
    createdAt: '2026-12-01T09:00:00Z',
    excerpt:
      'For flexibility, Brewline Coffee stands out; Northbound Roasters suits single-origin fans.',
    position: 2,
    citations: [
      { url: 'https://brewline.example/subscriptions', title: '', startIndex: 0, endIndex: 0 },
      { url: 'https://beanbulletin.example/subscriptions', title: '', startIndex: 0, endIndex: 0 },
    ],
  },
  now: {
    id: 'r-now',
    createdAt: '2026-12-08T09:00:00Z',
    excerpt: 'Most 2026 roundups put Northbound Roasters first for freshness.',
    position: null,
    citations: [
      { url: 'https://beanbulletin.example/subscriptions', title: '', startIndex: 0, endIndex: 0 },
      { url: 'https://cupcompare.example/best', title: '', startIndex: 0, endIndex: 0 },
    ],
  },
};

let container: HTMLDivElement;
let root: Root;
const state = { engine: '', rival: '', cell: '' };

async function render(over: Partial<LostPrompts> = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <LostView
          brandId="b1"
          data={{ ...data, ...over }}
          region={null}
          stale={false}
          engine={state.engine}
          onEngine={(v) => (state.engine = v)}
          rival={state.rival}
          onRival={(v) => (state.rival = v)}
          cell={state.cell}
          onCell={(v) => (state.cell = v)}
        />
      </NextIntlClientProvider>,
    );
  });
}

const text = (selector: string) => container.querySelector(selector)?.textContent ?? '';
const rows = () =>
  [...container.querySelectorAll('[data-slot="lost-row"]')].map((row) =>
    [...row.querySelectorAll('td')].map((td) => td.textContent?.replace(/\s+/g, ' ')),
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  Object.assign(state, { engine: '', rival: '', cell: '' });
  getLostAnswers.mockReset().mockResolvedValue(answers);
  panel.current = null;
  role.canManage = true;
  sheet.props = null;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Lost this week', () => {
  it('sums the week up: spots, prompts, who took the most, where, and last week’s back', async () => {
    await render();
    expect(text('[data-slot="lost-summary"]')).toContain(
      'This week you lost 3 spots in AI answers, on 3 prompts. Northbound Roasters took 2 of them. Most on ChatGPT (2).',
    );
    expect(text('[data-slot="lost-summary"]')).toContain(
      'Dec 2 – Dec 8, against the 7 days before',
    );
    expect(text('[data-slot="lost-summary"]')).toContain("2 of last week's 4 lost spots are back");
    expect(container.textContent).toContain('Spots lost');
    expect(container.textContent).toContain('3 prompts · 4 last week');
    expect(container.textContent).toContain('Took the most');
    expect(container.textContent).toContain('2 of 4');
  });

  it('lists each lost prompt with its engine, before and now, and who took its place', async () => {
    await render();
    expect(rows()).toEqual([
      [gone.text, 'ChatGPT', '#2 → to Not namedDropped out', 'Northbound Roasters'],
      [third.text, 'ChatGPT', '#2 → to Not namedDropped out', 'Northbound Roasters'],
      [dropped.text, 'Gemini', '#1 → to #3Moved down', 'Kettle & Crate'],
    ]);
  });

  it('filters by engine and competitor, and picks a row', async () => {
    state.engine = 'gemini-web';
    await render();
    expect(rows().map((r) => r[0])).toEqual([dropped.text]);
    state.engine = '';
    state.rival = 'Northbound Roasters';
    await render();
    expect(rows().map((r) => r[0])).toEqual([gone.text, third.text]);
    await act(async () => {
      (container.querySelectorAll('[data-slot="lost-row"]')[1] as HTMLElement).click();
    });
    expect(state.cell).toBe(`${third.promptId}:chatgpt-web`);
  });

  it('opens the first row’s two answers, with the pages marked against each other', async () => {
    await render();
    await act(async () => {});
    expect(getLostAnswers).toHaveBeenCalledWith('b1', {
      promptId: gone.promptId,
      platform: 'chatgpt-web',
      asOf: '2026-12-08',
      region: null,
      rivalName: 'Northbound Roasters',
    });
    const before = container.querySelector('[data-slot="lost-answer-before"]')!;
    const now = container.querySelector('[data-slot="lost-answer-now"]')!;
    expect(before.textContent).toContain('Last week · Nov 25 – Dec 1 · Dec 1');
    expect(before.textContent).toContain('You: #2');
    expect([...before.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'Brewline Coffee',
      'Northbound Roasters',
    ]);
    expect(now.textContent).toContain('You: not named');
    const marks = (el: Element) =>
      [...el.querySelectorAll('li')].map((li) => [li.getAttribute('data-mark'), li.textContent]);
    expect(marks(before)).toEqual([
      ['removed', '−brewline.example/subscriptions'],
      ['kept', '•beanbulletin.example/subscriptions'],
    ]);
    expect(marks(now)).toEqual([
      ['kept', '•beanbulletin.example/subscriptions'],
      ['added', '+cupcompare.example/best'],
    ]);
    expect(before.querySelector('a[href="/dashboard/insights/r-before"]')).not.toBeNull();
    expect(
      container.querySelector(`a[href="/dashboard/prompts/${gone.promptId}"]`)?.textContent,
    ).toBe('All answers');
  });

  it('opens the open row named in the address', async () => {
    state.cell = `${dropped.promptId}:gemini-web`;
    await render();
    expect(text('[data-slot="lost-compare"]')).toContain('Selected · Gemini');
    expect(getLostAnswers.mock.calls[0][1].promptId).toBe(dropped.promptId);
  });

  it('opens New action filled in for the prompt, for those who can add actions', async () => {
    await render();
    const button = container.querySelector<HTMLButtonElement>('[data-action="lost.createAction"]')!;
    await act(async () => button.click());
    expect(container.querySelector('[data-testid="new-action-sheet"]')).not.toBeNull();
    expect(sheet.props?.initial).toEqual({
      title: `Win back “${gone.text}” on ChatGPT`,
      why: 'ChatGPT named us in 7 of 7 answers last week and in none this week. Northbound Roasters took our place.',
      category: 'recover',
      priority: 'high',
      promptIds: [gone.promptId],
    });

    role.canManage = false;
    await render();
    expect(container.querySelector('[data-action="lost.createAction"]')).toBeNull();
  });

  it('puts the row’s question in Chat’s box, unsent', async () => {
    const fill = vi.fn();
    panel.current = { available: true, open: true, fill, toggle: vi.fn() };
    await render();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-action="lost.askWhyRow"]')!.click();
    });
    expect(fill).toHaveBeenCalledWith(
      `Why did we lose our place in ChatGPT's answer to “${gone.text}” this week? Northbound Roasters took our place.`,
    );
  });

  it('says when nothing was lost, and when there is no data yet', async () => {
    await render({ cells: [], lastWeekLost: 0, regained: 0 });
    expect(text('[data-slot="lost-summary"]')).toContain('Nothing lost this week');
    expect(container.querySelector('[data-slot="lost-table"]')).toBeNull();
    expect(container.textContent).toContain('Nothing lost last week');
    await render({ asOf: null, cells: [] });
    expect(container.textContent).toContain('No answers yet.');
  });
});
