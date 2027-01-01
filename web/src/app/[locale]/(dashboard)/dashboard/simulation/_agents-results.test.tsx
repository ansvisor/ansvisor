import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { AgentResult, AgentResults, AgentTaskRow } from '@/lib/simulation/agent-results';
import { promptBasis } from '@/lib/simulation/basis';

const actions = vi.hoisted(() => ({
  getAgentSetup: vi.fn(),
  getAgentRun: vi.fn(),
  getAgentResults: vi.fn(),
  getAgentResult: vi.fn(),
  getAgentPage: vi.fn(),
  tryAgentChanges: vi.fn(),
}));
const sheet = vi.hoisted(() =>
  vi.fn<
    (props: { open: boolean; onCreated?: (made: object) => void; initial?: object | null }) => null
  >(),
);
vi.mock('@/components/action-center/new-action-sheet', () => ({ NewActionSheet: sheet }));
vi.mock('@/lib/actions/team', () => ({ listBrandMembers: async () => [] }));
vi.mock('@/lib/actions/simulation-agents', () => actions);
const traffic = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/simulation-page-traffic', () => ({ getPageTraffic: traffic }));
vi.mock('@/lib/actions/white-label', () => ({
  getReportBranding: async () => null,
  getExportBranding: async () => ({ ok: true, branding: null }),
}));
vi.mock('@/lib/activity-log/note-transfer', () => ({ noteExport: () => {} }));
vi.mock('@/lib/actions/purchase-requests', () => ({}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/card-image', () => ({ CardImage: () => null }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: object) => unknown) => pick({ activeBrandId: 'b1', brands: [] }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
const workbook = vi.hoisted(() => vi.fn());
vi.mock('write-excel-file/browser', () => ({ default: workbook }));
const { AgentsView } = await import('./_agents-view');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (id: string, over: Partial<AgentTaskRow> = {}): AgentTaskRow => ({
  id,
  promptId: null,
  kind: 'choose',
  text: `Task ${id}`,
  found: true,
  reason: null,
  tries: 100,
  chosen: 20,
  named: null,
  rival: { name: 'Rival', type: 'rival', chosen: 60 },
  ...over,
});
const RUNS = [
  { id: 'r2', finished_at: '2027-01-02T10:00:00Z', tasks_total: 3 },
  { id: 'r1', finished_at: '2027-01-01T10:00:00Z', tasks_total: 1 },
];
const results = (tasks: AgentTaskRow[], runs = RUNS.slice(0, 1)): AgentResults => ({
  runs,
  run: runs[0],
  tasks,
});
const REACHED = { b1: [90, 70, 30, 20], r: [95, 90, 80, 60] };
const detail = (id: string, over: Partial<AgentResult> = {}): AgentResult => ({
  id,
  runId: 'r2',
  promptId: null,
  finishedAt: '2027-01-02T10:00:00Z',
  kind: 'choose',
  task: {
    text: `Task ${id}`,
    goal: 'buy',
    budget: 3000,
    days: 3,
    place: null,
    country: 'DE',
    currency: 'EUR',
  },
  found: true,
  reason: null,
  queries: ['winter boots'],
  companies: [
    {
      id: 'b1',
      own: true,
      name: 'Us',
      type: 'own',
      url: null,
      seen: true,
      state: null,
      facts: { fits: true, price: 2500, speed: null, rating: 4.5, returns: { free: true } },
    },
    {
      id: 'r',
      own: false,
      name: 'Rival',
      type: 'rival',
      url: null,
      seen: true,
      state: null,
      facts: { fits: true, price: 2900, speed: 1, features: 4 },
    },
  ],
  own: 'b1',
  behaviours: [
    { id: 'cheapest', name: null, priorities: ['price'], decides: 'compare', wish: null },
    { id: 'o1', name: 'Gift buyer', priorities: ['rating'], decides: 'strict', wish: 'Local' },
  ],
  outcome: {
    tries: 100,
    chosen: { b1: 20, r: 60 },
    nobody: 20,
    steps: {
      '*': { tries: 100, reached: REACHED, loss: { step: 'conditions', lost: 40 } },
      cheapest: { tries: 50, reached: { b1: [45, 40, 30, 18] }, loss: null },
      o1: { tries: 50, reached: { b1: [45, 30, 0, 2] }, loss: null },
    },
    names: null,
  },
  examples: {
    cheapest: {
      behaviour: 'cheapest',
      found: ['r', 'b1'],
      opened: ['r', 'b1'],
      passed: ['r'],
      chosen: 'r',
    },
    o1: { behaviour: 'o1', found: ['r'], opened: ['r'], passed: [], chosen: null },
  },
  changes: [
    { change: 'speed', more: 24, together: 24, effect: 'high' },
    { change: 'found', more: 4, together: 4, effect: 'some' },
    { change: 'price', more: 0, together: 0, effect: 'low' },
  ],
  overBudget: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onPeople = vi.fn();
const text = () => container.textContent;
const button = (name: string) =>
  [...container.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
const press = (name: string) => act(async () => button(name)!.click());

async function show(list: AgentResults | null, { role = 'viewer' as TeamRole } = {}) {
  actions.getAgentResults.mockResolvedValue(list);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <UpgradeDialogContext.Provider value={{ isLocked: false, openUpgrade() {} } as never}>
            <AgentsView switcher={null} onPeople={onPeople} />
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  window.scrollTo = vi.fn();
  actions.getAgentRun.mockResolvedValue(null);
  actions.getAgentResult.mockImplementation(async (_brand: string, id: string) => detail(id));
  actions.getAgentSetup.mockResolvedValue({
    ok: true,
    setup: {
      limit: 20,
      countries: [],
      prompts: [],
      behaviours: { choose: ['cheapest'], inform: ['short'], own: [], most: 10 },
      run: null,
      allowance: null,
    },
  });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('shows everyone whom the agents chose, where the brand was lost and what was found', async () => {
  await show(results([row('a')]));
  expect(text()).toContain('You were chosen in 20 of 100 tries.');
  expect(text()).toContain('At most 3,000 EUR · Within 3 days');
  expect(text()).toContain('Chose nobody');
  // Forty were lost at the conditions, and the page doesn't say how long it takes.
  expect(text()).toContain("In 40 tries your page didn't meet the conditions.");
  expect(text()).toContain('Not found on your page: Delivery time.');
  expect(text()).toContain('18 of 50');
  expect(text()).toContain('Gift buyer');
  const speed = [...container.querySelectorAll('tbody tr')].find((tr) =>
    tr.textContent!.startsWith('Delivery time'),
  )!;
  expect([...speed.querySelectorAll('td')].map((td) => td.textContent)).toEqual([
    'Not found',
    '1 day',
  ]);
  expect(text()).toContain('€2,500');
  expect(text()).toContain('4.5 of 5');
  // One task: nothing to switch between.
  expect(text()).not.toContain('All tasks');
  await press('See people');
  expect(onPeople).toHaveBeenCalled();
});

it('says what each task’s prompt is based on, and nothing of one written by hand', async () => {
  const bases = { p: promptBasis('gsc', undefined) };
  await show({ ...results([row('a', { promptId: 'p' }), row('b', { promptId: null })]), bases });
  const lines = [...container.querySelectorAll('[data-basis]')];
  expect(lines.map((line) => line.textContent)).toEqual([
    'Has a basis · Google Search ConsoleGoogle demand not measured yet',
  ]);
});

it('says why the page missed the conditions, with both numbers', async () => {
  const base = detail('a');
  const [own, rival] = base.companies;
  actions.getAgentResult.mockResolvedValue({
    ...base,
    task: { ...base.task, budget: 22, place: 'Bonn' },
    companies: [{ ...own, facts: { fits: true, price: 24, speed: 5, place: false } }, rival],
  });
  await show(results([row('a')]));
  expect(text()).toContain('Your price is €24.00, the budget is €22.00.');
  expect(text()).toContain('Your page says 5 days, the task allows 3 days at most.');
  expect(text()).toContain("Your page says you don't serve Bonn.");
});

it('opens on the weakest task, and another from the list', async () => {
  await show(
    results([
      row('a', { chosen: 50 }),
      row('b', { chosen: 3 }),
      row('c', { found: false, reason: 'no_offer', rival: null }),
    ]),
  );
  expect(actions.getAgentResult).toHaveBeenLastCalledWith('b1', 'b');
  await press('Open: Task a');
  expect(actions.getAgentResult).toHaveBeenLastCalledWith('b1', 'a');
  await press('Open: Task c');
  expect(text()).toContain('No result');
  expect(text()).toContain('No page that sells or offers this was found.');
  expect(text()).toContain('It took nothing from your allowance.');
  // There is nothing to read for it.
  expect(actions.getAgentResult).toHaveBeenCalledTimes(2);
});

it('tells for a question whose page was the source and whose name was written', async () => {
  const base = detail('q');
  actions.getAgentResult.mockResolvedValue({
    ...base,
    kind: 'inform',
    task: { ...base.task, goal: null, budget: null, days: null },
    behaviours: [
      { id: 'steps', name: null, priorities: ['steps'], decides: 'compare', wish: null },
    ],
    outcome: {
      ...base.outcome!,
      names: {
        b1: { recommended: 2, named: 10, link: 31 },
        r: { recommended: 20, named: 30, link: 5 },
      },
    },
  });
  await show(results([row('q', { kind: 'inform', named: 12 })]));
  expect(text()).toContain('You were the source in 20 of 100 tries.');
  expect(text()).toContain('This is not a number of visits');
  expect(text()).toContain('12 of 100 answers name you. 2 of them recommend you.');
  expect(text()).toContain("31 answers used your page but didn't write your name.");
  // A study's averages, said to be that.
  expect(text()).toContain('not your result');
  expect(container.querySelector('a[href="/dashboard/traffic"]')).not.toBeNull();
});

it('says why the brand’s own page wasn’t opened', async () => {
  const base = detail('a');
  const [own, rival] = base.companies;
  actions.getAgentResult.mockResolvedValue({
    ...base,
    companies: [{ ...own, state: 'closed', facts: {} }, rival],
  });
  await show(results([row('a')]));
  expect(text()).toContain("Your site's rules don't let agents open this page.");
  expect(text()).toContain("Couldn't be opened");
  expect(text()).not.toContain('Not found on your page');
});

it('keeps a long name on one line, whole in its title', async () => {
  const long = 'a-very-long-name-of-a-shop-that-goes-on-and-on.example.com';
  const base = detail('a');
  const [own, rival] = base.companies;
  actions.getAgentResult.mockResolvedValue({
    ...base,
    companies: [own, { ...rival, name: long }],
  });
  await show(results([row('a', { rival: { name: long, type: 'rival', chosen: 60 } }), row('b')]));
  const names = [...container.querySelectorAll(`bdi[title="${long}"]`)];
  // In the bar's words, in the table and in the list.
  expect(names.length).toBeGreaterThanOrEqual(3);
  expect(names.every((name) => name.className.includes('truncate'))).toBe(true);
  expect(text()).toContain('a-very-long-name-of-a-shop-that…, 60');
});

it('reads a task again when it couldn’t be read', async () => {
  actions.getAgentResult.mockRejectedValueOnce(new Error('down'));
  await show(results([row('a')]));
  expect(text()).toContain("This result can't be read right now.");
  await press('Try again');
  expect(text()).toContain('You were chosen in 20 of 100 tries.');
});

it('keeps the set-up a tab away for who can start one', async () => {
  await show(results([row('a')]), { role: 'manager' });
  expect(button('Results')!.getAttribute('aria-current')).toBe('page');
  await press('Set-up');
  expect(text()).toContain('What should the agent do?');
  expect(text()).not.toContain('Who did they choose?');
});

it('says when there is nothing yet', async () => {
  await show(null, { role: 'manager' });
  await press('Results');
  expect(text()).toContain('No results yet. Start a simulation');
});

it('suggests what to change, the most effect first, and adds it to the Action Center', async () => {
  actions.getAgentResult.mockResolvedValue(detail('a', { promptId: 'p1' }));
  await show(results([row('a')]), { role: 'manager' });
  await press('See suggestions');
  const items = [...container.querySelectorAll('li')].map((li) => li.textContent);
  expect(items[0]).toContain('The delivery time');
  expect(items[1]).toContain('A page for the search “winter boots”');
  await press('Create action: The delivery time');
  expect(sheet.mock.lastCall![0]).toMatchObject({
    open: true,
    initial: {
      title: 'Add: The delivery time',
      category: 'growth',
      promptIds: ['p1'],
      key: 'simulation:a:speed',
    },
  });
  // Once made, it opens instead: the same one isn't added twice, not even after another view.
  await act(async () => sheet.mock.lastCall![0].onCreated!({ actionId: 'made-1', actionNo: 7 }));
  await press('Summary');
  await press('Suggestions');
  expect(button('Create action: The delivery time')).toBeUndefined();
  const link = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Open action')!;
  expect(link.getAttribute('href')).toContain('action=made-1');
});

it('opens an action made of a suggestion before, also after a reload', async () => {
  const made = { 'simulation:a:speed': 'made-9' };
  await show({ ...results([row('a')]), made }, { role: 'manager' });
  await press('Suggestions');
  expect(button('Create action: The delivery time')).toBeUndefined();
  const link = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Open action')!;
  expect(link.getAttribute('href')).toContain('action=made-9');
});

it('promises nothing of what changes nothing, shows it as missing, and says what stays in the way', async () => {
  const base = detail('a');
  const [own, rival] = base.companies;
  const none = { more: 0, together: 0, effect: 'low' } as const;
  actions.getAgentResult.mockResolvedValue({
    ...base,
    companies: [{ ...own, facts: { ...own.facts, price: 3200 } }, rival],
    changes: [{ change: 'speed', ...none }],
    overBudget: { price: 3200, budget: 3000 },
  });
  actions.tryAgentChanges.mockResolvedValue(null);
  await show(results([row('a')]), { role: 'manager' });
  await press('Suggestions');
  expect(text()).toContain('Nothing you could write on your page would change this result.');
  expect(text()).toContain('Your price is €3,200.00, the budget is €3,000.00.');
  const missing = [...container.querySelectorAll('li')]
    .map((li) => li.textContent!)
    .filter((li) => li.includes('The delivery time'));
  expect(missing).toHaveLength(1);
  expect(missing[0]).toContain('Writing it would hardly change this result by itself.');
  expect(missing[0]).not.toContain('Effect:');
  expect(button('Create action: The delivery time')).toBeDefined();
  // The price at the budget is there to try, and is not ticked with the rest.
  await press('What if?');
  expect(text()).toContain('If your price fit the budget (€3,000.00)');
  expect(text()).toContain('Your price today: €3,200.00. Only a try, not advice.');
  await press(messages.simulation.whatIf.all);
  expect(actions.tryAgentChanges).toHaveBeenLastCalledWith('b1', 'a', ['speed']);
  const boxes = container.querySelectorAll<HTMLElement>('[role="checkbox"]');
  await act(async () => boxes[1].click());
  expect(actions.tryAgentChanges).toHaveBeenLastCalledWith('b1', 'a', ['speed', 'budget']);
});

it('says when one only helps together with the others', async () => {
  actions.getAgentResult.mockResolvedValue(
    detail('a', { changes: [{ change: 'speed', more: 0, together: 9, effect: 'some' }] }),
  );
  await show(results([row('a')]));
  await press('Suggestions');
  expect(text()).toContain('It helps together with the others here.');
});

it('shows a viewer the suggestions, without adding them', async () => {
  await show(results([row('a')]));
  await press('Suggestions');
  expect(text()).toContain('The delivery time');
  expect(button('Create action: The delivery time')).toBeUndefined();
});

it('tries changes on the same tries, and says so when it couldn’t', async () => {
  const sums = { chosen: 20, named: null, sums: { b1: 20, r: 60 }, nobody: 20 };
  actions.tryAgentChanges.mockRejectedValueOnce(new Error('down')).mockResolvedValue({
    on: ['speed'],
    before: sums,
    after: { chosen: 44, named: null, sums: { b1: 44, r: 46 }, nobody: 10 },
  });
  await show(results([row('a')]));
  await press('What if?');
  expect(actions.tryAgentChanges).not.toHaveBeenCalled();
  const tick = () =>
    act(async () => container.querySelector<HTMLElement>('[role="checkbox"]')!.click());
  await tick();
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  await act(async () => container.querySelector<HTMLElement>('[role="alert"] button')!.click());
  expect(actions.tryAgentChanges).toHaveBeenLastCalledWith('b1', 'a', ['speed']);
  expect(text()).toContain('44');
  await tick();
  expect(text()).not.toContain('44');
});

it('maps the way to the choice for everyone, with the biggest loss marked', async () => {
  await show(results([row('a')]));
  await press('Journey map');
  expect(text()).toContain('You drop out the most at “Conditions”.');
  const steps = [...container.querySelectorAll('ol > li')];
  expect(steps.map((li) => li.textContent!.includes('Biggest loss'))).toEqual([
    false,
    false,
    true,
    false,
  ]);
  // Most first at each step.
  expect([...steps[2].querySelectorAll('li')].map((li) => li.textContent)).toEqual([
    'Rival80',
    'You30',
  ]);
  await press('See suggestions');
  expect(text()).toContain('To be chosen by agents');
});

it('follows one agent’s try, and says where your page was left out', async () => {
  await show(results([row('a')]));
  await press('See the way: Gift buyer');
  expect(button('Gift buyer')!.getAttribute('aria-pressed')).toBe('true');
  expect(text()).toContain("It didn't open your page");
  expect(text()).toContain("The search didn't show you.");
  expect(text()).toContain('It chose nobody');
  const cheapest = [...container.querySelectorAll('[role="group"] button')][1] as HTMLElement;
  await act(async () => cheapest.click());
  expect(text()).toContain('It opened your page');
  expect(text()).toContain('Left out. Not found on the page: Delivery time.');
  expect(text()).toContain('It chose: Rival');
  expect(text()).toContain('They bought nothing');
});

const PAGE = 'https://us.example/boots';
const ofPage = (over: object = {}) => ({
  url: PAGE,
  tasks: Array.from({ length: 9 }, (_, i) => ({
    ...row(`t${i}`, { chosen: 90 - i, kind: i ? 'choose' : 'inform' }),
    runId: i === 8 ? 'r1' : 'r2',
  })),
  buying: 8,
  average: 20,
  winner: { name: 'Rival', tasks: 5 },
  rise: { from: 20, to: 30 },
  changes: [
    {
      change: 'speed',
      kind: null,
      book: false,
      place: null,
      state: null,
      url: PAGE,
      query: null,
      tasks: 6,
      promptIds: ['p1', 'p2'],
      effect: 'high',
      elsewhere: false,
    },
  ],
  missing: [],
  ...over,
});
const forPage = () => ({
  ...results([row('a'), row('b'), row('c')], RUNS),
  pages: [{ url: PAGE, tasks: 2 }],
});

it('downloads what the page shows: its prompts of every run', async () => {
  const page = ofPage();
  actions.getAgentPage.mockResolvedValue(page);
  actions.getAgentResult.mockResolvedValue(null);
  traffic.mockResolvedValue(null);
  const toFile = vi.fn();
  workbook.mockReturnValue({ toFile });
  await show(forPage());
  await press('Results');
  await press('Download all');
  const choice = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')][0];
  await act(async () => choice.click());
  await vi.waitFor(() => expect(toFile).toHaveBeenCalled());
  const [tasks] = workbook.mock.lastCall![0] as { data: unknown[][] }[];
  expect(tasks.data.slice(1).map(([task]) => task)).toEqual(page.tasks.map((task) => task.text));
  expect(toFile.mock.lastCall![0]).toMatch(/ai-agents_page_\d{4}-\d\d-\d\d\.xlsx$/);
});

it('opens a run made for a page with the page, and one of its prompts in its own run', async () => {
  actions.getAgentPage.mockResolvedValue(ofPage());
  traffic.mockResolvedValue({
    visits: 400,
    sells: true,
    sales: 12,
    revenue: 2400,
    keyEvents: 0,
    currency: 'EUR',
  });
  await show(forPage(), { role: 'admin' });
  await press('Results');
  expect(actions.getAgentPage).toHaveBeenCalledWith('b1', PAGE);
  expect(text()).toContain('On average they chose you in 20 of 100 tries.');
  expect(text()).toContain('Rival beat you in 5 of 8 tasks');
  expect(text()).toContain("Questions that only ask to learn aren't in the average.");
  expect(text()).toContain('€2,400');
  expect(text()).toContain('+€600 – €1,200');
  expect(text()).toContain('Helps in 6 of 9 prompts.');
  // The page is over every run: there is none to pick.
  expect(text()).not.toContain('Which simulation');

  await press('Create action');
  expect(sheet.mock.lastCall![0].initial).toMatchObject({
    promptIds: ['p1', 'p2'],
    pages: [PAGE],
    priority: 'high',
  });

  actions.getAgentResults.mockResolvedValue(results([row('t7'), row('t8')], [RUNS[1]]));
  await press('Open: Task t8');
  expect(actions.getAgentResults).toHaveBeenLastCalledWith('b1', 'r1');
  expect(actions.getAgentResult).toHaveBeenLastCalledWith('b1', 't8');
});

it('shows no money without Google Analytics, and no range without a start', async () => {
  actions.getAgentPage.mockResolvedValue(ofPage());
  traffic.mockResolvedValue(null);
  await show(forPage());
  expect(text()).toContain('With our suggestions, being chosen goes from 20 to 30.');
  expect(text()).toContain('Connect Google Analytics');
  expect(text()).not.toContain('€');
  // Connecting is for who can.
  expect(text()).not.toContain('Connect Analytics');
});

it('says why there is no range for a page that is never chosen', async () => {
  actions.getAgentPage.mockResolvedValue(ofPage({ average: 0, rise: { from: 0, to: 30 } }));
  traffic.mockResolvedValue({
    visits: 40,
    sells: true,
    sales: 2,
    revenue: 90,
    keyEvents: 0,
    currency: null,
  });
  await show(forPage());
  expect(text()).toContain("They don't choose you yet");
  expect(text()).not.toContain('Possible extra');
});

it('opens with the task where the page is only a part of the run', async () => {
  await show({ ...forPage(), pages: [{ url: PAGE, tasks: 1 }] });
  expect(actions.getAgentPage).not.toHaveBeenCalled();
  expect(actions.getAgentResult).toHaveBeenCalled();
});

it('tells the prompts another leads from the rest, and what only helps questions', async () => {
  const other = 'https://us.example/p/boot';
  const [change] = ofPage().changes;
  const led = { name: 'Rival', type: 'company' as const, chosen: 60 };
  actions.getAgentPage.mockResolvedValue(
    ofPage({
      tasks: [
        { ...row('lost', { chosen: 20, rival: led }), runId: 'r2', promptId: 'p1' },
        { ...row('won', { chosen: 80, rival: { ...led, chosen: 5 } }), runId: 'r2' },
        { ...row('learn', { kind: 'inform', rival: null }), runId: 'r2', promptId: 'p3' },
      ],
      rise: { from: 50, to: 50 },
      changes: [{ ...change, change: 'steps', promptIds: ['p3'], url: other, elsewhere: true }],
      missing: [{ ...change, change: 'price', tasks: 1, promptIds: ['p1'] }],
    }),
  );
  traffic.mockResolvedValue({
    visits: 40,
    sells: true,
    sales: 20,
    revenue: 900,
    keyEvents: 0,
    currency: 'EUR',
  });
  await show(forPage(), { role: 'admin' });
  const says = text();
  const [lost, rest] = [says.indexOf('Which prompts do you lose?'), says.indexOf('Your other')];
  expect(lost).toBeGreaterThan(-1);
  expect(says.slice(lost, rest)).toContain('Task lost');
  expect(says.slice(lost, rest)).not.toContain('Task won');
  expect(says.slice(rest)).toContain('Task won');
  expect(says).toContain('The suggestions below help with the questions that only ask to learn');
  expect(says).not.toContain('We found nothing to suggest');
  const items = [...container.querySelectorAll('li')].map((li) => li.textContent!);
  const found = items.find((li) => li.includes('us.example/p/boot'))!;
  expect(found).toContain('Agents opened this page of yours, not the one you look at here.');
  const missing = items.find((li) => li.includes('Writing it would hardly change'))!;
  expect(missing).toContain('The price');
  expect(missing).not.toContain('Effect:');
});

it('leaves the results when the plan ended, and asks for a plan in the set-up', async () => {
  actions.getAgentSetup.mockResolvedValue({ ok: false, failure: 'plan' });
  await show(results([row('a')]), { role: 'manager' });
  expect(text()).toContain('Who did they choose?');
  await press('Set-up');
  expect(text()).toContain('A simulation needs an active plan.');
  expect(button('Choose a plan')).toBeDefined();
  expect(button('Try again')).toBeUndefined();
});

it('tries again only what couldn’t be read', async () => {
  actions.getAgentSetup.mockRejectedValue(new Error('down'));
  await show(results([row('a')]), { role: 'manager' });
  expect(text()).toContain('Who did they choose?');
  await press('Set-up');
  expect(text()).toContain("The simulation can't be read right now.");
  await press('Try again');
  expect(actions.getAgentSetup).toHaveBeenCalledTimes(2);
});
