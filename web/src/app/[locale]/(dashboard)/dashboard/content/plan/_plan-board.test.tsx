import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { PlanDraft, PlanRow } from '@/lib/content/plan';

vi.mock('@/components/layout/menu-dot', () => ({
  useDotViewer: () => ({ canAct: true, demo: false, ended: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const { PlanBoard } = await import('./_plan-board');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (n: number, over: Partial<PlanRow> = {}): PlanRow => ({
  key: `opportunity:o${n}`,
  action: 'create',
  title: `New page ${n}`,
  page: null,
  pageType: null,
  why: { kind: 'opportunity', prompts: 2 },
  source: 'opportunity',
  score: 60,
  scoreParts: [],
  opportunityId: `o${n}`,
  draft: null,
  priority: false,
  ...over,
});
const draft = (status: PlanDraft['status'], over: Partial<PlanDraft> = {}): PlanDraft => ({
  id: 'd1',
  author: 'agent',
  isMine: false,
  method: 'create',
  opportunityId: null,
  sourceUrl: null,
  actionId: null,
  status,
  assignee: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const handlers = {
  onStart: vi.fn(),
  onAssign: vi.fn(),
  onPriority: vi.fn(),
  onHide: vi.fn(),
};

async function render(rows: PlanRow[], canManage = true) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PlanBoard rows={rows} canManage={canManage} {...handlers} />
      </NextIntlClientProvider>,
    );
  });
}

const column = (key: string) => container.querySelector<HTMLElement>(`[data-column="${key}"]`)!;
const cards = (key: string) => column(key).querySelectorAll('[data-slot="plan-card"]');

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PlanBoard', () => {
  it('titles the columns by the step of a draft, with a line on what each holds', async () => {
    await render([]);
    expect([...container.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Not started0',
      'In progress0',
      'In review0',
      'Ready0',
    ]);
    expect(column('not_started').textContent).toContain('No draft yet');
    expect(column('ready').textContent).toContain('Nothing here');
    expect(container.textContent).toContain('A card moves as its draft does');
  });

  it('shows 20 cards in a column, then Show more adds the rest', async () => {
    await render(Array.from({ length: 25 }, (_, i) => row(i + 1)));
    expect(cards('not_started')).toHaveLength(20);
    const more = column('not_started').querySelector<HTMLButtonElement>(
      '[data-action="plan.board.more"]',
    )!;
    expect(more.textContent).toBe('Show 5 more');
    await act(async () => more.click());
    expect(cards('not_started')).toHaveLength(25);
  });

  it('numbers each card as the list does, tags a priority, and shows who writes a draft', async () => {
    await render([
      row(1, { priority: true }),
      row(2, { draft: draft('draft', { author: 'agent' }) }),
      row(3, {
        draft: draft('ready', { id: 'd3', assignee: { id: 'u1', name: 'Sam Doe' } }),
      }),
    ]);
    const [first] = cards('not_started');
    expect(first.textContent).toContain('#1');
    expect(first.textContent).toContain('Priority');
    expect(cards('draft')[0].textContent).toContain('#2');
    expect(cards('draft')[0].textContent).toContain('Agent');
    expect(cards('ready')[0].textContent).toContain('Sam Doe');
    expect(cards('ready')[0].querySelector('a')!.getAttribute('href')).toBe(
      '/dashboard/content/editor/d3',
    );
  });

  it("starts a row with no draft from its card's button, named by its action", async () => {
    const protect = row(4, { action: 'protect', key: 'page:a', page: 'https://a.example/x' });
    await render([row(1), protect]);
    const startOf = (i: number) => [...cards('not_started')[i].querySelectorAll('button')].at(-1)!;
    expect(startOf(0).textContent).toBe('Create');
    expect(startOf(1).textContent).toBe('View');
    await act(async () => startOf(1).click());
    expect(handlers.onStart).toHaveBeenCalledExactlyOnceWith(protect);
  });
});
