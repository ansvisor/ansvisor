'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { ArrowUpRight, Check, Info, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';
import { RoleDot } from '@/components/settings/role-dot';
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
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import type { TeamRole } from '@/components/providers/role-provider';
import { PLANS } from '@/config/plans';
import { updateMemberRole } from '@/lib/actions/team';
import { setChatSwitch, setManagerExecute, type SettingsResult } from '@/lib/actions/chat-settings';
import { EXECUTE_GROUPS } from '@/lib/chat/registry/define-tool';
import {
  getChatAccess,
  listRoleMembers,
  type ChatAccess,
  type MemberBrands,
  type RoleMember,
} from '@/lib/actions/chat-access';
import { ROLE_MATRIX, ROLE_ORDER, type RoleCell } from '@/lib/chat/access';
import { cn } from '@/lib/utils';
import { ClassBadge } from './class-badge';
import { SettingsSwitch } from './settings-switch';
import { AskAdminButton } from './ask-admin-button';
import { RequestsSection } from './requests-section';
import { CAPABILITIES_PATH } from './your-access-card';

/**
 * Roles & access (CHAT-20 §4a, mockup #g-roles), read on its own: the
 * requests, every member's role, and the roles' panel (RolesPanel). Settings
 * › Team & access draws the same parts in its tabs, from its own read.
 */
export function RolesAccessSection({
  onRequestsChanged,
  showMembers = true,
}: {
  /** A request was decided or sent: Settings' count reads again. */
  onRequestsChanged?: () => void;
  /** Its own members table; Team & access has the team's in its Members tab. */
  showMembers?: boolean;
} = {}) {
  const t = useTranslations('chatAccess');
  const [requestsVersion, setRequestsVersion] = useState(0);
  const [access, setAccess] = useState<ChatAccess | null | 'failed' | undefined>(undefined);
  const [members, setMembers] = useState<RoleMember[]>([]);

  // Bumped after a role change, to read the members and access again.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([
      getChatAccess(),
      showMembers ? listRoleMembers() : Promise.resolve({ ok: true as const, members: [] }),
    ])
      .then(([accessRead, membersRead]) => {
        if (!live) return;
        if (!accessRead.ok || !membersRead.ok) {
          setAccess('failed');
          return;
        }
        setAccess(accessRead.access);
        setMembers(membersRead.members);
      })
      .catch(() => {
        if (live) setAccess('failed');
      });
    return () => {
      live = false;
    };
  }, [version, showMembers]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  if (access === undefined) return <Skeleton className="h-96 w-full" />;
  if (access === 'failed' || access === null) {
    return (
      <div role="status" className="space-y-2 text-sm text-muted-foreground">
        <p>{t('roles.loadError')}</p>
        <Button size="sm" variant="outline" onClick={reload}>
          {t('roles.retry')}
        </Button>
      </div>
    );
  }

  const isAdmin = access.role === 'admin';
  return (
    <div className="space-y-6">
      <RequestsSection version={requestsVersion} onChanged={onRequestsChanged} />
      {showMembers && <MembersTable members={members} isAdmin={isAdmin} onChanged={reload} />}
      <RolesPanel
        access={access}
        onChanged={reload}
        onRequestSent={() => setRequestsVersion((n) => n + 1)}
      />
    </div>
  );
}

/**
 * Settings › Team & access › Roles & permissions (the redesign): what each
 * role is for in a sentence, what each may do in the app and through Chat,
 * and the Admin switches that change a role's rights. Everyone reads it;
 * only Admins flip a switch. `onChanged` reads the access again after a
 * switch is saved; `onRequestSent` after someone asked their Admin.
 */
export function RolesPanel({
  access,
  onChanged,
  onRequestSent,
}: {
  access: ChatAccess;
  onChanged: () => void;
  onRequestSent?: () => void;
}) {
  const t = useTranslations('chatAccess');
  const isAdmin = access.role === 'admin';
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-muted-foreground">{t('roles.leadShort')}</p>
        <Link
          href={CAPABILITIES_PATH}
          className="inline-flex items-center gap-0.5 text-sm font-medium underline-offset-2 hover:underline"
        >
          {t('yourAccess.seeCapabilities')}
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {!isAdmin && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-muted/40 px-3.5 py-2.5 text-sm">
          <Info className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="font-medium">{t('roles.readOnly', { role: access.role })}</span>
          <span className="text-muted-foreground">{t('roles.readOnlyNote')}</span>
          <span className="ms-auto">
            <AskAdminButton
              asked={t('askAdmin.defaults.role')}
              ruleKind="role"
              ruleDetail={t('askAdmin.roleDetail', { role: t(`roleNames.${access.role}`) })}
              onSent={onRequestSent}
            />
          </span>
        </div>
      )}

      <RoleCards role={access.role} />
      <RoleMatrix role={access.role} />
      <AdminSwitches access={access} onChanged={onChanged} />
    </div>
  );
}

/** Each role in a sentence, from what the table below says of it. */
function RoleCards({ role }: { role: TeamRole }) {
  const t = useTranslations('chatAccess');
  return (
    <ul aria-label={t('roles.cards.label')} className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
      {ROLE_ORDER.map((r) => (
        <li
          key={r}
          data-role-card={r}
          className="flex flex-col gap-1.5 rounded-xl border bg-card px-3.5 py-3"
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <RoleDot role={r} />
            {t(`roleNames.${r}`)}
            {r === role && (
              <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                {t('roles.you')}
              </Badge>
            )}
          </span>
          <span className="text-xs leading-relaxed text-muted-foreground">
            {t(`roles.cards.${r}`)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function MembersTable({
  members,
  isAdmin,
  onChanged,
}: {
  members: RoleMember[];
  isAdmin: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('chatAccess');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">{t('roles.members')}</h3>
        <Badge variant="secondary" className="tabular-nums">
          {members.length}
        </Badge>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('roles.columns.member')}</TableHead>
              <TableHead>{t('roles.columns.role')}</TableHead>
              <TableHead>{t('roles.columns.brands')}</TableHead>
              <TableHead>{t('roles.columns.throughChat')}</TableHead>
              <TableHead>{t('roles.columns.lastActive')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow key={member.userId}>
                <TableCell>
                  <span className="font-medium">{member.name}</span>
                  {member.isYou && (
                    <Badge variant="secondary" className="ms-1.5 text-[10px]">
                      {t('roles.you')}
                    </Badge>
                  )}
                  {member.email && (
                    <span className="block text-xs text-muted-foreground">{member.email}</span>
                  )}
                </TableCell>
                <TableCell>
                  {isAdmin && !member.isYou ? (
                    <RoleSelect member={member} onChanged={onChanged} />
                  ) : (
                    t(`roleNames.${member.role}`)
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  <MemberBrandsCell brands={member.brands} />
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {t(`roles.throughChat.${member.role}`)}
                </TableCell>
                <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                  {member.lastActiveAt
                    ? format.relativeTime(new Date(member.lastActiveAt), now)
                    : t('roles.neverSignedIn')}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

/**
 * A member's brands (BRAND-ACCESS §3.2): All brands, or how many, with
 * their names when the viewer may see them (an admin, or the person).
 */
export function MemberBrandsCell({ brands }: { brands: MemberBrands }) {
  const t = useTranslations('chatAccess');
  if (brands.scope === 'all') return <>{t('roles.allBrands')}</>;
  if (!brands.names) return <>{t('roles.selectedBrands')}</>;
  return (
    <span title={brands.names.join(', ')}>
      {t('roles.brandCount', { count: brands.names.length })}
      <span className="block max-w-48 truncate text-xs">{brands.names.join(', ')}</span>
    </span>
  );
}

function RoleSelect({ member, onChanged }: { member: RoleMember; onChanged: () => void }) {
  const t = useTranslations('chatAccess');
  const tActions = useTranslations('readOnly.actions');
  // A read-only workspace opens the upgrade dialog instead, as Team does.
  const { guard } = useUpgradeGate();
  const [pending, setPending] = useState(false);
  const items = ROLE_ORDER.map((role) => ({ value: role, label: t(`roleNames.${role}`) }));

  async function change(role: TeamRole) {
    if (role === member.role) return;
    setPending(true);
    try {
      await updateMemberRole(member.userId, role);
      toast.success(t('roles.roleChanged'));
      onChanged();
    } catch {
      toast.error(t('roles.roleChangeFailed'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Select
      items={items}
      value={member.role}
      onValueChange={guard((v: string | null) => void change(v as TeamRole), {
        action: tActions('changeRoles'),
      })}
      disabled={pending}
    >
      <SelectTrigger size="sm" className="w-36" aria-label={t('roles.columns.role')}>
        {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : <SelectValue />}
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Cell({ cell }: { cell: RoleCell }) {
  const t = useTranslations('chatAccess.roles.matrix.cells');
  if (cell === 'yes') {
    return (
      <>
        <Check
          className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400"
          strokeWidth={2.5}
          aria-hidden
        />
        <span className="sr-only">{t('yes')}</span>
      </>
    );
  }
  if (cell === 'no') {
    return (
      <>
        <span aria-hidden className="text-muted-foreground/60">
          –
        </span>
        <span className="sr-only">{t('no')}</span>
      </>
    );
  }
  if (cell === 'not_tool') {
    return <span className="text-[11px] whitespace-nowrap text-muted-foreground">{t(cell)}</span>;
  }
  // Approves, Request, after click: a condition, as a pill.
  return (
    <span className="inline-flex rounded-full border px-2 py-0.5 text-[11px] whitespace-nowrap">
      {t(cell)}
    </span>
  );
}

/**
 * What each role may do, every row of CHAT-20 §4's matrix (ROLE_MATRIX), by
 * its groups, with READ / WRITE / EXECUTE / NEVER on each row.
 */
function RoleMatrix({ role }: { role: TeamRole }) {
  const t = useTranslations('chatAccess');
  return (
    <section
      aria-labelledby="roles-matrix-title"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <h3 id="roles-matrix-title" className="text-sm font-semibold">
          {t('roles.matrix.title')}
        </h3>
        <span className="text-xs text-muted-foreground">· {t('roles.matrix.count')}</span>
        <span className="ms-auto flex flex-wrap items-center gap-1.5">
          {(['read', 'write', 'execute', 'never'] as const).map((cls) => (
            <ClassBadge key={cls} cls={cls} />
          ))}
          <Badge variant="outline" className="text-[11px]">
            {t('roles.matrix.actsAsUser')}
          </Badge>
        </span>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-4">{t('roles.matrix.capability')}</TableHead>
              {ROLE_ORDER.map((r) => (
                <TableHead key={r} className={cn('w-28 text-center', r === role && 'bg-muted/60')}>
                  <span className="inline-flex items-center gap-1.5">
                    <RoleDot role={r} />
                    {t(`roleNames.${r}`)}
                  </span>
                  <span className="block text-[10px] font-normal text-muted-foreground">
                    {r === role ? t('roles.you') : r === 'admin' ? t('roles.matrix.adminNote') : ''}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROLE_MATRIX.map((group) => [
              <TableRow key={group.key} className="hover:bg-transparent">
                <TableCell
                  colSpan={1 + ROLE_ORDER.length}
                  className="bg-muted/30 py-1.5 ps-4 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
                >
                  {t(`roles.matrix.groups.${group.key}`)}
                </TableCell>
              </TableRow>,
              ...group.rows.map((row) => (
                <TableRow key={row.key} data-capability={row.key}>
                  <TableCell className="ps-4 whitespace-normal">
                    <span className="flex items-start gap-2">
                      <ClassBadge cls={row.class} className="mt-0.5 min-w-20" />
                      <span>
                        {t(`roles.matrix.rows.${row.key}.name`)}
                        <span className="block text-xs text-muted-foreground">
                          {t(`roles.matrix.rows.${row.key}.scope`)}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  {ROLE_ORDER.map((r) => (
                    <TableCell key={r} className={cn('text-center', r === role && 'bg-muted/60')}>
                      <Cell cell={row.cells[r]} />
                    </TableCell>
                  ))}
                </TableRow>
              )),
            ])}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

/**
 * The Admin switches that change a role's rights, as Settings › Chat has
 * them, with the same saves (setManagerExecute, setChatSwitch): Managers
 * taking work live after the click, and Full auto for members. Only Admins
 * flip them; everyone sees how they stand. Managers' switch covers every
 * go-live group: some off, it says which, and turning it on allows them all
 * (each group has its own switch in Settings › Chat).
 */
function AdminSwitches({ access, onChanged }: { access: ChatAccess; onChanged: () => void }) {
  const t = useTranslations('chatAccess.roles.switches');
  const tSettings = useTranslations('chatAccess.settings');
  const tActions = useTranslations('readOnly.actions');
  // A read-only workspace opens the upgrade dialog instead, as Settings › Chat does.
  const { guard } = useUpgradeGate();
  const [saving, setSaving] = useState(false);
  const isAdmin = access.role === 'admin';
  const { managerExecuteOff, fullAutoForMembers, fullAutoLocked, setBy } = access.switches;

  async function save(run: () => Promise<SettingsResult>) {
    setSaving(true);
    try {
      const result = await run();
      if (result.ok) toast.success(tSettings('saved'));
      else toast.error(tSettings(`failures.${result.failure}`));
    } catch {
      toast.error(tSettings('failures.failed'));
    } finally {
      setSaving(false);
      onChanged();
    }
  }
  const change = (run: () => Promise<SettingsResult>) =>
    guard(() => void save(run), { action: tActions('changeChatSettings') })();

  // Every go-live group to `allowed`, one save each, as Settings › Chat's switches save them.
  const setAllManagerExecute = async (allowed: boolean): Promise<SettingsResult> => {
    for (const group of EXECUTE_GROUPS) {
      if (!managerExecuteOff.includes(group) === allowed) continue;
      const result = await setManagerExecute(group, allowed);
      if (!result.ok) return result;
    }
    return { ok: true };
  };

  const executeOn = managerExecuteOff.length === 0;
  // Some go-live groups off, not all: which, since the switch can only say off.
  const executePartly =
    !executeOn && managerExecuteOff.length < EXECUTE_GROUPS.length
      ? t('offFor', { groups: managerExecuteOff.map((g) => t(`groups.${g}`)).join(', ') })
      : null;
  const rows = [
    {
      key: 'managerExecute',
      name: t('managerExecuteShort'),
      tip: [t('managerExecute'), t('managerExecuteNote')],
      checked: executeOn,
      note: executePartly,
      locked: null as string | null,
      onChange: (next: boolean) => change(() => setAllManagerExecute(next)),
    },
    {
      key: 'fullAuto',
      name: t('fullAuto'),
      tip: [t('fullAutoNote')],
      checked: fullAutoForMembers,
      note: null as string | null,
      locked: fullAutoLocked ? t('needsPlan', { plan: PLANS[fullAutoLocked].name }) : null,
      onChange: (next: boolean) => change(() => setChatSwitch('fullAutoForMembers', next)),
    },
  ];
  return (
    <section
      aria-labelledby="roles-switches-title"
      className="space-y-3 rounded-xl border bg-card px-4 py-3.5"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 id="roles-switches-title" className="text-sm font-semibold">
          {t('title')}
        </h3>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Lock className="h-3 w-3" aria-hidden />
          {t('onlyAdmins')}
        </span>
        {setBy && (
          <span className="ms-auto text-xs text-muted-foreground">
            {t('setBy', { name: setBy })}
          </span>
        )}
      </div>
      <ul className="space-y-2.5">
        {rows.map((row) => (
          <li key={row.key} data-switch={row.key} className="flex items-center gap-3 text-sm">
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              <span>{row.name}</span>
              <InfoTip label={t('more', { name: row.name })} text={row.tip} />
            </span>
            {row.locked ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <Lock className="h-3 w-3" aria-hidden />
                {row.locked}
              </span>
            ) : (
              <>
                {row.note && (
                  <span className="shrink-0 text-xs text-muted-foreground">{row.note}</span>
                )}
                <SettingsSwitch
                  checked={row.checked}
                  label={row.name}
                  disabled={!isAdmin || saving}
                  onChange={row.onChange}
                />
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
