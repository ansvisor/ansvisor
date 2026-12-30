'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  ChevronDown,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Minus,
  Sparkles,
  Copy,
} from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type {
  AuditResult,
  AuditSignal,
  AuditRecommendation,
  GoogleEligibility,
} from '@/lib/actions/audits';
import {
  firstPersonEvidence,
  languageName,
  readingEvidence,
  type ReadingEvidence,
} from '@/lib/audit/reading-evidence';
import { scoreRange, type ScoreRange } from '@/lib/audit/score-range';
import { AgentReadinessCard } from './agent-readiness';
import { AUTHORITY_SIGNAL, AuthoritySources } from './authority-sources';
import { BOT_ACCESS_SIGNAL, BotAccess } from './bot-access';
import {
  BRAND_ENTITY_SIGNAL,
  BrandEntityFinding,
  BrandEntityFix,
  brandEntityEvidence,
} from './brand-entity';
import { NO_JS_SIGNAL, NoJsFinding, noJsEvidence } from './no-js-finding';
import { GoogleEligibilitySection, type GoogleRecheck } from './google-eligibility';
import { SignalComparison } from './signal-comparison';
import { STATUS_COLOR, STATUS_ICON } from './status-icon';
import { ScoreRangeMark, useScoreRangeTip } from './score-range';
import { ScoreFormula } from './score-formula';
import { formatMonthDay } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import type { AuditCitationDrop } from '@/lib/audit/citation-drop';
import { cn } from '@/lib/utils';
import { auditNextGoal } from '@/lib/audit/next-goal';
import { GoalCard } from '@/components/ui/goal-card';
import { useRubricText, type RubricSignalField } from '@/hooks/use-rubric-text';
import { useAiText } from '@/hooks/use-ai-text';
import { auditRecommendationField } from '@/lib/i18n/ai-text-client';

// Display order + labels for the five rubric categories (keys come from the
// server's categoryScores). Mirrors the rubric category weights.
export const CATEGORY_META: { key: string; label: string; weight: number }[] = [
  { key: 'structure', label: 'Structure', weight: 0.25 },
  { key: 'content', label: 'Content', weight: 0.25 },
  { key: 'authority', label: 'Authority', weight: 0.2 },
  { key: 'eeat', label: 'E-E-A-T', weight: 0.2 },
  { key: 'trust', label: 'Trust', weight: 0.1 },
];

export function pct(score: number | null): number | null {
  return score === null ? null : Math.round(score * 100);
}

/**
 * A score's band, from the number shown (out of 100, rounded): Good from 70,
 * Needs work from 40, else Poor. Never the raw score, so a 69.6 shown as 70
 * reads Good like any other 70.
 */
export function scoreBand(score: number | null): 'good' | 'needsWork' | 'poor' | null {
  const shown = pct(score);
  if (shown === null) return null;
  if (shown >= 70) return 'good';
  if (shown >= 40) return 'needsWork';
  return 'poor';
}

/** One class per band; null for no score. */
function byBand<T>(
  score: number | null,
  none: T,
  classes: Record<'good' | 'needsWork' | 'poor', T>,
): T {
  const band = scoreBand(score);
  return band === null ? none : classes[band];
}

/*
 * Scores and their bars in one tone, ink (the owner's mockup, idea 8, 5 Dec
 * 2026): only a Poor score, under 40, turns red, so the warning stands out
 * instead of three colours all as loud. The band's name (Good, Needs work)
 * still says where it stands.
 */
export function scoreColor(score: number | null): string {
  return byBand(score, 'text-muted-foreground', {
    good: 'text-foreground',
    needsWork: 'text-foreground',
    poor: 'text-destructive',
  });
}

export function barColor(score: number | null): string {
  return byBand(score, 'bg-muted', {
    good: 'bg-foreground',
    needsWork: 'bg-foreground',
    poor: 'bg-destructive',
  });
}

// Strong evidence stands out; the hygiene and informational levels stay quiet (SA-010).
const EVIDENCE_VARIANT = {
  strong: 'default',
  likely: 'secondary',
  hygiene: 'outline',
  informational: 'outline',
} as const;

function gradeKey(score: number | null): 'good' | 'needsWork' | 'poor' | null {
  return scoreBand(score);
}

/** The score out of 100 on a ring, with its range ("64 ± 2") when it has one. */
export function ScoreGauge({
  score,
  range = null,
}: {
  score: number | null;
  range?: ScoreRange | null;
}) {
  const p = pct(score) ?? 0;
  const radius = 52;
  const circ = 2 * Math.PI * radius;
  const dash = (p / 100) * circ;
  const stroke = byBand(score, 'stroke-muted-foreground', {
    good: 'stroke-foreground',
    needsWork: 'stroke-foreground',
    poor: 'stroke-destructive',
  });
  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={radius} fill="none" strokeWidth="10" className="stroke-muted" />
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          className={cn('transition-all duration-700', stroke)}
          strokeDasharray={`${dash} ${circ}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="flex items-baseline gap-1">
          <span className={cn('text-4xl font-bold tabular-nums', scoreColor(score))}>
            {pct(score) ?? '—'}
          </span>
          {range && score !== null && (
            <ScoreRangeMark range={range} spoken={false} className="text-sm tabular-nums" />
          )}
        </span>
        <span className="text-[11px] text-muted-foreground">/ 100</span>
      </div>
    </div>
  );
}

// A value only the brand knows, for the user to fill in ("Your input
// needed"), e.g. "[customer name]" or "[your price]". The guard takes out a
// figure the page doesn't have: none is left to research.
const PLACEHOLDER = /(\[[A-Za-z][A-Za-z ]{1,38}\])/;

/**
 * AI answers cited the page less after its text changed since its previous
 * audit (#3534), with a link to that audit to compare.
 */
function CitationDropNote({ drop }: { drop: AuditCitationDrop }) {
  const t = useTranslations('audit');
  const from = formatMonthDay(drop.changedAfter);
  return (
    <p className="flex items-start justify-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:justify-start dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        {t('citationDrop', {
          from,
          to: formatMonthDay(drop.changedBy),
          days: drop.days,
          before: drop.before,
          after: drop.after,
        })}{' '}
        <Link
          href={`/dashboard/audit/${drop.previousAuditId}`}
          data-card-image="skip"
          className="font-medium underline underline-offset-2"
        >
          {t('citationDropCompare', { date: from })}
        </Link>
      </span>
    </p>
  );
}

function hasPlaceholder(text: string | null | undefined): boolean {
  return !!text && PLACEHOLDER.test(text);
}

function DraftBlock({ text, copyLabel }: { text: string; copyLabel: string }) {
  const t = useTranslations('audit');
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => toast.success(t('copied')),
      () => toast.error(t('copyFailed')),
    );
  };
  return (
    <div className="relative rounded-md border bg-muted/50 p-3">
      <Button
        variant="ghost"
        size="icon"
        className="absolute end-1 top-1 h-7 w-7"
        onClick={copy}
        aria-label={copyLabel}
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
      <pre className="whitespace-pre-wrap pe-8 text-xs leading-relaxed text-foreground">
        {text.split(PLACEHOLDER).map((part, i) =>
          i % 2 === 1 ? (
            <mark
              key={i}
              title={t('inputNeeded')}
              className="rounded bg-amber-100 px-0.5 font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200"
            >
              {part}
            </mark>
          ) : (
            part
          ),
        )}
      </pre>
    </div>
  );
}

/** The draft and code to paste, with a reminder when they hold placeholders. */
function PasteBlocks({ rec }: { rec: AuditRecommendation }) {
  const t = useTranslations('audit');
  if (!rec.draft && !rec.code) return null;
  return (
    <>
      {rec.draft && <DraftBlock text={rec.draft} copyLabel={t('copyDraft')} />}
      {rec.code && <DraftBlock text={rec.code} copyLabel={t('copyCode')} />}
      {(hasPlaceholder(rec.draft) || hasPlaceholder(rec.code)) && (
        <p className="text-xs text-muted-foreground">{t('placeholderNote')}</p>
      )}
    </>
  );
}

/** Readability's finding in parts: its score by the language's formula, then sentences, words and paragraphs. */
function ReadingFinding({ evidence }: { evidence: ReadingEvidence }) {
  const t = useTranslations('audit');
  const tFormula = useTranslations('contentEditor.editor.quality.formulas');
  const language = languageName(evidence.language);
  return (
    <div>
      <p>
        <span className="font-medium text-foreground">{t('finding')}: </span>
        {evidence.formula && evidence.readingScore !== null
          ? t('evidence.reading', {
              score: evidence.readingScore,
              formula: tFormula(evidence.formula),
              language,
            })
          : t('evidence.readingNoFormula', { language })}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 ps-5">
        <li>{t('evidence.sentences', { words: evidence.wordsPerSentence })}</li>
        <li>
          {evidence.syllablesPerWord !== null
            ? t('evidence.words', {
                syllables: evidence.syllablesPerWord,
                letters: evidence.lettersPerWord,
              })
            : t('evidence.wordsLetters', { letters: evidence.lettersPerWord })}
        </li>
        {evidence.wordsPerParagraph !== null && evidence.mobileLinesPerParagraph !== null && (
          <li>
            {t('evidence.paragraphs', {
              words: evidence.wordsPerParagraph,
              lines: evidence.mobileLinesPerParagraph,
            })}
          </li>
        )}
      </ul>
    </div>
  );
}

/** What a check found, from its evidence: its reason, or readability's and first person's counts. */
function Finding({ signal }: { signal: AuditSignal }) {
  const t = useTranslations('audit');
  const evidence = signal.evidence ?? {};
  if (typeof evidence.reason === 'string' && evidence.reason) {
    return (
      <p>
        <span className="font-medium text-foreground">{t('finding')}: </span>
        {evidence.reason}
      </p>
    );
  }
  // AI bot access: each bot's answer, from robots.txt and the live test (SA-008).
  if (signal.key === BOT_ACCESS_SIGNAL) return <BotAccess signal={signal} />;
  // Brand entity: the Wikidata item found by the brand's domain, and its facts (#3474).
  const entity = signal.key === BRAND_ENTITY_SIGNAL ? brandEntityEvidence(evidence) : null;
  if (entity) return <BrandEntityFinding evidence={entity} />;
  // Main text without JavaScript: how much a bot misses, and where (SA-009).
  const noJs = signal.key === NO_JS_SIGNAL ? noJsEvidence(evidence) : null;
  if (noJs) return <NoJsFinding evidence={noJs} />;
  const reading = signal.key === 'readability' ? readingEvidence(evidence) : null;
  if (reading) return <ReadingFinding evidence={reading} />;
  const told = signal.key === 'first-person' ? firstPersonEvidence(evidence) : null;
  if (told) {
    return (
      <p>
        <span className="font-medium text-foreground">{t('finding')}: </span>
        {t('evidence.firstPerson', {
          count: told.firstPersonSentences,
          total: told.sentences,
          language: languageName(told.language),
        })}
      </p>
    );
  }
  return null;
}

function SignalRow({
  signal,
  recommendation,
}: {
  signal: AuditSignal;
  recommendation?: AuditRecommendation;
}) {
  const [open, setOpen] = useState(false);
  const Icon = STATUS_ICON[signal.status] ?? Minus;
  const t = useTranslations('audit');
  const rubric = useRubricText();
  const words = (field: RubricSignalField, english: string) =>
    rubric.signal(signal.key, field, english);
  // Brand entity's fix is by case, from its evidence (#3474); an older audit's is the rubric's.
  const entity =
    signal.key === BRAND_ENTITY_SIGNAL ? brandEntityEvidence(signal.evidence ?? {}) : null;

  return (
    <div className="break-inside-avoid border-b last:border-b-0">
      <button
        type="button"
        data-print-keep
        data-card-image="keep"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 py-3 text-start hover:bg-muted/40"
        aria-expanded={open}
        aria-controls={`signal-panel-${signal.key}`}
      >
        <Icon className={cn('h-4 w-4 shrink-0', STATUS_COLOR[signal.status])} />
        <span className="flex-1 text-sm font-medium">{words('label', signal.label)}</span>
        {signal.evidenceLevel === 'informational' && (
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            {t('notScored')}
          </span>
        )}
        {signal.evidenceLevel && (
          <Badge
            variant={EVIDENCE_VARIANT[signal.evidenceLevel] ?? 'outline'}
            className="whitespace-nowrap text-[10px] font-medium"
          >
            {t(`evidenceLevel.${signal.evidenceLevel}`)}
          </Badge>
        )}
        <ChevronDown
          data-card-image="skip"
          className={cn(
            'h-4 w-4 text-muted-foreground transition-transform print:hidden',
            open && 'rotate-180',
          )}
        />
      </button>
      {/* Closed, it is still there for paper: a printed report shows every check open (#3628). */}
      <div
        id={`signal-panel-${signal.key}`}
        className={cn(
          'space-y-2 pb-4 ps-7 text-sm text-muted-foreground',
          !open && 'hidden print:block',
        )}
      >
        <Finding signal={signal} />
        {signal.key === AUTHORITY_SIGNAL ? (
          <AuthoritySources signal={signal} />
        ) : (
          signal.what && <p>{words('what', signal.what)}</p>
        )}
        {signal.why && (
          <p>
            <span className="font-medium text-foreground">{t('why')}: </span>
            {words('why', signal.why)}
          </p>
        )}
        {signal.evidenceNote && (
          <p>
            <span className="font-medium text-foreground">{t('evidenceNote')}: </span>
            {words('evidenceNote', signal.evidenceNote)}
            {signal.evidenceLevel === 'informational' && ` ${t('notScored')}.`}
          </p>
        )}
        {/* Prefer the page-specific AI recommendation when we have one; fall
              back to the rubric's generic fix otherwise. */}
        {entity && signal.status !== 'pass' ? (
          <BrandEntityFix evidence={entity} />
        ) : recommendation ? (
          <div className="space-y-2">
            <p>
              <span className="inline-flex items-center gap-1 font-medium text-primary">
                <Sparkles className="h-3.5 w-3.5" /> {t('recommendedFix')}:
              </span>{' '}
              {recommendation.recommendation}
            </p>
            <PasteBlocks rec={recommendation} />
          </div>
        ) : (
          signal.status !== 'pass' &&
          signal.howToFix && (
            <p>
              <span className="font-medium text-foreground">{t('fix')}: </span>
              {words('howToFix', signal.howToFix)}
            </p>
          )
        )}
      </div>
    </div>
  );
}

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

function RecommendationItem({ rec }: { rec: AuditRecommendation }) {
  const rubric = useRubricText();
  return (
    <div className="space-y-2 border-b py-4 last:border-b-0">
      <div className="flex items-center gap-2">
        <Badge variant={rec.priority === 'high' ? 'default' : 'secondary'} className="text-[10px]">
          {rec.priority}
        </Badge>
        <span className="text-sm font-medium">
          {rubric.signal(rec.signalKey, 'label', rec.label)}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{rec.recommendation}</p>
      <PasteBlocks rec={rec} />
    </div>
  );
}

export function AuditReport({
  audit,
  recheckGoogle,
  onGoogleEligibilityChange,
  afterHeadline,
}: {
  audit: AuditResult;
  /** Shown under the score card and the agent readiness level: the page's Target prompts. */
  afterHeadline?: ReactNode;
  /** Mark fixed on a Google eligibility check: the page read again (none: no button). */
  recheckGoogle?: GoogleRecheck;
  onGoogleEligibilityChange?: (group: GoogleEligibility) => void;
}) {
  const t = useTranslations('audit');
  const tPrint = useTranslations('audit.print');
  const rubric = useRubricText();
  const [onlyIssues, setOnlyIssues] = useState(false);
  // Each recommendation's explanation in the reader's language (LOC-010); its
  // draft and code stay in the page's. Asked once the audit has them.
  const aiText = useAiText('audit', audit.recommendations.length ? [audit.id] : []);
  const recommendations = audit.recommendations.map((rec, index) => ({
    ...rec,
    recommendation: aiText(audit.id, auditRecommendationField(index), rec.recommendation),
  }));
  const recBySignal = new Map(recommendations.map((r) => [r.signalKey, r]));

  const counts = audit.signals.reduce(
    (acc, s) => {
      if (s.status === 'pass') acc.pass += 1;
      else if (s.status === 'warn') acc.warn += 1;
      else if (s.status === 'fail') acc.fail += 1;
      return acc;
    },
    { pass: 0, warn: 0, fail: 0 },
  );
  const hasIssues = counts.fail + counts.warn > 0;
  const grade = gradeKey(audit.totalScore);
  const range = audit.partial ? null : scoreRange(audit.pageTrend);
  const rangeTip = useScoreRangeTip();
  const scoreDelta =
    audit.totalScore !== null && audit.previousScore != null
      ? Math.round(audit.totalScore * 100) - Math.round(audit.previousScore * 100)
      : null;
  const previousDate =
    audit.previousCreatedAt && Number.isFinite(Date.parse(audit.previousCreatedAt))
      ? formatMonthDay(audit.previousCreatedAt)
      : null;

  // The next goal under the bars: fix up to three issues of one category, to reach a score.
  const nextGoal = audit.partial
    ? null
    : auditNextGoal(audit.signals, audit.categoryScores, CATEGORY_META, audit.totalScore);
  const seeTheFixes = (category: string) => {
    setOnlyIssues(true);
    requestAnimationFrame(() =>
      document
        .getElementById(`audit-category-${category}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  const visibleSignals = (cat: string) =>
    audit.signals.filter(
      (s) => s.category === cat && (!onlyIssues || s.status === 'fail' || s.status === 'warn'),
    );

  return (
    <div className="space-y-6">
      {/* Headline: gauge + grade + pass/warn/fail summary */}
      <Card className="relative" data-guide="audit-score">
        <CardImage
          card="audit-report"
          title={tPrint('reportTitle')}
          className="absolute end-3 top-3 z-10"
        />
        <CardContent className="flex flex-col items-center gap-6 py-6 sm:flex-row sm:items-center">
          <ScoreGauge score={audit.totalScore} range={range} />
          <div className="flex-1 space-y-2 text-center sm:text-start">
            <div className="text-sm font-medium break-all">{audit.finalUrl || audit.url}</div>
            {grade && (
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <div className={cn('text-lg font-semibold', scoreColor(audit.totalScore))}>
                  {t(`grade.${grade}`)}
                </div>
                {scoreDelta !== null && previousDate && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'text-xs font-medium tabular-nums',
                      scoreDelta > 0 &&
                        'border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400',
                      scoreDelta < 0 && 'border-destructive/30 bg-destructive/10 text-destructive',
                      scoreDelta === 0 && 'text-muted-foreground',
                    )}
                  >
                    {t('scoreChange', {
                      change: scoreDelta > 0 ? `+${scoreDelta}` : String(scoreDelta),
                      date: previousDate,
                    })}
                  </Badge>
                )}
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1 rounded-full bg-green-600/10 px-2 py-0.5 text-xs font-medium text-green-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> {counts.pass} {t('summary.passed')}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600">
                <AlertTriangle className="h-3.5 w-3.5" /> {counts.warn} {t('summary.warnings')}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
                <XCircle className="h-3.5 w-3.5" /> {counts.fail} {t('summary.failed')}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              {audit.signalsEvaluated}/{audit.signalsTotal} {t('signalsEvaluated')}
            </div>
            {/* What the gauge's "± 2" means, written out for touch screens and screen readers. */}
            {range && audit.totalScore !== null && (
              <p className="text-xs text-muted-foreground">{rangeTip(range)}</p>
            )}
            {audit.citationDrop && <CitationDropNote drop={audit.citationDrop} />}
            {audit.partial && (
              <p className="flex items-start justify-center gap-1.5 text-xs text-amber-700 sm:justify-start dark:text-amber-400">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {t('partialNote')}
                  <span className="block">{t('partialNoCredit')}</span>
                </span>
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* How far an AI agent gets from the page: its own card, never in the score (#3832). */}
      {audit.agentReadiness && (
        <AgentReadinessCard key={audit.id} readiness={audit.agentReadiness} />
      )}

      {afterHeadline}

      {/* AI fix recommendations */}
      {recommendations.length > 0 && (
        <Card data-guide="audit-fixes">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              {t('aiRecommendations')}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {[...recommendations]
              .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])
              .map((rec, i) => (
                <RecommendationItem key={`${rec.signalKey}-${i}`} rec={rec} />
              ))}
          </CardContent>
        </Card>
      )}

      {/* Category breakdown */}
      <Card data-guide="audit-categories">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t('categoryBreakdown')}</CardTitle>
          <div className="flex items-center gap-1">
            <ScoreFormula
              categories={CATEGORY_META}
              notScored={audit.signals
                .filter((s) => s.evidenceLevel === 'informational')
                .map((s) => rubric.signal(s.key, 'label', s.label))}
            />
            <CardImage card="audit-categories" />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {CATEGORY_META.map((cat) => {
            const cs = audit.categoryScores[cat.key];
            const score = cs?.score ?? null;
            const p = pct(score);
            return (
              <div key={cat.key}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium">{rubric.category(cat.key, cat.label)}</span>
                  <span className="text-muted-foreground">
                    {p === null ? t('na') : `${p}/100`}
                    {cs ? ` · ${cs.evaluated}/${cs.total}` : ''}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full transition-all', barColor(score))}
                    style={{ width: `${p ?? 0}%` }}
                  />
                </div>
              </div>
            );
          })}
          {nextGoal && (
            <GoalCard
              data-slot="audit-next-goal"
              data-card-image="skip"
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-4 sm:py-3"
            >
              <p className="flex items-center gap-2 text-sm">
                <span
                  aria-hidden
                  className="size-[7px] shrink-0 rounded-full bg-gold shadow-[0_0_10px_rgb(227_182_106/80%)]"
                />
                {t('nextGoal', {
                  count: nextGoal.count,
                  category: rubric.category(
                    nextGoal.category,
                    CATEGORY_META.find((c) => c.key === nextGoal.category)?.label ??
                      nextGoal.category,
                  ),
                  score: nextGoal.reach,
                })}
              </p>
              <Button size="sm" onClick={() => seeTheFixes(nextGoal.category)}>
                {t('seeTheFixes')}
              </Button>
            </GoalCard>
          )}
        </CardContent>
      </Card>

      {/* Google AI Overviews & AI Mode eligibility: its own section, never in the score. */}
      {audit.googleEligibility && (
        <GoogleEligibilitySection
          key={audit.id}
          group={audit.googleEligibility}
          recheck={recheckGoogle}
          onChange={onGoogleEligibilityChange}
        />
      )}

      {audit.previousSignals && (
        <SignalComparison
          previous={audit.previousSignals}
          current={audit.signals}
          date={previousDate}
        />
      )}

      {/* Signals header + issues-only filter */}
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">{t('signals')}</h2>
        <Button variant="outline" size="sm" onClick={() => setOnlyIssues((v) => !v)}>
          {onlyIssues ? t('allSignals') : t('onlyIssues')}
        </Button>
      </div>

      {onlyIssues && !hasIssues ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {t('noIssues')}
          </CardContent>
        </Card>
      ) : (
        CATEGORY_META.map((cat) => {
          const sigs = visibleSignals(cat.key);
          if (sigs.length === 0) return null;
          return (
            <Card key={cat.key} id={`audit-category-${cat.key}`} className="scroll-mt-4">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{rubric.category(cat.key, cat.label)}</CardTitle>
                  <CardImage card={`audit-${cat.key}`} />
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {sigs.map((s) => (
                  <SignalRow key={s.key} signal={s} recommendation={recBySignal.get(s.key)} />
                ))}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
