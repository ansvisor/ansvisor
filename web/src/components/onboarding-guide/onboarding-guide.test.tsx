import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { setGuide, type GuideStep } from '@/lib/onboarding/guide';
import type { Brand } from '@/types';
import { useBrandStore } from '@/stores/use-brand-store';

/** The guided start: its card beside the real button, its bar on other pages. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const nav = vi.hoisted(() => ({ path: '', push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push: nav.push }),
}));
const reads = vi.hoisted(() => ({ getTrackingWindow: vi.fn(), getFirstAnswers: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => reads);
vi.mock('@/lib/actions/tracking', () => ({ getJobStatus: vi.fn() }));
vi.mock('@/components/settings/settings-nav', () => ({ useSettingsNav: () => [] }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ role: 'admin', canManage: true, canAdmin: true }),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const { OnboardingGuide } = await import('./onboarding-guide');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  nav.push.mockReset();
  reads.getTrackingWindow.mockReset().mockResolvedValue({ lastRunAt: null });
  window.localStorage.clear();
  useBrandStore.setState({ activeBrandId: 'b1', brands: [] });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 10,
    top: 10,
    width: 40,
    height: 20,
  } as DOMRect);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function show(step: GuideStep | null, path: string, page = '') {
  nav.path = path;
  const main = document.createElement('main');
  main.innerHTML = page;
  document.body.appendChild(main);
  if (step) setGuide('b1', { step, off: false });
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <OnboardingGuide />
      </NextIntlClientProvider>,
    ),
  );
  await act(async () => vi.advanceTimersByTime(600));
}
const look = () => act(async () => vi.advanceTimersByTime(600));
const card = () => document.querySelector('[data-slot="onboarding-guide"]');
const bar = () => document.querySelector('[data-slot="guide-bar"]');
const press = (label: string) =>
  act(async () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click(),
  );
const kept = () => window.localStorage.getItem('ansvisor.guide.b1');

const SUGGESTIONS = '/dashboard/prompts/suggestions';
const TRACKED = '/dashboard/prompts/tracked';
const TABS = '<nav data-guide="visibility-tabs">Tabs</nav><div data-guide="execution">Work</div>';
const LIST =
  '<button data-action="suggestions.findPrompts">Find</button><button data-guide="pick">+</button>';

describe('OnboardingGuide', () => {
  it('shows nothing for a brand whose guide was not started', async () => {
    await show(null, SUGGESTIONS, LIST);
    expect(card()).toBeNull();
    expect(bar()).toBeNull();
  });

  it('goes from finding to picking, and steps aside at the first +', async () => {
    await show('find', SUGGESTIONS, LIST);
    expect(card()!.textContent).toContain('Need more ideas? Start here');
    await press('Next');
    await look();
    expect(card()!.textContent).toContain('Pick the questions that matter most');
    await press('+');
    await look();
    expect(kept()).toBe('tracked');
    expect(card()).toBeNull();
    expect(bar()).toBeNull();
  });

  it('is put away by Skip, its place kept', async () => {
    await show('pick', SUGGESTIONS, LIST);
    await press('Skip');
    expect(kept()).toBe('off:pick');
    expect(card()).toBeNull();
  });

  it('waits under an open window', async () => {
    await show('find', SUGGESTIONS, `${LIST}<div data-slot="dialog-overlay"></div>`);
    expect(card()).toBeNull();
    document.querySelector('[data-slot="dialog-overlay"]')!.remove();
    await look();
    expect(card()).not.toBeNull();
  });

  it('says on other pages that the first results are ready, only once they are', async () => {
    await show('positions', '/dashboard/content');
    expect(bar()).toBeNull();
    reads.getTrackingWindow.mockResolvedValue({ lastRunAt: '2026-12-27T00:00:00Z' });
    await show('positions', '/dashboard/competitors');
    expect(bar()!.textContent).toContain('Your first results are ready');
    await press('Show me');
    expect(nav.push).toHaveBeenCalledWith(TRACKED);
  });

  it('leads a new brand to Tracked only when all its first prompts have results', async () => {
    useBrandStore.setState({
      brands: [{ id: 'b1', createdAt: new Date().toISOString() } as Brand],
    });
    // The first few picks' run is done, the rest are still asked.
    reads.getTrackingWindow.mockResolvedValue({ lastRunAt: '2026-12-27T00:00:00Z' });
    reads.getFirstAnswers.mockResolvedValue({ prompts: 25, answered: 6, ready: false });
    await show('tracked', '/dashboard/content');
    expect(bar()).toBeNull();
    reads.getFirstAnswers.mockResolvedValue({ prompts: 25, answered: 25, ready: true });
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(bar()!.textContent).toContain('Your first results are ready');
    await press('Show me');
    expect(nav.push).toHaveBeenCalledWith(TRACKED);
  });

  it('follows into the side panel, and back when it closes', async () => {
    await show('positions', TRACKED, '<button data-guide="positions">p</button>');
    await press('p');
    const sheet = document.createElement('div');
    sheet.innerHTML =
      '<div data-slot="sheet-overlay"></div><div role="dialog"><a data-guide="answers">See</a></div>';
    document.body.appendChild(sheet);
    await look();
    expect(card()!.textContent).toContain('Read what AI tells your buyers');
    sheet.remove();
    await look();
    await look();
    expect(card()!.textContent).toContain('See where you stand');
  });

  it('has a way on at every step, also one that asks for a press', async () => {
    await show('positions', TRACKED, '<button data-guide="positions">p</button>');
    await press('Next');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/insights');
    expect(window.localStorage.getItem('ansvisor.guide.b1')).toBe('visibility');
  });

  it('shows its card alone when there is nothing to point at', async () => {
    await show('positions', TRACKED);
    expect(card()).toBeNull();
    await act(async () => vi.advanceTimersByTime(3_500));
    expect(card()!.textContent).toContain('See where you stand');
    await press('Next');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/insights');
  });

  it('waits while a window is over the page', async () => {
    await show('positions', TRACKED, '<div data-slot="dialog-overlay"></div>');
    await act(async () => vi.advanceTimersByTime(5_000));
    expect(card()).toBeNull();
  });

  it('brings a button hidden across a wide table into sight', async () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.id === 'table'
        ? new DOMRect(0, 0, 500, 400)
        : new DOMRect(this.dataset.guide ? 700 : 0, 10, 24, 24);
    });
    await show(
      'positions',
      TRACKED,
      '<div id="table" style="overflow-x: auto"><button data-guide="positions">p</button></div>',
    );
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest', inline: 'center' });
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  });

  it('goes back from the work to the score, also from another page', async () => {
    await show('execution', '/dashboard/insights', TABS);
    await look();
    await press('Back');
    await look();
    expect(kept()).toBe('visibility');
    expect(card()!.textContent).toContain('6 of 8');
    expect(nav.push).not.toHaveBeenCalled();

    nav.path = '/dashboard/content';
    await act(async () => setGuide('b1', { step: 'execution', off: false }));
    await look();
    await press('Back');
    expect(kept()).toBe('visibility');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/insights');
  });

  it('goes from the score to the work, then ends on the ways on', async () => {
    useBrandStore.setState({ brands: [{ id: 'b1', name: 'Acme' } as Brand] });
    await show('visibility', '/dashboard/insights', TABS);
    expect(card()!.textContent).toContain('Which pages AI relies on');
    await press('Next');
    await look();
    const work = card()!;
    expect(work.textContent).toContain('7 of 8');
    expect(work.textContent).toContain('Overview, Mentions and Citations show');
    await act(async () =>
      [...work.querySelectorAll('button')]
        .find((b) => b.textContent?.startsWith('Content'))!
        .click(),
    );
    expect(nav.push).toHaveBeenCalledWith('/dashboard/content');
    // No Ask Ansvisor on the pages here: straight to the end.
    const end = document.querySelector('[data-slot="guide-finish"]')!;
    expect(end.textContent).toContain('You’re ready, Acme');
    expect(end.querySelector('[data-item="team"]')).not.toBeNull();
    await press('Open my next step');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/action-center');
    expect(kept()).toBe('off:finish');
  });

  it('opens the Action Center from the work, or leaves the person on the page', async () => {
    await show('execution', '/dashboard/insights', TABS);
    await press('Open Action Center');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/action-center');
    nav.push.mockReset();
    await act(async () => setGuide('b1', { step: 'execution', off: false }));
    await look();
    await press('Keep exploring');
    expect(kept()).toBe('off:execution');
    expect(card()).toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('shows the work soon where there is no left menu, as on a phone', async () => {
    await show('execution', '/dashboard/insights');
    await look();
    expect(card()!.textContent).toContain('7 of 8');
  });
});
