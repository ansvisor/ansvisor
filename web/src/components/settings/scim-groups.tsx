'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Pencil, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { InfoTip } from '@/components/settings/info-tip';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  getScimGroups,
  getScimLog,
  removeScimGroupMapping,
  saveScimGroupMapping,
  type ScimGroupView,
  type ScimLog,
  type ScimLogEntry,
  type ScimMappedRole,
} from '@/lib/actions/scim';
import { cn } from '@/lib/utils';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 7 (the approved
 * mockup, screens F and H): the groups the identity provider pushed, each
 * mapped to a team and a role (or not used), and the sync log of the last 30
 * days. Admins only, as the tab is.
 */

export interface ScimTeamOption {
  id: string;
  name: string;
}

export interface ScimCustomRoleOption {
  id: string;
  name: string;
  baseRole: string;
}

const NO_TEAM = 'none';
const ROLES: ScimMappedRole[] = ['admin', 'manager', 'analyst'];

/** A role choice: a built-in role, or `custom:<id>` on its base role. */
function roleValue(role: ScimMappedRole, customRoleId: string | null) {
  return customRoleId ? `custom:${customRoleId}` : role;
}

export function ScimGroupsCard({
  teams,
  customRoles,
  version,
  onChanged,
}: {
  teams: ScimTeamOption[];
  customRoles: ScimCustomRoleOption[];
  version: number;
  onChanged: () => void;
}) {
  const t = useTranslations('settings.scim.groups');
  const tSettings = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [groups, setGroups] = useState<ScimGroupView[] | null>(null);
  const [editing, setEditing] = useState<ScimGroupView | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getScimGroups()
      .then((list) => live && setGroups(list ?? []))
      .catch(() => live && setGroups([]));
    return () => {
      live = false;
    };
  }, [version]);

  const teamName = (id: string | null) =>
    id ? (teams.find((team) => team.id === id)?.name ?? null) : null;
  const roleName = (role: ScimMappedRole, customRoleId: string | null) =>
    (customRoleId && customRoles.find((r) => r.id === customRoleId)?.name) ||
    tSettings(`team_role_${role}`);

  async function remove(group: ScimGroupView) {
    setRemoving(group.id);
    try {
      const result = await removeScimGroupMapping(group.id);
      if ('error' in result) toast.error(t('errors.not_found'));
      else toast.success(t('removed', { name: group.displayName }));
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setRemoving(null);
    }
  }

  const mapGuarded = (group: ScimGroupView) =>
    guard(() => setEditing(group), { action: tActions('changeScim') })();

  return (
    <Card data-slot="scim-groups" className="gap-0 py-0">
      <CardHeader className="flex flex-row items-center gap-2 border-b px-4 py-3">
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t('title')}
          <InfoTip label={t('title')} text={[t('tipMapped'), t('tipOrder'), t('tipUnmapped')]} />
        </CardTitle>
        {groups && groups.length > 0 && (
          <span className="ms-auto text-xs text-muted-foreground">
            {t('pushed', { count: groups.length })}
          </span>
        )}
      </CardHeader>
      <CardContent className="px-0">
        {groups === null ? (
          <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('loading')}
          </p>
        ) : groups.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-4">{t('columns.group')}</TableHead>
                  <TableHead className="text-end">{t('columns.people')}</TableHead>
                  <TableHead>{t('columns.team')}</TableHead>
                  <TableHead>{t('columns.role')}</TableHead>
                  <TableHead className="text-end">{t('columns.order')}</TableHead>
                  <TableHead className="w-24 pe-4">
                    <span className="sr-only">{t('edit')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => (
                  <TableRow
                    key={group.id}
                    data-group={group.id}
                    className={cn(!group.mapping && 'text-muted-foreground')}
                  >
                    <TableCell className="max-w-64 ps-4 text-sm">
                      <span className="flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate font-medium">{group.displayName}</span>
                      </span>
                    </TableCell>
                    <TableCell className="text-end text-sm tabular-nums">{group.members}</TableCell>
                    <TableCell className="text-sm">
                      {group.mapping ? (
                        (teamName(group.mapping.teamId) ?? (
                          <span className="text-muted-foreground">{t('noTeam')}</span>
                        ))
                      ) : (
                        <span className="text-muted-foreground">{t('notUsed')}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {group.mapping ? (
                        roleName(group.mapping.role, group.mapping.customRoleId)
                      ) : (
                        <Button size="xs" variant="outline" onClick={() => mapGuarded(group)}>
                          {t('map')}
                        </Button>
                      )}
                    </TableCell>
                    <TableCell className="text-end text-sm tabular-nums">
                      {group.mapping?.priority ?? ''}
                    </TableCell>
                    <TableCell className="pe-4 text-end">
                      {group.mapping && (
                        <span className="flex justify-end gap-1">
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('editLabel', { name: group.displayName })}
                            onClick={() => mapGuarded(group)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={t('removeLabel', { name: group.displayName })}
                            disabled={removing === group.id}
                            onClick={guard(() => void remove(group), {
                              action: tActions('changeScim'),
                            })}
                          >
                            {removing === group.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            )}
                          </Button>
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {editing && groups && (
        <MappingDialog
          group={editing}
          groups={groups}
          teams={teams}
          customRoles={customRoles}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

/** What a mapping dialog saves; by default the pushed group's mapping. */
export type ScimMappingSave = (input: {
  teamId: string | null;
  role: ScimMappedRole;
  customRoleId: string | null;
  priority: number;
}) => Promise<{ ok: true } | { error: string; code: string }>;

const MAPPING_ERRORS = new Set(['plan', 'not_found', 'invalid', 'priority_taken']);

export function MappingDialog({
  group,
  groups,
  teams,
  customRoles,
  onClose,
  onSaved,
  onSave,
}: {
  group: ScimGroupView;
  groups: ScimGroupView[];
  teams: ScimTeamOption[];
  customRoles: ScimCustomRoleOption[];
  onClose: () => void;
  onSaved: () => void;
  /** Saves somewhere else (a Google Workspace group, #3701). */
  onSave?: ScimMappingSave;
}) {
  const t = useTranslations('settings.scim.groups');
  const tSettings = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const nextOrder =
    Math.max(0, ...groups.map((g) => (g.id === group.id ? 0 : (g.mapping?.priority ?? 0)))) + 1;
  const [team, setTeam] = useState(group.mapping?.teamId ?? NO_TEAM);
  const [role, setRole] = useState(
    group.mapping ? roleValue(group.mapping.role, group.mapping.customRoleId) : 'analyst',
  );
  const [order, setOrder] = useState(String(group.mapping?.priority ?? Math.min(nextOrder, 1000)));
  const [confirmAdmin, setConfirmAdmin] = useState(false);
  const [saving, setSaving] = useState(false);

  const custom = role.startsWith('custom:')
    ? customRoles.find((r) => `custom:${r.id}` === role)
    : undefined;
  const baseRole = (custom?.baseRole ?? role) as ScimMappedRole;
  const priority = Number(order);
  const orderValid = Number.isInteger(priority) && priority >= 1 && priority <= 1000;
  const orderTaken = groups.some((g) => g.id !== group.id && g.mapping?.priority === priority);

  const teamOptions = [
    { value: NO_TEAM, label: t('noTeam') },
    ...teams.map((x) => ({ value: x.id, label: x.name })),
  ];
  const roleOptions = [
    ...ROLES.map((r) => ({ value: r, label: tSettings(`team_role_${r}`) })),
    ...customRoles
      .filter((r) => ROLES.includes(r.baseRole as ScimMappedRole))
      .map((r) => ({ value: `custom:${r.id}`, label: r.name })),
  ];
  const teamLabel = teamOptions.find((o) => o.value === team)?.label ?? t('noTeam');
  const roleLabel = roleOptions.find((o) => o.value === role)?.label ?? '';

  async function save() {
    if (baseRole === 'admin' && !confirmAdmin) {
      setConfirmAdmin(true);
      return;
    }
    setSaving(true);
    try {
      const input = {
        teamId: team === NO_TEAM ? null : team,
        role: baseRole,
        customRoleId: custom?.id ?? null,
        priority,
      };
      const result = onSave
        ? await onSave(input)
        : await saveScimGroupMapping({ groupId: group.id, ...input });
      if ('error' in result) {
        toast.error(t(`errors.${MAPPING_ERRORS.has(result.code) ? result.code : 'failed'}`));
        return;
      }
      toast.success(t('saved', { name: group.displayName }));
      onSaved();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-slot="scim-mapping-dialog">
        <DialogHeader>
          <DialogTitle>{t('dialog.title', { name: group.displayName })}</DialogTitle>
          <DialogDescription>{t('dialog.description', { count: group.members })}</DialogDescription>
        </DialogHeader>
        {confirmAdmin ? (
          <div
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
            data-slot="scim-admin-confirm"
          >
            <p className="font-medium">{t('dialog.adminTitle')}</p>
            <p>{t('dialog.adminText', { count: group.members })}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="scim-map-team">{t('dialog.team')}</Label>
                <Select
                  items={teamOptions}
                  value={team}
                  onValueChange={(v: string | null) => v && setTeam(v)}
                >
                  <SelectTrigger id="scim-map-team" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {teamOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="scim-map-role">{t('dialog.role')}</Label>
                <Select
                  items={roleOptions}
                  value={role}
                  onValueChange={(v: string | null) => v && setRole(v)}
                >
                  <SelectTrigger id="scim-map-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('dialog.adminHint')}</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="scim-map-order">{t('dialog.order')}</Label>
              <Input
                id="scim-map-order"
                type="number"
                min={1}
                max={1000}
                className="w-24"
                value={order}
                onChange={(e) => setOrder(e.target.value)}
                aria-invalid={!orderValid || orderTaken}
              />
              <p
                className={cn('text-xs', orderTaken ? 'text-destructive' : 'text-muted-foreground')}
              >
                {orderTaken ? t('errors.priority_taken') : t('dialog.orderHint')}
              </p>
            </div>
          </div>
        )}
        <DialogFooter className="items-center">
          <span className="me-auto text-xs text-muted-foreground" data-slot="scim-mapping-summary">
            {team === NO_TEAM
              ? t('dialog.summaryNoTeam', { count: group.members, role: roleLabel })
              : t('dialog.summary', { count: group.members, role: roleLabel, team: teamLabel })}
          </span>
          <DialogClose render={<Button variant="outline" disabled={saving} />}>
            {t('dialog.cancel')}
          </DialogClose>
          <Button onClick={save} disabled={saving || !orderValid || orderTaken}>
            {saving && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
            {confirmAdmin ? t('dialog.confirmAdmin') : t('dialog.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── The sync log ───────────────────────────────────────────────────────────

const KNOWN_EVENTS = new Set([
  'token_created',
  'token_replaced',
  'token_revoked',
  'user_created',
  'user_updated',
  'user_deactivated',
  'user_reactivated',
  'user_deleted',
  'user_skipped',
  'user_linked',
  'group_created',
  'group_updated',
  'group_deleted',
  'group_members_added',
  'group_members_removed',
  'access_changed',
  'sync_finished',
  'sync_failed',
  'sync_paused',
]);
const KNOWN_REASONS = new Set([
  'other_domain',
  'last_admin',
  // A Google Workspace sync that stopped or waits (#3701).
  'many_removals',
  'not_authorized',
  'not_configured',
  'rate_limited',
  'unreachable',
  'no_sso',
  'too_many',
]);

export function ScimSyncLog({ version }: { version: number }) {
  const t = useTranslations('settings.scim.log');
  const tSettings = useTranslations('settings');
  const format = useFormatter();
  const [log, setLog] = useState<ScimLog | null>(null);
  const [problemsOnly, setProblemsOnly] = useState(false);

  useEffect(() => {
    let live = true;
    getScimLog()
      .then((value) => live && setLog(value ?? { entries: [], problems: 0 }))
      .catch(() => live && setLog({ entries: [], problems: 0 }));
    return () => {
      live = false;
    };
  }, [version]);

  const result = useCallback(
    (entry: ScimLogEntry): string => {
      if (entry.outcome !== 'ok') {
        return t(
          `reasons.${entry.reason && KNOWN_REASONS.has(entry.reason) ? entry.reason : 'other'}`,
        );
      }
      switch (entry.event) {
        case 'user_deactivated':
        case 'user_deleted':
          return t('results.removed');
        case 'group_members_added':
        case 'group_members_removed':
        case 'group_created':
          return t('results.people', { count: entry.count ?? 0 });
        case 'token_created':
        case 'token_replaced':
        case 'token_revoked':
          return entry.lastFour
            ? t('results.token', { lastFour: entry.lastFour })
            : t('results.done');
        case 'sync_finished':
          return entry.sync
            ? t('results.sync', {
                added: entry.sync.added,
                removed: entry.sync.removed,
                changed: entry.sync.changed,
              })
            : t('results.done');
        case 'access_changed': {
          const role = entry.roleName ?? (entry.role ? tSettings(`team_role_${entry.role}`) : '');
          return entry.teamName
            ? t('results.access', { role, team: entry.teamName })
            : t('results.accessNoTeam', { role });
        }
        default:
          return t('results.done');
      }
    },
    [t, tSettings],
  );

  const entries = (log?.entries ?? []).filter((e) => !problemsOnly || e.outcome !== 'ok');
  const when = (at: string) =>
    format.dateTime(new Date(at), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <Card data-slot="scim-log" className="gap-0 py-0">
      <CardHeader className="flex flex-row items-center gap-2 border-b px-4 py-3">
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t('title')}
          <InfoTip label={t('title')} text={[t('tip'), t('tipAdmins')]} />
        </CardTitle>
        <span className="ms-auto flex rounded-md border p-0.5" role="group" aria-label={t('title')}>
          <Button
            size="xs"
            variant={problemsOnly ? 'ghost' : 'secondary'}
            aria-pressed={!problemsOnly}
            onClick={() => setProblemsOnly(false)}
          >
            {t('all')}
          </Button>
          <Button
            size="xs"
            variant={problemsOnly ? 'secondary' : 'ghost'}
            aria-pressed={problemsOnly}
            onClick={() => setProblemsOnly(true)}
          >
            {t('problems')}
            <span className="ms-1 text-muted-foreground tabular-nums">{log?.problems ?? 0}</span>
          </Button>
        </span>
      </CardHeader>
      <CardContent className="px-0">
        {log === null ? (
          <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('loading')}
          </p>
        ) : entries.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {problemsOnly ? t('noProblems') : t('empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-4">{t('columns.when')}</TableHead>
                  <TableHead>{t('columns.event')}</TableHead>
                  <TableHead>{t('columns.who')}</TableHead>
                  <TableHead className="pe-4">{t('columns.result')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id} data-outcome={entry.outcome}>
                    <TableCell className="ps-4 text-xs whitespace-nowrap text-muted-foreground">
                      {when(entry.at)}
                    </TableCell>
                    <TableCell className="text-sm">
                      <span className="flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            entry.outcome === 'ok' && 'bg-emerald-500 dark:bg-emerald-400',
                            entry.outcome === 'skipped' && 'bg-amber-500 dark:bg-amber-400',
                            entry.outcome === 'failed' && 'bg-red-500 dark:bg-red-400',
                          )}
                        />
                        {t(`events.${KNOWN_EVENTS.has(entry.event) ? entry.event : 'other'}`)}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-56 truncate text-sm">
                      {entry.who ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="pe-4 text-sm whitespace-normal text-muted-foreground">
                      {result(entry)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
