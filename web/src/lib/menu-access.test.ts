import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ShoppingBag } from 'lucide-react';
import { dashboardNav } from '@/config/dashboard';
import {
  ADS_SECTIONS,
  ALWAYS_ON_SECTION,
  CHAT_AGENTIC_SECTIONS,
  CONNECT_AI_APPS_SECTION,
  MENU_SECTIONS,
  MENU_SECTION_ENTRIES,
  WORK_AREAS,
  WORK_AREAS_RESET_AT,
  WORK_AREA_IDS,
  cleanMenuSections,
  hiddenMenuSections,
  hiddenWithWorkAreas,
  isWorkAreaSection,
  menuOfProfile,
  menuSectionEntries,
  menuSectionOf,
  menuSectionsFor,
  readRoleHidden,
  showsConnectAiApps,
  workAreaSections,
  workAreasOf,
  type MenuAccess,
} from './menu-access';

/** Work areas picked in Settings after everyone went back to Everything. */
const PICKED_AT = '2026-11-12T09:00:00Z';
/** Work areas saved before it: the old "What do you work on?" answer. */
const OLD_ANSWER_AT = '2026-10-29T09:00:00Z';

const analyst: MenuAccess = {
  role: 'analyst',
  roleHidden: [],
  shown: [],
  hidden: [],
  workAreas: [],
};

const hidden = (access: Partial<MenuAccess>) => [...hiddenMenuSections({ ...analyst, ...access })];

describe('menuSectionOf', () => {
  it('names a route by its first part under /dashboard', () => {
    expect(menuSectionOf('/dashboard/content/plan')).toBe('content');
    expect(menuSectionOf('/dashboard/agent')).toBe('agent');
    expect(menuSectionOf('/dashboard/agents/a1/edit')).toBe('agents');
    expect(menuSectionOf('/dashboard')).toBeNull();
    expect(menuSectionOf('/pricing')).toBeNull();
  });

  it('names a tab at its own query by its page (Site Audit’s ?tab=pages)', () => {
    expect(menuSectionOf('/dashboard/audit?tab=pages')).toBe('audit');
  });

  // Lost this week, though under Overview's address, is a section of its own
  // (owner, 2026-12-09).
  it('names Lost this week insights-lost, apart from Overview', () => {
    expect(menuSectionOf('/dashboard/insights/lost')).toBe('insights-lost');
    expect(menuSectionOf('/dashboard/insights')).toBe('insights');
    expect(menuSectionOf('/dashboard/insights/r1')).toBe('insights');
    expect(menuSectionOf('/dashboard/insights/lostx')).toBe('insights');
  });
});

describe('MENU_SECTIONS', () => {
  // Chat first, then Analytics with Visibility first (owner, 2026-12-06); Ads (ADS-01) closes
  // Analytics, after AI Referral Traffic. Then Execution: the Action Center
  // and its Agents first (the owner's mockup, 2026-11-17).
  it('lists the left menu, Chat, Analytics, then Execution with the Action Center and Agents first', () => {
    expect(MENU_SECTIONS.slice(0, 2)).toEqual(['agent', 'insights']);
    expect(MENU_SECTIONS.indexOf('ads')).toBe(MENU_SECTIONS.indexOf('traffic') + 1);
    expect(MENU_SECTIONS.slice(MENU_SECTIONS.indexOf('ads') + 1)).toEqual([
      ALWAYS_ON_SECTION,
      'agents',
      'content',
      'audit',
      'reports',
      // The foot of the menu: the Connect AI apps (MCP) button.
      CONNECT_AI_APPS_SECTION,
    ]);
    expect(MENU_SECTIONS).toEqual(
      expect.arrayContaining(['agent', 'content', 'audit', 'insights', 'shopping', 'reports']),
    );
  });

  // Brand Visibility gathered Mentions, Citations and Product Visibility as
  // its tabs; each keeps its section, so menus set before (and the work areas
  // naming them) stand.
  it('keeps Lost this week, Mentions, Citations and Product Visibility as sections of their own, right after Brand Visibility', () => {
    const at = MENU_SECTIONS.indexOf('insights');
    expect(MENU_SECTIONS.slice(at, at + 6)).toEqual([
      'insights',
      'insights-lost',
      'mentions',
      'citations',
      'shopping',
      'prompts',
    ]);
    expect(cleanMenuSections(['citations', 'mentions'])).toEqual(['mentions', 'citations']);
    // Product Visibility keeps its name and icon where the sections are listed,
    // though the menu calls it Products.
    expect(
      menuSectionEntries(dashboardNav.flatMap((group) => group.items)).find(
        (entry) => entry.section === 'shopping',
      ),
    ).toEqual({
      section: 'shopping',
      title: 'Product Visibility',
      icon: ShoppingBag,
      // A tab of Visibility, named Products there.
      tab: { of: 'Visibility', title: 'Products' },
    });
    expect(hidden({ roleHidden: ['mentions'] })).toEqual(['mentions']);
  });

  it('lists Lost this week as a tab of Visibility that a role or a person hides apart from Overview', () => {
    expect(MENU_SECTION_ENTRIES.find((entry) => entry.section === 'insights-lost')).toMatchObject({
      title: 'Lost this week',
      tab: { of: 'Visibility', title: 'Lost this week' },
    });
    expect(cleanMenuSections(['insights-lost', 'insights'])).toEqual(['insights', 'insights-lost']);
    // A role that had Overview off keeps Lost this week until it is ticked off too.
    expect(hidden({ roleHidden: ['insights'] })).toEqual(['insights']);
    expect(hidden({ roleHidden: ['insights-lost'] })).toEqual(['insights-lost']);
    expect(hidden({ roleHidden: ['insights', 'insights-lost'], shown: ['insights-lost'] })).toEqual(
      ['insights'],
    );
  });

  it('puts Lost this week in every work area that has Overview, right after it', () => {
    for (const area of WORK_AREAS) {
      const sections = area.sections as readonly string[];
      const at = sections.indexOf('insights');
      if (at === -1) expect(sections).not.toContain('insights-lost');
      else expect(sections[at + 1]).toBe('insights-lost');
    }
    expect(hidden({ workAreas: ['brand'] })).not.toContain('insights-lost');
    expect(hidden({ workAreas: ['aeo'] })).toContain('insights-lost');
  });

  it('lists Competitors right after Prompts, so roles and people can hide it', () => {
    expect(MENU_SECTIONS.indexOf('prompts')).toBe(MENU_SECTIONS.indexOf('shopping') + 1);
    expect(MENU_SECTIONS.indexOf('competitors')).toBe(MENU_SECTIONS.indexOf('prompts') + 1);
    expect(MENU_SECTIONS.indexOf('traffic')).toBe(MENU_SECTIONS.indexOf('competitors') + 1);
    expect(cleanMenuSections(['competitors'])).toEqual(['competitors']);
    expect(hidden({ roleHidden: ['competitors'] })).toEqual(['competitors']);
  });

  it('keeps Competitors for the areas that compare the brand with others', () => {
    const withCompetitors = WORK_AREAS.filter((area) =>
      (area.sections as readonly string[]).includes('competitors'),
    ).map((area) => area.id);
    expect(withCompetitors).toEqual(['leaders', 'brand', 'growth', 'bizdev', 'analytics']);
    expect(hidden({ workAreas: ['brand'] })).not.toContain('competitors');
    expect(hidden({ workAreas: ['content'] })).toContain('competitors');
  });

  it('knows every section a work area names', () => {
    for (const area of WORK_AREAS) {
      for (const section of area.sections) expect(MENU_SECTIONS).toContain(section);
    }
  });
});

// Connect AI apps (MCP), the button at the foot of the menu: a section a role
// or a person can have off their menu, saved by its name like any other.
// Off, only the button goes; MCP itself is no menu's to hide.
describe('Connect AI apps', () => {
  it('is the last section, with its own line where the sections are listed', () => {
    expect(MENU_SECTIONS.at(-1)).toBe(CONNECT_AI_APPS_SECTION);
    expect(MENU_SECTION_ENTRIES.at(-1)).toMatchObject({
      section: 'connect-ai-apps',
      title: 'Connect AI apps (MCP)',
    });
    expect(MENU_SECTION_ENTRIES.map((entry) => entry.section)).toEqual(MENU_SECTIONS);
    // Every workspace has it, Chat and Ads on or off.
    for (const chat of [false, true]) {
      for (const ads of [false, true]) {
        expect(menuSectionsFor(chat, ads)).toContain(CONNECT_AI_APPS_SECTION);
      }
    }
  });

  it('is saved and hidden like any section, by roles and by people', () => {
    expect(cleanMenuSections(['connect-ai-apps', 'content'])).toEqual([
      'content',
      'connect-ai-apps',
    ]);
    expect(hidden({ roleHidden: ['connect-ai-apps'] })).toEqual(['connect-ai-apps']);
    expect(hidden({ roleHidden: ['connect-ai-apps'], shown: ['connect-ai-apps'] })).toEqual([]);
    expect(hidden({ hidden: ['connect-ai-apps'] })).toEqual(['connect-ai-apps']);
    // Nobody takes it off an admin's menu.
    expect(hidden({ role: 'admin', roleHidden: ['connect-ai-apps'] })).toEqual([]);
  });

  it('is in no work area, so picking work areas never takes it off', () => {
    expect(isWorkAreaSection(CONNECT_AI_APPS_SECTION)).toBe(false);
    for (const area of WORK_AREAS) {
      expect(hidden({ workAreas: [area.id] })).not.toContain(CONNECT_AI_APPS_SECTION);
    }
    expect(isWorkAreaSection('content')).toBe(true);
  });

  it('shows the button unless the menu leaves its section out', () => {
    expect(showsConnectAiApps(new Set())).toBe(true);
    expect(showsConnectAiApps(new Set(['content']))).toBe(true);
    expect(showsConnectAiApps(new Set(['connect-ai-apps']))).toBe(false);
  });
});

describe('hiddenMenuSections', () => {
  it('shows everything when nothing is hidden', () => {
    expect(hidden({})).toEqual([]);
  });

  it('leaves out what the role hides', () => {
    expect(hidden({ roleHidden: ['content', 'audit'] })).toEqual(['content', 'audit']);
  });

  it('shows a section for a person although the role hides it, and hides one it shows', () => {
    expect(
      hidden({ roleHidden: ['content', 'audit'], shown: ['audit'], hidden: ['reports'] }),
    ).toEqual(['content', 'reports']);
  });

  it('narrows the menu to the work areas', () => {
    expect(hidden({ workAreas: ['brand'] }).sort()).toEqual(
      ['ads', 'audit', 'content', 'prompts', 'shopping', 'traffic'].sort(),
    );
  });

  it('keeps a section shown for the person to their work areas', () => {
    expect(hidden({ workAreas: ['brand'], shown: ['content'] })).toContain('content');
  });

  it('ignores work areas it does not know', () => {
    expect(hidden({ workAreas: ['retired-area'] })).toEqual([]);
  });

  it('keeps a section no work area names', () => {
    const sections = [...MENU_SECTIONS, 'new-section'];
    expect([...hiddenMenuSections({ ...analyst, workAreas: ['brand'] }, sections)]).not.toContain(
      'new-section',
    );
  });

  it('never hides Action Center', () => {
    expect(
      hidden({
        roleHidden: [ALWAYS_ON_SECTION],
        hidden: [ALWAYS_ON_SECTION],
        workAreas: ['brand'],
      }),
    ).not.toContain(ALWAYS_ON_SECTION);
  });

  it('takes nothing off an admin’s menu but their own work areas', () => {
    expect(hidden({ role: 'admin', roleHidden: ['content'], hidden: ['reports'] })).toEqual([]);
    expect(
      hidden({ role: 'admin', roleHidden: ['mentions'], workAreas: ['brand'] }).sort(),
    ).toEqual(['ads', 'audit', 'content', 'prompts', 'shopping', 'traffic'].sort());
  });
});

// Agent Center (/dashboard/agents), right under Chat and only with the new
// Chat on: the same rule as Chat for roles, and in every work area: right
// after Chat where Chat is, else right after Action Center.
describe('Agent Center', () => {
  const chatOff = menuSectionsFor(false);

  it('is the one section only the new Chat has', () => {
    expect(CHAT_AGENTIC_SECTIONS).toEqual(['agents']);
    expect(menuSectionsFor(true, true)).toEqual(MENU_SECTIONS);
    expect(menuSectionsFor(false, true)).toEqual(
      MENU_SECTIONS.filter((section) => section !== 'agents'),
    );
  });

  it('is in the work areas Chat is in, right after it', () => {
    for (const area of WORK_AREAS) {
      const sections = area.sections as readonly string[];
      const chat = sections.indexOf('agent');
      if (chat >= 0) expect(sections.indexOf('agents'), area.id).toBe(chat + 1);
    }
    expect(hidden({ workAreas: ['content'] })).not.toContain('agents');
  });

  it('is in AEO/GEO & Audit, Developers and Analytics without Chat, after Action Center', () => {
    const alone = WORK_AREAS.filter((area) => {
      const sections = area.sections as readonly string[];
      return sections.includes('agents') && !sections.includes('agent');
    });
    expect(alone.map((area) => area.id)).toEqual(['aeo', 'developers', 'analytics']);
    for (const area of alone)
      expect(area.sections.slice(0, 2)).toEqual([ALWAYS_ON_SECTION, 'agents']);
    for (const workAreas of [['aeo'], ['developers'], ['analytics']]) {
      expect(hidden({ workAreas })).toContain('agent');
      expect(hidden({ workAreas })).not.toContain('agents');
    }
    // So every work area keeps it.
    expect(
      WORK_AREAS.every((area) => (area.sections as readonly string[]).includes('agents')),
    ).toBe(true);
  });

  it('is on every role’s menu until someone hides it, as Chat is', () => {
    expect(hidden({ role: 'agency_partner' })).toEqual([]);
    expect(hidden({ roleHidden: ['agents'] })).toEqual(['agents']);
    expect(cleanMenuSections(['agents', 'agent'])).toEqual(['agent', 'agents']);
  });

  it('is off every count and list while the new Chat is off', () => {
    expect([
      ...hiddenMenuSections({ ...analyst, workAreas: ['analytics'] }, chatOff),
    ]).not.toContain('agents');
    expect(hiddenWithWorkAreas(['agents'], ['analytics'], chatOff)).not.toContain('agents');
    const profile = {
      role: 'analyst' as const,
      work_areas: [],
      work_areas_asked_at: null,
      menu_shown: [],
      menu_hidden: ['agents'],
      can_manage_menus: null,
    };
    expect(menuOfProfile(profile, [], chatOff).hidden).toEqual([]);
    expect(menuOfProfile(profile, [], menuSectionsFor(true)).hidden).toEqual(['agents']);
  });
});

// Ads (ADS-01), in development behind ADS_ENABLED: a section of its own
// while it is on, which roles, people and work areas hide as they hide any
// other; off, it is on no menu and in no count or list.
describe('Ads', () => {
  const adsOff = menuSectionsFor(true);
  const adsOn = menuSectionsFor(true, true);
  const profile = {
    role: 'analyst' as const,
    work_areas: [],
    work_areas_asked_at: PICKED_AT,
    menu_shown: [],
    menu_hidden: [],
    can_manage_menus: null,
  };

  it('is the one section only Ads has, off unless asked for', () => {
    expect(ADS_SECTIONS).toEqual(['ads']);
    expect(adsOff).toEqual(MENU_SECTIONS.filter((section) => section !== 'ads'));
    expect(menuSectionsFor(false)).not.toContain('ads');
    expect(adsOn).toEqual(MENU_SECTIONS);
    expect(menuSectionsFor(false, true)).toContain('ads');
  });

  it('is on every role’s menu while it is on, until a role or a person hides it', () => {
    expect(menuOfProfile(profile, [], adsOn).hidden).toEqual([]);
    expect(menuOfProfile(profile, ['ads'], adsOn).hidden).toEqual(['ads']);
    expect(menuOfProfile({ ...profile, menu_hidden: ['ads'] }, [], adsOn).hidden).toEqual(['ads']);
    // Shown for the person although the role hides it.
    expect(menuOfProfile({ ...profile, menu_shown: ['ads'] }, ['ads'], adsOn).hidden).toEqual([]);
    expect(cleanMenuSections(['reports', 'ads', 'traffic'])).toEqual(['traffic', 'ads', 'reports']);
  });

  it('is for Founders & leaders, Growth and Analytics, right after AI Referral Traffic', () => {
    const withAds = WORK_AREAS.filter((area) =>
      (area.sections as readonly string[]).includes('ads'),
    );
    expect(withAds.map((area) => area.id)).toEqual(['leaders', 'growth', 'analytics']);
    for (const area of withAds) {
      const sections = area.sections as readonly string[];
      expect(sections.indexOf('ads'), area.id).toBe(sections.indexOf('traffic') + 1);
    }
    const byAreas = (work_areas: string[]) =>
      menuOfProfile({ ...profile, work_areas }, [], adsOn).hidden;
    expect(byAreas(['growth'])).not.toContain('ads');
    expect(byAreas(['content'])).toContain('ads');
    expect(byAreas(['content', 'analytics'])).not.toContain('ads');
  });

  it('is off every count and list while it is off', () => {
    expect(menuOfProfile(profile, ['ads'], adsOff).hidden).toEqual([]);
    expect(menuOfProfile({ ...profile, work_areas: ['content'] }, [], adsOff).hidden).not.toContain(
      'ads',
    );
    expect(hiddenWithWorkAreas(['ads'], ['content'], adsOff)).not.toContain('ads');
    expect(hiddenWithWorkAreas([], ['content'], adsOn)).toContain('ads');
  });
});

describe('workAreasOf', () => {
  it('counts known work areas saved since the reset, none before it or never saved', () => {
    expect(OLD_ANSWER_AT < WORK_AREAS_RESET_AT && WORK_AREAS_RESET_AT < PICKED_AT).toBe(true);
    const saved = (work_areas_asked_at: string | null) =>
      workAreasOf({ work_areas: ['brand', 'retired', 'content'], work_areas_asked_at });
    expect(saved(PICKED_AT)).toEqual(['brand', 'content']);
    expect(saved(WORK_AREAS_RESET_AT)).toEqual(['brand', 'content']);
    expect(saved(OLD_ANSWER_AT)).toEqual([]);
    expect(saved(null)).toEqual([]);
    expect(saved('not a date')).toEqual([]);
    expect(workAreasOf(null)).toEqual([]);
  });
});

describe('workAreaSections', () => {
  it('joins the areas’ sections', () => {
    const sections = workAreaSections(['developers', 'brand']);
    expect(sections?.has('audit')).toBe(true);
    expect(sections?.has('mentions')).toBe(true);
    expect(sections?.has('shopping')).toBe(false);
  });

  it('is null for no known area', () => {
    expect(workAreaSections([])).toBeNull();
  });
});

describe('hiddenWithWorkAreas', () => {
  it('keeps what the admin takes off and narrows the rest to the areas', () => {
    expect(hiddenWithWorkAreas(['mentions'], ['brand'])).toEqual([
      'mentions',
      'shopping',
      'prompts',
      'traffic',
      'ads',
      'content',
      'audit',
    ]);
    expect(hiddenWithWorkAreas(['mentions'], [])).toEqual(['mentions']);
  });
});

describe('menuOfProfile', () => {
  const profile = {
    role: 'manager' as const,
    work_areas: ['brand', 'retired'],
    work_areas_asked_at: PICKED_AT,
    menu_shown: ['prompts'],
    menu_hidden: [],
    can_manage_menus: true,
  };

  it('builds the menu from the profile and the role’s row', () => {
    expect(menuOfProfile(profile, ['citations'])).toEqual({
      hidden: ['citations', 'shopping', 'prompts', 'traffic', 'ads', 'content', 'audit'],
      hiddenByAdmin: ['citations'],
      workAreas: ['brand'],
      canManageMenus: true,
    });
  });

  it('starts on Everything: someone new, invited or exploring the demo, with no work areas picked', () => {
    const fresh = {
      ...profile,
      role: 'analyst' as const,
      work_areas: [],
      work_areas_asked_at: null,
      menu_shown: [],
    };
    for (const sections of [MENU_SECTIONS, menuSectionsFor(true), menuSectionsFor(false)]) {
      expect(menuOfProfile(fresh, [], sections)).toMatchObject({ hidden: [], workAreas: [] });
    }
  });

  it('shows everything to someone whose work areas were saved before the reset, roles still hiding theirs', () => {
    const answered = { ...profile, work_areas_asked_at: OLD_ANSWER_AT };
    expect(menuOfProfile(answered, [])).toMatchObject({ hidden: [], workAreas: [] });
    // Menu access (admins' choice) isn't reset.
    expect(menuOfProfile(answered, ['citations'])).toMatchObject({
      hidden: ['citations'],
      hiddenByAdmin: ['citations'],
    });
    expect(
      menuOfProfile({ ...answered, role: 'analyst', menu_shown: [], menu_hidden: ['reports'] }, [
        'citations',
      ]).hidden,
    ).toEqual(['citations', 'reports']);
  });

  it('narrows the menu again once work areas are picked in Settings after the reset', () => {
    const repicked = { ...profile, work_areas_asked_at: PICKED_AT };
    expect(menuOfProfile(repicked, []).hidden).toEqual([
      'shopping',
      'prompts',
      'traffic',
      'ads',
      'content',
      'audit',
    ]);
  });

  it('lets only managers and admins change menus', () => {
    expect(menuOfProfile({ ...profile, role: 'analyst' }, []).canManageMenus).toBe(false);
    expect(
      menuOfProfile({ ...profile, role: 'admin', can_manage_menus: false }, []).canManageMenus,
    ).toBe(true);
  });
});

describe('readRoleHidden', () => {
  function client(answer: { data: unknown; error: unknown }) {
    const from = vi.fn(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => answer,
      };
      return chain;
    });
    return { from };
  }

  it('reads the role’s row', async () => {
    const supabase = client({ data: { hidden_sections: ['content'] }, error: null });
    expect(await readRoleHidden(supabase as never, 'org', 'analyst')).toEqual(['content']);
    expect(supabase.from).toHaveBeenCalledWith('organization_menu_roles');
  });

  it('reads nothing for admins', async () => {
    const supabase = client({ data: null, error: null });
    expect(await readRoleHidden(supabase as never, 'org', 'admin')).toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('shows the whole menu, and logs, when the row can’t be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase = client({ data: null, error: { message: 'down' } });
    expect(await readRoleHidden(supabase as never, 'org', 'manager')).toEqual([]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('cleanMenuSections', () => {
  it('keeps known sections once, in the menu’s order, without Action Center', () => {
    expect(cleanMenuSections(['reports', 'nope', 'content', 'reports', ALWAYS_ON_SECTION])).toEqual(
      ['content', 'reports'],
    );
  });
});

describe('the database (00374)', () => {
  const migration = (name: string) =>
    readFileSync(join(__dirname, `../../../supabase/migrations/${name}.sql`), 'utf8');
  const sql = migration('00374_menu_access');
  const triggerName = (text: string, fn: string) =>
    text.match(
      new RegExp(`create trigger (\\w+)\\s+before update[^;]*?function public\\.${fn}`),
    )?.[1];

  it('accepts exactly the work areas the app knows', () => {
    const check = sql.match(/work_areas <@ array\[([^\]]*)\]/)?.[1] ?? '';
    expect([...check.matchAll(/'([a-z]+)'/g)].map((m) => m[1])).toEqual(WORK_AREA_IDS);
  });

  it('clears menu access when the person moves organization, the right to change menus on a new role', () => {
    const body = sql.match(
      /function public\.reset_profile_menu_access\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/,
    )?.[1];
    const flat = body?.replace(/\s+/g, ' ');
    // A new organization or role clears the right to change menus…
    expect(flat).toContain(
      '(new.organization_id is distinct from old.organization_id or new.role is distinct from old.role) and new.can_manage_menus is not distinct from old.can_manage_menus then new.can_manage_menus := false;',
    );
    // …and a new organization the person's exceptions, unless the same
    // update sets them.
    expect(flat).toContain(
      "if new.organization_id is distinct from old.organization_id then if new.menu_shown is not distinct from old.menu_shown then new.menu_shown := '{}'; end if; if new.menu_hidden is not distinct from old.menu_hidden then new.menu_hidden := '{}'; end if;",
    );
    // Before-update triggers run in name order: the guard sees what the
    // person asked for, then the reset clears.
    expect(sql).toMatch(
      /create trigger profiles_reset_menu_access\s+before update of organization_id, role on public\.profiles/,
    );
    const guard = triggerName(
      migration('00228_profiles_server_columns'),
      'guard_profile_server_columns',
    );
    const reset = triggerName(sql, 'reset_profile_menu_access');
    expect(guard).toBeTruthy();
    expect(reset).toBeTruthy();
    expect(guard! < reset!).toBe(true);
  });
});
