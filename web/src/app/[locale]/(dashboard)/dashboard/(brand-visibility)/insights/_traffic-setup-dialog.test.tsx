import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { TrafficSources } from '@/lib/actions/traffic';
import { TrafficSetupDialog } from './_traffic-setup-dialog';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  getTrafficSources: vi.fn(),
  canManage: true,
}));
vi.mock('@/lib/traffic-reads', () => ({ getTrafficSources: mocks.getTrafficSources }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: mocks.canManage }),
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: unknown) => unknown) =>
    pick({
      getActiveBrand: () => ({
        id: 'b1',
        trackingCode: 'abc123',
        domains: [{ domain: 'acme.com', isPrimary: true }],
        conversionsEnabled: false,
        surveyEnabled: false,
      }),
    }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
// AI Traffic's own pieces have their tests: here, what the dialog hands them.
vi.mock('../../traffic/_sources-strip', () => ({
  GoogleSource: ({
    provider,
    pitch,
    canConnect,
  }: {
    provider: string;
    pitch: string;
    canConnect: boolean;
  }) => (
    <div data-provider={provider} data-can-connect={String(canConnect)}>
      {pitch}
    </div>
  ),
}));
vi.mock('../../traffic/_snippet-code', () => ({
  SnippetDialog: ({ open }: { open: boolean }) => (open ? <div>SNIPPET CODE</div> : null),
}));

const google = {
  configured: true,
  connected: false,
  mapped: false,
  firstDataAt: null,
  lastDataAt: null,
  property: null,
};
const SOURCES: TrafficSources = {
  snippetLastVisitAt: null,
  snippetFoundAt: null,
  snippetCheckedAt: null,
  ga: google,
  gsc: google,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mocks.canManage = true;
  mocks.getTrafficSources.mockResolvedValue(SOURCES);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

async function render(open = true) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TrafficSetupDialog
          brandId="b1"
          open={open}
          onOpenChange={() => {}}
          onConnected={() => {}}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe('TrafficSetupDialog', () => {
  it('reads nothing while closed', async () => {
    await render(false);
    expect(mocks.getTrafficSources).not.toHaveBeenCalled();
  });

  it('shows the three ways to turn tracking on, each with what it adds', async () => {
    await render();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Turn on AI traffic tracking');
    expect(text).toContain('Tracking snippet');
    expect(text).toContain("AI visits page by page, as they happen. Add it to your site's head");
    expect(text).toContain('AI visits on days the snippet has none');
    expect(text).toContain('Google clicks and the pages where AI answers may be taking them.');
    expect(document.querySelector('[data-provider="google-analytics"]')).not.toBeNull();
    expect(document.querySelector('[data-provider="google-search-console"]')).not.toBeNull();
    expect(text).toContain('Visits show on this card within a day of the first one.');
    expect(document.querySelector('a[href="/dashboard/traffic"]')?.textContent).toBe(
      'Open AI Traffic',
    );

    // Install opens the snippet's code, to copy or e-mail to a developer.
    const install = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Install',
    );
    await act(async () => install!.click());
    expect(document.body.textContent).toContain('SNIPPET CODE');
  });

  it('tells someone who cannot connect a source who can', async () => {
    mocks.canManage = false;
    await render();
    expect(document.body.textContent).toContain('Only admins and managers can connect a source.');
    expect(
      document
        .querySelector('[data-provider="google-analytics"]')
        ?.getAttribute('data-can-connect'),
    ).toBe('false');
  });
});
