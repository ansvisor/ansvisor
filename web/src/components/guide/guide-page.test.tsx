import { NextIntlClientProvider } from 'next-intl';
import { act, type AnchorHTMLAttributes } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const state = vi.hoisted(() => ({
  hidden: new Set<string>(),
  canUse: (() => true) as (feature: string) => boolean,
  noCardTrial: false,
  panel: null as null | {
    available: boolean;
    fill: (text: string) => void;
    show: () => void;
  },
  openApps: vi.fn(),
  role: 'analyst',
  brandId: null as string | null,
  setup: vi.fn(),
  team: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...rest}>{children}</a>
  ),
  useRouter: () => ({ push: state.push }),
}));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({
    role: state.role,
    canManage: state.role === 'admin' || state.role === 'manager',
    canAdmin: state.role === 'admin',
  }),
}));
vi.mock('@/lib/actions/guide-setup', () => ({
  getGuideSetup: state.setup,
  getGuideTeam: state.team,
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/extensions/extension-slot', () => ({
  useExtensionNav: (nav: unknown) => nav,
}));
vi.mock('@/components/providers/ads-provider', () => ({ useAdsOnMenu: () => false }));
vi.mock('@/components/providers/chat-agentic-provider', () => ({ useChatAgentic: () => true }));
vi.mock('@/components/providers/menu-access-provider', () => ({
  useHiddenMenuSections: () => state.hidden,
}));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ noCardTrial: state.noCardTrial }),
  useClientSending: () => true,
}));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: state.canUse, isCloud: true, getLimit: () => 4 }),
}));
vi.mock('@/components/settings/settings-nav', () => ({
  useSettingsNav: () => [
    {
      id: 'workspace',
      items: [
        { id: 'roles-access', label: 'Team & access' },
        { id: 'menu-access', label: 'Menu access' },
        { id: 'activity-log', label: 'Activity log' },
      ],
    },
  ],
}));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({ useChatPanel: () => state.panel }));
vi.mock('@/stores/use-connect-ai-apps-store', () => ({
  useConnectAiAppsStore: (read: (s: unknown) => unknown) => read({ setOpen: state.openApps }),
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (read: (s: unknown) => unknown) =>
    read({ brands: [], activeBrandId: state.brandId }),
}));

const tour = vi.hoisted(() => ({ starting: false, start: vi.fn() }));
vi.mock('@/components/onboarding-guide/use-start-guide', () => ({ useStartGuide: () => tour }));

import { markTopicDone, setWalk } from '@/lib/guide-walk';
import { GuidePage } from './guide-page';

let container: HTMLDivElement;
let root: Root;

const show = () =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <GuidePage />
      </NextIntlClientProvider>,
    ),
  );
const area = () => container.querySelector('h2')?.textContent;
const listed = () =>
  [...container.querySelectorAll('nav button')].map((button) => button.textContent);
const button = (name: string) =>
  [...container.querySelectorAll('button')].find(
    // An area's button has its count behind its name.
    (b) => (b.dataset.guideArea ? b.textContent!.replace(/\d+\/\d+$/, '') : b.textContent) === name,
  );
const click = (name: string) => act(() => button(name)!.click());
const link = (name: string) =>
  [...container.querySelectorAll('a')].find(
    (a) => (a.getAttribute('aria-label') ?? a.textContent) === name,
  ) ?? null;

beforeEach(() => {
  state.hidden = new Set();
  state.canUse = () => true;
  state.noCardTrial = false;
  state.panel = null;
  state.openApps.mockReset();
  state.push.mockReset();
  window.sessionStorage.clear();
  window.localStorage.clear();
  setWalk(null);
  state.role = 'analyst';
  state.brandId = null;
  state.setup.mockReset().mockResolvedValue({ done: ['gsc'], locked: ['bots'] });
  state.team.mockReset().mockResolvedValue({ done: ['invite'], locked: [] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

it('opens on the first area, and keeps the area picked in the address', () => {
  show();
  expect(area()).toBe('Action Center');
  click('Content');
  expect(area()).toBe('Content');
  expect(window.location.search).toBe('?area=content');
  click('Calendar');
  expect(link('Open Calendar')?.getAttribute('href')).toBe('/dashboard/content/calendar');
});

it('opens on the area in the address, and Next goes to the one below it', () => {
  window.history.replaceState(null, '', '/?area=reports');
  show();
  click('Next: Dashboards');
  expect(area()).toBe('Dashboards');
  expect(document.activeElement).toBe(container.querySelector('h2'));
});

it('opens on the first area when the one in the address is off the menu', () => {
  state.hidden = new Set(['content']);
  window.history.replaceState(null, '', '/?area=content');
  show();
  expect(area()).toBe('Action Center');
  expect(listed()).not.toContain('Content');
});

it('says what the trial leaves out, with no link to it', () => {
  state.canUse = (feature) => feature !== 'ai_agent';
  state.noCardTrial = true;
  window.history.replaceState(null, '', '/?area=chat');
  show();
  click('Agents');
  expect(container.textContent).toContain('Not in the trial');
  expect(link('Open Agents')).toBeNull();
  // Its clip can still be watched, with nowhere to do it.
  expect(container.querySelector('[data-guide-topic="mAgentStart"]')).not.toBeNull();
  expect(button('Do it together')).toBeUndefined();
  click('Inbox');
  expect(container.textContent).not.toContain('Not in the trial');
  expect(link('Open Inbox')).not.toBeNull();
});

it('opens Chat with a question about the area in its box, not sent', () => {
  const fill = vi.fn();
  const showPanel = vi.fn();
  state.panel = { available: true, fill, show: showPanel };
  window.history.replaceState(null, '', '/?area=prompts');
  show();
  click('Ask about Prompts');
  expect(fill).toHaveBeenCalledWith('How do I use Prompts, and what should I look at first?');
  expect(showPanel).toHaveBeenCalledOnce();
});

it('ends a topic left halfway on another page', () => {
  window.sessionStorage.setItem('ansvisor.guideWalk', 'pages:0');
  show();
  expect(window.sessionStorage.getItem('ansvisor.guideWalk')).toBeNull();
});

it('opens the Connect AI apps window for MCP', () => {
  window.history.replaceState(null, '', '/?area=mcp');
  show();
  click('Open MCP');
  expect(state.openApps).toHaveBeenCalledWith(true);
});

it('ends with Settings: the roles, menu access, and the rest under And more', () => {
  window.history.replaceState(null, '', '/?area=settings');
  show();
  const roles = container.querySelector('[data-slot="guide-roles"]')!;
  expect([...roles.querySelectorAll('dt')].map((role) => role.textContent)).toEqual([
    'Admin',
    'Manager',
    'Analyst',
    'Agency partner',
  ]);
  click('Menu access');
  expect(link('Open Menu access')).not.toBeNull();
  const more = container.querySelector('[data-slot="guide-more-settings"]')!;
  expect([...more.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Activity log']);
  expect(container.textContent).not.toContain('Next:');
});

it('opens on the recommended setup for an admin, ticked from the brand', async () => {
  state.role = 'admin';
  state.brandId = 'b1';
  await act(async () => show());
  expect(area()).toBe('Recommended setup');
  expect(state.setup).toHaveBeenCalledWith('b1');
  const row = (key: string) => container.querySelector(`[data-guide-setup="${key}"]`);
  expect(row('gsc')?.textContent).toContain('Done');
  // The plan has no bot logs: no way in, and not counted.
  expect(row('bots')?.querySelector('a')).toBeNull();
  expect(container.textContent).toContain('1 of 8 done');
  // Not a store: no catalog.
  expect(row('feed')).toBeNull();
});

it("leaves the setup out for someone who can't change it, and the team's settings for a manager", async () => {
  state.brandId = 'b1';
  show();
  expect(listed()).not.toContain('Recommended setup');
  state.role = 'manager';
  await act(async () => show());
  expect(listed()[0]).toBe('Recommended setup');
  expect(listed()).not.toContain('For your team');
});

it("lists the team's settings for an admin, under the setup, without what the plan lacks", async () => {
  state.role = 'admin';
  state.brandId = 'b1';
  state.canUse = (feature) => feature === 'slack_notifications';
  await act(async () => show());
  expect(listed().slice(0, 2)).toEqual(['Recommended setup', 'For your team']);
  await act(async () => button('For your team')!.click());
  expect(state.team).toHaveBeenCalledWith('b1');
  const rows = [...container.querySelectorAll('[data-guide-setup]')];
  expect(rows.map((row) => row.getAttribute('data-guide-setup'))).toEqual([
    'invite',
    'menu',
    'brands',
    'slack',
    'emails',
    'twoFactor',
  ]);
  expect(rows[0].textContent).toContain('Done');
  expect(container.textContent).toContain('1 of 6 done');
});

it("goes to the team's settings when the first week's bar asks, already open", async () => {
  state.role = 'admin';
  state.brandId = 'b1';
  await act(async () => show());
  await act(async () =>
    window.dispatchEvent(new CustomEvent('ansvisor:guide-area', { detail: 'team' })),
  );
  expect(area()).toBe('For your team');
});

const topic = (id: string) => container.querySelector(`[data-guide-topic="${id}"]`)!;
const type = (text: string) =>
  act(() => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

const card = (id: string) => container.querySelector<HTMLElement>(`[data-guide-card="${id}"]`);

it('opens each tab on its first topic, and a card on its own, kept in the address', () => {
  const fill = vi.fn();
  const showPanel = vi.fn();
  state.panel = { available: true, fill, show: showPanel };
  state.role = 'manager';
  window.history.replaceState(null, '', '/?area=prompts');
  show();
  expect(topic('own')).not.toBeNull();
  click('Topics');
  expect(topic('topicRead')).not.toBeNull();
  act(() => card('topicManage')!.click());
  expect(topic('topicManage').querySelectorAll('ol li')).toHaveLength(3);
  expect(topic('topicManage').textContent).toContain('Click Manage topics');
  // Every card stays in its place; the one shown above is marked.
  expect(card('topicManage')!.getAttribute('aria-current')).toBe('true');
  expect(card('topicManage')!.textContent).toContain('Showing now');
  expect(container.querySelectorAll('[data-guide-card][aria-current]')).toHaveLength(1);
  expect(card('topicRead')!.textContent).not.toContain('Showing now');
  expect(window.location.search).toBe('?area=prompts&tab=topics&topic=topicManage');
  click('Ask Ansvisor');
  expect(fill).toHaveBeenCalledWith('Add, rename or delete a topic: how do I do this in Ansvisor?');
  expect(showPanel).toHaveBeenCalledOnce();
  // Another area starts clean.
  click('Content');
  expect(window.location.search).toBe('?area=content');
});

it('does a topic together on its own page', () => {
  state.role = 'manager';
  window.history.replaceState(null, '', '/?area=prompts&topic=pause');
  show();
  click('Do it together');
  expect(state.push).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  expect(window.sessionStorage.getItem('ansvisor.guideWalk')).toBe('pause:0');
});

it.each(['passRival', 'headCompare', 'acStatus', 'acBoard', 'actionDo', 'routePick', 'acSigFind'])(
  'does %s together, on a page that has no tab of its own in the Guide',
  (id) => {
    state.role = 'manager';
    window.history.replaceState(null, '', `/?topic=${id}`);
    show();
    expect(topic(id)).not.toBeNull();
    click('Do it together');
    expect(window.sessionStorage.getItem('ansvisor.guideWalk')).toBe(`${id}:0`);
  },
);

it('counts and ticks what was done together', () => {
  state.role = 'manager';
  markTopicDone('pause');
  window.history.replaceState(null, '', '/?area=prompts');
  show();
  expect(container.querySelector('[data-guide-area="prompts"]')?.textContent).toMatch(/1\/\d+$/);
  // An area not begun says how many it has; the setup has no topics.
  expect(container.querySelector('[data-guide-area="competitors"]')?.textContent).toMatch(
    /0\/\d+$/,
  );
  expect(container.querySelector('[data-guide-area="setup"]')?.textContent ?? '').not.toMatch(/\d/);
  expect(card('pause')?.textContent).toContain('Done');
  expect(card('weekly')?.textContent).not.toContain('Done');
});

it('opens on the topic in the address, in its own area', () => {
  window.history.replaceState(null, '', '/?topic=decay');
  show();
  expect(area()).toBe('Visibility');
  expect(topic('decay')).not.toBeNull();
});

it('searches the topics of every tab, by what their steps say', () => {
  window.history.replaceState(null, '', '/?area=prompts');
  show();
  type('high frequency');
  const found = [...container.querySelectorAll('[data-guide-card]')];
  expect(found.map((each) => each.getAttribute('data-guide-card'))).toEqual([
    'fanoutRead',
    'mFanRepeat',
  ]);
  expect(found[0].textContent).toContain('Query Fan-outs');
  act(() => card('fanoutRead')!.click());
  expect(topic('fanoutRead')).not.toBeNull();
  type('zzz');
  expect(container.textContent).toContain('No topic matches your search.');
});

it('sends no one to what they can’t do or open', () => {
  window.history.replaceState(null, '', '/?area=prompts&topic=pause');
  show();
  expect(topic('pause').textContent).toContain('For admins and managers');
  expect(button('Do it together')).toBeUndefined();
  // Its last step is on Visibility, which is off this menu.
  state.hidden = new Set(['insights']);
  show();
  act(() => card('data')!.click());
  expect(button('Do it together')).toBeUndefined();
});

it('plays its clip, with the step it shows, until it is paused', () => {
  vi.useFakeTimers();
  try {
    window.history.replaceState(null, '', '/?area=prompts&topic=answer');
    show();
    const lit = () =>
      [...topic('answer').querySelectorAll('ol li')].findIndex((li) => li.matches('[data-now]')) +
      1;
    const press = (name: string) =>
      act(() => container.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!.click());
    expect(lit()).toBe(1);
    act(() => vi.advanceTimersByTime(1700));
    act(() => vi.advanceTimersByTime(1600));
    expect(lit()).toBe(2);
    press('Pause');
    act(() => vi.advanceTimersByTime(20_000));
    expect(lit()).toBe(2);
    press('Play');
    act(() => vi.advanceTimersByTime(1800));
    expect(lit()).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});
