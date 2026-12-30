'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { BrandAvatar } from '@/components/brand-avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  CompetitorComparisonEntry,
  ShareOfVoiceData,
  VisibilityRateTrendEntity,
} from '@/lib/actions/tracking';
import { numberFormat } from '@/lib/number-format';
import {
  OTHERS_COLOR,
  sovNextStep,
  sovRows,
  sovSlices,
  YOU_COLOR,
  type SovSlice,
} from '@/lib/share-of-voice-card';
import { cn } from '@/lib/utils';
import { InfoTip } from './_kpi-cards';
import { ABOUT_THE_SAME, changeFrom, changeWords } from './kpi-format';

/** The donut: one ring, a small gap between slices, your share in the middle. */
function Donut({ slices, label, center }: { slices: SovSlice[]; label: string; center: string }) {
  const r = 70;
  const c = 2 * Math.PI * r;
  // Where each slice starts: the shares before it, summed.
  const starts = slices.map((_, i) =>
    slices.slice(0, i).reduce((sum, s) => sum + (c * s.share) / 100, 0),
  );
  return (
    <svg viewBox="0 0 200 200" className="h-40 w-40 shrink-0" role="img" aria-label={label}>
      {slices.map((s, i) => {
        const length = Math.max(0, (c * s.share) / 100 - (slices.length > 1 ? 3 : 0));
        return (
          <circle
            key={s.name ?? `others-${i}`}
            data-slice={s.isOwnBrand ? 'you' : (s.name ?? 'others')}
            r={r}
            cx={100}
            cy={100}
            fill="none"
            stroke={s.color}
            strokeWidth={26}
            strokeDasharray={`${length.toFixed(1)} ${(c - length).toFixed(1)}`}
            strokeDashoffset={(-starts[i]).toFixed(1)}
            transform="rotate(-90 100 100)"
            opacity={s.name === null ? 0.35 : 1}
          />
        );
      })}
      <text
        x={100}
        y={106}
        textAnchor="middle"
        className="fill-foreground text-[30px] font-semibold tabular-nums"
      >
        {center}
      </text>
    </svg>
  );
}

/** Your share against all rivals' together, day by day, as two lines. */
function Trend({ points, label }: { points: ShareOfVoiceData['trend']; label: string }) {
  if (points.length < 2) return null;
  const max = Math.max(1, ...points.flatMap((p) => [p.brandSov, p.competitorSov]));
  const line = (key: 'brandSov' | 'competitorSov') =>
    points
      .map((p, i) => {
        const x = (i / (points.length - 1)) * 100;
        const y = 38 - (p[key] / max) * 36;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1" data-slot="sov-trend">
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-32 w-full"
        role="img"
        aria-label={label}
      >
        <polyline
          points={line('competitorSov')}
          fill="none"
          stroke={OTHERS_COLOR}
          strokeWidth={1.5}
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={line('brandSov')}
          fill="none"
          stroke={YOU_COLOR}
          strokeWidth={2.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>{points[0].date}</span>
        <span>{points.at(-1)!.date}</span>
      </div>
    </div>
  );
}

/**
 * AI share of voice (owner's mockup, 21 Dec 2026): of every tracked brand AI
 * names in your prompts, how often it names each, as a donut with your share
 * in the middle; your share against your rivals' over the range; and a
 * leaderboard with each brand's logo, mentions, share, its change against
 * the previous period and the prompts it leads on. Under it, the rival that
 * leads on the most prompts, when it leads on more than you.
 */
export function ShareOfVoiceCard({
  brands,
  sov,
  entities,
  comparedName,
  className,
}: {
  brands: CompetitorComparisonEntry[];
  sov: ShareOfVoiceData | null;
  /** The trend's brands, for each one's logo or domain. */
  entities: VisibilityRateTrendEntity[];
  /** The period chosen to compare with (#4236), for the change column's title. */
  comparedName?: string | null;
  className?: string;
}) {
  const t = useTranslations('insights.sovCard');
  const words = changeWords(useTranslations('metrics.change'));
  const locale = useLocale();
  const f = numberFormat(locale);
  const rows = sovRows(brands);
  if (!rows) return null;
  const slices = sovSlices(rows);
  const own = rows.find((r) => r.isOwnBrand);
  const next = sovNextStep(rows);
  const best = rows[0]?.share ?? 0;
  const logo = (row: { isOwnBrand: boolean; competitorId?: string }) =>
    entities.find((e) => (row.isOwnBrand ? e.isOwnBrand : e.key === row.competitorId));
  const leadsShown = rows.some((r) => r.leads !== null);

  return (
    <Card data-slot="sov-card" className={className}>
      <CardHeader className="flex flex-row items-center gap-1 pb-2">
        <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
        <InfoTip content={t('tip')} />
        <CardImage card="ai-share-of-voice" className="ms-auto" />
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <Donut
              slices={slices}
              center={own ? f.percent(own.share, 0) : '—'}
              label={t('donutLabel', { share: own ? f.percent(own.share, 0) : '—' })}
            />
            <ul className="flex min-w-[9rem] flex-col text-xs" data-slot="sov-legend">
              {slices.map((s, i) => (
                <li
                  key={s.name ?? `others-${i}`}
                  className="flex items-center justify-between gap-3 border-b py-1.5 last:border-b-0"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color, opacity: s.name === null ? 0.35 : 1 }}
                    />
                    <span className={cn('truncate', s.isOwnBrand && 'font-semibold')}>
                      {s.name ?? t('others')}
                    </span>
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {f.percent(s.share, 0)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {sov && sov.trend.length > 1 && (
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Trend points={sov.trend} label={t('trendLabel')} />
              <div className="flex justify-center gap-4 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="h-0.5 w-3 rounded"
                    style={{ backgroundColor: YOU_COLOR }}
                  />
                  {t('you')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="h-0 w-3 border-t border-dashed"
                    style={{ borderColor: OTHERS_COLOR }}
                  />
                  {t('allRivals')}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm" aria-label={t('tableLabel')}>
            <thead>
              <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="w-8 py-2 text-start font-medium">#</th>
                <th className="py-2 text-start font-medium">{t('brand')}</th>
                <th className="w-24 px-2 py-2 text-end font-medium">{t('mentions')}</th>
                <th className="w-56 px-2 py-2 text-start font-medium">{t('share')}</th>
                <th className="w-28 px-2 py-2 text-end font-medium">
                  {comparedName ?? t('vsPrevious')}
                </th>
                {leadsShown && (
                  <th className="w-28 py-2 ps-2 text-end font-medium">
                    <span className="inline-flex items-center gap-1">
                      {t('leadsOn')}
                      <InfoTip content={t('leadsOnTip')} />
                    </span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const entity = logo(row);
                return (
                  <tr
                    key={row.competitorId ?? 'you'}
                    data-own={row.isOwnBrand ? '' : undefined}
                    className={cn(
                      'border-b last:border-b-0',
                      row.isOwnBrand && 'bg-amber-50 dark:bg-amber-950/40',
                    )}
                  >
                    <td className="py-2 text-muted-foreground tabular-nums">{i + 1}</td>
                    <td className="py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <BrandAvatar
                          name={row.name}
                          logoUrl={entity?.logoUrl ?? undefined}
                          primaryDomain={entity?.domain ?? undefined}
                          className="h-6 w-6 shrink-0 rounded-md border"
                        />
                        <span className={cn('truncate', row.isOwnBrand && 'font-semibold')}>
                          {row.name}
                        </span>
                        {row.isOwnBrand && (
                          <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                            {t('you')}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums">{f.number(row.mentions)}</td>
                    <td className="px-2 py-2">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${best > 0 ? (row.share / best) * 100 : 0}%`,
                              backgroundColor: row.color,
                            }}
                          />
                        </span>
                        <span className="w-10 text-end tabular-nums">
                          {f.percent(row.share, 0)}
                        </span>
                      </span>
                    </td>
                    <td
                      data-slot="sov-change"
                      className={cn(
                        'px-2 py-2 text-end text-xs font-medium tabular-nums',
                        row.change === null || Math.abs(row.change) < ABOUT_THE_SAME
                          ? 'text-muted-foreground'
                          : row.change > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400',
                      )}
                    >
                      {row.change === null
                        ? '—'
                        : // The share it had before (#3815): "was 11%".
                          changeFrom(row.share, row.change, words, {
                            percent: true,
                            short: true,
                            locale,
                          })!.text}
                    </td>
                    {leadsShown && (
                      <td className="py-2 ps-2 text-end tabular-nums">
                        {row.leads === null ? '—' : t('prompts', { count: row.leads })}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {next && (
          <p
            data-slot="sov-next-step"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
          >
            {t('nextStep', { rival: next.name, count: next.prompts })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
