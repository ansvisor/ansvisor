'use client';

import { SsoSettingsCard } from '@/components/settings/sso-settings-card';
import { IpAllowlistCard } from '@/components/settings/ip-allowlist-card';
import { getSsoSettings, type SsoSettings } from '@/lib/actions/sso-settings';
import { getIpAllowlistSettings, type IpAllowlistSettings } from '@/lib/actions/ip-allowlist';
import { getIdleSignOutSettings, type IdleSignOutSettings } from '@/lib/actions/idle-sign-out';
import { IdleSignOutCard } from '@/components/settings/idle-sign-out-card';
import { getScimSettings, type ScimSettings } from '@/lib/actions/scim';
import { ScimSection } from '@/components/settings/scim-section';
import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  getChatAccess,
  listRoleMembers,
  type ChatAccess,
  type RoleMember,
} from '@/lib/actions/chat-access';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { MemberBrandsCell, RolesPanel } from '@/components/chat-access/roles-access-section';
import { RequestsSection } from '@/components/chat-access/requests-section';
import { AskAdminButton } from '@/components/chat-access/ask-admin-button';
import { usePlanPrice, usePlanTipLines } from '@/components/chat-access/plan-card';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { usePlanContext } from '@/components/providers/plan-provider';
import { HoverDetail, InfoTip } from '@/components/settings/info-tip';
import { RoleDot } from '@/components/settings/role-dot';
import {
  CustomRolesContext,
  CustomRolesSection,
  customRoleIdOf,
  customRoleValue,
  useCustomRole,
  useGivableCustomRoles,
} from '@/components/settings/custom-roles-section';
import { listCustomRoles, type CustomRolesView } from '@/lib/actions/custom-roles';
import { MemberTeamCell, TeamsSection, teamByMember } from '@/components/settings/teams-section';
import { listTeams, type Team, type TeamsView } from '@/lib/actions/teams';
import {
  listMembers,
  listInvitations,
  listShareableBrands,
  inviteMember,
  revokeInvitation,
  resendInvitation,
  setMemberBrands,
  updateMemberRole,
  removeMember,
  getTeamInfo,
  type BrandAccessChoice,
  type ShareableBrand,
  type TeamMember,
  type TeamInvitation,
  type TeamInfo,
  type TeamErrorCode,
  type TeamRole,
} from '@/lib/actions/team';
import {
  BrandAccessField,
  brandAccessLabel,
  isBrandChoiceComplete,
} from '@/components/settings/brand-access-field';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Copy,
  Loader2,
  Lock,
  Mail,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { formatDate } from '@/lib/format';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const ROLE_VALUES: TeamRole[] = ['admin', 'manager', 'analyst', 'agency_partner'];

type SettingsT = ReturnType<typeof useTranslations<'settings'>>;

function roleOptions(t: SettingsT): { value: TeamRole; label: string }[] {
  return ROLE_VALUES.map((value) => ({ value, label: t(`team_role_${value}`) }));
}

function roleLabel(t: SettingsT, role: TeamRole): string {
  return ROLE_VALUES.includes(role) ? t(`team_role_${role}`) : role;
}

function initials(name: string | null, email: string): string {
  const source = name?.trim() || email;
  return source
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Team & access's views (the redesign), each a tab; the address keeps the one shown. */
const TEAM_VIEWS = ['members', 'roles', 'teams', 'requests', 'sso', 'scim'] as const;
type TeamView = (typeof TEAM_VIEWS)[number];
const VIEW_PARAM = 'view';

/** The view the address asks for (`?view=`), else Members. */
function linkedView(): TeamView {
  if (typeof window === 'undefined') return 'members';
  const view = new URLSearchParams(window.location.search).get(VIEW_PARAM);
  return TEAM_VIEWS.includes(view as TeamView) ? (view as TeamView) : 'members';
}

const BILLING = '/dashboard/settings/billing';

/**
 * Settings › Team (the new Chat off), or Team & access (on): who is in the
 * workspace, their roles and brands, and the invitations. With the new Chat
 * on (`withChatAccess`), three tabs: Members, with how each role reaches
 * Chat and when each person last signed in; Roles & permissions, what each
 * role may do (RolesPanel); and Requests, Ask your Admin's.
 */
export function TeamSection({
  withChatAccess = false,
  pendingRequests = 0,
  onRequestsChanged,
}: {
  /**
   * Team & access (owner, 2026-11-09; tabs since the redesign): the members
   * with the roles' columns, the roles and the requests.
   */
  withChatAccess?: boolean;
  /** Ask your Admin requests waiting for this Admin: the count on Requests. */
  pendingRequests?: number;
  /** A request was decided or sent: Settings' count reads again. */
  onRequestsChanged?: () => void;
} = {}) {
  const t = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const tAccess = useTranslations('chatAccess');
  const router = useRouter();
  const { isCloud } = usePlanContext();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [info, setInfo] = useState<TeamInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentRole, setCurrentRole] = useState<TeamRole | null>(null);
  // The brands an admin may share (BRAND-ACCESS §3.2); none for anyone else.
  const [brands, setBrands] = useState<ShareableBrand[]>([]);
  // The workspace's custom roles (00670): Roles & permissions' cards and the
  // Members role picker. One that fails to read leaves both without them.
  const [customRoles, setCustomRoles] = useState<CustomRolesView | null>(null);
  const loadCustomRoles = useCallback(() => {
    listCustomRoles()
      .then(setCustomRoles)
      .catch(() => setCustomRoles(null));
  }, []);
  useEffect(() => {
    loadCustomRoles();
  }, [loadCustomRoles]);
  // The workspace's teams (00670, 00672): the Teams tab and Members' Team
  // column. One that fails to read leaves both out.
  const [teamsView, setTeamsView] = useState<TeamsView | null>(null);
  const loadTeams = useCallback(() => {
    listTeams()
      .then(setTeamsView)
      .catch(() => setTeamsView(null));
  }, []);
  useEffect(() => {
    if (withChatAccess) loadTeams();
  }, [withChatAccess, loadTeams]);
  const showTeamColumn = Boolean(withChatAccess && teamsView?.available);
  const memberTeams = teamByMember(teamsView);

  const loadData = useCallback(async () => {
    try {
      const [m, i, inf] = await Promise.all([listMembers(), listInvitations(), getTeamInfo()]);
      setMembers(m);
      setInvitations(i);
      setInfo(inf);
      const me = m.find((mem) => mem.isCurrentUser);
      setCurrentRole(me?.role ?? null);
      if (me?.role === 'admin' && inf.multiBrand) setBrands(await listShareableBrands());
    } catch (error) {
      toast.error(caughtError(error, t('team_loadFailed')));
    } finally {
      setIsLoading(false);
    }
  }, [t, caughtError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // The roles read's rows, by member: last sign-in and brands' names. Read
  // again with the team; one that fails leaves those cells as "–".
  const [chatRows, setChatRows] = useState<Map<string, RoleMember> | null>(null);
  useEffect(() => {
    if (!withChatAccess || isLoading) return;
    let live = true;
    listRoleMembers()
      .then((read) => {
        if (live && read.ok) setChatRows(new Map(read.members.map((m) => [m.userId, m])));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [withChatAccess, isLoading, members]);

  // What each role may do, the Admin switches and the plan (Roles & access's
  // read): read again after a switch or a role is saved.
  const [access, setAccess] = useState<ChatAccess | 'failed' | undefined>(undefined);
  const [accessVersion, setAccessVersion] = useState(0);
  useEffect(() => {
    if (!withChatAccess) return;
    let live = true;
    getChatAccess()
      .then((read) => {
        if (live) setAccess(read.ok ? read.access : 'failed');
      })
      .catch(() => {
        if (live) setAccess('failed');
      });
    return () => {
      live = false;
    };
  }, [withChatAccess, accessVersion]);
  const reloadAccess = useCallback(() => setAccessVersion((n) => n + 1), []);
  // A request just sent (Ask your Admin, on Roles & permissions): Requests reads again.
  const [requestsVersion, setRequestsVersion] = useState(0);

  const [view, setView] = useState<TeamView>(linkedView);
  const showView = (next: TeamView) => {
    setView(next);
    // The view picked, in the address: a reload opens it again.
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(VIEW_PARAM, next);
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // The view still changes; only a reload would open Members.
    }
  };

  const plan = access && access !== 'failed' ? access.plan : null;
  const planTip = usePlanTipLines(plan);
  const planPrice = usePlanPrice(plan);

  const isAdmin = currentRole === 'admin';
  // Company sign-in (00639): Admins of a plan with SSO only, its own tab.
  const [sso, setSso] = useState<SsoSettings | null>(null);
  const [ssoVersion, setSsoVersion] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    getSsoSettings()
      .then((read) => {
        if (live) setSso(read);
      })
      .catch(() => {
        // Without it the tab stays hidden; the rest of the page works.
      });
    return () => {
      live = false;
    };
  }, [isAdmin, ssoVersion]);
  // The IP allowlist (00684): in the same tab, for the same Admins; shown on
  // a plan with it, or while it's still on (so it can be turned off).
  const [ipAllowlist, setIpAllowlist] = useState<IpAllowlistSettings | null>(null);
  const [ipVersion, setIpVersion] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    getIpAllowlistSettings()
      .then((read) => {
        if (live) setIpAllowlist(read);
      })
      .catch(() => {
        // Without it the card stays hidden; the rest of the page works.
      });
    return () => {
      live = false;
    };
  }, [isAdmin, ipVersion]);
  const showIpAllowlist = Boolean(ipAllowlist && (ipAllowlist.allowed || ipAllowlist.enabled));
  // Sign-out after inactivity (00678, #3486): every Admin sees it in Sign-in &
  // security, locked where the plan doesn't have it.
  const [idle, setIdle] = useState<IdleSignOutSettings | null>(null);
  const [idleVersion, setIdleVersion] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    getIdleSignOutSettings()
      .then((read) => {
        if (live) setIdle(read);
      })
      .catch(() => {
        // Without it the card stays hidden; the rest of the page works.
      });
    return () => {
      live = false;
    };
  }, [isAdmin, idleVersion]);
  // The Sign-in & security tab (once Sign-in (SSO)): company sign-in where the
  // plan has it, the IP allowlist, and sign-out after inactivity for every Admin.
  const showSso = Boolean(sso?.allowed) || Boolean(idle) || showIpAllowlist;
  // Provisioning (SCIM, 00674): on the same plans, for the same Admins.
  const [scim, setScim] = useState<ScimSettings | null>(null);
  const [scimVersion, setScimVersion] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    getScimSettings()
      .then((read) => {
        if (live) setScim(read);
      })
      .catch(() => {
        // Without it the tab stays hidden; the rest of the page works.
      });
    return () => {
      live = false;
    };
  }, [isAdmin, scimVersion]);
  const showScim = Boolean(scim?.allowed);
  // What a SCIM group can be mapped to: the workspace's teams and custom roles.
  const scimTeams = (teamsView?.teams ?? []).map((team) => ({ id: team.id, name: team.name }));
  const scimRoles = (customRoles?.roles ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    baseRole: r.baseRole as string,
  }));
  const idleCard = idle ? (
    <IdleSignOutCard
      key={`idle-${idle.minutes ?? 'off'}`}
      settings={idle}
      onSaved={() => setIdleVersion((n) => n + 1)}
    />
  ) : null;
  const ssoCard = sso ? (
    <SsoSettingsCard key={ssoVersion} settings={sso} onSaved={() => setSsoVersion((n) => n + 1)} />
  ) : null;
  const ipCard =
    showIpAllowlist && ipAllowlist ? (
      <IpAllowlistCard settings={ipAllowlist} onChanged={() => setIpVersion((n) => n + 1)} />
    ) : null;
  // Brands to choose only on a plan with more than one (BRAND-ACCESS §9 Q1).
  const multiBrand = Boolean(info?.multiBrand);
  const showBrandsColumn = multiBrand || withChatAccess;
  const seatsLabel = info
    ? info.maxTeamMembers === -1
      ? t('team_seatsUsedUnlimited', { count: info.seatsUsed })
      : t('team_seatsUsed', { used: info.seatsUsed, max: info.maxTeamMembers })
    : null;
  const seatsPlan = info
    ? [
        info.maxTeamMembers === -1
          ? t('team_seatsUnlimitedOn', { plan: info.planName })
          : t('team_seatsOn', { plan: info.planName }),
        planPrice,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  const membersPanel = (
    <div className="space-y-5">
      <section
        aria-label={t('team_membersLabel')}
        data-slot="team-members"
        className="overflow-hidden rounded-xl border bg-card"
      >
        {info && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="text-sm font-medium">{seatsLabel}</span>
              <span className="text-xs text-muted-foreground">{seatsPlan}</span>
              {planTip.length > 0 && <InfoTip label={t('team_planIncludesLabel')} text={planTip} />}
            </div>
            <div className="flex items-center gap-3">
              {!isAdmin && plan?.next && (
                <AskAdminButton
                  asked={tAccess('askAdmin.defaults.plan', { plan: plan.next.planName })}
                  ruleKind="plan"
                  ruleDetail={tAccess('askAdmin.planDetail', {
                    plan: plan.next.planName,
                    current: plan.planName,
                  })}
                />
              )}
              {isCloud && (
                <Link
                  href={BILLING}
                  className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  {tAccess('plan.comparePlans')}
                  <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
                </Link>
              )}
            </div>
          </div>
        )}
        {isLoading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-4">{tAccess('roles.columns.member')}</TableHead>
                  <TableHead>{tAccess('roles.columns.role')}</TableHead>
                  {showTeamColumn && <TableHead>{t('teams.columns.team')}</TableHead>}
                  {showBrandsColumn && <TableHead>{tAccess('roles.columns.brands')}</TableHead>}
                  {withChatAccess && (
                    <>
                      <TableHead>{tAccess('roles.columns.throughChat')}</TableHead>
                      <TableHead>{tAccess('roles.columns.lastActive')}</TableHead>
                    </>
                  )}
                  <TableHead className="w-12 pe-4">
                    <span className="sr-only">{t('removeMember')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <MemberTableRow
                    key={member.userId}
                    member={member}
                    isAdmin={isAdmin}
                    showBrandsColumn={showBrandsColumn}
                    showBrands={multiBrand && (isAdmin || member.isCurrentUser)}
                    brands={brands}
                    withChatAccess={withChatAccess}
                    chat={chatRows?.get(member.userId) ?? null}
                    teamColumn={
                      showTeamColumn
                        ? {
                            team: memberTeams.get(member.userId) ?? null,
                            teams: teamsView?.teams ?? [],
                            onChanged: loadTeams,
                          }
                        : null
                    }
                    onChanged={() => {
                      loadData();
                      if (showTeamColumn) loadTeams();
                    }}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {isAdmin && info && !info.canInvite && (
          <div className="m-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
            <div className="flex-1 text-sm">
              <p className="font-medium text-amber-900 dark:text-amber-200">
                {t('team_seatLimitTitle')}
              </p>
              <p className="text-amber-800/80 dark:text-amber-300/80">
                {t('team_seatLimitDescription', {
                  plan: info.planName,
                  count: info.maxTeamMembers,
                })}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => router.push('/dashboard/settings?tab=billing')}
            >
              {t('team_upgrade')}
              <ArrowUpRight className="ms-1 h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </section>

      {invitations.length > 0 && (
        <section
          aria-labelledby="team-invitations-title"
          className="overflow-hidden rounded-xl border bg-card"
        >
          <div className="flex items-center gap-1.5 border-b px-4 py-3">
            <h3 id="team-invitations-title" className="text-sm font-semibold">
              {t('team_pendingInvitations')}
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">{invitations.length}</span>
            <InfoTip
              label={t('team_pendingInvitationsAbout')}
              text={t('team_pendingInvitationsDescription')}
            />
          </div>
          <div className="space-y-1 p-2">
            {invitations.map((inv) => (
              <InvitationRow
                key={inv.id}
                invitation={inv}
                isAdmin={isAdmin}
                showBrands={multiBrand && isAdmin}
                onChanged={loadData}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );

  return (
    <CustomRolesContext.Provider value={customRoles}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-60 flex-1 space-y-1">
            <h2 className="text-lg font-semibold">
              {withChatAccess ? t('nav.rolesAccess') : t('team')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {withChatAccess ? t('team_subtitleAccess') : t('team_description')}
            </p>
          </div>
          {isAdmin && info && (
            <InviteDialog
              canInvite={info.canInvite}
              brands={multiBrand ? brands : []}
              onInvited={() => {
                loadData();
              }}
            />
          )}
        </div>

        {withChatAccess ? (
          <Tabs
            value={
              (view === 'sso' && !showSso) ||
              (view === 'scim' && !showScim) ||
              (view === 'teams' && !teamsView)
                ? 'members'
                : view
            }
            onValueChange={(next) => showView(next as TeamView)}
            className="gap-4"
          >
            <TabsList variant="area" aria-label={t('teamViews.label')}>
              <TabsTrigger value="members">
                {t('teamViews.members')}
                {!isLoading && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {members.length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="roles">{t('teamViews.roles')}</TabsTrigger>
              {teamsView && (
                <TabsTrigger value="teams">
                  {t('teamViews.teams')}
                  {teamsView.available && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {teamsView.teams.length}
                    </span>
                  )}
                </TabsTrigger>
              )}
              <TabsTrigger value="requests">
                {t('teamViews.requests')}
                {pendingRequests > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {pendingRequests}
                  </span>
                )}
              </TabsTrigger>
              {showSso && <TabsTrigger value="sso">{t('teamViews.sso')}</TabsTrigger>}
              {showScim && <TabsTrigger value="scim">{t('teamViews.scim')}</TabsTrigger>}
            </TabsList>
            <TabsContent value="members">{membersPanel}</TabsContent>
            <TabsContent value="roles" className="space-y-6">
              {customRoles && (
                <CustomRolesSection
                  view={customRoles}
                  onChanged={() => {
                    loadCustomRoles();
                    loadData();
                  }}
                />
              )}
              {access === undefined ? (
                <Skeleton className="h-96 w-full" />
              ) : access === 'failed' ? (
                <div role="status" className="space-y-2 text-sm text-muted-foreground">
                  <p>{tAccess('roles.loadError')}</p>
                  <Button size="sm" variant="outline" onClick={reloadAccess}>
                    {tAccess('roles.retry')}
                  </Button>
                </div>
              ) : (
                <RolesPanel
                  access={access}
                  onChanged={reloadAccess}
                  onRequestSent={() => setRequestsVersion((n) => n + 1)}
                />
              )}
            </TabsContent>
            {teamsView && (
              <TabsContent value="teams">
                <TeamsSection
                  view={teamsView}
                  brands={brands}
                  members={members}
                  onChanged={loadTeams}
                />
              </TabsContent>
            )}
            <TabsContent value="requests">
              <RequestsSection version={requestsVersion} onChanged={onRequestsChanged} />
            </TabsContent>
            {showSso && (
              <TabsContent value="sso" className="space-y-4">
                {ssoCard}
                {ipCard}
                {idleCard}
              </TabsContent>
            )}
            {showScim && scim && (
              <TabsContent value="scim">
                <ScimSection
                  settings={scim}
                  onChanged={() => setScimVersion((n) => n + 1)}
                  onOpenSso={() => showView('sso')}
                  teams={scimTeams}
                  customRoles={scimRoles}
                />
              </TabsContent>
            )}
          </Tabs>
        ) : (
          <>
            {membersPanel}
            {showSso && ssoCard}
            {showSso && ipCard}
            {showSso && idleCard}
            {showScim && scim && (
              <ScimSection
                settings={scim}
                onChanged={() => setScimVersion((n) => n + 1)}
                teams={scimTeams}
                customRoles={scimRoles}
              />
            )}
          </>
        )}
      </div>
    </CustomRolesContext.Provider>
  );
}

/**
 * A team action's refusal in the person's language (LOC-008): its own
 * code's words, else the shared map (lib/server-error.ts), else the
 * server's sentence.
 */
function useTeamErrorText() {
  const t = useTranslations('settings.teamErrors');
  const serverError = useServerErrorText();
  return useCallback(
    (result: { error: string; code?: TeamErrorCode }) =>
      result.code && result.code !== 'not_found'
        ? t(result.code)
        : serverError(result, result.error),
    [t, serverError],
  );
}

/** A member's role change and removal. */
function useMemberActions(member: TeamMember, onChanged: () => void) {
  const t = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const [pendingRole, setPendingRole] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);

  /** A built-in role, or a custom role's picker value (customRoleValue). */
  async function changeRole(value: string) {
    const customRoleId = customRoleIdOf(value);
    if (
      customRoleId
        ? customRoleId === member.customRoleId
        : value === member.role && !member.customRoleId
    ) {
      return;
    }
    setPendingRole(value);
    try {
      await updateMemberRole(member.userId, value as TeamRole, customRoleId);
      toast.success(t('team_roleUpdated'));
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('team_roleUpdateFailed')));
    } finally {
      setPendingRole(null);
    }
  }

  async function remove() {
    setRemoving(true);
    try {
      await removeMember(member.userId);
      toast.success(t('team_memberRemoved'));
      setRemoveDialogOpen(false);
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('team_memberRemoveFailed')));
    } finally {
      setRemoving(false);
    }
  }

  return { pendingRole, changeRole, removing, remove, removeDialogOpen, setRemoveDialogOpen };
}

type MemberActions = ReturnType<typeof useMemberActions>;

/** The member's name and e-mail, with their avatar. */
function MemberName({ member }: { member: TeamMember }) {
  const t = useTranslations('settings');
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar>
        {member.avatarUrl && <AvatarImage src={member.avatarUrl} />}
        <AvatarFallback>{initials(member.fullName, member.email)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{member.fullName || member.email}</span>
          {member.isCurrentUser && (
            <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
              {t('team_you')}
            </Badge>
          )}
        </div>
        {member.fullName && (
          <p className="truncate text-xs text-muted-foreground">{member.email}</p>
        )}
      </div>
    </div>
  );
}

/**
 * An Admin's role picker for someone else, compact, with the role's dot;
 * everyone else (and the Admin on their own row) sees the role.
 */
function MemberRole({
  member,
  canEdit,
  actions,
}: {
  member: TeamMember;
  canEdit: boolean;
  actions: MemberActions;
}) {
  const t = useTranslations('settings');
  // A read-only workspace (plan not active): a role opens the upgrade dialog
  // instead. Remove stays open: it ends a member's access.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const held = useCustomRole(member.customRoleId);
  const custom = useGivableCustomRoles();
  // The custom roles (00670) after the built-in ones, and the one they hold
  // even on a plan without them, so it reads as theirs.
  const customOptions = [...custom, ...(held && !custom.includes(held) ? [held] : [])].map(
    (role) => ({ value: customRoleValue(role.id), label: role.name, base: role.baseRole }),
  );
  const options = [...roleOptions(t), ...customOptions];
  if (!canEdit) {
    return (
      <span data-slot="member-role" className="inline-flex items-center gap-2 text-sm">
        <RoleDot role={member.role} />
        {held ? held.name : roleLabel(t, member.role)}
      </span>
    );
  }
  return (
    <Select
      items={options}
      value={held ? customRoleValue(held.id) : member.role}
      onValueChange={guard((v: string | null) => v && void actions.changeRole(v), {
        action: tActions('changeRoles'),
      })}
      disabled={actions.pendingRole !== null}
    >
      <SelectTrigger size="sm" className="w-40 gap-2" aria-label={t('team_roleLabel')}>
        {actions.pendingRole ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <>
            <RoleDot role={member.role} />
            <SelectValue className="flex-1 text-start" />
          </>
        )}
      </SelectTrigger>
      <SelectContent>
        {roleOptions(t).map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            <span className="inline-flex items-center gap-2">
              <RoleDot role={opt.value} />
              {opt.label}
            </span>
          </SelectItem>
        ))}
        {customOptions.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            <span className="inline-flex items-center gap-2">
              <RoleDot role={opt.base} />
              {opt.label}
              <span className="text-xs text-muted-foreground">{t('customRoles.badge')}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The member's brands: an Admin edits someone else's; otherwise what they are. */
function MemberBrandsControl({
  member,
  canEdit,
  brands,
  onChanged,
}: {
  member: TeamMember;
  canEdit: boolean;
  brands: ShareableBrand[];
  onChanged: () => void;
}) {
  const tBrands = useTranslations('settings.teamBrands');
  return canEdit && member.role !== 'admin' ? (
    <EditBrandsDialog member={member} brands={brands} onChanged={onChanged} />
  ) : (
    <span className="text-xs text-muted-foreground">
      {brandAccessLabel(tBrands, member.brandAccess)}
    </span>
  );
}

/**
 * Remove, an icon named on hover, behind a confirmation. It shows while the
 * pointer is on the row or the keyboard is in it (always on a touch screen).
 */
function RemoveMember({ member, actions }: { member: TeamMember; actions: MemberActions }) {
  const t = useTranslations('settings');
  return (
    <Dialog open={actions.removeDialogOpen} onOpenChange={actions.setRemoveDialogOpen}>
      <HeaderIconAction label={t('removeMember')}>
        <DialogTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('removeMember')}
              data-slot="remove-member"
              className="text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-destructive focus-visible:opacity-100 data-[popup-open]:opacity-100 pointer-coarse:opacity-100"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          }
        />
      </HeaderIconAction>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('team_removeDialogTitle')}</DialogTitle>
          <DialogDescription>
            {t('team_removeDialogDescription', { name: member.fullName || member.email })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{t('team_cancel')}</DialogClose>
          <Button variant="destructive" onClick={actions.remove} disabled={actions.removing}>
            {actions.removing ? (
              <>
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
                {t('team_removing')}
              </>
            ) : (
              t('team_removeMemberConfirm')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A member's row: Team's controls (role, brands, remove) and, in Team &
 * access, how the role reaches Chat (short, the full words on hover) and
 * when they last signed in. Only an Admin changes or removes someone, never
 * on their own row.
 */
function MemberTableRow({
  member,
  isAdmin,
  showBrandsColumn,
  showBrands,
  brands,
  withChatAccess,
  chat,
  teamColumn,
  onChanged,
}: {
  member: TeamMember;
  isAdmin: boolean;
  /** The Team column's facts (00670), or null without the column. */
  teamColumn: { team: Team | null; teams: Team[]; onChanged: () => void } | null;
  /** The table has a Brands column. */
  showBrandsColumn: boolean;
  /** The member's brands: an admin sees everyone's, anyone else their own. */
  showBrands: boolean;
  brands: ShareableBrand[];
  withChatAccess: boolean;
  /** The roles read's row for them; null while it loads or when it couldn't be read. */
  chat: RoleMember | null;
  onChanged: () => void;
}) {
  const tAccess = useTranslations('chatAccess');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const actions = useMemberActions(member, onChanged);
  const canEdit = isAdmin && !member.isCurrentUser;
  return (
    <TableRow className="group/row" data-member={member.userId}>
      <TableCell className="max-w-64 ps-4">
        <MemberName member={member} />
      </TableCell>
      <TableCell>
        <MemberRole member={member} canEdit={canEdit} actions={actions} />
      </TableCell>
      {teamColumn && (
        <TableCell>
          <MemberTeamCell
            member={member}
            team={teamColumn.team}
            teams={teamColumn.teams}
            canEdit={isAdmin}
            onChanged={teamColumn.onChanged}
          />
        </TableCell>
      )}
      {showBrandsColumn && (
        <TableCell>
          {showBrands ? (
            <MemberBrandsControl
              member={member}
              canEdit={canEdit}
              brands={brands}
              onChanged={onChanged}
            />
          ) : chat ? (
            <span className="text-xs text-muted-foreground">
              <MemberBrandsCell brands={chat.brands} />
            </span>
          ) : (
            <span className="text-muted-foreground">–</span>
          )}
        </TableCell>
      )}
      {withChatAccess && (
        <>
          <TableCell className="text-xs text-muted-foreground">
            <HoverDetail hint={tAccess(`roles.throughChat.${member.role}`)}>
              {tAccess(`roles.throughChatShort.${member.role}`)}
            </HoverDetail>
          </TableCell>
          <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
            {!chat
              ? '–'
              : chat.lastActiveAt
                ? format.relativeTime(new Date(chat.lastActiveAt), now)
                : tAccess('roles.neverSignedIn')}
          </TableCell>
        </>
      )}
      <TableCell className="w-12 pe-4 text-end">
        {canEdit && <RemoveMember member={member} actions={actions} />}
      </TableCell>
    </TableRow>
  );
}

function InvitationRow({
  invitation,
  isAdmin,
  showBrands,
  onChanged,
}: {
  invitation: TeamInvitation;
  isAdmin: boolean;
  /** The brands it shares: admins only. */
  showBrands: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const tBrands = useTranslations('settings.teamBrands');
  const [busy, setBusy] = useState<'revoke' | 'resend' | null>(null);
  // A read-only workspace (plan not active): Resend opens the upgrade dialog
  // instead. Revoke stays open: it ends an invitation's access.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');

  async function handleRevoke() {
    setBusy('revoke');
    try {
      await revokeInvitation(invitation.id);
      toast.success(t('team_invitationRevoked'));
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('team_invitationRevokeFailed')));
    } finally {
      setBusy(null);
    }
  }

  async function handleResend() {
    setBusy('resend');
    try {
      const { inviteLink, emailSent } = await resendInvitation(invitation.id);
      await navigator.clipboard.writeText(inviteLink).catch(() => {});
      toast.success(emailSent ? t('team_invitationResent') : t('team_invitationResentNoEmail'));
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('team_invitationResendFailed')));
    } finally {
      setBusy(null);
    }
  }

  const expired = new Date(invitation.expiresAt).getTime() < Date.now();

  return (
    <div className="flex items-center gap-3 rounded-lg border border-transparent px-3 py-2 hover:bg-muted/50">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted">
        <Mail className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{invitation.email}</p>
        <p className="text-xs text-muted-foreground">
          {expired
            ? t('team_expired')
            : t('team_expires', { date: formatDate(invitation.expiresAt) })}
        </p>
      </div>
      {showBrands && (
        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
          {brandAccessLabel(tBrands, invitation.brandAccess)}
        </span>
      )}
      <Badge variant="outline">{roleLabel(t, invitation.role)}</Badge>
      {isAdmin && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={busy !== null}
                aria-label={t('invitationActions')}
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MoreHorizontal className="h-4 w-4" />
                )}
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={guard(handleResend, { action: tActions('resendInvitations') })}
            >
              <RefreshCw className="me-2 h-4 w-4" />
              {t('team_resendInvite')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={handleRevoke}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="me-2 h-4 w-4" />
              {t('team_revoke')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

const ALL_BRANDS: BrandAccessChoice = { scope: 'all', brandIds: [] };

function InviteDialog({
  canInvite,
  brands,
  onInvited,
}: {
  canInvite: boolean;
  /** The brands to choose from; none hides the choice (one brand, or not an admin). */
  brands: ShareableBrand[];
  onInvited: () => void;
}) {
  const t = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const teamError = useTeamErrorText();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('analyst');
  const [brandAccess, setBrandAccess] = useState<BrandAccessChoice>(ALL_BRANDS);
  const brandsComplete = isBrandChoiceComplete(brandAccess, role === 'admin');
  const [submitting, setSubmitting] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [emailSent, setEmailSent] = useState(true);
  // A read-only workspace (plan not active): the upgrade dialog instead of this one.
  const { isLocked, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');

  function reset() {
    setEmail('');
    setRole('analyst');
    setBrandAccess(ALL_BRANDS);
    setInviteLink(null);
    setEmailSent(true);
  }

  async function handleSubmit() {
    if (!email.trim()) {
      toast.error(t('team_emailRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const result = await inviteMember(
        email.trim(),
        role,
        role === 'admin' ? ALL_BRANDS : brandAccess,
      );
      if ('error' in result) {
        toast.error(teamError(result));
        return;
      }
      setInviteLink(result.inviteLink);
      setEmailSent(result.emailSent);
      toast.success(result.emailSent ? t('team_invitationSent') : t('team_inviteCreated'));
      onInvited();
    } catch (error) {
      toast.error(caughtError(error, t('team_invitationSendFailed')));
    } finally {
      setSubmitting(false);
    }
  }

  async function copyLink() {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink).catch(() => {});
    toast.success(t('team_linkCopied'));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o, details) => {
        if (o && isLocked) {
          details.cancel();
          openUpgrade(tActions('inviteMembers'));
          return;
        }
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button disabled={!canInvite} data-guide="invite">
            <UserPlus className="me-1.5 h-4 w-4" />
            {t('team_inviteMember')}
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('team_inviteDialogTitle')}</DialogTitle>
          <DialogDescription>{t('team_inviteDialogDescription')}</DialogDescription>
        </DialogHeader>

        {inviteLink ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {emailSent ? t('team_inviteLinkEmailSent') : t('team_inviteLinkNoEmail')}
            </p>
            <div className="flex items-center gap-2">
              <Input readOnly value={inviteLink} className="ph-no-capture flex-1 text-xs" />
              <Button variant="outline" size="sm" onClick={copyLink}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ) : (
          <div data-guide="invite-form" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-email">{t('team_email')}</Label>
              <Input
                id="invite-email"
                type="email"
                placeholder={t('team_emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">{t('team_role')}</Label>
              <Select
                items={roleOptions(t)}
                value={role}
                onValueChange={(v) => setRole(v as TeamRole)}
                disabled={submitting}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roleOptions(t).map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {brands.length > 0 && (
              <BrandAccessField
                brands={brands}
                value={brandAccess}
                onChange={setBrandAccess}
                adminRole={role === 'admin'}
                disabled={submitting}
              />
            )}
          </div>
        )}

        <DialogFooter>
          {inviteLink ? (
            <DialogClose render={<Button />}>{t('team_done')}</DialogClose>
          ) : (
            <>
              <DialogClose render={<Button variant="outline" />}>{t('team_cancel')}</DialogClose>
              <Button onClick={handleSubmit} disabled={submitting || !brandsComplete}>
                {submitting ? (
                  <>
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                    {t('team_sending')}
                  </>
                ) : (
                  t('team_sendInvitation')
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * An admin's Edit brands for one person (BRAND-ACCESS §3.2): All brands, or
 * the brands they work on. Saved in one go; they see the new brands from
 * their next page.
 */
function EditBrandsDialog({
  member,
  brands,
  onChanged,
}: {
  member: TeamMember;
  brands: ShareableBrand[];
  onChanged: () => void;
}) {
  const t = useTranslations('settings.teamBrands');
  const caughtError = useCaughtErrorText();
  const teamError = useTeamErrorText();
  const tSettings = useTranslations('settings');
  const tActions = useTranslations('readOnly.actions');
  const { isLocked, openUpgrade } = useUpgradeGate();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<BrandAccessChoice>(member.brandAccess);
  const [saving, setSaving] = useState(false);
  const name = member.fullName || member.email;

  async function save() {
    setSaving(true);
    try {
      const result = await setMemberBrands(member.userId, value);
      if ('error' in result) {
        toast.error(teamError(result));
        return;
      }
      toast.success(t('saved', { name }));
      setOpen(false);
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('saveFailed')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o, details) => {
        if (o && isLocked) {
          details.cancel();
          openUpgrade(tActions('changeRoles'));
          return;
        }
        if (o) setValue(member.brandAccess);
        setOpen(o);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 gap-1.5 px-2 text-xs font-normal text-muted-foreground"
            aria-label={t('editFor', { name })}
            data-guide="edit-brands"
          >
            <Building2 className="h-3.5 w-3.5" />
            {brandAccessLabel(t, member.brandAccess)}
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('editTitle')}</DialogTitle>
          <DialogDescription>{t('editDescription', { name })}</DialogDescription>
        </DialogHeader>
        <BrandAccessField brands={brands} value={value} onChange={setValue} disabled={saving} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {tSettings('team_cancel')}
          </DialogClose>
          <Button onClick={save} disabled={saving || !isBrandChoiceComplete(value, false)}>
            {saving ? (
              <>
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
                {t('saving')}
              </>
            ) : (
              t('save')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
