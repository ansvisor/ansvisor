import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { AuditedPage, AuditPageWorkStatus } from '@/lib/actions/audits';

/**
 * Site Audit › Pages' Board: one column per work status, each read from the
 * server a page at a time, and a card's button or chip moving its page on.
 */

const audits = vi.hoisted(() => ({
  getAuditPageColumns: vi.fn(),
  getAuditPages: vi.fn(),
}));
vi.mock('@/lib/actions/audits', () => audits);
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

const { AuditPageBoard } = await import('./_page-board');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const page = (
  key: string,
  workStatus: AuditPageWorkStatus | null,
  day = 10,
  over: Partial<AuditedPage> = {},
): AuditedPage =>
  ({
    key: `acme.com/${key}`,
    host: 'acme.com',
    path: `/${key}`,
    url: `https://acme.com/${key}`,
    auditId: `a-${key}`,
    score: 0.72,
    status: 'good',
    lastAuditedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
    issues: 4,
    workStatus,
    ...over,
  }) as AuditedPage;

// No status holds 25 pages in all; To do and In progress one each; Done none.
const all = Array.from({ length: 25 }, (_, i) => page(`p${i}`, null, 28 - i));
const columnsRead = (columns: { workStatus: string; limit: number }[]) =>
  columns.map(({ workStatus, limit }) => {
    if (workStatus === 'none') return { workStatus, pages: all.slice(0, limit), total: 25 };
    if (workStatus === 'done') return { workStatus, pages: [], total: 0 };
    return {
      workStatus,
      pages: [page(workStatus, workStatus as AuditPageWorkStatus, 5)],
      total: 1,
    };
  });

let container: HTMLDivElement;
let root: Root;
const onStatusChange = vi.fn();

async function render(
  props: { since?: string; version?: number; canSet?: boolean; brandId?: string } = {},
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AuditPageBoard
          brandId={props.brandId ?? 'b1'}
          since={props.since}
          version={props.version ?? 1}
          primaryHost="acme.com"
          onStatusChange={props.canSet === false ? undefined : onStatusChange}
        />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

const column = (key: string) => container.querySelector<HTMLElement>(`[data-column="${key}"]`)!;
const cards = (key: string) => [
  ...column(key).querySelectorAll<HTMLElement>('[data-slot="audit-page-card"]'),
];
const heading = (key: string) => column(key).querySelector('h3')!.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  audits.getAuditPageColumns.mockImplementation(async (_b, columns) => columnsRead(columns));
  audits.getAuditPages.mockImplementation(async (_b, offset, limit) => ({
    pages: all.slice(offset, offset + limit),
    total: 25,
    primaryHost: 'acme.com',
    running: { count: 0, since: null },
  }));
  onStatusChange.mockResolvedValue(true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AuditPageBoard', () => {
  it('reads every column with its count, the pages without a status first', async () => {
    await render({ since: '2026-12-01T00:00:00.000Z' });

    expect(audits.getAuditPageColumns).toHaveBeenCalledWith(
      'b1',
      [
        { workStatus: 'none', limit: 20 },
        { workStatus: 'todo', limit: 20 },
        { workStatus: 'in_progress', limit: 20 },
        { workStatus: 'done', limit: 20 },
      ],
      '2026-12-01T00:00:00.000Z',
    );
    expect(
      [...container.querySelectorAll('[data-column]')].map((c) =>
        heading(c.getAttribute('data-column')!),
      ),
    ).toEqual(['No status25', 'To do1', 'In progress1', 'Done0']);
    expect(cards('none')).toHaveLength(20);
    expect(column('done').textContent).toContain('No pages here');
  });

  it("shows a card's score, issues and last audit, and opens its report", async () => {
    await render();
    const card = cards('todo')[0];
    expect(card.querySelector('[data-slot="audit-page-card-score"]')!.textContent).toBe('Score72');
    expect(card.querySelector('[data-slot="audit-page-card-issues"]')!.textContent).toBe('Issues4');
    const link = card.querySelector<HTMLAnchorElement>('a[data-action="audit.board.open"]')!;
    // A page on the primary domain is shown by its path.
    expect(link.textContent).toBe('/todo');
    expect(link.getAttribute('href')).toBe('/dashboard/audit/a-todo');
  });

  it('shows more of a column from the server', async () => {
    await render();
    const more = column('none').querySelector<HTMLButtonElement>(
      '[data-action="audit.board.more"]',
    )!;
    expect(more.textContent).toBe('Show 5 more');
    await act(async () => more.click());

    expect(audits.getAuditPages).toHaveBeenCalledWith('b1', 20, 20, undefined, 'none');
    expect(cards('none')).toHaveLength(25);
    expect(column('none').querySelector('[data-action="audit.board.more"]')).toBeNull();
  });

  it('moves a card on with its button, at once', async () => {
    let save!: (ok: boolean) => void;
    onStatusChange.mockReturnValue(new Promise<boolean>((resolve) => (save = resolve)));
    await render();
    const first = cards('none')[0];
    const button = first.querySelector<HTMLButtonElement>('[data-action="audit.board.move.none"]')!;
    expect(button.getAttribute('aria-label')).toBe('Add to To do');

    await act(async () => button.click());
    expect(onStatusChange).toHaveBeenCalledWith(all[0], 'todo');
    // all[0] was audited after the To do card, so it comes first.
    expect(cards('todo').map((c) => c.getAttribute('data-page-key'))).toEqual([
      'acme.com/p0',
      'acme.com/todo',
    ]);
    expect(heading('todo')).toBe('To do2');
    expect(heading('none')).toBe('No status24');

    await act(async () => save(true));
    expect(audits.getAuditPageColumns).toHaveBeenCalledTimes(1);
  });

  it('reads the board again when a status is not saved', async () => {
    onStatusChange.mockResolvedValue(false);
    await render();
    const done = cards('in_progress')[0].querySelector<HTMLButtonElement>(
      '[data-action="audit.board.move.in_progress"]',
    )!;
    expect(done.getAttribute('aria-label')).toBe('Mark as Done');
    await act(async () => done.click());
    await act(async () => {});

    expect(audits.getAuditPageColumns).toHaveBeenCalledTimes(2);
    expect(cards('done')).toHaveLength(0);
    expect(cards('in_progress')).toHaveLength(1);
  });

  it("leaves the card where it is when the change didn't run (read-only)", async () => {
    onStatusChange.mockReturnValue(undefined);
    await render();
    const button = cards('todo')[0].querySelector<HTMLButtonElement>(
      '[data-action="audit.board.move.todo"]',
    )!;
    await act(async () => button.click());

    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'acme.com/todo' }),
      'in_progress',
    );
    expect(cards('todo')).toHaveLength(1);
    expect(cards('in_progress')).toHaveLength(1);
  });

  it('sets any status from a card’s chip', async () => {
    await render();
    const chip = cards('todo')[0].querySelector<HTMLButtonElement>(
      'button[aria-label="Set work status"]',
    )!;
    await act(async () => chip.click());
    const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    await act(async () => items.find((item) => item.textContent === 'Done')!.click());

    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'acme.com/todo' }),
      'done',
    );
    expect(cards('done').map((c) => c.getAttribute('data-page-key'))).toEqual(['acme.com/todo']);
  });

  it('has no buttons and a read-only chip for those who cannot set a status', async () => {
    await render({ canSet: false });
    expect(container.querySelector('[data-action^="audit.board.move"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Set work status"]')).toBeNull();
    expect(cards('todo')[0].textContent).toContain('To do');
  });

  it('reads the columns again with the list, keeping the cards shown', async () => {
    await render();
    await act(async () =>
      column('none').querySelector<HTMLButtonElement>('[data-action="audit.board.more"]')!.click(),
    );
    await render({ version: 2 });

    expect(audits.getAuditPageColumns).toHaveBeenLastCalledWith(
      'b1',
      expect.arrayContaining([{ workStatus: 'none', limit: 40 }]),
      undefined,
    );
    expect(cards('none')).toHaveLength(25);
  });

  it('says a failed read in every column, and tries again', async () => {
    audits.getAuditPageColumns.mockRejectedValueOnce(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await render();

    expect(column('todo').textContent).toContain("Couldn't load the board");
    const retry = [...column('none').querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    )!;
    await act(async () => retry.click());
    await act(async () => {});
    expect(cards('none')).toHaveLength(20);
  });
});
