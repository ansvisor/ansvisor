import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { ContentCalendarRead } from '@/lib/content/calendar';
import ContentCalendarPage from './page';

const getContentCalendar = vi.fn();
const setDraftPlannedOn = vi.fn();
const setOpportunityPlannedOn = vi.fn();
vi.mock('@/lib/actions/content-calendar', () => ({
  getContentCalendar: (...args: unknown[]) => getContentCalendar(...args),
  setDraftPlannedOn: (...args: unknown[]) => setDraftPlannedOn(...args),
  setOpportunityPlannedOn: (...args: unknown[]) => setOpportunityPlannedOn(...args),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
);
vi.mock('sonner', () => ({ toast }));
const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/dashboard/content/calendar',
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push }),
}));
vi.mock('@/components/layout/section-tabs', () => ({
  SectionTabs: ({ section }: { section: string }) => (
    <nav data-testid="content-tabs" data-section={section} />
  ),
}));
const brandState = vi.hoisted(() => ({ activeBrandId: 'brand-1' as string | null }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (selector: (state: typeof brandState) => unknown) => selector(brandState),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const READ: ContentCalendarRead = {
  drafts: [
    {
      id: 'd1',
      title: 'Coffee grind size chart',
      status: 'in_review',
      agent: false,
      authorId: 'a1',
      authorName: 'Mia Kent',
      plannedOn: '2026-12-29',
      publishedAt: null,
    },
    {
      id: 'd2',
      title: 'Pour-over guide',
      status: 'draft',
      agent: true,
      authorId: null,
      authorName: null,
      plannedOn: '2026-12-22',
      publishedAt: null,
    },
    {
      id: 'p1',
      title: 'How fresh should beans be',
      status: 'published',
      agent: false,
      authorId: null,
      authorName: null,
      plannedOn: null,
      publishedAt: '2026-12-21T12:00:00',
    },
  ],
  opportunities: [{ id: 'o1', title: 'Best espresso beans', plannedOn: '2027-01-04', score: 70 }],
  unscheduledDrafts: [],
  unscheduledOpportunities: [{ id: 'o2', title: 'Cold brew picks', plannedOn: null, score: 80 }],
};

let container: HTMLDivElement;
let root: Root;

async function renderPage(gate?: { isLocked: boolean; openUpgrade: () => void }) {
  const page = <ContentCalendarPage />;
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {gate ? (
          <UpgradeDialogContext.Provider
            value={{
              isLocked: gate.isLocked,
              reason: 'ended',
              adminName: null,
              openUpgrade: gate.openUpgrade,
            }}
          >
            {page}
          </UpgradeDialogContext.Provider>
        ) : (
          page
        )}
      </NextIntlClientProvider>,
    );
  });
}

const card = (key: string) =>
  container.querySelector<HTMLElement>(`[data-slot="calendar-item"][data-key="${key}"]`);
const dayOf = (key: string) => card(key)?.closest('[data-day]')?.getAttribute('data-day') ?? null;
const key = async (target: EventTarget, k: string) => {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 12));
  brandState.activeBrandId = 'brand-1';
  window.history.replaceState(null, '', '/dashboard/content/calendar');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  getContentCalendar.mockReset().mockResolvedValue(structuredClone(READ));
  setDraftPlannedOn.mockReset().mockResolvedValue(undefined);
  setOpportunityPlannedOn.mockReset().mockResolvedValue(undefined);
  toast.success.mockReset();
  toast.error.mockReset();
  role.canManage = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('the Content calendar', () => {
  it('reads four whole weeks from this week, as the locale starts them', async () => {
    await renderPage();
    // English starts the week on Sunday.
    expect(getContentCalendar).toHaveBeenCalledWith('brand-1', '2026-12-20', '2027-01-16');
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(28);
  });

  it('puts drafts on their planned day, published pages on their live day, the rest in Unscheduled', async () => {
    await renderPage();
    expect(dayOf('draft:d1')).toBe('2026-12-29');
    expect(dayOf('draft:p1')).toBe('2026-12-21');
    expect(dayOf('opportunity:o1')).toBe('2027-01-04');
    const unscheduled = container.querySelector('[data-slot="calendar-unscheduled"]')!;
    expect(unscheduled.textContent).toContain('Cold brew picks');
  });

  it('marks a draft whose day passed, and locks a published page', async () => {
    await renderPage();
    expect(card('draft:d2')!.textContent).toContain('Past date');
    expect(card('draft:p1')!.getAttribute('draggable')).toBe('false');
    expect(card('draft:p1')!.getAttribute('aria-label')).toContain(
      'Published pages keep the day they went live.',
    );
  });

  it('moves a draft with the keyboard: Space, the arrows, Enter', async () => {
    await renderPage();
    const d1 = card('draft:d1')!;
    await key(d1, ' ');
    expect(container.querySelector('[data-slot="calendar-keyboard-bar"]')).not.toBeNull();
    await key(window, 'ArrowRight');
    await key(window, 'ArrowDown');
    expect(dayOf('draft:d1')).toBe('2027-01-06');
    await key(window, 'Enter');
    expect(setDraftPlannedOn).toHaveBeenCalledWith('brand-1', 'd1', '2027-01-06');
    expect(toast.success).toHaveBeenCalledWith('Planned for Wed, Jan 6.', expect.anything());
    expect(container.querySelector('[data-slot="calendar-keyboard-bar"]')).toBeNull();
  });

  it('puts the card back on Escape without saving', async () => {
    await renderPage();
    await key(card('draft:d1')!, ' ');
    await key(window, 'ArrowLeft');
    await key(window, 'Escape');
    expect(dayOf('draft:d1')).toBe('2026-12-29');
    expect(setDraftPlannedOn).not.toHaveBeenCalled();
  });

  it('puts the card back when the save fails', async () => {
    setDraftPlannedOn.mockRejectedValue(new Error('not_found'));
    await renderPage();
    await key(card('draft:d1')!, ' ');
    await key(window, 'ArrowRight');
    await key(window, 'Enter');
    expect(toast.error).toHaveBeenCalled();
    expect(dayOf('draft:d1')).toBe('2026-12-29');
  });

  it('plans an opportunity from Unscheduled for an admin or manager', async () => {
    await renderPage();
    await key(card('opportunity:o2')!, ' ');
    await key(window, 'Enter');
    // Picked up from Unscheduled, it starts on today.
    expect(setOpportunityPlannedOn).toHaveBeenCalledWith('brand-1', 'o2', '2026-12-23');
    expect(dayOf('opportunity:o2')).toBe('2026-12-23');
  });

  it('leaves opportunities where they are for other members', async () => {
    role.canManage = false;
    await renderPage();
    expect(card('opportunity:o1')!.getAttribute('draggable')).toBe('false');
    await key(card('opportunity:o1')!, ' ');
    expect(container.querySelector('[data-slot="calendar-keyboard-bar"]')).toBeNull();
    expect(card('draft:d1')!.getAttribute('draggable')).toBe('true');
  });

  it('opens the upgrade dialog instead of moving on a read-only workspace', async () => {
    const openUpgrade = vi.fn();
    await renderPage({ isLocked: true, openUpgrade });
    await key(card('draft:d1')!, ' ');
    await key(window, 'ArrowRight');
    await key(window, 'Enter');
    expect(openUpgrade).toHaveBeenCalled();
    expect(setDraftPlannedOn).not.toHaveBeenCalled();
  });

  it('says nothing is planned yet when there is nothing', async () => {
    getContentCalendar.mockResolvedValue({
      drafts: [],
      opportunities: [],
      unscheduledDrafts: [],
      unscheduledOpportunities: [],
    });
    await renderPage();
    expect(container.textContent).toContain('Nothing planned yet');
  });

  it('shows one week in Week and keeps it in the address', async () => {
    await renderPage();
    const week = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
      (b) => b.textContent === 'Week',
    )!;
    await act(async () => week.click());
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(7);
    expect(window.location.search).toBe('?view=week');
  });

  it('asks for a brand when none is open', async () => {
    brandState.activeBrandId = null;
    await renderPage();
    expect(container.textContent).toContain('Select a brand to see its content calendar.');
    expect(getContentCalendar).not.toHaveBeenCalled();
  });
});
