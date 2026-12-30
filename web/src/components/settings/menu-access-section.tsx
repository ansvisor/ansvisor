'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Lock, Plug } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { dashboardNav } from '@/config/dashboard';
import {
  getDashboardNavGroupLabel,
  getDashboardNavLabel,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import {
  ALWAYS_ON_SECTION,
  CONNECT_AI_APPS_ENTRY,
  MENU_SECTIONS,
  SIMULATION_SECTIONS,
  WORK_AREAS,
  hiddenMenuSections,
  isWorkAreaSection,
  menuSectionEntries,
  showsConnectAiApps,
  workAreaSections,
  type MenuSectionEntry,
} from '@/lib/menu-access';
import { isEcommerceBrand } from '@/lib/brand-visibility';
import {
  getMenuAccessSettings,
  setRoleMenu,
  type MenuAccessSettings,
  type MenuRole,
} from '@/lib/actions/menu-access';
import { useCanManageMenus, useMenuSections } from '@/components/providers/menu-access-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsEnabled } from '@/components/providers/ads-provider';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useBrandStore } from '@/stores/use-brand-store';
import { MenuManagersCard, MenuPeopleCard } from '@/components/settings/menu-access-people';
import { InfoTip } from '@/components/settings/info-tip';
import { ROLE_CHECKBOX, RoleDot } from '@/components/settings/role-dot';
import { cn } from '@/lib/utils';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';

const MENU_ROLES: MenuRole[] = ['manager', 'analyst', 'agency_partner'];

/** A group of the role table: the menu's own (Chat, Analytics, Execution), then its foot. */
interface SectionGroup {
  /** The menu group's title; none for Chat, first and in no group. */
  title?: string;
  /** The foot of the menu: Connect AI apps. */
  foot?: boolean;
  items: MenuSectionEntry[];
}

/**
 * The menu's sections, by its groups, as the role table lists them: each
 * area, then the tabs of it that are sections of their own (Visibility's
 * Mentions, Citations and Products; the Action Center's Agents), and last
 * the foot of the menu, Connect AI apps.
 */
const GROUPS: SectionGroup[] = [
  ...dashboardNav.map((group) => ({
    title: group.title,
    items: menuSectionEntries(group.items),
  })),
  { foot: true, items: [CONNECT_AI_APPS_ENTRY] },
];

/**
 * What a ready-made set hides: every section a work area could name that the
 * set doesn't; none for Everything. Sections no set names (Connect AI apps)
 * aren't the set's to decide.
 */
export function hiddenForSet(set: string): string[] {
  const sections = set === 'all' ? null : workAreaSections([set]);
  if (!sections) return [];
  return MENU_SECTIONS.filter(
    (section) =>
      section !== ALWAYS_ON_SECTION && isWorkAreaSection(section) && !sections.has(section),
  );
}

/**
 * A role's menu filled from a ready-made set: the set decides the work
 * areas' sections, and the others keep the role's tick (Connect AI apps).
 */
export function roleHiddenForSet(set: string, current: readonly string[]): string[] {
  const bySet = hiddenForSet(set);
  return MENU_SECTIONS.filter(
    (section) =>
      bySet.includes(section) || (!isWorkAreaSection(section) && current.includes(section)),
  );
}

/** Menu access's views (the redesign), each a tab; the address keeps the one shown. */
const MENU_VIEWS = ['roles', 'people', 'who'] as const;
type MenuView = (typeof MENU_VIEWS)[number];
const VIEW_PARAM = 'view';

function linkedView(): MenuView {
  if (typeof window === 'undefined') return 'roles';
  const view = new URLSearchParams(window.location.search).get(VIEW_PARAM);
  return MENU_VIEWS.includes(view as MenuView) ? (view as MenuView) : 'roles';
}

/**
 * Settings › Menu access (00374): which left-menu sections each role sees.
 * Admins, and managers an admin lets, change it; each change saves at once.
 * Hide only: the pages still open from a link.
 */
export function MenuAccessSection() {
  const t = useTranslations('settings.menuAccess');
  if (!useCanManageMenus()) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('notAllowed')}</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return <MenuAccessSettingsView />;
}

function MenuAccessSettingsView() {
  const t = useTranslations('settings.menuAccess');
  // The rows: the sections the workspace has (Agents only with the new Chat on, Ads with Ads).
  const sections = useMenuSections();
  const [settings, setSettings] = useState<MenuAccessSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<MenuView>(linkedView);

  useEffect(() => {
    let current = true;
    getMenuAccessSettings().then(
      (next) => {
        if (current) setSettings(next);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  // After a failed save, the settings as the server has them: a change saved
  // meanwhile stays, which putting back the state before it wouldn't.
  const reload = () => getMenuAccessSettings().then(setSettings, () => setFailed(true));

  // The save's own revalidation brings the menu up to date (setRoleMenu).
  const saveRole = async (role: MenuRole, hidden: string[]) => {
    if (!settings) return;
    setSettings((current) =>
      current ? { ...current, roles: { ...current.roles, [role]: hidden } } : current,
    );
    try {
      await setRoleMenu(role, hidden);
    } catch {
      toast.error(t('saveFailed'));
      void reload();
    }
  };

  const updateSettings = (update: (current: MenuAccessSettings) => MenuAccessSettings) =>
    setSettings((current) => (current ? update(current) : current));

  const showView = (next: MenuView) => {
    setView(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(VIEW_PARAM, next);
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // The view still changes; only a reload would open Roles.
    }
  };

  const people = settings?.members.filter((member) => member.role !== 'admin').length ?? null;
  const body = (content: (settings: MenuAccessSettings) => React.ReactNode) =>
    failed ? (
      <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
    ) : !settings ? (
      <div className="space-y-2">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    ) : (
      content(settings)
    );

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <span>{t('subtitle')}</span>
          <InfoTip
            label={t('whatHidingDoes')}
            text={[
              t('points.hideOnly'),
              t('points.rights'),
              t('points.admins'),
              t('points.actionCenter'),
            ]}
          />
        </p>
      </div>

      <Tabs value={view} onValueChange={(next) => showView(next as MenuView)} className="gap-4">
        <TabsList variant="area" aria-label={t('views.label')}>
          <TabsTrigger value="roles">{t('views.roles')}</TabsTrigger>
          <TabsTrigger value="people">
            {t('views.people')}
            {people !== null && (
              <span className="text-xs text-muted-foreground tabular-nums">{people}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="who">{t('views.who')}</TabsTrigger>
        </TabsList>

        <TabsContent value="roles">
          {body((current) => (
            <RolesView settings={current} sections={sections} onSave={saveRole} />
          ))}
        </TabsContent>
        <TabsContent value="people">
          {body((current) => (
            <MenuPeopleCard
              settings={current}
              onChange={updateSettings}
              onFailed={() => void reload()}
            />
          ))}
        </TabsContent>
        <TabsContent value="who">
          {body((current) => (
            <MenuManagersCard
              settings={current}
              onChange={updateSettings}
              onFailed={() => void reload()}
            />
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * Roles: the sections each role sees, grouped as the left menu is, with a
 * preview of the menu a role ends up with beside it.
 */
function RolesView({
  settings,
  sections,
  onSave,
}: {
  settings: MenuAccessSettings;
  sections: string[];
  onSave: (role: MenuRole, hidden: string[]) => Promise<void>;
}) {
  const t = useTranslations('settings.menuAccess');
  const tSettings = useTranslations('settings');
  const tNav = useTranslations('nav');
  const groups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => sections.includes(item.section)),
  })).filter((group) => group.items.length > 0);
  const roleName = (role: MenuRole | 'admin') => tSettings(`team_role_${role}`);
  const setItems = [
    { value: 'all', label: t('everything') },
    ...WORK_AREAS.map((area) => ({ value: area.id, label: t(`areas.${area.id}.title`) })),
  ];

  const toggle = (role: MenuRole, section: string, sees: boolean) => {
    const hidden = settings.roles[role] ?? [];
    void onSave(
      role,
      sees
        ? hidden.filter((s) => s !== section)
        : MENU_SECTIONS.filter((s) => s === section || hidden.includes(s)),
    );
  };

  // How many of the listed sections a role sees: Action Center always.
  const total = sections.length;
  const seen = (role: MenuRole) =>
    sections.filter((s) => s === ALWAYS_ON_SECTION || !settings.roles[role].includes(s)).length;

  // A row's name: the area's, a tab's with its area's ("Visibility › Mentions").
  const rowName = (entry: MenuSectionEntry) =>
    entry.tab
      ? `${getDashboardNavLabel(entry.tab.of, tNav)} › ${getDashboardNavLabel(entry.tab.title, tNav)}`
      : getDashboardNavLabel(entry.title, tNav);
  const groupLabel = (group: SectionGroup) =>
    group.foot
      ? t('footGroup')
      : group.title
        ? getDashboardNavGroupLabel(group.title, tNav)
        : getDashboardNavLabel('Chat', tNav);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_16rem]">
      <section
        aria-label={t('rolesTitle')}
        data-slot="menu-roles"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <div className="overflow-x-auto">
          <Table className="min-w-[36rem] table-fixed">
            {/* Fixed shares, so the table fits Settings' column at 1024 px wide. */}
            <colgroup>
              <col className="w-[32%]" />
              <col />
              {MENU_ROLES.map((role) => (
                <col key={role} />
              ))}
            </colgroup>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="ps-4 align-bottom">{t('section')}</TableHead>
                <TableHead className="px-1 py-2 text-center align-bottom">
                  <RoleHead
                    name={roleName('admin')}
                    role="admin"
                    count={t('columnCount', { count: total, total })}
                  >
                    <span className="flex h-7 items-center justify-center text-[11px] font-normal text-muted-foreground">
                      {t('everything')}
                    </span>
                  </RoleHead>
                </TableHead>
                {MENU_ROLES.map((role) => (
                  <TableHead key={role} className="px-1 py-2 text-center align-bottom">
                    <RoleHead
                      name={roleName(role)}
                      role={role}
                      count={t('columnCount', { count: seen(role), total })}
                    >
                      <Select
                        value=""
                        onValueChange={(set) => {
                          if (set) void onSave(role, roleHiddenForSet(set, settings.roles[role]));
                        }}
                        items={setItems}
                      >
                        <SelectTrigger
                          size="sm"
                          className="mx-auto h-7 w-full max-w-28 min-w-0 gap-0.5 px-1.5 text-xs [&_svg]:size-3"
                          aria-label={t('useSetLabel', { role: roleName(role) })}
                        >
                          <SelectValue placeholder={t('useSet')} className="min-w-0 truncate" />
                        </SelectTrigger>
                        <SelectContent className="w-auto min-w-48">
                          {setItems.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </RoleHead>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group, i) => [
                <TableRow key={`group-${i}`} className="hover:bg-transparent">
                  <TableCell
                    colSpan={2 + MENU_ROLES.length}
                    data-menu-group={group.foot ? 'foot' : (group.title ?? 'chat')}
                    className="bg-muted/30 py-1.5 ps-4 text-[11px] font-medium tracking-wider text-muted-foreground uppercase"
                  >
                    {groupLabel(group)}
                  </TableCell>
                </TableRow>,
                ...group.items.map((entry) => {
                  const name = rowName(entry);
                  const always = entry.section === ALWAYS_ON_SECTION;
                  const Icon = entry.icon;
                  return (
                    <TableRow key={entry.section} data-section={entry.section}>
                      <TableCell className={cn('ps-4 whitespace-normal', entry.tab && 'ps-10')}>
                        <span className="flex items-center gap-2">
                          {!entry.tab && (
                            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                          )}
                          <span className={cn(!entry.tab && 'font-medium')}>
                            {entry.tab ? getDashboardNavLabel(entry.tab.title, tNav) : name}
                          </span>
                          {entry.tab && (
                            <span className="rounded border px-1 text-[10px] leading-4 text-muted-foreground">
                              {t('tabTag')}
                            </span>
                          )}
                        </span>
                        {always && (
                          <span className="block ps-6 text-xs text-muted-foreground">
                            {t('onEveryMenu')}
                          </span>
                        )}
                        {entry.section === CONNECT_AI_APPS_ENTRY.section && (
                          <span className="block ps-6 text-xs text-muted-foreground">
                            {t('connectAiAppsNote')}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="px-1 text-center">
                        <Checkbox
                          checked
                          disabled
                          className={ROLE_CHECKBOX.admin}
                          aria-label={t('adminSees', { section: name })}
                        />
                      </TableCell>
                      {MENU_ROLES.map((role) => (
                        <TableCell key={role} className="px-1 text-center">
                          <Checkbox
                            checked={always || !settings.roles[role].includes(entry.section)}
                            disabled={always}
                            className={ROLE_CHECKBOX[role]}
                            onCheckedChange={(checked) =>
                              toggle(role, entry.section, checked === true)
                            }
                            aria-label={
                              always
                                ? t('alwaysOn', { section: name })
                                : t('sees', { role: roleName(role), section: name })
                            }
                          />
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                }),
              ])}
            </TableBody>
          </Table>
        </div>
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">{t('tabNote')}</p>
      </section>

      <MenuPreview settings={settings} sections={sections} />
    </div>
  );
}

/** A role's column head: its dot and name, how many sections it sees, and its control. */
function RoleHead({
  name,
  role,
  count,
  children,
}: {
  name: string;
  role: MenuRole | 'admin';
  count: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex flex-col items-center gap-1 whitespace-normal" data-role-head={role}>
      <span className="flex items-center gap-1.5 text-[13px] leading-tight font-semibold">
        <RoleDot role={role} />
        {name}
      </span>
      <span
        data-slot="role-count"
        className="text-[11px] font-normal text-muted-foreground tabular-nums"
      >
        {count}
      </span>
      {children}
    </span>
  );
}

/**
 * The left menu a role ends up with, as its boxes are ticked: the same
 * rules the sidebar hides by (hiddenMenuSections, then visibleNavGroups and
 * visibleNavChildren for the active brand and the plan), each area with the
 * tabs it keeps, and Connect AI apps at the foot. A person's own exceptions
 * and work areas change it further (People).
 */
export function MenuPreview({
  settings,
  sections,
}: {
  settings: MenuAccessSettings;
  sections: string[];
}) {
  const t = useTranslations('settings.menuAccess');
  const tSettings = useTranslations('settings');
  const tNav = useTranslations('nav');
  const tConnect = useTranslations('connectAiApps');
  const [role, setRole] = useState<MenuRole>('analyst');
  const chatAgentic = useChatAgentic();
  const ads = useAdsEnabled();
  const { canUse, isCloud } = useFeatureGate();
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const brandPrefs = { ecommerce: isEcommerceBrand(activeBrand) };

  const hidden = hiddenMenuSections(
    { role, roleHidden: settings.roles[role] ?? [], shown: [], hidden: [], workAreas: [] },
    sections,
  );
  // A section this workspace doesn't have is on no one's menu.
  const off = SIMULATION_SECTIONS.filter((section) => !sections.includes(section));
  const groups = visibleNavGroups(
    dashboardNav,
    brandPrefs,
    new Set([...hidden, ...off]),
    chatAgentic,
    canUse,
    ads,
  );
  const gates = { brandPrefs, canUse, chatAgentic };

  return (
    <aside
      aria-label={t('preview.label')}
      data-slot="menu-preview"
      className="space-y-2.5 xl:sticky xl:top-6"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{t('preview.title')}</span>
        <span className="text-xs text-muted-foreground">{t('preview.live')}</span>
      </div>
      <div
        role="group"
        aria-label={t('preview.as')}
        className="flex flex-wrap gap-0.5 rounded-lg border p-0.5 bg-transparent dark:bg-muted/40"
      >
        {MENU_ROLES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => setRole(r)}
            className={cn(
              'flex-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
              role === r ? SEGMENT_ON : SEGMENT_OFF,
            )}
          >
            {tSettings(`team_role_${r}`)}
          </button>
        ))}
      </div>
      <div
        data-slot="menu-preview-list"
        aria-live="polite"
        className="space-y-0.5 rounded-xl border bg-card p-2 text-[13px]"
      >
        {groups.map((group, i) => (
          <div key={group.title ?? `group-${i}`} className={cn(i > 0 && 'pt-2')}>
            {group.title && (
              <div className="px-2 pb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                {getDashboardNavGroupLabel(group.title, tNav)}
              </div>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const tabs = visibleNavChildren(item, hidden, gates);
                const locked =
                  isCloud && item.requiredFeature != null && !canUse(item.requiredFeature);
                const Icon = item.icon;
                return (
                  <li
                    key={item.href}
                    data-preview-item={item.href}
                    className={cn('rounded-md px-2 py-1', locked && 'text-muted-foreground/60')}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">
                        {getDashboardNavLabel(item.title, tNav)}
                      </span>
                      {locked && (
                        <Lock className="h-3 w-3 shrink-0" aria-label={t('preview.locked')} />
                      )}
                    </span>
                    {tabs.length > 0 && (
                      <span
                        data-preview-tabs
                        className="block ps-5.5 text-[11px] leading-snug text-muted-foreground"
                      >
                        {tabs.map((tab) => getDashboardNavLabel(tab.title, tNav)).join(' · ')}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {showsConnectAiApps(hidden) && (
          <div className="mt-2 border-t pt-2">
            <span
              data-preview-item="connect-ai-apps"
              className="flex items-center gap-2 rounded-md px-2 py-1"
            >
              <Plug className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              {tConnect('menuLabel')}
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}
