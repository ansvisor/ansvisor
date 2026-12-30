import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { SimulationPrompt, SimulationRun, SimulationSetup } from '@/lib/simulation/setup';

const actions = vi.hoisted(() => ({
  getSimulationSetup: vi.fn(),
  getSimulationRun: vi.fn(),
  startSimulation: vi.fn(),
}));
vi.mock('@/lib/actions/simulation', () => actions);
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: { activeBrandId: string }) => unknown) => pick({ activeBrandId: 'b1' }),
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

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function show({
  role = 'manager' as TeamRole,
  isLocked = false,
  data = setup(),
  latest = null as SimulationRun | null,
} = {}) {
  actions.getSimulationSetup.mockResolvedValue({ ok: true, setup: data });
  actions.getSimulationRun.mockResolvedValue(latest);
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
  await act(async () => vi.advanceTimersByTimeAsync(4000));
  expect(text()).toContain('Your last simulation is finished.');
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
