import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { MINE, openWeekStep, setWeek } from '@/lib/onboarding/first-week-place';
import type { FirstWeekFacts } from '@/lib/onboarding/first-week';
import type { Brand } from '@/types';
import { useBrandStore } from '@/stores/use-brand-store';

/** A new brand's first week: its bar over every page, and the cards of the step being done. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const nav = vi.hoisted(() => ({ path: '', push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push: nav.push }),
}));
const reads = vi.hoisted(() => ({ getFirstWeek: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => reads);
const mark = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/first-week', () => ({ markFirstWeekStep: mark }));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPanel: () => ({ setup: { enabled: true } }),
}));
vi.mock('@/components/settings/settings-nav', () => ({ useSettingsNav: () => [] }));
const who = vi.hoisted(() => ({ role: 'admin', canManage: true, canAdmin: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => who }));
const plan = vi.hoisted(() => ({ isCloud: true, noCardTrial: true, trialCardSaved: false }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ isLocked: false }),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const { FACTS_POLL_MS, FirstWeek } = await import('./first-week');
const { NoKeywordList } = await import('./no-keyword-list');

const NOTHING: FirstWeekFacts = {
  tracked: 0,
  goal: 50,
  keywords: false,
  explored: false,
  optimized: false,
  created: false,
  faq: false,
  audited: false,
  gsc: false,
  ga: false,
  visits: false,
  catalog: true,
  team: false,
  marked: [],
};
const SUGGESTIONS = '/dashboard/prompts/suggestions';
const TRACKED = '/dashboard/prompts/tracked';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  plan.noCardTrial = true;
  nav.push.mockReset();
  mark.mockReset().mockResolvedValue({ ok: true });
  reads.getFirstWeek.mockReset().mockResolvedValue(NOTHING);
  who.canManage = true;
  who.canAdmin = true;
  setWeek('b1', { off: false, step: null, stop: 0, quiet: false, marked: [] });
  setWeek(MINE, { marked: [] });
  useBrandStore.setState({
    activeBrandId: 'b1',
    loaded: true,
    brands: [{ id: 'b1', createdAt: new Date().toISOString() } as Brand],
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 10,
    top: 10,
    right: 50,
    bottom: 30,
    width: 40,
    height: 20,
  } as DOMRect);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** In parts: what one look finds, the next draws beside. */
async function wait(ms = 900) {
  for (let left = ms; left > 0; left -= 300)
    await act(async () => vi.advanceTimersByTimeAsync(Math.min(left, 300)));
}
async function show(path: string, page = '', more: React.ReactNode = null) {
  nav.path = path;
  document.querySelector('main')?.remove();
  const main = document.createElement('main');
  main.innerHTML = page;
  document.body.appendChild(main);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FirstWeek key={path} />
        {more}
      </NextIntlClientProvider>,
    ),
  );
  await wait();
}
const bar = () => document.querySelector('[data-slot="first-week"]');
const card = () => document.querySelector('[data-slot="onboarding-guide"]');
const current = () => bar()?.querySelector('[aria-current="step"]')?.getAttribute('data-week-step');
const ticked = () =>
  [...bar()!.querySelectorAll('[data-done]')].map((el) => el.getAttribute('data-week-step'));
const find = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const press = (label: string) => act(async () => find(label)!.click());

describe('FirstWeek', () => {
  it('shows twelve steps to a new brand, the first one next', async () => {
    await show('/dashboard/insights');
    expect(bar()!.querySelectorAll('[data-week-step]')).toHaveLength(12);
    expect(current()).toBe('tracked');
    expect(card()).toBeNull();
    await press('Continue');
    expect(nav.push).toHaveBeenCalledWith(TRACKED);
  });

  it("is not there for an older brand, the demo, or someone who can't do the steps", async () => {
    const brand = (more: Partial<Brand>) =>
      useBrandStore.setState({
        brands: [{ id: 'b1', createdAt: new Date().toISOString(), ...more } as Brand],
      });
    brand({ createdAt: '2026-01-01T00:00:00Z' });
    await show('/dashboard/insights');
    expect(bar()).toBeNull();
    brand({ isDemo: true });
    await show('/dashboard/content');
    expect(bar()).toBeNull();
    brand({});
    who.canManage = false;
    await show('/dashboard/audit');
    expect(bar()).toBeNull();
    expect(reads.getFirstWeek).not.toHaveBeenCalled();
  });

  it('ticks what the brand has done, and goes past it', async () => {
    reads.getFirstWeek.mockResolvedValue({ ...NOTHING, tracked: 50, audited: true });
    await show('/dashboard/insights');
    expect(ticked()).toEqual(['suggestions', 'keywords', 'audit']);
    expect(current()).toBe('tracked');
  });

  it('offers an admin the team’s settings once every step is done, beside Finish', async () => {
    plan.noCardTrial = false;
    reads.getFirstWeek.mockResolvedValue({
      tracked: 50,
      goal: 50,
      keywords: true,
      explored: true,
      optimized: true,
      created: true,
      faq: true,
      audited: true,
      gsc: true,
      ga: true,
      visits: true,
      catalog: true,
      team: true,
      marked: ['tracked', 'overview', 'plan'],
    });
    await show('/dashboard/insights');
    expect(find('Settings for your team')).toBeUndefined();
    setWeek('mine', { marked: ['chat', 'menu'] });
    await wait();
    expect(ticked()).toHaveLength(12);
    expect(find('Finish')).toBeDefined();
    await press('Settings for your team');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/guide?area=team');
    // It stays until Finish.
    expect(bar()).not.toBeNull();
    who.canAdmin = false;
    await show('/dashboard/content');
    expect(find('Finish')).toBeDefined();
    expect(find('Settings for your team')).toBeUndefined();
  });

  it('lights one real button at a time, and pressing it goes on', async () => {
    reads.getFirstWeek.mockResolvedValue({ ...NOTHING, tracked: 25 });
    openWeekStep('b1', 'suggestions');
    await show(
      SUGGESTIONS,
      '<button data-guide="pick">+</button><p data-slot="first-prompts"></p>',
    );
    expect(card()!.textContent).toContain('Press here: +');
    await press('+');
    await wait();
    expect(card()!.textContent).toContain('You can add 25 more prompts');
    // The last one isn't on the page: nothing is lit, and the bar still leads on.
    await press('Next');
    await wait();
    expect(card()).toBeNull();
    expect(bar()!.textContent).toContain('Next step');
  });

  it('starts at the run of the setup’s own prompts, or at the filters once it is over', async () => {
    openWeekStep('b1', 'tracked');
    const filters = '<div data-filter-line="">Filters</div>';
    await show(TRACKED, `<div data-slot="first-run-live"></div>${filters}`);
    expect(card()!.textContent).toContain('Your questions are being asked now');
    await show(TRACKED, filters);
    await wait(3_500);
    expect(card()!.textContent).toContain('Narrow it down with filters');
  });

  it('says the first ranking at once on a brand with no trend yet', async () => {
    openWeekStep('b1', 'overview');
    setWeek('b1', { stop: 2 });
    await show('/dashboard/insights', '<div data-slot="first-measurement"></div>');
    expect(card()!.textContent).toContain('Your first ranking');
  });

  it('waits for a part, then goes to a later one that is there', async () => {
    openWeekStep('b1', 'tracked');
    await show(TRACKED, '<button data-guide="positions">See</button>');
    expect(card()).toBeNull();
    await wait(3_500);
    expect(card()!.textContent).toContain('Every row is one question');
  });

  it('marks a step that was gone through, for the whole team, and moves to the next', async () => {
    openWeekStep('b1', 'overview');
    setWeek('b1', { stop: 2 });
    await show('/dashboard/insights', '<div data-slot="rivals-card"></div>');
    await press('Got it');
    expect(mark).toHaveBeenCalledWith('b1', 'overview', 'done');
    expect(ticked()).toContain('overview');
    expect(current()).toBe('explore');
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('moves on by itself once the step is done', async () => {
    openWeekStep('b1', 'suggestions');
    await show(SUGGESTIONS);
    expect(current()).toBe('suggestions');
    reads.getFirstWeek.mockResolvedValue({ ...NOTHING, tracked: 50 });
    await wait(FACTS_POLL_MS);
    expect(current()).toBe('overview');
  });

  it('stays on a done step opened again to look at', async () => {
    reads.getFirstWeek.mockResolvedValue({ ...NOTHING, tracked: 50 });
    openWeekStep('b1', 'suggestions');
    await show(SUGGESTIONS);
    await wait(FACTS_POLL_MS);
    expect(current()).toBe('suggestions');
  });

  it('goes from an opportunity to the buttons in its panel', async () => {
    openWeekStep('b1', 'content');
    await show(
      '/dashboard/content',
      '<button data-guide="new-opportunities">New</button><button data-guide="opportunity">Idea</button>',
    );
    expect(card()!.textContent).toContain('New ideas start here');
    await press('Next');
    await wait();
    expect(card()!.textContent).toContain('Open an opportunity');
    document
      .querySelector('main')!
      .insertAdjacentHTML('beforeend', '<button data-guide="opportunity-brief">Brief</button>');
    await press('Idea');
    await wait();
    expect(card()!.textContent).toContain('“Build brief” lists');
  });

  const WINDOW =
    '<div role="dialog" data-slot="keyword-import-dialog"><textarea></textarea><button data-action="suggestions.groupKeywords" disabled>Group</button></div>';

  it('keeps Next off until the box has something in it, and the window it is in lit', async () => {
    openWeekStep('b1', 'keywords');
    await show(SUGGESTIONS, WINDOW);
    const next = () =>
      [...card()!.querySelectorAll('button')].find((b) => b.textContent === 'Next')!;
    expect(next().disabled).toBe(true);
    expect(document.querySelector('[data-slot="guide-around"]')).not.toBeNull();
    document.querySelector('textarea')!.value = 'running shoes';
    await wait();
    expect(next().disabled).toBe(false);
  });

  it('goes back to the box, and Next presses the button that groups the words', async () => {
    openWeekStep('b1', 'keywords');
    await show(SUGGESTIONS, WINDOW.replace(' disabled', ''));
    expect(find('Back')).toBeUndefined();
    document.querySelector('textarea')!.value = 'running shoes';
    await wait();
    await press('Next');
    await wait();
    // Nothing after it is there yet: no Skip, which would only put the card away.
    expect(find('Skip')).toBeUndefined();
    await press('Back');
    await wait();
    expect(document.querySelector('textarea')!.value).toBe('running shoes');
    expect(card()!.textContent).toContain('1 / 3');
    await press('Next');
    await wait();
    const grouped = vi.fn();
    document
      .querySelector('[data-action="suggestions.groupKeywords"]')!
      .addEventListener('click', grouped);
    await press('Next');
    expect(grouped).toHaveBeenCalledOnce();
  });

  it('comes back to the press whose window was closed again', async () => {
    openWeekStep('b1', 'tracked');
    setWeek('b1', { stop: 2 });
    await show(TRACKED, '<button data-guide="positions">See</button>');
    expect(card()).toBeNull();
    await wait(3_500);
    expect(card()!.textContent).toContain('2 / 3');
  });

  it('lights nothing under an open menu, which would look switched off', async () => {
    openWeekStep('b1', 'suggestions');
    await show(SUGGESTIONS, '<button data-guide="pick">+</button>');
    expect(card()).not.toBeNull();
    document.body.insertAdjacentHTML('beforeend', '<div data-slot="popover-content"></div>');
    await wait();
    expect(card()).toBeNull();
    document.querySelector('[data-slot="popover-content"]')!.remove();
    await wait();
    expect(card()).not.toBeNull();
  });

  const AUDIT = '/dashboard/audit';
  const FIELD =
    '<div data-guide="audit-run"><input type="url" /><button data-action="audit.run">Run</button></div>';

  it('goes on from the audit field by its button or Enter, not by typing in it', async () => {
    openWeekStep('b1', 'audit');
    await show(AUDIT, FIELD);
    expect(card()!.textContent).toContain('press “Run Audit”');
    const input = document.querySelector('input')!;
    await act(async () => input.click());
    await wait();
    expect(card()!.textContent).toContain('press “Run Audit”');
    await act(async () =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
    );
    await wait(3_900);
    expect(card()!.textContent).not.toContain('press “Run Audit”');
  });

  it('shows an example, marked as one, when there is no result yet', async () => {
    openWeekStep('b1', 'audit');
    setWeek('b1', { stop: 1 });
    await show(AUDIT, FIELD);
    expect(card()).toBeNull();
    await wait(3_900);
    const example = card()!.querySelector('[data-slot="example-audit"]');
    expect(example!.textContent).toContain('Example');
  });

  it("goes through a result's parts though the step is done, then back for many pages", async () => {
    openWeekStep('b1', 'audit');
    setWeek('b1', { stop: 1 });
    await show(
      `${AUDIT}/a1`,
      '<div data-guide="audit-score"></div><div data-guide="audit-fixes"></div>',
    );
    expect(card()!.textContent).toContain('The page’s score');
    reads.getFirstWeek.mockResolvedValue({ ...NOTHING, audited: true });
    await wait(FACTS_POLL_MS);
    expect(current()).toBe('audit');
    await press('Next');
    await wait();
    expect(card()!.textContent).toContain('The details are below');
    expect(nav.push).not.toHaveBeenCalled();
    await press('Next');
    expect(nav.push).toHaveBeenCalledWith(`${AUDIT}?tab=issues`);
    await show(AUDIT, '<button data-guide="audit-ticks"></button>');
    expect(card()!.textContent).toContain('Audit many pages at once');
    await press('Got it');
    await wait();
    expect(current()).not.toBe('audit');
  });

  it('goes on to many pages when the page could not be read', async () => {
    openWeekStep('b1', 'audit');
    setWeek('b1', { stop: 1 });
    await show(`${AUDIT}/a1`, '<div data-testid="audit-failed"></div>');
    await wait(3_900);
    expect(card()!.querySelector('[data-slot="example-audit"]')).not.toBeNull();
    await press('Next');
    expect(nav.push).toHaveBeenCalledWith(`${AUDIT}?tab=issues`);
  });

  it("ends Overview's cards on a new brand's first measurement", async () => {
    setWeek('b1', { step: 'overview', stop: 2 });
    await show('/dashboard/insights', '<div data-slot="first-measurement"></div>');
    expect(card()!.textContent).toContain('Your first ranking');
  });

  it("opens the menu of ChatGPT's own questions, then lights a + to press", async () => {
    setWeek('b1', { step: 'explore', stop: 0 });
    const menu = vi.fn();
    await show(
      SUGGESTIONS,
      '<button data-action="suggestions.findPrompts">Find</button><button data-guide="pick">+</button>',
    );
    document
      .querySelector('[data-action="suggestions.findPrompts"]')!
      .addEventListener('click', menu);
    expect(card()!.textContent).toContain('“ChatGPT fan-outs” or “ChatGPT follow-ups”');
    await press('Next');
    await wait();
    expect(menu).toHaveBeenCalled();
    expect(card()!.textContent).toContain('Track the ones that fit');
  });

  it('shows what to connect, the plans and the invitation on their own pages', async () => {
    setWeek('b1', { step: 'connect', stop: 0 });
    await show(
      '/dashboard/settings/integrations',
      '<button data-integration-tile="google-search-console">Search Console</button>',
    );
    expect(card()!.textContent).toContain('Connect Search Console');

    setWeek('b1', { step: 'plan', stop: 0 });
    await show('/dashboard/settings/billing', '<section data-slot="plan-summary"></section>');
    expect(card()!.textContent).toContain('Your plan is here');

    // Where the team is with the new Chat on.
    setWeek('b1', { step: 'team', stop: 0 });
    await show(
      '/dashboard/settings/roles-access',
      '<button data-guide="invite">Invite member</button>',
    );
    expect(card()!.textContent).toContain('Press “Invite member”');
  });

  it('goes from Chat’s button to an answer, and ticks it for this person alone', async () => {
    openWeekStep('b1', 'chat');
    await show(
      TRACKED,
      `<a data-mode="chat">Chat</a><button data-action="panel.open" aria-pressed="false">Ask</button>
       <aside id="chat-side-panel" hidden></aside>`,
    );
    expect(card()!.textContent).toContain('Ask anything here');
    const panel = document.querySelector<HTMLElement>('#chat-side-panel')!;
    const ask = document.querySelector<HTMLElement>('[data-action="panel.open"]')!;
    ask.onclick = () => {
      ask.setAttribute('aria-pressed', 'true');
      panel.innerHTML = `<button data-action="panel.suggestion">Why?</button>
        <button data-action="composer.send" disabled>Send</button>`;
    };
    await press('Next');
    await wait();
    expect(card()!.textContent).toContain('Start with a ready question');
    const send = panel.querySelector<HTMLButtonElement>('[data-action="composer.send"]')!;
    panel.querySelector<HTMLElement>('[data-action="panel.suggestion"]')!.onclick = () =>
      (send.disabled = false);
    await act(async () =>
      panel.querySelector<HTMLElement>('[data-action="panel.suggestion"]')!.click(),
    );
    await wait();
    // Sending costs AI: only the person presses it.
    expect(card()!.textContent).toContain('Send it');
    expect([...card()!.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Next');
    await act(async () => send.click());
    panel.innerHTML = '<button data-action="answer.copy">Copy</button>';
    await wait();
    expect(card()!.textContent).toContain('Your answer');
    await press('Next');
    await wait();
    // Then Chat on a page of its own, from the top of the menu, and back.
    expect(card()!.textContent).toContain('Or work in Chat alone');
    await press('Next');
    await show('/dashboard/chat', '<a data-mode="workspace">Workspace</a>');
    expect(card()!.textContent).toContain('“Workspace” brings your pages');
    await press('Got it');
    expect(mark).not.toHaveBeenCalled();
    expect(bar()!.querySelector('[data-week-step="chat"]')!.hasAttribute('data-done')).toBe(true);

    // Another of their brands has it ticked too.
    setWeek('b1', { marked: [], step: null });
    await wait();
    expect(bar()!.querySelector('[data-week-step="chat"]')!.hasAttribute('data-done')).toBe(true);
  });

  it('still shows Chat’s own page to someone who skips asking', async () => {
    openWeekStep('b1', 'chat');
    await show(
      TRACKED,
      '<a data-mode="chat">Chat</a><aside id="chat-side-panel"><button data-action="panel.suggestion">Why?</button></aside>',
    );
    await wait(3_500);
    await press('Skip');
    await wait();
    expect(card()!.textContent).toContain('Or work in Chat alone');
    await press('Next');
    await show('/dashboard/chat', '<a data-mode="workspace">Workspace</a>');
    await press('Got it');
    expect(bar()!.querySelector('[data-week-step="chat"]')!.hasAttribute('data-done')).toBe(true);
    expect(bar()!.querySelector('[aria-current="step"]')!.textContent).toContain('Your menu');
  });

  it('opens the menu’s editing and closes it again when it is fine as it is', async () => {
    openWeekStep('b1', 'menu');
    await show(TRACKED, '<button data-action="menu.edit" aria-pressed="false">Edit</button>');
    const main = document.querySelector('main')!;
    const finished = vi.fn();
    main.querySelector<HTMLElement>('[data-action="menu.edit"]')!.onclick = () => {
      main.innerHTML = `<div data-menu-row="/dashboard/audit"><button data-action="menu.hide">x</button></div>
        <div data-slot="menu-editing"><button>Done</button></div>`;
      main.querySelector<HTMLElement>('[data-slot="menu-editing"] button')!.onclick = finished;
    };
    await press('Next');
    await wait();
    expect(card()!.textContent).toContain('then press “Done”');
    // Hiding pages doesn't end the step.
    await act(async () => main.querySelector<HTMLElement>('[data-action="menu.hide"]')!.click());
    expect(card()).not.toBeNull();
    await press('It’s fine as it is');
    expect(finished).toHaveBeenCalledOnce();
    expect(mark).not.toHaveBeenCalled();
    expect(bar()!.querySelector('[data-week-step="menu"]')!.hasAttribute('data-done')).toBe(true);
  });

  it('shows a step already done by its tick alone', async () => {
    reads.getFirstWeek.mockResolvedValue({ ...NOTHING, audited: true });
    await show('/dashboard/insights');
    const audit = bar()!.querySelector('[data-week-step="audit"]')!;
    expect(audit.textContent).toBe('');
    expect(audit.getAttribute('aria-label')).toBe('Audit, done');
    expect(bar()!.querySelector('[data-week-step="content"]')!.textContent).toContain('Content');
  });

  it('is not over the page that adds another brand', async () => {
    await show('/dashboard/brands/new');
    expect(bar()).toBeNull();
  });

  it('is put away by the ×, and its cards alone by Close', async () => {
    openWeekStep('b1', 'suggestions');
    await show(SUGGESTIONS, '<button data-guide="pick">+</button>');
    await press('Close');
    await wait();
    expect(card()).toBeNull();
    expect(bar()).not.toBeNull();
    await act(async () =>
      document.querySelector<HTMLElement>('[aria-label="Hide the first week"]')!.click(),
    );
    expect(bar()).toBeNull();
  });
});

describe('the keywords', () => {
  it('lets someone without a keyword list go on to the next step', async () => {
    const leave = vi.fn();
    openWeekStep('b1', 'keywords');
    await show(SUGGESTIONS, '', <NoKeywordList brandId="b1" onLeave={leave} />);
    await press('I have no list, go to the next step');
    expect(leave).toHaveBeenCalledOnce();
    expect(mark).toHaveBeenCalledWith('b1', 'keywords', 'skipped');
    expect(ticked()).toContain('keywords');
    expect(current()).toBe('overview');
    expect(nav.push).toHaveBeenCalledWith('/dashboard/insights');
  });
});
