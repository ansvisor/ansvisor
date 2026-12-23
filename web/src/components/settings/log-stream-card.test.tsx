import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { CONTACT_SALES_URL } from '@/config/plans';
import type { LogStreamView } from '@/lib/log-stream';

/**
 * Settings › Activity log › Stream to your SIEM (00681, #3488, approved
 * mockup): locked with Contact sales, the way to set one up, the stream
 * with its status, token's last four, figures and deliveries, a failure
 * with what to do, the dialog's token rule, and nothing for non-Admins.
 */

const actions = vi.hoisted(() => ({
  getLogStream: vi.fn(),
  testLogStream: vi.fn(),
  saveLogStream: vi.fn(),
  setLogStreamPaused: vi.fn(),
  retryLogStream: vi.fn(),
  removeLogStream: vi.fn(),
}));
vi.mock('@/lib/actions/log-stream', () => actions);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { LogStreamCard } = await import('./log-stream-card');
const { tokenNeeded } = await import('./log-stream-dialog');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const stream = (over: Partial<LogStreamView> = {}): LogStreamView => ({
  destination: 'splunk',
  url: 'https://splunk.acme.com:8088',
  options: { index: 'security' },
  sources: ['activity', 'scim'],
  status: 'streaming',
  tokenLast4: 'a91f',
  tokenSetAt: '2026-12-23T11:20:00Z',
  tokenSetBy: 'Alex Kim',
  failures: 0,
  failingSince: null,
  lastError: null,
  lastErrorStatus: null,
  lastSuccessAt: new Date(Date.now() - 120_000).toISOString(),
  nextAttemptAt: new Date().toISOString(),
  createdAt: '2026-12-23T11:20:00Z',
  waiting: 0,
  sent24h: { events: 1284, batches: 96 },
  deliveries: [
    {
      at: '2026-12-23T14:06:00Z',
      kind: 'batch',
      events: 12,
      ok: true,
      httpStatus: 200,
      error: null,
      durationMs: 284,
    },
    {
      at: '2026-12-23T11:20:00Z',
      kind: 'test',
      events: 1,
      ok: true,
      httpStatus: 200,
      error: null,
      durationMs: 312,
    },
  ],
  ...over,
});

let container: HTMLDivElement;
let root: Root;

async function render() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <LogStreamCard />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const text = () => container.textContent ?? '';
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(label));

describe('LogStreamCard', () => {
  it('is locked with Contact sales on a plan without it', async () => {
    actions.getLogStream.mockResolvedValue({
      ok: false,
      failure: 'locked',
      requiredPlan: 'enterprise',
    });
    await render();
    expect(text()).toContain('Streaming to a SIEM comes with the Enterprise plan');
    const sales = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Contact sales',
    );
    expect(sales?.getAttribute('href')).toBe(CONTACT_SALES_URL);
  });

  it('shows nothing to someone who isn’t an Admin', async () => {
    actions.getLogStream.mockResolvedValue({ ok: false, failure: 'forbidden' });
    await render();
    expect(text()).toBe('');
  });

  it('offers to set one up when there is none', async () => {
    actions.getLogStream.mockResolvedValue({ ok: true, stream: null });
    await render();
    expect(text()).toContain('No stream set up');
    expect(button('Set up stream')).toBeTruthy();
  });

  it('shows the stream: status, where it goes, the token’s last four, figures and deliveries', async () => {
    actions.getLogStream.mockResolvedValue({ ok: true, stream: stream() });
    await render();
    const t = text();
    expect(t).toContain('Streaming');
    expect(t).toContain('Splunk HEC');
    expect(t).toContain('splunk.acme.com:8088 · security');
    expect(t).toContain('Token ••••a91f');
    expect(t).toContain('1,284');
    expect(t).toContain('in 96 batches');
    expect(t).toContain('Activity + SCIM');
    expect(t).toContain('Up to date');
    expect(t).toContain('Test event · HTTP 200');
    expect(t).not.toContain('Retrying');
  });

  it('says why it is retrying, what waits, and offers the fixes', async () => {
    actions.getLogStream.mockResolvedValue({
      ok: true,
      stream: stream({
        status: 'retrying',
        failures: 5,
        lastError: 'unauthorized',
        lastErrorStatus: 401,
        waiting: 312,
        nextAttemptAt: new Date(Date.now() + 16 * 60_000).toISOString(),
        deliveries: [
          {
            at: '2026-12-23T14:06:00Z',
            kind: 'batch',
            events: 64,
            ok: false,
            httpStatus: 401,
            error: 'unauthorized',
            durationMs: 118,
          },
        ],
      }),
    });
    actions.retryLogStream.mockResolvedValue({ ok: true });
    await render();
    const t = text();
    expect(t).toContain('Splunk has refused the last 5 deliveries: HTTP 401');
    expect(t).toContain('The token is wrong, expired or turned off');
    expect(t).toContain('312 events are waiting and nothing is lost');
    expect(t).toContain('Next try in 16 minutes');
    expect(button('Replace token')).toBeTruthy();
    await act(async () => button('Try again now')!.click());
    expect(actions.retryLogStream).toHaveBeenCalled();
  });

  it('asks before removing', async () => {
    actions.getLogStream.mockResolvedValue({ ok: true, stream: stream() });
    actions.removeLogStream.mockResolvedValue({ ok: true });
    await render();
    await act(async () =>
      (container.querySelector('button[aria-label="Remove"]') as HTMLButtonElement).click(),
    );
    expect(document.body.textContent).toContain('Remove the stream?');
    expect(actions.removeLogStream).not.toHaveBeenCalled();
  });
});

describe('the token rule of the dialog', () => {
  const saved = {
    destination: 'https' as const,
    url: 'https://siem.acme.com/in',
    options: { headerName: 'Authorization' },
  };

  it('asks for it again whenever the place it goes changes, as the API does', () => {
    expect(tokenNeeded(null, saved)).toBe(true);
    expect(tokenNeeded(saved, { ...saved, url: 'https://siem.acme.com/in/' })).toBe(false);
    expect(tokenNeeded(saved, { ...saved, url: 'https://elsewhere.example' })).toBe(true);
    expect(tokenNeeded(saved, { ...saved, options: { headerName: 'X-Key' } })).toBe(true);
    const dd = {
      destination: 'datadog' as const,
      url: 'https://http-intake.logs.datadoghq.eu',
      options: { site: 'datadoghq.eu' as const },
    };
    expect(tokenNeeded(dd, { ...dd, url: '' })).toBe(false);
    expect(tokenNeeded(dd, { ...dd, url: '', options: { site: 'datadoghq.com' } })).toBe(true);
  });
});
