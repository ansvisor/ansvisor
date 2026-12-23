import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { ReportShareDialog } from './report-share-dialog';

/**
 * Sharing a report (00599): pick how long the link lasts, make it, copy its
 * address (shown once), and turn a live link off.
 */

const getReportShareLinks = vi.hoisted(() => vi.fn());
const createReportShareLink = vi.hoisted(() => vi.fn());
const revokeReportShareLink = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/report-share', () => ({
  getReportShareLinks,
  createReportShareLink,
  revokeReportShareLink,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const t = messages.reportShare;
const future = '2099-01-01T00:00:00Z';
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  getReportShareLinks.mockResolvedValue([]);
  createReportShareLink.mockResolvedValue({
    ok: true,
    path: `/share/report/${'A'.repeat(32)}`,
    link: { id: 'l1', createdAt: '2026-12-10T00:00:00Z', expiresAt: future, revokedAt: null },
  });
  revokeReportShareLink.mockResolvedValue(true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(pitchDeletesAt: Date | null = null) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ReportShareDialog
          reportId="r1"
          open
          onOpenChange={() => {}}
          pitchDeletesAt={pitchDeletesAt}
        />
      </NextIntlClientProvider>,
    );
  });
}

function button(label: string) {
  const found = [...document.body.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`No button ${label}`);
  return found;
}

describe('ReportShareDialog', () => {
  it('makes a link for the length picked and shows its address to copy', async () => {
    await render();
    expect(getReportShareLinks).toHaveBeenCalledWith('r1');
    expect(document.body.textContent).toContain(t.none);
    await act(async () => button('7 days').click());
    await act(async () => button(t.create).click());
    expect(createReportShareLink).toHaveBeenCalledWith('r1', 7);
    const input = document.body.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe(`${window.location.origin}/share/report/${'A'.repeat(32)}`);
    expect(document.body.textContent).toContain(t.copyNow);
  });

  it('turns a live link off', async () => {
    getReportShareLinks.mockResolvedValue([
      { id: 'l1', createdAt: '2026-12-10T00:00:00Z', expiresAt: future, revokedAt: null },
    ]);
    await render();
    await act(async () => button(t.turnOff).click());
    expect(revokeReportShareLink).toHaveBeenCalledWith('r1', 'l1');
    expect(document.body.textContent).toContain(t.off);
    expect(toast.success).toHaveBeenCalledWith(t.revoked);
  });

  it('says why a link wasn’t made for someone not allowed', async () => {
    createReportShareLink.mockResolvedValue({ ok: false, failure: 'notAllowed' });
    await render();
    await act(async () => button(t.create).click());
    expect(toast.error).toHaveBeenCalledWith(t.notAllowed);
    expect(document.body.querySelector('input')).toBeNull();
  });

  it('offers a pitch’s report the lengths ending before it is deleted, then Until that day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
    try {
      await render(new Date('2027-01-10T10:00:00Z'));
      const labels = [...document.body.querySelectorAll('button[aria-pressed]')].map((b) =>
        b.textContent?.trim(),
      );
      expect(labels).toEqual(['7 days', 'Until Jan 10, 2027']);
      // Picked first; the server ends the link on that day.
      expect(button('Until Jan 10, 2027').getAttribute('aria-pressed')).toBe('true');
      await act(async () => button(t.create).click());
      expect(createReportShareLink).toHaveBeenCalledWith('r1', 90);
    } finally {
      vi.useRealTimers();
    }
  });
});
