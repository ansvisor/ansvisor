import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { PredictionDetail, ResultRow, SimulationResults } from '@/lib/simulation/results';
import type { SimulationPrompt, SimulationRun, SimulationSetup } from '@/lib/simulation/setup';

const actions = vi.hoisted(() => ({
  getSimulationSetup: vi.fn(),
  getSimulationRun: vi.fn(),
  getSimulationResults: vi.fn(),
  getSimulationPrediction: vi.fn(),
  startSimulation: vi.fn(),
}));
vi.mock('@/lib/actions/simulation', () => actions);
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
const { SimulationView } = await import('./_view');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prompt = (id: string, over: Partial<SimulationPrompt> = {}): SimulationPrompt => ({
  id,
  text: `Question ${id}`,
  topic: null,
  stage: 'choose',
  regions: [],
  tags: [],
  standing: { 'chatgpt-web': 'named' },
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
  ownTopics: [],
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

const NO_RESULTS: SimulationResults = { run: null, rows: [] };
const row = (id: string, over: Partial<ResultRow> = {}): ResultRow => ({
  id,
  promptKey: 'q1',
  text: 'Best trail shoes?',
  topic: { id: 't1', name: 'Shoes' },
  platform: 'chatgpt-web',
  stage: 'bofu',
  share: 20,
  low: 10,
  high: 30,
  rival: { name: 'Rival Inc', share: 45 },
  ...over,
});
const results = (rows: ResultRow[]): SimulationResults => ({
  run: {
    id: 'r1',
    fromDay: '2026-12-24',
    toDay: '2026-12-30',
    finishedAt: '2026-12-30T10:00:00Z',
    customers: 100,
  },
  rows,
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
} = {}) {
  actions.getSimulationSetup.mockResolvedValue({ ok: true, setup: data });
  actions.getSimulationRun.mockResolvedValue(latest);
  actions.getSimulationResults.mockResolvedValue(outcome);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <UpgradeDialogContext.Provider value={{ isLocked, openUpgrade } as never}>
            <SimulationView />
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name));
const press = (name: string) => act(async () => button(name)!.click());
const listed = () => [...container.querySelectorAll('li label')].map((l) => l.textContent);
const text = () => container.textContent;

beforeEach(() => {
  vi.resetAllMocks();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it('opens ready to start, on the questions closest to a purchase', async () => {
  actions.startSimulation.mockResolvedValue({ ok: true, runId: 'r1' });
  await show();
  expect(listed()).toEqual([
    "Question p2A competitor is named and you aren't",
    "Question p1You're named in the answers",
  ]);
  expect(text()).toContain('100 customers will read the answers to 2 questions.');
  await press('Start');
  expect(actions.startSimulation).toHaveBeenCalledWith('b1', {
    prompts: ['p2', 'p1'],
    platforms: ['chatgpt-web', 'gemini-web'],
    customers: 100,
  });
  // The set-up gives way to the run.
  expect(text()).toContain('Getting your customers ready');
  expect(button('Start')).toBeUndefined();
});

it('makes the pick the person’s own once they change it', async () => {
  await show();
  await act(async () => container.querySelector<HTMLElement>('li [role="checkbox"]')!.click());
  expect(button('Let me choose')!.getAttribute('aria-pressed')).toBe('true');
  expect(listed()).toHaveLength(3);
  expect(text()).toContain('answers to 1 question.');
  expect(text()).toContain('1 of 50 questions picked');
});

it('starts nothing without a question or a platform', async () => {
  await show({ data: setup({ chosen: null, platforms: ['chatgpt-web'] }) });
  await press('ChatGPT');
  expect(text()).toContain('Pick at least one AI platform to start.');
  expect(button('Start')!.disabled).toBe(true);
});

it('picks no more than the limit', async () => {
  await show({ data: setup({ limit: 1 }) });
  await press('Let me choose');
  const boxes = [...container.querySelectorAll<HTMLButtonElement>('li [role="checkbox"]')];
  expect(boxes.filter((b) => !b.disabled)).toHaveLength(1);
  expect(text()).toContain('1 of 1 questions picked');
});

it('comes back to what was chosen before', async () => {
  await show({
    data: setup({ chosen: { platforms: ['gemini-web'], customers: 100, prompts: ['p3'] } }),
  });
  expect(button('Let me choose')!.getAttribute('aria-pressed')).toBe('true');
  expect(listed()[0]).toContain('Question p3');
  expect(text()).toContain('100 customers will read the answers to 1 question.');
});

it('says why a start was refused', async () => {
  actions.startSimulation.mockResolvedValue({ ok: false, failure: 'running' });
  await show();
  await press('Start');
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('already running');
});

it('opens the upgrade dialog on a read-only workspace', async () => {
  await show({ isLocked: true });
  await press('Start');
  expect(openUpgrade).toHaveBeenCalled();
  expect(actions.startSimulation).not.toHaveBeenCalled();
});

it('follows a run under way until it ends', async () => {
  vi.useFakeTimers();
  await show({ latest: run() });
  expect(text()).toContain('10 of 40 answers read');
  expect(button('Start')).toBeUndefined();
  actions.getSimulationRun.mockResolvedValue(run({ status: 'done', answersRead: 40 }));
  actions.getSimulationResults.mockResolvedValue(results([row('x1')]));
  await act(async () => vi.advanceTimersByTimeAsync(4000));
  // It ends on its results, the set-up one tab away.
  expect(text()).toContain('How many of your customers chose you?');
  expect(text()).not.toContain('answers read');
  await press('Set-up');
  expect(button('Start')).toBeDefined();
  const looks = actions.getSimulationRun.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(20_000));
  expect(actions.getSimulationRun).toHaveBeenCalledTimes(looks);
});

it.each([
  ['ai_budget', 'used up'],
  ['no_answers', 'no AI answers'],
  ['something_new', 'Something went wrong'],
])('says why the last run failed: %s', async (error, words) => {
  await show({ latest: run({ status: 'failed', error }) });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(words);
  expect(button('Start')).toBeDefined();
});

it('shows 1,000 customers as not open, with nothing to press', async () => {
  await show();
  await press('More settings');
  expect(text()).toContain('1,000, not open yet');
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
  expect(button('Start')).toBeDefined();
});

it('shows each question on each platform, a stage at a time, under its topic', async () => {
  await show({
    role: 'analyst',
    outcome: results([
      row('x1'),
      row('x2', { platform: 'gemini-web', share: 40, rival: { name: 'Other', share: 50 } }),
      row('x3', { promptKey: 'q2', text: 'Cheap shoes?', share: 0, rival: null }),
      row('x4', { promptKey: 'q3', text: 'What is drop?', stage: 'tofu' }),
    ]),
  });
  expect(text()).toContain('Not tested yet');
  expect(text()).toContain('not a sales forecast');
  const cells = [...container.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.children].map((td) => td.textContent),
  );
  expect(cells).toEqual([
    ['Shoes', '10%', '40%', ''],
    ['Best trail shoes?', '20%', '40%', 'Other, 50% on Gemini'],
    ['Cheap shoes?', '0%', '–', 'None'],
  ]);
  // The same where the card is too narrow for a table, its numbers in its picture too.
  expect(container.querySelectorAll('ul button[data-card-image="keep"]')).toHaveLength(3);
  expect(
    [...container.querySelectorAll('section ul > li')].slice(0, 2).map((li) => li.textContent),
  ).toEqual([
    'Best trail shoes?ChatGPT20%Gemini40%Strongest competitor: Other, 50% on Gemini',
    'Cheap shoes?ChatGPT0%Strongest competitor: None',
  ]);
  await press('Learn');
  expect(text()).toContain('How many of your customers remember you?');
  expect(text()).toContain('What is drop?');
  // Everyone reads them; only who sets it up gets the tabs.
  expect(button('Set-up')).toBeUndefined();
});

const detail: PredictionDetail = {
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
};

it('opens one result: whom they chose, why not the brand, and what the answers say', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  await show({ outcome: results([row('x1'), row('x2', { platform: 'gemini-web' })]) });
  await press('20%');
  expect(actions.getSimulationPrediction).toHaveBeenCalledWith('b1', 'x1');
  expect(text()).toContain('Likely between 10% and 30%');
  expect(text()).toContain("Why 80 customers didn't choose you");
  expect(text()).toContain("Waterproof: the answer doesn't say it about you");
  expect(text()).toContain('6 of 7 answers');
  expect(text()).toContain('€90 a month');
  expect(text()).toContain('Not tested yet');
  expect(container.querySelectorAll('[data-action="card.saveImage"]')).toHaveLength(4);
  await press('Gemini');
  expect(actions.getSimulationPrediction).toHaveBeenLastCalledWith('b1', 'x2');
  await press('Back to all results');
  expect(text()).toContain('Strongest competitor');
});

it('says a result can’t be read, and tries again', async () => {
  actions.getSimulationPrediction.mockResolvedValue({ ok: false });
  await show({ outcome: results([row('x1')]) });
  await press('20%');
  expect(text()).toContain("This result can't be read right now.");
  actions.getSimulationPrediction.mockResolvedValue({ ok: true, prediction: detail });
  await press('Try again');
  expect(text()).toContain('What did the customers do?');
});

it('leaves the reasons out where a run has none', async () => {
  actions.getSimulationPrediction.mockResolvedValue({
    ok: true,
    prediction: { ...detail, stage: 'mofu', why: null },
  });
  await show({ outcome: results([row('x1', { stage: 'mofu' })]) });
  await press('20%');
  expect(text()).toContain('Who made the shortlist?');
  expect(text()).not.toContain('Why');
  expect(text()).not.toContain('What did the customers do?');
});
