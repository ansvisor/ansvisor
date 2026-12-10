import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { AGENT_PRESETS, type AgentPreset, type PresetLock } from '@/lib/chat/agents/catalog';
import { NOW, listResult } from '@/lib/chat/testing/agent-fixtures';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';

// An in-memory localStorage for the brand store, before it loads: the test environment has none.
vi.hoisted(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, String(value)),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
});

/**
 * Action Center › Agents › Ready to use (AGENTS plan §1, §3; CHAT-21 §D
 * item 15), under Your agents: the eight ready-to-use agents first, each
 * with its skills, triggers and mode and Use this agent, which opens New
 * agent filled with it; then the Soon cards, which say what they wait for
 * and open nothing. A mode the plan keeps closed shows its lock; readers
 * see the list's line instead of Use this agent. Filters: one row of
 * headers (Goal ▾, Business type ▾, Role ▾) for the goals, the business
 * types and the work areas the presets have, each opening its options under
 * it, one at a time, and naming its pick. The packs for the
 * brand's site type and the person's work areas come first, marked.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock('@/lib/actions/chat-access-requests', () => ({
  requestAccess: vi.fn(async () => ({ ok: true, id: 'request-1' })),
}));
// Action Center › Agents' jobs made in Chat, a server action.
vi.mock('@/lib/actions/chat-schedules', () => ({ listChatSchedules: vi.fn() }));

const { AgentCenter } = await import('./agent-center');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn(async () => Response.json({ ok: true, ...listResult([]) }));

async function settle() {
  // A menu moves the focus a frame after it opens or closes: wait for that frame too.
  await act(
    async () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))),
  );
}
async function render(
  role: TeamRole = 'manager',
  locks: Record<string, PresetLock> = {},
  workAreas: string[] = [],
  presets?: readonly AgentPreset[],
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <AgentCenter
            locks={locks}
            workAreas={workAreas}
            presets={presets}
            now={NOW}
            timeZone="UTC"
          />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  await settle();
}
const all = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const action = (name: string) => all(`[data-action="${name}"]`);
const cards = () => all('[data-slot="preset-card"]');
const card = (id: string) => container.querySelector<HTMLElement>(`[data-preset="${id}"]`)!;
const ids = () => cards().map((c) => c.getAttribute('data-preset'));
/** A filter's header (Goal ▾), in the row above the cards. */
const header = (filter: string) =>
  container.querySelector<HTMLElement>(
    `[data-action="agents.readyFilter"][data-filter="${filter}"]`,
  )!;
const headers = () => all('[data-action="agents.readyFilter"]');
/** The open panels: they open in a layer over the page, out of the list. */
const panels = () => [...document.querySelectorAll<HTMLElement>('[role="menu"]')];
/** The open panel's options. */
const options = () => [
  ...document.querySelectorAll<HTMLElement>('[data-slot="ready-filter-option"]'),
];
const option = (label: string) => options().find((o) => o.textContent === label)!;
async function press(key: string, el: Element = document.activeElement ?? document.body) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  await settle();
}
/** Opens a filter's header and picks one of its options. */
async function pick(filter: string, label: string) {
  await click(header(filter));
  await click(option(label));
}
/** The brand on screen, as the brand switcher keeps it. */
function onBrand(siteType: string | undefined) {
  const brand = { id: 'brand-1', name: 'Ansvisor', siteType, shoppingModeEnabled: false } as Brand;
  useBrandStore.setState({ brands: [brand], activeBrandId: brand.id, loaded: true });
}
async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
  await settle();
}

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/dashboard/agents');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  useBrandStore.setState({ brands: [], activeBrandId: null, loaded: false });
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('Ready to use', () => {
  it('shows the eight launch agents first, then the ready packs, and no Soon ones (UX-16)', async () => {
    await render();
    const shown = cards();
    expect(shown.slice(0, 8).map((c) => c.getAttribute('data-preset'))).toEqual([
      'visibility-watch',
      'citation-winback',
      'competitor-watch',
      'content-freshness',
      'ready-to-publish',
      'task-finisher',
      'weekly-report',
      'brand-facts-guardian',
    ]);
    // Fan-out Gap Filler, Prompt Portfolio Manager and Onboarding & Help, the next core
    // agents ready, then the packs, Content Plan Builder, Seasonal Prompt Planner and
    // AI Traffic → Signups among them.
    expect(shown[8].getAttribute('data-preset')).toBe('fanout-gap-filler');
    expect(shown[9].getAttribute('data-preset')).toBe('prompt-portfolio');
    expect(shown[10].getAttribute('data-preset')).toBe('onboarding-help');
    expect(shown.every((c) => c.getAttribute('data-status') === 'ready')).toBe(true);
    // Not the AEO Operator: the browser reads CHAT_OPERATOR off, and the page hands it in when on.
    expect(shown).toHaveLength(29);
    expect(ids()).not.toContain('aeo-operator');
    // No brand on screen and no work areas: nothing is marked.
    expect(all('[data-slot="preset-fit"]')).toHaveLength(0);
  });

  it('shows the Paid Opportunity agent only when the page hands it in (Ads on)', async () => {
    await render();
    expect(ids()).not.toContain('paid-opportunity');
    await render('manager', {}, [], AGENT_PRESETS);
    expect(card('paid-opportunity').querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/earn-or-pay/paid-overlap/ad-draftsAuto, ask before changes',
    );
  });

  it('shows the AEO Operator ready, weekdays at 07:00, with its Growth lock, when the page hands it in', async () => {
    // CHAT_OPERATOR on for the workspace: the page hands the whole catalog in.
    await render(
      'manager',
      { 'aeo-operator': { kind: 'plan', plan: 'Growth', current: 'Starter' } },
      [],
      AGENT_PRESETS,
    );
    const operator = card('aeo-operator');
    expect(operator.getAttribute('data-status')).toBe('ready');
    expect(operator.querySelector('h3')?.textContent).toBe('AEO Operator');
    expect(operator.querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/operatorAuto, ask before changes',
    );
    expect(operator.querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerWeekdays 07:00',
    );
    expect(operator.querySelector('[data-slot="preset-soon"]')).toBeNull();
    const lock = operator.querySelector<HTMLElement>('[data-slot="preset-lock"]')!;
    expect(lock.textContent).toBe('Needs Growth · you’re on Starter');
    // No mode to fall back on: it is Growth's whatever its mode.
    expect(lock.title).toBe('The AEO Operator runs other agents, which needs Growth');
    expect(operator.querySelector('[data-action="agents.usePreset"]')?.getAttribute('href')).toBe(
      '/dashboard/agents/new?preset=aeo-operator',
    );
    // Among the ready ones, after Onboarding & Help and Localization, as the catalog orders them.
    expect(ids().indexOf('aeo-operator')).toBe(ids().indexOf('localization') + 1);
  });

  it('gives a ready card its line, skills, mode and triggers, and Use this agent into New agent', async () => {
    await render();
    const watch = card('citation-winback');
    expect(watch.querySelector('h3')?.textContent).toBe('Citation Win-back');
    expect(watch.textContent).toContain('drafts a refresh and an FAQ block');
    expect(watch.querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/winback/faqAuto, ask before changes',
    );
    expect(watch.querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerNew Recover signal',
    );
    const use = watch.querySelector<HTMLElement>('[data-action="agents.usePreset"]')!;
    expect(use.textContent).toBe('Use this agent');
    expect(use.getAttribute('href')).toBe('/dashboard/agents/new?preset=citation-winback');
    expect(use.getAttribute('aria-label')).toBe('Use this agent: Citation Win-back');

    expect(card('visibility-watch').querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerEvery day 08:00 · AI Visibility ±10% in a day',
    );
    expect(card('ready-to-publish').querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerManual only',
    );
    // Localization (00558): /translate on each page that goes live in the brand's CMS.
    expect(card('localization').querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerWhen a page is published',
    );
    // Shopping Readiness (00558): /shopping on each catalog sync that changes products.
    expect(card('shopping-readiness').querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerWhen the catalog syncs',
    );
    expect(action('agents.usePreset')).toHaveLength(29);

    // Fan-out Gap Filler: its skills on Mondays, in its mode.
    const added = card('fanout-gap-filler');
    expect(added.querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/fanout/answerfirstAuto, ask before changes',
    );
    expect(added.querySelector('[data-action="agents.usePreset"]')?.getAttribute('href')).toBe(
      '/dashboard/agents/new?preset=fanout-gap-filler',
    );

    // Onboarding & Help: its setup skill, on each brand added, asking before every change.
    const help = card('onboarding-help');
    expect(help.querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/setupAsk me first',
    );
    expect(help.querySelector('[data-cell="trigger"]')?.textContent).toBe(
      'TriggerWhen a brand is added',
    );
    expect(help.querySelector('[data-action="agents.usePreset"]')?.getAttribute('href')).toBe(
      '/dashboard/agents/new?preset=onboarding-help',
    );

    // Prompt Portfolio Manager: its skill on Mondays, in its mode.
    const portfolio = card('prompt-portfolio');
    expect(portfolio.querySelector('[data-slot="agent-formula"]')?.textContent).toBe(
      '/promptsAsk me first',
    );
    expect(portfolio.querySelector('[data-action="agents.usePreset"]')?.getAttribute('href')).toBe(
      '/dashboard/agents/new?preset=prompt-portfolio',
    );

    // The packs' three made ready: each its own skill, on its schedule; Seasonal asks first, as Prompt Portfolio does.
    for (const [id, formula, trigger] of [
      ['content-plan-builder', '/content-planAuto, ask before changes', 'TriggerEvery Mon 09:00'],
      ['seasonal-prompt-planner', '/seasonalAsk me first', null],
      ['ai-traffic-signups', '/trafficAuto, ask before changes', 'TriggerEvery Mon 09:00'],
    ] as const) {
      const ready = card(id);
      expect(ready.getAttribute('data-status'), id).toBe('ready');
      expect(ready.querySelector('[data-slot="agent-formula"]')?.textContent, id).toBe(formula);
      if (trigger) {
        expect(ready.querySelector('[data-cell="trigger"]')?.textContent, id).toBe(trigger);
      }
      expect(ready.querySelector('[data-slot="preset-soon"]'), id).toBeNull();
      expect(ready.querySelector('[data-action="agents.usePreset"]')?.getAttribute('href')).toBe(
        `/dashboard/agents/new?preset=${id}`,
      );
    }
  });

  it('lists no agent still to come: a Soon preset stays in the catalog, off the list (UX-16)', async () => {
    await render();
    expect(container.querySelector('[data-preset="ticket-loop"]')).toBeNull();
    expect(container.querySelector('[data-preset="revenue-attribution"]')).toBeNull();
    expect(container.querySelector('[data-slot="preset-soon"]')).toBeNull();
    expect(container.textContent).not.toContain('Soon');
    expect(container.textContent).not.toContain('Needs HubSpot');
    // The AEO Operator is ready, and shown only while it is on.
    expect(container.querySelector('[data-preset="aeo-operator"]')).toBeNull();
  });

  it('shows the plan a mode needs where the workspace’s plan keeps it closed', async () => {
    await render('manager', {
      'weekly-report': { kind: 'plan', plan: 'Growth', current: 'Starter' },
    });
    const report = card('weekly-report');
    expect(report.querySelector('[data-slot="agent-formula"]')?.textContent).toContain('Full auto');
    const lock = report.querySelector<HTMLElement>('[data-slot="preset-lock"]')!;
    expect(lock.textContent).toBe('Needs Growth · you’re on Starter');
    expect(lock.title).toBe('Use this agent opens it on Auto, ask before changes');
    // Still usable: it opens on a mode the plan has.
    expect(report.querySelector('[data-action="agents.usePreset"]')).not.toBeNull();
    expect(all('[data-slot="preset-lock"]')).toHaveLength(1);
  });

  it('says when an Admin turned Full auto off', async () => {
    await render('manager', { 'weekly-report': { kind: 'policy' } });
    expect(card('weekly-report').querySelector('[data-slot="preset-lock"]')?.textContent).toBe(
      'Your Admin turned Full auto off',
    );
  });

  it('gives Analysts and Agency partners the cards with the list’s line, not Use this agent', async () => {
    for (const role of ['analyst', 'agency_partner'] as const) {
      await render(role);
      expect(action('agents.usePreset')).toHaveLength(0);
      expect(action('agents.new')).toHaveLength(0);
      expect(
        card('weekly-report').querySelector('[data-slot="preset-read-only"]')?.textContent,
      ).toBe('Only Admins and Managers create, run and change agents');
      expect(container.querySelector('[data-slot="agents-read-only"]')?.textContent).toContain(
        'Ask your Admin',
      );
      await act(async () => root.unmount());
      root = createRoot(container);
    }
  });

  it('shows the filters as one row of headers, each with its arrow and its panel closed', async () => {
    await render();
    // Industry has no agent yet: no header for it.
    expect(headers().map((h) => h.textContent)).toEqual(['Goal', 'Business type', 'Role']);
    expect(headers().every((h) => h.closest('[data-slot="ready-filters"]'))).toBe(true);
    for (const h of headers()) {
      expect(h.tagName).toBe('BUTTON');
      expect(h.getAttribute('aria-haspopup')).toBe('menu');
      expect(h.getAttribute('aria-expanded')).toBe('false');
      expect(h.querySelector('svg')).not.toBeNull();
    }
    expect(panels()).toHaveLength(0);
  });

  it('filters by goal from its header, with only the goals the agents have, and All resets it', async () => {
    await render();
    await click(header('goal'));
    expect(header('goal').getAttribute('aria-expanded')).toBe('true');
    expect(panels()).toHaveLength(1);
    expect(header('goal').getAttribute('aria-controls')).toBe(panels()[0].id);
    // Its options right under it, All picked.
    expect(options().map((o) => o.textContent)).toEqual([
      'All',
      'Visibility',
      'Citations',
      'Content',
      'Competitors',
      'Technical',
      'Shopping',
      'Tasks',
      'Reporting',
      'Help',
    ]);
    expect(option('All').getAttribute('aria-checked')).toBe('true');

    // Picking one closes the panel, and the header names it.
    await click(option('Reporting'));
    expect(panels()).toHaveLength(0);
    expect(header('goal').getAttribute('aria-expanded')).toBe('false');
    expect(header('goal').textContent).toBe('Goal: Reporting');
    expect(header('goal').getAttribute('data-picked')).toBe('reporting');
    expect(ids()).toEqual(['weekly-report', 'agency-reporter', 'ceo-brief', 'ai-traffic-signups']);

    await click(header('goal'));
    expect(option('Reporting').getAttribute('aria-checked')).toBe('true');
    await click(option('All'));
    expect(header('goal').textContent).toBe('Goal');
    expect(header('goal').getAttribute('data-picked')).toBeNull();
    expect(cards()).toHaveLength(29);
  });

  it('opens one panel at a time, and closes it with Escape or a click outside', async () => {
    await render();
    await click(header('goal'));
    // The panel takes the focus.
    expect(panels()[0].contains(document.activeElement)).toBe(true);

    // Another header: its panel opens and the first closes.
    await click(header('businessType'));
    expect(header('goal').getAttribute('aria-expanded')).toBe('false');
    expect(header('businessType').getAttribute('aria-expanded')).toBe('true');
    expect(panels()).toHaveLength(1);
    expect(options().map((o) => o.textContent)).toEqual([
      'All',
      'E-commerce',
      'Mobile app',
      'B2B',
      'B2C',
    ]);

    // Escape closes it and gives the focus back to its header; nothing is filtered.
    await press('Escape');
    expect(panels()).toHaveLength(0);
    expect(header('businessType').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(header('businessType'));
    expect(cards()).toHaveLength(29);

    // A click outside closes it too.
    await click(header('role'));
    expect(panels()).toHaveLength(1);
    await act(async () => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        document.body.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      }
    });
    await settle();
    expect(panels()).toHaveLength(0);
    expect(header('role').getAttribute('aria-expanded')).toBe('false');
    expect(cards()).toHaveLength(29);
  });

  it('works with the keyboard: the arrow keys open a header and move through its options', async () => {
    await render();
    header('goal').focus();
    await press('ArrowDown');
    expect(header('goal').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(option('All'));
    await press('ArrowDown');
    expect(document.activeElement).toBe(option('Visibility'));
    await press('Enter');
    expect(panels()).toHaveLength(0);
    expect(header('goal').textContent).toBe('Goal: Visibility');
    expect(document.activeElement).toBe(header('goal'));
    expect(ids()[0]).toBe('visibility-watch');
  });

  it('filters by business type and by role beside the goal, each with the values the agents have', async () => {
    await render();
    await click(header('role'));
    expect(options().map((o) => o.textContent)).toEqual([
      'All',
      'Founders & leaders',
      'AEO/GEO & Audit',
      'Content',
      'Brand & PR',
      'Growth',
      'Product Development',
      'Business Development',
      'Developers',
    ]);
    await press('Escape');

    await pick('businessType', 'B2C');
    expect(header('businessType').textContent).toBe('Business type: B2C');
    expect(ids()).toEqual(['social-proof-pages']);
    // Two filters at once keep what both match, and the row names both.
    await pick('goal', 'Content');
    expect(ids()).toEqual(['social-proof-pages']);
    expect(headers().map((h) => h.textContent)).toEqual([
      'Goal: Content',
      'Business type: B2C',
      'Role',
    ]);
    await pick('goal', 'All');
    await pick('businessType', 'All');
    expect(headers().map((h) => h.textContent)).toEqual(['Goal', 'Business type', 'Role']);

    await pick('role', 'Content');
    expect(header('role').textContent).toBe('Role: Content');
    expect(ids()).toEqual(['content-freshness', 'content-plan-builder']);
    await pick('role', 'AEO/GEO & Audit');
    expect(ids()).toEqual(['prompt-portfolio', 'technical-fixer']);
  });

  it('puts the agents for the brand’s site type and the person’s work areas first, marked', async () => {
    onBrand('b2b');
    await render('manager', {}, ['product', 'content']);
    expect(ids().slice(0, 6)).toEqual([
      'content-freshness',
      'alternatives-comparison-pages',
      'integration-questions',
      'content-plan-builder',
      'unmet-needs-miner',
      'visibility-watch',
    ]);
    const fit = (id: string) => card(id).querySelector('[data-slot="preset-fit"]')?.textContent;
    expect(fit('alternatives-comparison-pages')).toBe('For your site type');
    expect(fit('unmet-needs-miner')).toBe('For your role');
    expect(fit('content-freshness')).toBe('For your role');
    expect(fit('content-plan-builder')).toBe('For your role');
    expect(fit('visibility-watch')).toBeUndefined();
    expect(fit('product-answer-pages')).toBeUndefined();
    expect(cards()).toHaveLength(29);
  });

  it('reads a brand without a site type as its guess, and an e-commerce brand gets its pack', async () => {
    onBrand(undefined);
    await render();
    // Unset and nothing else to go by: guessed B2B, as Content's page types are.
    expect(ids().slice(0, 2)).toEqual(['alternatives-comparison-pages', 'integration-questions']);
    await act(async () => root.unmount());
    root = createRoot(container);
    onBrand('ecommerce');
    await render();
    expect(ids()[0]).toBe('product-answer-pages');
    expect(card('product-answer-pages').getAttribute('data-fit')).toBe('siteType');
    // Mobile app isn't a site type a brand has yet: its pack is never marked.
    expect(card('feature-question-coverage').getAttribute('data-fit')).toBeNull();
  });

  it('brings the card a link from Chat names into view, once the brands set the order', async () => {
    const scrolled: string[] = [];
    const scrollIntoView = vi.fn(function (this: HTMLElement) {
      scrolled.push(this.id);
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    try {
      // Setup's recommendations link each agent to its card (list_ready_agents' href).
      window.history.replaceState(null, '', '/dashboard/agents?tab=ready#preset-ceo-brief');
      await render();
      expect(card('ceo-brief').id).toBe('preset-ceo-brief');
      // The brands aren't in yet: the site type may still move the card.
      expect(scrollIntoView).not.toHaveBeenCalled();
      await act(async () => onBrand('b2b'));
      await settle();
      expect(scrolled).toEqual(['preset-ceo-brief']);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });

      // No card named: nothing moves.
      await act(async () => root.unmount());
      root = createRoot(container);
      scrolled.length = 0;
      window.history.replaceState(null, '', '/dashboard/agents#top');
      await render();
      expect(scrolled).toEqual([]);
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});

// Three agents to begin with, by the brand's site type, above the list (start-here.ts).
describe('Ready to use › Start here', () => {
  const row = () => container.querySelector<HTMLElement>('[data-slot="start-here"]');
  const starts = () =>
    all('[data-slot="start-here-card"]').map((c) => c.getAttribute('data-start-here'));
  const start = (id: string) => container.querySelector<HTMLElement>(`[data-start-here="${id}"]`)!;

  it('shows the e-commerce three above the filters, and leaves the list as it was', async () => {
    onBrand('ecommerce');
    await render();
    expect(row()?.textContent).toContain('Start here');
    expect(starts()).toEqual([
      'product-answer-pages',
      'seasonal-prompt-planner',
      'competitor-watch',
    ]);
    // Above the filters; the full list below keeps every card and its order.
    const filters = container.querySelector('[data-slot="ready-filters"]')!;
    expect(row()!.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cards()).toHaveLength(29);
    expect(ids()[0]).toBe('product-answer-pages');
  });

  it('gives each its name, line, a link to its card and Use this agent', async () => {
    onBrand('b2b');
    await render();
    expect(starts()).toEqual([
      'alternatives-comparison-pages',
      'integration-questions',
      'competitor-watch',
    ]);
    const first = start('alternatives-comparison-pages');
    const preset = messages.chatAgents.presets['alternatives-comparison-pages'];
    // The name gets the card's room; what the agent does is on its full card.
    const open = first.querySelector<HTMLElement>('[data-action="agents.startHereOpen"]')!;
    expect(open.textContent).toBe(preset.name);
    expect(open.getAttribute('href')).toBe('#preset-alternatives-comparison-pages');
    expect(open.getAttribute('title')).toBe(preset.description);
    expect(open.className).toContain('line-clamp-2');
    // A short label, so it doesn't take the name's room; its full name for screen readers.
    const use = first.querySelector<HTMLElement>('[data-action="agents.startHereUse"]')!;
    expect(use.getAttribute('href')).toBe(
      '/dashboard/agents/new?preset=alternatives-comparison-pages',
    );
    expect(use.textContent).toBe('Use');
    expect(use.getAttribute('aria-label')).toBe(`Use this agent: ${preset.name}`);
    // Why these three, behind the (i).
    expect(row()?.querySelector('[data-slot="info-tip"]')?.getAttribute('aria-label')).toBe(
      'Why these agents',
    );
    expect(row()?.textContent).toContain('Picked for your site type, B2B');
  });

  it('offers Use this agent to Admins and Managers only, as the full cards do', async () => {
    onBrand('b2c');
    // A mode the plan keeps closed: still usable, on a mode the plan has.
    await render('manager', {
      'brand-facts-guardian': { kind: 'plan', plan: 'Growth', current: 'Starter' },
    });
    expect(starts()).toEqual(['social-proof-pages', 'brand-facts-guardian', 'citation-winback']);
    expect(action('agents.startHereUse')).toHaveLength(3);

    await act(async () => root.unmount());
    root = createRoot(container);
    await render('analyst');
    expect(starts()).toHaveLength(3);
    expect(action('agents.startHereUse')).toHaveLength(0);
  });

  it('keeps its place while the brands load, and shows nothing with no brand', async () => {
    await render();
    expect(all('[data-slot="start-here-placeholder"]')).toHaveLength(3);
    expect(starts()).toEqual([]);

    await act(async () =>
      useBrandStore.setState({ brands: [], activeBrandId: null, loaded: true }),
    );
    await settle();
    expect(row()).toBeNull();
  });
});
