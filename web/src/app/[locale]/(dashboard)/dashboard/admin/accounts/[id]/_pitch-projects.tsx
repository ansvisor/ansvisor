'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DotBadge } from '@/components/ui/dot-badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useRouter } from '@/i18n/navigation';
import {
  deletePitchProject,
  endPitchProject,
  extendPitchProject,
} from '@/lib/actions/staff-pitch-projects';
import { formatDate } from '@/lib/format';
import { PITCH_EXTENSION_DAYS } from '@/lib/pitch-projects';
import {
  staffPitchActions,
  staffPitchDeletesAt,
  staffPitchState,
  type StaffPitch,
} from '@/lib/staff-pitches';

type Action = 'extend' | 'end' | 'delete';

const RUN: Record<Action, typeof extendPitchProject> = {
  extend: extendPitchProject,
  end: endPitchProject,
  delete: deletePitchProject,
};

const TONE = {
  running: 'blue',
  ended: 'amber',
  converted: 'green',
  deleted: 'muted',
} as const;

/**
 * Pitch projects (00677, the owner's mockup G): the workspace's pitches on
 * its staff page, newest first, each with its state and dates. Staff extend
 * one once by PITCH_EXTENSION_DAYS, end a running one now, or delete one now,
 * each after a confirmation; converted and deleted ones are history.
 */
export function PitchProjectsCard({
  accountId,
  pitches,
}: {
  accountId: string;
  pitches: StaffPitch[];
}) {
  const t = useTranslations('staffAccounts.pitches');
  const tConfirm = useTranslations('staffAccounts.confirm');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [pending, setPending] = useState<{ pitch: StaffPitch; action: Action } | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (!pending) return;
    const { pitch, action } = pending;
    setBusy(true);
    try {
      const result = await RUN[action](accountId, pitch.id);
      if (!result.ok) {
        toast.error(
          result.reason === 'not_found'
            ? t('notFound')
            : result.reason === 'not_allowed'
              ? t('notAllowed')
              : tErrors('invalid'),
        );
        return;
      }
      toast.success(t(`done.${action}`, { brand: pitch.brandName }));
      setPending(null);
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-slot="staff-pitch-projects">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-baseline gap-x-2">
          {t('title')}
          <span className="text-sm font-normal text-muted-foreground">{t('subtitle')}</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {pitches.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.pitch')}</TableHead>
                <TableHead>{t('columns.state')}</TableHead>
                <TableHead>{t('columns.started')}</TableHead>
                <TableHead>{t('columns.ends')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('actionsLabel')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pitches.map((pitch) => {
                const state = staffPitchState(pitch);
                const can = staffPitchActions(pitch);
                return (
                  <TableRow key={pitch.id} data-pitch-id={pitch.id}>
                    <TableCell>
                      <p className="font-medium">{pitch.brandName}</p>
                      <p className="text-xs text-muted-foreground">{pitch.domain}</p>
                    </TableCell>
                    <TableCell>
                      <DotBadge tone={TONE[state]} data-slot="staff-pitch-state">
                        {t(`state.${state}`)}
                      </DotBadge>
                      {pitch.extendedAt && (
                        <p className="mt-1 text-xs text-muted-foreground">{t('extendedOnce')}</p>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDate(pitch.startedAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {state === 'running'
                        ? formatDate(pitch.expiresAt)
                        : state === 'ended'
                          ? t('deletes', {
                              date: formatDate(staffPitchDeletesAt(pitch).toISOString()),
                            })
                          : state === 'converted'
                            ? formatDate(pitch.convertedAt)
                            : formatDate(pitch.deletedAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        {can.extend && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-action="staff-pitch.extend"
                            onClick={() => setPending({ pitch, action: 'extend' })}
                          >
                            {t('extend', { days: PITCH_EXTENSION_DAYS })}
                          </Button>
                        )}
                        {can.end && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-action="staff-pitch.end"
                            onClick={() => setPending({ pitch, action: 'end' })}
                          >
                            {t('end')}
                          </Button>
                        )}
                        {can.delete && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-destructive"
                            data-action="staff-pitch.delete"
                            onClick={() => setPending({ pitch, action: 'delete' })}
                          >
                            {t('delete')}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <Dialog open={pending !== null} onOpenChange={(open) => !open && !busy && setPending(null)}>
        <DialogContent data-slot="staff-pitch-dialog">
          {pending && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {t(`confirmTitle.${pending.action}`, { brand: pending.pitch.brandName })}
                </DialogTitle>
                <DialogDescription>
                  {t(`confirmBody.${pending.action}`, { days: PITCH_EXTENSION_DAYS })}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setPending(null)}
                >
                  {tConfirm('cancel')}
                </Button>
                <Button
                  type="button"
                  variant={pending.action === 'extend' ? 'default' : 'destructive'}
                  disabled={busy}
                  data-action="staff-pitch.confirm"
                  onClick={() => void confirm()}
                >
                  {busy
                    ? tConfirm('working')
                    : t(`confirmButton.${pending.action}`, { days: PITCH_EXTENSION_DAYS })}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
