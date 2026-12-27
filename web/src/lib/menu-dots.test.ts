// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { dashboardNav } from '@/config/dashboard';
import type { Feature } from '@/config/plans';
import {
  BROKEN_AREAS,
  DOT_AREAS,
  DOT_AREA_HREFS,
  DOT_STYLE,
  SEEN_AREAS,
  WAITING_STYLE,
  WORKING_AREAS,
  areasToRead,
  brokenReasons,
  dotReason,
  dotAreaOfHref,
  dotAreaOfPath,
  dotAreasOnMenu,
  groupDot,
  isWaitingDot,
  itemDot,
  menuDots,
  strongest,
  withOpened,
  type DotArea,
  type DotMenuGates,
  type DotViewer,
  type MenuState,
} from './menu-dots';
import { NAV_AREAS } from './user-brand-state';

/**
 * The simplified menu's dots (SIMPLE_NAV, PR 13): which entry is which
 * area, what lights each from one read and the person's visits, who sees
 * yellow, and what the menu leaves out.
 */

const RUN = '2026-11-11T03:10:00.000Z';
const BEFORE = '2026-11-10T18:00:00.000Z';
const AFTER = '2026-11-11T09:00:00.000Z';

const manager: DotViewer = { canAct: true, demo: false, ended: false };
const analyst: DotViewer = { canAct: false, demo: false, ended: false };
const ALL: ReadonlySet<DotArea> = new Set(DOT_AREAS);

/** A night after which everything is new, for a person who looked at it all yesterday. */
function night(over: Partial<MenuState> = {}): MenuState {
  return {
    nightlyRunAt: RUN,
    newSuggestionAt: RUN,
    newActionAt: RUN,
    newOpportunityAt: RUN,
    traffic: { connectedAt: null },
    navSeen: Object.fromEntries(DOT_AREAS.map((area) => [area, BEFORE])),
    ...over,
  };
}

describe('the areas', () => {
  it('are nav_seen keys where opening clears them, each a page of the simplified menu', () => {
    for (const area of SEEN_AREAS) expect(NAV_AREAS).toContain(area);
    // Red and grey stay however often the page is opened: no visit kept.
    expect(DOT_AREAS.filter((area) => !SEEN_AREAS.includes(area as never))).toEqual([
      'content/editor',
      'content/library',
      'agents',
      'audit',
    ]);
    // Today keeps its own visit, and its dot is the Actions entry's.
    expect(DOT_AREAS).not.toContain('today');
    const hrefs = dashboardNav.flatMap((group) =>
      group.items.flatMap((item) => [item.href, ...(item.children ?? []).map((c) => c.href)]),
    );
    for (const area of DOT_AREAS) expect(hrefs).toContain(DOT_AREA_HREFS[area]);
  });

  it('name a menu entry by its route, and the page shown by its address', () => {
    expect(dotAreaOfHref('/dashboard/prompts/tracked')).toBe('prompts/tracked');
    expect(dotAreaOfHref('/dashboard/prompts/topics')).toBeNull();
    expect(dotAreaOfPath('/dashboard/mentions')).toBe('mentions');
    // An action's own page is in Actions.
    expect(dotAreaOfPath('/dashboard/action-center/actions/abc')).toBe('action-center/actions');
    // Overview and Opportunities only at their own address.
    expect(dotAreaOfPath('/dashboard/insights')).toBe('insights');
    expect(dotAreaOfPath('/dashboard/insights/abc')).toBeNull();
    expect(dotAreaOfPath('/dashboard/content')).toBe('content');
    expect(dotAreaOfPath('/dashboard/content/library')).toBeNull();
    expect(dotAreaOfPath('/dashboard/audit')).toBeNull();
    expect(dotAreaOfHref('/dashboard/agents')).toBe('agents');
    // Actions' three views all count as opening it.
    expect(dotAreaOfHref('/dashboard/action-center/today')).toBe('action-center/actions');
    for (const view of ['today', 'playbook', 'actions'])
      expect(dotAreaOfPath(`/dashboard/action-center/${view}`)).toBe('action-center/actions');
    expect(dotAreaOfPath('/dashboard/action-center/signals')).toBeNull();
    expect(dotAreaOfPath('/dashboard/prompts-tracked')).toBeNull();
  });
});

describe('the dots, row by row', () => {
  it('lights Overview, Mentions, Citations and Tracked Prompts green after a nightly run', () => {
    const dots = menuDots(night(), manager, ALL);
    expect(dots.insights).toBe('green');
    expect(dots.mentions).toBe('green');
    expect(dots.citations).toBe('green');
    expect(dots['prompts/tracked']).toBe('green');
  });

  it('clears each when its page was opened after the run, and lights it before any visit', () => {
    const seen = { insights: AFTER, mentions: AFTER };
    const dots = menuDots(night({ navSeen: seen }), manager, ALL);
    expect(dots.insights).toBeUndefined();
    expect(dots.mentions).toBeUndefined();
    // Never opened: new.
    expect(dots.citations).toBe('green');
    expect(menuDots(night({ nightlyRunAt: null }), manager, ALL).insights).toBeUndefined();
  });

  it('lights Prompt Suggestions, Actions and Opportunities yellow for what is new since', () => {
    const dots = menuDots(night(), manager, ALL);
    expect(dots['prompts/suggestions']).toBe('yellow');
    expect(dots['action-center/actions']).toBe('yellow');
    expect(dots.content).toBe('yellow');
    const seen = Object.fromEntries(DOT_AREAS.map((area) => [area, AFTER]));
    const quiet = menuDots(night({ navSeen: seen }), manager, ALL);
    expect(quiet['prompts/suggestions']).toBeUndefined();
    expect(quiet['action-center/actions']).toBeUndefined();
    expect(quiet.content).toBeUndefined();
  });

  it('turns AI Referral Traffic yellow until connected, then green until opened', () => {
    expect(menuDots(night(), manager, ALL).traffic).toBe('yellow');
    // Opening the page doesn't clear yellow: connecting does.
    const opened = night({ navSeen: { traffic: AFTER } });
    expect(menuDots(opened, manager, ALL).traffic).toBe('yellow');
    const connected = night({ traffic: { connectedAt: RUN } });
    expect(menuDots(connected, manager, ALL).traffic).toBe('green');
    expect(
      menuDots({ ...connected, navSeen: { traffic: AFTER } }, manager, ALL).traffic,
    ).toBeUndefined();
    // Not read: no dot either way.
    expect(menuDots(night({ traffic: undefined }), manager, ALL).traffic).toBeUndefined();
  });

  it('turns Tracked Prompts yellow while prompts wait (plan full), over green', () => {
    const dots = menuDots(night({ waitingPrompts: 2 }), manager, ALL);
    expect(dots['prompts/tracked']).toBe('yellow');
    expect(menuDots(night({ waitingPrompts: 0 }), manager, ALL)['prompts/tracked']).toBe('green');
    // Not someone who can act: the green one stays.
    expect(menuDots(night({ waitingPrompts: 2 }), analyst, ALL)['prompts/tracked']).toBe('green');
  });

  it('compares nothing with visits that could not be read', () => {
    const dots = menuDots(night({ navSeen: null, waitingPrompts: 1 }), manager, ALL);
    expect(dots).toEqual({ 'prompts/tracked': 'yellow', traffic: 'yellow' });
    expect(menuDots(null, manager, ALL)).toEqual({});
  });
});

describe('who sees which', () => {
  const greens = {
    insights: 'green',
    mentions: 'green',
    citations: 'green',
    'prompts/tracked': 'green',
  };

  it('gives yellow to admins and managers only', () => {
    expect(menuDots(night(), analyst, ALL)).toEqual(greens);
  });

  it('gives the demo brand green dots only', () => {
    expect(menuDots(night(), { ...manager, demo: true }, ALL)).toEqual(greens);
  });

  it('gives green dots only once the plan or trial ended', () => {
    const ended = { ...manager, ended: true };
    expect(menuDots(night({ traffic: { connectedAt: RUN } }), ended, ALL)).toEqual({
      ...greens,
      traffic: 'green',
    });
  });

  it('lights nothing off the menu', () => {
    const onMenu = new Set<DotArea>(['insights', 'traffic']);
    expect(menuDots(night(), manager, onMenu)).toEqual({ insights: 'green', traffic: 'yellow' });
  });
});

describe('pages opened here before the next read', () => {
  it('clear their dots at once; a later visit from the server stands', () => {
    const state = night();
    const opened = withOpened(state, { insights: AFTER, 'action-center/actions': AFTER });
    const dots = menuDots(opened, manager, ALL);
    expect(dots.insights).toBeUndefined();
    expect(dots['action-center/actions']).toBeUndefined();
    expect(dots.mentions).toBe('green');
    const server = night({ navSeen: { insights: AFTER } });
    expect(withOpened(server, { insights: BEFORE })?.navSeen?.insights).toBe(AFTER);
    expect(withOpened(null, { insights: AFTER })).toBeNull();
    expect(withOpened(state, undefined)).toBe(state);
  });
});

describe('where a dot shows', () => {
  const nav = dashboardNav;
  const item = (href: string) =>
    nav.flatMap((group) => group.items).find((entry) => entry.href === href)!;

  it('puts the strongest of a submenu on its item, yellow over green', () => {
    expect(strongest([null, { area: 'insights', colour: 'green' }])).toEqual({
      area: 'insights',
      colour: 'green',
    });
    const dots = menuDots(night({ waitingPrompts: 0 }), manager, ALL);
    expect(itemDot(dots, item('/dashboard/prompts'))).toEqual({
      area: 'prompts/suggestions',
      colour: 'yellow',
    });
    expect(itemDot(dots, item('/dashboard/insights'))?.colour).toBe('green');
    expect(itemDot(dots, item('/dashboard/traffic'))?.colour).toBe('yellow');
    expect(itemDot(dots, item('/dashboard/audit'))).toBeNull();
    // The Action Center's icon: red beats yellow, yellow beats grey.
    const agents = (broken: boolean) =>
      menuDots(
        night({
          working: { agents: 'agentRunning' },
          ...(broken ? { broken: { agents: 'agentFailed' } } : {}),
        }),
        manager,
        ALL,
      );
    expect(itemDot(agents(false), item('/dashboard/action-center'))?.colour).toBe('yellow');
    expect(itemDot(agents(true), item('/dashboard/action-center'))).toEqual({
      area: 'agents',
      colour: 'red',
    });
    expect(itemDot(menuDots(night(), analyst, ALL), item('/dashboard/prompts'))?.colour).toBe(
      'green',
    );
  });

  it('puts the strongest of a group on its title', () => {
    const [, analytics, execution] = nav;
    // Execution's dots without the Action Center's, as More's were.
    const more = { items: execution.items.filter((i) => i.href !== '/dashboard/action-center') };
    const dots = menuDots(night(), manager, ALL);
    expect(groupDot(dots, analytics)?.colour).toBe('yellow');
    expect(groupDot(dots, more)).toEqual({ area: 'content', colour: 'yellow' });
    expect(groupDot(menuDots(night(), analyst, ALL), more)).toBeNull();
    // Execution's title carries the Action Center's too, first in it.
    expect(groupDot(dots, execution)).toEqual({ area: 'action-center/actions', colour: 'yellow' });
    expect(groupDot(menuDots(night(), analyst, ALL), execution)).toBeNull();
    // A folded group with only work going on shows grey; anything else wins.
    const working = menuDots(night({ working: { audit: 'auditRunning' } }), analyst, ALL);
    expect(groupDot(working, more)).toEqual({ area: 'audit', colour: 'grey' });
    expect(
      groupDot(menuDots(night({ working: { audit: 'auditRunning' } }), manager, ALL), more),
    ).toEqual({ area: 'content', colour: 'yellow' });
  });
});

describe('red and grey', () => {
  const broken = {
    traffic: 'searchConsole',
    audit: 'aiBotsBlocked',
    'content/library': 'publishFailed',
    agents: 'agentFailed',
  } as const;
  const working = {
    agents: 'agentRunning',
    'content/editor': 'writing',
    insights: 'trackingRunning',
    'prompts/tracked': 'trackingRunning',
    audit: 'auditRunning',
  } as const;
  const quiet = (over: Partial<MenuState> = {}) =>
    night({
      nightlyRunAt: null,
      newSuggestionAt: null,
      newActionAt: null,
      newOpportunityAt: null,
      traffic: undefined,
      ...over,
    });

  it('lights each red source on its entry, with its reason, until it is fixed', () => {
    const state = quiet({ broken });
    const dots = menuDots(state, manager, ALL);
    for (const area of BROKEN_AREAS) {
      expect(dots[area]).toBe('red');
      expect(dotReason(state, { area, colour: 'red' })).toBe(broken[area as keyof typeof broken]);
    }
    // Opening the page doesn't clear it.
    const opened = withOpened(state, { traffic: AFTER });
    expect(menuDots(opened, manager, ALL).traffic).toBe('red');
    expect(menuDots(quiet({ broken: {} }), manager, ALL)).toEqual({});
  });

  it('lights each grey source on its entry, with its reason, for everyone', () => {
    const state = quiet({ working });
    for (const viewer of [
      manager,
      analyst,
      { ...manager, demo: true },
      { ...analyst, ended: true },
    ]) {
      const dots = menuDots(state, viewer, ALL);
      for (const area of WORKING_AREAS) {
        expect(dots[area]).toBe('grey');
        expect(dotReason(state, { area, colour: 'grey' })).toBe(
          working[area as keyof typeof working],
        );
      }
    }
    expect(dotReason(state, { area: 'insights', colour: 'green' })).toBeNull();
  });

  it('gives red to admins and managers only, not on the demo brand, still once the plan ended', () => {
    const state = quiet({ broken });
    expect(menuDots(state, analyst, ALL)).toEqual({});
    expect(menuDots(state, { ...manager, demo: true }, ALL)).toEqual({});
    expect(menuDots(state, { ...manager, ended: true }, ALL).traffic).toBe('red');
    expect(menuDots(state, manager, new Set<DotArea>(['traffic']))).toEqual({ traffic: 'red' });
  });

  it('ranks red over yellow over green over grey, on one entry and on a shared spot', () => {
    // AI Referral Traffic not connected (yellow) and Google disconnected (red).
    expect(menuDots(night({ broken: { traffic: 'analytics' } }), manager, ALL).traffic).toBe('red');
    // The audit running (grey) and its last finding (red).
    expect(menuDots(quiet({ broken, working }), manager, ALL).audit).toBe('red');
    // Overview's new results (green) over today's run (grey).
    expect(
      menuDots(night({ working: { insights: 'trackingRunning' } }), manager, ALL).insights,
    ).toBe('green');
    expect(
      strongest([
        { area: 'audit', colour: 'grey' },
        { area: 'insights', colour: 'green' },
        { area: 'content', colour: 'yellow' },
        { area: 'agents', colour: 'red' },
      ]),
    ).toEqual({ area: 'agents', colour: 'red' });
    expect(strongest([{ area: 'audit', colour: 'grey' }, null])?.colour).toBe('grey');
  });

  it('lists what broke in menu order, for Today', () => {
    expect(brokenReasons(quiet({ broken }))).toEqual([
      'searchConsole',
      'aiBotsBlocked',
      'publishFailed',
      'agentFailed',
    ]);
    expect(brokenReasons(null)).toEqual([]);
  });

  it('draws red bigger, and grey pulsing but still for less motion', () => {
    expect(DOT_STYLE.red).toContain('size-3');
    expect(DOT_STYLE.green).toContain('size-2');
    expect(DOT_STYLE.grey).toContain('animate-menu-dot-pulse');
    expect(DOT_STYLE.grey).toContain('motion-reduce:animate-none');
    expect(DOT_STYLE.red).not.toContain('animate');
  });
});

describe('the menu’s areas', () => {
  const gates = (over: Partial<DotMenuGates> = {}): DotMenuGates => ({
    brandPrefs: { ecommerce: false },
    hiddenSections: new Set(),
    chatAgentic: true,
    ads: false,
    canUse: () => true,
    isCloud: true,
    ...over,
  });

  it('are every area on a full menu', () => {
    expect([...dotAreasOnMenu(dashboardNav, gates())].sort()).toEqual([...DOT_AREAS].sort());
  });

  it('leave out sections off the person’s menu', () => {
    const areas = dotAreasOnMenu(
      dashboardNav,
      gates({ hiddenSections: new Set(['mentions', 'content', 'traffic']) }),
    );
    expect(areas.has('mentions')).toBe(false);
    expect(areas.has('content')).toBe(false);
    expect(areas.has('traffic')).toBe(false);
    expect(areas.has('insights')).toBe(true);
  });

  it('leave out items the plan locks, on the cloud only', () => {
    const starter = (feature: Feature) =>
      feature !== 'advanced_analytics' && feature !== 'basic_insights';
    const locked = dotAreasOnMenu(dashboardNav, gates({ canUse: starter }));
    expect(locked.has('traffic')).toBe(false);
    expect(locked.has('insights')).toBe(false);
    expect(locked.has('mentions')).toBe(false);
    expect(locked.has('prompts/tracked')).toBe(true);
    const selfHosted = dotAreasOnMenu(dashboardNav, gates({ canUse: starter, isCloud: false }));
    expect(selfHosted.has('traffic')).toBe(true);
  });

  it('are read only where a dot can show for the person', () => {
    expect(areasToRead(ALL, manager)).toEqual(DOT_AREAS);
    expect(areasToRead(ALL, analyst)).toEqual([
      'insights',
      'mentions',
      'citations',
      'prompts/tracked',
      'traffic',
      'content/editor',
      'agents',
      'audit',
    ]);
    // The Library is only ever red: not read on the demo brand.
    expect(areasToRead(ALL, { ...manager, demo: true })).not.toContain('content/library');
    expect(areasToRead(ALL, { ...manager, ended: true })).toContain('content/library');
    expect(areasToRead(new Set<DotArea>(['content', 'insights']), manager)).toEqual([
      'insights',
      'content',
    ]);
  });
});

/**
 * Grey for a tracking run: its prompts were sent and the answers are on the
 * way. It looks and reads apart from grey's other work.
 */
describe('waiting for answers', () => {
  it('is grey for a tracking run alone', () => {
    expect(isWaitingDot({ colour: 'grey', reason: 'trackingRunning' })).toBe(true);
    expect(isWaitingDot({ colour: 'grey', reason: 'writing' })).toBe(false);
    expect(isWaitingDot({ colour: 'grey', reason: 'agentRunning' })).toBe(false);
    expect(isWaitingDot({ colour: 'grey' })).toBe(false);
    expect(isWaitingDot({ colour: 'green', reason: 'trackingRunning' })).toBe(false);
  });

  it('is a pulsing ring, still for less motion, not grey’s filled dot', () => {
    expect(WAITING_STYLE).toContain('border-2');
    expect(WAITING_STYLE).toContain('bg-transparent');
    expect(WAITING_STYLE).toContain('motion-reduce:animate-none');
    expect(WAITING_STYLE).not.toBe(DOT_STYLE.grey);
  });
});
