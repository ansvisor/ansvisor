'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useRouter } from '@/i18n/navigation';
import { savePromptWriting } from '@/lib/actions/staff-prompt-writing';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  MAX_WRITING,
  WRITING_SOURCES,
  writingFromInput,
  type PromptWritingState,
} from '@/lib/staff-prompt-writing';
import { Count, useUsd } from '../_usage';

/**
 * The prompts AI writes for the workspace (00765; owner, 2026-12-28): this
 * month's count against its allowance, by source with what it cost us, and
 * staff's hand on it: writing on or off, its own monthly number and extra
 * until the count starts again, saved with one button.
 */
export function PromptWritingCard({
  accountId,
  state,
}: {
  accountId: string;
  state: PromptWritingState;
}) {
  const t = useTranslations('staffAccounts.promptWriting');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const usd = useUsd();
  const { settings, planMonthly, bySource, resetsAt } = state;
  const [enabled, setEnabled] = useState(settings.enabled);
  const [monthly, setMonthly] = useState(settings.monthly?.toString() ?? '');
  const [extra, setExtra] = useState(settings.extra > 0 ? settings.extra.toString() : '');
  const [saving, setSaving] = useState(false);
  const rows = WRITING_SOURCES.map((source) => ({ source, ...bySource[source] }));
  const used = rows.reduce((sum, row) => sum + row.prompts, 0);
  const cost = rows.reduce((sum, row) => sum + row.costUsd, 0);

  async function save() {
    const next = {
      enabled,
      monthly: writingFromInput(monthly, null),
      extra: writingFromInput(extra, 0),
    };
    if (next.monthly === undefined || next.extra === undefined) {
      toast.error(t('invalid', { max: MAX_WRITING }));
      return;
    }
    setSaving(true);
    try {
      const result = await savePromptWriting(accountId, next);
      if (!result.ok) {
        toast.error(tErrors(result.reason));
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="staff-prompt-writing">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm">
          {t('used', {
            used: formatNumber(used),
            limit: formatNumber((settings.monthly ?? planMonthly) + settings.extra),
            date: formatDate(resetsAt),
          })}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('source')}</TableHead>
              <TableHead className="text-end">{t('prompts')}</TableHead>
              <TableHead className="text-end">{t('cost')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.source} data-source={row.source}>
                <TableCell>{t(`sources.${row.source}`)}</TableCell>
                <TableCell className="text-end">
                  <Count value={row.prompts} />
                </TableCell>
                <TableCell className="text-end tabular-nums">{usd(row.costUsd)}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-medium" data-source="total">
              <TableCell>{t('total')}</TableCell>
              <TableCell className="text-end">
                <Count value={used} />
              </TableCell>
              <TableCell className="text-end tabular-nums">{usd(cost)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="staff-writing-monthly">{t('monthly')}</Label>
            <Input
              id="staff-writing-monthly"
              inputMode="numeric"
              value={monthly}
              onChange={(event) => setMonthly(event.target.value)}
              placeholder={t('planDefault', { count: planMonthly })}
              className="h-8 w-40"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="staff-writing-extra">{t('extra')}</Label>
            <Input
              id="staff-writing-extra"
              inputMode="numeric"
              value={extra}
              onChange={(event) => setExtra(event.target.value)}
              placeholder="0"
              className="h-8 w-28"
            />
          </div>
          <div className="flex h-8 items-center gap-1.5" role="group" aria-label={t('title')}>
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                disabled={saving}
                aria-pressed={enabled === on}
                onClick={() => setEnabled(on)}
                className={cn(
                  'h-7 rounded-full px-2.5 text-xs disabled:cursor-not-allowed',
                  enabled === on ? SEGMENT_ON : SEGMENT_OFF,
                )}
              >
                {on ? t('on') : t('off')}
              </button>
            ))}
          </div>
          <Button size="sm" className="ms-auto" disabled={saving} onClick={() => void save()}>
            {t('save')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('note', { date: formatDate(resetsAt) })}</p>
      </CardContent>
    </Card>
  );
}
