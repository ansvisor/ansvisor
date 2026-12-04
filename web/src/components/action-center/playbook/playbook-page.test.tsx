import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPlaybook, type PlaybookFacts, type PlaybookRecord } from '@/lib/playbooks/state';
import messages from '../../../../messages/en.json';

/**
 * Action Center › Playbook: the goal card, the four phases and their steps
 * as the brand's data has them; each step's buttons open the page doing the
 * work, done steps fold away, admins and managers start the playbook and
 * skip a step, and the day-14 report is marked opened from its step.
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
  ActionCenterTabs: () => <nav data-testid="tabs" />,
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
const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('sonner', () => ({ toast }));
const actions = vi.hoisted(() => ({
  getPlaybook: vi.fn(),
  startPlaybook: vi.fn(async () => ({ ok: true })),
  skipPlaybookStep: vi.fn(async () => ({ ok: true })),
  markPlaybookStepOpened: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/playbooks', () => actions);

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
  firstAnswerAt: '2026-12-07T12:00:00Z',
  opened: {},
  drafts: [],
  audits: 0,
  agentRuns: 0,
  ...over,
});
const record = (day14Ago = false): PlaybookRecord => ({
  option: 'shelf',
  startedAt: day14Ago ? '2026-11-20T09:00:00Z' : '2026-12-04T09:00:00Z',
  baseline: { prompts: 40 },
});
const playbook = (rec: PlaybookRecord | null = null, over: Partial<PlaybookFacts> = {}) =>
  buildPlaybook({ type: 'ecommerce', record: rec, facts: facts(over), steps: {}, now: NOW });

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
  it('shows the goal, the phases and each step as the data has it, before a start', async () => {
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(actions.getPlaybook).toHaveBeenCalledWith('b1');
    expect(q('#playbook-goal-title')?.textContent).toBe('Get onto AI shopping shelves');
    expect(container.textContent).toContain('Playbook · Online store · Brewline Coffee');
    expect(container.textContent).toContain('2 of 14 steps done');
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
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    const google = step('google')!.querySelector('[data-action="connect_google"]')!;
    expect(google.getAttribute('href')).toBe('/dashboard/settings/integrations');
    expect(google.className).toContain('bg-primary');
    expect(
      step('shelf_product_pages')!
        .querySelector('[data-action="open_in_editor"]')
        ?.getAttribute('href'),
    ).toBe('/dashboard/content/library?new=1');
    // Giving a step to a person has no page yet.
    expect(step('google')!.querySelector('[data-action="assign"]')).toBeNull();
  });

  it('sends an agent step to the plans when agents are off the plan', async () => {
    agents = false;
    actions.getPlaybook.mockResolvedValue(playbook());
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

  it('starts the playbook for admins and managers, then reads it again', async () => {
    actions.getPlaybook.mockResolvedValueOnce(playbook()).mockResolvedValueOnce(playbook(record()));
    await render();
    await click(q('[data-playbook-start]'));
    expect(actions.startPlaybook).toHaveBeenCalledWith('b1', 'shelf');
    expect(toast.success).toHaveBeenCalledWith('Playbook started');
    expect(actions.getPlaybook).toHaveBeenCalledTimes(2);
    expect(q('[data-playbook-day]')?.textContent).toBe('Day 7 of 14');
  });

  it('lets other members follow the steps, with no start or skip', async () => {
    canManage = false;
    actions.getPlaybook.mockResolvedValue(playbook());
    await render();
    expect(q('[data-playbook-start]')).toBeNull();
    expect(container.textContent).not.toContain('Skip for now');
    expect(step('google')!.querySelector('[data-action="connect_google"]')).not.toBeNull();
  });

  it('skips a step and says so when it can’t', async () => {
    actions.getPlaybook.mockResolvedValue(playbook(record()));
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
    actions.getPlaybook.mockResolvedValue(playbook(record(true)));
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
    expect(q('#playbook-goal-title')).not.toBeNull();
  });
});
