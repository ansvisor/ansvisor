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
  period: 'week',
  days: 7,
  complete: true,
  asOf: '2026-12-08',
  latestDay: '2026-12-08',
  cells: [gone, third, dropped],
  lastWeekLost: 4,
  regained: 2,
  coverage: { nowDays: 7, beforeDays: 7, firstDay: '2026-10-01' },
  storedAt: null,
  preparing: false,
  tooLarge: false,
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

async function render(over: Partial<LostPrompts> = {}, today = '2026-12-09') {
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
          today={today}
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

describe('Lost', () => {
  it('sums the 7 days up: spots, prompts, who took the most, where, and the earlier’s back', async () => {
    await render();
    expect(text('[data-slot="lost-summary"]')).toContain(
      'In the last 7 days you lost 3 spots in AI answers, on 3 prompts. Northbound Roasters took 2 of them. Most on ChatGPT (2).',
    );
    expect(text('[data-slot="lost-range"]')).toBe('Dec 2 – Dec 8, against Nov 25 – Dec 1');
    expect(text('[data-slot="lost-summary"]')).toContain(
      '2 of the 4 spots lost in the 7 days before are back',
    );
    expect(text('[data-slot="lost-summary"]')).not.toContain('Counted at');
    expect(container.textContent).toContain('Spots lost');
    expect(container.textContent).toContain('3 prompts · 4 in the 7 days before');
    expect(container.textContent).toContain('Won back');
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
      days: 7,
      region: null,
      rivalName: 'Northbound Roasters',
    });
    const before = container.querySelector('[data-slot="lost-answer-before"]')!;
    const now = container.querySelector('[data-slot="lost-answer-now"]')!;
    // Each header names its window, then the day of the answer shown.
    expect(before.querySelector('p')?.textContent).toBe('7 days before · Nov 25 – Dec 1 · Dec 1');
    expect(now.querySelector('p')?.textContent).toBe('Last 7 days · Dec 2 – Dec 8 · Dec 8');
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
      why: 'ChatGPT named us in 7 of 7 answers in the 7 days before (Nov 25 – Dec 1) and in none in the last 7 days (Dec 2 – Dec 8). Northbound Roasters took our place.',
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
      `Why did we lose our place in ChatGPT's answer to “${gone.text}” in the last 7 days? Northbound Roasters took our place.`,
    );
  });

  it('says when nothing was lost, and when there is no data yet', async () => {
    await render({ cells: [], lastWeekLost: 0, regained: 0 });
    expect(text('[data-slot="lost-summary"]')).toContain(
      'Nothing lost: every prompt that named you in the 7 days before still does in the last 7 days',
    );
    expect(container.querySelector('[data-slot="lost-table"]')).toBeNull();
    expect(container.textContent).toContain('Nothing lost in the 7 days before');
    await render({ asOf: null, cells: [] });
    expect(container.textContent).toContain('No answers yet.');
  });
});

describe('Lost by period', () => {
  const day: Partial<LostPrompts> = {
    period: 'day',
    days: 1,
    asOf: '2026-12-09',
    latestDay: '2026-12-09',
    coverage: { nowDays: 1, beforeDays: 1, firstDay: '2026-10-01' },
  };

  it('compares today with yesterday, and the answers of those two days', async () => {
    await render(day);
    expect(text('[data-slot="lost-summary"]')).toContain(
      'Today you lost 3 spots in AI answers, on 3 prompts.',
    );
    expect(text('[data-slot="lost-range"]')).toBe('Dec 9, against Dec 8');
    expect(text('[data-slot="lost-summary"]')).not.toContain("Today's run isn't in yet");
    expect(container.textContent).toContain('3 prompts · 4 yesterday');
    await act(async () => {});
    expect(getLostAnswers.mock.calls[0][1]).toMatchObject({ asOf: '2026-12-09', days: 1 });
    // A day's header names the day once: the answer is from that day.
    const header = (side: string) =>
      container.querySelector(`[data-slot="lost-answer-${side}"] p`)?.textContent;
    expect(header('before')).toBe('Yesterday · Dec 8');
    expect(header('now')).toBe('Today · Dec 9');
  });

  it('names the latest day when today’s run isn’t in yet', async () => {
    await render({ ...day, asOf: '2026-12-08', latestDay: '2026-12-08' });
    expect(text('[data-slot="lost-summary"]')).toContain('On Dec 8 you lost 3 spots');
    expect(text('[data-slot="lost-summary"]')).toContain(
      "Today's run isn't in yet: Dec 8 is the latest day tracked.",
    );
    expect(text('[data-slot="lost-range"]')).toBe('Dec 8, against Dec 7');
  });

  it('compares 30 days with the 30 before, and says when they were counted', async () => {
    await render({
      period: 'month',
      days: 30,
      coverage: { nowDays: 30, beforeDays: 30, firstDay: '2026-09-01' },
      storedAt: '2026-12-09T06:00:00Z',
    });
    expect(text('[data-slot="lost-summary"]')).toContain(
      'In the last 30 days you lost 3 spots in AI answers',
    );
    expect(text('[data-slot="lost-range"]')).toBe('Nov 9 – Dec 8, against Oct 10 – Nov 8');
    expect(text('[data-slot="lost-summary"]')).toContain('Counted at Dec 9');
    expect(text('[data-slot="lost-summary"]')).not.toContain('earlier days hold answers');
  });

  it('says how many earlier days hold answers when some don’t', async () => {
    await render({ coverage: { nowDays: 7, beforeDays: 5, firstDay: '2026-11-27' } });
    expect(text('[data-slot="lost-summary"]')).toContain('5 of the 7 earlier days hold answers.');
    expect(container.querySelector('[data-slot="lost-table"]')).not.toBeNull();
  });

  it('lists no losses when the earlier window holds too little to compare', async () => {
    await render({
      period: 'month',
      days: 30,
      coverage: { nowDays: 30, beforeDays: 9, firstDay: '2026-10-31' },
    });
    expect(text('[data-slot="lost-coverage"]')).toBe(
      'Too little to compare: only 9 of the 30 earlier days (Oct 10 – Nov 8) hold answers, as tracking began on Oct 31. Pick a shorter period.',
    );
    expect(container.querySelector('[data-slot="lost-table"]')).toBeNull();
    expect(container.textContent).not.toContain('you lost');

    await render({ coverage: { nowDays: 6, beforeDays: 0, firstDay: '2026-12-03' } });
    expect(text('[data-slot="lost-coverage"]')).toBe(
      'Nothing to compare yet: there are no answers in the 7 days before (Nov 25 – Dec 1). Tracking began on Dec 3.',
    );
    expect(container.querySelector('[data-slot="lost-table"]')).toBeNull();
  });

  it('gives no reason for earlier days without answers when tracking began before them', async () => {
    await render({ coverage: { nowDays: 3, beforeDays: 2, firstDay: '2026-11-12' } });
    expect(text('[data-slot="lost-coverage"]')).toBe(
      'Too little to compare: only 2 of the 7 earlier days (Nov 25 – Dec 1) hold answers.',
    );
    expect(container.querySelector('[data-slot="lost-table"]')).toBeNull();

    // Tracking began on the earlier window's first day: its other days are gaps too.
    await render({ coverage: { nowDays: 7, beforeDays: 3, firstDay: '2026-11-25' } });
    expect(text('[data-slot="lost-coverage"]')).toBe(
      'Too little to compare: only 3 of the 7 earlier days (Nov 25 – Dec 1) hold answers.',
    );

    await render({
      period: 'day',
      days: 1,
      asOf: '2026-12-09',
      latestDay: '2026-12-09',
      coverage: { nowDays: 1, beforeDays: 0, firstDay: '2026-11-12' },
    });
    expect(text('[data-slot="lost-coverage"]')).toBe(
      'Nothing to compare yet: there are no answers yesterday (Dec 8).',
    );

    // No first day known: no reason either, rather than a dash.
    await render({ coverage: { nowDays: 7, beforeDays: 0, firstDay: null } });
    expect(text('[data-slot="lost-coverage"]')).toBe(
      'Nothing to compare yet: there are no answers in the 7 days before (Nov 25 – Dec 1).',
    );
  });

  it('says when a large brand’s 30 days are being counted, or can’t take a filter', async () => {
    await render({ period: 'month', days: 30, asOf: null, cells: [], preparing: true });
    expect(container.textContent).toContain('The 30 days are being counted for this brand.');
    await render({ period: 'month', days: 30, asOf: null, cells: [], tooLarge: true });
    expect(container.textContent).toContain(
      'With a country or topic, 30 days are compared for brands with up to 1,000 prompts.',
    );
  });
});

describe('pictures', () => {
  const pictures = () => container.querySelectorAll('[data-action="card.saveImage"]').length;

  it('are of the figures, the list and the two answers', async () => {
    await render();
    expect(pictures()).toBe(3);
  });

  it('leave out what has nothing to show', async () => {
    getLostAnswers.mockResolvedValue(null);
    await render();
    expect(pictures()).toBe(2);
    state.engine = 'gemini-web';
    state.rival = 'Northbound Roasters';
    await render();
    expect(rows()).toEqual([]);
    expect(pictures()).toBe(1);
  });
});
