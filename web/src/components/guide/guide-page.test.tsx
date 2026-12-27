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
  panel: null as null | { available: boolean; fill: (text: string) => void },
  openApps: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...rest}>{children}</a>
  ),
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
}));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: state.canUse, isCloud: true }),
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
  useBrandStore: (read: (s: unknown) => unknown) => read({ brands: [], activeBrandId: null }),
}));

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
  [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const click = (name: string) => act(() => button(name)!.click());
const link = (name: string) => container.querySelector(`a[aria-label="${name}"]`);

beforeEach(() => {
  state.hidden = new Set();
  state.canUse = () => true;
  state.noCardTrial = false;
  state.panel = null;
  state.openApps.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

it('opens on Chat, and keeps the area picked in the address', () => {
  show();
  expect(area()).toBe('Chat');
  click('Content');
  expect(area()).toBe('Content');
  expect(window.location.search).toBe('?area=content');
  expect(link('Open Calendar')?.getAttribute('href')).toBe('/dashboard/content/calendar');
});

it('opens on the area in the address, and Next goes to the one below it', () => {
  window.history.replaceState(null, '', '/?area=audit');
  show();
  click('Next: Reports');
  expect(area()).toBe('Reports');
  expect(document.activeElement).toBe(container.querySelector('h2'));
});

it('opens on the first area when the one in the address is off the menu', () => {
  state.hidden = new Set(['content']);
  window.history.replaceState(null, '', '/?area=content');
  show();
  expect(area()).toBe('Chat');
  expect(listed()).not.toContain('Content');
});

it('says what the trial leaves out, with no link to it', () => {
  state.canUse = (feature) => feature !== 'ai_agent';
  state.noCardTrial = true;
  show();
  expect(container.textContent).toContain('Not in the trial');
  expect(link('Open Agents')).toBeNull();
  expect(link('Open Inbox')).not.toBeNull();
});

it('puts a question about the area in Chat’s box, not sent', () => {
  const fill = vi.fn();
  state.panel = { available: true, fill };
  window.history.replaceState(null, '', '/?area=prompts');
  show();
  click('Ask about Prompts');
  expect(fill).toHaveBeenCalledWith('How do I use Prompts, and what should I look at first?');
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
  expect(link('Open Menu access')).not.toBeNull();
  const more = container.querySelector('[data-slot="guide-more-settings"]')!;
  expect([...more.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Activity log']);
  expect(container.textContent).not.toContain('Next:');
});
