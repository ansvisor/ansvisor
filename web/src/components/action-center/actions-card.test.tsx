import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { rememberViewFacts, resetViewFacts } from '@/lib/action-center/view-facts';

/** The frame Today, Playbook and All share: the facts row and the card's head. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const firstRun = vi.hoisted(() => ({
  value: null as { progress: { current: number; total: number } } | null,
}));
vi.mock('@/hooks/use-first-run', () => ({ useFirstRun: () => firstRun.value }));
const reads = vi.hoisted(() => ({
  getPlaybook: vi.fn(),
  getTodayOverview: vi.fn(),
  getTodayStanding: vi.fn(),
}));
vi.mock('@/lib/action-center-reads', () => reads);

import { ActionsCard, BrandFacts, NewActionLink } from './actions-card';
import { useFillViewFacts } from './use-view-facts';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  resetViewFacts();
  role.canManage = true;
  firstRun.value = null;
  Object.values(reads).forEach((read) => read.mockReset());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const draw = (ui: React.ReactNode) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {ui}
      </NextIntlClientProvider>,
    ),
  );
const fact = (key: string) => container.querySelector(`[data-fact="${key}"]`)?.textContent;
const count = (key: string) =>
  container.querySelector(`[data-count="${key}"]`)?.textContent ?? null;
const PLAYBOOK = { started: true, complete: 5, total: 16, day: 6 };

describe('BrandFacts', () => {
  it('says the score, the rank, what was done and where the playbook is', async () => {
    rememberViewFacts('b1', {
      lastRunAt: '2026-12-27T00:10:00Z',
      standing: {
        rank: 3,
        of: 9,
        score: 41.3,
        change: -1.2,
        set: 'rivals',
        neighbour: null,
        competitors: [],
      },
      doneThisWeek: 0,
      measuring: 0,
      playbook: PLAYBOOK,
    });
    await draw(<BrandFacts brandId="b1" />);
    expect(fact('score')).toBe('Visibility score41.3 /100 -1.2 since yesterday');
    // No brand beside it to rank against: a dash, not "#3".
    expect(fact('rank')).toBe('Rank–');
    expect(fact('done')).toBe('Done this week0 actions');
    expect(fact('playbook')).toBe('Playbook5 of 16 steps · day 6 of 14');
  });

  it('holds each cell’s place until it is read, with no number made up', async () => {
    await draw(<BrandFacts brandId="b1" />);
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(4);
    expect(container.textContent).not.toMatch(/\d/);
  });

  it('counts the first answers in before there is a score', async () => {
    firstRun.value = { progress: { current: 7, total: 44 } };
    rememberViewFacts('b1', { lastRunAt: null, playbook: null });
    await draw(<BrandFacts brandId="b1" />);
    expect(fact('score')).toBe('Visibility score– after the first answers');
    expect(fact('answers')).toBe('First answers7 of 44 so far');
    expect(fact('playbook')).toBe('Playbook–');
  });
});

describe('ActionsCard', () => {
  it('switches between the three views, each with its count once known', async () => {
    rememberViewFacts('b1', { todayRows: 0, playbook: { ...PLAYBOOK, started: false } });
    await draw(
      <ActionsCard brandId="b1" view="playbook">
        rows
      </ActionsCard>,
    );
    expect(container.querySelector('h2')?.textContent).toBe('Actions');
    expect(
      [...container.querySelectorAll('[data-action-view]')].map((a) => [
        a.getAttribute('href'),
        a.getAttribute('aria-current'),
      ]),
    ).toEqual([
      ['/dashboard/action-center/today', null],
      ['/dashboard/action-center/playbook', 'page'],
      ['/dashboard/action-center/actions', null],
    ]);
    // Nothing for today is a true 0; no route picked and an unread list say no number.
    expect([count('today'), count('playbook'), count('all')]).toEqual(['0', null, null]);
    await act(async () => rememberViewFacts('b1', { openActions: 12, playbook: PLAYBOOK }));
    expect([count('today'), count('playbook'), count('all')]).toEqual(['0', '11', '12']);
  });
});

describe('NewActionLink', () => {
  it('opens All with its panel, for admins and managers only', async () => {
    await draw(<NewActionLink />);
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/action-center/actions?new=1',
    );
    role.canManage = false;
    await draw(<NewActionLink key="member" />);
    expect(container.querySelector('a')).toBeNull();
  });
});

describe('useFillViewFacts', () => {
  function Filler() {
    useFillViewFacts('b1', ['standing', 'playbook']);
    return <BrandFacts brandId="b1" />;
  }

  it('reads what no view read lately, once, and dashes a part that failed', async () => {
    reads.getTodayStanding.mockRejectedValue(new Error('down'));
    rememberViewFacts('b1', { lastRunAt: '2026-12-27T00:10:00Z', playbook: PLAYBOOK }, 'playbook');
    await draw(<Filler />);
    expect(reads.getTodayStanding).toHaveBeenCalledTimes(1);
    expect(reads.getPlaybook).not.toHaveBeenCalled();
    expect(reads.getTodayOverview).not.toHaveBeenCalled();
    expect(fact('score')).toBe('Visibility score–');
  });
});
