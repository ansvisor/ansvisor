'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import {
  BrandAccessField,
  brandAccessLabel,
  isBrandChoiceComplete,
} from '@/components/settings/brand-access-field';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { percentLabel, type AiUsage } from '@/lib/billing/ai-usage';
import { USAGE_WARNING_RATIO } from '@/lib/content-usage';
import { cn } from '@/lib/utils';
import { Link } from '@/i18n/navigation';
import {
  createTeam,
  deleteTeam,
  setMemberTeam,
  updateTeam,
  type Team,
  type TeamRefusalCode,
  type TeamsView,
} from '@/lib/actions/teams';
import type { BrandAccessChoice, ShareableBrand, TeamMember } from '@/lib/actions/team';

/**
 * Settings › Team & access › Teams (00670, 00672; #3649 part 4a): the
 * workspace's teams, each giving its people its brands on top of their own.
 * Admins make, change and delete them, and put people in one; everyone else
 * reads them. On a plan without teams, a box says which plans have them.
 * Part 4b (00673): a team's AI share, the most of the monthly AI usage its
 * people may use, with how much of it they used this period.
 */

/** The value of "No team" in the Members picker. */
const NO_TEAM = 'none';

/** A refusal in the person's language. */
function useTeamRefusalText() {
  const t = useTranslations('settings.teams.errors');
  return (code: TeamRefusalCode | 'member_not_found') => t(code);
}

/** The shares the teams take, all of them or all but `exceptId`'s. */
export function sharesTaken(teams: Team[], exceptId?: string): number {
  return teams.reduce((sum, x) => sum + (x.id === exceptId ? 0 : (x.aiSharePct ?? 0)), 0);
}

/**
 * How much of a share is used, to a tenth: the team's part of the allowance
 * (byTeam) against its share. Null when the usage isn't read or unlimited.
 */
export function shareUsed(
  usage: AiUsage | null | undefined,
  teamId: string,
  sharePct: number,
): number | null {
  if (!usage || usage.unlimited || !usage.byTeam || sharePct <= 0) return null;
  const part = usage.byTeam.find((x) => x.teamId === teamId)?.percent ?? 0;
  return Math.round((part / sharePct) * 1000) / 10;
}

/** A share's use as a bar and "N% of its share"; amber from 80%, red at 100%. */
function ShareUsedBar({ percent }: { percent: number }) {
  const t = useTranslations('settings.teams');
  const tone =
    percent >= 100 ? 'exhausted' : percent >= USAGE_WARNING_RATIO * 100 ? 'warning' : 'normal';
  return (
    <div className="flex min-w-40 items-center gap-2" data-tone={tone}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full',
            tone === 'exhausted'
              ? 'bg-red-500 dark:bg-red-500'
              : tone === 'warning'
                ? 'bg-amber-500 dark:bg-amber-400'
                : 'bg-primary',
          )}
          style={{ width: `${Math.min(percent, 100)}%` }}
        />
      </div>
      <span
        className={cn(
          'w-28 shrink-0 text-end text-xs tabular-nums',
          tone === 'exhausted'
            ? 'text-red-700 dark:text-red-400'
            : tone === 'warning'
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-muted-foreground',
        )}
      >
        {t('ofShare', { percent: percentLabel(Math.min(percent, 100)) })}
      </span>
    </div>
  );
}

/** The team each person is in, by their id. */
export function teamByMember(view: TeamsView | null): Map<string, Team> {
  const map = new Map<string, Team>();
  for (const team of view?.teams ?? []) {
    for (const id of team.memberIds) map.set(id, team);
  }
  return map;
}

export function TeamsSection({
  view,
  brands,
  members,
  onChanged,
}: {
  view: TeamsView;
  /** The brands an Admin may give a team. */
  brands: ShareableBrand[];
  members: TeamMember[];
  onChanged: () => void;
}) {
  const t = useTranslations('settings.teams');
  const tBrands = useTranslations('settings.teamBrands');
  const tActions = useTranslations('readOnly.actions');
  // A read-only workspace (plan not active): New team opens the upgrade dialog.
  const { guard } = useUpgradeGate();
  const [editing, setEditing] = useState<Team | 'new' | null>(null);
  const { usage } = useAiUsage();

  if (!view.available) {
    return (
      <div
        data-slot="teams-locked"
        className="flex flex-wrap items-start gap-3 rounded-xl border border-dashed bg-muted/30 px-4 py-3.5"
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium">{t('locked.title')}</p>
          <p className="text-sm text-muted-foreground">{t('locked.text')}</p>
        </div>
        <Link
          href="/dashboard/settings/billing"
          className="text-sm font-medium underline-offset-2 hover:underline"
        >
          {t('locked.cta')}
        </Link>
      </div>
    );
  }

  const noTeam = members.filter(
    (m) => !view.teams.some((team) => team.memberIds.includes(m.userId)),
  );
  // Everyone else: what the teams' shares leave, and what they used of it.
  const othersShare = Math.max(0, 100 - sharesTaken(view.teams));
  const teamsPart = (usage?.byTeam ?? []).reduce((sum, x) => sum + x.percent, 0);
  const othersUsed =
    usage && !usage.unlimited && usage.byTeam && othersShare > 0
      ? Math.round((Math.max(0, (usage.percentUsed ?? 0) - teamsPart) / othersShare) * 1000) / 10
      : null;

  return (
    <section
      aria-labelledby="teams-title"
      data-slot="teams"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-1.5">
          <h3 id="teams-title" className="text-sm font-semibold">
            {t('title')}
          </h3>
          <InfoTip label={t('title')} text={[t('lead'), t('leadOne'), t('leadShare')]} />
        </div>
        {view.canManage && (
          <Button
            size="sm"
            variant="outline"
            onClick={guard(() => setEditing('new'), { action: tActions('changeTeams') })}
          >
            <Plus className="me-1 h-4 w-4" />
            {t('newTeam')}
          </Button>
        )}
      </div>

      {view.teams.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          {view.canManage ? t('empty') : t('emptyNotAdmin')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-4">{t('columns.team')}</TableHead>
                <TableHead className="text-end">{t('columns.members')}</TableHead>
                <TableHead>{t('columns.brands')}</TableHead>
                <TableHead className="text-end">{t('columns.aiShare')}</TableHead>
                <TableHead>{t('columns.used')}</TableHead>
                <TableHead className="w-24 pe-4">
                  <span className="sr-only">{t('edit')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.teams.map((team) => (
                <TableRow key={team.id} data-team={team.id}>
                  <TableCell className="max-w-64 ps-4 text-sm font-medium">
                    <span className="block truncate">{team.name}</span>
                  </TableCell>
                  <TableCell className="text-end text-sm tabular-nums">
                    {team.memberIds.length}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {brandAccessLabel(tBrands, team.brands)}
                  </TableCell>
                  <TableCell className="text-end text-sm tabular-nums">
                    {team.aiSharePct === null ? (
                      <span className="text-muted-foreground">{t('noShare')}</span>
                    ) : (
                      `${team.aiSharePct}%`
                    )}
                  </TableCell>
                  <TableCell>
                    <UsedCell
                      used={
                        team.aiSharePct === null ? null : shareUsed(usage, team.id, team.aiSharePct)
                      }
                    />
                  </TableCell>
                  <TableCell className="pe-4 text-end">
                    {view.canManage && (
                      <Button size="xs" variant="ghost" onClick={() => setEditing(team)}>
                        <Pencil className="me-1 h-3.5 w-3.5" />
                        {t('edit')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="text-muted-foreground">
                <TableCell className="ps-4 text-sm">{t('noTeamRow')}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{noTeam.length}</TableCell>
                <TableCell className="text-sm">{t('ownBrands')}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{othersShare}%</TableCell>
                <TableCell>
                  <UsedCell used={othersUsed} />
                </TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}

      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">{t('footnote')}</p>

      {editing && (
        <TeamEditor
          team={editing === 'new' ? null : editing}
          teams={view.teams}
          brands={brands}
          members={members}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

/** A share's use, or a dash when there is none to show. */
function UsedCell({ used }: { used: number | null }) {
  return used === null ? (
    <span className="text-sm text-muted-foreground">—</span>
  ) : (
    <ShareUsedBar percent={used} />
  );
}

function TeamEditor({
  team,
  teams,
  brands,
  members,
  onClose,
  onSaved,
}: {
  team: Team | null;
  teams: Team[];
  brands: ShareableBrand[];
  members: TeamMember[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('settings.teams');
  const caughtError = useCaughtErrorText();
  const refusalText = useTeamRefusalText();
  const [name, setName] = useState(team?.name ?? '');
  const [access, setAccess] = useState<BrandAccessChoice>(
    team?.brands ?? { scope: 'selected', brandIds: [] },
  );
  const [memberIds, setMemberIds] = useState<string[]>(team?.memberIds ?? []);
  // The share as typed: empty for none of its own.
  const [share, setShare] = useState(
    team?.aiSharePct === null || !team ? '' : String(team.aiSharePct),
  );
  const free = Math.max(0, 100 - sharesTaken(teams, team?.id));
  const shareValue = share.trim() === '' ? null : Number(share);
  const shareValid =
    shareValue === null ||
    (Number.isInteger(shareValue) && shareValue >= 1 && shareValue <= Math.min(100, free));
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const teamOf = teamByMember({ teams, available: true, canManage: true });
  const inTeam = members.filter((m) => memberIds.includes(m.userId));
  const addable = members.filter((m) => !memberIds.includes(m.userId));
  const label = (m: TeamMember) => m.fullName || m.email;

  async function save() {
    setBusy('save');
    try {
      const input = { name, brands: access, aiSharePct: shareValue };
      const result = team ? await updateTeam(team.id, input) : await createTeam(input);
      if ('error' in result) {
        toast.error(refusalText(result.code));
        return;
      }
      // Then who is in it: the people added join it (leaving another team), the people taken out leave.
      const before = new Set(team?.memberIds ?? []);
      const changes = [
        ...memberIds.filter((id) => !before.has(id)).map((id) => [id, result.team.id] as const),
        ...[...before].filter((id) => !memberIds.includes(id)).map((id) => [id, null] as const),
      ];
      for (const [userId, teamId] of changes) {
        const moved = await setMemberTeam(userId, teamId);
        if ('error' in moved) {
          toast.error(refusalText(moved.code));
          onSaved();
          return;
        }
      }
      toast.success(team ? t('editor.saved') : t('editor.created'));
      onSaved();
    } catch (error) {
      toast.error(caughtError(error, t('editor.failed')));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!team) return;
    setBusy('delete');
    try {
      const result = await deleteTeam(team.id);
      if ('error' in result) {
        toast.error(refusalText(result.code));
        return;
      }
      toast.success(t('editor.deleted'));
      onSaved();
    } catch (error) {
      toast.error(caughtError(error, t('editor.failed')));
    } finally {
      setBusy(null);
    }
  }

  const addOptions = addable.map((m) => ({ value: m.userId, label: label(m) }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{team ? t('editor.editTitle') : t('editor.newTitle')}</DialogTitle>
          <DialogDescription>{t('editor.description')}</DialogDescription>
        </DialogHeader>

        <div data-guide="team-form" className="max-h-[60vh] space-y-4 overflow-y-auto pe-1">
          <div className="space-y-1.5">
            <Label htmlFor="team-name">{t('editor.name')}</Label>
            <Input
              id="team-name"
              value={name}
              maxLength={60}
              placeholder={t('editor.namePlaceholder')}
              onChange={(e) => setName(e.target.value)}
              disabled={busy !== null}
            />
          </div>

          <BrandAccessField
            brands={brands}
            value={access}
            onChange={setAccess}
            disabled={busy !== null}
          />
          <p className="-mt-2 text-xs text-muted-foreground">{t('editor.brandsHint')}</p>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="team-share">{t('editor.share')}</Label>
              <InfoTip
                label={t('editor.share')}
                text={[t('editor.shareTip'), t('editor.shareTipTotal')]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-24">
                <Input
                  id="team-share"
                  inputMode="numeric"
                  value={share}
                  placeholder={t('editor.sharePlaceholder')}
                  onChange={(e) => setShare(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                  disabled={busy !== null}
                  aria-invalid={!shareValid}
                  aria-describedby="team-share-free"
                  className="pe-7 tabular-nums"
                />
                <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-sm text-muted-foreground">
                  %
                </span>
              </div>
              <span
                id="team-share-free"
                className={cn(
                  'text-xs',
                  shareValid ? 'text-muted-foreground' : 'text-red-700 dark:text-red-400',
                )}
              >
                {t('editor.shareFree', { percent: free })}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t('editor.members')}</Label>
            {inTeam.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5" aria-label={t('editor.members')}>
                {inTeam.map((m) => (
                  <li
                    key={m.userId}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/40 py-0.5 ps-2.5 pe-1 text-xs"
                  >
                    <span className="truncate">{label(m)}</span>
                    <button
                      type="button"
                      className="rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      aria-label={t('editor.removeMember', { name: label(m) })}
                      onClick={() => setMemberIds((ids) => ids.filter((id) => id !== m.userId))}
                      disabled={busy !== null}
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('editor.noMembers')}</p>
            )}
            {addOptions.length > 0 && (
              <Select
                items={addOptions}
                value={null}
                onValueChange={(id) => id && setMemberIds((ids) => [...ids, id as string])}
                disabled={busy !== null}
              >
                <SelectTrigger className="w-full sm:w-72" aria-label={t('editor.addPeople')}>
                  <Plus className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <span className="flex-1 text-start text-muted-foreground">
                    {t('editor.addPeople')}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {addable.map((m) => {
                    const other = teamOf.get(m.userId);
                    return (
                      <SelectItem key={m.userId} value={m.userId}>
                        <span className="truncate">{label(m)}</span>
                        {other && other.id !== team?.id && (
                          <span className="ms-2 text-xs text-muted-foreground">
                            {t('editor.inTeam', { team: other.name })}
                          </span>
                        )}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            )}
            <p className="text-xs text-muted-foreground">{t('editor.oneTeam')}</p>
          </div>

          {team && confirmDelete && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <p>{t('editor.deleteConfirm', { name: team.name, count: team.memberIds.length })}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" onClick={remove} disabled={busy !== null}>
                  {busy === 'delete' && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
                  {t('editor.delete')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  {t('editor.cancel')}
                </Button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="sm:justify-between">
          {team ? (
            <Button
              variant="ghost"
              className="text-red-700 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300"
              onClick={() => setConfirmDelete(true)}
              disabled={busy !== null || confirmDelete}
            >
              <Trash2 className="me-1.5 h-4 w-4" />
              {t('editor.delete')}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <DialogClose render={<Button variant="outline" disabled={busy !== null} />}>
              {t('editor.cancel')}
            </DialogClose>
            <Button
              onClick={save}
              disabled={
                busy !== null ||
                name.trim().length === 0 ||
                !isBrandChoiceComplete(access, false) ||
                !shareValid
              }
            >
              {busy === 'save' && <Loader2 className="me-1.5 h-4 w-4 animate-spin" />}
              {team ? t('editor.save') : t('editor.create')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A member's team in Members: an Admin's picker (No team, or a team), else
 * the team's name.
 */
export function MemberTeamCell({
  member,
  team,
  teams,
  canEdit,
  onChanged,
}: {
  member: TeamMember;
  team: Team | null;
  teams: Team[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('settings.teams');
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const refusalText = useTeamRefusalText();
  // A read-only workspace: a change opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const [pending, setPending] = useState(false);

  if (!canEdit) {
    return team ? (
      <span className="text-sm">{team.name}</span>
    ) : (
      <span className="text-sm text-muted-foreground">{t('noTeam')}</span>
    );
  }

  const options = [
    { value: NO_TEAM, label: t('noTeam') },
    ...teams.map((x) => ({ value: x.id, label: x.name })),
  ];

  async function change(value: string) {
    const next = value === NO_TEAM ? null : value;
    if (next === (team?.id ?? null)) return;
    setPending(true);
    try {
      const result = await setMemberTeam(member.userId, next);
      if ('error' in result) {
        toast.error(refusalText(result.code));
        return;
      }
      toast.success(t('memberTeamChanged'));
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('editor.failed')));
    } finally {
      setPending(false);
    }
  }

  return (
    <Select
      items={options}
      value={team?.id ?? NO_TEAM}
      onValueChange={guard((v: string | null) => v && void change(v), {
        action: tActions('changeTeams'),
      })}
      disabled={pending}
    >
      <SelectTrigger
        size="sm"
        className="h-8 w-40 gap-1.5"
        aria-label={t('memberTeamLabel', { name: member.fullName || member.email })}
      >
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
        <SelectValue className="flex-1 truncate text-start" />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
