import { describe, expect, it } from 'vitest';
import {
  ACTION_CENTER_ALL,
  ACTION_CENTER_PLAYBOOK,
  ACTION_CENTER_REVIEW,
  ACTION_CENTER_TABS,
  ACTION_CENTER_TODAY,
  ACTION_VIEW_PAGES,
  actionCenterTabOf,
  agentsWaitingOn,
} from './tabs';

/** The Action Center's tabs: Actions, Signals and Agents, Today, Playbook and All being Actions' views; KPIs opens from Actions › Summary. */

describe('the Action Center tabs', () => {
  it('are Actions, Signals and Agents, Agents at Agent Center’s address', () => {
    expect(ACTION_CENTER_TABS.map((tab) => tab.key)).toEqual(['actions', 'signals', 'agents']);
    // Actions opens on Today; the three views keep their own addresses.
    expect(ACTION_CENTER_TABS[0].href).toBe(ACTION_CENTER_TODAY);
    expect(ACTION_VIEW_PAGES.map((view) => [view.key, view.href])).toEqual([
      ['today', ACTION_CENTER_TODAY],
      ['playbook', ACTION_CENTER_PLAYBOOK],
      ['all', ACTION_CENTER_ALL],
    ]);
    expect(ACTION_CENTER_TABS.find((tab) => tab.key === 'agents')?.href).toBe('/dashboard/agents');
    expect(ACTION_CENTER_REVIEW).toBe('/dashboard/action-center/review');
  });
});

describe('actionCenterTabOf', () => {
  it('names the tab a page is under, the pages under it included', () => {
    expect(actionCenterTabOf('/dashboard/action-center/playbook')).toBe('actions');
    expect(actionCenterTabOf('/dashboard/action-center/today')).toBe('actions');
    expect(actionCenterTabOf('/dashboard/action-center/actions')).toBe('actions');
    expect(actionCenterTabOf('/dashboard/action-center/actions/AC-12')).toBe('actions');
    expect(actionCenterTabOf('/dashboard/action-center/signals')).toBe('signals');
    expect(actionCenterTabOf('/dashboard/agents')).toBe('agents');
    expect(actionCenterTabOf('/dashboard/agents/new')).toBe('agents');
    expect(actionCenterTabOf('/dashboard/agents/abc/edit')).toBe('agents');
    // History is no tab any more (PR 6b): its old address redirects to the List.
    expect(actionCenterTabOf('/dashboard/action-center/history')).toBeNull();
  });

  it('shows Actions on KPIs, which opens from its Summary', () => {
    expect(actionCenterTabOf('/dashboard/action-center/kpis')).toBe('actions');
  });

  it('shows none on Needs review or off the Action Center', () => {
    expect(actionCenterTabOf('/dashboard/action-center/review')).toBeNull();
    expect(actionCenterTabOf('/dashboard/agent')).toBeNull();
    expect(actionCenterTabOf('/dashboard/agentsx')).toBeNull();
    expect(actionCenterTabOf('/dashboard/insights')).toBeNull();
  });
});

describe('agentsWaitingOn', () => {
  const agent = (status: string, run: string | null) => ({
    status,
    lastRun: run ? { status: run } : null,
  });

  it('counts the agents whose newest run needs the person, as their cards say', () => {
    expect(
      agentsWaitingOn([
        agent('active', 'needs_you'),
        agent('paused', 'needs_you'),
        agent('active', 'running'),
        agent('active', 'succeeded'),
        agent('draft', null),
      ]),
    ).toBe(2);
  });

  it('leaves archived agents out, and is 0 for none', () => {
    expect(agentsWaitingOn([agent('archived', 'needs_you')])).toBe(0);
    expect(agentsWaitingOn([])).toBe(0);
  });
});
