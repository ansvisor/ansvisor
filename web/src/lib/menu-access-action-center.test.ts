import { describe, expect, it } from 'vitest';
import { dashboardNav } from '@/config/dashboard';
import { visibleNavChildren } from '@/lib/dashboard-navigation';
import {
  ALWAYS_ON_SECTION,
  CHAT_AGENTIC_SECTIONS,
  MENU_SECTIONS,
  WORK_AREAS,
  hiddenMenuSections,
  menuOfProfile,
  menuSectionEntries,
  menuSectionsFor,
} from './menu-access';

/**
 * Menu access with the menu of 2026-11-11, analytics before execution since
 * 2026-11-17: the same sections by the same names, so menus saved for roles,
 * people and work areas keep working with no data change; Agent Center's
 * section, `agents`, is Action Center › Agents there, and the Action Center
 * (Today, Actions, Signals, History) stays on every menu, first in Execution.
 */

const actionCenter = dashboardNav
  .flatMap((group) => group.items)
  .find((item) => item.href === '/dashboard/action-center')!;
const tabsShown = (hidden: Iterable<string>) =>
  visibleNavChildren(actionCenter, new Set(hidden), {
    brandPrefs: { ecommerce: false },
    canUse: () => true,
    chatAgentic: true,
  }).map((tab) => tab.title);

describe('the menu’s sections', () => {
  it('are the menu’s sections, none renamed, in its order', () => {
    expect(MENU_SECTIONS).toEqual([
      'agent',
      'insights',
      // Lost this week, a section of its own under Overview's address (2026-12-09).
      'insights-lost',
      'mentions',
      'citations',
      'shopping',
      'prompts',
      'competitors',
      'traffic',
      'ads',
      'action-center',
      'agents',
      'content',
      'audit',
      'reports',
      // The foot of the menu: Connect AI apps (MCP), a section since 2026-11-30.
      'connect-ai-apps',
    ]);
  });

  it('name Agents’ section agents, under the Action Center', () => {
    const entries = menuSectionEntries(dashboardNav.flatMap((group) => group.items));
    expect(entries.find((entry) => entry.section === 'agents')?.title).toBe(
      'Agents · in Action Center',
    );
    expect(entries.map((entry) => entry.section).indexOf('agents')).toBe(
      entries.map((entry) => entry.section).indexOf('action-center') + 1,
    );
  });

  it('have Agents only with the new Chat on', () => {
    expect(CHAT_AGENTIC_SECTIONS).toEqual(['agents']);
    expect(menuSectionsFor(false, false)).not.toContain('agents');
    expect(menuSectionsFor(true, false)).toContain('agents');
    expect(menuSectionsFor(true, false).indexOf('agents')).toBe(
      menuSectionsFor(true, false).indexOf('action-center') + 1,
    );
    // Ads only with Ads on, last of Analytics.
    expect(menuSectionsFor(true, false)).not.toContain('ads');
    expect(menuSectionsFor(true, true).indexOf('ads')).toBe(
      menuSectionsFor(true, true).indexOf('traffic') + 1,
    );
    expect(menuSectionsFor(true, true)).toEqual(MENU_SECTIONS);
  });
});

describe('menus saved before', () => {
  it('hide Agents in the Action Center where a role hid Agent Center', () => {
    const hidden = hiddenMenuSections(
      { role: 'analyst', roleHidden: ['agents'], shown: [], hidden: [], workAreas: [] },
      menuSectionsFor(true, false),
    );
    expect([...hidden]).toEqual(['agents']);
    expect(tabsShown(hidden)).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'History']);
  });

  it('hide it for a person who hid it, and show it for one shown it over their role', () => {
    const profile = {
      role: 'analyst' as const,
      work_areas: null,
      work_areas_asked_at: '2026-11-01T00:00:00Z',
      menu_shown: [],
      menu_hidden: ['agents'],
      can_manage_menus: false,
    };
    const sections = menuSectionsFor(true, false);
    expect(menuOfProfile(profile, [], sections).hidden).toEqual(['agents']);
    expect(
      menuOfProfile({ ...profile, menu_hidden: [], menu_shown: ['agents'] }, ['agents'], sections)
        .hidden,
    ).toEqual([]);
  });

  it('never take the Action Center, its tabs with it, off a menu', () => {
    const hidden = hiddenMenuSections(
      {
        role: 'analyst',
        roleHidden: [ALWAYS_ON_SECTION, 'agents', 'content'],
        shown: [],
        hidden: [ALWAYS_ON_SECTION],
        workAreas: ['developers'],
      },
      menuSectionsFor(true, false),
    );
    expect(hidden.has(ALWAYS_ON_SECTION)).toBe(false);
    expect(tabsShown(hidden)).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'History']);
  });

  it('keep the work areas as they are: each still names agents', () => {
    for (const area of WORK_AREAS) {
      expect(area.sections).toContain('agents');
      expect(area.sections).toContain(ALWAYS_ON_SECTION);
    }
  });
});
