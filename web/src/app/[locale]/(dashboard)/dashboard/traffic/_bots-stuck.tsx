'use client';

import { useId, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { useServerErrorText } from '@/hooks/use-server-error';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { actionCode } from '@/lib/action-center/action-ref';
import {
  sendBotErrorToActionCenter,
  type BotErrorKind,
  type BotErrorRow,
  type TrafficBotErrors,
} from '@/lib/actions/traffic';
import { botErrorsState } from '@/lib/ai-bots';
import { botName } from '@/lib/ai-bot-names';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { formatRelative } from '@/lib/format-relative';
import { cn } from '@/lib/utils';
import { formatTrafficBucketDate } from './_chart-labels';

const KINDS: BotErrorKind[] = ['blocked', 'missing', 'server'];
/** Rows shown before Show all. */
const FIRST_ROWS = 10;

const KIND_STYLE: Record<BotErrorKind, string> = {
  blocked: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400',
  missing: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  server: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400',
};

/** One line on a wide card; page, bot and count under each other on a narrow one. */
const GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-6 @3xl/stuck:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_4rem_6rem_4.5rem]';

const keyOf = (row: Pick<BotErrorRow, 'page' | 'type' | 'kind'>) =>
  `${row.kind}|${row.type}|${row.page}`;

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="mx-6 mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
      {children}
    </p>
  );
}

function StuckRow({
  row,
  open,
  onToggle,
  action,
}: {
  row: BotErrorRow;
  open: boolean;
  onToggle: () => void;
  /** Add, or the open action's link. */
  action: ReactNode;
}) {
  const t = useTranslations('traffic.botReport.stuck');
  const tTypes = useTranslations('traffic.botReport.types');
  const tCommon = useTranslations('common');
  const locale = intlLocaleOf(useLocale());
  const detailId = useId();
  const when = formatRelative(row.lastAt, tCommon);
  const type = tTypes(row.type);
  return (
    <li className="border-b last:border-0" data-slot="stuck-row">
      <div className={cn(GRID, 'py-2.5')}>
        <button
          type="button"
          // Its words are the row's page.
          data-card-image="keep"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={onToggle}
          className="col-span-2 flex min-w-0 cursor-pointer items-center gap-2 rounded-sm text-start focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @3xl/stuck:col-span-1"
        >
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform rtl:rotate-180',
              open && 'rotate-90 rtl:rotate-90',
            )}
          />
          <span className="min-w-0 truncate font-mono text-xs" title={row.page}>
            {row.page}
          </span>
        </button>
        <div className="min-w-0 text-sm">
          {row.bots.map((bot) => (
            <span key={bot} className="block truncate font-medium" title={botName(bot)}>
              {botName(bot)}
            </span>
          ))}
          <span
            className={cn(
              'text-xs text-muted-foreground',
              row.type === 'user' &&
                'rounded bg-amber-500/10 px-1 text-amber-800 dark:text-amber-300',
            )}
          >
            {type}
          </span>
        </div>
        <div className="text-end @3xl/stuck:text-start">
          <Badge variant="outline" className={KIND_STYLE[row.kind]}>
            {row.status} {t(`kinds.${row.kind}`)}
          </Badge>
        </div>
        <div className="text-xs text-muted-foreground tabular-nums @3xl/stuck:text-end @3xl/stuck:text-sm @3xl/stuck:font-semibold @3xl/stuck:text-foreground">
          <span className="@3xl/stuck:hidden">{t('timesAndLast', { count: row.hits, when })}</span>
          <span className="hidden @3xl/stuck:inline">{formatNumber(row.hits)}</span>
        </div>
        <div className="hidden text-end text-sm text-muted-foreground @3xl/stuck:block">{when}</div>
        <div className="text-end">{action}</div>
      </div>
      {open && (
        <div
          id={detailId}
          className="mx-6 mb-3 grid gap-3 rounded-lg bg-muted/60 px-3.5 py-3 text-xs @3xl/stuck:ms-11 @3xl/stuck:grid-cols-2 @3xl/stuck:gap-x-6"
        >
          <div>
            <p className="font-medium">{t('meansTitle')}</p>
            <p className="mt-0.5">{t(`means.${row.kind}`)}</p>
          </div>
          <div>
            <p className="font-medium">{t('fixTitle')}</p>
            <p className="mt-0.5">{t(`fix.${row.kind}`)}</p>
          </div>
          <p className="border-t pt-2 text-muted-foreground @3xl/stuck:col-span-2">
            {row.lastOkAt
              ? t('lastRead', {
                  type,
                  day: formatTrafficBucketDate(row.lastOkAt.slice(0, 10), { locale }),
                })
              : t('neverRead', { type })}{' '}
            {t(row.kind === 'missing' ? 'closesMissing' : 'closes', { type })}
          </p>
        </div>
      )}
    </li>
  );
}

/**
 * Where AI bots get stuck (#3834): the pages a verified AI bot got an error
 * on, by page, bot type and kind of error, user fetch first, with what the
 * error means, its fix and Add, which makes an action that closes once a bot
 * of the same type reads the page. Requests sent without a status are said
 * so, never shown as fine, and so are the days whose requests weren't kept.
 */
export function BotsStuckCard({
  brandId,
  errors,
  loading = false,
  range,
  sample = false,
  worker = false,
  cappedOn = null,
  pausedUntil = null,
  onManage,
}: {
  brandId: string;
  /** Null when they couldn't be read. */
  errors: TrafficBotErrors | null;
  loading?: boolean;
  /** Sample rows: nothing can be added. */
  sample?: boolean;
  /** The days in words, on the card's picture. */
  range?: string;
  /** A Cloudflare Worker sends requests: its firewall's blocks aren't among them. */
  worker?: boolean;
  /** The day this month's detailed rows ran out, and the day they start again. */
  cappedOn?: string | null;
  pausedUntil?: string | null;
  onManage?: () => void;
}) {
  const t = useTranslations('traffic.botReport.stuck');
  const tActions = useTranslations('traffic.pageList.actions');
  const tReadOnly = useTranslations('readOnly.actions');
  const locale = intlLocaleOf(useLocale());
  const router = useRouter();
  const serverError = useServerErrorText();
  const { guard } = useUpgradeGate();
  const [kind, setKind] = useState<BotErrorKind | 'all'>('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  // Added here since the list was read, by brand and row.
  const [added, setAdded] = useState<Record<string, NonNullable<BotErrorRow['action']>>>({});

  const day = (iso: string) => formatTrafficBucketDate(iso.slice(0, 10), { locale });
  const addedKey = (row: BotErrorRow) => `${brandId}|${keyOf(row)}`;

  const add = guard(
    async (row: BotErrorRow) => {
      setAdding(keyOf(row));
      try {
        const result = await sendBotErrorToActionCenter(brandId, row);
        if ('error' in result) {
          toast.error(result.status === 404 ? t('leftList') : tActions('sendFailed'), {
            description:
              result.status === 404 ? undefined : serverError(result, result.error, result.status),
          });
          return;
        }
        setAdded((prev) => ({
          ...prev,
          [addedKey(row)]: {
            id: result.actionId,
            actionNo: result.actionNo,
            brandNo: result.brandNo ?? null,
          },
        }));
        toast.success(tActions(result.created ? 'sent' : 'alreadySent'), {
          description: `${actionCode(result)} · ${row.page}`,
          action: {
            label: tActions('open'),
            onClick: () =>
              router.push(`/dashboard/action-center/actions?action=${result.actionId}`),
          },
        });
      } catch (err) {
        toast.error(serverError(err, tActions('sendFailed')));
      } finally {
        setAdding(null);
      }
    },
    { action: tReadOnly('sendAction') },
  );

  const state = errors ? botErrorsState(errors) : null;
  const matching = (errors?.rows ?? []).filter((row) => kind === 'all' || row.kind === kind);
  const rows = showAll ? matching : matching.slice(0, FIRST_ROWS);
  const total = errors
    ? kind === 'all'
      ? KINDS.reduce((sum, k) => sum + errors.counts[k], 0)
      : errors.counts[kind]
    : 0;

  const covered = errors && (
    <p className="border-t px-6 pt-3 text-xs text-muted-foreground">
      {t('covers', { from: day(errors.since), to: day(cappedOn ?? errors.until) })}
      {state === 'errors' && ` ${t('leaves')}`}
    </p>
  );
  // Said whatever the list holds: what it can't show.
  const notes = errors && !sample && (
    <>
      {errors.noStatus > 0 && state !== 'unknown' && (
        <Note>{t('someNoStatus', { count: errors.noStatus, total: errors.requests })}</Note>
      )}
      {cappedOn && pausedUntil ? (
        <Note>{t('capped', { day: day(cappedOn), until: day(pausedUntil) })}</Note>
      ) : (
        errors.unkeptDays > 0 && <Note>{t('unkeptDays', { count: errors.unkeptDays })}</Note>
      )}
    </>
  );

  const actionOf = (row: BotErrorRow) => {
    const action = added[addedKey(row)] ?? row.action;
    if (action) {
      return (
        <Link
          href={`/dashboard/action-center/actions?action=${action.id}`}
          className="text-sm underline underline-offset-4"
        >
          {actionCode(action)}
        </Link>
      );
    }
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={sample || adding !== null}
        title={t('addTitle')}
        aria-label={t('addLabel', { page: row.page })}
        onClick={() => void add(row)}
      >
        {t('add')}
      </Button>
    );
  };

  return (
    <Card className="@container/stuck" aria-busy={loading}>
      <CardHeader className="px-6 pb-0">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <CardTitle className="flex items-center gap-1.5 text-sm font-medium">
            {t('title')}
            <InfoTip
              label={t('infoLabel')}
              text={worker ? [t('info'), t('workerNote')] : t('info')}
            />
          </CardTitle>
          {errors && state === 'errors' && (
            <div className="flex max-w-full items-center gap-2">
              <div
                role="group"
                aria-label={t('filterLabel')}
                className="flex max-w-full flex-wrap rounded-lg bg-muted p-0.5 text-xs"
              >
                {(['all', ...KINDS] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={kind === value}
                    onClick={() => setKind(value)}
                    className={cn(
                      'cursor-pointer rounded-md px-2 py-0.5 whitespace-nowrap text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      kind === value && 'bg-card font-medium text-foreground ring-1 ring-border',
                    )}
                  >
                    {t(`filters.${value}`)}{' '}
                    <span className="tabular-nums">
                      {formatNumber(
                        value === 'all'
                          ? KINDS.reduce((sum, k) => sum + errors.counts[k], 0)
                          : errors.counts[value],
                      )}
                    </span>
                  </button>
                ))}
              </div>
              {!sample && <CardImage card="ai-bots-stuck" range={range} />}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {!errors ? (
          <div className="px-6 pb-3 text-sm text-muted-foreground">
            {loading ? <Skeleton className="h-4 w-56" /> : t('failed')}
          </div>
        ) : state === 'errors' ? (
          <>
            <p className="px-6 pb-3 text-xs text-muted-foreground">
              {t('summary', { pages: errors.pages, hits: errors.hits })}
              {errors.userHits > 0 && ` ${t('summaryUser', { count: errors.userHits })}`}
            </p>
            {notes}
            <div
              aria-hidden
              className={cn(
                GRID,
                'hidden border-b pb-2 text-sm font-medium text-muted-foreground @3xl/stuck:grid',
              )}
            >
              <span>{t('columns.page')}</span>
              <span>{t('columns.bot')}</span>
              <span>{t('columns.error')}</span>
              <span className="text-end">{t('columns.times')}</span>
              <span className="text-end">{t('columns.last')}</span>
              <span />
            </div>
            <ul>
              {rows.map((row) => (
                <StuckRow
                  key={keyOf(row)}
                  row={row}
                  open={openKey === keyOf(row)}
                  onToggle={() => setOpenKey(openKey === keyOf(row) ? null : keyOf(row))}
                  action={actionOf(row)}
                />
              ))}
            </ul>
            {matching.length > rows.length ? (
              <div className="px-6 pb-3">
                <Button size="sm" variant="ghost" onClick={() => setShowAll(true)}>
                  {t('showAll')}
                </Button>
              </div>
            ) : (
              total > rows.length && (
                <p className="px-6 pb-3 text-xs text-muted-foreground">
                  {t('shown', { shown: rows.length, count: total })}
                </p>
              )
            )}
            {covered}
          </>
        ) : (
          <>
            <div className="px-6 pb-3 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">{t(`${state!}Title`)}</p>
              {state === 'unknown' && <p>{t('unknownBody')}</p>}
              {state === 'clean' && (
                <p>
                  {t('cleanBody', { count: errors.requests - errors.noStatus })}
                  {worker && ` ${t('workerNote')}`}
                </p>
              )}
              {state === 'unknown' && onManage && (
                <Button size="sm" variant="outline" className="mt-2" onClick={onManage}>
                  {t('manage')}
                </Button>
              )}
            </div>
            {notes}
            {covered}
          </>
        )}
      </CardContent>
    </Card>
  );
}
