'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { ArrowRight, Download, Plus, Sparkles } from 'lucide-react';
import { PRIORITY_BADGE } from '@/components/action-center/priority-tone';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GoalCard, GoalEyebrow, goalMainButton } from '@/components/ui/goal-card';
import { platformLabel } from '@/config/platform-labels';
import { actionTexts } from '@/lib/action-center/display';
import type { SourceClass } from '@/lib/citations/classes';
import { refreshYears } from '@/lib/content/current-year';
import { rangePresetPhrase } from '@/lib/date-range-labels';
import { formatMonthDay } from '@/lib/format';
import { demoDay, demoRanking, type DemoAction } from '@/lib/public-demo/snapshot';
import { cn } from '@/lib/utils';
import {
  countChange,
  type Change,
} from '../(dashboard)/dashboard/(brand-visibility)/insights/kpi-format';
import { LockedButton } from './_lock';
import {
  ChangeText,
  DemoHeader,
  DemoLogo,
  DemoTable,
  DemoTabs,
  PeriodPicker,
  PlatformMarks,
  presetOf,
  RankRow,
  ScoreBar,
  useDemoFormat,
  useToday,
  type DemoViewProps,
} from './_parts';

const DemoTrend = dynamic(() => import('./_trend').then((m) => m.DemoTrend), {
  ssr: false,
  loading: () => <div className="h-[308px]" />,
});

const TOOLBAR = 'flex flex-wrap items-center justify-between gap-3';
const BUTTONS = 'flex flex-wrap items-center gap-2';

/* ─── Visibility › Overview ─────────────────────────────────────────────── */

const STRIPE = {
  good: 'border-t-emerald-500',
  bad: 'border-t-red-500',
  neutral: 'border-t-slate-400 dark:border-t-slate-500',
} as const;

function KpiCard({
  label,
  value,
  change,
  sub,
}: {
  label: string;
  value: string;
  change: Change | null;
  sub: string;
}) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-xl border border-t-2 bg-card p-4',
        STRIPE[change?.tone ?? 'neutral'],
      )}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
        <ChangeText change={change} />
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function VisibilityTabs({ shown }: { shown: 'overview' | 'citations' }) {
  const t = useTranslations('brandVisibility.tabs');
  return (
    <DemoTabs
      label={t('label')}
      tabs={[
        shown === 'overview'
          ? { label: t('overview'), current: true }
          : { label: t('overview'), section: 'visibility' },
        { label: t('mentions'), lock: 'mentions' },
        shown === 'citations'
          ? { label: t('citations'), current: true }
          : { label: t('citations'), section: 'citations' },
      ]}
    />
  );
}

function VisibilityToolbar({
  shown,
  period,
  onPeriod,
}: { shown: 'overview' | 'citations' } & Pick<DemoViewProps, 'period' | 'onPeriod'>) {
  const t = useTranslations('publicDemo');
  return (
    <div className={TOOLBAR}>
      <VisibilityTabs shown={shown} />
      <div className={BUTTONS}>
        <PeriodPicker period={period} onPeriod={onPeriod} />
        <LockedButton what="export">
          <Download aria-hidden />
          {t('export')}
        </LockedButton>
      </div>
    </div>
  );
}

export function VisibilityView({ snapshot, period, onPeriod }: DemoViewProps) {
  const t = useTranslations('publicDemo');
  const tKpi = useTranslations('insights.kpi');
  const tPlatforms = useTranslations('insights.platforms');
  const tNav = useTranslations('nav');
  const { f, words, locale, change } = useDemoFormat();
  const data = snapshot.periods[period];
  const { brand, before } = data;
  const ranking = demoRanking(snapshot, period);
  const at = ranking.findIndex((r) => r.own);
  const ahead = ranking[at - 1];
  const scoreChange = change(brand.score, before?.score ?? null);
  const platforms = [...data.platforms].sort((a, b) => b.score - a.score);
  const moved = data.platforms
    .flatMap((p) => (p.scoreBefore === null ? [] : [{ id: p.id, by: p.score - p.scoreBefore }]))
    .sort((a, b) => b.by - a.by);
  const gained = moved[0]?.by > 0 ? moved[0] : null;
  const lost = (moved.at(-1)?.by ?? 0) < 0 ? moved.at(-1) : null;
  const bold = (chunks: React.ReactNode) => <strong className="font-semibold">{chunks}</strong>;

  return (
    <>
      <DemoHeader
        title={tNav('insights')}
        subtitle={t('subtitle', { brand: snapshot.brand.name })}
      />
      <VisibilityToolbar shown="overview" period={period} onPeriod={onPeriod} />
      <section
        aria-label={t('summary.label')}
        className="dark flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl border border-[#33302a] bg-[#1c1a17] px-4 py-3 text-sm text-foreground"
      >
        <span>
          {t.rich('summary.score', { score: f.number(brand.score), b: bold })}{' '}
          <ChangeText change={scoreChange} />
        </span>
        <span>
          {ahead
            ? t.rich('summary.rankBehind', {
                rank: at + 1,
                count: ranking.length,
                gap: f.number(Math.round((ahead.score - brand.score) * 10) / 10),
                name: ahead.name,
                b: bold,
              })
            : t.rich('summary.rank', { rank: at + 1, count: ranking.length, b: bold })}
        </span>
        {gained && (
          <span>{t.rich('summary.gained', { platform: platformLabel(gained.id), b: bold })}</span>
        )}
        {lost && (
          <span>{t.rich('summary.lost', { platform: platformLabel(lost.id), b: bold })}</span>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-5">
        <KpiCard
          label={tKpi('visibility')}
          value={f.number(brand.score)}
          change={scoreChange}
          sub={tKpi('rankOf', { rank: at + 1, count: ranking.length })}
        />
        <KpiCard
          label={tKpi('mentions')}
          value={f.number(brand.mentions)}
          change={countChange(brand.mentions, before?.mentions ?? null, words, locale)}
          sub={t('kpi.mentions', {
            share: f.percent(Math.round((brand.mentions / brand.answers) * 100)),
          })}
        />
        <KpiCard
          label={tKpi('citations')}
          value={f.number(brand.citations)}
          change={countChange(brand.citations, before?.citations ?? null, words, locale)}
          sub={t('kpi.citations')}
        />
        <KpiCard
          label={tKpi('shareOfVoice')}
          value={f.percent(data.shareOfVoice)}
          change={change(data.shareOfVoice, data.shareOfVoiceBefore, { percent: true })}
          sub={tKpi('shareOfVoiceSub')}
        />
        <KpiCard
          label={tKpi('trackedAnswers')}
          value={f.number(brand.answers)}
          change={null}
          sub={t('kpi.answers', { count: snapshot.platforms.length })}
        />
      </div>

      <div className="grid gap-4 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <TrendCard snapshot={snapshot} period={period} />
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm font-medium">{t('leaderboard')}</CardTitle>
            <a
              href="#competitors"
              className="text-xs text-muted-foreground underline-offset-4 hover:underline"
            >
              {t('seeCompetitors')}
            </a>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2">
              {ranking.map((row, i) => (
                <RankRow key={row.key} row={row} rank={i + 1} />
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">{tPlatforms('title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <DemoTable
            label={tPlatforms('tableLabel')}
            minWidth="min-w-[560px]"
            head={[
              { label: tPlatforms('platform') },
              { label: tPlatforms('visibility') },
              { label: tPlatforms('change') },
              { label: tKpi('mentions'), end: true },
              { label: tKpi('citations'), end: true },
            ]}
          >
            {platforms.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="flex items-center gap-2 font-medium">
                    <AIProviderAvatar provider={resolveAIProvider(platformLabel(p.id))} plain />
                    {platformLabel(p.id)}
                  </span>
                </td>
                <td>
                  <ScoreBar score={p.score} />
                </td>
                <td className="whitespace-nowrap">
                  <ChangeText change={change(p.score, p.scoreBefore)} />
                </td>
                <td className="text-end tabular-nums">{f.number(p.mentions)}</td>
                <td className="text-end tabular-nums">{f.number(p.citations)}</td>
              </tr>
            ))}
          </DemoTable>
        </CardContent>
      </Card>
    </>
  );
}

function TrendCard({ snapshot, period }: Pick<DemoViewProps, 'snapshot' | 'period'>) {
  const t = useTranslations('publicDemo');
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium">{t('trend')}</CardTitle>
      </CardHeader>
      <CardContent>
        <DemoTrend snapshot={snapshot} period={period} />
      </CardContent>
    </Card>
  );
}

/*
 * The sample brand's own words (prompts, topics, page titles, a brief) stay as
 * written, in English. <bdi> keeps their punctuation in place in Arabic.
 */

/* ─── Prompts ───────────────────────────────────────────────────────────── */

export function PromptsView({ snapshot, period, onPeriod }: DemoViewProps) {
  const t = useTranslations('publicDemo');
  const tNav = useTranslations('nav');
  const tColumns = useTranslations('prompts.columns.labels');
  const tStatus = useTranslations('prompts.status');
  const tHeader = useTranslations('prompts.header');
  const { f } = useDemoFormat();
  const topicOf = new Map(snapshot.topics.map((topic) => [topic.key, topic.name]));
  const rows = snapshot.prompts
    .flatMap((prompt) => {
      const figures = snapshot.periods[period].prompts.find((p) => p.key === prompt.key);
      return figures ? [{ ...prompt, ...figures }] : [];
    })
    .sort((a, b) => b.score - a.score);

  return (
    <>
      <DemoHeader
        title={tNav('prompts')}
        subtitle={t('promptsSubtitle', {
          count: rows.length,
          platforms: snapshot.platforms.length,
        })}
      />
      <div className={TOOLBAR}>
        <DemoTabs
          label={t('promptTabs')}
          tabs={[
            { label: tHeader('view.tracked'), current: true },
            { label: tHeader('view.suggestions'), lock: 'suggestPrompts' },
            { label: tNav('topics'), lock: 'topics' },
            { label: tHeader('tabs.fanouts'), lock: 'fanouts' },
          ]}
        />
        <div className={BUTTONS}>
          <PeriodPicker period={period} onPeriod={onPeriod} />
          <LockedButton what="suggestPrompts">
            <Sparkles aria-hidden />
            {t('suggest')}
          </LockedButton>
          <LockedButton what="addPrompt" variant="default">
            <Plus aria-hidden />
            {tHeader('addPrompt')}
          </LockedButton>
        </div>
      </div>
      <Card>
        <CardContent>
          <DemoTable
            label={tNav('trackedPrompts')}
            minWidth="min-w-[820px]"
            head={[
              { label: t('prompt') },
              { label: tColumns('topic') },
              { label: tColumns('status') },
              { label: tColumns('platforms') },
              { label: tColumns('visibility') },
              { label: tColumns('mentions'), end: true },
              { label: tColumns('citations'), end: true },
            ]}
          >
            {rows.map((row) => (
              <tr key={row.key}>
                <td className="min-w-56 font-medium">
                  <bdi>{refreshYears(row.text)}</bdi>
                </td>
                <td className="text-muted-foreground">
                  <bdi>{topicOf.get(row.topic)}</bdi>
                </td>
                <td>
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {tStatus('active')}
                  </span>
                </td>
                <td>
                  <PlatformMarks platforms={snapshot.platforms} />
                </td>
                <td>
                  <ScoreBar score={row.score} />
                </td>
                <td className="text-end tabular-nums">{f.number(row.mentions)}</td>
                <td className="text-end tabular-nums">{f.number(row.citations)}</td>
              </tr>
            ))}
          </DemoTable>
        </CardContent>
      </Card>
    </>
  );
}

/* ─── Competitors ───────────────────────────────────────────────────────── */

export function CompetitorsView({ snapshot, period, onPeriod }: DemoViewProps) {
  const t = useTranslations('publicDemo');
  const tCompetitors = useTranslations('competitors');
  const tCommon = useTranslations('common');
  const { f } = useDemoFormat();
  const ranking = demoRanking(snapshot, period);
  const at = ranking.findIndex((r) => r.own);
  const you = ranking[at];
  const ahead = ranking[at - 1];
  const progress = ahead ? Math.round((you.score / ahead.score) * 100) : 100;

  return (
    <>
      <DemoHeader title={tCompetitors('title')} subtitle={snapshot.brand.name} />
      <div className={TOOLBAR}>
        <PeriodPicker period={period} onPeriod={onPeriod} />
        <div className={BUTTONS}>
          <LockedButton what="suggestCompetitors">
            <Sparkles aria-hidden />
            {t('suggest')}
          </LockedButton>
          <LockedButton what="addCompetitor" variant="default">
            <Plus aria-hidden />
            {tCompetitors('add')}
          </LockedButton>
        </div>
      </div>
      {ahead && (
        <GoalCard>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1 basis-64">
              <GoalEyebrow>
                {tCompetitors('goal.eyebrow', {
                  period: rangePresetPhrase(presetOf(period), tCommon),
                })}
              </GoalEyebrow>
              <h2 className="mt-1.5 text-lg font-semibold">
                {tCompetitors('goal.pass', { competitor: ahead.name, rank: at })}
              </h2>
              <p className="text-sm text-muted-foreground">
                {tCompetitors('goal.away', {
                  competitor: ahead.name,
                  them: f.number(ahead.score),
                  you: f.number(you.score),
                  gap: f.number(Math.round((ahead.score - you.score) * 10) / 10),
                })}
              </p>
              <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-400"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {tCompetitors('goal.progress', { percent: f.percent(progress) })}
              </p>
            </div>
            <LockedButton what="plan" variant="default" className={goalMainButton}>
              {t('buildPlan')}
              <ArrowRight className="rtl:-scale-x-100" aria-hidden />
            </LockedButton>
          </div>
        </GoalCard>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">
            {tCompetitors('trackedCompetitors')}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {tCompetitors('windowLastDays', { days: period })}
          </p>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {ranking.map((row, i) => (
              <RankRow key={row.key} row={row} rank={i + 1} />
            ))}
          </ol>
        </CardContent>
      </Card>
      <TrendCard snapshot={snapshot} period={period} />
    </>
  );
}

/* ─── Visibility › Citations ────────────────────────────────────────────── */

/** The classes the sample has, in the page's order, in its colours (citations/_source-classes.tsx). */
const CLASSES: { name: Exclude<SourceClass, 'gap'>; color: string }[] = [
  { name: 'yours', color: 'bg-[#257de0] dark:bg-[#338ced]' },
  { name: 'earned', color: 'bg-[#f47230] dark:bg-[#e76624]' },
  { name: 'social', color: 'bg-[#00b894] dark:bg-[#00a888]' },
  { name: 'competitor', color: 'bg-[#f2a600] dark:bg-[#d28e05]' },
];

export function CitationsView({ snapshot, period, onPeriod }: DemoViewProps) {
  const t = useTranslations('publicDemo');
  const tNav = useTranslations('nav');
  const tCitations = useTranslations('citations');
  const { f } = useDemoFormat();
  const { citations, brand } = snapshot.periods[period];
  const share = (n: number) => f.percent(Math.round((n / citations.total) * 100));
  const bold = (chunks: React.ReactNode) => <strong className="font-semibold">{chunks}</strong>;
  const classes = CLASSES.map((c) => {
    const sites = citations.domains.filter((d) => d.sourceClass === c.name);
    return { ...c, sites: sites.length, count: sites.reduce((sum, d) => sum + d.citations, 0) };
  }).filter((c) => c.count > 0);

  return (
    <>
      <DemoHeader
        title={tNav('insights')}
        subtitle={t('subtitle', { brand: snapshot.brand.name })}
      />
      <VisibilityToolbar shown="citations" period={period} onPeriod={onPeriod} />
      <p className="text-sm">
        {tCitations.rich('summary.citations', {
          count: citations.total,
          results: brand.answers,
          b: bold,
        })}
        {' · '}
        {tCitations.rich('summary.domains', { count: citations.domains.length, b: bold })}
        {' · '}
        {tCitations.rich('summary.topSource', {
          domain: citations.domains[0].domain,
          share: share(citations.domains[0].citations),
          b: bold,
        })}
      </p>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">{tCitations('classes.title')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('classesHint')}</p>
        </CardHeader>
        <CardContent>
          <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-full">
            {classes.map((c) => (
              <span key={c.name} className={c.color} style={{ flexGrow: c.count }} />
            ))}
          </div>
          <ul className="mt-4 grid gap-3 @sm:grid-cols-2 @3xl:grid-cols-4">
            {classes.map((c) => (
              <li key={c.name} className="rounded-lg border px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  <span aria-hidden className={cn('size-2 rounded-full', c.color)} />
                  {tCitations(`classes.names.${c.name}`)}
                </p>
                <p className="mt-0.5 text-xl font-semibold tabular-nums">{share(c.count)}</p>
                <p className="text-xs text-muted-foreground">
                  {tCitations('classes.counts', { domains: c.sites, citations: c.count })}
                </p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">{tCitations('sourcesTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <DemoTable
            label={tCitations('sourcesTitle')}
            minWidth="min-w-[640px]"
            head={[
              { label: t('domain') },
              { label: t('type') },
              { label: t('platforms') },
              { label: t('usage'), end: true },
              { label: tNav('citations'), end: true },
            ]}
          >
            {citations.domains.map((d) => (
              <tr key={d.domain}>
                <td>
                  <span className="flex items-center gap-2.5 font-medium">
                    <DemoLogo src={snapshot.sites[d.domain]} className="size-6" />
                    {d.domain}
                  </span>
                </td>
                <td>
                  <Badge variant="outline">{tCitations(`classes.names.${d.sourceClass}`)}</Badge>
                </td>
                <td>
                  <PlatformMarks platforms={d.platforms} />
                </td>
                <td className="text-end tabular-nums">
                  {f.percent(Math.round((d.answers / brand.answers) * 100))}
                </td>
                <td className="text-end tabular-nums">{f.number(d.citations)}</td>
              </tr>
            ))}
          </DemoTable>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">{t('topPages')}</CardTitle>
        </CardHeader>
        <CardContent>
          <DemoTable
            label={t('topPages')}
            minWidth="min-w-[560px]"
            head={[
              { label: t('page') },
              { label: t('platforms') },
              { label: tNav('citations'), end: true },
            ]}
          >
            {citations.pages.map((p) => (
              <tr key={p.url}>
                {/* The made-up sites don't exist, so their pages aren't links. */}
                <td>
                  <span className="block font-medium">
                    <bdi>{refreshYears(p.title)}</bdi>
                  </span>
                  <span className="block text-xs break-all text-muted-foreground">
                    <bdi>{refreshYears(p.url.replace(/^https?:\/\//, ''))}</bdi>
                  </span>
                </td>
                <td>
                  <PlatformMarks platforms={p.platforms} />
                </td>
                <td className="text-end tabular-nums">{f.number(p.citations)}</td>
              </tr>
            ))}
          </DemoTable>
        </CardContent>
      </Card>
    </>
  );
}

/* ─── Action Center › Actions ───────────────────────────────────────────── */

function ActionCard({ action }: { action: DemoAction }) {
  const t = useTranslations('publicDemo');
  const tBoard = useTranslations('actionCenter.actionsPage.board');
  const tCategories = useTranslations('actionCenter.actionCategories');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const { f, locale } = useDemoFormat();
  const today = useToday();
  const { title } = actionTexts(action, tTexts);
  return (
    <li className="space-y-2.5 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className={PRIORITY_BADGE[action.priorityLevel]}>
          {f.number(action.priorityScore)}
        </Badge>
        <Badge variant="outline">{tCategories(action.category)}</Badge>
      </div>
      <p className="text-sm leading-snug font-medium">
        <bdi>{refreshYears(title)}</bdi>
      </p>
      {action.status === 'completed' ? (
        <p className="min-h-4 text-xs text-muted-foreground">
          {today &&
            tBoard('completedOn', {
              date: formatMonthDay(`${demoDay(today, action.daysAgo)}T00:00:00Z`, 'UTC', locale),
            })}
        </p>
      ) : (
        <>
          <div>
            <p className="mb-1 flex justify-between text-xs text-muted-foreground">
              <span>{tBoard('steps')}</span>
              <span className="tabular-nums">
                {tBoard('stepsValue', {
                  completed: f.number(action.stepsDone),
                  total: f.number(action.stepsTotal),
                })}
              </span>
            </p>
            <div aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-amber-500"
                style={{ width: `${(action.stepsDone / action.stepsTotal) * 100}%` }}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {action.status === 'new' ? (
              <LockedButton what="startAction" size="sm">
                {t('start')}
              </LockedButton>
            ) : (
              <LockedButton what="completeAction" size="sm">
                {t('done')}
              </LockedButton>
            )}
            <LockedButton what="assignAction" size="sm">
              {tBoard('assign')}
            </LockedButton>
          </div>
        </>
      )}
    </li>
  );
}

export function ActionsView({ snapshot }: DemoViewProps) {
  const t = useTranslations('publicDemo');
  const tNav = useTranslations('nav');
  const tViews = useTranslations('actionCenter.views');
  const tBoard = useTranslations('actionCenter.actionsPage.board');
  const tStatus = useTranslations('actionCenter.actionsPage.status');
  const { f } = useDemoFormat();
  const of = (status: DemoAction['status']) => snapshot.actions.filter((a) => a.status === status);
  const byPriority = (a: DemoAction, b: DemoAction) => b.priorityScore - a.priorityScore;
  const todo = of('new').sort(byPriority);
  const doing = of('in_progress').sort(byPriority);
  const completed = of('completed').sort((a, b) => a.daysAgo - b.daysAgo);
  const columns = [
    { title: tBoard('toDo'), actions: todo },
    { title: tStatus('in_progress'), actions: doing },
    { title: tStatus('completed'), actions: completed },
  ];

  return (
    <>
      <DemoHeader title={tNav('actionCenter')} subtitle={t('actionsSubtitle')} />
      <DemoTabs
        label={t('actionTabs')}
        tabs={[
          { label: tNav('actions'), current: true },
          { label: tNav('signals'), lock: 'signals' },
          { label: tNav('agents'), lock: 'agents' },
        ]}
      />
      <DemoTabs
        label={tViews('label')}
        tabs={[
          { label: tViews('today'), lock: 'today' },
          { label: tViews('playbook'), lock: 'playbook' },
          { label: tViews('all'), current: true },
        ]}
      />
      <dl className="grid grid-cols-3 gap-3">
        {[
          { label: t('openActions'), count: todo.length + doing.length },
          { label: tStatus('in_progress'), count: doing.length },
          { label: tStatus('completed'), count: completed.length },
        ].map((item) => (
          <div
            key={item.label}
            className="flex flex-col-reverse justify-end rounded-xl border bg-card px-2 py-3 sm:p-4"
          >
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{f.number(item.count)}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-3 @2xl:grid-cols-3">
        {columns.map((column) => (
          <section key={column.title} className="rounded-xl border bg-muted p-3">
            <h2 className="mb-2.5 flex items-center justify-between text-sm font-semibold">
              {column.title}
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {f.number(column.actions.length)}
              </span>
            </h2>
            <ul className="space-y-2.5">
              {column.actions.map((action) => (
                <ActionCard key={`${action.kind}-${action.daysAgo}`} action={action} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
