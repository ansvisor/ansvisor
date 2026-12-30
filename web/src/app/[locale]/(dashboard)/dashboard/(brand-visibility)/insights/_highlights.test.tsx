import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { BrandChangesResult } from '@/lib/actions/change-alerts';
import type { RivalSignalsResult } from '@/lib/actions/rival-alerts';
import type { ChangeAlert } from '@/lib/change-alerts';
import { Highlights } from './_highlights';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));
const state = vi.hoisted(() => ({
  readUserBrandState: vi.fn(),
  hideCard: vi.fn(),
  showCard: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('@/lib/actions/user-brand-state', () => state);
vi.mock('@/lib/visibility-reads', () => ({ readUserBrandState: state.readUserBrandState }));
vi.mock('sonner', () => ({ toast: { error: state.toast } }));

const NOW = '2026-12-20T09:00:00.000Z';
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 3, 30)).toISOString();

const rivals: RivalSignalsResult = {
  ok: true,
  now: NOW,
  runs: [13, 14, 15, 16, 17, 18, 19, 20].map(day),
  signals: [
    {
      id: 's1',
      kind: 'competitor_crossed',
      competitorId: 'c1',
      competitorName: 'Acme',
      competitorRate: 58,
      brandRate: 56,
      detectedAt: day(15),
      lastDetectedAt: day(20),
      actionId: 'a1',
    },
  ],
};

const change = (id: string, by: number): ChangeAlert => ({
  id,
  day: '2026-12-20',
  platform: 'gemini-web',
  competitorId: null,
  competitorName: null,
  metric: 'visibility',
  window: '3d',
  current: 30,
  baseline: 30 - by,
  change: by,
  currentAnswers: 1240,
});
const changes: BrandChangesResult = {
  ok: true,
  now: NOW,
  alerts: [change('up1', 11), change('up2', 14), change('down1', -12)],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  state.readUserBrandState.mockResolvedValue({ navSeen: {}, focus: [], hidden: {} });
  state.hideCard.mockResolvedValue({ ok: true });
  state.showCard.mockResolvedValue({ ok: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(read: RivalSignalsResult = rivals, moved: BrandChangesResult = changes) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Highlights brandId="b1" rivals={read} changes={moved}>
          <p>SUMMARY</p>
        </Highlights>
      </NextIntlClientProvider>,
    );
  });
}

const card = () => container.querySelector('[data-slot="highlights-card"]');
const eye = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const counts = () => container.querySelector('[data-slot="highlights-counts"]')?.textContent;
const lines = () => container.querySelectorAll('[data-rival-alert], [data-change-alert]').length;

describe('Highlights', () => {
  it('puts the summary and the first two alerts in one card, the rest behind Show more', async () => {
    await render();
    expect(card()!.textContent).toContain('SUMMARY');
    expect(card()!.textContent).toContain('Acme passed you');
    expect(lines()).toBe(2);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="insights.changeAlerts.more"]')!
        .click(),
    );
    expect(lines()).toBe(4);
  });

  it('counts the competitor that passed you with the falls, outside the card', async () => {
    await render();
    expect(counts()).toBe('2 up · 2 down');
    expect(card()!.querySelector('[data-slot="highlights-counts"]')).toBeNull();
  });

  it('hides the card with the eye, keeps its heading and counts, and shows it again', async () => {
    await render();
    await act(async () => eye('Hide highlights')!.click());
    expect(state.hideCard).toHaveBeenCalledWith('b1', 'highlights-hidden', null);
    expect(card()).toBeNull();
    expect(container.textContent).toContain('Highlights');
    expect(counts()).toBe('2 up · 2 down');

    await act(async () => eye('Show highlights')!.click());
    expect(state.showCard).toHaveBeenCalledWith('b1', 'highlights-hidden');
    expect(card()).not.toBeNull();
  });

  it('stays hidden on the next visit, on this device before the answer and on another', async () => {
    window.localStorage.setItem('ansvisor:highlights-hidden:b1', '1');
    state.readUserBrandState.mockReturnValue(new Promise(() => {}));
    await render();
    expect(card()).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    window.localStorage.clear();
    state.readUserBrandState.mockResolvedValue({
      navSeen: {},
      focus: [],
      hidden: { 'highlights-hidden': null },
    });
    await render();
    expect(card()).toBeNull();
  });

  it('goes back, with a toast, when the choice does not save', async () => {
    state.hideCard.mockResolvedValue({ ok: false });
    await render();
    await act(async () => eye('Hide highlights')!.click());
    expect(card()).not.toBeNull();
    expect(state.toast).toHaveBeenCalledWith("Couldn't save your choice");
  });

  it('is the summary alone, with no counts, when nothing moved', async () => {
    await render({ ok: false }, { ok: true, now: NOW, alerts: [] });
    expect(card()!.textContent).toBe('SUMMARY');
    expect(counts()).toBeUndefined();
  });
});
