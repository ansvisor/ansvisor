/**
 * Vector PDF document for a report (@react-pdf/renderer) — replaces the old
 * html2canvas screenshot approach: selectable text, crisp at any zoom, exact
 * layout control, and no oklch/layout-shift issues. Rendered client-side on
 * demand (see the detail page's download handler); everything draws from the
 * immutable saved payload, mirroring the on-screen section order.
 *
 * Inter is embedded from /public/fonts so Turkish characters (ş, ğ, ı…) in
 * brand names and prompt texts render correctly — the built-in Helvetica
 * only covers WinAnsi. It is registered for each PDF (reportPdf): one Inter
 * for every PDF of a tab lost letters from the second PDF on.
 *
 * With a white label kit in use (00429) it is the agency's: its logo and
 * "Prepared for" the brand with the client's logo on top, its color, its
 * footer line and its name as the author. Without one, Ansvisor's as before.
 */

import {
  pdf,
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Font,
  Svg,
  Path,
  Polyline,
  Line,
  Image,
} from '@react-pdf/renderer';
import type { Report, ReportPromptPerf } from '@/lib/actions/reports';
import type { GoalView } from '@/lib/visibility-goal';
import { formatDate, formatMoney, formatNumber, percentChange } from '@/lib/format';
import { promptListChanged } from '@/lib/reports/same-prompts';
import { reportDay } from '@/lib/reports/title-period';
import { getPlatformName } from '@/lib/traffic-platforms';
import { pdfCanPrint } from '@/lib/reports/comment';
import { withInter } from '@/lib/pdf-font';
import { auditScoreView } from '@/lib/reports/audit-score';
import { shownMentionEvidence } from '@/lib/reports/mention-evidence';
import { visibilityKpis } from '@/lib/reports/visibility-kpis';
import type { ScoreRange } from '@/lib/audit/score-range';
import { reportLook, type ReportBranding } from '@/lib/white-label/kit';
import { LEADERBOARD_MIN_PROMPTS, leaderboardRows } from '@/lib/reports/leaderboard';
import { formatMoneyIn } from '@/lib/traffic-ai-value';

// Word-splitting hyphenation looks broken in tables; wrap whole words only.
Font.registerHyphenationCallback((word) => [word]);

const SLATE = '#94a3b8';
const TEXT = '#111827';
const MUTED = '#6b7280';
const BORDER = '#e5e7eb';
const GREEN = '#059669';
const RED = '#dc2626';

const GOAL_NAMES = {
  ai_visibility: 'Visibility score',
  leaderboard_rank: 'Leaderboard rank',
  share_of_voice: 'Share of voice',
} as const;
const GOAL_WORDS = {
  on_track: 'On track',
  behind: 'Behind',
  reached: 'Reached',
  ended: 'Time’s up',
  early: 'Too early',
  few: 'Too few answers',
  hold: 'On hold: the brand is paused',
} as const;

/** "Visibility score 50 by Mar 31, 2027 · start 38, now 43.9 · On track". */
function goalLine(goal: GoalView): string {
  const figure = (value: number) =>
    goal.metric === 'leaderboard_rank'
      ? `#${value}`
      : goal.metric === 'share_of_voice'
        ? `${value}%`
        : String(value);
  return [
    `${GOAL_NAMES[goal.metric]} ${figure(goal.target)} by ${formatDate(`${goal.endsOn}T12:00:00`)}`,
    goal.start !== null && goal.now !== null
      ? `start ${figure(goal.start)}, ${goal.over ? 'result' : 'now'} ${figure(goal.now)}`
      : null,
    GOAL_WORDS[goal.status],
  ]
    .filter(Boolean)
    .join(' · ');
}

const styles = StyleSheet.create({
  page: {
    fontSize: 9,
    color: TEXT,
    paddingTop: 40,
    paddingHorizontal: 40,
    paddingBottom: 56,
  },
  title: { fontSize: 16, fontWeight: 700 },
  subtitle: { fontSize: 9, color: MUTED, marginTop: 4 },
  rule: { height: 2, marginTop: 10, marginBottom: 16 },
  coverRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  coverLogo: { height: 28, maxWidth: 160, objectFit: 'contain' },
  coverCompany: { fontSize: 11, fontWeight: 700 },
  preparedFor: { fontSize: 10, marginTop: 4 },
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 11, fontWeight: 700, marginBottom: 6 },
  paragraph: { fontSize: 9, lineHeight: 1.5, color: TEXT },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiBox: {
    flex: 1,
    borderWidth: 0.5,
    borderColor: BORDER,
    borderRadius: 4,
    padding: 8,
  },
  kpiLabel: { fontSize: 7, color: MUTED, textTransform: 'uppercase', marginBottom: 3 },
  kpiValueRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  kpiValue: { fontSize: 14, fontWeight: 700 },
  kpiSub: { fontSize: 7, color: MUTED, marginTop: 2 },
  delta: { fontSize: 8, marginBottom: 1 },
  axisLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 3,
  },
  axisLabel: { fontSize: 7, color: MUTED },
  legendRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendSwatch: { width: 8, height: 3, borderRadius: 1 },
  legendText: { fontSize: 7, color: MUTED },
  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 5 },
  barLabel: { width: 110, fontSize: 8, paddingRight: 6 },
  barTrack: {
    flex: 1,
    height: 5,
    backgroundColor: '#f3f4f6',
    borderRadius: 2.5,
    overflow: 'hidden',
  },
  barFill: { height: 5, borderRadius: 2.5 },
  barValue: { width: 40, fontSize: 8, textAlign: 'right' },
  tableHeader: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
    paddingBottom: 4,
    marginBottom: 2,
  },
  tableHeaderCell: { fontSize: 7, fontWeight: 700, color: MUTED, textTransform: 'uppercase' },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: BORDER,
    paddingVertical: 4,
    alignItems: 'center',
  },
  cell: { fontSize: 8 },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.5,
    borderTopColor: BORDER,
    paddingTop: 6,
  },
  footerText: { fontSize: 7, color: MUTED },
});

/** What a Site Audit score's "± 2" means, as the audit report's `audit.range` strings say it. */
function scoreRangeSentence(range: ScoreRange): string {
  return range.low === range.high
    ? `This page's last ${range.audits} audits all scored ${range.low}.`
    : `This page's last ${range.audits} audits scored ${range.low} to ${range.high}, changes to the page included.`;
}

function DeltaText({
  value,
  zeroBaseCount,
  unit = '%',
}: {
  value: number | null;
  zeroBaseCount?: number;
  /** '%' for a percentage change; '' for points, such as the Site Audit score's. */
  unit?: '%' | '';
}) {
  if (zeroBaseCount !== undefined) {
    return <Text style={[styles.delta, { color: GREEN }]}>+{formatNumber(zeroBaseCount)} new</Text>;
  }
  if (value === null) return null;
  const up = value >= 0;
  return (
    <Text style={[styles.delta, { color: up ? GREEN : RED }]}>
      {up ? '+' : ''}
      {value}
      {unit}
    </Text>
  );
}

/** Simple area/line chart drawn with react-pdf SVG primitives. */
function TrendSvg({
  data,
  width,
  height,
  color,
}: {
  data: { date: string; score: number; competitors: number | null }[];
  width: number;
  height: number;
  color: string;
}) {
  const scores = data.flatMap((d) => [d.score, ...(d.competitors !== null ? [d.competitors] : [])]);
  const yMax = Math.max(...scores, 1) * 1.25;
  const x = (i: number) => (i * width) / Math.max(data.length - 1, 1);
  const y = (v: number) => height - (v / yMax) * height;

  const brandPoints = data.map((d, i) => `${x(i)},${y(d.score)}`).join(' ');
  const areaPath = `M0,${height} L${data
    .map((d, i) => `${x(i)},${y(d.score)}`)
    .join(' L')} L${width},${height} Z`;
  const hasCompetitors = data.some((d) => d.competitors !== null);
  const compPoints = hasCompetitors
    ? data.map((d, i) => `${x(i)},${y(d.competitors ?? 0)}`).join(' ')
    : '';

  return (
    <Svg width={width} height={height}>
      {[0.25, 0.5, 0.75].map((f) => (
        <Line
          key={f}
          x1={0}
          y1={height * f}
          x2={width}
          y2={height * f}
          stroke={BORDER}
          strokeWidth={0.5}
        />
      ))}
      <Path d={areaPath} fill={color} fillOpacity={0.12} />
      <Polyline points={brandPoints} fill="none" stroke={color} strokeWidth={1.5} />
      {hasCompetitors && (
        <Polyline
          points={compPoints}
          fill="none"
          stroke={SLATE}
          strokeWidth={1.2}
          strokeDasharray="3 2"
        />
      )}
      <Line x1={0} y1={height} x2={width} y2={height} stroke={BORDER} strokeWidth={1} />
    </Svg>
  );
}

function HBar({
  label,
  pct,
  value,
  color,
}: {
  label: string;
  pct: number;
  value: string;
  color: string;
}) {
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel}>{label}</Text>
      <View style={styles.barTrack}>
        <View
          style={[
            styles.barFill,
            { width: `${Math.min(Math.max(pct, 0), 100)}%`, backgroundColor: color },
          ]}
        />
      </View>
      <Text style={styles.barValue}>{value}</Text>
    </View>
  );
}

function PromptTable({ title, prompts }: { title: string; prompts: ReportPromptPerf[] }) {
  return (
    <View style={styles.section} wrap={false}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.tableHeader}>
        <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Prompt</Text>
        <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>Visibility</Text>
        <Text style={[styles.tableHeaderCell, { width: 40, textAlign: 'right' }]}>Runs</Text>
      </View>
      {prompts.map((p) => (
        <View key={p.text} style={styles.tableRow}>
          <Text style={[styles.cell, { flex: 1, paddingRight: 8 }]}>{p.text}</Text>
          <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
            {typeof p.score === 'number'
              ? p.score
              : typeof p.visibilityRate === 'number'
                ? `${p.visibilityRate}%`
                : `${p.avgVisibility}/100`}
          </Text>
          <Text style={[styles.cell, { width: 40, textAlign: 'right', color: MUTED }]}>
            {formatNumber(p.runs)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** `text`, or `instead` when the PDF's font has no shapes for its letters. */
function pdfText(text: string, instead: string): string {
  return pdfCanPrint(text) ? text : instead;
}

export function ReportPdfDocument({
  report,
  branding = null,
  fontFamily,
}: {
  report: Report;
  /** The kit in use, its logos as PNG or JPEG; null for Ansvisor's look. */
  branding?: ReportBranding | null;
  /** The Inter registered for this PDF (withInter). */
  fontFamily: string;
}) {
  const { payload } = report;
  // The Site Audit score in points; older reports stored it on a 0–1 scale.
  const auditScore = payload.auditScore ? auditScoreView(payload.auditScore) : null;
  const look = reportLook(branding);
  const commentFrom = branding?.companyName || report.comment?.workspace;
  // Every metric field is optional — templates only gather their own
  // sections, so each block below guards on its payload field.
  const maxSov = Math.max(...(payload.shareOfVoice?.byPlatform.map((p) => p.sov) ?? []), 1);
  const trend = payload.visibilityTrend ?? [];
  const hasCompetitorTrend = trend.some((d) => d.competitors !== null);
  // The Visibility score (out of 100, no %) and Prompts with a mention lead,
  // as on the report page; reports from before a field have only what they kept.
  const kpiEntries: {
    label: string;
    value: string;
    change: number | null;
    zeroBaseCount?: number;
    sub?: string;
  }[] = payload.insights
    ? [
        ...visibilityKpis(payload.visibilityRate).map((tile) =>
          tile.kind === 'score'
            ? { label: 'Visibility score', value: `${tile.score}/100`, change: null }
            : {
                label: 'Prompts with a mention',
                value: `${tile.ratePct}%`,
                change: null,
                sub: `${tile.visible} of ${tile.total} prompts`,
              },
        ),
        {
          label: 'Mentions',
          value: formatNumber(payload.insights.totalMentions),
          change: payload.insights.mentionsChange,
          zeroBaseCount:
            Object.hasOwn(payload.insights, 'prevMentions') &&
            payload.insights.prevMentions === 0 &&
            payload.insights.totalMentions > 0
              ? payload.insights.totalMentions
              : undefined,
        },
        {
          label: 'Brand Citations',
          value: formatNumber(payload.insights.totalCitations),
          change: payload.insights.citationsChange,
          zeroBaseCount:
            Object.hasOwn(payload.insights, 'prevCitations') &&
            payload.insights.prevCitations === 0 &&
            payload.insights.totalCitations > 0
              ? payload.insights.totalCitations
              : undefined,
        },
        // Not when staff had turned the brand's sentiment off (00622).
        ...(payload.sentimentOff
          ? []
          : [
              {
                label: 'Positive Sentiment',
                value: `${payload.insights.positiveSentimentPct}%`,
                change: payload.insights.sentimentChange,
              },
            ]),
      ]
    : [];
  // Reports generated before #492 stored competitor entries without these
  // fields even though the type now declares them required — check at
  // runtime rather than trusting the type for immutable, pre-existing data.
  const hasCompetitorVisibilityRate = Boolean(
    payload.competitors?.length &&
    typeof payload.competitors[0].visibilityRate === 'number' &&
    typeof payload.competitors[0].promptCount === 'number',
  );
  const hasCompetitorScore = Boolean(payload.competitors?.some((c) => typeof c.score === 'number'));

  return (
    <Document title={report.title} author={look.author} creator={look.author}>
      <Page size="A4" style={[styles.page, { fontFamily }]}>
        {/* The kit's cover: the agency, and the client it is prepared for. */}
        {branding && (
          <View style={styles.coverRow}>
            {branding.logo ? (
              // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text
              <Image src={branding.logo} style={styles.coverLogo} />
            ) : (
              <Text style={styles.coverCompany}>{branding.companyName ?? ''}</Text>
            )}
            {branding.clientLogo && (
              // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text
              <Image src={branding.clientLogo} style={styles.coverLogo} />
            )}
          </View>
        )}

        {/* Header */}
        <Text style={styles.title}>{report.title}</Text>
        {branding && (
          <Text style={[styles.preparedFor, { color: look.textAccent }]}>
            Prepared for {payload.brandName}
          </Text>
        )}
        <Text style={styles.subtitle}>
          {payload.brandName} · {reportDay(report.dateFrom)} — {reportDay(report.dateTo)} ·
          Generated on {formatDate(report.createdAt)}
        </Text>
        <View style={[styles.rule, { backgroundColor: look.accent }]} />

        {/* The team's own comment (#4266), before the AI's summary. */}
        {report.comment && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {commentFrom ? `Comment from ${pdfText(commentFrom, 'the team')}` : 'Comment'}
            </Text>
            <Text style={styles.paragraph}>
              {pdfText(
                report.comment.text,
                'This comment is on the online version of the report: its letters can’t be printed here.',
              )}
            </Text>
          </View>
        )}

        {/* Executive summary */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Executive Summary</Text>
          <Text style={styles.paragraph}>{payload.summaryText}</Text>
        </View>

        {/* What the changes below compare, when prompts came or went. */}
        {payload.promptComparison && promptListChanged(payload.promptComparison) && (
          <Text style={{ fontSize: 7, color: MUTED, marginTop: -8, marginBottom: 12 }}>
            Changes compare only the prompts answered in both periods:{' '}
            {formatNumber(payload.promptComparison.samePrompts)}. New in this period:{' '}
            {formatNumber(payload.promptComparison.newPrompts)}. Not answered in this period:{' '}
            {formatNumber(payload.promptComparison.droppedPrompts)}.
          </Text>
        )}

        {/* KPI row */}
        {payload.insights && (
          <View style={[styles.section, styles.kpiRow]} wrap={false}>
            {kpiEntries.map((entry) => (
              <View key={entry.label} style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>{entry.label}</Text>
                <View style={styles.kpiValueRow}>
                  <Text style={styles.kpiValue}>{entry.value}</Text>
                  <DeltaText value={entry.change} zeroBaseCount={entry.zeroBaseCount} />
                </View>
                {entry.sub && <Text style={styles.kpiSub}>{entry.sub}</Text>}
              </View>
            ))}
          </View>
        )}
        {payload.insights && (
          <Text style={{ fontSize: 7, color: MUTED, marginTop: -8, marginBottom: 12 }}>
            &quot;Brand Citations&quot; counts citations of your own site in AI answers.
          </Text>
        )}

        {/* The goal with a date */}
        {payload.goal && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Goal</Text>
            <Text style={styles.cell}>{goalLine(payload.goal)}</Text>
            {payload.goal.start !== null && (
              <Text style={{ fontSize: 7, color: MUTED, marginTop: 3 }}>
                7-day averages over the same {payload.goal.prompts} prompts. On track and Behind
                compare the pace so far with an even pace; they are not a forecast.
              </Text>
            )}
          </View>
        )}

        {/* Visibility trend */}
        {trend.length > 1 && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Visibility Trend</Text>
            <TrendSvg data={trend} width={515} height={110} color={look.accent} />
            <View style={styles.axisLabelRow}>
              <Text style={styles.axisLabel}>{trend[0].date}</Text>
              <Text style={styles.axisLabel}>{trend[trend.length - 1].date}</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: look.accent }]} />
                <Text style={styles.legendText}>Your Brand</Text>
              </View>
              {hasCompetitorTrend && (
                <View style={styles.legendItem}>
                  <View style={[styles.legendSwatch, { backgroundColor: SLATE }]} />
                  <Text style={styles.legendText}>Avg. Competitor</Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* The team's own notes */}
        {payload.notes && payload.notes.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Notes</Text>
            <Text style={{ fontSize: 7, color: MUTED, marginBottom: 6 }}>
              What happened outside the tracked answers in this period, as the team noted it.
              Context, not a measured cause.
            </Text>
            {payload.notes.map((note, i) => (
              <View key={i} style={{ flexDirection: 'row', marginBottom: 5 }} wrap={false}>
                <Text style={[styles.cell, { width: 70, color: MUTED }]}>
                  {formatDate(`${note.day}T12:00:00`)}
                </Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cell, { fontWeight: 700 }]}>{note.title}</Text>
                  {note.body ? <Text style={styles.cell}>{note.body}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Share of Voice */}
        {payload.shareOfVoice && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>
              Share of Voice — {payload.shareOfVoice.overallSov}%
            </Text>
            {payload.shareOfVoice.byPlatform.map((p) => (
              <HBar
                key={p.provider}
                label={p.provider}
                pct={(p.sov / maxSov) * 100}
                value={`${p.sov}%`}
                color={look.accent}
              />
            ))}
          </View>
        )}

        {/* Competitor leaderboard */}
        {payload.competitors && payload.competitors.length > 0 && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Competitor Leaderboard</Text>
            {payload.competitors.some((c) => typeof c.score === 'number') && (
              <Text style={{ fontSize: 8, color: MUTED, marginBottom: 6 }}>
                Ranked by Visibility score. Brands named in fewer than {LEADERBOARD_MIN_PROMPTS}{' '}
                prompts are listed last as Low sample.
              </Text>
            )}
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Brand</Text>
              <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>
                {hasCompetitorScore
                  ? 'Visibility score'
                  : hasCompetitorVisibilityRate
                    ? 'Prompts with a mention'
                    : 'Avg. Score'}
              </Text>
              <Text style={[styles.tableHeaderCell, { width: 50, textAlign: 'right' }]}>
                Change
              </Text>
              <Text style={[styles.tableHeaderCell, { width: 55, textAlign: 'right' }]}>
                Mentions
              </Text>
              <Text style={[styles.tableHeaderCell, { width: 55, textAlign: 'right' }]}>
                Citations
              </Text>
            </View>
            {leaderboardRows(payload.competitors).map(({ entry: c, lowSample }) => (
              <View key={c.name} style={styles.tableRow}>
                <Text
                  style={[
                    styles.cell,
                    { flex: 1, paddingRight: 8 },
                    c.isOwnBrand ? { fontWeight: 700, color: look.textAccent } : {},
                  ]}
                >
                  {c.name}
                  {c.isOwnBrand ? ' (you)' : ''}
                  {lowSample ? ' · Low sample' : ''}
                </Text>
                <View style={{ width: 60, alignItems: 'flex-end' }}>
                  <Text style={styles.cell}>
                    {typeof c.score === 'number'
                      ? c.score
                      : hasCompetitorVisibilityRate
                        ? `${c.visibilityRate}%`
                        : c.avgVisibilityScore}
                  </Text>
                  {hasCompetitorVisibilityRate && (
                    <Text style={styles.kpiSub}>
                      {c.visiblePrompts}/{c.promptCount} prompts
                    </Text>
                  )}
                </View>
                <View style={{ width: 50, alignItems: 'flex-end' }}>
                  <DeltaText value={typeof c.score === 'number' ? c.scoreChange : c.change} />
                </View>
                <Text style={[styles.cell, { width: 55, textAlign: 'right' }]}>
                  {formatNumber(c.totalMentions)}
                </Text>
                <Text style={[styles.cell, { width: 55, textAlign: 'right' }]}>
                  {formatNumber(c.totalCitations)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Topic performance */}
        {payload.topicPerformance && payload.topicPerformance.length > 0 && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Topic Performance</Text>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Topic</Text>
              <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>
                Visibility
              </Text>
              <Text style={[styles.tableHeaderCell, { width: 50, textAlign: 'right' }]}>
                Change
              </Text>
              <Text style={[styles.tableHeaderCell, { width: 50, textAlign: 'right' }]}>
                Results
              </Text>
            </View>
            {payload.topicPerformance.map((tp) => (
              <View key={tp.name} style={styles.tableRow}>
                <Text style={[styles.cell, { flex: 1, paddingRight: 8 }]}>{tp.name}</Text>
                <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
                  {typeof tp.score === 'number'
                    ? tp.score
                    : typeof tp.visibilityRate === 'number'
                      ? `${tp.visibilityRate}%`
                      : `${tp.avgVisibility}/100`}
                </Text>
                <View style={{ width: 50, alignItems: 'flex-end' }}>
                  <DeltaText value={tp.change} />
                </View>
                <Text style={[styles.cell, { width: 50, textAlign: 'right', color: MUTED }]}>
                  {tp.results}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Best / worst prompts */}
        {payload.promptPerformance && payload.promptPerformance.best.length > 0 && (
          <PromptTable title="Best Performing Prompts" prompts={payload.promptPerformance.best} />
        )}
        {payload.promptPerformance && payload.promptPerformance.worst.length > 0 && (
          <PromptTable title="Weakest Prompts" prompts={payload.promptPerformance.worst} />
        )}

        {/* Mention evidence (#429) — which answers mentioned the brand, and how */}
        {payload.mentionEvidence && payload.mentionEvidence.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Mention Evidence</Text>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { width: 130 }]}>Prompt</Text>
              <Text style={[styles.tableHeaderCell, { width: 60 }]}>Platform</Text>
              <Text style={[styles.tableHeaderCell, { width: 50 }]}>Date</Text>
              <Text style={[styles.tableHeaderCell, { flex: 1 }]}>How you were mentioned</Text>
            </View>
            {shownMentionEvidence(payload.mentionEvidence).map((m, idx) => (
              <View key={`${m.promptText}-${idx}`} style={styles.tableRow}>
                <Text style={[styles.cell, { width: 130, paddingRight: 6 }]}>{m.promptText}</Text>
                <Text style={[styles.cell, { width: 60, color: MUTED }]}>{m.platform}</Text>
                <Text style={[styles.cell, { width: 50, color: MUTED }]}>{formatDate(m.date)}</Text>
                <Text style={[styles.cell, { flex: 1, color: MUTED }]}>{m.excerpt}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Query fan-out */}
        {payload.queryFanout && payload.queryFanout.length > 0 && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Query Fan-out</Text>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Query</Text>
              <Text style={[styles.tableHeaderCell, { width: 150 }]}>Engines</Text>
              <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>
                Searched
              </Text>
            </View>
            {payload.queryFanout.map((q) => (
              <View key={q.query} style={styles.tableRow}>
                <Text style={[styles.cell, { flex: 1, paddingRight: 8 }]}>{q.query}</Text>
                <Text style={[styles.cell, { width: 150, color: MUTED }]}>
                  {q.engines.join(', ')}
                </Text>
                <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
                  {formatNumber(q.timesSearched)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* AI traffic */}
        {payload.aiTraffic && (
          <View style={styles.section} wrap={false}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
              <Text style={styles.sectionTitle}>
                AI Traffic — {formatNumber(payload.aiTraffic.totalVisits)} visits
              </Text>
              <View style={{ marginBottom: 6 }}>
                <DeltaText value={payload.aiTraffic.change} />
                {/* No % on a handful of visits, as on the AI Traffic page. */}
                {payload.aiTraffic.changeNote === 'new' && (
                  <Text style={[styles.delta, { color: GREEN }]}>new</Text>
                )}
                {payload.aiTraffic.changeNote === 'lowSample' && (
                  <Text style={[styles.delta, { color: MUTED }]}>Low sample</Text>
                )}
              </View>
            </View>
            {payload.aiTraffic.platformBreakdown.map((p) => (
              <View key={p.platform} style={styles.tableRow}>
                <Text style={[styles.cell, { flex: 1 }]}>{p.platform}</Text>
                <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
                  {formatNumber(p.visits)}
                </Text>
              </View>
            ))}
            {payload.aiTraffic.topPages.length > 0 && (
              <View style={{ marginTop: 6 }}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Top Page</Text>
                  <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>
                    Visits
                  </Text>
                </View>
                {payload.aiTraffic.topPages.map((p) => (
                  <View key={p.url} style={styles.tableRow}>
                    <Text style={[styles.cell, { flex: 1, paddingRight: 8 }]}>{p.url}</Text>
                    <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
                      {formatNumber(p.visits)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* What AI visits bought, from Google Analytics (growth plan item 17) */}
        {payload.aiRevenue && (
          <View style={styles.section} wrap={false}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
              <Text style={styles.sectionTitle}>
                AI Revenue —{' '}
                {formatMoneyIn(payload.aiRevenue.revenue, payload.aiRevenue.currency ?? null)}
              </Text>
              <View style={{ marginBottom: 6 }}>
                <DeltaText
                  value={percentChange(payload.aiRevenue.revenue, payload.aiRevenue.revenuePrev)}
                />
              </View>
            </View>
            <Text style={{ fontSize: 8, color: MUTED }}>
              From Google Analytics · {formatNumber(payload.aiRevenue.sessions)} AI sessions ·{' '}
              {formatMoneyIn(payload.aiRevenue.revenuePrev, payload.aiRevenue.currency ?? null)} the
              period before · in the Analytics property&apos;s currency
            </Text>
          </View>
        )}

        {/* HubSpot's AI-sourced pipeline (#2140) */}
        {payload.aiPipeline && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>AI-sourced pipeline (HubSpot)</Text>
            <View style={styles.kpiRow}>
              {[
                {
                  label: 'AI-sourced contacts',
                  value: formatNumber(payload.aiPipeline.totals.contacts),
                  change: percentChange(
                    payload.aiPipeline.totals.contacts,
                    payload.aiPipeline.totals.contactsPrev,
                  ),
                },
                {
                  label: 'AI-influenced deals',
                  value: formatNumber(payload.aiPipeline.totals.deals),
                  change: null,
                },
                {
                  label: 'Open pipeline',
                  value: formatMoney(
                    payload.aiPipeline.totals.openPipeline,
                    payload.aiPipeline.currency,
                  ),
                  change: null,
                },
                {
                  label: 'Won revenue',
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
                <View key={kpi.label} style={styles.kpiBox}>
                  <Text style={styles.kpiLabel}>{kpi.label}</Text>
                  <View style={styles.kpiValueRow}>
                    <Text style={styles.kpiValue}>{kpi.value}</Text>
                    <DeltaText value={kpi.change} />
                  </View>
                </View>
              ))}
            </View>
            {payload.aiPipeline.byEngine.length > 0 && (
              <View style={{ marginTop: 6 }}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.tableHeaderCell, { flex: 1 }]}>AI engine</Text>
                  <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>
                    Contacts
                  </Text>
                  <Text style={[styles.tableHeaderCell, { width: 80, textAlign: 'right' }]}>
                    Won revenue
                  </Text>
                </View>
                {payload.aiPipeline.byEngine.map((e) => (
                  <View key={e.source} style={styles.tableRow}>
                    <Text style={[styles.cell, { flex: 1 }]}>{getPlatformName(e.source)}</Text>
                    <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
                      {formatNumber(e.contacts)}
                    </Text>
                    <Text style={[styles.cell, { width: 80, textAlign: 'right' }]}>
                      {formatMoney(e.wonRevenue, payload.aiPipeline!.currency)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {payload.aiPipeline.byPage.length > 0 && (
              <View style={{ marginTop: 6 }}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Landing page</Text>
                  <Text style={[styles.tableHeaderCell, { width: 80, textAlign: 'right' }]}>
                    Won revenue
                  </Text>
                </View>
                {payload.aiPipeline.byPage.map((p) => (
                  <View key={p.page} style={styles.tableRow}>
                    <Text style={[styles.cell, { flex: 1, paddingRight: 8 }]}>{p.page}</Text>
                    <Text style={[styles.cell, { width: 80, textAlign: 'right' }]}>
                      {formatMoney(p.wonRevenue, payload.aiPipeline!.currency)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {payload.aiPipeline.hubspotNative.contacts > 0 && (
              <Text style={{ fontSize: 8, color: MUTED, marginTop: 6 }}>
                HubSpot also counts {payload.aiPipeline.hubspotNative.contacts} contacts from its
                own AI Referrals source on the brand&apos;s domains, with{' '}
                {payload.aiPipeline.hubspotNative.deals} deals and{' '}
                {formatMoney(
                  payload.aiPipeline.hubspotNative.wonRevenue,
                  payload.aiPipeline.currency,
                )}{' '}
                won. They aren&apos;t in the figures above.
              </Text>
            )}
            <Text style={{ fontSize: 8, color: MUTED, marginTop: 4 }}>
              A deal counts once, in full, credited to its earliest contact who came from an AI
              answer. Won revenue: deals closed won in the period. Open pipeline: deals open when
              the report was made.
            </Text>
          </View>
        )}

        {/* Product Visibility */}
        {payload.shoppingVisibility && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Product Visibility</Text>
            <View style={styles.kpiRow}>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>Product SoV</Text>
                <View style={styles.kpiValueRow}>
                  <Text style={styles.kpiValue}>{payload.shoppingVisibility.shoppingSovPct}%</Text>
                  <DeltaText value={payload.shoppingVisibility.sovChange} />
                </View>
              </View>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>Products Surfaced</Text>
                <Text style={styles.kpiValue}>
                  {formatNumber(payload.shoppingVisibility.productsSurfaced)}
                </Text>
              </View>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>Card Rate</Text>
                <Text style={styles.kpiValue}>{payload.shoppingVisibility.cardRatePct}%</Text>
              </View>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiLabel}>Top Merchant</Text>
                <Text style={[styles.cell, { fontWeight: 700 }]}>
                  {payload.shoppingVisibility.topMerchant ?? '—'}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* Site audit score */}
        {payload.auditScore && auditScore && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Site Audit Score</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              <Text style={{ fontSize: 18, fontWeight: 700 }}>{auditScore.score}</Text>
              {auditScore.range && (
                <Text style={{ fontSize: 10, color: MUTED, marginBottom: 2 }}>
                  ± {auditScore.range.plusMinus}
                </Text>
              )}
              {auditScore.change !== null && (
                <View style={{ marginBottom: 2 }}>
                  <DeltaText value={auditScore.change} unit="" />
                </View>
              )}
              <Text style={[styles.cell, { color: MUTED, marginBottom: 2 }]}>
                {payload.auditScore.url} · audited {formatDate(payload.auditScore.auditedAt)}
              </Text>
            </View>
            {auditScore.range && (
              <Text style={[styles.cell, { color: MUTED, marginTop: 4 }]}>
                {scoreRangeSentence(auditScore.range)}
              </Text>
            )}
          </View>
        )}

        {/* Citations */}
        {payload.citations && (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>
              Top Citation Sources — {formatNumber(payload.citations.totals.domains)} domains ·{' '}
              {formatNumber(payload.citations.totals.citations)} citations
            </Text>
            {payload.citations.topDomains.length > 0 && (
              <View style={{ marginTop: 8 }}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Domain</Text>
                  <Text style={[styles.tableHeaderCell, { width: 80 }]}>Source Type</Text>
                  <Text style={[styles.tableHeaderCell, { width: 60, textAlign: 'right' }]}>
                    Citations
                  </Text>
                  <Text style={[styles.tableHeaderCell, { width: 50, textAlign: 'right' }]}>
                    Usage
                  </Text>
                </View>
                {payload.citations.topDomains.map((d) => (
                  <View key={d.domain} style={styles.tableRow}>
                    <Text style={[styles.cell, { flex: 1, paddingRight: 8 }]}>{d.domain}</Text>
                    <Text style={[styles.cell, { width: 80, color: MUTED }]}>{d.category}</Text>
                    <Text style={[styles.cell, { width: 60, textAlign: 'right' }]}>
                      {formatNumber(d.totalCitations)}
                    </Text>
                    <Text style={[styles.cell, { width: 50, textAlign: 'right' }]}>
                      {d.usagePct}%
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Citation evidence (#429) — the exact URLs and the prompts that surfaced them */}
        {payload.citationEvidence && payload.citationEvidence.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Citation Evidence</Text>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { flex: 1 }]}>URL</Text>
              <Text style={[styles.tableHeaderCell, { width: 55, textAlign: 'right' }]}>
                Citations
              </Text>
              <Text style={[styles.tableHeaderCell, { width: 170 }]}>Cited in</Text>
            </View>
            {payload.citationEvidence.map((c) => (
              <View key={c.url} style={styles.tableRow}>
                <View style={{ flex: 1, paddingRight: 6 }}>
                  <Text style={styles.cell}>{c.title || c.url}</Text>
                  <Text style={[styles.cell, { color: MUTED, fontSize: 7 }]}>{c.url}</Text>
                </View>
                <Text style={[styles.cell, { width: 55, textAlign: 'right' }]}>
                  {formatNumber(c.totalCitations)}
                </Text>
                <Text style={[styles.cell, { width: 170, color: MUTED, fontSize: 7 }]}>
                  {c.sourcedPrompts.join(' · ')}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Footer */}
        <View style={styles.footer} fixed>
          {/* Ansvisor's line, the kit's own, or none. */}
          <Text style={styles.footerText}>{look.footer ?? ''}</Text>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}

/**
 * The report's PDF, with Inter of its own (see withInter): a second PDF in the
 * same tab, another report's or this one again, keeps every letter. `fontDir`
 * holds Inter-Regular.ttf and Inter-Bold.ttf: the app's /fonts in the browser.
 */
export function reportPdf(
  report: Report,
  branding: ReportBranding | null,
  fontDir = '/fonts',
): Promise<Blob> {
  return withInter('Inter', fontDir, (fontFamily) =>
    pdf(<ReportPdfDocument report={report} branding={branding} fontFamily={fontFamily} />).toBlob(),
  );
}
