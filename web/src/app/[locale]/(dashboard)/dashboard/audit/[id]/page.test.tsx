import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { AuditResult, AuditSignal } from '@/lib/actions/audits';

/**
 * A Site Audit report (step 9's detail pages): what Chat's side panel sees
 * of it, from the audit the page already read.
 */

const ID = '0b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d';
vi.mock('next/navigation', () => ({ useParams: () => ({ id: ID }) }));
const getAudit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/audits', () => ({
  getAudit,
  runAudit: vi.fn(),
  deleteAudit: vi.fn(),
  recheckGoogleEligibility: vi.fn(),
  sendAuditToActionCenter: vi.fn(),
}));
vi.mock('@/components/audit/audit-report', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AuditReport: () => null,
}));
vi.mock('@/components/audit/use-recent-audit', () => ({
  useRecentAudit: () => ({ askOne: vi.fn() }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({
    guard: (fn: () => void) => fn,
    isLocked: false,
    openUpgrade: vi.fn(),
  }),
}));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));
const { toast } = vi.hoisted(() => ({
  toast: Object.assign(() => {}, { error: vi.fn(), loading: vi.fn(), success: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast }));
const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
}));

const { default: AuditDetailPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const signal = (key: string, category: string, status: AuditSignal['status']): AuditSignal => ({
  key,
  category,
  status,
  score: status === 'pass' ? 1 : 0,
  evidence: {},
  label: key.replace(/-/g, ' '),
  what: null,
  why: null,
  howToFix: null,
  impactTier: 'standard',
});

const audit: AuditResult = {
  id: ID,
  brandId: 'b1',
  url: 'https://northwind.example/pricing',
  finalUrl: null,
  status: 'completed',
  totalScore: 0.63,
  categoryScores: {},
  signalsEvaluated: 4,
  signalsTotal: 4,
  rubricVersion: '1',
  error: null,
  createdAt: '2026-10-17T09:00:00.000Z',
  completedAt: '2026-10-17T09:01:00.000Z',
  // Content's before Structure's in the list: the report shows Structure first.
  signals: [
    signal('author-byline', 'eeat', 'warn'),
    signal('readability', 'content', 'pass'),
    signal('faq-schema', 'structure', 'fail'),
    signal('answer-first', 'content', 'fail'),
  ],
  recommendations: [],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  chatPage.mockClear();
  getAudit.mockReset().mockResolvedValue(audit);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AuditDetailPage />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

describe("what Chat's side panel sees (the owner's plan, step 9's detail pages)", () => {
  it('holds the report open by its id, named by its page, and the checks it fails or warns on, in its order', async () => {
    await render();
    expect(chatPage.mock.lastCall![0]).toEqual({
      pageName: 'Site Audit report',
      view: {
        open: { ref: ID, label: 'https://northwind.example/pricing' },
        rows: [
          { ref: 'faq-schema', label: 'faq schema (failed)' },
          { ref: 'answer-first', label: 'answer first (failed)' },
          { ref: 'author-byline', label: 'author byline (warning)' },
        ],
      },
    });
  });

  it('sends no checks while the audit runs', async () => {
    getAudit.mockResolvedValue({ ...audit, status: 'running', signals: [] });
    await render();
    expect(chatPage.mock.lastCall![0]).toEqual({
      pageName: 'Site Audit report',
      view: { open: { ref: ID, label: 'https://northwind.example/pricing' } },
    });
  });

  it('says nothing while it reads', async () => {
    getAudit.mockReturnValue(new Promise(() => {}));
    await render();
    expect(chatPage.mock.lastCall![0]).toBeNull();
  });
});

describe('an audit that couldn’t read its page', () => {
  const failed = (error: string | null) =>
    getAudit.mockResolvedValue({ ...audit, status: 'failed', signals: [], error });
  const card = () => container.querySelector('[data-testid="audit-failed"]');
  const guide = () =>
    container.querySelector<HTMLAnchorElement>('[data-action="audit.letAnsvisorIn"]');

  it('says the site turned the reader away, with the guide to let Ansvisor in', async () => {
    toast.error.mockClear();
    failed('Failed to fetch page (status 403)');
    await render();
    expect(card()?.textContent).toContain('Your site turned our reader away');
    expect(card()?.textContent).toContain('This audit didn’t use one of your plan’s audits.');
    expect(card()?.textContent).not.toContain('status 403');
    expect(guide()?.href).toBe(
      'https://docs.ansvisor.com/guides/ansvisor-bot#when-site-audit-is-blocked',
    );
    expect(toast.error).toHaveBeenCalledWith('Your site turned our reader away');
  });

  it('says a page isn’t there, without the guide', async () => {
    failed('Failed to fetch page (status 404)');
    await render();
    expect(card()?.textContent).toContain('This page isn’t there');
    expect(guide()).toBeNull();
  });

  it('says the site didn’t answer, without the guide', async () => {
    failed('Failed to fetch page (status 0)');
    await render();
    expect(card()?.textContent).toContain('Your site didn’t answer');
    expect(guide()).toBeNull();
  });

  it('keeps any other error’s own words', async () => {
    failed('The audit was cut short.');
    await render();
    expect(card()?.textContent).toContain('The audit couldn’t finish');
    expect(card()?.textContent).toContain('The audit was cut short.');
  });
});

describe('printing the report (#3628)', () => {
  const saveButton = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Save PDF');

  it('offers Save PDF on a finished report, which opens the browser’s print', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await render();
    act(() => saveButton()!.click());
    expect(print).toHaveBeenCalledOnce();
    expect(container.querySelector('[data-audit-print]')).not.toBeNull();
    expect(container.querySelector('[data-slot="audit-print-header"]')?.textContent).toContain(
      'Audited Oct 17, 2026',
    );
    print.mockRestore();
  });

  it('names the PDF by its page while it prints, and puts the title back after', async () => {
    document.title = 'Ansvisor';
    await render();
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(document.title).toBe('Site Audit report - northwind.example/pricing');
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(document.title).toBe('Ansvisor');
  });

  it('says how long it usually takes and how long it has been running', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      const createdAt = new Date(Date.now() - 75_000).toISOString();
      getAudit.mockResolvedValue({ ...audit, status: 'running', signals: [], createdAt });
      await render();
      expect(container.textContent).toContain('A slow site can take two or three minutes');
      await act(async () => vi.advanceTimersByTime(1000));
      expect(container.querySelector('[data-slot="audit-elapsed"]')!.textContent).toBe('1:16');
    } finally {
      vi.useRealTimers();
    }
  });

  it('has nothing to print while the audit runs', async () => {
    getAudit.mockResolvedValue({ ...audit, status: 'running', signals: [] });
    await render();
    expect(saveButton()).toBeUndefined();
    expect(container.querySelector('[data-audit-print]')).toBeNull();
  });
});
