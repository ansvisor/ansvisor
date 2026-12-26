'use client';

import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Crosshair, Loader2, Plus, RefreshCw } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@/components/ui/combobox';
import { InfoTip } from '@/components/settings/info-tip';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  aimPromptAtPage,
  getAuditTargetPrompts,
  trackSuggestionForPage,
  type AimedPrompt,
  type FittingSuggestion,
  type TargetPrompts,
  type TargetPromptsRead,
} from '@/lib/actions/audit-target-prompts';
import {
  SUGGESTIONS_SHOWN,
  spotMessage,
  targetCopyKind,
  visibilityText,
} from '@/lib/audit/target-prompts';
import { cn } from '@/lib/utils';

const SUGGESTIONS_HREF = '/dashboard/prompts/suggestions';

/** The answer's colour, with its dark-theme pair, as the page's other states. */
const ANSWER_CLASS = {
  yes: 'text-green-700 dark:text-green-400',
  partly: 'text-amber-700 dark:text-amber-400',
  no: 'text-destructive',
} as const;

/** A label above one of the section's two tables. */
function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{children}</p>
  );
}

/** "Does the page answer it": Yes · H2 "Brands", Partly · missing: size, or No · not on the page. */
function AnswerCell({ row }: { row: AimedPrompt }) {
  const t = useTranslations('audit.targetPrompts.answer');
  if (row.answer === null) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        {t('unknown')}
        <InfoTip label={t('unknownLabel')} text={t('unknownInfo')} />
      </span>
    );
  }
  const spot = spotMessage(row.spot);
  const detail = spot
    ? t(spot.key, spot.values)
    : row.answer === 'no' && row.missing.length === 0
      ? t('notOnPage')
      : null;
  const missing = row.answer !== 'yes' && row.missing.length > 0;
  return (
    <span className="block min-w-0">
      <span className={cn('font-medium', ANSWER_CLASS[row.answer])}>{t(row.answer)}</span>
      {detail && <span className="text-muted-foreground"> · {detail}</span>}
      {missing && (
        <span className="block text-xs text-muted-foreground">
          {t('missing', { words: row.missing.join(', ') })}
        </span>
      )}
    </span>
  );
}

/** Why a suggestion fits the page, in words. */
function useReasonText() {
  const t = useTranslations('audit.targetPrompts.suggested.reason');
  return (reason: FittingSuggestion['reason']) => {
    switch (reason.kind) {
      case 'heading':
        return t('heading', { heading: reason.heading });
      case 'category':
      case 'product':
      case 'topic':
        return t(reason.kind, { label: reason.label });
      default:
        return t(reason.kind);
    }
  };
}

interface PromptOption {
  value: string;
  label: string;
}

/** Pick one of the brand's other tracked prompts and aim it at the page. */
function AimPicker({
  options,
  onAim,
  onCancel,
}: {
  options: PromptOption[];
  onAim: (promptId: string) => Promise<void>;
  onCancel: () => void;
}) {
  const t = useTranslations('audit.targetPrompts.aim');
  const [picked, setPicked] = useState<PromptOption | null>(null);
  const [saving, setSaving] = useState(false);
  const aim = async () => {
    if (!picked) return;
    setSaving(true);
    try {
      await onAim(picked.value);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div
      data-card-image="skip"
      className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2"
    >
      <Combobox
        items={options}
        value={picked}
        onValueChange={(item: PromptOption | null) => setPicked(item)}
      >
        <ComboboxTrigger
          className="min-w-0 flex-1 basis-64"
          aria-label={t('placeholder')}
          title={picked?.label}
        >
          <ComboboxValue placeholder={t('placeholder')} />
        </ComboboxTrigger>
        <ComboboxContent>
          <ComboboxInput placeholder={t('search')} />
          <ComboboxList>
            <ComboboxEmpty>{t('empty')}</ComboboxEmpty>
            <ComboboxCollection>
              {(item: PromptOption) => (
                <ComboboxItem key={item.value} value={item} title={item.label}>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </ComboboxItem>
              )}
            </ComboboxCollection>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <Button size="sm" disabled={!picked || saving} onClick={() => void aim()}>
        {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {t('aim')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        {t('cancel')}
      </Button>
    </div>
  );
}

/** Rows kept for the tables while they load, so nothing below moves when they come. */
function LoadingRows() {
  return (
    <div className="space-y-2" aria-hidden>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

/**
 * A Site Audit page's Target prompts (Action Center plan, PR 6): the
 * tracked prompts aimed at the page, whether it answers each and their
 * visibility, and suggested prompts that fit it, each with Track. Aim at
 * this page links another tracked prompt to it. Nothing waits for AI
 * answers: the lists come from the page and the prompts' words.
 */
export function TargetPromptsSection({ auditId, brandId }: { auditId: string; brandId: string }) {
  const t = useTranslations('audit.targetPrompts');
  const tFailure = useTranslations('apiFailure');
  const tActions = useTranslations('readOnly.actions');
  const tDemandLevel = useTranslations('promptDemand.level');
  const serverError = useServerErrorText();
  const reasonText = useReasonText();
  const { guard } = useUpgradeGate();
  const { canManage } = useUserRole();

  const [read, setRead] = useState<TargetPromptsRead | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [aiming, setAiming] = useState(false);
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const gen = useRef(0);

  const load = useCallback(async () => {
    const mine = ++gen.current;
    const result = await getAuditTargetPrompts(auditId);
    if (mine === gen.current) setRead(result);
  }, [auditId]);

  useEffect(() => {
    setRead(null);
    void load();
    return () => {
      gen.current++;
    };
  }, [load]);

  const { askPlatforms } = usePlatformConfirm();
  const data: TargetPrompts | null = read?.ok ? read.targetPrompts : null;
  const kind = targetCopyKind(data?.siteType);

  const track = async (suggestion: FittingSuggestion) => {
    // The platforms first (owner, 2026-12-23): nothing starts until picked.
    const engines = await askPlatforms(1);
    if (!engines) return;
    setTrackingId(suggestion.suggestionId);
    try {
      const result = await trackSuggestionForPage(
        brandId,
        auditId,
        suggestion.suggestionId,
        engines,
      );
      if ('error' in result) {
        toast.error(t('suggested.trackFailed'), {
          description: serverError(result, result.error),
        });
        return;
      }
      if (result.notLinked) toast.warning(t('suggested.trackedNotLinked'));
      else if (result.waiting) toast.info(t('suggested.trackedWaiting'));
      else toast.success(t('suggested.tracked'));
      await load();
    } catch (err) {
      toast.error(t('suggested.trackFailed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTrackingId(null);
    }
  };

  const aim = async (promptId: string) => {
    try {
      const result = await aimPromptAtPage(brandId, auditId, promptId);
      if ('error' in result) {
        toast.error(t('aim.failed'), { description: serverError(result, result.error) });
        return;
      }
      toast.success(result.alreadyAimed ? t('aim.already') : t('aim.done'));
      setAiming(false);
      await load();
    } catch (err) {
      toast.error(t('aim.failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const suggestions = data
    ? showAll
      ? data.suggested
      : data.suggested.slice(0, SUGGESTIONS_SHOWN)
    : [];
  const hiddenSuggestions = data ? data.suggested.length - SUGGESTIONS_SHOWN : 0;

  return (
    <Card data-slot="audit-target-prompts">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t('title')}
          <InfoTip label={t('infoLabel')} text={t(`info.${kind}`)} />
        </CardTitle>
        <div className="flex items-center gap-1">
          {canManage && data && data.others.length > 0 && !aiming && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={guard(() => setAiming(true), { action: tActions('editPrompts') })}
            >
              <Crosshair className="h-3.5 w-3.5" />
              {t('aim.button')}
            </Button>
          )}
          {data && data.aimed.length + data.suggested.length > 0 && (
            <CardImage card="target-prompts" />
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {aiming && data && (
          <AimPicker
            options={data.others.map((p) => ({ value: p.id, label: p.text }))}
            onAim={aim}
            onCancel={() => setAiming(false)}
          />
        )}

        {read && !read.ok ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {t('loadFailed')} {tFailure(read.failure)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="me-1.5 h-3.5 w-3.5" />
              {t('retry')}
            </Button>
          </div>
        ) : (
          <>
            <section className="space-y-2" aria-labelledby={`aimed-${auditId}`}>
              <div id={`aimed-${auditId}`}>
                <GroupLabel>{t('aimed.heading')}</GroupLabel>
              </div>
              {!data ? (
                <LoadingRows />
              ) : data.aimed.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {data.trackedTotal === 0 ? t(`empty.noTracked.${kind}`) : t(`empty.none.${kind}`)}
                </p>
              ) : (
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[42%]">{t('aimed.prompt')}</TableHead>
                      <TableHead className="w-[38%]">
                        <span className="inline-flex items-center gap-1">
                          {t('aimed.answers')}
                          <InfoTip label={t('answer.infoLabel')} text={t('answer.info')} />
                        </span>
                      </TableHead>
                      <TableHead className="w-[20%] text-end">
                        <span className="inline-flex items-center gap-1">
                          {t('aimed.visibility', { days: data.visibilityDays })}
                          <InfoTip
                            label={t('aimed.visibilityLabel')}
                            text={t('aimed.visibilityInfo', { days: data.visibilityDays })}
                          />
                        </span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.aimed.map((row) => {
                      const shown = visibilityText(row.visibility);
                      return (
                        <TableRow key={row.promptId}>
                          <TableCell className="align-top whitespace-normal">
                            <Link
                              href={`/dashboard/prompts/${row.promptId}`}
                              className="hover:underline"
                            >
                              {row.text}
                            </Link>
                            <span className="block text-xs text-muted-foreground">
                              {t(`aimed.source.${row.source}`)}
                            </span>
                          </TableCell>
                          <TableCell className="align-top whitespace-normal">
                            <AnswerCell row={row} />
                            {row.answer !== null && row.answer !== 'yes' && (
                              <span
                                data-card-image="skip"
                                className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground"
                              >
                                {t('fix.label')}
                                <InfoTip label={t('fix.label')} text={t(`fix.${kind}`)} />
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-end align-top tabular-nums">
                            {shown ?? (
                              <span className="text-xs text-muted-foreground">
                                {t('aimed.noAnswers')}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              {data && data.aimedTotal > data.aimed.length && (
                <p className="text-xs text-muted-foreground">
                  {t('aimed.more', { count: data.aimedTotal - data.aimed.length })}
                </p>
              )}
            </section>

            <section className="space-y-2" aria-labelledby={`suggested-${auditId}`}>
              <div id={`suggested-${auditId}`}>
                <GroupLabel>{t('suggested.heading')}</GroupLabel>
              </div>
              {!data ? (
                <LoadingRows />
              ) : data.suggested.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t('suggested.empty')}{' '}
                  <Link
                    href={SUGGESTIONS_HREF}
                    data-card-image="skip"
                    className="font-medium text-foreground underline"
                  >
                    {t('suggested.open')}
                  </Link>
                </p>
              ) : (
                <>
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="w-[40%]">{t('aimed.prompt')}</TableHead>
                        <TableHead className="w-[30%]">{t('suggested.why')}</TableHead>
                        <TableHead className="w-[15%] text-end">
                          <span className="inline-flex items-center gap-1">
                            {t('suggested.demand')}
                            <InfoTip
                              label={t('suggested.demandLabel')}
                              text={t('suggested.demandInfo')}
                            />
                          </span>
                        </TableHead>
                        <TableHead className="w-[15%] text-end" data-card-image="skip">
                          {/* Named even without the Track buttons (axe: empty-table-header). */}
                          <span className="sr-only">{t('suggested.track')}</span>
                          {canManage && (
                            <span className="inline-flex items-center gap-1">
                              <InfoTip
                                label={t('suggested.trackLabel')}
                                text={t('suggested.trackInfo')}
                              />
                            </span>
                          )}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {suggestions.map((row) => (
                        <TableRow key={row.suggestionId}>
                          <TableCell className="align-top whitespace-normal">{row.text}</TableCell>
                          <TableCell className="align-top whitespace-normal text-muted-foreground">
                            {reasonText(row.reason)}
                          </TableCell>
                          <TableCell className="text-end align-top tabular-nums">
                            {row.demand === null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              tDemandLevel(row.demand)
                            )}
                          </TableCell>
                          <TableCell className="text-end align-top" data-card-image="skip">
                            {canManage && (
                              <Button
                                size="sm"
                                className="gap-1"
                                disabled={trackingId !== null}
                                onClick={guard(() => void track(row), {
                                  action: tActions('trackPrompts'),
                                })}
                              >
                                {trackingId === row.suggestionId ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Plus className="h-3.5 w-3.5" />
                                )}
                                {t('suggested.track')}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {hiddenSuggestions > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground"
                      onClick={() => setShowAll((v) => !v)}
                    >
                      {showAll
                        ? t('suggested.less')
                        : t('suggested.more', { count: hiddenSuggestions })}
                    </Button>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
