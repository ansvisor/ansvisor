'use client';

import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { ReportCommentCard } from './_report-comment';
import { Skeleton } from '@/components/ui/skeleton';

// Reuse the insights page's Recharts trend chart (same VisibilityTrendPoint
// shape the report payload stores), loaded client-only like insights does.
const TrendChart = dynamic(
  () => import('../../(brand-visibility)/insights/_charts').then((m) => m.TrendChart),
  {
    ssr: false,
    loading: () => <Skeleton className="h-48 w-full" />,
  },
);
import { TrendGoal } from '../../(brand-visibility)/insights/_trend-goal';
import { type Report } from '@/lib/actions/reports';
import { reportLook, type ReportBranding } from '@/lib/white-label/kit';
import { CardImage, CardImageRow, CardImageScope } from '@/components/card-image';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatMoney, formatNumber, percentChange } from '@/lib/format';
import { getPlatformName } from '@/lib/traffic-platforms';
import { promptListChanged } from '@/lib/reports/same-prompts';
import { LEADERBOARD_MIN_PROMPTS, leaderboardRows } from '@/lib/reports/leaderboard';
import { cn } from '@/lib/utils';
import { PLATFORM_LABELS } from '@/config/platform-labels';
import { auditScoreView } from '@/lib/reports/audit-score';
import { kpiGridClasses, visibilityKpis } from '@/lib/reports/visibility-kpis';
import { ScoreRangeMark, useScoreRangeTip } from '@/components/audit/score-range';
import { shownMentionEvidence } from '@/lib/reports/mention-evidence';
import { formatMoneyIn } from '@/lib/traffic-ai-value';

/** Signed percentage delta, or an explicit raw count for a new zero-base metric. */
function Delta({
  value,
  zeroBaseCount,
  unit = '%',
}: {
  value: number | null;
  zeroBaseCount?: number;
  /** '%' for a percentage change; '' for points, such as the Site Audit score's. */
  unit?: '%' | '';
}) {
  const t = useTranslations('reports');
  if (zeroBaseCount !== undefined) {
    return (
      <span className="text-xs font-medium text-emerald-600">
        {t('newCount', { count: formatNumber(zeroBaseCount) })}
      </span>
    );
  }
  if (value === null) return null;
  const up = value >= 0;
  return (
    <span className={cn('text-xs font-medium', up ? 'text-emerald-600' : 'text-red-600')}>
      {up ? '+' : ''}
      {value}
      {unit}
    </span>
  );
}

function KpiCard({
  label,
  value,
  change,
  zeroBaseCount,
  sub,
}: {
  label: string;
  value: string;
  change: number | null;
  zeroBaseCount?: number;
  sub?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-2xl font-bold">{value}</span>
          <Delta value={change} zeroBaseCount={zeroBaseCount} />
        </div>
        {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * The white label kit's cover (00429), as the PDF opens: the agency's logo
 * (or its name), "Prepared for" the brand, the client's logo, and the kit's
 * color under them. The paper is white in both themes, as the PDF is.
 */
function ReportCover({ branding, brandName }: { branding: ReportBranding; brandName: string }) {
  const t = useTranslations('reports');
  const look = reportLook(branding);
  return (
    <div className="rounded-lg border bg-white p-5 text-zinc-900 shadow-sm">
      <div className="flex min-h-10 items-center justify-between gap-4">
        {branding.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- the logo itself, as a data URL
          <img
            src={branding.logo}
            alt={branding.companyName ?? ''}
            className="max-h-10 max-w-48 object-contain"
          />
        ) : (
          <span className="font-semibold">{branding.companyName}</span>
        )}
        {branding.clientLogo && (
          // eslint-disable-next-line @next/next/no-img-element -- the logo itself, as a data URL
          <img
            src={branding.clientLogo}
            alt={brandName}
            className="max-h-10 max-w-48 object-contain"
          />
        )}
      </div>
      <p className="mt-3 text-sm font-medium" style={{ color: look.textAccent }}>
        {t('preparedFor', { brand: brandName })}
      </p>
      <div className="mt-3 h-0.5" style={{ backgroundColor: look.accent }} />
    </div>
  );
}

/**
 * A saved report's sections, drawn from its immutable payload: the report
 * page in the dashboard and a shared report's page (share/report/[token])
 * show the same thing. `branding` is the white label kit (null: none;
 * undefined while it is read). `imageRange`, the report's dates, lets each
 * section with figures be saved as a picture (#3892); a shared report has none.
 */
export function ReportBody({
  report,
  branding,
  imageRange,
  comment,
}: {
  report: Report;
  branding: ReportBranding | null | undefined;
  imageRange?: string;
  /** The dashboard's comment, with its Edit or its editor; without it, the saved one as readers see it. */
  comment?: ReactNode;
}) {
  const t = useTranslations('reports');
  const trendRef = useRef<HTMLDivElement>(null);
  const rangeTip = useScoreRangeTip();
  const { payload } = report;
  const maxSov = Math.max(...(payload.shareOfVoice?.byPlatform.map((p) => p.sov) ?? []), 1);
  // The Visibility score and Prompts with a mention, then Mentions, Brand
  // Citations and Positive Sentiment (not when the brand's sentiment was off).
  const visibilityTiles = visibilityKpis(payload.visibilityRate);
  const kpiGrid = kpiGridClasses(visibilityTiles.length + (payload.sentimentOff ? 2 : 3));
  // Reports generated before #492 stored competitor entries without these
  // fields even though the type now declares them required — check at
  // runtime rather than trusting the type for immutable, pre-existing data.
  const hasCompetitorVisibilityRate = Boolean(
    payload.competitors?.length &&
    typeof payload.competitors[0].visibilityRate === 'number' &&
    typeof payload.competitors[0].promptCount === 'number',
  );
  const hasCompetitorScore = Boolean(payload.competitors?.some((c) => typeof c.score === 'number'));
  // Same story for prompt/topic performance: reports generated before the
  // rate switch stored an all-runs average score, which is 0-100 intensity —
  // not a percentage — so those payloads keep their old (unsuffixed) cells.
  const hasPromptVisibilityRate = Boolean(
    payload.promptPerformance &&
    [...payload.promptPerformance.best, ...payload.promptPerformance.worst].some(
      (p) => typeof p.visibilityRate === 'number',
    ),
  );
  const hasTopicVisibilityRate = Boolean(
    payload.topicPerformance?.some((tp) => typeof tp.visibilityRate === 'number'),
  );
  // The Site Audit score in points; older reports stored it on a 0–1 scale.
  const auditScore = payload.auditScore ? auditScoreView(payload.auditScore) : null;

  return (
    <CardImageScope range={imageRange ?? null} brandId={report.brandId}>
      <div id="report-root" className="space-y-6">
        {branding && <ReportCover branding={branding} brandName={payload.brandName} />}

        {/* The team's own words come first; the AI's summary follows. */}
        {comment !== undefined
          ? comment
          : report.comment && <ReportCommentCard comment={report.comment} branding={branding} />}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('executiveSummary')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {payload.summaryText}
            </p>
          </CardContent>
        </Card>

        {/* What the changes below compare, when prompts came or went. */}
        {payload.promptComparison && promptListChanged(payload.promptComparison) && (
          <p className="text-xs text-muted-foreground" data-slot="report-same-prompts">
            {t('samePromptsNote', {
              same: formatNumber(payload.promptComparison.samePrompts),
              added: formatNumber(payload.promptComparison.newPrompts),
              dropped: formatNumber(payload.promptComparison.droppedPrompts),
            })}
          </p>
        )}

        {/* Every metric section guards on its payload field: templates only
          gather their own sections, and older (immutable) reports may
          predate a field entirely. */}
        {payload.insights && (
          <CardImageRow card="report-figures" className={cn('grid gap-4', kpiGrid.grid)}>
            {visibilityTiles.map((tile) =>
              tile.kind === 'score' ? (
                <KpiCard
                  key={tile.kind}
                  label={t('kpi.visibilityScore')}
                  value={t('kpi.scoreValue', { score: String(tile.score) })}
                  change={null}
                />
              ) : (
                <KpiCard
                  key={tile.kind}
                  label={t('kpi.promptsWithMention')}
                  value={`${tile.ratePct}%`}
                  change={null}
                  sub={t('kpi.promptsWithMentionSub', {
                    visible: tile.visible,
                    total: tile.total,
                  })}
                />
              ),
            )}
            <KpiCard
              label={t('kpi.mentions')}
              value={formatNumber(payload.insights.totalMentions)}
              change={payload.insights.mentionsChange}
              zeroBaseCount={
                Object.hasOwn(payload.insights, 'prevMentions') &&
                payload.insights.prevMentions === 0 &&
                payload.insights.totalMentions > 0
                  ? payload.insights.totalMentions
                  : undefined
              }
            />
            <KpiCard
              label={t('kpi.citations')}
              value={formatNumber(payload.insights.totalCitations)}
              change={payload.insights.citationsChange}
              zeroBaseCount={
                Object.hasOwn(payload.insights, 'prevCitations') &&
                payload.insights.prevCitations === 0 &&
                payload.insights.totalCitations > 0
                  ? payload.insights.totalCitations
                  : undefined
              }
            />
            {!payload.sentimentOff && (
              <KpiCard
                label={t('kpi.sentiment')}
                value={`${payload.insights.positiveSentimentPct}%`}
                change={payload.insights.sentimentChange}
              />
            )}
            <p className={cn('text-xs text-muted-foreground', kpiGrid.note)}>
              {t('kpiCitationsNote')}
            </p>
          </CardImageRow>
        )}
        {payload.goal && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('goal')}</CardTitle>
            </CardHeader>
            <CardContent>
              <TrendGoal goal={payload.goal} inCard />
            </CardContent>
          </Card>
        )}
        {payload.visibilityTrend && payload.visibilityTrend.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('visibilityTrend')}</CardTitle>
              {imageRange !== undefined && (
                <CardAction>
                  <CardImage card="report-visibility-trend" chartRef={trendRef} />
                </CardAction>
              )}
            </CardHeader>
            <CardContent>
              <div ref={trendRef}>
                <TrendChart data={payload.visibilityTrend} />
              </div>
            </CardContent>
          </Card>
        )}

        {payload.notes && payload.notes.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('notes')}</CardTitle>
              <p className="text-xs text-muted-foreground">{t('notesHint')}</p>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3">
                {payload.notes.map((note, i) => (
                  <li key={i} className="flex gap-4 text-sm">
                    <span className="w-24 shrink-0 text-muted-foreground">
                      {formatDate(`${note.day}T12:00:00`)}
                    </span>
                    <div className="min-w-0 flex-1 break-words">
                      <p className="font-medium">{note.title}</p>
                      {note.body && (
                        <p className="whitespace-pre-line text-muted-foreground">{note.body}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {payload.shareOfVoice && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-baseline gap-2 text-base">
                {t('shareOfVoice')}{' '}
                <span className="text-2xl font-bold">{payload.shareOfVoice.overallSov}%</span>{' '}
                <Delta value={payload.shareOfVoice.overallSovChange} />
              </CardTitle>
              <CardAction>
                <CardImage card="report-share-of-voice" />
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-3">
              {payload.shareOfVoice.byPlatform.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noData')}</p>
              ) : (
                payload.shareOfVoice.byPlatform.map((p) => (
                  <div key={p.provider} className="flex items-center gap-3">
                    {/* Wide enough for "Google AI Overviews" (UX audit RP-14). */}
                    <span className="w-44 shrink-0 truncate text-sm" title={p.provider}>
                      {p.provider}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min((p.sov / maxSov) * 100, 100)}%` }}
                      />
                    </div>
                    <span className="w-14 shrink-0 text-end text-sm font-medium">{p.sov}%</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}

        {payload.competitors && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('competitorLeaderboard')}</CardTitle>
              <CardAction>
                {payload.competitors.length > 0 && <CardImage card="report-leaderboard" />}
              </CardAction>
              {/* Names the metric the rows are ranked by and the sample rule (RP-07, D8). */}
              {payload.competitors.some((c) => typeof c.score === 'number') && (
                <p className="text-sm text-muted-foreground">
                  {t('leaderboardRankNote', { min: LEADERBOARD_MIN_PROMPTS })}
                </p>
              )}
            </CardHeader>
            <CardContent>
              {payload.competitors.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noData')}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('columns.brand')}</TableHead>
                      <TableHead className="text-end">
                        {hasCompetitorScore
                          ? t('kpi.visibilityScore')
                          : hasCompetitorVisibilityRate
                            ? t('kpi.promptsWithMention')
                            : t('kpi.avgScore')}
                      </TableHead>
                      <TableHead className="text-end">{t('columns.change')}</TableHead>
                      <TableHead className="text-end">{t('kpi.mentions')}</TableHead>
                      <TableHead className="text-end">{t('kpi.citations')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leaderboardRows(payload.competitors).map(({ entry: c, lowSample }) => (
                      <TableRow key={c.name} className={cn(c.isOwnBrand && 'bg-primary/5')}>
                        <TableCell className={cn('font-medium', c.isOwnBrand && 'text-primary')}>
                          {c.name}
                          {c.isOwnBrand && (
                            <span className="ms-2 text-xs text-muted-foreground">{t('you')}</span>
                          )}
                          {lowSample && (
                            <span
                              className="ms-2 rounded border px-1.5 py-0.5 text-xs font-normal text-muted-foreground"
                              title={t('lowSampleTip', { min: LEADERBOARD_MIN_PROMPTS })}
                            >
                              {t('lowSample')}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-end">
                          {typeof c.score === 'number' ? (
                            <>
                              <div>{c.score}</div>
                              <div className="text-xs font-normal text-muted-foreground">
                                {t('kpi.leaderboardPromptsSub', {
                                  visible: c.visiblePrompts,
                                  total: c.promptCount,
                                })}
                              </div>
                            </>
                          ) : hasCompetitorVisibilityRate ? (
                            <>
                              <div>{c.visibilityRate}%</div>
                              <div className="text-xs font-normal text-muted-foreground">
                                {t('kpi.promptsWithMentionSub', {
                                  visible: c.visiblePrompts,
                                  total: c.promptCount,
                                })}
                              </div>
                            </>
                          ) : (
                            c.avgVisibilityScore
                          )}
                        </TableCell>
                        <TableCell className="text-end">
                          <Delta value={typeof c.score === 'number' ? c.scoreChange : c.change} />
                        </TableCell>
                        <TableCell className="text-end">{formatNumber(c.totalMentions)}</TableCell>
                        <TableCell className="text-end">{formatNumber(c.totalCitations)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}

        {payload.topicPerformance && payload.topicPerformance.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('topicPerformance')}</CardTitle>
              <CardAction>
                <CardImage card="report-topics" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('columns.topic')}</TableHead>
                    <TableHead className="w-28 text-end">
                      {hasTopicVisibilityRate ? t('kpi.visibilityRate') : t('kpi.visibilityScore')}
                    </TableHead>
                    <TableHead className="w-24 text-end">{t('columns.change')}</TableHead>
                    <TableHead className="w-24 text-end">{t('columns.results')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payload.topicPerformance.map((tp) => (
                    <TableRow key={tp.name}>
                      <TableCell className="max-w-[280px] truncate font-medium">
                        {tp.name}
                      </TableCell>
                      <TableCell className="text-end">
                        {typeof tp.score === 'number'
                          ? tp.score
                          : typeof tp.visibilityRate === 'number'
                            ? `${tp.visibilityRate}%`
                            : `${tp.avgVisibility}/100`}
                      </TableCell>
                      <TableCell className="text-end">
                        <Delta value={tp.change} />
                      </TableCell>
                      <TableCell className="text-end text-muted-foreground">{tp.results}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {payload.promptPerformance &&
          (payload.promptPerformance.best.length > 0 ||
            payload.promptPerformance.worst.length > 0) && (
            <div className="grid gap-6 lg:grid-cols-2">
              {(
                [
                  ['bestPrompts', payload.promptPerformance.best],
                  ['worstPrompts', payload.promptPerformance.worst],
                ] as const
              ).map(
                ([key, prompts]) =>
                  prompts.length > 0 && (
                    <Card key={key}>
                      <CardHeader>
                        <CardTitle className="text-base">{t(key)}</CardTitle>
                        <CardAction>
                          <CardImage
                            card={
                              key === 'bestPrompts' ? 'report-best-prompts' : 'report-worst-prompts'
                            }
                          />
                        </CardAction>
                      </CardHeader>
                      <CardContent>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{t('columns.prompt')}</TableHead>
                              <TableHead className="w-24 text-end">
                                {hasPromptVisibilityRate
                                  ? t('kpi.visibilityRate')
                                  : t('kpi.visibilityScore')}
                              </TableHead>
                              <TableHead className="w-16 text-end">{t('columns.runs')}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {prompts.map((p) => (
                              <TableRow key={p.text}>
                                <TableCell className="max-w-[280px] truncate font-medium">
                                  {p.text}
                                </TableCell>
                                <TableCell className="text-end">
                                  {typeof p.score === 'number'
                                    ? p.score
                                    : typeof p.visibilityRate === 'number'
                                      ? `${p.visibilityRate}%`
                                      : `${p.avgVisibility}/100`}
                                </TableCell>
                                <TableCell className="text-end text-muted-foreground">
                                  {formatNumber(p.runs)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  ),
              )}
            </div>
          )}

        {payload.mentionEvidence && payload.mentionEvidence.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('mentionEvidence')}</CardTitle>
              <CardAction>
                <CardImage card="report-mention-evidence" />
              </CardAction>
              <p className="text-sm text-muted-foreground">
                {t('mentionEvidenceDescription')} {t('newestFirst')}
              </p>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[220px]">{t('columns.prompt')}</TableHead>
                    <TableHead className="w-28">{t('columns.platform')}</TableHead>
                    <TableHead className="w-24">{t('columns.date')}</TableHead>
                    <TableHead>{t('columns.excerpt')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shownMentionEvidence(payload.mentionEvidence).map((m, idx) => (
                    <TableRow key={`${m.promptText}-${idx}`}>
                      <TableCell className="max-w-[220px] truncate font-medium">
                        {m.promptText}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {PLATFORM_LABELS[m.platform] ?? m.platform}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(m.date)}</TableCell>
                      <TableCell className="whitespace-normal text-sm text-muted-foreground">
                        {m.excerpt}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {payload.queryFanout && payload.queryFanout.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('queryFanout')}</CardTitle>
              <CardAction>
                <CardImage card="report-query-fanout" />
              </CardAction>
              <p className="text-sm text-muted-foreground">{t('queryFanoutDescription')}</p>
            </CardHeader>
            <CardContent>
              {/* The table ranks by repeats of the same string, which favours
                engines that reuse their phrasing. Without this an engine that
                searches the most but rephrases every time reads as one that
                does not fan out at all. */}
              {payload.queryFanoutEngines && payload.queryFanoutEngines.length > 0 && (
                <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                  {payload.queryFanoutEngines.map((e) => (
                    <span key={e.engine}>
                      <span className="text-foreground">
                        {PLATFORM_LABELS[e.engine] ?? e.engine}
                      </span>{' '}
                      {t('fanoutCoverage', {
                        queries: e.distinctQueries,
                        answers: e.answersWithFanout,
                      })}
                    </span>
                  ))}
                </div>
              )}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('columns.query')}</TableHead>
                    <TableHead>{t('columns.engines')}</TableHead>
                    <TableHead className="w-32 text-end">{t('columns.timesSearched')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payload.queryFanout.map((q) => (
                    <TableRow key={q.query}>
                      <TableCell className="max-w-[320px] truncate font-medium">
                        {q.query}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {q.engines.map((e) => PLATFORM_LABELS[e] ?? e).join(', ')}
                      </TableCell>
                      <TableCell className="text-end">{formatNumber(q.timesSearched)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {payload.aiTraffic && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-baseline gap-2 text-base">
                {t('aiTraffic')}{' '}
                <span className="text-2xl font-bold">
                  {formatNumber(payload.aiTraffic.totalVisits)}
                </span>{' '}
                <Delta value={payload.aiTraffic.change} />{' '}
                {/* No % on a handful of visits, as on the AI Traffic page. */}
                {payload.aiTraffic.changeNote === 'new' && (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    {t('aiTrafficNew')}
                  </span>
                )}
                {payload.aiTraffic.changeNote === 'lowSample' && (
                  <span
                    className="text-xs font-medium text-muted-foreground"
                    title={t('aiTrafficLowSampleHint')}
                  >
                    {t('aiTrafficLowSample')}
                  </span>
                )}
              </CardTitle>
              <CardAction>
                {payload.aiTraffic.totalVisits > 0 && <CardImage card="report-ai-traffic" />}
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-6 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('columns.platform')}
                </p>
                {payload.aiTraffic.platformBreakdown.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('noData')}</p>
                ) : (
                  payload.aiTraffic.platformBreakdown.map((p) => (
                    <div key={p.platform} className="flex items-center justify-between text-sm">
                      <span className="truncate">{PLATFORM_LABELS[p.platform] ?? p.platform}</span>
                      <span className="font-medium tabular-nums">{formatNumber(p.visits)}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('columns.topPages')}
                </p>
                {payload.aiTraffic.topPages.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('noData')}</p>
                ) : (
                  payload.aiTraffic.topPages.map((p) => (
                    <div key={p.url} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate text-muted-foreground">{p.url}</span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {formatNumber(p.visits)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {payload.aiRevenue && (
          <Card data-slot="report-ai-revenue">
            <CardHeader>
              <CardTitle className="flex items-baseline gap-2 text-base">
                {t('aiRevenue.title')}{' '}
                <span className="text-2xl font-bold tabular-nums">
                  {formatMoneyIn(payload.aiRevenue.revenue, payload.aiRevenue.currency ?? null)}
                </span>{' '}
                <Delta
                  value={percentChange(payload.aiRevenue.revenue, payload.aiRevenue.revenuePrev)}
                />{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  {t('aiRevenue.from')}
                </span>
              </CardTitle>
              <CardAction>
                <CardImage card="report-ai-revenue" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {t('aiRevenue.line', {
                  sessions: payload.aiRevenue.sessions,
                  before: formatMoneyIn(
                    payload.aiRevenue.revenuePrev,
                    payload.aiRevenue.currency ?? null,
                  ),
                })}
              </p>
            </CardContent>
          </Card>
        )}

        {payload.aiPipeline && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-baseline gap-2 text-base">
                {t('aiPipeline.title')}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  {t('aiPipeline.from')}
                </span>
              </CardTitle>
              <CardAction>
                <CardImage card="report-ai-pipeline" />
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: t('aiPipeline.contacts'),
                    value: formatNumber(payload.aiPipeline.totals.contacts),
                    change: percentChange(
                      payload.aiPipeline.totals.contacts,
                      payload.aiPipeline.totals.contactsPrev,
                    ),
                  },
                  {
                    label: t('aiPipeline.deals'),
                    value: formatNumber(payload.aiPipeline.totals.deals),
                    change: null,
                  },
                  {
                    label: t('aiPipeline.openPipeline'),
                    value: formatMoney(
                      payload.aiPipeline.totals.openPipeline,
                      payload.aiPipeline.currency,
                    ),
                    change: null,
                  },
                  {
                    label: t('aiPipeline.wonRevenue'),
                    value: formatMoney(
                      payload.aiPipeline.totals.wonRevenue,
                      payload.aiPipeline.currency,
                    ),
                    change: percentChange(
                      payload.aiPipeline.totals.wonRevenue,
                      payload.aiPipeline.totals.wonRevenuePrev,
                    ),
                  },
                ].map((kpi) => (
                  <div key={kpi.label}>
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      {kpi.label}
                    </p>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-2xl font-bold tabular-nums">{kpi.value}</span>
                      <Delta value={kpi.change} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid gap-6 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {t('aiPipeline.byEngine')}
                  </p>
                  {payload.aiPipeline.byEngine.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('noData')}</p>
                  ) : (
                    payload.aiPipeline.byEngine.map((e) => (
                      <div key={e.source} className="flex items-center justify-between text-sm">
                        <span className="truncate">{getPlatformName(e.source)}</span>
                        <span className="font-medium tabular-nums">
                          {t('aiPipeline.engineLine', {
                            contacts: e.contacts,
                            revenue: formatMoney(e.wonRevenue, payload.aiPipeline!.currency),
                          })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {t('aiPipeline.topPages')}
                  </p>
                  {payload.aiPipeline.byPage.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('noData')}</p>
                  ) : (
                    payload.aiPipeline.byPage.map((p) => (
                      <div key={p.page} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate text-muted-foreground">{p.page}</span>
                        <span className="shrink-0 font-medium tabular-nums">
                          {formatMoney(p.wonRevenue, payload.aiPipeline!.currency)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              {payload.aiPipeline.hubspotNative.contacts > 0 && (
                <p className="text-xs text-muted-foreground">
                  {t('aiPipeline.native', {
                    contacts: payload.aiPipeline.hubspotNative.contacts,
                    deals: payload.aiPipeline.hubspotNative.deals,
                    revenue: formatMoney(
                      payload.aiPipeline.hubspotNative.wonRevenue,
                      payload.aiPipeline.currency,
                    ),
                  })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{t('aiPipeline.rule')}</p>
            </CardContent>
          </Card>
        )}

        {payload.shoppingVisibility && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('shoppingVisibility')}</CardTitle>
              <CardAction>
                <CardImage card="report-product-visibility" />
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('shopping.sov')}
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold">
                    {payload.shoppingVisibility.shoppingSovPct}%
                  </span>
                  <Delta value={payload.shoppingVisibility.sovChange} />
                </div>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('shopping.products')}
                </p>
                <p className="mt-1 text-2xl font-bold">
                  {formatNumber(payload.shoppingVisibility.productsSurfaced)}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('shopping.cardRate')}
                </p>
                <p className="mt-1 text-2xl font-bold">{payload.shoppingVisibility.cardRatePct}%</p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('shopping.topMerchant')}
                </p>
                <p className="mt-1 truncate text-sm font-medium">
                  {payload.shoppingVisibility.topMerchant ?? '—'}
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {payload.auditScore && auditScore && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('auditScore')}</CardTitle>
              <CardAction>
                <CardImage card="report-site-audit" />
              </CardAction>
            </CardHeader>
            <CardContent className="flex items-center gap-6">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold">{auditScore.score}</span>
                {auditScore.range && (
                  <ScoreRangeMark
                    range={auditScore.range}
                    spoken={false}
                    className="text-sm tabular-nums"
                  />
                )}
                {auditScore.change !== null && <Delta value={auditScore.change} unit="" />}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{payload.auditScore.url}</p>
                <p className="text-xs text-muted-foreground">
                  {t('auditedOn')} {formatDate(payload.auditScore.auditedAt)}
                </p>
                {/* What "± 2" means, written out as the audit report does. */}
                {auditScore.range && (
                  <p className="text-xs text-muted-foreground">{rangeTip(auditScore.range)}</p>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {payload.citations && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('topCitationSources')}</CardTitle>
              <CardAction>
                {payload.citations.topDomains.length > 0 && (
                  <CardImage card="report-citation-sources" />
                )}
              </CardAction>
              <p className="text-sm text-muted-foreground">
                {t('citationTotals', {
                  domains: payload.citations.totals.domains,
                  citations: payload.citations.totals.citations,
                })}{' '}
                {t('citationsSectionNote')}
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {payload.citations.topDomains.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noData')}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('columns.domain')}</TableHead>
                      <TableHead>{t('columns.sourceType')}</TableHead>
                      <TableHead className="text-end">{t('columns.citations')}</TableHead>
                      <TableHead className="text-end">{t('columns.usage')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payload.citations.topDomains.map((d) => (
                      <TableRow key={d.domain}>
                        <TableCell className="font-medium">{d.domain}</TableCell>
                        <TableCell className="capitalize text-muted-foreground">
                          {d.category}
                        </TableCell>
                        <TableCell className="text-end">{formatNumber(d.totalCitations)}</TableCell>
                        <TableCell className="text-end">{d.usagePct}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}

        {payload.citationEvidence && payload.citationEvidence.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('citationEvidence')}</CardTitle>
              <CardAction>
                <CardImage card="report-citation-evidence" />
              </CardAction>
              <p className="text-sm text-muted-foreground">{t('citationEvidenceDescription')}</p>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('columns.url')}</TableHead>
                    <TableHead className="w-24 text-end">{t('columns.citations')}</TableHead>
                    <TableHead className="w-[280px]">{t('columns.citedIn')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payload.citationEvidence.map((c) => (
                    <TableRow key={c.url}>
                      <TableCell className="max-w-[320px]">
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block truncate font-medium hover:underline"
                          title={c.title || c.url}
                        >
                          {c.title || c.url}
                        </a>
                        <span className="block truncate text-xs text-muted-foreground">
                          {c.domain}
                        </span>
                      </TableCell>
                      <TableCell className="text-end">{formatNumber(c.totalCitations)}</TableCell>
                      <TableCell className="whitespace-normal text-xs text-muted-foreground">
                        {c.sourcedPrompts.join(' · ')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </CardImageScope>
  );
}
