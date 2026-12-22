import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { AccountExport } from '@/lib/account-export';

/**
 * Settings › Organization › Export your data: the list of the workspace's
 * packages, and the dialog that starts one.
 */

const api = vi.hoisted(() => ({
  listAccountExports: vi.fn(),
  estimateAccountExport: vi.fn(),
  startAccountExport: vi.fn(),
  cancelAccountExport: vi.fn(),
  retryAccountExport: vi.fn(),
  accountExportDownloadUrl: vi.fn(),
}));
vi.mock('@/lib/actions/account-exports', () => api);
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: { brands: { id: string; name: string }[] }) => unknown) =>
    pick({
      brands: [
        { id: 'b1', name: 'Acme' },
        { id: 'b2', name: 'Acme Tea' },
      ],
    }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { AccountExportSection } = await import('./account-export-section');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const row = (over: Partial<AccountExport> = {}): AccountExport => ({
  id: 'e1',
  status: 'ready',
  scope: 'workspace',
  format: 'csv',
  brands: ['Acme', 'Acme Tea'],
  sectionsDone: 40,
  sectionsTotal: 40,
  rowCount: 1_284_310,
  byteSize: 1.1 * 1024 ** 3,
  error: null,
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  readyAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
  requestedBy: 'Ada',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  api.estimateAccountExport.mockResolvedValue({
    ok: true,
    brands: 2,
    answers: 1_300_000,
    bytes: 1.1 * 1024 ** 3,
    email: 'ada@example.com',
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AccountExportSection />
      </NextIntlClientProvider>,
    );
  });
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

describe('AccountExportSection', () => {
  it('lists a ready package with its download, and an empty list says so', async () => {
    api.listAccountExports.mockResolvedValue({ ok: true, exports: [row()] });
    await render();
    expect(container.textContent).toContain('Whole workspace · 2 brands');
    expect(container.textContent).toContain('1,284,310 rows');
    expect(container.textContent).toContain('1.1 GB');
    expect(container.textContent).toContain('Ready');
    expect(button('Download')).toBeTruthy();

    api.listAccountExports.mockResolvedValue({ ok: true, exports: [] });
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).toContain('No exports yet.');
  });

  it('shows a running package’s progress with Cancel, and holds a second export back', async () => {
    api.listAccountExports.mockResolvedValue({
      ok: true,
      exports: [row({ status: 'running', sectionsDone: 10, sectionsTotal: 40 })],
    });
    await render();
    expect(container.textContent).toContain('25% prepared');
    expect(button('Cancel')).toBeTruthy();
    expect(button('Prepare export…')?.disabled).toBe(true);
  });

  it('starts a package of the brands picked', async () => {
    api.listAccountExports.mockResolvedValue({ ok: true, exports: [] });
    api.startAccountExport.mockResolvedValue({
      ok: true,
      export: row({ status: 'queued', scope: 'brands', brands: ['Acme Tea'] }),
    });
    await render();
    await act(async () => button('Prepare export…')!.click());
    expect(document.body.textContent).toContain('We e-mail ada@example.com when it');
    expect(document.body.textContent).toContain('names and e-mails');

    await act(async () => clickChoice('Some brands'));
    expect(document.body.textContent).not.toContain('names and e-mails');
    expect(button('Start export')?.disabled).toBe(true);
    const box = [...document.querySelectorAll('label')]
      .find((l) => l.textContent === 'Acme Tea')!
      .querySelector('button')!;
    await act(async () => box.click());
    await act(async () => button('Start export')!.click());
    expect(api.startAccountExport).toHaveBeenCalledWith({
      scope: 'brands',
      brandIds: ['b2'],
      format: 'csv',
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it('says why a start is refused', async () => {
    api.listAccountExports.mockResolvedValue({ ok: true, exports: [] });
    api.startAccountExport.mockResolvedValue({ ok: false, failure: 'weekly' });
    await render();
    await act(async () => button('Prepare export…')!.click());
    await act(async () => button('Start export')!.click());
    expect(toast.error).toHaveBeenCalledWith('A workspace can make 3 exports in 7 days.');
  });
});

/** A choice card's button, by its title. */
function clickChoice(title: string) {
  [...document.querySelectorAll('[role="radio"]')]
    .find((b) => b.textContent?.startsWith(title))
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}
