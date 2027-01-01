import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { RoleProvider } from '@/components/providers/role-provider';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { PagePrompt, TargetPage } from '@/lib/simulation/target-page';

const people = vi.hoisted(() => ({
  getSimulationSetup: vi.fn(),
  getSimulationRun: vi.fn(),
  getSimulationResults: vi.fn(),
  startSimulation: vi.fn(),
}));
vi.mock('@/lib/actions/simulation', () => people);
vi.mock('@/lib/actions/simulation-path', () => ({}));
vi.mock('@/lib/actions/simulation-journey', () => ({}));
const agents = vi.hoisted(() => ({
  getAgentSetup: vi.fn(),
  getAgentRun: vi.fn(),
  getAgentResults: vi.fn(),
  wordAgentTasks: vi.fn(),
  getTaskKind: vi.fn(),
  startAgents: vi.fn(),
}));
vi.mock('@/lib/actions/simulation-agents', () => agents);
const pages = vi.hoisted(() => ({ readTargetPage: vi.fn(), findPagePrompts: vi.fn() }));
vi.mock('@/lib/actions/simulation-page', () => pages);
const states = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/integrations', () => ({ getSuggestionSourceStates: states }));
const adding = vi.hoisted(() => ({ getLocationQuota: vi.fn(), importPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => adding);
vi.mock('../prompts/_suggestion-picks', () => ({
  SuggestionPicksDialog: ({ tabs, onFind }: { tabs: string[]; onFind: (p: object) => void }) => (
    <button
      onClick={() => onFind({ categories: [{ id: 'c1', name: 'Boots' }], products: [], pages: [] })}
    >
      Picker {tabs.join(' ')}
    </button>
  ),
}));
vi.mock('@/components/prompts/platform-confirm', () => ({
  usePlatformConfirm: () => ({
    askPlatforms: async () => ({ platforms: ['chatgpt-web'], models: [] }),
  }),
  usePlatformsOnce: () => ({ pick: async () => null }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/components/action-center/new-action-sheet', () => ({ NewActionSheet: () => null }));
vi.mock('@/components/content/new-content-dialog', () => ({ NewContentDialog: () => null }));
vi.mock('@/lib/actions/team', () => ({ listBrandMembers: async () => [] }));
vi.mock('@/lib/actions/fanout', () => ({}));
vi.mock('@/lib/actions/white-label', () => ({ getReportBranding: async () => null }));
vi.mock('@/lib/activity-log/note-transfer', () => ({ noteExport: () => {} }));
vi.mock('@/lib/actions/purchase-requests', () => ({}));
vi.mock('./_report-pdf', () => ({}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: object) => unknown) =>
    pick({ activeBrandId: 'b1', brands: [], getActiveBrand: () => null }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
const { SimulationSides } = await import('./_sides');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const PAGE: TargetPage = {
  url: 'https://acme.example/winter-boots',
  title: 'Winter Boots',
  kind: 'category',
  about: 'Warm boots',
  read: true,
};
const FOUND: PagePrompt[] = [
  { text: 'Warm boots for snow?', stage: 'choose', source: 'gsc', detail: 'snow boots' },
  { text: 'Boots for a city walk?', stage: 'choose', source: 'url', detail: null },
  { text: 'How do I clean boots?', stage: 'learn', source: 'url', detail: null },
];
const agentPrompt = (id: string) => ({
  id,
  text: `Question ${id}`,
  topic: null,
  stage: 'choose',
  kind: 'choose',
  done: null,
});
const allowance = (left: number) => ({ limit: 50, used: 50 - left, left, resetsAt: '2027-02-01' });

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent;
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name));
const press = (name: string) => act(async () => button(name)!.click());
const pressLast = (name: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].findLast((b) => b.textContent === name)!.click(),
  );
const address = async (value: string) => {
  const field = container.querySelector<HTMLInputElement>('input[type="url"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press('Read the page');
};

async function show({ left = 30, agentIds = ['n1', 'n2'], side = '', first = ['p1'] } = {}) {
  people.getSimulationSetup.mockResolvedValue({
    ok: true,
    setup: {
      limit: 50,
      platforms: first.length ? ['chatgpt-web'] : [],
      prompts: first.map((id) => ({
        ...agentPrompt(id),
        id: `${id}@`,
        promptId: id,
        region: '',
        main: true,
        tags: [],
        standing: { 'chatgpt-web': 'named' },
      })),
      chosen: null,
      personas: [],
      allowance: allowance(left),
    },
  });
  people.getSimulationRun.mockResolvedValue(null);
  people.getSimulationResults.mockResolvedValue({
    run: null,
    rows: [],
    stages: [],
    topics: [],
    personas: [],
  });
  agents.getAgentSetup.mockResolvedValue({
    ok: true,
    setup: {
      limit: 25,
      countries: [{ code: 'DE', currency: 'EUR' }],
      prompts: agentIds.map(agentPrompt),
      behaviours: { choose: ['cheapest'], inform: ['short'], own: [], most: 10 },
      run: null,
      allowance: allowance(left),
      pausedUntil: null,
    },
  });
  agents.getAgentResults.mockResolvedValue(null);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role="manager">
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, openUpgrade: () => {} } as never}
          >
            <SimulationSides first={side} />
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  await press('Start from a page');
}
const quota = (used: number) =>
  adding.getLocationQuota.mockResolvedValue({ maxPrompts: 100, used, region: 'DE' });
const saved = (ids: string[], waitingIdx?: number[]) =>
  adding.importPrompts.mockResolvedValue({
    importedIdx: ids.map((_, i) => i),
    promptIds: ids,
    analysisStarted: true,
    ...(waitingIdx && { waitingIdx }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  pages.readTargetPage.mockResolvedValue({ ok: true, page: PAGE });
  pages.findPagePrompts.mockResolvedValue({ ok: true, prompts: FOUND });
  agents.wordAgentTasks.mockImplementation(async (_brand: string, ids: string[]) => ({
    ok: true,
    tasks: ids.map((id) => ({ promptId: id, kind: 'choose', task: `Do ${id}`, worded: true })),
  }));
  states.mockResolvedValue({});
  quota(40);
  saved(['n1', 'n2']);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

it('tracks the prompts of a page, starts nothing, and hands them to the AI agents', async () => {
  await show();
  expect(button('Find prompts')!.disabled).toBe(true);
  await address('acme.example/winter-boots');
  expect(pages.readTargetPage).toHaveBeenCalledWith('b1', { url: 'acme.example/winter-boots' });
  expect(text()).toContain('Category page, read');
  await press('Find prompts');
  // A category's 25 by itself.
  expect(pages.findPagePrompts).toHaveBeenCalledWith('b1', PAGE, 25);
  expect(text()).toContain('3 prompts for Winter Boots');
  expect(text()).toContain('You asked for 25.');
  expect(text()).toContain('Have a basis (1)');
  expect(text()).toContain('Searched: snow boots');
  await act(async () => container.querySelectorAll<HTMLElement>('li [role="checkbox"]')[2].click());
  await press('Next');
  expect(text()).toContain('60 free now, 58 left after this.');
  expect(adding.importPrompts).not.toHaveBeenCalled();
  await press('Next');
  expect(text()).toContain('Simulating them uses 2. You have 30 left.');
  await press('Track now');
  const [brand, rows, from, options] = adding.importPrompts.mock.calls[0];
  expect([brand, from, options]).toEqual(['b1', 'manual', { start: true, page: PAGE.url }]);
  expect(rows).toEqual([
    expect.objectContaining({
      text: 'Warm boots for snow?',
      topic: 'Winter Boots',
      funnelStage: 'choose',
      regions: ['DE'],
      addedFrom: { source: 'gsc', detail: 'snow boots' },
    }),
    expect.objectContaining({ addedFrom: { source: 'url' } }),
  ]);
  expect(text()).toContain('2 prompts are tracked now');
  expect(text()).toContain('AI is being asked.');
  expect(people.startSimulation).not.toHaveBeenCalled();

  await press('Go to AI agents');
  expect(agents.wordAgentTasks).toHaveBeenCalledExactlyOnceWith('b1', ['n1', 'n2']);
  expect(text()).toContain('Do n1 · Do n2');
  expect(agents.startAgents).not.toHaveBeenCalled();
  agents.startAgents.mockResolvedValue({ ok: true, runId: 'r1' });
  await pressLast('Start');
  expect(agents.startAgents.mock.calls[0][2]).toHaveLength(2);
});

it('opens the agents’ start with as many as can run, those with a basis first', async () => {
  saved(['n1', 'n2', 'n3']);
  await show({ side: 'agents', left: 2, agentIds: ['n1', 'n2', 'n3'] });
  await address('acme.example/winter-boots');
  await press('Find prompts');
  await press('Next');
  await pressLast('Track');
  // The first AI answers wait for the night: agents don't need them.
  expect(adding.importPrompts.mock.calls[0][3]).toEqual({ start: false, page: PAGE.url });
  expect(text()).toContain('2 of these 3 prompts can run now. The other 1 stay tracked');
  expect(text()).toContain('Do n1 · Do n2');
  expect(agents.startAgents).not.toHaveBeenCalled();
});

it('says why a page can’t be used, and takes one from the catalog', async () => {
  await show({ first: [] });
  pages.readTargetPage.mockResolvedValueOnce({ ok: false, failure: 'other_site' });
  await address('elsewhere.example/a');
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("isn't on your brand");
  states.mockResolvedValue({ catalog: { sellsOnline: true, synced: true } });
  await press('Pick a page');
  await press('Picker categories products pages');
  expect(pages.readTargetPage).toHaveBeenLastCalledWith('b1', { categoryId: 'c1' });
  expect(text()).toContain('Winter Boots');
  pages.findPagePrompts.mockResolvedValue({ ok: true, prompts: [] });
  await press('100');
  await press('Find prompts');
  expect(pages.findPagePrompts).toHaveBeenLastCalledWith('b1', PAGE, 100);
  expect(text()).toContain('We found no new prompts');
});

it('says beforehand what waits for a spot, and stops where there is none', async () => {
  quota(98);
  await show();
  await address('acme.example/winter-boots');
  await press('Find prompts');
  await press('Next');
  expect(text()).toContain('2 fit your plan. The other 1 are saved');
  await press('Back');
  quota(100);
  await press('Give a page');
  await press('Find prompts');
  await press('Next');
  expect(text()).toContain('no free tracking spot');
  expect(
    [...container.querySelectorAll('button')].findLast((b) => b.textContent === 'Next')!.disabled,
  ).toBe(true);
});
