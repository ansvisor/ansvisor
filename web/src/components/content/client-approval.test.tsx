import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { ClientApprovalBadge, ClientApprovalDialog } from './client-approval';

/**
 * Client approval in the editor and the Library (00606): the latest answer
 * as a badge beside the status; the answers with their comments, names and
 * times; and, for Admins and Managers, the links to make (shown once) and
 * turn off.
 */

const getDraftShareLinks = vi.hoisted(() => vi.fn());
const createDraftShareLink = vi.hoisted(() => vi.fn());
const revokeDraftShareLink = vi.hoisted(() => vi.fn());
const getDraftClientReviews = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/content-share', () => ({
  getDraftShareLinks,
  createDraftShareLink,
  revokeDraftShareLink,
  getDraftClientReviews,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const t = messages.contentApproval;
const future = '2099-01-01T00:00:00Z';
const TOKEN = 'A'.repeat(32);
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  getDraftShareLinks.mockResolvedValue([]);
  getDraftClientReviews.mockResolvedValue([]);
  createDraftShareLink.mockResolvedValue({
    ok: true,
    path: `/share/content/${TOKEN}`,
    link: { id: 'l1', createdAt: '2026-12-10T00:00:00Z', expiresAt: future, revokedAt: null },
  });
  revokeDraftShareLink.mockResolvedValue(true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(node: React.ReactNode) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

const dialog = (props: Partial<Parameters<typeof ClientApprovalDialog>[0]> = {}) => (
  <ClientApprovalDialog
    draftId="d1"
    open
    onOpenChange={() => {}}
    canManage
    archived={false}
    {...props}
  />
);

function button(label: string) {
  const found = [...document.body.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`No button ${label}`);
  return found;
}

describe('ClientApprovalBadge', () => {
  it('says Approved or Changes requested, and opens the answers when it can', async () => {
    const open = vi.fn();
    await render(
      <>
        <ClientApprovalBadge approval={{ decision: 'approved', at: '2026-12-10T09:00:00Z' }} />
        <ClientApprovalBadge
          approval={{ decision: 'changes_requested', at: '2026-12-10T09:00:00Z' }}
          onClick={open}
        />
      </>,
    );
    const badges = [...container.querySelectorAll('[data-testid="client-approval-badge"]')];
    expect(badges.map((b) => b.textContent)).toEqual([
      t.decision.approved,
      t.decision.changes_requested,
    ]);
    expect(badges[0].tagName).toBe('SPAN');
    expect(badges[1].tagName).toBe('BUTTON');
    await act(async () => (badges[1] as HTMLButtonElement).click());
    expect(open).toHaveBeenCalled();
  });
});

describe('ClientApprovalDialog', () => {
  it('lists the client’s answers with their comments and names, and passes the latest up', async () => {
    getDraftClientReviews.mockResolvedValue([
      {
        id: 'r2',
        decision: 'changes_requested',
        comment: 'Shorten the intro.',
        reviewerName: 'Ada',
        createdAt: '2026-12-10T09:00:00Z',
      },
      {
        id: 'r1',
        decision: 'approved',
        comment: '',
        reviewerName: null,
        createdAt: '2026-12-09T09:00:00Z',
      },
    ]);
    const onApproval = vi.fn();
    await render(dialog({ onApproval }));
    expect(getDraftClientReviews).toHaveBeenCalledWith('d1');
    const answers = document.body.querySelector('[data-testid="client-answers"]')!;
    const items = [...answers.querySelectorAll('li')].map((li) => li.textContent);
    expect(items[0]).toContain(t.decision.changes_requested);
    expect(items[0]).toContain('Ada ·');
    expect(items[0]).toContain('Shorten the intro.');
    expect(items[1]).toContain(t.decision.approved);
    expect(items[1]).toContain('No name given ·');
    expect(onApproval).toHaveBeenCalledWith({
      decision: 'changes_requested',
      at: '2026-12-10T09:00:00Z',
    });
  });

  it('makes a link for the length picked and shows its address once to copy', async () => {
    await render(dialog());
    expect(document.body.textContent).toContain(t.noAnswers);
    await act(async () => button('7 days').click());
    await act(async () => button(t.create).click());
    expect(createDraftShareLink).toHaveBeenCalledWith('d1', 7);
    const input = document.body.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe(`${window.location.origin}/share/content/${TOKEN}`);
    expect(document.body.textContent).toContain(t.copyNow);
  });

  it('turns a live link off', async () => {
    getDraftShareLinks.mockResolvedValue([
      { id: 'l1', createdAt: '2026-12-10T00:00:00Z', expiresAt: future, revokedAt: null },
    ]);
    await render(dialog());
    await act(async () => button(t.turnOff).click());
    expect(revokeDraftShareLink).toHaveBeenCalledWith('d1', 'l1');
    expect(document.body.textContent).toContain(t.off);
    expect(toast.success).toHaveBeenCalledWith(t.revoked);
  });

  it('says why a link wasn’t made', async () => {
    createDraftShareLink.mockResolvedValue({ ok: false, failure: 'notAllowed' });
    await render(dialog());
    await act(async () => button(t.create).click());
    expect(toast.error).toHaveBeenCalledWith(t.notAllowed);
    expect(document.body.querySelector('input')).toBeNull();
  });

  it('shows only the answers to someone who isn’t a manager', async () => {
    await render(dialog({ canManage: false }));
    expect(getDraftShareLinks).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(t.create);
    expect(document.body.textContent).not.toContain(t.links);
    expect(document.body.textContent).toContain(t.answers);
  });

  it('makes no link for an archived draft', async () => {
    await render(dialog({ archived: true }));
    expect(document.body.textContent).toContain(t.archived);
    expect(document.body.textContent).not.toContain(t.create);
  });
});
