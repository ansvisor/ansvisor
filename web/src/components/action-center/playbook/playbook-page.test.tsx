import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPlaybook, type PlaybookFacts, type PlaybookRecord } from '@/lib/playbooks/state';
import messages from '../../../../messages/en.json';

/**
 * Action Center › Playbook: the goal card, the four phases and their steps
 * as the brand's data has them; each step's buttons do the work in place
 * (assign, add the suggested prompts or competitors) or open the page doing
 * it, done steps fold away, admins and managers start the playbook and skip
 * a step, and the day-14 report is marked opened from its step.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock('@/components/action-center/action-center-tabs', () => ({
  ActionCenterTabs: ({ actions }: { actions?: ReactNode }) => (
    <nav data-testid="tabs">{actions}</nav>
  ),
}));
let brandId: string | null = 'b1';
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (
    selector: (state: {
      activeBrandId: string | null;
      brands: { id: string; name: string }[];
    }) => unknown,
  ) => selector({ activeBrandId: brandId, brands: [{ id: 'b1', name: 'Brewline Coffee' }] }),
}));
let canManage = true;
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ role: canManage ? 'admin' : 'analyst', canManage, canAdmin: canManage }),
}));
let agents = true;
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: () => agents }),
}));
vi.mock('@/components/providers/chat-agentic-provider', () => ({ useChatAgentic: () => true }));
vi.mock('@/components/providers/menu-access-provider', () => ({
  useHiddenMenuSections: () => new Set<string>(),
}));
const { toast } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));
const actions = vi.hoisted(() => ({
  getPlaybook: vi.fn(),
  startPlaybook: vi.fn(async () => ({ ok: true })),
  skipPlaybookStep: vi.fn(async () => ({ ok: true })),
  markPlaybookStepOpened: vi.fn(async () => ({ ok: true })),
  assignPlaybookStep: vi.fn(async () => ({ ok: true })),
  recordPlaybookProgress: vi.fn(async () => 0),
  setPlaybookTarget: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/playbooks', () => actions);
const MEMBERS = [
  { userId: 'u1', email: 'me@example.com', fullName: null, avatarUrl: null },
  { userId: 'u2', email: 'ada@example.com', fullName: 'Ada Park', avatarUrl: null },
];
vi.mock('@/lib/actions/team', () => ({ listBrandMembers: vi.fn(async () => MEMBERS) }));
const suggestions = vi.hoisted(() => ({
  getPromptSuggestions: vi.fn(),
  trackSuggestions: vi.fn(),
}));
vi.mock('@/lib/actions/prompt-suggestions', () => suggestions);
const competitorActions = vi.hoisted(() => ({
  getCompetitors: vi.fn(async () => [
    { id: 'c1', brandId: 'b1', name: 'Rival', domain: 'rival.example', type: null },
  ]),
  getMergedCompetitors: vi.fn(async () => []),
  addCompetitors: vi.fn(),
}));
vi.mock('@/lib/actions/competitor', () => competitorActions);
// The Suggest dialog as a stand-in: it hands back two suggestions when open.
vi.mock('@/components/competitors/suggest-competitors-dialog', () => ({
  SuggestCompetitorsDialog: ({
    open,
    existingCompetitors,
    onAddSelected,
  }: {
    open: boolean;
    existingCompetitors: { name: string }[];
    onAddSelected: (s: { name: string; domain: string }[]) => Promise<unknown>;
  }) =>
    open ? (
      <div data-testid="suggest-dialog" data-existing={existingCompetitors.length}>
        <button
          type="button"
          onClick={() =>
            void onAddSelected([
              { name: 'Beanly', domain: 'beanly.example' },
              { name: 'Roastery', domain: 'roastery.example' },
            ])
          }
        >
          add selected
        </button>
      </div>
    ) : null,
}));
vi.mock('@/components/integrations/brand-google-integrations', () => ({
  IntegrationsTab: ({ brand }: { brand: { id: string } }) => (
    <div data-testid="google-cards" data-brand={brand.id} />
  ),
}));
vi.mock('@/components/settings/hubspot-card', () => ({
  HubspotCard: () => <div data-testid="hubspot-card" />,
}));
vi.mock('@/components/content/new-content-dialog', () => ({
  NewContentDialog: ({
    open,
    siteType,
    preset,
  }: {
    open: boolean;
    siteType: string;
    preset: unknown;
  }) =>
    open ? (
      <div data-testid="new-content" data-site={siteType} data-preset={JSON.stringify(preset)} />
    ) : null,
}));
// A native select in place of the Base UI one, so a pick is one change event.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    items,
    disabled,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    items: { value: string; label: string }[];
    disabled?: boolean;
  }) => (
    <select
      data-action="assign"
      value={value}
      disabled={disabled}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {items.map((i) => (
        <option key={i.value} value={i.value}>
          {i.label}
        </option>
      ))}
    </select>
  ),
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));

import { PlaybookPage } from './playbook-page';

const NOW = new Date('2026-12-10T12:00:00Z');
const facts = (over: Partial<PlaybookFacts> = {}): PlaybookFacts => ({
  catalogSynced: true,
  firstVisit: true,
  gsc: false,
  ga: false,
  hubspot: false,
  promptLocationsUsed: 142,
  promptLocationLimit: 250,
  brandPrompts: 40,
  competitors: 4,
  kpis: false,
  topics: 0,
  firstAnswerAt: '2026-12-07T12:00:00Z',
  opened: {},
  drafts: [],
  audits: 0,
  agentRuns: 0,
  ...over,
});
const record = (option = 'shelf', day14Ago = false): PlaybookRecord => ({
  option,
  startedAt: day14Ago ? '2026-11-20T09:00:00Z' : '2026-12-04T09:00:00Z',
  baseline: { prompts: 40 },
});
const RECOMMENDED = { option: 'rival', share: 0.42 };
const playbook = (rec: PlaybookRecord | null = null, over: Partial<PlaybookFacts> = {}) => ({
  ...buildPlaybook({
    type: 'ecommerce',
    record: rec,
    facts: facts(over),
    steps: {},
    shown: RECOMMENDED.option,
    now: NOW,
  }),
  recommendation: RECOMMENDED,
  results: rec ? { promptsAtStart: 40, promptsNow: 142, pages: 3, agentRuns: 1, audits: 0 } : null,
});

let container: HTMLDivElement;
let root: Root;

// jsdom can't follow a link: clicks on one stay on the page.
const stayHere = (e: MouseEvent) => {
  if ((e.target as Element).closest('a')) e.preventDefault();
};
document.addEventListener('click', stayHere);

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  Element.prototype.scrollIntoView = vi.fn();
  suggestions.getPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [] });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
  brandId = 'b1';
  canManage = true;
  agents = true;
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PlaybookPage />
      </NextIntlClientProvider>,
    );
  });
}

const q = (sel: string) => container.querySelector(sel);
const step = (key: string) => q(`[data-step="${key}"]`);
const click = async (el: Element | null) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
};

describe('PlaybookPage', () => {
  it('offers the three goals before a start, the recommended one first with its reason', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(actions.getPlaybook).toHaveBeenCalledWith('b1');
    expect(q('#playbook-choose-title')?.textContent).toBe('A 14-day road map for Brewline Coffee');
    expect(container.textContent).toContain('Playbook · Online store · Brewline Coffee');
    const cards = [...container.querySelectorAll('[data-option]')];
    expect(cards.map((c) => c.getAttribute('data-option'))).toEqual(['rival', 'shelf', 'category']);
    expect(cards[0].textContent).toContain('Recommended');
    // The pick has a thin gold frame, not a heavy white one; the others none.
    expect(cards[0].className).toContain('border-gold/60');
    expect(cards[0].className).not.toContain('border-2');
    expect(cards[1].className).not.toContain('border-gold');
    expect(cards[0].querySelector('[data-reason]')?.textContent).toBe(
      // The share picks the goal; no share of searches is shown (owner, 2026-12-14).
      'The biggest share of the searches behind your prompts compares brands.',
    );
    expect(cards[1].textContent).toContain('Alternative');
    expect(cards[1].querySelector('[data-reason]')).toBeNull();
    // Each card lists its goal's first wins.
    expect(cards[1].textContent).toContain('Rework five product pages for AI');
    // No goal card before a start.
    expect(q('#playbook-goal-title')).toBeNull();
  });

  it('heads the goals with the road map on the dark goal card, with no button of its own', async () => {
    await render();
    const card = q('[data-playbook-chooser] [data-goal-card]')!;
    expect(card.querySelector('#playbook-choose-title')).not.toBeNull();
    expect(card.querySelectorAll('button')).toHaveLength(0);
  });

  it('says when the data didn’t pick the goal yet', async () => {
    actions.getPlaybook.mockResolvedValue({
      ...playbook(),
      recommendation: { option: 'rival', share: null },
    });
    await render();
    expect(q('[data-option="rival"] [data-reason]')?.textContent).toBe(
      "Our pick to start with. Once your prompts' search data is in, we recommend from it.",
    );
  });

  it('shows the goal on the shared dark goal card, Go to next step the one that shines', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const card = q('[data-goal-card]')!;
    expect(card.querySelector('#playbook-goal-title')).not.toBeNull();
    expect(card.querySelectorAll('.glow-shine')).toHaveLength(1);
  });

  it('shows the phases and each step as the data has it', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    // The site type's one goal leads (owner, 22 Dec 2026); the route is pressed under it.
    expect(q('#playbook-goal-title')?.textContent).toBe('More sales from AI');
    expect(q('[data-goal-option="shelf"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('2 of 16 steps done');
    expect(q('[data-playbook-next]')?.textContent).toBe(
      'Connect Search Console and Google Analytics',
    );
    expect([...container.querySelectorAll('[data-phase]')].map((s) => s.id)).toEqual([
      'playbook-phase-setup',
      'playbook-phase-data',
      'playbook-phase-win',
      'playbook-phase-grow',
    ]);
    // The prompt quota counts its prompts; the first week waits with no button.
    expect(step('prompts')?.textContent).toContain('142 of 200 prompts');
    expect(step('first_week')?.getAttribute('data-state')).toBe('waiting');
    expect(step('first_week')?.querySelector('a, button')).toBeNull();
    // Growing waits for the first wins, and can still be started.
    expect(step('shelf_agent')?.textContent).toContain('After the first wins');
  });

  it('opens the page doing the work from every button, the main one first', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const google = step('google')!.querySelector('[data-action="connect_google"]')!;
    expect(google.className).toContain('bg-primary');
    // An agent sets up the step's ready agent.
    expect(
      step('shelf_product_pages')!.querySelector('[data-action="agent"]')?.getAttribute('href'),
    ).toBe('/dashboard/agents/new?preset=product-answer-pages');
    expect(
      step('shelf_feed_gaps')!.querySelector('[data-action="list_products"]')?.getAttribute('href'),
    ).toBe('/dashboard/shopping?tab=readiness');
    // With no suggestion to add, the prompts step keeps its link.
    expect(
      step('prompts')!.querySelector('[data-action="add_prompts"]')?.getAttribute('href'),
    ).toBe('/dashboard/prompts/suggestions');
  });

  it('connects Google and HubSpot in a window over the playbook, then reads it again', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    await click(step('google')!.querySelector('[data-action="connect_google"]'));
    expect(document.querySelector('[data-testid="google-cards"]')?.getAttribute('data-brand')).toBe(
      'b1',
    );
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[data-testid="google-cards"]')).toBeNull();
    expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
  });

  it('opens New content on the step’s way in and page type', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    await click(step('shelf_product_pages')!.querySelector('[data-action="open_in_editor"]'));
    const dialog = q('[data-testid="new-content"]');
    expect(dialog?.getAttribute('data-site')).toBe('ecommerce');
    expect(JSON.parse(dialog!.getAttribute('data-preset')!)).toEqual({
      kind: 'start',
      method: 'optimize',
      pageType: 'product_page',
    });
  });

  it('keeps the connect links for members who can’t connect', async () => {
    canManage = false;
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    expect(
      step('google')!.querySelector('[data-action="connect_google"]')?.getAttribute('href'),
    ).toBe('/dashboard/settings/integrations');
  });

  it('sends an agent step to the plans when agents are off the plan', async () => {
    agents = false;
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const agent = step('shelf_agent')!.querySelector('[data-action="agent"]')!;
    expect(agent.getAttribute('href')).toBe('/dashboard/settings/billing');
    expect(agent.textContent).toBe('Agents: upgrade your plan');
  });

  it('folds the done steps of a phase away until asked', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(step('feed')).toBeNull();
    const toggle = q('#playbook-phase-setup [data-show-done]');
    expect(toggle?.textContent).toBe('Show 2 completed steps');
    await click(toggle);
    expect(step('feed')?.getAttribute('data-state')).toBe('done');
  });

  it('starts with the goal picked, for admins and managers, then reads it again', async () => {
    actions.getPlaybook
      .mockResolvedValueOnce(playbook())
      .mockResolvedValueOnce(playbook(record('category')));
    await render();
    await click(q('[data-start="category"]'));
    expect(actions.startPlaybook).toHaveBeenCalledWith('b1', 'category');
    expect(toast.success).toHaveBeenCalledWith('Playbook started');
    expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
    expect(q('[data-playbook-day]')?.textContent).toBe('Day 7 of 14');
    expect(q('#playbook-goal-title')?.textContent).toBe('More sales from AI');
    expect(q('[data-goal-option="category"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('changes the goal of a started playbook, keeping the steps done', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const options = [...container.querySelectorAll('[data-goal-option]')];
    expect(options.map((o) => o.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    // One or two words each (owner, 11 Dec 2026); the recommended one has a star.
    expect(options.map((o) => o.textContent)).toEqual([
      'AI shopping',
      'Category',
      'Beat rivalRecommended',
    ]);
    // The details open on hover, and are each button's description: why the
    // recommended goal is recommended, and that the steps done are kept.
    const about = (key: string) =>
      q(`#${q(`[data-goal-option="${key}"]`)!.getAttribute('aria-describedby')}`)!;
    expect(about('rival').querySelector('[data-reason]')?.textContent).toBe(
      'We recommend "Beat your rival": The biggest share of the searches behind your prompts compares brands.',
    );
    expect(about('rival').textContent).toContain("The steps you've done are kept.");
    expect(about('shelf').textContent).toContain('Get onto AI shopping shelves');
    expect(about('shelf').textContent).not.toContain('kept');
    await click(q('[data-goal-option="shelf"]'));
    expect(actions.startPlaybook).not.toHaveBeenCalled();
    await click(q('[data-goal-option="rival"]'));
    expect(actions.startPlaybook).toHaveBeenCalledWith('b1', 'rival');
    expect(toast.success).toHaveBeenCalledWith("Route changed. The steps you've done are kept.");
  });

  it('lists any goal’s steps, phase by phase, without starting it (owner, 6 Dec 2026)', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(q('[data-option-steps]')).toBeNull();
    const see = q('[data-see-steps="shelf"]')!;
    expect(see.textContent).toBe('See this route’s steps');
    await click(see);
    const list = q('[data-option-steps="shelf"]')!;
    expect(list.textContent).toContain('3 · First wins');
    expect(list.textContent).toContain('Rework five product pages for AI');
    expect(see.getAttribute('aria-expanded')).toBe('true');
    expect(actions.startPlaybook).not.toHaveBeenCalled();
    await click(see);
    expect(q('[data-option-steps]')).toBeNull();
  });

  it('opens the three goals again from a started playbook, then back or to another', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    await click(q('[data-see-all-goals]'));
    expect(q('[data-playbook-chooser="browse"]')).not.toBeNull();
    expect(q('#playbook-goal-title')).toBeNull();
    expect(q('[data-playbook-phases]')).toBeNull();
    // The goal in progress says so and leads back; the others switch, the steps done kept.
    expect(q('[data-option="shelf"] [data-in-progress]')?.textContent).toBe('In progress');
    expect(q('[data-start="shelf"]')).toBeNull();
    expect(q('[data-start="rival"]')?.textContent).toBe('Switch to this route');
    expect(container.textContent).toContain("The steps you've done are kept.");
    await click(q('[data-back="shelf"]'));
    expect(q('#playbook-goal-title')).not.toBeNull();
    expect(q('[data-playbook-phases]')).not.toBeNull();
    await click(q('[data-see-all-goals]'));
    await click(q('[data-playbook-back]'));
    expect(q('#playbook-goal-title')).not.toBeNull();
    await click(q('[data-see-all-goals]'));
    await click(q('[data-start="rival"]'));
    expect(actions.startPlaybook).toHaveBeenCalledWith('b1', 'rival');
    expect(toast.success).toHaveBeenCalledWith("Route changed. The steps you've done are kept.");
  });

  it('lets other members look at the goals again, with no switch', async () => {
    canManage = false;
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    await click(q('[data-see-all-goals]'));
    expect(q('[data-start]')).toBeNull();
    expect(q('[data-back="shelf"]')).not.toBeNull();
    expect(container.textContent).toContain('An admin or manager can switch the route.');
  });

  it('lets other members follow the steps, with no start, goal change or skip', async () => {
    canManage = false;
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(q('[data-start]')).toBeNull();
    expect(container.textContent).toContain('An admin or manager starts the playbook.');
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    expect(q('[data-goal-options]')).toBeNull();
    expect(container.textContent).not.toContain('Skip for now');
    expect(step('google')!.querySelector('[data-action="connect_google"]')).not.toBeNull();
  });

  it('gives a step to a person in place, then reads the playbook again', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const picker = step('google')!.querySelector<HTMLSelectElement>('[data-action="assign"]')!;
    expect([...picker.options].map((o) => o.textContent)).toEqual([
      'Give to a teammate',
      'me@example.com',
      'Ada Park',
    ]);
    await act(async () => {
      picker.value = 'u2';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(actions.assignPlaybookStep).toHaveBeenCalledWith('b1', 'google', 'u2');
    expect(toast.success).toHaveBeenCalledWith('Assigned to Ada Park');
    expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
  });

  it('names the person a step is given to for the other members', async () => {
    canManage = false;
    actions.getPlaybook.mockResolvedValue({
      ...playbook(record('shelf')),
      phases: playbook(record('shelf')).phases.map((phase) => ({
        ...phase,
        steps: phase.steps.map((s) => (s.key === 'google' ? { ...s, assigneeId: 'u2' } : s)),
      })),
    });
    await render();
    expect(step('google')!.querySelector('[data-action="assign"]')).toBeNull();
    expect(step('google')!.querySelector('[data-assignee]')?.textContent).toBe(
      'Assigned to Ada Park',
    );
  });

  it('adds every suggested prompt from the step, in batches, and ticks it from the data', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `s${i}`);
    suggestions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: ids.map((id) => ({ id })),
    });
    suggestions.trackSuggestions.mockImplementation(async (batch: string[]) => ({
      trackedIds: batch,
      skippedIds: [],
    }));
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const add = step('prompts')!.querySelector('[data-action="add_prompts"]')!;
    // The button says what it does; the count is in the step's text.
    expect(add.textContent).toBe('Add suggested prompts');
    expect(add.getAttribute('title')).toBe('Add 30 suggested prompts');
    expect(step('prompts')!.querySelector('[data-suggestions]')?.textContent).toBe(
      '30 prompt suggestions ready',
    );
    await click(add);
    expect(suggestions.trackSuggestions).toHaveBeenNthCalledWith(
      1,
      ids.slice(0, 25),
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(suggestions.trackSuggestions).toHaveBeenNthCalledWith(
      2,
      ids.slice(25),
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(toast.success).toHaveBeenCalledWith('30 prompts added');
    expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
    // None left: back to the link.
    expect(step('prompts')!.querySelector('[data-action="add_prompts"]')?.tagName).toBe('A');
  });

  it('stops adding prompts where the plan says no, and says why', async () => {
    suggestions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [{ id: 's1' }, { id: 's2' }],
    });
    suggestions.trackSuggestions.mockResolvedValue({
      trackedIds: [],
      skippedIds: [],
      error: 'Something went wrong',
    });
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    await click(step('prompts')!.querySelector('[data-action="add_prompts"]'));
    expect(toast.error).toHaveBeenCalled();
    expect(actions.getPlaybook).toHaveBeenCalledTimes(1);
  });

  it('adds the suggested competitors picked, leaving out the ones the brand has', async () => {
    competitorActions.addCompetitors.mockResolvedValue({
      ok: true,
      code: 'ok',
      added: [{ id: 'c2' }, { id: 'c3' }],
      skipped: [],
    });
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    await click(step('competitors')!.querySelector('[data-action="add_competitors"]'));
    const dialog = q('[data-testid="suggest-dialog"]');
    expect(dialog?.getAttribute('data-existing')).toBe('1');
    await click(dialog!.querySelector('button'));
    expect(competitorActions.addCompetitors).toHaveBeenCalledWith('b1', [
      { name: 'Beanly', domain: 'beanly.example' },
      { name: 'Roastery', domain: 'roastery.example' },
    ]);
    expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
  });

  it('keeps the links for members who can’t add or assign', async () => {
    canManage = false;
    suggestions.getPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [{ id: 's1' }] });
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    expect(suggestions.getPromptSuggestions).not.toHaveBeenCalled();
    expect(step('prompts')!.querySelector('[data-action="add_prompts"]')?.tagName).toBe('A');
    expect(step('competitors')!.querySelector('[data-action="add_competitors"]')?.tagName).toBe(
      'A',
    );
  });

  it('skips a step and says so when it can’t', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    actions.skipPlaybookStep.mockResolvedValueOnce({ ok: false });
    await render();
    const skip = [...step('google')!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Skip for now',
    );
    await click(skip!);
    expect(actions.skipPlaybookStep).toHaveBeenCalledWith('b1', 'google', true);
    expect(toast.error).toHaveBeenCalledWith("The step couldn't be changed. Try again.");
  });

  it('marks the day-14 report opened from its step, and no other step', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf', true)));
    await render();
    await click(step('google')!.querySelector('[data-action="connect_google"]'));
    expect(actions.markPlaybookStepOpened).not.toHaveBeenCalled();
    await click(step('shelf_measure')!.querySelector('[data-action="plan_report"]'));
    expect(actions.markPlaybookStepOpened).toHaveBeenCalledWith('b1', 'shelf_measure');
  });

  it('offers to read again when the read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    actions.getPlaybook.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(playbook());
    await render();
    expect(q('[data-playbook="failed"]')?.textContent).toContain("The playbook couldn't be read.");
    await click(q('[data-playbook="failed"] button'));
    expect(q('#playbook-choose-title')).not.toBeNull();
  });

  it('shows what was done since the start, as the day-14 result from day 14', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const card = q('[data-playbook-results]');
    expect(card?.getAttribute('data-playbook-results')).toBe('so-far');
    expect(q('#playbook-results-title')?.textContent).toBe('Since you started');
    expect(q('[data-result="prompts"] dd')?.textContent).toBe('40 → 142');
    expect(q('[data-result="pages"] dd')?.textContent).toBe('3');
    expect(q('[data-result="agentRuns"] dd')?.textContent).toBe('1');
    await act(async () => root.unmount());
    root = createRoot(container);
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf', true)));
    await render();
    expect(q('#playbook-results-title')?.textContent).toBe('Your first 14 days');
  });

  it('has no results before a goal is picked', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(q('[data-playbook-results]')).toBeNull();
  });

  it('records the steps done for admins and managers once started', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    expect(actions.recordPlaybookProgress).toHaveBeenCalledWith('b1');
  });

  it('records nothing for members, or before a start', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(actions.recordPlaybookProgress).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(container);
    canManage = false;
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    expect(actions.recordPlaybookProgress).not.toHaveBeenCalled();
  });

  it('offers List and Board once started, List first, and keeps the choice in the URL', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(q('[data-action="playbook.view.board"]')).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(container);
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    expect(q('[data-action="playbook.view.list"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-playbook-view="board"]')).toBeNull();
    await click(q('[data-action="playbook.view.board"]'));
    expect(window.location.search).toContain('view=board');
    expect(q('[data-playbook-view="board"]')).not.toBeNull();
    // The List's parts give way to the Board; switching back brings them.
    expect(q('[data-playbook-phases]')).toBeNull();
    await click(q('[data-action="playbook.view.list"]'));
    expect(q('[data-playbook-phases]')).not.toBeNull();
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('puts every step on the Board by what the data says, numbered, with one button each', async () => {
    window.history.replaceState(null, '', '?view=board');
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const board = q('[data-playbook-view="board"]')!;
    const cards = [...board.querySelectorAll('[data-slot="playbook-board-card"]')];
    const total = Number(/of (\d+) steps done/.exec(board.textContent ?? '')?.[1]);
    expect(cards).toHaveLength(total);
    expect(board.querySelectorAll('[data-step-bar]')).toHaveLength(total);
    expect(cards[0].textContent).toMatch(/^Step \d+ · /);
    for (const card of cards) {
      expect(card.querySelectorAll('a, button').length).toBeLessThanOrEqual(1);
    }
    const done = board.querySelector('[data-column="done"]')!;
    for (const card of done.querySelectorAll('[data-slot="playbook-board-card"]')) {
      expect(card.querySelector('[data-step-done]')).not.toBeNull();
    }
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('says only the verb on a Board card, its full label as the tooltip and the count in the text', async () => {
    window.history.replaceState(null, '', '?view=board');
    suggestions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: Array.from({ length: 98 }, (_, i) => ({ id: `s${i}` })),
    });
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    const card = q('[data-slot="playbook-board-card"][data-step="prompts"]')!;
    const add = card.querySelector('[data-action="add_prompts"]')!;
    expect(add.textContent).toBe('Add');
    expect(add.getAttribute('title')).toBe('Add 98 suggested prompts');
    expect(card.querySelector('[data-suggestions]')?.textContent).toBe(
      '98 prompt suggestions ready',
    );
    for (const button of q('[data-playbook-view="board"]')!.querySelectorAll(
      '[data-slot="playbook-board-card"] [data-action]',
    )) {
      expect((button.textContent ?? '').trim().split(/\s+/).length).toBeLessThanOrEqual(2);
    }
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('gives each List step one main button at most', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record('shelf')));
    await render();
    for (const row of container.querySelectorAll('[data-step]')) {
      const mains = [...row.querySelectorAll('a, button')].filter((el) =>
        el.className.includes('bg-primary '),
      );
      expect(mains.length).toBeLessThanOrEqual(1);
    }
  });

  describe('the goal target', () => {
    const withTarget = (target: unknown) => ({ ...playbook(record('rival')), target });
    const PASS = {
      kind: 'pass',
      you: 18,
      rival: { name: 'Northwind', share: 26 },
      gap: 8,
    };
    const row = () => q('[data-playbook-target]');
    const typeInto = async (input: HTMLInputElement, value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };

    it('aims at the next brand above, says how it is set, and saves an edit', async () => {
      actions.getPlaybook.mockResolvedValue(withTarget({ fromData: PASS, team: null }));
      await render();
      expect(row()?.getAttribute('data-playbook-target')).toBe('pass');
      expect(row()?.textContent).toContain('Now · last 7 days18%');
      expect(row()?.textContent).toMatch(/Target.*26%/);
      expect(row()?.textContent).toContain("Northwind's level · 8 pts to go");
      const tip = row()!.querySelector('[data-slot="info-tip-text"]')!.textContent!;
      expect(tip).toContain("Northwind's level, the next brand above you");
      expect(tip).toContain('A target to aim for, not a forecast.');

      await click(row()!.querySelector('[data-action="playbook.targetEdit"]'));
      const input = q('#playbook-target-input') as HTMLInputElement;
      expect(input.value).toBe('26');
      await typeInto(input, '30');
      await click(q('[data-playbook-target="edit"] button[type="submit"]'));
      expect(actions.setPlaybookTarget).toHaveBeenCalledWith('b1', 30);
      expect(toast.success).toHaveBeenCalledWith('Target saved');
      expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
    });

    it('refuses a value out of range without saving', async () => {
      actions.getPlaybook.mockResolvedValue(withTarget({ fromData: PASS, team: null }));
      await render();
      await click(row()!.querySelector('[data-action="playbook.targetEdit"]'));
      await typeInto(q('#playbook-target-input') as HTMLInputElement, '140');
      await click(q('[data-playbook-target="edit"] button[type="submit"]'));
      expect(actions.setPlaybookTarget).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('Enter a number above 0 and up to 100.');
    });

    it("shows the team's target, who set it, and resets it to the data's", async () => {
      actions.getPlaybook.mockResolvedValue(
        withTarget({ fromData: PASS, team: { value: 30, setBy: 'u2' } }),
      );
      await render();
      expect(row()?.getAttribute('data-playbook-target')).toBe('team');
      expect(row()?.textContent).toContain('Set by Ada Park');
      expect(row()?.textContent).toContain('30%');
      expect(row()?.textContent).toContain("12 pts to go · Northwind's level is 26%");
      await click(row()!.querySelector('[data-action="playbook.targetReset"]'));
      expect(actions.setPlaybookTarget).toHaveBeenCalledWith('b1', null);
    });

    it('says to stay first, and leaves editing to admins and managers', async () => {
      canManage = false;
      actions.getPlaybook.mockResolvedValue(
        withTarget({
          fromData: {
            kind: 'first',
            you: 31,
            follower: { name: 'Northwind', share: 26 },
            lead: 5,
          },
          team: null,
        }),
      );
      await render();
      expect(row()?.textContent).toContain('Stay first');
      expect(row()?.textContent).toContain('5 pts ahead of Northwind');
      expect(row()!.querySelector('[data-action^="playbook.target"]')).toBeNull();
    });

    it('waits for a week of answers, with Set for the team', async () => {
      actions.getPlaybook.mockResolvedValue(
        withTarget({ fromData: { kind: 'waiting', days: 2 }, team: null }),
      );
      await render();
      expect(row()?.getAttribute('data-playbook-target')).toBe('none');
      expect(row()?.textContent).toContain(
        'Your target appears after 7 days of answers (2 of 7 so far).',
      );
      expect(row()!.querySelector('[data-action="playbook.targetEdit"]')?.textContent).toBe('Set');
    });

    it('shows nothing when neither target can be read', async () => {
      actions.getPlaybook.mockResolvedValue(withTarget({ fromData: null, team: null }));
      await render();
      expect(row()).toBeNull();
    });
  });
});
