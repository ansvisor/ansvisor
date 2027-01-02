import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { forgetKept } from '@/lib/kept-reads';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { Customer, CustomerGroup } from '@/lib/simulation/customers';
import {
  triedIn,
  type PredictionDetail,
  type ResultRow,
  type SimulationResults,
} from '@/lib/simulation/results';
import type { SimulationReader } from '@/lib/simulation/reader';
import type {
  SimulationPersona,
  SimulationPrompt,
  SimulationRun,
  SimulationSetup,
} from '@/lib/simulation/setup';
import { promptBasis } from '@/lib/simulation/basis';
import type { PackOffer } from '@/lib/simulation/packs';

const actions = vi.hoisted(() => ({
  getSimulationSetup: vi.fn(),
  getSimulationRun: vi.fn(),
  getSimulationResults: vi.fn(),
  getSimulationHistory: vi.fn(),
  getSimulationBasis: vi.fn(),
  getSimulatedPrompts: vi.fn(),
  getSimulationComparison: vi.fn(),
  getSimulationPrediction: vi.fn(),
  getSimulationWhatIf: vi.fn(),
  saveSimulationTry: vi.fn(),
  deleteSimulationTry: vi.fn(),
  getSimulationDownload: vi.fn(),
  startSimulation: vi.fn(),
  saveSimulationReader: vi.fn(),
  startQuickSimulation: vi.fn(),
  getSimulationCustomers: vi.fn(),
  saveSimulationCustomers: vi.fn(),
  forgetSimulationCustomers: vi.fn(),
}));
vi.mock('@/lib/actions/simulation', () => actions);
const path = vi.hoisted(() => ({
  getAnswerPath: vi.fn(),
  getPathSuggestions: vi.fn(),
  trackFanoutQuery: vi.fn(),
}));
vi.mock('@/lib/actions/simulation-path', () => ({
  getAnswerPath: path.getAnswerPath,
  getPathSuggestions: path.getPathSuggestions,
}));
const map = vi.hoisted(() => ({ getJourney: vi.fn(), getJourneyPrompts: vi.fn() }));
vi.mock('@/lib/actions/simulation-journey', () => map);
vi.mock('@/lib/actions/fanout', () => ({ trackFanoutQuery: path.trackFanoutQuery }));
vi.mock('@/components/prompts/platform-confirm', () => ({
  usePlatformConfirm: () => ({
    askPlatforms: async () => ({ platforms: ['chatgpt-web'], models: [] }),
  }),
  usePlatformsOnce: () => ({ pick: async () => ({ platforms: ['chatgpt-web'], models: [] }) }),
}));
vi.mock('@/components/content/new-content-dialog', () => ({
  NewContentDialog: ({ preset }: { preset: object }) => <pre>{JSON.stringify(preset)}</pre>,
}));
const adding = vi.hoisted(() => ({ getLocationQuota: vi.fn(), importPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => adding);
const files = vi.hoisted(() => ({
  getReportBranding: vi.fn(),
  simulationPdf: vi.fn(),
  saveBlob: vi.fn(),
  noteExport: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('@/lib/actions/white-label', () => ({ getReportBranding: files.getReportBranding }));
vi.mock('./_report-pdf', () => ({
  simulationPdf: files.simulationPdf,
  tablesPdf: files.simulationPdf,
}));
vi.mock('@/lib/download', () => ({ saveBlob: files.saveBlob }));
vi.mock('@/lib/activity-log/note-transfer', () => ({ noteExport: files.noteExport }));
vi.mock('sonner', () => ({
  toast: { error: files.toastError, success: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: object) => unknown) =>
    pick({
      activeBrandId: 'b1',
      brands: [{ id: 'b1', name: 'Our Shop', slug: 'our-shop' }],
      getActiveBrand: () => null,
    }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({
    href,
    onClick,
    children,
  }: {
    href: string;
    onClick?: () => void;
    children: React.ReactNode;
  }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </a>
  ),
}));
const { PackOfferProvider } = await import('./_packs');
const { SimulationView } = await import('./_view');
const { ClosedView, UsedUpCard } = await import('./_closed');
const { PlanProvider } = await import('@/components/providers/plan-provider');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prompt = (id: string, over: Partial<SimulationPrompt> = {}): SimulationPrompt => ({
  id: `${id}@`,
  promptId: id,
  region: '',
  main: true,
  text: `Question ${id}`,
  topic: null,
  stage: 'choose',
  tags: [],
  standing: { 'chatgpt-web': 'named' },
  done: null,
  ...over,
});
const setup = (over: Partial<SimulationSetup> = {}): SimulationSetup => ({
  limit: 50,
  platforms: ['chatgpt-web', 'gemini-web'],
  prompts: [
    prompt('p1'),
    prompt('p2', { standing: { 'chatgpt-web': 'missed' } }),
    prompt('p3', { stage: 'learn' }),
  ],
  chosen: null,
  personas: [],
  ...over,
});
const run = (over: Partial<SimulationRun> = {}): SimulationRun => ({
  id: 'r1',
  status: 'running',
  error: null,
  answersTotal: 40,
  answersRead: 10,
  finishedAt: null,
  ...over,
});

const NO_RESULTS: SimulationResults = { run: null, rows: [], stages: [], topics: [], personas: [] };
const row = (id: string, over: Partial<ResultRow> = {}): ResultRow => ({
  id,
  promptKey: `${over.promptId ?? 'q1'}@US`,
  promptId: 'q1',
  region: 'US',
  text: 'Best trail shoes?',
  topic: { id: 't1', name: 'Shoes' },
  regions: ['US'],
  tags: [],
  platform: 'chatgpt-web',
  stage: 'bofu',
  share: 20,
  low: 10,
  high: 30,
  rival: { name: 'Rival Inc', share: 45 },
  reason: { key: 'unsaid', needId: 'n1', need: 'Waterproof' },
  otherMoney: null,
  page: {
    pages: [{ url: 'https://www.shop.example/trail', answers: 3 }],
    answers: 7,
    named: 5,
    tell: 'mentioned',
    said: ['Light'],
    unmet: [],
    unsaid: ['Waterproof'],
    best: 54,
  },
  ...over,
});
const results = (rows: ResultRow[], more: Partial<SimulationResults> = {}): SimulationResults => ({
  run: {
    id: 'r1',
    fromDay: '2026-12-24',
    toDay: '2026-12-30',
    finishedAt: '2026-12-30T10:00:00Z',
    customers: 100,
  },
  rows,
  stages: [],
  topics: [],
  personas: [],
  ...more,
});

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function show({
  role = 'manager' as TeamRole,
  isLocked = false,
  data = setup(),
  latest = null as SimulationRun | null,
  outcome = NO_RESULTS,
  offer = null as PackOffer,
} = {}) {
  // Opened for the first time: nothing kept to show at once.
  if (!container.childElementCount) forgetKept();
  actions.getSimulationSetup.mockResolvedValue({ ok: true, setup: data });
  actions.getSimulationRun.mockResolvedValue(latest);
  actions.getSimulationResults.mockResolvedValue(outcome);
  actions.getSimulatedPrompts.mockResolvedValue(triedIn(outcome.rows));
  await draw({ role, isLocked, offer });
}

/** Opens the page on what was set up, or kept, before. */
async function draw({
  role = 'manager' as TeamRole,
  isLocked = false,
  offer = null as PackOffer,
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <UpgradeDialogContext.Provider value={{ isLocked, openUpgrade } as never}>
            <PackOfferProvider offer={offer}>
              <SimulationView />
            </PackOfferProvider>
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name));
const press = (name: string) => act(async () => button(name)!.click());
/** Its last step has the same name. */
const begin = () =>
  act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Start')!.click(),
  );
/** Looks at the results by prompt, topic, persona or page. */
const look = async (name: string) => {
  await act(async () =>
    container.querySelector<HTMLElement>('[role="combobox"][aria-label="Show"]')!.click(),
  );
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === name,
  )!;
  await act(async () => {
    option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await act(async () => option.click());
};
const listed = () => [...container.querySelectorAll('li label')].map((l) => l.textContent);
const text = () => container.textContent;

beforeEach(() => {
  forgetKept();
  vi.resetAllMocks();
  sessionStorage.clear();
  actions.getSimulationBasis.mockResolvedValue({});
  actions.getSimulationWhatIf.mockResolvedValue(null);
  path.getAnswerPath.mockResolvedValue(null);
  path.getPathSuggestions.mockResolvedValue({ articles: [], sites: [] });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const step = (name: string) =>
  act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>('ol button')]
      .find((b) => b.textContent?.includes(name))!
      .click(),
  );
const persona = (key: string, name: string, topic: SimulationPersona['topic'] = null) => ({
  key,
  name,
  description: `${name} looks for a bargain`,
  topic,
});
const BOOTS = { id: 't1', name: 'Boots' };

it('opens ready to start, on the prompts closest to a purchase', async () => {
  actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r1' });
  await show();
  expect(listed()).toEqual([
    "Question p2A competitor is named and you aren'tNot done",
    "Question p1You're named in the answersNot done",
  ]);
  // Step by step to the start.
  await press('Next');
  expect(text()).toContain('Whose answers should be read?');
  await press('Next');
  expect(text()).toContain('We make your personas from these prompts when you start.');
  await press('Next');
  expect(text()).toContain('100 agents will read the answers to 2 prompts.');
  await begin();
  expect(actions.startSimulation).toHaveBeenCalledWith('b1', {
    prompts: ['p2@', 'p1@'],
    // Gemini has no answers to them.
    platforms: ['chatgpt-web'],
    customers: 100,
    personasOff: [],
  });
  // The set-up gives way to the run.
  expect(text()).toContain('Getting your agents ready');
  expect(button('Next')).toBeUndefined();
});

it('keeps a ready list where it is when a prompt is cleared', async () => {
  await show();
  await act(async () => container.querySelector<HTMLElement>('li [role="checkbox"]')!.click());
  expect(button('Picked for you')!.getAttribute('aria-pressed')).toBe('true');
  expect(listed()).toHaveLength(2);
  expect(text()).toContain('1 selected, up to 50 in one simulation');
  await press('All my prompts');
  expect(listed()).toHaveLength(3);
  expect(text()).toContain('1 selected, up to 50 in one simulation');
});

it('brings a topic’s prompts, the most important ones up to the limit', async () => {
  const boots = (id: string, over: Partial<SimulationPrompt> = {}) =>
    prompt(id, { topic: BOOTS, ...over });
  await show({
    data: setup({
      limit: 2,
      prompts: [
        boots('b1'),
        boots('b2', { demand: 'high' }),
        boots('b3', { standing: { 'chatgpt-web': 'missed' } }),
        boots('unanswered', { standing: {} }),
        prompt('other'),
      ],
    }),
  });
  await press('By topic');
  expect(text()).toContain('Pick a topic.');
  await press('Boots');
  expect(listed().map((l) => l?.match(/Question (b\d|unanswered)/)?.[1])).toEqual([
    'b3',
    'b2',
    'b1',
    'unanswered',
  ]);
  const ticks = [...container.querySelectorAll('li [role="checkbox"]')];
  expect(ticks.map((b) => b.getAttribute('aria-checked'))).toEqual([
    'true',
    'true',
    'false',
    'false',
  ]);
  expect(text()).toContain('We ticked the 2 most important of 3.');
});

describe('what a prompt is based on', () => {
  const asked = promptBasis('gsc', { bars: 4, level: 'high', total: 900 });
  const guess = promptBasis('agents', undefined);

  it('is said in words on each, with those with a basis first', async () => {
    await show({
      data: setup({
        prompts: [prompt('p1', { basis: guess }), prompt('p2', { basis: asked })],
      }),
    });
    const [first, second] = listed();
    expect(first).toContain('Question p2Has a basis · Google Search ConsoleGoogle demand: High');
    expect(second).toContain('Question p1Guess · Ansvisor AgentsGoogle demand not measured yet');
    await press('All my prompts');
    expect(container.querySelector('[role="combobox"][aria-label="Basis"]')).not.toBeNull();
  });

  it('sets the results with a basis apart from the guesses', async () => {
    const rows = [
      row('a', { share: 40 }),
      row('b', { promptId: 'q2', text: 'Another?', share: 10 }),
    ];
    await show({ outcome: results(rows, { bases: { q1: asked, q2: guess } }) });
    expect(text()).toContain('1 prompt with a basis');
    expect(text()).toContain('1 prompt that is a guess');
    expect(text()).toContain('The percent is the average of agents who chose you.');
  });

  it('leaves the card out where all are of one kind', async () => {
    await show({ outcome: results([row('a')], { bases: { q1: asked } }) });
    expect(text()).not.toContain('Which result comes first?');
  });
});

describe('the questions customers ask', () => {
  const write = async (value: string) => {
    const box = container.querySelector('textarea')!;
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      set.call(box, value);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('are tracked as typed by hand, and wait for their answers', async () => {
    adding.getLocationQuota.mockResolvedValue({ maxPrompts: 10, used: 9, region: 'TR' });
    adding.importPrompts.mockResolvedValue({
      importedIdx: [0, 1],
      promptIds: ['n1', 'n2'],
      waitingIdx: [1],
      analysisStarted: false,
    });
    await show();
    await press('Add my questions');
    expect(text()).toContain('Don’t write personal data');
    await write('Is it waterproof?\nDo you ship abroad?\nquestion p1');
    expect(text()).toContain('2 questions to add. Your plan has room for 1. The other 1');
    expect(text()).toContain('Already tracked or written twice: 1.');
    const added = prompt('n1', { text: 'Is it waterproof?', standing: {} });
    actions.getSimulationSetup.mockResolvedValue({
      ok: true,
      setup: setup({ prompts: [prompt('p1'), added] }),
    });
    await press('Just add');
    expect(adding.importPrompts).toHaveBeenCalledWith(
      'b1',
      [
        expect.objectContaining({ idx: 0, text: 'Is it waterproof?', regions: ['TR'] }),
        expect.objectContaining({ idx: 1, text: 'Do you ship abroad?' }),
      ],
      'manual',
      { start: false },
    );
    // First in the list, and nothing to pick yet.
    expect(listed()[0]).toContain('Is it waterproof?Waiting for answers');
    const box = container.querySelector('li [role="checkbox"]')!;
    expect(box.getAttribute('aria-disabled') ?? box.hasAttribute('disabled')).toBeTruthy();
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('need a plan in a read-only workspace', async () => {
    await show({ isLocked: true });
    await press('Add my questions');
    expect(openUpgrade).toHaveBeenCalled();
    expect(container.querySelector('textarea')).toBeNull();
  });
});

it('starts nothing without a prompt or a platform', async () => {
  await show({ data: setup({ platforms: ['chatgpt-web'] }) });
  await step('AI platforms');
  await press('ChatGPT');
  expect(text()).toContain('Pick at least one AI platform to start.');
  expect(button('Next')!.disabled).toBe(true);
  await step('Pick prompts');
  await press('Clear');
  expect(text()).toContain('Pick at least one prompt.');
  await step('Check it');
  expect(
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Start')!.disabled,
  ).toBe(true);
});

it('lets nobody pick a prompt or a platform without answers', async () => {
  const chosen = {
    prompts: ['p1@', 'silent@'],
    platforms: ['chatgpt-web', 'gemini-web'],
    customers: 100,
    personasOff: [],
  };
  const prompts = [prompt('p1'), prompt('silent', { standing: {} })];
  await show({ data: setup({ prompts, chosen }) });
  const boxes = [...container.querySelectorAll<HTMLElement>('li [role="checkbox"]')];
  expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
  expect(boxes.map((b) => b.hasAttribute('data-disabled'))).toEqual([false, true]);
  await step('AI platforms');
  expect(text()).toContain('1 platform');
  expect(button('Gemini')!.disabled).toBe(true);
  expect(button('Gemini')!.textContent).toContain('No answers yet');
});

it('picks no more than the limit', async () => {
  await show({ data: setup({ limit: 1 }) });
  await press('All my prompts');
  const boxes = [...container.querySelectorAll<HTMLButtonElement>('li [role="checkbox"]')];
  expect(boxes.filter((b) => !b.disabled)).toHaveLength(1);
  expect(text()).toContain('1 selected, up to 1 in one simulation');
});

it('leaves out personas, but never all of those who read a topic', async () => {
  actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r1' });
  await show({
    data: setup({
      prompts: [prompt('p1', { topic: BOOTS }), prompt('p2')],
      personas: [
        persona('a:1', 'Careful'),
        persona('a:2', 'Hurried'),
        persona('b:1', 'Hiker', BOOTS),
      ],
    }),
  });
  await step('Pick personas');
  expect(text()).toContain('3 of 3 personas picked');
  await press('Hiker');
  expect(text()).toContain('Pick at least one persona for Boots.');
  expect(button('Next')!.disabled).toBe(true);
  await press('Hiker');
  await press('Hurried');
  await press('Next');
  expect(text()).toContain('Careful, Hiker');
  await begin();
  expect(actions.startSimulation.mock.calls[0][1].personasOff).toEqual(['a:2']);
});

it('shows only the personas who read the prompts picked', async () => {
  await show({
    data: setup({ personas: [persona('a:1', 'Careful'), persona('b:1', 'Hiker', BOOTS)] }),
  });
  await step('Pick personas');
  expect(button('Careful')).toBeDefined();
  expect(button('Hiker')).toBeUndefined();
});

it('shows which prompts were simulated, and opens without them', async () => {
  const at = '2026-12-20T10:00:00Z';
  await show({
    data: setup({
      prompts: [prompt('p1', { done: at }), prompt('p2'), prompt('p3')],
      chosen: { platforms: ['chatgpt-web'], customers: 100, prompts: ['p1@'], personasOff: [] },
    }),
  });
  expect(text()).toContain('0 selected, up to 50 in one simulation');
  expect(text()).toContain('Done, Dec 20, 2026');
  await press('Done1');
  expect(listed()).toHaveLength(1);
  await press('Select all');
  expect(text()).toContain('1 of them was simulated before.');
  await press('Not done2');
  expect(listed()).toHaveLength(2);
});

it('comes back to what was chosen before', async () => {
  await show({
    data: setup({
      chosen: { platforms: ['gemini-web'], customers: 100, prompts: ['p3@'], personasOff: [] },
    }),
  });
  expect(button('All my prompts')!.getAttribute('aria-pressed')).toBe('true');
  expect(listed()[0]).toContain('Question p3');
  await step('Check it');
  expect(text()).toContain('100 agents will read the answers to 1 prompt.');
});

it('says why a start was refused', async () => {
  actions.startSimulation.mockResolvedValue({ ok: false, failure: 'running' });
  await show();
  await step('Check it');
  await begin();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('already running');
});

it('opens the upgrade dialog on a read-only workspace', async () => {
  await show({ isLocked: true });
  await step('Check it');
  await begin();
  expect(openUpgrade).toHaveBeenCalled();
  expect(actions.startSimulation).not.toHaveBeenCalled();
});

it('follows a run under way until it ends', async () => {
  vi.useFakeTimers();
  await show({ latest: run() });
  expect(text()).toContain('10 of 40 answers read');
  expect(button('Next')).toBeUndefined();
  actions.getSimulationRun.mockResolvedValue(run({ status: 'done', answersRead: 40 }));
  actions.getSimulationResults.mockResolvedValue(results([row('x1')]));
  await act(async () => vi.advanceTimersByTimeAsync(4000));
  // It ends on its results, the set-up one tab away.
  expect(text()).toContain('How many agents chose you?');
  expect(text()).not.toContain('answers read');
  await press('Set-up');
  expect(button('Next')).toBeDefined();
  const looks = actions.getSimulationRun.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(20_000));
  expect(actions.getSimulationRun).toHaveBeenCalledTimes(looks);
});

it.each([
  ['no_answers', 'no AI answers'],
  ['something_new', 'Something went wrong'],
])('says why the last run failed: %s', async (error, words) => {
  const chosen = { platforms: ['chatgpt-web'], customers: 100, prompts: ['p1@'], personasOff: [] };
  await show({ data: setup({ chosen }), latest: run({ status: 'failed', error }) });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(words);
  // Only the start is left to press again.
  expect(button('Start')!.disabled).toBe(false);
});

it('shows 1,000 agents as not open, with nothing to press', async () => {
  await show();
  await step('Check it');
  expect(text()).toContain('1,000 agentsNot open yet.');
  expect(
    [...container.querySelectorAll('button')].some((b) => b.textContent?.includes('1,000')),
  ).toBe(false);
});

it('shows an analyst how it stands, and no set-up', async () => {
  await show({ role: 'analyst' });
  expect(actions.getSimulationSetup).not.toHaveBeenCalled();
  expect(text()).toContain('Ask an admin or a manager to start a simulation.');
});

it('sends a brand without prompts to add some', async () => {
  await show({ data: setup({ prompts: [], platforms: [] }) });
  expect(container.querySelector('a')?.getAttribute('href')).toBe('/dashboard/prompts/tracked');
});

it('says it can’t be read, and tries again', async () => {
  actions.getSimulationSetup.mockResolvedValue({ ok: false, failure: 'failed' });
  actions.getSimulationRun.mockResolvedValue(null);
  actions.getSimulationResults.mockResolvedValue(NO_RESULTS);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role="manager">
          <SimulationView />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  expect(text()).toContain("can't be read right now");
  actions.getSimulationSetup.mockResolvedValue({ ok: true, setup: setup() });
  await press('Try again');
  expect(button('Next')).toBeDefined();
});

describe('a set-up that can’t be read', () => {
  const openUpgrade = vi.fn();
  const open = async (
    setupRead: object | Error,
    outcome: object | Error = results([row('x1')]),
  ) => {
    const answer = (mock: typeof actions.getSimulationSetup, value: object | Error) =>
      value instanceof Error ? mock.mockRejectedValue(value) : mock.mockResolvedValue(value);
    answer(actions.getSimulationSetup, setupRead);
    answer(actions.getSimulationResults, outcome);
    actions.getSimulationRun.mockResolvedValue(null);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <RoleProvider role="manager">
            <UpgradeDialogContext.Provider value={{ isLocked: true, openUpgrade } as never}>
              <SimulationView />
            </UpgradeDialogContext.Provider>
          </RoleProvider>
        </NextIntlClientProvider>,
      );
    });
  };
  const FAILED = "can't be read right now";

  it.each(['plan', 'subscription'])(
    'leaves the results and asks for a plan in the set-up: %s',
    async (failure) => {
      await open({ ok: false, failure });
      expect(text()).not.toContain(FAILED);
      expect(text()).toContain(row('x1').text);
      await press('Set-up');
      expect(text()).toContain('A simulation needs an active plan.');
      expect(text()).not.toContain(FAILED);
      expect(button('Personas')).toBeUndefined();
      await press('Choose a plan');
      expect(openUpgrade).toHaveBeenCalledOnce();
    },
  );

  it('asks a new account for a plan too', async () => {
    await open({ ok: false, failure: 'plan' }, NO_RESULTS);
    expect(text()).toContain('A simulation needs an active plan.');
    expect(button('Try again')).toBeUndefined();
  });

  it('leaves the results where it only failed for now', async () => {
    await open(new Error('down'));
    expect(text()).not.toContain(FAILED);
    await press('Set-up');
    expect(text()).toContain(FAILED);
    expect(button('Try again')).toBeDefined();
  });
});

const ROWS = [
  row('x1'),
  row('x2', {
    platform: 'gemini-web',
    share: 40,
    rival: { name: 'Other', share: 50 },
    page: { ...row('').page, pages: [], best: 90 },
  }),
  row('x3', { promptId: 'q2', text: 'Cheap shoes?', share: 0, rival: null }),
  row('x4', { promptId: 'q3', text: 'What is drop?', stage: 'tofu' }),
];
const cells = () =>
  [...container.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.children].map((td) => td.textContent),
  );

it('shows each prompt on each platform, a stage at a time, the weakest first', async () => {
  await show({
    role: 'analyst',
    outcome: results(ROWS, {
      stages: [
        {
          stage: 'bofu',
          region: 'US',
          agents: 100,
          prompts: 2,
          platforms: 2,
          decisions: 300,
          own: 60,
          ownAgents: 41,
          rival: { name: 'Rival Inc', times: 95 },
          rivals: [{ name: 'Rival Inc', times: 95 }],
          others: 45,
          nobody: 100,
          missed: 240,
          reasons: [{ key: 'absent', count: 120 }],
        },
        {
          stage: 'tofu',
          region: 'US',
          agents: 100,
          prompts: 1,
          platforms: 1,
          decisions: 100,
          own: 0,
          ownAgents: 0,
          rival: null,
          rivals: [],
          others: 0,
          nobody: null,
          missed: 100,
          reasons: [],
        },
      ],
    }),
  });
  expect(text()).toContain('Not tested yet');
  expect(text()).toContain('not a sales forecast');
  expect(text()).toContain('100 agents read 2 prompts on 2 AI platforms.');
  expect(text()).toContain('You were chosen in 60 of 300 decisions.');
  expect(text()).toContain('You60Rival Inc95Other competitors45Chose nobody100');
  expect(text()).toContain('Learn why');
  expect(text()).toContain("The answer didn't name you50%");
  // Few prompts open in detail.
  await press('Table');
  expect(cells()).toEqual([
    ['Cheap shoes?Shoes · United States', '0%', '–', 'None', 'Open'],
    ['Best trail shoes?Shoes · United States', '20%', '40%', 'Other, 50% on Gemini', 'Open'],
  ]);
  // The same where the card is too narrow for a table, its numbers in its picture too.
  expect(container.querySelectorAll('ul button[data-card-image="keep"]')).toHaveLength(3);
  expect(
    [...container.querySelectorAll('section ul.divide-y > li')]
      .slice(0, 2)
      .map((li) => li.textContent),
  ).toEqual([
    'Cheap shoes?Shoes · United StatesChatGPT0%Strongest competitor: None',
    'Best trail shoes?Shoes · United StatesChatGPT20%Gemini40%Strongest competitor: Other, 50% on Gemini',
  ]);
  await press('Learn');
  expect(text()).toContain('How many agents remember you?');
  expect(text()).toContain('What is drop?');
  expect(text()).toContain('No agent remembered you in 100 decisions.');
  // Everyone reads them; only who sets it up gets that tab.
  expect(button('Set-up')).toBeUndefined();
});

it('shows each platform’s page and main reason in detail', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  await show({ outcome: results(ROWS) });
  expect(button('ChatGPT20%')!.textContent).toBe(
    "ChatGPT20%shop.example/trailMain reason the others didn't: Waterproof: the answer doesn't say it about you",
  );
  expect(button('Gemini40%')!.textContent).toContain("Your page wasn't used");
  await press('Gemini40%');
  expect(actions.getSimulationPrediction).toHaveBeenCalledWith('b1', 'x2');
});

it('cuts a long list short, and opens the whole of it with a search', async () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    row(`m${i}`, { promptId: `m${i}`, text: `Prompt number ${i}`, share: i }),
  );
  await show({ outcome: results(many) });
  // Many prompts open as a table.
  expect(cells().map(([name]) => name)).toEqual(
    [0, 1, 2, 3, 4].map((i) => `Prompt number ${i}Shoes · United States`),
  );
  expect(text()).toContain('Showing 5 of 12.');
  await press('See all');
  expect(text()).toContain('Results › All');
  expect(text()).not.toContain('Learn why');
  expect(cells()).toHaveLength(12);
  const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        search,
        value,
      );
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await type('number 11');
  expect(cells()).toHaveLength(1);
  await type('nothing like it');
  expect(text()).toContain('Nothing found.');
  await press('Back');
  expect(cells()).toHaveLength(5);
});

it('keeps what was picked in the set-up while a new persona is made', async () => {
  actions.getSimulationCustomers.mockResolvedValue({ limit: 10, groups: [group()] });
  await show({ data: withCustomers });
  await act(async () => container.querySelector<HTMLElement>('li [role="checkbox"]')!.click());
  const picked = text()!.match(/\d+ selected/)![0];
  await step('Pick personas');
  await press('Create new persona');
  expect(byLabel('Name').value).toBe('');
  await press('New simulation');
  await step('Pick prompts');
  expect(text()).toContain(picked);
});

it('opens a topic to its prompts, and comes back to it', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  await show({
    outcome: results(ROWS, {
      topics: [
        {
          stage: 'bofu',
          region: 'US',
          topicId: 't1',
          brands: [
            { id: 'b1', name: 'Our Shop', own: true, share: 20 },
            { id: 'c1', name: 'Rival Inc', own: false, share: 47 },
          ],
          missed: 240,
          reasons: [{ key: 'absent', count: 60 }],
        },
      ],
    }),
  });
  await look('Topics');
  expect(cells()).toEqual([['Shoes (2)', '10%', '40%', 'Rival Inc, 47%', 'Open']]);
  await act(async () => container.querySelector<HTMLButtonElement>('td button')!.click());
  expect(text()).toContain('Who was chosen?');
  expect(text()).toContain("The answer didn't name you25%");
  expect(cells()[0]).toEqual([
    'Best trail shoes?United States',
    '20%',
    '40%',
    'shop.example/trail',
  ]);
  await press('20%');
  expect(actions.getSimulationPrediction).toHaveBeenCalledWith('b1', 'x1');
  await press('Back');
  expect(text()).toContain('Prompts in this topic');
  await press('Back');
  expect(cells()[0][0]).toBe('Shoes (2)');
});

it('shows each persona, and where another tab left the results', async () => {
  await show({
    outcome: results(ROWS, {
      personas: [
        {
          id: 'p1',
          name: 'Runner',
          stage: 'bofu',
          region: 'US',
          platforms: { 'chatgpt-web': 12, 'gemini-web': null },
          reason: { key: 'opinion' },
        },
        { id: 'p1', name: 'Reader', stage: 'tofu', region: 'US', platforms: {}, reason: null },
      ],
    }),
  });
  await look('Personas');
  expect(cells()).toEqual([['Runner', '12%', '–', 'The AI spoke more strongly of a competitor']]);
  await press('Set-up');
  await press('Results');
  expect(text()).toContain('What stopped them where you were named?');
});

it('shows the own page in the answers, first where there is most to gain', async () => {
  await show({ outcome: results([ROWS[0], ROWS[1]]) });
  await look('Your pages');
  const card = () => container.querySelector('[data-card]')!.textContent!;
  expect(card()).toContain('Gemini cited none of your pages');
  expect(card()).toContain('40% → 90%');
  await act(async () => button('ChatGPT')!.click());
  expect(card()).toContain('shop.example/trail');
  expect(card()).toContain('ChatGPT cited this page in 3 of 7 answers');
  expect(card()).toContain("How it's described: Only mentioned");
  expect(card()).toContain('What the answers leave out about you1Waterproof');
  expect(card()).toContain('Where the answers say you fall short0None');
  expect(card()).toContain('20% → 54%');
});

describe('the month’s prompts', () => {
  const month = (left: number, limit = 20) => ({
    limit,
    left,
    used: limit - left,
    resetsAt: '2027-01-12T00:00:00Z',
  });

  it('are shown before a start, and the ready pick keeps to what is left', async () => {
    await show({ data: setup({ allowance: month(1) }) });
    expect(text()).toContain('19 of 20 prompts used this month, 1 left.');
    // What is left of the month, not how many prompts there are.
    expect(text()).toContain('1 selected, 1 left');
    expect(button('Next')!.disabled).toBe(false);
  });

  it('keep a start back when fewer are left than picked, or none', async () => {
    const chosen = {
      prompts: ['p1@', 'p2@'],
      platforms: ['chatgpt-web'],
      customers: 100,
      personasOff: [],
    };
    await show({ data: setup({ chosen, allowance: month(1) }), latest: run({ status: 'failed' }) });
    expect(text()).toContain('You picked 2 prompts and have 1 left.');
    expect(
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Start')!.disabled,
    ).toBe(true);

    await act(async () => root.unmount());
    root = createRoot(container);
    await show({ data: setup({ allowance: month(0) }) });
    expect(text()).toContain('The count starts again on January 12.');
    expect(button('Next')!.disabled).toBe(true);

    await act(async () => root.unmount());
    root = createRoot(container);
    await show({ data: setup({ allowance: month(0, 0) }) });
    expect(text()).toContain('Your workspace has no prompts to simulate yet.');
    expect(text()).not.toContain('used this month');
  });

  it('are said to be short when another brand took them meanwhile', async () => {
    actions.startSimulation.mockResolvedValue({ ok: false, failure: 'limit' });
    const chosen = {
      prompts: ['p1@'],
      platforms: ['chatgpt-web'],
      customers: 100,
      personasOff: [],
    };
    await show({ data: setup({ chosen, allowance: month(9) }), latest: run({ status: 'failed' }) });
    await begin();
    expect(text()).toContain("doesn't have enough prompts left.");
  });
});

describe('the simulated prompts', () => {
  const HISTORY = {
    total: 2,
    topics: [{ id: 't1', name: 'Shoes' }],
    rows: [
      {
        promptId: 'p3',
        again: 'p3@',
        times: 2,
        dates: ['2026-12-30T10:00:00Z', '2026-12-20T10:00:00Z'],
        results: [ROWS[1], ROWS[0]],
      },
      {
        promptId: null,
        again: null,
        times: 1,
        dates: ['2026-12-20T10:00:00Z'],
        results: [ROWS[2]],
      },
    ],
    next: null,
  };
  const rowButton = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('button[data-row]')].find((b) =>
      b.textContent!.includes(name),
    )!;
  const open = async (over = {}) => {
    actions.getSimulationHistory.mockResolvedValue(HISTORY);
    await show({ outcome: results(ROWS), ...over });
    await press('Results');
    await press('Simulated');
  };

  it('are listed once each, and open in place', async () => {
    await open();
    expect(text()).toContain('2 prompts simulated, 3 not yet');
    expect(button('See the rest')).toBeDefined();
    // The average of 20 and 40.
    expect(rowButton('Best trail').textContent).toContain('30%');
    expect(rowButton('Best trail').textContent).toContain('Dec 30, 20262 times');
    await act(async () => rowButton('Best trail').click());
    expect(text()).toContain('Simulated on Dec 30, 2026 · Dec 20, 2026');
    expect(text()).toContain('shop.example/trail');
  });

  it('say beside each what it is based on', async () => {
    const guess = promptBasis('setup', undefined);
    actions.getSimulationHistory.mockResolvedValue({ ...HISTORY, bases: { p3: guess } });
    await show({ outcome: results(ROWS) });
    await press('Results');
    await press('Simulated');
    expect(rowButton('Best trail').textContent).toContain(messages.simulation.basis.guess);
  });

  it('are walked through with the arrow keys, the open one coming along', async () => {
    await open();
    await act(async () => rowButton('Best trail').click());
    await act(async () => {
      rowButton('Best trail').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
    });
    expect(document.activeElement).toBe(rowButton('Cheap shoes'));
    expect(rowButton('Cheap shoes').getAttribute('aria-expanded')).toBe('true');
    expect(text()).toContain('You no longer track this prompt');
  });

  it('go to the last step of the set-up to run again, and never start by themselves', async () => {
    actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r2' });
    await open();
    const again = [...container.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Run again',
    );
    expect(again.map((b) => b.disabled)).toEqual([false, true]);
    await act(async () => again[0].click());
    expect(text()).toContain('100 agents will read the answers to 1 prompt.');
    expect(actions.startSimulation).not.toHaveBeenCalled();
    await begin();
    expect(actions.startSimulation.mock.calls[0][1].prompts).toEqual(['p3@']);
  });

  it('can be read by everyone, but run again by none of them', async () => {
    await open({ role: 'analyst' });
    expect(rowButton('Best trail')).toBeDefined();
    expect(text()).not.toContain('Run again');
  });
});

it('says which pages to look at first, and never to add what is left out', async () => {
  await show({ outcome: results(ROWS) });
  expect(text()).toContain('Do these first');
  // How to do it is on the page with all of them.
  await press('See all');
  expect(text()).toContain("The answers don't say this of you: Waterproof");
  expect(text()).toContain('Check whether this page says it clearly.');
  expect(text()).toContain('Effect: high');
});

it('compares with the simulation before, and tells chance from change', async () => {
  const finishedAt = '2026-12-02T10:00:00Z';
  const outcome = results(ROWS);
  outcome.run!.before = '2026-12-02T10:00:00Z';
  actions.getSimulationComparison.mockRejectedValueOnce(new Error('down'));
  await show({ outcome });
  await press('Compare with the one before');
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  actions.getSimulationComparison.mockResolvedValue({
    runId: 'r1',
    results: {
      x1: { was: 5, change: 15, same: false, finishedAt },
      x2: { was: 38, change: 0, same: false, finishedAt },
      x3: null,
    },
    platforms: {},
  });
  await press('Compare with the one before');
  expect(text()).toContain('Compared with December 2, 2026.');
  expect(text()).toMatch(/Rose: 1\. Fell: 0\. Unchanged: 0\. Unclear: 1\./);
  expect(text()).toContain('+15');
  await press('Stop comparing');
  expect(text()).not.toContain('+15');
});

it("gives each prompt's own day where they differ, and says what did not move", async () => {
  const outcome = results([row('x1'), row('x2', { platform: 'gemini-web' })]);
  outcome.run!.before = '2026-12-10T10:00:00Z';
  actions.getSimulationComparison.mockResolvedValue({
    runId: 'r1',
    results: {
      x1: { was: 5, change: 0, same: true, finishedAt: '2026-12-10T10:00:00Z' },
      x2: { was: 38, change: 6, same: false, finishedAt: '2026-12-02T10:00:00Z' },
    },
    platforms: {},
  });
  await show({ outcome });
  await press('Compare with the one before');
  expect(text()).toContain(
    'Each prompt is compared with its own last result, from December 2, 2026 to December 10, 2026.',
  );
  expect(text()).toContain('Rose: 1. Fell: 0. Unchanged: 1. Unclear: 0.');
  expect(text()).toContain('Unchangedsince Dec 10');
  expect(text()).toContain('+6since Dec 2');
});

it('says which AI platforms keep a result from being compared', async () => {
  const outcome = results([row('x1'), row('x2', { platform: 'gemini-web' })]);
  outcome.run!.before = '2026-12-02T10:00:00Z';
  actions.getSimulationComparison.mockResolvedValue({
    runId: 'r1',
    results: { x1: null, x2: null },
    platforms: { x1: ['gemini-web'] },
  });
  await show({ outcome });
  await press('Compare with the one before');
  expect(text()).toContain('Not compared: 1. Read in only one of the two simulations: Gemini.');
  // Nothing was compared: how it works is said after the first sentence there is.
  const [first, ...rest] = container.querySelectorAll('[role="status"] p');
  expect(first!.textContent).toContain('Not compared: 1. Read in only one');
  expect(first!.querySelector('button')).not.toBeNull();
  expect(rest.some((p) => p.querySelector('button'))).toBe(false);
  // The other one for the usual reasons.
  expect(text()).toContain("Not compared: 1. You hadn't simulated them before");
});

it('offers no comparison after the first simulation', async () => {
  await show({ outcome: results(ROWS) });
  expect(text()).not.toContain('Compare with the one before');
});

it('keeps the ticks from one prompt to the next, and offers the strongest pair first', async () => {
  actions.getSimulationPrediction.mockImplementation(async (_b, id) => ({
    ok: true,
    prediction: { ...detail, id },
  }));
  const side = { share: 20, low: 10, high: 30, outcomes: detail.outcomes };
  actions.getSimulationWhatIf.mockResolvedValue({
    before: side,
    after: null,
    options: [
      { id: 'recommend', on: false, effect: 5 },
      { id: 'first', on: false, effect: 2 },
    ],
    priceEffect: null,
    pair: { on: ['recommend', 'first'], share: 61 },
  });
  await show({ outcome: results(ROWS) });
  await press('Results');
  await press('What if?');
  expect(text()).toContain('The AI recommends you + You are named first');
  expect(text()).toContain('20% → 61%');
  // The page the answers used is beside the ticks.
  expect(text()).toContain('shop.example/trail');
  await press('Try');
  const choice = { on: ['recommend', 'first'], price: null };
  expect(actions.getSimulationWhatIf).toHaveBeenLastCalledWith('b1', 'x1', choice);
  expect(text()).not.toContain('win the most together');
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Next"]')!.click(),
  );
  expect(actions.getSimulationWhatIf).toHaveBeenLastCalledWith('b1', 'x3', choice);
  // Prompts nobody simulated yet are a press away.
  await press('See the rest');
  expect(text()).toContain('Which prompts should we try?');
});

it('tries a change on any prompt, from its result or from the tab', async () => {
  actions.getSimulationPrediction.mockImplementation(async (_b, id) => ({
    ok: true,
    prediction: { ...detail, id },
  }));
  await show({ role: 'analyst', outcome: results(ROWS) });
  await press('Results');
  await press('What if?');
  expect(text()).toContain('Prompt 1 of 3');
  expect(actions.getSimulationWhatIf).toHaveBeenLastCalledWith('b1', 'x1', expect.anything());
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Next"]')!.click(),
  );
  expect(actions.getSimulationWhatIf).toHaveBeenLastCalledWith('b1', 'x3', expect.anything());
  await press('Results');
  await press('Gemini40%');
  await press('Try');
  expect(actions.getSimulationWhatIf).toHaveBeenLastCalledWith('b1', 'x2', expect.anything());
});

const detail: PredictionDetail = {
  page: row('page').page,
  id: 'x1',
  text: 'Best trail shoes?',
  platform: 'chatgpt-web',
  stage: 'bofu',
  customers: 100,
  share: 20,
  low: 10,
  high: 30,
  outcomes: { own: 20, rival: 45, asked: 10, kept_looking: 5, nobody: 20 },
  answers: 7,
  needs: [
    { id: 'n1', label: 'Waterproof', kind: null, currency: null, period: null },
    { id: 'n2', label: 'Price', kind: 'price', currency: 'EUR', period: 'month' },
  ],
  brands: [
    { id: 'b1', name: 'Our Shop', own: true, share: 20, facts: null },
    {
      id: 'c1',
      name: 'Rival Inc',
      own: false,
      share: 45,
      facts: {
        answers: 6,
        tell: 'best',
        place: 1,
        price: 90,
        otherMoney: false,
        link: true,
        needs: { n1: true, n2: null },
      },
    },
  ],
  why: {
    missed: 80,
    reasons: [
      { key: 'unsaid', needId: 'n1', count: 60 },
      { key: 'absent', count: 20 },
    ],
  },
  tries: [],
  people: null,
};

it('opens one result: whom they chose, why not the brand, and what the answers say', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  await show({ outcome: results([row('x1'), row('x2', { platform: 'gemini-web' })]) });
  await press('ChatGPT20%');
  expect(actions.getSimulationPrediction).toHaveBeenCalledWith('b1', 'x1');
  expect(text()).toContain('Likely between 10% and 30%');
  expect(text()).toContain("Why 80 agents didn't choose you");
  expect(text()).toContain("Waterproof: the answer doesn't say it about you");
  expect(text()).toContain('6 of 7 answers');
  expect(text()).toContain('€90 a month');
  expect(text()).toContain('Not tested yet');
  expect(container.querySelectorAll('[data-action="card.saveImage"]')).toHaveLength(5);
  await press('Gemini');
  expect(actions.getSimulationPrediction).toHaveBeenLastCalledWith('b1', 'x2');
  await press('Back');
  expect(text()).toContain('How many agents chose you?');
});

it('adds the rarest reasons up, so that the list comes to everyone', async () => {
  const keys = ['absent', 'unseen', 'opinion', 'unsaid', 'unmet', 'over', 'taste', 'must'] as const;
  const reasons = keys.map((key, i) => ({ key, needId: 'n1', count: 10 - i }));
  const open = async (count: number) => {
    const some = reasons.slice(0, count);
    const why = { missed: some.reduce((sum, r) => sum + r.count, 0), reasons: some };
    actions.getSimulationPrediction.mockResolvedValue({
      ok: true,
      prediction: { ...detail, why },
    });
    await show({ outcome: results([row('x1')]) });
    await press('ChatGPT20%');
  };
  await open(8);
  expect(text()).toContain('Waterproof: more than they would pay');
  expect(text()).not.toContain('Personal taste');
  expect(text()).toContain('Other reasons7');
  await act(async () => root.unmount());
  root = createRoot(container);
  // A single one left keeps its own words.
  await open(7);
  expect(text()).toContain('Personal taste4');
  expect(text()).not.toContain('Other reasons');
});

it('says so where a price is not in the money of the country', async () => {
  const brands = detail.brands.map((b) => ({
    ...b,
    facts: b.facts && { ...b.facts, price: null, otherMoney: true },
  }));
  actions.getSimulationPrediction.mockResolvedValue({
    ok: true,
    prediction: { ...detail, brands },
  });
  await show({ outcome: results([row('x1', { otherMoney: 'EUR' })]) });
  await press('ChatGPT20%');
  expect(text()).toContain('Other or unclear currency');
  expect(text()).toContain("We don't convert or guess");
});

it('tries what the answers could say, and reads the result anew', async () => {
  const side = (share: number, low: number, high: number) => ({
    share,
    low,
    high,
    outcomes: { own: share, rival: 100 - share, asked: 0, kept_looking: 0, nobody: 0 },
  });
  const option = (id: string, effect: number, on = false) => ({ id, on, effect });
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  actions.getSimulationWhatIf.mockResolvedValue({
    before: side(20, 10, 30),
    after: null,
    options: [option('recommend', 1), option('need:n1', 0)],
    priceEffect: null,
  });
  await show({ outcome: results([row('x1')]) });
  await press('Results');
  await press('What if?');
  expect(actions.getSimulationWhatIf).toHaveBeenCalledWith('b1', 'x1', { on: [], price: null });
  expect(listed()).toEqual([
    'The AI recommends you\u2066+1\u2069 agent',
    'The answers say this of you: WaterproofNo change',
    'The answers give your price a month (EUR)',
  ]);
  expect(text()).toContain('None of them does much alone.');

  actions.getSimulationWhatIf.mockResolvedValue({
    before: side(20, 10, 30),
    after: side(48, 41, 55),
    options: [option('recommend', 28, true), option('need:n1', -2)],
    priceEffect: null,
  });
  await act(async () => container.querySelector<HTMLElement>('li [role="checkbox"]')!.click());
  expect(actions.getSimulationWhatIf).toHaveBeenLastCalledWith('b1', 'x1', {
    on: ['recommend'],
    price: null,
  });
  expect(text()).toContain('48%');
  expect(text()).toContain('The difference is clear.');
  expect(text()).toContain('\u2066+28\u2069 agents');
  expect(text()).toContain('\u2066-2\u2069 agents');

  actions.getSimulationWhatIf.mockResolvedValue(null);
  await press('Clear');
  expect(text()).toContain("This can't be worked out right now.");
});

it('says a result can’t be read, and tries again', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: false });
  await show({ outcome: results([row('x1')]) });
  await press('ChatGPT20%');
  expect(text()).toContain("This result can't be read right now.");
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  await press('Try again');
  expect(text()).toContain('What did the agents do?');
});

it('leaves the reasons out where a run has none', async () => {
  actions.getSimulationPrediction.mockResolvedValue({
    ok: true,
    prediction: { ...detail, stage: 'mofu', why: null },
  });
  await show({ outcome: results([row('x1', { stage: 'mofu' })]) });
  await press('ChatGPT20%');
  expect(text()).toContain('Who made the shortlist?');
  expect(text()).not.toContain('Why');
  expect(text()).not.toContain('What did the agents do?');
});

const customer = (name: string, over: Partial<Customer> = {}): Customer => ({
  id: name,
  name,
  description: `${name} it is.`,
  share: 50,
  priorities: { quiet: 5, price: 9 },
  mustHave: null,
  spends: 'little',
  budgets: {},
  reads: 'reads',
  trusts: 'medium',
  convinced: 'normally',
  ...over,
});
const group = (over: Partial<CustomerGroup> = {}): CustomerGroup => ({
  id: 'g1',
  topic: null,
  needs: [
    { id: 'quiet', label: 'Quiet', kind: null, period: null },
    { id: 'price', label: 'Price', kind: 'price', period: 'month' },
  ],
  currencies: ['EUR'],
  personas: [customer('Careful'), customer('Hasty')],
  edited: false,
  version: 'v1',
  ...over,
});
const withCustomers = setup({
  personas: [persona('g1:1', 'Careful'), persona('g1:2', 'Hasty')],
});
const openCustomers = async (over: Parameters<typeof show>[0] = {}, groups = [group()]) => {
  actions.getSimulationCustomers.mockResolvedValue({ limit: 10, groups });
  await show({ data: withCustomers, ...over });
  await press('Set-up');
  await press('Personas');
};
const byLabel = (label: string) =>
  [...container.querySelectorAll('label')]
    .find((l) => l.textContent?.startsWith(label))!
    .querySelector<HTMLInputElement>('input, textarea')!;
const type = (label: string, value: string) =>
  act(async () => {
    const field = byLabel(label);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const pickIn = (question: string, answer: string) =>
  act(async () => {
    const box = [...container.querySelectorAll('[role="group"]')].find(
      (g) => (g.getAttribute('aria-label') ?? g.firstElementChild?.textContent) === question,
    )!;
    [...box.querySelectorAll('button')].find((b) => b.textContent === answer)!.click();
  });
const inDialog = (name: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((b) => b.textContent === name)!
      .click(),
  );
const sent = () => actions.saveSimulationCustomers.mock.calls[0][2];

it('has no personas to change before there are some, or for who may not', async () => {
  await show();
  await press('Set-up');
  await press('Personas');
  expect(text()).toContain('We make your personas from these prompts when you start.');
  expect(button('Edit')).toBeUndefined();
  // The results' tab is there too, before there are any.
  await press('Results');
  expect(text()).toContain('No results yet.');
  await show({ role: 'analyst', data: withCustomers, outcome: results([row('x1')]) });
  expect(button('What if?')).toBeDefined();
  expect(button('Set-up')).toBeUndefined();
});

it('changes one customer in words, and saves the whole group', async () => {
  actions.saveSimulationCustomers.mockResolvedValue({ ok: true, group: group({ edited: true }) });
  await openCustomers();
  expect(text()).toContain('Careful it is.50%');
  await press('Edit');
  await type('Name', 'Very careful');
  await pickIn('Quiet', 'A lot');
  await pickIn('How much of an answer do they read?', 'All of it');
  await pickIn("What won't they do without?", 'Quiet');
  await pickIn('How much do they spend?', "It doesn't matter");
  await type("The most they'd pay a month (EUR)", '40');
  await type('Out of 100 agents', '80');
  await press('Save');
  expect(actions.saveSimulationCustomers).toHaveBeenCalledWith('b1', 'g1', expect.anything());
  expect(sent()).toEqual({
    version: 'v1',
    personas: [
      customer('Careful', {
        name: 'Very careful',
        share: 80,
        priorities: { quiet: 9, price: 9 },
        reads: 'studies',
        mustHave: 'quiet',
        spends: null,
        budgets: { EUR: 40 },
      }),
      customer('Hasty', { share: 20 }),
    ],
  });
  expect(text()).toContain('Edited');
  expect(button('Save')).toBeUndefined();
});

it('takes an amount for each currency its countries use, and keeps those given', async () => {
  actions.saveSimulationCustomers.mockResolvedValue({ ok: true, group: group() });
  const personas = [customer('Careful', { budgets: { TRY: 900 } }), customer('Hasty')];
  await openCustomers({}, [group({ personas, currencies: ['EUR', 'TRY', 'USD'] })]);
  await press('Edit');
  expect(text()).toContain('We never convert one.');
  expect(byLabel("The most they'd pay a month (TRY)").value).toBe('900');
  expect(button('Add TRY')).toBeUndefined();
  await press('Add USD');
  expect(button('Add USD')).toBeUndefined();
  await type("The most they'd pay a month (USD)", '30');
  await press('Save');
  expect(sent().personas[0].budgets).toEqual({ TRY: 900, USD: 30 });
});

it('leaves what was not touched as it was', async () => {
  actions.saveSimulationCustomers.mockResolvedValue({ ok: true, group: group() });
  const personas = [
    customer('Careful', { share: 1, priorities: { quiet: 6.5, price: 1 } }),
    customer('Hasty', { share: 2 }),
  ];
  await openCustomers({}, [group({ personas })]);
  await press('Edit');
  await press('Save');
  expect(sent().personas).toEqual(personas);
});

it('adds one once it has a name, and takes one away after asking', async () => {
  actions.saveSimulationCustomers.mockResolvedValue({ ok: true, group: group() });
  await openCustomers();
  await press('Create new persona');
  expect(button('Save')!.disabled).toBe(true);
  await type('Name', 'New one');
  await press('Save');
  expect(sent().personas).toHaveLength(3);
  expect(sent().personas[2]).toMatchObject({ id: null, name: 'New one' });
  actions.saveSimulationCustomers.mockClear();
  await press('Delete');
  expect(actions.saveSimulationCustomers).not.toHaveBeenCalled();
  await inDialog('Delete');
  expect(sent().personas).toEqual([customer('Hasty')]);
});

it("shows a topic's own customers, and forgets them to be invented again", async () => {
  actions.forgetSimulationCustomers.mockResolvedValue({ ok: true });
  const shoes = group({
    id: 'g2',
    topic: { id: 't1', name: 'Shoes' },
    personas: [customer('Runner')],
  });
  await openCustomers({}, [group(), shoes]);
  await press('Shoes');
  expect(text()).toContain('Personas for Shoes');
  // The only one can't be taken away, and is always all of them.
  expect(button('Delete')).toBeUndefined();
  await press('Make again');
  await inDialog('Delete');
  expect(actions.forgetSimulationCustomers).toHaveBeenCalledWith('b1', 'g2');
  expect(text()).toContain('Your personas');
  expect(text()).not.toContain('Shoes');
});

it('keeps what was typed when someone else changed them first', async () => {
  actions.saveSimulationCustomers.mockResolvedValue({ ok: false, failure: 'changed' });
  await openCustomers();
  await press('Edit');
  await type('Name', 'Mine');
  await press('Save');
  expect(text()).toContain('Someone changed these personas in the meantime.');
  expect(byLabel('Name').value).toBe('Mine');
});

it('asks for a plan instead of saving in a read-only workspace', async () => {
  await openCustomers({ isLocked: true });
  await press('Edit');
  await press('Save');
  expect(openUpgrade).toHaveBeenCalled();
  expect(actions.saveSimulationCustomers).not.toHaveBeenCalled();
});

it('offers to ask for more questions on the cloud, where there is something to buy', async () => {
  await show();
  expect(button('Contact us')).toBeUndefined();
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  await show();
  expect(button('Contact us')).toBeDefined();
  vi.unstubAllEnvs();
});

const outcomesOf = (own: number) => ({
  own,
  rival: 100 - own,
  asked: 0,
  kept_looking: 0,
  nobody: 0,
});
const tried = (id: string, share: number) => ({
  id,
  on: ['recommend' as const],
  price: null,
  after: { share, low: null, high: null, outcomes: outcomesOf(share) },
});

it('saves a try, shows it again and removes it', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  const before = { share: 20, low: 10, high: 30, outcomes: outcomesOf(20) };
  const options = [{ id: 'recommend', on: false, effect: 28 }];
  actions.getSimulationWhatIf.mockImplementation(async (_b, _id, { on }) => ({
    before,
    after: on.length ? tried('', 48).after : null,
    options,
    priceEffect: null,
  }));
  await show({ outcome: results([row('x1')]) });
  await press('Results');
  await press('What if?');
  expect(button('Save this try')).toBeUndefined();
  await act(async () => container.querySelector<HTMLElement>('li [role="checkbox"]')!.click());
  actions.saveSimulationTry.mockResolvedValueOnce({ ok: false, failure: 'full' });
  await press('Save this try');
  expect(text()).toContain('You can save 20 tries for one result.');
  actions.saveSimulationTry.mockResolvedValue({ ok: true, saved: tried('t1', 48) });
  await press('Save this try');
  expect(actions.saveSimulationTry).toHaveBeenCalledWith('b1', 'x1', {
    on: ['recommend'],
    price: null,
  });
  expect(text()).toContain('Saved tries');
  expect(text()).toContain('20% → 48%');
  expect(button('Saved')!.disabled).toBe(true);
  await press('Clear');
  await press('Show');
  expect(container.querySelector('li [role="checkbox"]')!.getAttribute('aria-checked')).toBe(
    'true',
  );
  actions.deleteSimulationTry.mockResolvedValue({ ok: true });
  await press('Remove');
  expect(actions.deleteSimulationTry).toHaveBeenCalledWith('b1', 't1');
  expect(text()).not.toContain('Saved tries');
});

it('shows saved tries to everyone, to change only for who may', async () => {
  actions.getSimulationPrediction.mockResolvedValue({
    ok: true,
    prediction: { ...detail, tries: [tried('t1', 48)] },
  });
  await show({ role: 'analyst', outcome: results([row('x1')]) });
  await press('Results');
  await press('What if?');
  expect(text()).toContain('20% → 48%');
  expect(button('Show')).toBeDefined();
  expect(button('Remove')).toBeUndefined();
});

it('downloads the whole simulation as one report, and says when it can’t', async () => {
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const download = async (name: string) => {
    await press('Download all');
    await act(async () =>
      items()
        .find((i) => i.textContent!.startsWith(name))!
        .click(),
    );
    await act(async () => new Promise((done) => setTimeout(done, 50)));
  };
  actions.getSimulationDownload
    .mockResolvedValueOnce({
      rows: [{ ...detail, personas: [], decisions: null }],
      next: 25,
    })
    .mockResolvedValueOnce({ rows: [], next: null });
  files.getReportBranding.mockResolvedValue({ ok: true, branding: null });
  files.simulationPdf.mockResolvedValue(new Blob(['pdf']));
  await show({ role: 'analyst', outcome: results([row('x1')]) });
  await download('Short report (PDF)');
  expect(actions.getSimulationDownload.mock.calls).toEqual([
    ['b1', 'r1', 0],
    ['b1', 'r1', 25],
  ]);
  expect(files.simulationPdf.mock.calls[0][0]).toMatchObject({ brand: 'Our Shop' });
  expect(files.saveBlob).toHaveBeenCalledWith(
    expect.any(Blob),
    'ansvisor_our-shop_customer-simulation_2026-12-30.pdf',
  );
  expect(files.noteExport).toHaveBeenCalledWith('b1', 'simulation', 'pdf', undefined);

  // A kit that can't be read never turns into Ansvisor's look.
  files.saveBlob.mockClear();
  actions.getSimulationDownload.mockResolvedValue({ rows: [], next: null });
  files.getReportBranding.mockResolvedValue({ ok: false, failure: 'failed' });
  await download('Short report (PDF)');
  expect(files.toastError).toHaveBeenCalledWith("The file couldn't be made. Try again.");
  expect(files.saveBlob).not.toHaveBeenCalled();
});

describe('one customer', () => {
  const said = (id: string, name: string, over = {}) => ({
    id,
    name,
    own: id === 'b1',
    tell: 'recommended' as const,
    price: null,
    needs: { n1: null, n2: null },
    ...over,
  });
  const customer = {
    persona: 0,
    answer: 0,
    budget: 100,
    ranked: ['c1'],
    unseen: ['b1'],
    ruledOut: ['c2'],
    outcome: 'rival' as const,
    kept: ['c1'],
    reason: { key: 'unseen' as const },
    next: { kind: 'search' as const },
  };
  const people = {
    personas: [
      {
        name: 'Careful Carla',
        description: 'Compares everything',
        reads: 'skims' as const,
        trusts: 'low' as const,
        convinced: 'hardly' as const,
        must: 'n1',
        matters: ['n2', 'n1'],
      },
    ],
    answers: [
      {
        id: 'a1',
        answeredAt: '2026-12-29T03:00:00Z',
        brands: [
          said('c1', 'Rival Inc', { price: 90, needs: { n1: true, n2: null } }),
          said('c2', 'Other Ltd', { needs: { n1: false, n2: null } }),
          said('b1', 'Our Shop'),
        ],
      },
    ],
    customers: [
      customer,
      {
        ...customer,
        ranked: ['b1'],
        unseen: [],
        kept: ['b1'],
        outcome: 'own' as const,
        reason: null,
        next: { kind: 'click' as const },
      },
      {
        ...customer,
        kept: [],
        outcome: 'asked' as const,
        next: { kind: 'ask' as const, needId: 'n2' },
      },
      { ...customer, ranked: [], ruledOut: [], kept: [], outcome: 'nobody' as const, next: null },
    ],
  };
  const openResult = async (over = {}) => {
    actions.getSimulationPrediction.mockResolvedValue({
      ok: true,
      prediction: { ...detail, people, ...over },
    });
    await show({ role: 'analyst', outcome: results([row('x1')]) });
    await press('ChatGPT20%');
  };
  const customerButton = (n: number) =>
    container.querySelector<HTMLElement>(`button[aria-label="Agent ${n}: Careful Carla"]`)!;
  const openCustomer = (n: number) => act(async () => customerButton(n).click());
  const dialog = () => document.querySelector('[role="dialog"]')!.textContent!;
  const pressIn = (name: string) =>
    act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]
        .find((b) => b.textContent === name)!
        .click(),
    );

  it('shows what it read, compared and decided, and moves to the next', async () => {
    await openResult();
    expect(text()).toContain('Chose you: 1');
    expect(text()).toContain('Chose a competitor: 1');
    await openCustomer(1);
    expect(dialog()).toContain('Compares everythingChose a competitor');
    expect(dialog()).toContain('Price and Waterproof');
    expect(dialog()).toContain('€100 a month');
    expect(dialog()).toContain("They didn't notice it");
    expect(dialog()).toContain('Price: €90 a month');
    expect(dialog()).toContain("Out: lacks what they won't do without (Waterproof)");
    expect(dialog()).toContain('Chose Rival Inc.');
    expect(dialog()).toContain('Why not you? They stopped reading before you');
    expect(dialog()).toContain('Looks up Rival Inc in a search engine.');
    expect(document.querySelector('[role="dialog"] a')!.getAttribute('href')).toContain(
      '/dashboard/insights/a1',
    );
    await pressIn('Next');
    expect(dialog()).toContain("Goes to Our Shop's site from the answer.");
    expect(dialog()).not.toContain('Why not you?');
    await pressIn('Next');
    expect(dialog()).toContain('Rival Inc came closest, but the answer left something out.');
    expect(dialog()).toContain('Asks the AI a new question about Rival Inc: Price');
    await pressIn('Next');
    expect(dialog()).toContain('No brand was left to compare.');
    expect(dialog()).toContain('Stops looking.');
  });

  it('groups a shortlist by whom they kept, without a next step', async () => {
    await openResult({ stage: 'mofu' });
    expect(text()).toContain('Put you on their shortlist: 1');
    expect(text()).toContain('Shortlisted others only: 1');
    expect(text()).toContain('Shortlisted nobody: 2');
    await openCustomer(1);
    expect(dialog()).toContain('Shortlisted: Rival Inc');
    expect(dialog()).not.toContain('What comes next?');
  });

  it('is left out for a run of older rules', async () => {
    await openResult({ people: null });
    expect(text()).not.toContain('Agents one by one');
  });
});

it.each([
  ['unread', "We couldn't read this page when the simulation ran. Check whether", true],
  ['gone', "This page wasn't found when the simulation ran. Check its address.", false],
] as const)('says when an own page was %s', async (state, words, check) => {
  const pages = [{ url: 'https://www.shop.example/trail', answers: 3, state }];
  await show({ outcome: results([{ ...ROWS[0], page: { ...ROWS[0].page, pages } }]) });
  await press('Suggestions');
  const jobs = () => container.querySelector('[data-card]')!.textContent!;
  expect(jobs()).toContain(words);
  expect(jobs().includes('Check whether this page says it clearly.')).toBe(check);
  await press('Summary');
  await look('Your pages');
  const card = container.querySelector('[data-card]')!.textContent!;
  expect(card).toContain(words.split('. ')[0]);
});

it('tells what the page itself says of what the answers leave out', async () => {
  const facts = [
    { need: 'Waterproof', says: 'yes', quote: 'Keeps water out' },
    { need: 'Light', says: 'missing' },
    { need: 'Warm', says: 'unsure' },
  ];
  const pages = [{ url: 'https://www.shop.example/trail', answers: 3, state: 'read', facts }];
  const page = { ...ROWS[0].page, unmet: [], unsaid: ['Waterproof', 'Light', 'Warm'], pages };
  await show({ outcome: results([{ ...ROWS[0], page } as never]) });
  await press('Suggestions');
  const jobs = container.querySelector('[data-card]')!.textContent!;
  expect(jobs).toContain('AddLight');
  expect(jobs).toContain("Not on this page: Light. Add it, as long as it's true.");
  expect(jobs).toContain('Already on this page: Waterproof.');
  expect(jobs).toContain("We couldn't tell whether this page says it: Warm.");
  expect(jobs).not.toContain('Check whether this page says it clearly.');
  await press('Summary');
  await look('Your pages');
  const card = container.querySelector('[data-card]')!.textContent!;
  expect(card).toMatch(/LightNot on the page.*WarmNot sure.*WaterproofKeeps water outOn the page/);
  expect(card).toContain("Add what isn't on the page");
  expect(card).not.toContain("Is what's left out on your page?");
});

describe('the way into the answers', () => {
  const KEY = '11111111-1111-4111-8111-111111111111';
  const missed = (id: string, platform: string, named: number, tell: 'mentioned' | 'absent') =>
    row(id, { promptId: KEY, platform, page: { ...row('x').page, named, tell } as never });
  const PATH = {
    prompt: { id: KEY, text: 'Best trail shoes?' },
    region: 'US',
    topic: { id: 't1', name: 'Shoes', prompts: 4 },
    questions: [
      {
        text: 'Are they waterproof?',
        sources: ['chatgpt', 'google'],
        tracked: { answers: 4, present: 0, rival: 'Rival Inc' },
      },
      { text: 'Which last longest?', sources: ['google'], tracked: null },
    ],
    searches: [
      { query: 'trail shoes waterproof', answers: 6, place: 'here' },
      { query: 'trail shoes weight', answers: 3, place: 'absent' },
    ],
    checked: 12,
    known: 15,
    page: { url: 'https://shop.example/trail', title: 'Trail', cited: true, checked: true },
    links: [{ reader: 'ready', url: 'https://shop.example/p/1', title: 'Trail One' }],
    sources: [{ site: 'forum.example', kind: 'forum', answers: 5, named: 0, rival: 'Rival Inc' }],
    sourceShare: 30,
    move: 'page',
  };
  const FOUND = {
    articles: [{ key: `${KEY}@US`, title: 'Shoes', prompts: ['Best trail shoes?', 'Which?'] }],
    sites: [
      { key: `${KEY}@US`, site: 'forum.example', kind: 'forum', answers: 5, rival: 'Rival Inc' },
    ],
  };
  const openSite = () =>
    act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Open: forum.example"]')!.click(),
    );
  const open = async (over: object = {}) => {
    path.getPathSuggestions.mockResolvedValue(FOUND);
    path.getAnswerPath.mockResolvedValue({ ...PATH, ...over });
    await show({
      latest: run({ status: 'done' }),
      outcome: results([
        missed('x1', 'chatgpt-web', 0, 'absent'),
        missed('x2', 'gemini-web', 2, 'mentioned'),
      ]),
    });
    await openSite();
  };

  it('adds to a page the simulation read what it was read to lack', async () => {
    const says = { yes: ['Dry'], no: [], missing: ['Lightweight'], unsure: ['Repairs'] };
    await open({ page: { ...PATH.page, says } });
    expect(text()).toContain("We read this page. 1 thing customers look for isn't on it.");
    expect(text()).toContain('Lightweight');
    expect(text()).toContain("We couldn't tell whether this page says it: Repairs.");
    expect(text()).toContain('Already on this page: Dry.');
    expect(text()).toContain('Not on this page');
  });

  it('opens from the prompts that leave the brand out, and says what is known', async () => {
    await open();
    expect(path.getAnswerPath).toHaveBeenCalledTimes(1);
    expect(path.getAnswerPath).toHaveBeenCalledWith('b1', KEY, {
      region: 'US',
      platforms: ['chatgpt-web', 'gemini-web'],
      gone: [],
      read: [],
    });
    expect(text()).toMatch(/ChatGPT.* doesn't name you here\. .*Gemini.* only mentions you/);
    expect(text()).toContain("You're not there");
    expect(text()).toContain("You don't track this question, so we haven't looked");
    expect(text()).toContain('Not on the pages checked');
    expect(text()).toContain('ChatGPT + Google');
    // The page is suggested, with only what it lacks.
    const chosen = container.querySelector('[role="group"] [aria-pressed="true"]')!;
    expect(chosen.textContent).toBe('Complete your pageSuggested');
    await press('Prepare the draft');
    await act(async () => vi.dynamicImportSettled());
    expect(text()).toContain('"method":"optimize"');
    expect(text()).toContain('"cited":true');
  });

  it('tracks a question with the topic, and does not call it absent', async () => {
    path.trackFanoutQuery.mockResolvedValue({ promptId: 'p9' });
    await open();
    await press('Track');
    expect(path.trackFanoutQuery).toHaveBeenCalledWith(
      'b1',
      'Which last longest?',
      { platforms: ['chatgpt-web'], models: [] },
      { source: 'paa', topic: 'Shoes', region: 'US' },
    );
    expect(text()).toContain('The first answers come overnight.');
    expect(path.getAnswerPath).toHaveBeenCalledTimes(1);
  });

  it('writes one article for the topic, and links to the outreach list', async () => {
    await open({ move: null, page: null });
    expect(text()).toContain("What we know doesn't clearly point to one of these");
    expect(text()).not.toContain('Suggested');
    expect(text()).toContain('We found no page of yours');
    await press('Write one article');
    expect(text()).toContain('One article can answer the 4 prompts');
    await press('Prepare the article');
    await act(async () => vi.dynamicImportSettled());
    expect(text()).toContain('{"kind":"topic","id":"t1","text":"Shoes"}');
    await press('Be on the sites AI reads');
    expect(text()).toContain('forum.example');
    expect(container.querySelector('a[href="/dashboard/citations?list=outreach"]')).toBeTruthy();
  });

  it('leads in from the articles and sites suggested, asked for once', async () => {
    path.getPathSuggestions.mockRejectedValueOnce(new Error('down')).mockResolvedValue(FOUND);
    path.getAnswerPath.mockResolvedValue(PATH);
    await show({ outcome: results([missed('x1', 'chatgpt-web', 0, 'absent')]) });
    expect(path.getPathSuggestions).toHaveBeenCalledWith('b1', [
      { key: `${KEY}@US`, promptId: KEY, region: 'US', platforms: ['chatgpt-web'], gone: [] },
    ]);
    // The summary does without them; the page with all says so.
    await press('Suggestions');
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    await press('Try again');
    expect(text()).toContain('WriteShoesBest trail shoes? (+1)');
    expect(text()).toContain('Get listedforum.example');
    expect(text()).toContain('cited in 5 answers · Most named competitor: Rival Inc');
    await press('Summary');
    expect(text()).toContain('Get listedforum.example');
    expect(path.getPathSuggestions).toHaveBeenCalledTimes(2);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Open: Shoes"]')!.click(),
    );
    expect(text()).toContain('Are they waterproof?');
  });

  it('says when it could not be read, and reads again', async () => {
    await open();
    await press('Back');
    path.getAnswerPath.mockRejectedValue(new Error('down'));
    await openSite();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    path.getAnswerPath.mockResolvedValue(PATH);
    await press('Try again');
    expect(text()).toContain('Are they waterproof?');
  });

  it('is offered on an opened result, and not where every answer recommends', async () => {
    path.getAnswerPath.mockResolvedValue(PATH);
    actions.getSimulationPrediction.mockResolvedValue({ ok: false });
    await show({
      latest: run({ status: 'done' }),
      outcome: results([missed('x1', 'chatgpt-web', 5, 'mentioned')]),
    });
    expect(path.getPathSuggestions).toHaveBeenCalled();
    path.getPathSuggestions.mockClear();
    await act(async () => root.unmount());
    root = createRoot(container);
    await show({
      latest: run({ status: 'done' }),
      outcome: results([row('x1', { page: { ...row('x').page, tell: 'recommended' } as never })]),
    });
    expect(text()).not.toContain('See how');
    expect(path.getPathSuggestions).not.toHaveBeenCalled();
  });
});

describe('the journey map', () => {
  const KEY = '11111111-1111-4111-8111-111111111111';
  const OTHER = '33333333-3333-4333-8333-333333333333';
  const question = (text: string, over: object = {}) => ({
    text,
    sources: ['chatgpt'],
    step: 'learn',
    prompt: null,
    standing: null,
    platforms: [],
    rivalAnswers: 0,
    site: null,
    result: null,
    ...over,
  });
  const JOURNEY = {
    prompt: { id: KEY, text: 'Best trail shoes?' },
    region: '',
    topic: { id: 't1', name: 'Shoes' },
    standing: { answers: 14, present: 3, rival: null },
    questions: [
      question('What is a drop?', { sources: ['google'] }),
      question('Which last longest?', {
        step: 'compare',
        prompt: { id: 'p1', active: true },
        standing: { answers: 14, present: 0, rival: 'Rival Inc' },
        platforms: [{ id: 'chatgpt-web', answers: 14, present: 0, named: 0 }],
        rivalAnswers: 9,
        site: 'forum.example',
        result: { stage: 'mofu', share: 12.4, rival: { name: 'Rival Inc', share: 50 } },
      }),
    ],
    behind: { step: 'compare', rival: 'Rival Inc' },
    tooFew: false,
    averages: [
      { stage: 'mofu', share: 12.4, rival: { name: 'Rival Inc', share: 50 }, questions: 1 },
    ],
  };
  const body = () => document.body.textContent ?? '';
  const pressIn = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    )!;
    await act(async () => button.click());
  };
  const tick = async (text: string) =>
    act(async () =>
      container
        .querySelector<HTMLElement>(`[role="checkbox"][aria-label="Select: ${text}"]`)!
        .click(),
    );
  const open = async (over: object = {}, props: object = {}) => {
    map.getJourneyPrompts.mockResolvedValue([
      {
        id: `${OTHER}@`,
        promptId: OTHER,
        region: '',
        text: 'Best tents?',
        topic: null,
        regions: [],
      },
      {
        id: `${KEY}@`,
        promptId: KEY,
        region: '',
        text: 'Best trail shoes?',
        topic: { id: 't1', name: 'Shoes' },
        regions: [],
      },
    ]);
    map.getJourney.mockResolvedValue({ ...JOURNEY, ...over });
    await show({ latest: run({ status: 'done' }), outcome: results([row('x1')]), ...props });
    await press('Journey map');
  };

  it('shows each question in its step, and never calls an untracked one absent', async () => {
    await open();
    expect(map.getJourney).toHaveBeenCalledWith('b1', `${OTHER}@`);
    expect(text()).toContain("You're not strong in the one question we've seen answers for.");
    expect(text()).toContain('Rival Inc is named most there.');
    expect(text()).toContain("You don't track 1 question.");
    const [learn, compare, choose] = container.querySelectorAll('section[aria-label]');
    expect(learn.textContent).toContain('Not tracked');
    expect(learn.textContent).not.toContain('not there');
    expect(learn.textContent).toContain('Google');
    expect(compare.textContent).toContain("You're furthest behind here");
    expect(compare.textContent).toContain('12 of 100 agents shortlisted you');
    expect(choose.textContent).toContain('No questions we know of.');
    await press("Where I'm behind");
    expect(text()).not.toContain('What is a drop?');
  });

  it('starts a run only after it says what it uses and is confirmed', async () => {
    actions.startQuickSimulation.mockResolvedValue({ ok: true, runId: 'r9' });
    await open();
    await tick('Which last longest?');
    expect(text()).toContain('The simulation uses 1 prompt.');
    await pressIn('Simulate');
    expect(actions.startQuickSimulation).not.toHaveBeenCalled();
    expect(text()).toContain('Simulate 1 question?');
    await press('Cancel');
    expect(text()).not.toContain('Simulate 1 question?');
    await pressIn('Simulate');
    await begin();
    expect(actions.startQuickSimulation).toHaveBeenCalledTimes(1);
    expect(actions.startQuickSimulation).toHaveBeenCalledWith('b1', {
      prompts: ['p1@'],
      platforms: ['chatgpt-web', 'gemini-web'],
      customers: 100,
      personasOff: [],
    });
    expect(actions.startSimulation).not.toHaveBeenCalled();
    expect(text()).toContain('A simulation is running.');
  });

  it('says what is left before a start, and leads to more when it is too little', async () => {
    const allowance = { limit: 20, used: 15, left: 5, resetsAt: '2027-01-12T00:00:00Z' };
    await open({}, { data: setup({ allowance }) });
    await tick('Which last longest?');
    expect(text()).toContain('15 of 20 prompts used this month, 5 left.');
    await pressIn('Simulate');
    expect(button('Start')).toBeDefined();

    await act(async () => root.unmount());
    root = createRoot(container);
    await open({}, { data: setup({ allowance: { ...allowance, used: 20, left: 0 } }) });
    await tick('Which last longest?');
    await pressIn('Simulate');
    expect(text()).toContain("You've used all 20 prompts for this month.");
    expect(button('Start')).toBeUndefined();
    expect(button('Contact us')).toBeDefined();
  });

  it('tracks an untracked question first, and can’t simulate it yet', async () => {
    path.trackFanoutQuery.mockResolvedValue({ promptId: 'p9' });
    await open();
    await tick('What is a drop?');
    expect(text()).toContain('1 has to be tracked first.');
    await press('Track');
    expect(path.trackFanoutQuery).toHaveBeenCalledWith('b1', 'What is a drop?', expect.anything(), {
      source: 'paa',
      topic: 'Shoes',
    });
    expect(text()).toContain('Waiting for answers');
    expect(actions.startQuickSimulation).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Select: What is a drop?"]')).toBeNull();
  });

  it('opens a question beside the map, and its way into the answers', async () => {
    path.getAnswerPath.mockResolvedValue(null);
    await open();
    await act(async () =>
      [...container.querySelectorAll('button')]
        .find((b) => b.textContent?.startsWith('Which last longest?'))!
        .click(),
    );
    const panel = () => document.querySelector('[role="dialog"]');
    expect(panel()?.textContent).toContain('forum.example');
    expect(panel()?.textContent).toContain('Rival Inc · 9 / 14');
    await pressIn('Previous question');
    expect(panel()?.textContent).toContain("You don't track this question");
    await pressIn('Next question');
    await pressIn('See how');
    expect(path.getAnswerPath).toHaveBeenCalledWith('b1', 'p1', {
      region: '',
      platforms: ['chatgpt-web'],
      gone: [],
      read: [],
    });
    expect(text()).toContain("ChatGPT doesn't name you here.");
    await press('Back');
    expect(text()).toContain('The research journey');
    expect(body()).not.toContain('undefined');
  });

  it('says so without questions, and when it can’t be read', async () => {
    await open({ questions: [], averages: [], behind: null });
    expect(text()).toContain('We know no next questions for this prompt yet.');
    map.getJourney.mockRejectedValue(new Error('down'));
    await pressIn('Next');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn't be loaded");
    map.getJourney.mockResolvedValue(JOURNEY);
    await press('Try again');
    expect(text()).toContain('Which last longest?');
  });

  it('lets a member look, not start', async () => {
    await open({}, { role: 'member' });
    expect(text()).toContain('Which last longest?');
    expect(container.querySelector('[role="checkbox"]')).toBeNull();
    const labels = [...container.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).not.toContain('Simulate');
    expect(labels).not.toContain('Select all');
  });
});

describe('a prompt in several countries', () => {
  const at = (id: string, region: string, over: Partial<SimulationPrompt> = {}) =>
    prompt(id, { id: `${id}@${region}`, promptId: id, region, ...over });
  const data = () =>
    setup({
      country: 'TR',
      prompts: [
        at('p1', 'TR'),
        at('p1', 'DE', { main: false, standing: { 'chatgpt-web': 'missed' } }),
        at('p2', 'TR'),
      ],
      allowance: { limit: 20, used: 0, left: 20, resetsAt: '2027-01-12T00:00:00Z' },
    });

  it('ticks the main one alone, says which, and counts every other one ticked', async () => {
    actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r1' });
    await show({ data: data() });
    expect(listed()).toEqual([
      "TürkiyeMain countryYou're named in the answersNot done",
      "GermanyA competitor is named and you aren'tNot done",
      "Question p2TürkiyeYou're named in the answersNot done",
    ]);
    expect(text()).toContain('We tick only Türkiye, your main country.');
    expect(text()).toContain('2 selected, 20 left');
    const boxes = [...container.querySelectorAll<HTMLElement>('li [role="checkbox"]')];
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'true']);
    await act(async () => boxes[1].click());
    expect(text()).toContain('3 selected, 20 left');
    expect(text()).toContain('Prompts: 2. Counted once for each country: 3.');
    expect(text()).toContain('2 prompts, counts as 3');
    await step('Check it');
    expect(text()).toContain('Türkiye (2), Germany (1)');
    expect(text()).toContain('100 agents will read the answers to 2 prompts.');
    await begin();
    expect(actions.startSimulation.mock.calls[0][1].prompts).toEqual(['p1@TR', 'p2@TR', 'p1@DE']);
  });

  it('names no country where every prompt is in the same one', async () => {
    await show({ data: setup({ country: 'TR', prompts: [at('p1', 'TR'), at('p2', 'TR')] }) });
    expect(text()).not.toContain('Türkiye');
    await step('Check it');
    expect(text()).not.toContain('Türkiye');
  });

  const here = (id: string, region: string, share: number, over: Partial<ResultRow> = {}) =>
    row(id, { promptKey: `q1@${region}`, region, regions: [region], share, ...over });
  const stageOf = (region: string, own: number) => ({
    stage: 'bofu' as const,
    region,
    agents: 100,
    prompts: 1,
    platforms: 1,
    decisions: 100,
    own,
    ownAgents: own,
    rival: null,
    rivals: [],
    others: 0,
    nobody: 100 - own,
    missed: 100 - own,
    reasons: [],
  });

  it('has its results one country at a time', async () => {
    await show({
      outcome: results(
        [
          here('x1', 'TR', 20),
          here('x2', 'TR', 30, { platform: 'gemini-web' }),
          here('x3', 'DE', 70),
        ],
        { stages: [stageOf('TR', 21), stageOf('DE', 71)] },
      ),
    });
    await press('Table');
    expect(cells()).toEqual([
      ['Best trail shoes?Shoes · Türkiye', '20%', '30%', expect.anything(), 'Open'],
    ]);
    expect(text()).toContain('You were chosen in 21 of 100 decisions.');
    await press('Germany');
    expect(cells()).toEqual([
      ['Best trail shoes?Shoes · Germany', '70%', expect.anything(), 'Open'],
    ]);
    expect(text()).toContain('You were chosen in 71 of 100 decisions.');
    expect(text()).not.toContain('21 of 100');
  });

  it('says which country gave no result, and that it wasn’t counted', async () => {
    const outcome = results([here('x1', 'TR', 20)]);
    outcome.run!.empty = [{ text: 'Best trail shoes?', regions: ['DE'] }];
    await show({ outcome });
    expect(text()).toContain('No result: 1.');
    expect(text()).toContain("so they weren't counted.");
    expect(text()).toContain('Best trail shoes? · Germany');
    // With one country's results there is nothing to switch.
    expect(button('Germany')).toBeUndefined();
  });
});

describe('an own AI key', () => {
  const models = [
    { id: 'openai/gpt-6.1-sol', label: 'GPT-6.1 Sol', strength: 'careful' as const },
    { id: 'openai/gpt-6.1-terra', label: 'GPT-6.1 Terra', strength: 'cheaper' as const },
  ];
  const key = {
    provider: 'openai' as const,
    last4: 'abcd',
    chat: false,
    checkedAt: '2026-12-30T10:00:00Z',
    failure: null,
  };
  const reader = (over: Partial<SimulationReader> = {}): SimulationReader => ({
    own: true,
    provider: 'openai',
    model: 'openai/gpt-6.1-terra',
    deployment: null,
    monthlyUsd: 10,
    spentUsd: 9,
    canChange: true,
    keys: [key],
    models: {
      anthropic: models,
      openai: models,
      google: models,
      azure: models,
      openrouter: models,
    },
    last: null,
    measured: null,
    toRead: null,
    ...over,
  });
  const tried = {
    last: { runId: 'r1', unit: 'p1@', answers: 6, tokens: 12_000, usd: 0.42 },
    measured: { perAnswerUsd: 0.5, perResultUsd: 1, perTopicUsd: 0 },
    toRead: { 'p1@': { 'chatgpt-web': 0, 'gemini-web': 0 } },
  };

  it('shows no Reading model where only ours reads', async () => {
    await show({ data: setup({ reader: null }) });
    expect(button('Reading model')).toBeUndefined();
  });

  it('tries one prompt first and comes back to the last step to run the rest', async () => {
    vi.useFakeTimers();
    actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r1' });
    await show({ data: setup({ reader: reader() }) });
    await step('Check');
    expect(text()).toContain('all of them use 2.');
    await press('Try 1 prompt');
    expect(actions.startSimulation).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ prompts: ['p2@', 'p1@'] }),
      'p1@',
    );
    actions.getSimulationRun.mockResolvedValue(run({ status: 'done' }));
    actions.getSimulationSetup.mockResolvedValue({
      ok: true,
      setup: setup({ reader: reader(tried) }),
    });
    await act(async () => vi.advanceTimersByTimeAsync(4100));
    expect(text()).toContain('1 prompt tried');
    expect(text()).toContain('$0.42');
    expect(text()).toContain('The remaining prompts (1) may cost $0.80 to $1.20.');
    // $1 is left of the month.
    expect(text()).toContain('It may go past your $10 limit.');
    await press('Run the remaining 1');
    expect(actions.startSimulation).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ prompts: ['p2@', 'p1@'] }),
    );
  });

  it('says so when the model has read every answer already', async () => {
    const none = { 'chatgpt-web': 0, 'gemini-web': 0 };
    const all = reader({ ...tried, toRead: { 'p1@': none, 'p2@': none } });
    await show({ data: setup({ reader: all }) });
    await step('Check');
    expect(text()).toContain('This should cost next to nothing on your account.');
    expect(text()).not.toContain('may cost');
  });

  it('starts nothing on a key that fails, and leads to it', async () => {
    const broken = reader({ keys: [{ ...key, failure: 'invalid' }] });
    await show({
      data: setup({ reader: broken }),
      latest: run({ status: 'failed', error: 'own_key' }),
    });
    await press('New simulation');
    await step('Check');
    expect(text()).toContain("We didn't switch to Ansvisor's model.");
    expect(button('Try 1 prompt')!.disabled).toBe(true);
    await press('Fix the key');
    expect(text()).toContain('OpenAI turned down this key.');
  });

  it('saves the model and the limit', async () => {
    actions.saveSimulationReader.mockResolvedValue({ ok: true });
    await show({ data: setup({ reader: reader() }) });
    await press('Reading model');
    expect(button('Save')!.disabled).toBe(true);
    await press('GPT-6.1 Sol');
    await press('$100');
    await press('Save');
    expect(actions.saveSimulationReader).toHaveBeenCalledWith('b1', {
      own: true,
      provider: 'openai',
      model: 'openai/gpt-6.1-sol',
      deployment: null,
      monthlyUsd: 100,
    });
  });

  it('shows a manager no amounts and nothing to press', async () => {
    const looks = reader({ canChange: false, monthlyUsd: null, spentUsd: null });
    await show({ data: setup({ reader: looks }) });
    await press('Reading model');
    expect(text()).toContain('Only admins can change this.');
    expect(text()).not.toContain('$');
    expect(button('GPT-6.1 Sol')!.disabled).toBe(true);
  });

  it('connects a key: tested and saved, then chosen', async () => {
    const fetched = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal('fetch', fetched);
    actions.saveSimulationReader.mockResolvedValue({ ok: true });
    await show({
      data: setup({ reader: reader({ own: false, provider: null, model: null, keys: [] }) }),
    });
    await press('Reading model');
    await press('Your own key');
    expect(button('Connect and check')!.disabled).toBe(true);
    const input = container.querySelector<HTMLInputElement>('input[type="password"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'sk-test-0123456789abcdef',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Connect and check');
    expect(fetched).toHaveBeenCalledWith(
      '/api/settings/ai-providers/simulation',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(actions.saveSimulationReader).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ own: true, provider: 'anthropic' }),
    );
    vi.unstubAllGlobals();
  });
});

describe('where the workspace may not use it', () => {
  const draw = (role: TeamRole, view: React.ReactNode) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <RoleProvider role={role}>
            <UpgradeDialogContext.Provider value={{ isLocked: false, openUpgrade } as never}>
              {view}
            </UpgradeDialogContext.Provider>
          </RoleProvider>
        </NextIntlClientProvider>,
      ),
    );

  it('shows what it does and one button to write to us', async () => {
    await draw('manager', <ClosedView why="not_open" />);
    expect(text()).toContain("It isn't open on your account yet.");
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Contact us',
    ]);
    await press('Contact us');
    expect(document.body.textContent).toContain('Open Customer Simulation');
  });

  it('sends who may not ask to an admin', async () => {
    await draw('analyst', <ClosedView why="not_open" />);
    expect(text()).toContain('Ask an admin or a manager to write to us.');
    expect(container.querySelector('button')).toBeNull();
  });

  it('says that the free days ended and the results are kept', async () => {
    await draw('manager', <ClosedView why="free_ended" />);
    expect(text()).toContain('Your free days have ended. Your results are kept.');
    expect(text()).not.toContain('yet');
    expect(button('Contact us')).toBeDefined();
    await draw('analyst', <ClosedView why="free_ended" />);
    expect(text()).toContain('Ask an admin or a manager to write to us.');
  });

  it('goes to the plan staff offered, until it is bought', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const offer = { plans: ['growth' as const], deal: null, startTracking: true };
    const links = () => [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    const within = (view: React.ReactNode, over: object) =>
      draw(
        'manager',
        <PlanProvider planId="enterprise" offer={offer} {...over}>
          {view}
        </PlanProvider>,
      );
    for (const view of [
      <UsedUpCard key="used" brandId="b1" limit={5} />,
      <ClosedView key="ended" why="free_ended" />,
    ]) {
      await within(view, {});
      expect(text()).toContain('See your plan');
      expect(links()).toEqual(['/dashboard/settings/billing']);
      expect(button('Contact us')).toBeUndefined();
      // No plan picked for it, or one bought already: they write to us.
      for (const over of [
        { offer: { ...offer, plans: [] } },
        { boughtOffer: { choice: 'growth', name: 'Growth' } },
      ]) {
        await within(view, over);
        expect(links()).toEqual([]);
        expect(button('Contact us')).toBeDefined();
      }
    }
    // Closed by staff: a plan doesn't open it.
    await within(<ClosedView why="not_open" />, {});
    expect(button('Contact us')).toBeDefined();
    vi.unstubAllEnvs();
  });

  it('stops at the prompts to try it, and leaves the results open', async () => {
    const allowance = { limit: 5, used: 5, left: 0, resetsAt: null, once: true, trying: true };
    actions.getSimulationHistory.mockResolvedValue({ total: 0, topics: [], rows: [] });
    await show({ data: setup({ allowance }), outcome: results([row('x1')]) });
    const says = "You've used your 5 free prompts.";
    expect(text()).toContain(says);
    expect(text()).toContain('To keep using this area, you need to move to a paid plan.');
    expect(button('Contact us')).toBeDefined();
    // Every tab is there; only what starts or saves is not.
    await press('Set-up');
    expect(text()).toContain(says);
    for (const gone of ['Next', 'Start', 'Personas', 'Reading model'])
      expect(button(gone), gone).toBeUndefined();
    await press('Results');
    expect(text()).toContain('ChatGPT20%');
    expect(button('What if')).toBeDefined();
    await press('Simulated');
    expect(button('See the rest')).toBeUndefined();
  });

  it('shows how many of them are used while some are left', async () => {
    const allowance = { limit: 5, used: 2, left: 3, resetsAt: null, once: true, trying: true };
    await show({ data: setup({ allowance }) });
    expect(text()).toContain('2 of 5 prompts used, 3 left.');
    expect(text()).not.toContain('paid plan');
  });

  it('says so when they end between opening the page and Start', async () => {
    actions.startSimulation.mockResolvedValue({ ok: false, failure: 'free_ended' });
    await show({ data: setup() });
    await step('Check');
    await begin();
    expect(text()).toContain('Your free days of Customer Simulation have ended.');
  });

  it('closes when its free days end while the page is open', async () => {
    actions.getSimulationSetup.mockResolvedValue({ ok: false, failure: 'free_ended' });
    actions.getSimulationRun.mockResolvedValue(null);
    actions.getSimulationResults.mockResolvedValue(NO_RESULTS);
    await draw('manager', <SimulationView />);
    expect(text()).toContain('Your free days have ended.');
  });
});

it('says why nothing can be picked while no prompt has an answer', async () => {
  const says = 'Your prompts have no AI answers from the last 7 days yet.';
  await show({ data: setup({ prompts: [prompt('silent', { standing: {} })] }) });
  expect(text()).toContain(says);
  expect(text()).not.toContain('No prompts with these filters');
  expect(button('Next')).toBeUndefined();
});

it('says a number given once is not the month’s, and until when it is open', async () => {
  const allowance = {
    limit: 10,
    used: 4,
    left: 6,
    resetsAt: null,
    once: true,
    endsAt: '2027-01-24T09:00:00Z',
  };
  await show({ data: setup({ allowance }) });
  expect(text()).toContain('4 of 10 prompts used, 6 left. Open until January 24.');
  expect(text()).not.toContain('this month');
});

describe('simulation packs', () => {
  const chosen = {
    prompts: ['p1@', 'p2@'],
    platforms: ['chatgpt-web'],
    customers: 100,
    personasOff: [],
  };
  const resetsAt = '2027-02-01T00:00:00Z';
  const packs = { left: 40, until: '2027-12-03T00:00:00Z' };
  const buy = () => container.querySelector<HTMLAnchorElement>('[data-slot="allowance"] a');

  it('has a way to buy beside the number, for who can', async () => {
    const data = setup({ allowance: { limit: 50, used: 20, left: 30, resetsAt } });
    await show({ data });
    expect(buy()).toBeNull();
    await show({ data, offer: 'buy' });
    expect(buy()!.textContent).toBe('Buy a pack');
    expect(buy()!.getAttribute('href')).toContain('#simulation-packs');
  });

  it('says what packs hold and how many of a start come from them', async () => {
    await show({
      data: setup({ chosen, allowance: { limit: 50, used: 49, left: 41, resetsAt, packs } }),
      latest: run({ status: 'failed' }),
      offer: 'buy',
    });
    expect(text()).toContain('49 of 50');
    expect(text()).toContain('40 more in your packs, until December 3, 2027.');
    expect(text()).toContain('1 of these come from your packs.');
  });

  it('offers packs when it falls short, and comes back to the same step', async () => {
    const view = {
      data: setup({ chosen, allowance: { limit: 50, used: 49, left: 1, resetsAt } }),
      latest: run({ status: 'failed' }),
      offer: 'buy' as const,
    };
    await show(view);
    expect(text()).toContain('You need 1 more. Buy a pack, or start with what you have.');
    expect(buy()!.getAttribute('href')).toContain('need=1');
    await act(async () => buy()!.click());

    // Paid, and back: the last step, with both prompts still picked.
    await act(async () => root.unmount());
    root = createRoot(container);
    actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r2' });
    await show({
      ...view,
      data: setup({ allowance: { limit: 50, used: 49, left: 101, resetsAt, packs } }),
      outcome: results([row('p1')]),
    });
    expect(Object.keys(sessionStorage).filter((key) => !key.startsWith('kept-read:'))).toEqual([]);
    await begin();
    expect(actions.startSimulation).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ prompts: expect.arrayContaining(['p1@', 'p2@']) }),
    );
  });

  it('sends Starter to Growth', async () => {
    await show({
      data: setup({ chosen, allowance: { limit: 10, used: 10, left: 0, resetsAt } }),
      latest: run({ status: 'failed' }),
      offer: 'growth',
    });
    expect(buy()!.textContent).toBe('Move to Growth');
    expect(text()).toContain("You've used all 10 prompts for this month. Move to Growth");
  });
});

it('says that a run waits for its turn, with no number made up, then how far it is', async () => {
  vi.useFakeTimers();
  await show({ latest: run({ inLine: true }) });
  expect(text()).toContain('You’re in the queue');
  expect(text()).toContain('goes on by itself when its turn comes');
  expect(text()).toContain('You can leave this page');
  expect(text()).not.toContain('10 of 40 answers read');
  actions.getSimulationRun.mockResolvedValue(run({ inLine: false, answersRead: 12 }));
  await act(async () => vi.advanceTimersByTimeAsync(4000));
  expect(text()).not.toContain('You’re in the queue');
  expect(text()).toContain('12 of 40 answers read');
  vi.useRealTimers();
});

it('opens again with what it showed, while it reads behind', async () => {
  await show({ latest: run({ status: 'done' }), outcome: results([row('x1')]) });
  const before = text();
  await act(async () => root.unmount());
  root = createRoot(container);
  actions.getSimulationSetup.mockReturnValue(new Promise(() => {}));
  await draw();
  expect(container.querySelector('[data-slot="page-loading"]')).toBeNull();
  expect(text()).toBe(before);
  // The first visit has nothing to show yet.
  await act(async () => root.unmount());
  root = createRoot(container);
  forgetKept();
  await draw();
  expect(container.querySelector('[data-slot="page-loading"]')).not.toBeNull();
});
