import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { forgetKept } from '@/lib/kept-reads';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { AgentPrompt, AgentRun, AgentSetup } from '@/lib/simulation/agents';
import { promptBasis } from '@/lib/simulation/basis';

const actions = vi.hoisted(() => ({
  getAgentSetup: vi.fn(),
  getAgentRun: vi.fn(),
  getAgentResults: vi.fn(),
  getAgentResult: vi.fn(),
  wordAgentTasks: vi.fn(),
  getTaskKind: vi.fn(),
  addAgentBehaviour: vi.fn(),
  deleteAgentBehaviour: vi.fn(),
  startAgents: vi.fn(),
}));
vi.mock('@/lib/actions/simulation-agents', () => actions);
vi.mock('@/components/action-center/new-action-sheet', () => ({ NewActionSheet: () => null }));
const adding = vi.hoisted(() => ({ getLocationQuota: vi.fn(), importPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => adding);
vi.mock('@/components/prompts/platform-confirm', () => ({
  usePlatformConfirm: () => ({
    askPlatforms: async () => ({ platforms: ['chatgpt-web'], models: [] }),
  }),
}));
const said = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { success: said, error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/actions/team', () => ({ listBrandMembers: async () => [] }));
vi.mock('@/lib/actions/white-label', () => ({ getReportBranding: async () => null }));
vi.mock('@/lib/activity-log/note-transfer', () => ({ noteExport: () => {} }));
vi.mock('@/lib/actions/purchase-requests', () => ({}));
vi.mock('./_view', () => ({
  SimulationView: ({ switcher }: { switcher: React.ReactNode }) => <div>People side{switcher}</div>,
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: object) => unknown) => pick({ activeBrandId: 'b1', brands: [] }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
const { SimulationSides } = await import('./_sides');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prompt = (id: string, over: Partial<AgentPrompt> = {}): AgentPrompt => ({
  id,
  text: `Question ${id}`,
  topic: null,
  stage: 'choose',
  kind: 'choose',
  done: null,
  ...over,
});
const setup = (over: Partial<AgentSetup> = {}): AgentSetup => ({
  limit: 20,
  countries: [{ code: 'DE', currency: 'EUR' }],
  prompts: [prompt('p1'), prompt('p2', { stage: 'learn', kind: 'inform' })],
  behaviours: { choose: ['cheapest', 'trust'], inform: ['short'], own: [], most: 10 },
  run: null,
  allowance: null,
  pausedUntil: null,
  ...over,
});
const run = (over: Partial<AgentRun> = {}): AgentRun => ({
  id: 'r1',
  status: 'running',
  error: null,
  tasks_total: 4,
  tasks_done: 1,
  finished_at: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();
const text = () => container.textContent;
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name));
const press = (name: string) => act(async () => button(name)!.click());
const begin = () =>
  act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Start')!.click(),
  );
const tick = (at: number) =>
  act(async () => container.querySelectorAll<HTMLElement>('li [role="checkbox"]')[at].click());
const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const field = (label: string) =>
  document.getElementById(
    [...container.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.htmlFor,
  ) as HTMLInputElement;

async function show({
  role = 'manager' as TeamRole,
  isLocked = false,
  data = setup(),
  latest = null as AgentRun | null,
} = {}) {
  actions.getAgentSetup.mockResolvedValue({ ok: true, setup: data });
  actions.getAgentRun.mockResolvedValue(latest);
  actions.getAgentResults.mockResolvedValue(null);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <UpgradeDialogContext.Provider value={{ isLocked, openUpgrade } as never}>
            <SimulationSides />
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  await press('AI agents');
}

beforeEach(() => {
  forgetKept();
  vi.resetAllMocks();
  actions.wordAgentTasks.mockImplementation(async (_brand: string, ids: string[]) => ({
    ok: true,
    tasks: ids.map((id) => ({
      promptId: id,
      kind: id === 'p2' ? 'inform' : 'choose',
      task: `Do ${id}`,
      worded: true,
    })),
  }));
  actions.startAgents.mockResolvedValue({ ok: true, runId: 'r1' });
  actions.getTaskKind.mockResolvedValue('choose');
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

it('turns the prompts picked into tasks and starts with their conditions', async () => {
  await show();
  expect(button('Next')!.disabled).toBe(true);
  await tick(0);
  await tick(1);
  // Nothing is worded until the person moves on.
  expect(actions.wordAgentTasks).not.toHaveBeenCalled();
  await press('Next');
  expect(actions.wordAgentTasks).toHaveBeenCalledExactlyOnceWith('b1', ['p1', 'p2']);
  const [first, second] = container.querySelectorAll('textarea');
  expect([first.value, second.value]).toEqual(['Do p1', 'Do p2']);
  await type(first, 'Find boots');
  await press('Choose where to buy');
  await type(field('Budget, at most (EUR)'), '150');
  await type(field('Time'), '3');
  await type(field('Place'), ' Berlin ');
  await press('Next');
  expect(text()).toContain('Picked: 2. 100 tries for each task, about 50 each.');
  expect(text()).toContain('Picked: 1. 100 tries for each task, about 100 each.');
  await press('Takes the first that fits');
  await press('Next');
  expect(text()).toContain('2 tasks, 100 tries each. It uses 2 prompts of your allowance.');
  expect(text()).toContain(
    'Choose where to buy · At most 150 EUR · Within 3 days · Berlin · Germany',
  );
  await begin();
  expect(actions.startAgents).toHaveBeenCalledWith(
    'b1',
    { choose: ['cheapest', 'trust', 'first'], inform: ['short'] },
    [
      {
        promptId: 'p1',
        kind: 'choose',
        text: 'Find boots',
        country: 'DE',
        goal: 'buy',
        budget: 150,
        days: 3,
        place: 'Berlin',
      },
      // A question has no goal and no conditions.
      { promptId: 'p2', kind: 'inform', text: 'Do p2', country: 'DE' },
    ],
  );
  expect(text()).toContain('Agents are searching and reading pages…');
  expect(button('Next')).toBeUndefined();
});

it('lists prompts with a basis first, and says what each is based on', async () => {
  await show({
    data: setup({
      prompts: [
        prompt('p1', { basis: promptBasis('agents', undefined) }),
        prompt('p2', { basis: promptBasis('manual', { bars: 2, level: 'low', total: 20 }) }),
      ],
    }),
  });
  const rows = [...container.querySelectorAll('li:has([role="checkbox"])')].map(
    (li) => li.textContent,
  );
  expect(rows[0]).toContain('Question p2Has a basis');
  expect(rows[0]).toContain('Google demand: Low');
  expect(rows[1]).toContain('Question p1Guess');
  expect(text()).toContain('Prompts with a basis come first.');
});

it('picks the questions just added at once, as many as there is room for', async () => {
  adding.getLocationQuota.mockResolvedValue({ maxPrompts: -1, used: 0, region: 'DE' });
  adding.importPrompts.mockResolvedValue({
    importedIdx: [0, 1],
    promptIds: ['n1', 'n2'],
    waitingIdx: [],
    analysisStarted: false,
  });
  await show({ data: setup({ limit: 2 }) });
  await tick(0);
  await press('Add my questions');
  expect(text()).toContain('You can pick them as tasks right away.');
  await type(container.querySelector('textarea')!, 'Do you ship?\nIs it warm?');
  actions.getAgentSetup.mockResolvedValue({
    ok: true,
    setup: setup({ limit: 2, prompts: [prompt('p1'), prompt('n1'), prompt('n2')] }),
  });
  await press('Just add');
  expect(said).toHaveBeenCalledWith(
    'Questions added to the list: 2. Picked: 1, as many as there is room for.',
  );
  const rows = [...container.querySelectorAll('li:has([role="checkbox"])')];
  expect(rows.map((li) => li.textContent!.slice(0, 11))).toEqual([
    'Question n1',
    'Question n2',
    'Question p1',
  ]);
  const on = (li: Element) => li.querySelector('[role="checkbox"]')!.getAttribute('aria-checked');
  expect(rows.map(on)).toEqual(['true', 'false', 'true']);
  await press('Next');
  expect(actions.wordAgentTasks).toHaveBeenCalledWith('b1', ['p1', 'n1']);
});

it('words a prompt once, and only those picked since', async () => {
  await show();
  await tick(0);
  await press('Next');
  await press('Back');
  await press('Next');
  expect(actions.wordAgentTasks).toHaveBeenCalledOnce();
  await press('Back');
  await tick(1);
  await press('Next');
  expect(actions.wordAgentTasks).toHaveBeenLastCalledWith('b1', ['p2']);
});

it('goes on with the prompts as they are when they can’t be worded', async () => {
  actions.wordAgentTasks.mockRejectedValue(new Error('down'));
  await show();
  await tick(0);
  await press('Next');
  expect(container.querySelector('textarea')!.value).toBe('Question p1');
  expect(text()).toContain("Some prompts couldn't be turned into tasks");
  expect(button('Next')!.disabled).toBe(false);
});

it('takes a task written by hand, also one that only asks for an answer', async () => {
  await show();
  await press("I'll write it");
  expect(text()).toContain('Write the task first.');
  await type(container.querySelector('textarea')!, ' How do I clean boots? ');
  await press('Next');
  expect(actions.wordAgentTasks).not.toHaveBeenCalled();
  expect(text()).toContain('Budget');
  await press('Just find out');
  expect(text()).not.toContain('Budget');
  await press('Next');
  expect(text()).toContain('Who should look for the answer?');
  await press('Next');
  await begin();
  expect(actions.startAgents.mock.calls[0][2]).toEqual([
    { promptId: null, kind: 'inform', text: 'How do I clean boots?', country: 'DE' },
  ]);
});

it('asks for no budget where the country’s currency isn’t known', async () => {
  await show({ data: setup({ countries: [] }) });
  await tick(0);
  await press('Next');
  expect(text()).not.toContain('Budget');
  expect(text()).toContain('Time, at most (days)');
});

it('holds the way on for a wrong number and for no agent at all', async () => {
  await show();
  await tick(0);
  await press('Next');
  await type(field('Time'), '1.5');
  expect(text()).toContain('at most 365 days');
  expect(button('Next')!.disabled).toBe(true);
  await type(field('Time'), '');
  await press('Next');
  await press('Looks for the cheapest');
  await press('Looks for trust');
  expect(text()).toContain('Pick at least one agent.');
  expect(button('Next')!.disabled).toBe(true);
});

it('words speed and returns for an appointment', async () => {
  await show();
  await tick(0);
  await press('Next');
  await press('Choose where to book');
  await press('Next');
  expect(text()).toContain('Wants the earliest appointment');
  expect(text()).toContain('Checks the guarantee');
  expect(text()).not.toContain('Wants it fast');
});

it('adds an agent of the brand’s own, which is then on, and deletes it', async () => {
  const own = { name: 'Gift buyer', priorities: ['price', 'rating'], decides: 'compare' };
  actions.addAgentBehaviour.mockResolvedValue({
    ok: true,
    behaviour: { id: 'o1', ...own, wish: null },
  });
  actions.deleteAgentBehaviour.mockResolvedValue({ ok: true });
  await show();
  await tick(0);
  await press('Next');
  await press('Next');
  await press('Create new agent');
  await press('Save');
  expect(text()).toContain('Write a name and pick what it looks at.');
  await type(field('Name'), 'Gift buyer');
  await press('Price');
  await press('Ratings and reviews');
  await press('Save');
  expect(actions.addAgentBehaviour).toHaveBeenCalledWith('b1', { ...own, wish: '' });
  expect(text()).toContain('Price, Ratings and reviews · Compares them all');
  expect(text()).toContain('Picked: 3.');
  await press('Delete');
  await act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((b) => b.textContent === 'Delete')!
      .click(),
  );
  expect(actions.deleteAgentBehaviour).toHaveBeenCalledWith('b1', 'o1');
  expect(text()).toContain('Picked: 2.');
});

it('keeps a kind’s agents as they were when no task needs them any more', async () => {
  await show();
  await tick(0);
  await tick(1);
  await press('Next');
  await press('Next');
  await press('Wants a short answer');
  expect(button('Next')!.disabled).toBe(true);
  await press('Back');
  await press('Back');
  await tick(1);
  await press('Next');
  await press('Next');
  await press('Next');
  await begin();
  expect(actions.startAgents.mock.calls[0][1]).toEqual({
    choose: ['cheapest', 'trust'],
    inform: ['short'],
  });
});

it('picks no more than what is left', async () => {
  const allowance = { limit: 10, used: 9, left: 1, resetsAt: null };
  await show({ data: setup({ allowance: allowance as never }) });
  await tick(0);
  const boxes = container.querySelectorAll('li [role="checkbox"]');
  expect(boxes[1].getAttribute('aria-disabled') ?? boxes[1].getAttribute('data-disabled')).not.toBe(
    null,
  );
});

it.each([
  ['daily_limit', 'Too many tasks gave no result'],
  ['search', 'none is set up on this server'],
  ['own_key', "Your own AI key doesn't work."],
])('says why it can’t start: %s', async (failure, words) => {
  actions.startAgents.mockResolvedValue({ ok: false, failure });
  await show();
  await tick(0);
  await press('Next');
  await press('Next');
  await press('Next');
  await begin();
  expect(container.querySelector('[role="alert"]')!.textContent).toContain(words);
});

it('asks for a plan instead of starting where the workspace is read-only', async () => {
  await show({ isLocked: true });
  await tick(0);
  await press('Next');
  await press('Next');
  await press('Next');
  await begin();
  expect(openUpgrade).toHaveBeenCalled();
  expect(actions.startAgents).not.toHaveBeenCalled();
});

it('follows a run to its end', async () => {
  vi.useFakeTimers();
  await show({ data: setup({ run: run() }), latest: run({ tasks_done: 2 }) });
  expect(text()).toContain('1 of 4 tasks done');
  expect(button('Next')).toBeUndefined();
  await act(async () => vi.advanceTimersByTimeAsync(4000));
  expect(text()).toContain('2 of 4 tasks done');
  const ended = run({ status: 'done', tasks_done: 4 });
  actions.getAgentRun.mockResolvedValue(ended);
  actions.getAgentSetup.mockResolvedValue({ ok: true, setup: setup({ run: ended }) });
  await act(async () => vi.advanceTimersByTimeAsync(4000));
  // Its results open; the set-up says it is done.
  expect(button('Results')!.getAttribute('aria-current')).toBe('page');
  await press('Set-up');
  expect(text()).toContain('The last simulation is done: 4 tasks.');
  expect(button('Next')).toBeDefined();
});

it.each([
  ['search', 'No search gave a result.'],
  ['own_key', 'AI key'],
  ['something new', 'Something went wrong.'],
])('says why a run stopped: %s', async (error, words) => {
  await show({ data: setup({ run: run({ status: 'failed', error }) }) });
  expect(container.querySelector('[role="alert"]')!.textContent).toContain(words);
});

it('shows others how a run stands, without the set-up', async () => {
  await show({ role: 'analyst', latest: run() });
  expect(actions.getAgentSetup).not.toHaveBeenCalled();
  expect(text()).toContain('1 of 4 tasks done');
  expect(button('Next')).toBeUndefined();
});

it('keeps the side in the address, and opens on it again', async () => {
  await show();
  expect(window.location.search).toBe('?side=agents');
  await press('People');
  expect(window.location.search).toBe('');
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role="analyst">
          <SimulationSides first="agents" />
        </RoleProvider>
      </NextIntlClientProvider>,
    ),
  );
  expect(text()).not.toContain('People side');
});

it('guesses a question written by hand, until the person says how far', async () => {
  actions.getTaskKind.mockResolvedValue('inform');
  await show();
  await press('I');
  await type(container.querySelector('textarea')!, 'How should I store boots?');
  await press('Next');
  expect(actions.getTaskKind).toHaveBeenCalledWith('b1', 'How should I store boots?');
  expect(button('Just find out')!.getAttribute('aria-pressed')).toBe('true');
  await press('Choose where to buy');
  await press('Back');
  await press('Next');
  expect(actions.getTaskKind).toHaveBeenCalledTimes(1);
  expect(button('Choose where to buy')!.getAttribute('aria-pressed')).toBe('true');
});

it('says when it opens again after too many tasks without a result', async () => {
  await show({ data: setup({ pausedUntil: '2027-01-12T10:00:00Z' }) });
  await tick(0);
  expect(text()).toContain('You can start again on January 12, 2027.');
  expect(button('Next')!.hasAttribute('disabled')).toBe(true);
});

it('goes back to the people', async () => {
  await show();
  await press('People');
  expect(text()).toContain('People side');
});

it('says that a run waits for its turn, and when that took too long', async () => {
  await show({ data: setup({ run: run({ in_line: true }) }) });
  expect(text()).toContain('You’re in the queue');
  expect(text()).not.toContain('1 of 4 tasks done');
});

it('says when the turn of a run took too long to come', async () => {
  await show({ data: setup({ run: run({ status: 'failed', error: 'busy' }) }) });
  expect(text()).toContain('It waited too long for its turn');
});
