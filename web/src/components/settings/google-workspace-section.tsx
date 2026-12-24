'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { InfoTip } from '@/components/settings/info-tip';
import {
  MappingDialog,
  type ScimCustomRoleOption,
  type ScimTeamOption,
} from '@/components/settings/scim-groups';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  connectGoogleWorkspace,
  disconnectGoogleWorkspace,
  getGoogleWorkspaceGroups,
  pickGoogleGroup,
  syncGoogleWorkspaceNow,
  unpickGoogleGroup,
  type GoogleGroupView,
  type GoogleRefusalCode,
  type GoogleWorkspaceSettings,
} from '@/lib/actions/google-workspace';
import type { ScimGroupView, ScimMappedRole } from '@/lib/actions/scim';
import { cn } from '@/lib/utils';

/**
 * Settings › Team & access › Provisioning: Google Workspace (#3701, the
 * approved mockup, screens B–G). An Admin connects the workspace's Google
 * directory (a super admin gives Ansvisor's service account a read-only
 * admin role), ticks the groups whose people get Ansvisor and maps each to a
 * team and a role, and sees the hourly sync: when it last ran, and why it
 * stopped or waits. Admins of a plan with company sign-in only, as the tab is.
 */

/** The Admin console pages the setup steps name. */
const ADMIN_ROLES_URL = 'https://admin.google.com/ac/roles';
const ACCOUNT_SETTINGS_URL = 'https://admin.google.com/ac/accountsettings';

/** The refusals with words of their own; any other says "failed". */
const REFUSALS = new Set<GoogleRefusalCode>([
  'plan',
  'no_sso',
  'scim_token',
  'not_configured',
  'invalid',
  'not_authorized',
  'not_found',
  'rate_limited',
  'unreachable',
  'connected',
  'not_connected',
  'busy',
]);
const refusalKey = (code: string) =>
  `errors.${REFUSALS.has(code as GoogleRefusalCode) ? code : 'failed'}`;

/** The badge-and-dot colours of a sync's state, as the page's other statuses. */
const OK_BADGE =
  'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400';
const WARN_BADGE =
  'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-400';
const BAD_BADGE =
  'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400';

export function GoogleMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border text-[11px] font-bold text-muted-foreground',
        className,
      )}
    >
      G
    </span>
  );
}

// ─── Choosing a source ──────────────────────────────────────────────────────

/** Screen B: where people come from, before either is set up. */
export function ProvisioningSourceCard({
  onScim,
  onGoogle,
}: {
  onScim: () => void;
  onGoogle: () => void;
}) {
  const t = useTranslations('settings.scim.google');
  return (
    <Card data-slot="provisioning-source">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{t('source.title')}</CardTitle>
          <Badge variant="outline" className="ms-auto text-muted-foreground">
            {t('notSetUp')}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col items-start gap-2 rounded-lg border p-3.5">
            <p className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden />
              {t('source.scim')}
            </p>
            <p className="text-xs text-muted-foreground">{t('source.scimText')}</p>
            <Button size="sm" variant="outline" onClick={onScim}>
              <KeyRound className="me-1 h-3.5 w-3.5" aria-hidden />
              {t('source.scimButton')}
            </Button>
          </div>
          <div className="flex flex-col items-start gap-2 rounded-lg border p-3.5">
            <p className="flex items-center gap-2 text-sm font-medium">
              <GoogleMark />
              {t('source.google')}
            </p>
            <p className="text-xs text-muted-foreground">{t('source.googleText')}</p>
            <Button size="sm" onClick={onGoogle}>
              {t('source.googleButton')}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t('source.one')}</p>
      </CardContent>
    </Card>
  );
}

// ─── Connecting ─────────────────────────────────────────────────────────────

/** Screen C: the three steps in the Google Admin console, then the customer ID. */
export function GoogleConnectDialog({
  serviceAccount,
  onClose,
  onConnected,
}: {
  serviceAccount: string;
  onClose: () => void;
  onConnected: () => void;
}) {
  const t = useTranslations('settings.scim.google');
  const caughtError = useCaughtErrorText();
  const [customerId, setCustomerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const valid = /^[A-Za-z0-9]{5,20}$/.test(customerId.trim());

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(serviceAccount);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  async function connect() {
    setBusy(true);
    setRefused(null);
    try {
      const result = await connectGoogleWorkspace(customerId.trim());
      if ('error' in result) {
        setRefused(result.code);
        return;
      }
      toast.success(t('connected', { count: result.groups }));
      onConnected();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setBusy(false);
    }
  }

  const strong = (chunks: React.ReactNode) => (
    <span className="font-medium text-foreground">{chunks}</span>
  );
  const step = (n: number, title: string, body: React.ReactNode) => (
    <li className="flex items-start gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-sm font-medium">{title}</p>
        <div className="text-xs text-muted-foreground">{body}</div>
      </div>
    </li>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl" data-slot="google-connect-dialog">
        <DialogHeader>
          <DialogTitle>{t('connect.title')}</DialogTitle>
          <DialogDescription>{t('connect.description')}</DialogDescription>
        </DialogHeader>
        <ol className="space-y-4">
          {step(
            1,
            t('connect.step1'),
            <p>
              {t.rich('connect.step1Text', {
                b: strong,
                link: (chunks) => (
                  <a
                    href={ADMIN_ROLES_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-foreground underline underline-offset-2"
                  >
                    {chunks}
                  </a>
                ),
              })}
            </p>,
          )}
          {step(
            2,
            t('connect.step2'),
            <>
              <p>{t.rich('connect.step2Text', { b: strong })}</p>
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-1.5">
                <code
                  className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                  data-slot="google-service-account"
                >
                  {serviceAccount}
                </code>
                <Button size="icon-xs" variant="ghost" aria-label={t('copyAccount')} onClick={copy}>
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            </>,
          )}
          {step(
            3,
            t('connect.step3'),
            <>
              <p>
                {t.rich('connect.step3Text', {
                  link: (chunks) => (
                    <a
                      href={ACCOUNT_SETTINGS_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-foreground underline underline-offset-2"
                    >
                      {chunks}
                    </a>
                  ),
                })}
              </p>
              <Input
                aria-label={t('connect.customerId')}
                placeholder="C01ab2cd3"
                className="w-52 font-mono"
                value={customerId}
                maxLength={20}
                onChange={(e) => setCustomerId(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && valid && !busy && void connect()}
              />
            </>,
          )}
        </ol>
        {refused && (
          <div
            role="alert"
            className="flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden
            />
            <p>{t(refusalKey(refused))}</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t('connect.takeBack')}</p>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>
            {t('cancel')}
          </DialogClose>
          <Button onClick={connect} disabled={busy || !valid}>
            {busy && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
            {t('connect.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── The connection ─────────────────────────────────────────────────────────

type Connection = NonNullable<GoogleWorkspaceSettings['connection']>;

/** Screens D–F: the connection, its sync, and why it stopped or waits. */
export function GoogleConnectionCard({
  connection,
  onChanged,
  onOpenConnect,
}: {
  connection: Connection;
  onChanged: () => void;
  /** Opens the setup steps again, when Google refuses. */
  onOpenConnect?: () => void;
}) {
  const t = useTranslations('settings.scim.google');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const caughtError = useCaughtErrorText();
  const [busy, setBusy] = useState<'sync' | 'confirm' | 'disconnect' | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const { status } = connection;
  const ago = (at: string) => format.relativeTime(new Date(at), now);

  async function sync(confirmRemovals = false) {
    setBusy(confirmRemovals ? 'confirm' : 'sync');
    try {
      const result = await syncGoogleWorkspaceNow({ confirmRemovals });
      if ('error' in result) toast.error(t(refusalKey(result.code)));
      else if (!result.ok) toast.warning(t('paused.title', { count: result.removals }));
      else
        toast.success(
          t('synced', { added: result.added, removed: result.removed, changed: result.changed }),
        );
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    setBusy('disconnect');
    try {
      const result = await disconnectGoogleWorkspace();
      if ('error' in result) toast.error(t(refusalKey(result.code)));
      else toast.success(t('disconnected'));
      setConfirmDisconnect(false);
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setBusy(null);
    }
  }

  const badge =
    status === 'failed' ? (
      <Badge variant="outline" data-status="failed" className={BAD_BADGE}>
        <AlertTriangle aria-hidden />
        {t('status.failed')}
      </Badge>
    ) : status === 'paused' ? (
      <Badge variant="outline" data-status="paused" className={WARN_BADGE}>
        <AlertTriangle aria-hidden />
        {t('status.paused')}
      </Badge>
    ) : status === 'pending' ? (
      <Badge variant="outline" data-status="pending" className={WARN_BADGE}>
        {t('status.pending')}
      </Badge>
    ) : (
      <Badge variant="outline" data-status="ok" className={OK_BADGE}>
        <CheckCircle2 aria-hidden />
        {t('status.ok')}
      </Badge>
    );

  const when =
    status === 'pending'
      ? t('when.pending')
      : status === 'ok' && connection.lastSyncAt
        ? t('when.ok', { time: ago(connection.lastSyncAt) })
        : connection.lastSuccessAt
          ? t('when.lastGood', { time: ago(connection.lastSuccessAt) })
          : t('when.never');

  const date = (at: string) => format.dateTime(new Date(at), { month: 'short', day: 'numeric' });
  const facts: [string, React.ReactNode][] = [
    [
      t('facts.customerId'),
      <span key="customerId" className="font-mono">
        {connection.customerId}
      </span>,
    ],
    [t('facts.people'), status === 'pending' ? '—' : connection.people],
    [
      t('facts.connected'),
      connection.connectedByName
        ? t('facts.connectedBy', {
            date: date(connection.connectedAt),
            name: connection.connectedByName,
          })
        : date(connection.connectedAt),
    ],
  ];

  return (
    <Card data-slot="google-connection">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex items-center gap-2">
            <GoogleMark />
            {t('title')}
          </CardTitle>
          {badge}
          <span className="text-xs text-muted-foreground" data-slot="google-sync-when">
            {when}
          </span>
          <span className="ms-auto flex items-center gap-1">
            {status !== 'pending' && (
              <Button size="sm" variant="outline" onClick={() => sync()} disabled={busy !== null}>
                {busy === 'sync' ? (
                  <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <RefreshCw className="me-1 h-3.5 w-3.5" aria-hidden />
                )}
                {t('syncNow')}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button size="icon-sm" variant="ghost" aria-label={t('more')} />}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onClick={() => setConfirmDisconnect(true)}>
                  {t('disconnect')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {status === 'failed' && (
          <div
            role="alert"
            data-slot="google-sync-failed"
            className="flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden
            />
            <div className="space-y-2">
              <p className="font-medium">{t('failed.title')}</p>
              <p>
                {t(
                  `failed.${connection.lastError === 'not_authorized' || connection.lastError === 'no_sso' ? connection.lastError : 'other'}`,
                )}{' '}
                {t('failed.nothingChanged')}
              </p>
              <span className="flex flex-wrap gap-2">
                {connection.lastError === 'not_authorized' && onOpenConnect && (
                  <Button size="sm" variant="outline" onClick={onOpenConnect}>
                    {t('failed.checkSetup')}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => sync()} disabled={busy !== null}>
                  <RefreshCw className="me-1 h-3.5 w-3.5" aria-hidden />
                  {t('failed.retry')}
                </Button>
              </span>
            </div>
          </div>
        )}
        {status === 'paused' && (
          <div
            role="alert"
            data-slot="google-sync-paused"
            className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500"
              aria-hidden
            />
            <div className="space-y-2">
              <p className="font-medium">
                {t('paused.title', { count: connection.pendingRemovals ?? 0 })}
              </p>
              <p>{t('paused.text')}</p>
              <span className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => sync(true)} disabled={busy !== null}>
                  {busy === 'confirm' && (
                    <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                  )}
                  {t('paused.confirm', { count: connection.pendingRemovals ?? 0 })}
                </Button>
              </span>
              <p className="text-xs opacity-80">{t('paused.keep')}</p>
            </div>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0 space-y-0.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-start justify-between gap-3 border-t pt-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t('removed')}</p>
            <p className="text-sm text-muted-foreground">{t('removedText')}</p>
          </div>
          <Badge variant="outline">{t('removeAccess')}</Badge>
        </div>
      </CardContent>

      <Dialog
        open={confirmDisconnect}
        onOpenChange={(open) => !open && setConfirmDisconnect(false)}
      >
        <DialogContent className="sm:max-w-md" data-slot="google-disconnect-dialog">
          <DialogHeader>
            <DialogTitle>{t('disconnectDialog.title')}</DialogTitle>
            <DialogDescription>{t('disconnectDialog.description')}</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1.5 ps-5 text-sm">
            <li>{t('disconnectDialog.keep', { count: connection.people })}</li>
            <li>{t('disconnectDialog.nobody')}</li>
            <li>{t('disconnectDialog.role')}</li>
          </ul>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy !== null} />}>
              {t('cancel')}
            </DialogClose>
            <Button variant="destructive" onClick={disconnect} disabled={busy !== null}>
              {busy === 'disconnect' && (
                <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />
              )}
              {t('disconnect')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ─── Picking groups ─────────────────────────────────────────────────────────

const asScimGroup = (g: GoogleGroupView): ScimGroupView => ({
  id: g.picked?.groupId ?? `google:${g.googleId}`,
  displayName: g.name,
  members: g.members,
  mapping: g.picked
    ? {
        teamId: g.picked.teamId,
        role: g.picked.role,
        customRoleId: g.picked.customRoleId,
        priority: g.picked.priority,
      }
    : null,
});

/** The groups table itself, with no reads of its own. */
export function GoogleGroupsTable({
  groups,
  teams,
  customRoles,
  busy,
  onPick,
  onUnpick,
}: {
  groups: GoogleGroupView[];
  teams: ScimTeamOption[];
  customRoles: ScimCustomRoleOption[];
  busy: string | null;
  onPick: (group: GoogleGroupView) => void;
  onUnpick: (group: GoogleGroupView) => void;
}) {
  const t = useTranslations('settings.scim.google.groups');
  const tGroups = useTranslations('settings.scim.groups');
  const tSettings = useTranslations('settings');
  const teamName = (id: string | null) =>
    id ? (teams.find((team) => team.id === id)?.name ?? null) : null;
  const roleName = (role: ScimMappedRole, customRoleId: string | null) =>
    (customRoleId && customRoles.find((r) => r.id === customRoleId)?.name) ||
    tSettings(`team_role_${role}`);

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10 ps-4">
              <span className="sr-only">{t('use')}</span>
            </TableHead>
            <TableHead>{t('columns.group')}</TableHead>
            <TableHead className="text-end">{tGroups('columns.people')}</TableHead>
            <TableHead>{tGroups('columns.team')}</TableHead>
            <TableHead>{tGroups('columns.role')}</TableHead>
            <TableHead className="text-end">{tGroups('columns.order')}</TableHead>
            <TableHead className="w-12 pe-4">
              <span className="sr-only">{tGroups('edit')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => {
            const picked = group.picked;
            return (
              <TableRow
                key={group.googleId}
                data-google-group={group.googleId}
                className={cn(!picked && 'text-muted-foreground')}
              >
                <TableCell className="ps-4">
                  {busy === group.googleId ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Checkbox
                      checked={Boolean(picked)}
                      aria-label={t(picked ? 'unpickLabel' : 'pickLabel', { name: group.name })}
                      disabled={busy !== null}
                      onCheckedChange={() => (picked ? onUnpick(group) : onPick(group))}
                    />
                  )}
                </TableCell>
                <TableCell className="max-w-72 text-sm">
                  <span className={cn('block truncate font-medium', picked && 'text-foreground')}>
                    {group.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {group.email}
                  </span>
                </TableCell>
                <TableCell className="text-end text-sm tabular-nums">{group.members}</TableCell>
                <TableCell className="text-sm">
                  {picked ? (
                    (teamName(picked.teamId) ?? (
                      <span className="text-muted-foreground">{tGroups('noTeam')}</span>
                    ))
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-sm">
                  {picked ? (
                    roleName(picked.role, picked.customRoleId)
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-end text-sm tabular-nums">
                  {picked?.priority ?? ''}
                </TableCell>
                <TableCell className="pe-4 text-end">
                  {picked && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={tGroups('editLabel', { name: group.name })}
                      disabled={busy !== null}
                      onClick={() => onPick(group)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** Screen D/E: Google's groups, read from Google, with the ones picked. */
export function GoogleGroupsCard({
  pending,
  teams,
  customRoles,
  version,
  onChanged,
}: {
  /** Connected, not synced yet: offers the first sync. */
  pending: boolean;
  teams: ScimTeamOption[];
  customRoles: ScimCustomRoleOption[];
  version: number;
  onChanged: () => void;
}) {
  const t = useTranslations('settings.scim.google');
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const { guard } = useUpgradeGate();
  const [groups, setGroups] = useState<GoogleGroupView[] | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<GoogleGroupView | null>(null);
  const [unpicking, setUnpicking] = useState<GoogleGroupView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let live = true;
    getGoogleWorkspaceGroups()
      .then((result) => {
        if (!live) return;
        if (result && 'error' in result) {
          setRefused(result.code);
          setGroups([]);
        } else {
          setRefused(null);
          setGroups(result?.groups ?? []);
        }
      })
      .catch(() => live && setGroups([]));
    return () => {
      live = false;
    };
  }, [version]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (groups ?? []).filter(
      (g) => !q || g.name.toLowerCase().includes(q) || g.email.includes(q),
    );
  }, [groups, query]);
  const picked = (groups ?? []).filter((g) => g.picked);
  const scimGroups = (groups ?? []).map(asScimGroup);

  async function unpick(group: GoogleGroupView) {
    if (!group.picked) return;
    setBusy(group.googleId);
    try {
      const result = await unpickGoogleGroup(group.picked.groupId);
      if ('error' in result) toast.error(t(refusalKey(result.code)));
      else toast.success(t('groups.unpicked', { name: group.name }));
      setUnpicking(null);
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setBusy(null);
    }
  }

  async function firstSync() {
    setSyncing(true);
    try {
      const result = await syncGoogleWorkspaceNow();
      if ('error' in result) toast.error(t(refusalKey(result.code)));
      else if (result.ok)
        toast.success(
          t('synced', { added: result.added, removed: result.removed, changed: result.changed }),
        );
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setSyncing(false);
    }
  }

  const change = (fn: () => void) => guard(fn, { action: tActions('changeScim') })();

  return (
    <Card data-slot="google-groups" className="gap-0 py-0">
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 border-b px-4 py-3">
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t('groups.title')}
          <InfoTip
            label={t('groups.title')}
            text={[t('groups.tipPick'), t('groups.tipOrder'), t('groups.tipLeave')]}
          />
        </CardTitle>
        {groups && groups.length > 0 && (
          <span className="ms-auto text-xs text-muted-foreground">
            {t('groups.count', { picked: picked.length, count: groups.length })}
          </span>
        )}
      </CardHeader>
      <CardContent className="px-0">
        {groups === null ? (
          <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('groups.loading')}
          </p>
        ) : refused ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t(refusalKey(refused))}</p>
        ) : groups.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t('groups.empty')}</p>
        ) : (
          <>
            <div className="px-4 pt-3 pb-1">
              <div className="relative max-w-72">
                <Search
                  className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  aria-label={t('groups.search')}
                  placeholder={t('groups.search')}
                  className="h-8 ps-8"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>
            <GoogleGroupsTable
              groups={shown}
              teams={teams}
              customRoles={customRoles}
              busy={busy}
              onPick={(group) => change(() => setEditing(group))}
              onUnpick={(group) => change(() => setUnpicking(group))}
            />
          </>
        )}
      </CardContent>
      {pending && picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3">
          <span className="me-auto text-xs text-muted-foreground">{t('groups.firstSync')}</span>
          <Button size="sm" onClick={() => change(() => void firstSync())} disabled={syncing}>
            {syncing && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
            {t('syncNow')}
          </Button>
        </div>
      )}

      {editing && groups && (
        <MappingDialog
          group={asScimGroup(editing)}
          groups={scimGroups}
          teams={teams}
          customRoles={customRoles}
          onClose={() => setEditing(null)}
          onSave={(input) => pickGoogleGroup({ googleId: editing.googleId, ...input })}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}

      <Dialog open={unpicking !== null} onOpenChange={(open) => !open && setUnpicking(null)}>
        <DialogContent className="sm:max-w-md" data-slot="google-unpick-dialog">
          <DialogHeader>
            <DialogTitle>{t('groups.unpickTitle', { name: unpicking?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('groups.unpickText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy !== null} />}>
              {t('cancel')}
            </DialogClose>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={() => unpicking && void unpick(unpicking)}
            >
              {busy !== null && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
              {t('groups.unpick')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
