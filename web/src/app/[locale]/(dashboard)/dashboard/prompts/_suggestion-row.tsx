'use client';

import { memo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  BarChart3,
  Building2,
  FileUp,
  Loader2,
  MessageCircleQuestion,
  Package,
  Pin,
  Plus,
  Radar,
  RotateCw,
  ScanSearch,
  Search,
  SearchCheck,
  Shield,
  ShoppingBag,
  Tag,
  TrendingUp,
  Target,
  Library,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StageBadge } from '@/components/prompts/stage-badge';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import { LABEL_ICON, LABEL_TONE } from '@/lib/label-tones';
import {
  businessHubSourceData,
  catalogProductSourceData,
  catalogSourceData,
  chatGptFanoutSourceData,
  chatGptFollowUpSourceData,
  gaSourceData,
  gapSourceData,
  dataSetSourceData,
  googleKeywordSourceData,
  gscSourceData,
  keywordImportSourceData,
  type GaSuggestionSourceData,
  type GoogleKeywordSuggestionSourceData,
  type GscSuggestionBadge,
} from '@/lib/prompt-suggestion-source';
import { regionLabel } from '@/lib/region';
import { priceText } from '@/lib/shopping/price';
import { cn } from '@/lib/utils';
import { LockedAddIcon } from './_locked-preview';
import { SuggestionText } from './_suggestion-text';

type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * Analytics evidence, in the customer's own numbers (#705). A blind spot is
 * argued from money, momentum from the engines already sending visitors —
 * showing the wrong one would make a true statement about the wrong thing.
 * `t` reads prompts.suggestions.evidence.
 */
function gaEvidence(d: GaSuggestionSourceData, t: Translate): { label: string; tooltip: string } {
  if (d.kind === 'picked') {
    return {
      label: t('pickedLabel'),
      tooltip:
        d.sessions > 0
          ? t('pickedTooltip', { page: d.landingPage, sessions: formatNumber(d.sessions) })
          : t('pickedTooltipPage', { page: d.landingPage }),
    };
  }
  if (d.kind === 'ai_momentum') {
    const engines = d.aiPlatforms.length ? d.aiPlatforms.join(', ') : t('aiAssistants');
    return {
      label: t('aiLabel', { sessions: formatNumber(d.aiSessions) }),
      tooltip: t('aiTooltip', {
        engines,
        sessions: formatNumber(d.aiSessions),
        page: d.landingPage,
      }),
    };
  }
  const earns =
    d.revenue > 0
      ? t('earnsRevenue', { amount: formatNumber(d.revenue) })
      : t('earnsConversions', { count: formatNumber(d.keyEvents) });
  return {
    label: t('rankLabel', { rank: d.rank, by: d.revenue > 0 ? 'revenue' : 'conversions' }),
    tooltip: t('blindTooltip', {
      page: d.landingPage,
      earns,
      sessions: formatNumber(d.sessions),
    }),
  };
}

/** Each Search Console badge's label and tooltip, under prompts.suggestions.gscBadges. */
const GSC_BADGES: Record<GscSuggestionBadge, string> = {
  protect_traffic: 'gscBadges.protect_traffic',
  capture_demand: 'gscBadges.capture_demand',
  low_competition: 'gscBadges.low_competition',
};

/**
 * Portal-based hover/focus tooltip (same pattern as the Insights InfoTip) —
 * native title attributes are delayed and unreliable, which read as broken.
 */
function HoverTip({ content, children }: { content: React.ReactNode; children: React.ReactNode }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);

  function show() {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ x: r.left + r.width / 2, y: r.bottom + 6 });
  }
  const hide = () => setPos(null);

  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        className="inline-flex cursor-help rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onKeyDown={(e) => {
          if (e.key === 'Escape') hide();
        }}
      >
        {children}
      </span>
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{ left: pos.x, top: pos.y, transform: 'translateX(-50%)' }}
            className="pointer-events-none fixed z-[9999] w-64 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * Where a suggestion came from, as badges (#659).
 *
 * Every suggestion is phrased by our own generation step, so `Ansvisor Agents`
 * is always present; a data source badge joins it when the suggestion was
 * mined from the brand's own Search Console or Analytics, or drawn from its
 * catalog (ECOM-003: a category; AC plan P-8: a top product), rather than
 * from the model alone. Two badges is the honest reading — the data and the
 * phrasing come from different places.
 */
function SourceBadges({
  suggestion,
  className,
}: {
  suggestion: PromptSuggestion;
  className?: string;
}) {
  const tCatalog = useTranslations('prompts.suggestions.catalog');
  const tHub = useTranslations('prompts.suggestions.businessHub');
  const tFollowUp = useTranslations('prompts.suggestions.chatGptFollowUp');
  const tFanout = useTranslations('prompts.suggestions.chatGptFanout');
  const tKeywords = useTranslations('prompts.suggestions.keywordImport');
  const tGap = useTranslations('prompts.suggestions.gap');
  const tDataSet = useTranslations('prompts.suggestions.dataSet');
  const tSource = useTranslations('prompts.suggestions.sources');
  const format = useFormatter();
  const hub = businessHubSourceData(suggestion);
  // The period's last day is a date; when it was entered, a moment.
  const hubTip = hub
    ? hub.periodEnd
      ? tHub('tooltipPeriod', {
          topic: hub.topic,
          date: format.dateTime(new Date(`${hub.periodEnd}T00:00:00Z`), {
            dateStyle: 'medium',
            timeZone: 'UTC',
          }),
        })
      : tHub('tooltip', {
          topic: hub.topic,
          date: format.dateTime(new Date(hub.enteredAt), { dateStyle: 'medium' }),
        })
    : null;
  const gsc = gscSourceData(suggestion);
  const ga = gaSourceData(suggestion);
  const followUp = chatGptFollowUpSourceData(suggestion);
  const fanout = chatGptFanoutSourceData(suggestion);
  const keywordGroup = keywordImportSourceData(suggestion);
  const gap = gapSourceData(suggestion);
  const dataSet = dataSetSourceData(suggestion);
  const catalog = catalogSourceData(suggestion);
  const product = catalogProductSourceData(suggestion);
  const catalogTip = product?.pairWith
    ? tCatalog('tooltipPair', { product: product.product, other: product.pairWith.product })
    : product
      ? tCatalog('tooltipProduct', { product: product.product })
      : catalog && catalog.priceUnder !== null
        ? tCatalog('tooltipPrice', {
            category: catalog.category,
            products: catalog.products,
            price: priceText(catalog.priceUnder, catalog.currency),
          })
        : catalog
          ? tCatalog('tooltip', { category: catalog.category, products: catalog.products })
          : null;

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {gsc && (
        <HoverTip
          content={tSource('gscTip', {
            query: gsc.query,
            impressions: formatNumber(gsc.impressions),
          })}
        >
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.searchConsole)}
          >
            <SearchCheck className={cn('h-3.5 w-3.5', LABEL_ICON.searchConsole)} />
            Google Search Console
          </Badge>
        </HoverTip>
      )}
      {/* Only when the row actually carries DataForSEO's contribution: the
          competition index it returned for that query. A badge on a row it
          never touched would be decoration claiming to be provenance. */}
      {gsc?.competitionIndex != null && (
        <HoverTip content={tSource('dataForSeoTip', { index: gsc.competitionIndex })}>
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.dataForSeo)}
          >
            <Radar className={cn('h-3.5 w-3.5', LABEL_ICON.dataForSeo)} />
            DataForSEO
          </Badge>
        </HoverTip>
      )}
      {ga && (
        <HoverTip
          content={
            ga.pageTitle
              ? tSource('gaTipTitled', { title: ga.pageTitle, page: ga.landingPage })
              : tSource('gaTip', { page: ga.landingPage })
          }
        >
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.analytics)}
          >
            <BarChart3 className={cn('h-3.5 w-3.5', LABEL_ICON.analytics)} />
            Google Analytics (GA4)
          </Badge>
        </HoverTip>
      )}
      {catalogTip && (
        <HoverTip content={catalogTip}>
          <Badge variant="outline" className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.yours)}>
            <ShoppingBag className={cn('h-3.5 w-3.5', LABEL_ICON.yours)} />
            {tCatalog('badge')}
          </Badge>
        </HoverTip>
      )}
      {followUp && (
        <HoverTip
          content={tFollowUp('tooltip', { question: followUp.question, count: followUp.answers })}
        >
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.chatGptFollowUp)}
          >
            <MessageCircleQuestion className={cn('h-3.5 w-3.5', LABEL_ICON.chatGptFollowUp)} />
            {tFollowUp('badge')}
          </Badge>
        </HoverTip>
      )}
      {fanout && (
        <HoverTip content={tFanout('tooltip', { query: fanout.query, count: fanout.answers })}>
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.chatGptFollowUp)}
          >
            <ScanSearch className={cn('h-3.5 w-3.5', LABEL_ICON.chatGptFollowUp)} />
            {tFanout('badge')}
          </Badge>
        </HoverTip>
      )}
      {gap && (
        <HoverTip
          content={tGap('tooltip', {
            prompt: gap.gapPrompt,
            rivals: gap.rivals.join(', '),
            rivalAnswers: gap.rivalAnswers,
            answers: gap.answers,
            you: gap.brandAnswers,
          })}
        >
          <Badge variant="outline" className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.gap)}>
            <Target className={cn('h-3.5 w-3.5', LABEL_ICON.gap)} />
            {tGap('badge')}
          </Badge>
        </HoverTip>
      )}
      {gap && (
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {tGap('score', {
            rivals: gap.rivalAnswers,
            you: gap.brandAnswers,
            answers: gap.answers,
          })}
        </span>
      )}
      {dataSet && (
        <HoverTip
          content={
            <span className="grid gap-1 text-start">
              <span className="font-medium">{tDataSet('tipTitle')}</span>
              {dataSet.keywords.slice(0, 5).map((k) => (
                <span key={k.text} className="flex justify-between gap-4">
                  <span>{k.text}</span>
                  {k.volume !== null && (
                    <span className="tabular-nums">{formatCompactNumber(k.volume)}</span>
                  )}
                </span>
              ))}
              {dataSet.searches !== null && (
                <span className="opacity-80">{tDataSet('tipNote')}</span>
              )}
            </span>
          }
        >
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.dataSet)}
          >
            <Library className={cn('h-3.5 w-3.5', LABEL_ICON.dataSet)} />
            {tDataSet('badge')}
          </Badge>
        </HoverTip>
      )}
      {dataSet?.searches != null && (
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {tDataSet('searches', { searches: formatCompactNumber(dataSet.searches) })}
        </span>
      )}
      {keywordGroup && (
        <HoverTip
          content={tKeywords('tooltip', {
            group: keywordGroup.groupLabel,
            keywords: keywordGroup.keywords.slice(0, 5).join(', '),
            count: keywordGroup.keywords.length + keywordGroup.coversMore,
          })}
        >
          <Badge variant="outline" className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.yours)}>
            <FileUp className={cn('h-3.5 w-3.5', LABEL_ICON.yours)} />
            {tKeywords('badge')}
          </Badge>
        </HoverTip>
      )}
      {hubTip && (
        <HoverTip content={hubTip}>
          <Badge
            variant="outline"
            className={cn('gap-1.5 text-xs font-normal', LABEL_TONE.businessHub)}
          >
            <Building2 className={cn('h-3.5 w-3.5', LABEL_ICON.businessHub)} />
            {tHub('badge')}
          </Badge>
        </HoverTip>
      )}
      {/* A fan-out search comes in as ChatGPT ran it: no Ansvisor wording. */}
      {!fanout && (
        <HoverTip content={tSource('agentsTip')}>
          <Badge variant="outline" className="gap-1.5 bg-card text-xs font-normal">
            <Shield className="h-3.5 w-3.5 text-muted-foreground" />
            Ansvisor Agents
          </Badge>
        </HoverTip>
      )}
    </div>
  );
}

/**
 * The Google search behind a question of the brand's first list, and how many
 * people in its country make it a month (owner, 2026-12-27).
 */
function GoogleKeywordBadge({ keyword, searches, region }: GoogleKeywordSuggestionSourceData) {
  const t = useTranslations('prompts.suggestions.googleKeyword');
  const locale = useLocale();
  return (
    <HoverTip
      content={t('tooltip', {
        keyword,
        searches: formatNumber(searches),
        country: regionLabel(region, locale),
      })}
    >
      <Badge
        variant="outline"
        data-slot="google-keyword"
        className={cn('max-w-[18rem] gap-1 text-xs font-normal', LABEL_TONE.googleSearches)}
      >
        <Search className={cn('h-3 w-3 shrink-0', LABEL_ICON.googleSearches)} />
        <span className="truncate">{keyword}</span>
        <span className="shrink-0 font-medium tabular-nums">
          {t('searches', { searches: formatCompactNumber(searches) })}
        </span>
      </Badge>
    </HoverTip>
  );
}

/**
 * A fan-out search found in this many answers in the 30 days is marked High
 * frequency, as the Fan-outs tab names its most repeated ones (owner,
 * 2026-12-28).
 */
const HIGH_FREQUENCY_ANSWERS = 5;

/**
 * One suggestion in the list. A list holds up to 500 of them, so a row is
 * drawn again only when something of its own changes, never for a letter
 * typed in the search or another row's button: the card gives it plain
 * values and the same functions from one draw to the next.
 */
export const SuggestionRow = memo(function SuggestionRow({
  suggestion: s,
  number,
  text,
  edited,
  busy,
  canManage,
  canDismiss,
  lockedAt,
  planFull,
  onPlans,
  onText,
  onAccept,
  onDismiss,
}: {
  suggestion: PromptSuggestion;
  /** Its place in the shown list. */
  number: number;
  /** Its words, as edited here when they were. */
  text: string;
  edited: boolean;
  /** Being added or dismissed. */
  busy: boolean;
  canManage: boolean;
  canDismiss: boolean;
  /** The plan's prompts when every one is tracked (#3810): + says so. Null otherwise. */
  lockedAt: number | null;
  /** No room left: + saves it waiting. */
  planFull: boolean;
  /** Opens the plans from a locked row: a trial's admin. */
  onPlans?: () => void;
  onText: (suggestion: PromptSuggestion, text: string) => void;
  onAccept: (suggestion: PromptSuggestion) => void;
  onDismiss: (suggestion: PromptSuggestion) => void;
}) {
  const t = useTranslations('prompts.suggestions');
  const tEvidence = useTranslations('prompts.suggestions.evidence');
  const tRoom = useTranslations('prompts.room');
  const tFanouts = useTranslations('prompts.fanout');
  const gsc = gscSourceData(s);
  const ga = gaSourceData(s);
  const product = catalogProductSourceData(s);
  const category = catalogSourceData(s);
  const fanout = chatGptFanoutSourceData(s);
  const gap = gapSourceData(s);
  const googleKeyword = googleKeywordSourceData(s);
  // Narrow card: number, prompt and buttons on one line, the sources under
  // the prompt. Wide card: four columns.
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/30 @3xl:grid-cols-[2.25rem_minmax(0,1fr)_18rem_5rem] @3xl:gap-3">
      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-muted text-xs font-medium tabular-nums text-muted-foreground">
        {number}
      </span>

      <div className="min-w-0 space-y-1.5">
        <SuggestionText
          text={text}
          edited={edited}
          onChange={canManage ? (next) => onText(s, next) : undefined}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {s.topicName && (
            <Badge variant="outline" className={cn('gap-1 text-xs font-normal', LABEL_TONE.yours)}>
              <Tag className={cn('h-3 w-3', LABEL_ICON.yours)} />
              {s.topicName}
            </Badge>
          )}
          {/* The funnel stage it was written for, when New prompts asked one. */}
          {s.funnelStage && <StageBadge stage={s.funnelStage} />}
          {googleKeyword && <GoogleKeywordBadge {...googleKeyword} />}
          {/* What a catalog suggestion is about: its product or its category. */}
          {product ? (
            <Badge
              variant="outline"
              className={cn('max-w-[16rem] gap-1 text-xs font-normal', LABEL_TONE.yours)}
              title={
                product.pairWith
                  ? t('catalog.pairTitle', {
                      product: product.product,
                      other: product.pairWith.product,
                    })
                  : t('catalog.productLabel', { product: product.product })
              }
            >
              <Package className={cn('h-3 w-3 shrink-0', LABEL_ICON.yours)} />
              <span className="truncate">
                {product.pairWith
                  ? t('catalog.pairLabel', {
                      product: product.product,
                      other: product.pairWith.product,
                    })
                  : product.product}
              </span>
            </Badge>
          ) : (
            category && (
              <Badge
                variant="outline"
                className={cn('max-w-[16rem] gap-1 text-xs font-normal', LABEL_TONE.yours)}
                title={t('catalog.categoryLabel', {
                  category: category.category,
                })}
              >
                <ShoppingBag className={cn('h-3 w-3 shrink-0', LABEL_ICON.yours)} />
                <span className="truncate">{category.category}</span>
              </Badge>
            )
          )}
          {/* A focus category's, or one whose turn it was (scale PR 24). */}
          {category?.slot && (
            <Badge
              variant="outline"
              className={cn(
                'gap-1 text-xs font-normal',
                category.slot === 'focus'
                  ? 'border-transparent bg-foreground text-background'
                  : 'bg-muted text-muted-foreground',
              )}
              title={t(`catalogFocus.slot.${category.slot}Tip`)}
            >
              {category.slot === 'focus' ? (
                <Pin className="h-3 w-3" />
              ) : (
                <RotateCw className="h-3 w-3" />
              )}
              {t(`catalogFocus.slot.${category.slot}`)}
            </Badge>
          )}
          {/* Measured figures only: a suggestion's guessed AI
                              searches don't show (owner, 2026-12-14). */}
          {gsc ? (
            <Badge variant="outline" className="gap-1 text-xs font-normal tabular-nums">
              <TrendingUp className="h-3 w-3" />
              {t('impressions', { impressions: formatNumber(gsc.impressions) })}
            </Badge>
          ) : ga ? (
            <HoverTip content={gaEvidence(ga, tEvidence).tooltip}>
              <Badge variant="outline" className="gap-1 text-xs font-normal tabular-nums">
                <TrendingUp className="h-3 w-3" />
                {gaEvidence(ga, tEvidence).label}
              </Badge>
            </HoverTip>
          ) : fanout ? (
            <>
              {fanout.answers >= HIGH_FREQUENCY_ANSWERS && (
                <Badge
                  variant="outline"
                  data-slot="high-frequency"
                  className="border-transparent bg-foreground text-xs font-normal text-background"
                >
                  {tFanouts('highFrequency')}
                </Badge>
              )}
              <Badge variant="outline" className="gap-1 text-xs font-normal tabular-nums">
                <TrendingUp className="h-3 w-3" />
                {t('chatGptFanout.searchedIn', { count: fanout.answers })}
              </Badge>
            </>
          ) : null}
          {gap?.rising && (
            <HoverTip
              content={
                gap.rising.change === null
                  ? t('gap.risingTipNew', { keyword: gap.rising.keyword })
                  : t('gap.risingTip', { keyword: gap.rising.keyword, change: gap.rising.change })
              }
            >
              <Badge variant="outline" className="gap-1 text-xs font-normal">
                <TrendingUp className="h-3 w-3" />
                {t('gap.rising')}
              </Badge>
            </HoverTip>
          )}
          {gsc?.badge && (
            <HoverTip content={t(`${GSC_BADGES[gsc.badge]}.tooltip`)}>
              <Badge variant="outline" className="text-xs font-normal">
                {t(`${GSC_BADGES[gsc.badge]}.label`)}
              </Badge>
            </HoverTip>
          )}
        </div>
        {s.reason ? (
          <p className="text-xs leading-relaxed text-muted-foreground">{s.reason}</p>
        ) : (
          fanout?.examplePrompt && (
            // No model wrote it, so no reason: the prompt ChatGPT searched it for.
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t('chatGptFanout.reason', {
                prompt: fanout.examplePrompt,
                more: Math.max(0, fanout.prompts - 1),
              })}
            </p>
          )
        )}
      </div>

      <SourceBadges
        suggestion={s}
        className="col-start-2 row-start-2 @3xl:col-start-3 @3xl:row-start-1"
      />

      <div className="col-start-3 row-start-1 flex items-center justify-end gap-1 @3xl:col-start-4">
        {canManage && lockedAt !== null ? (
          <LockedAddIcon maxPrompts={lockedAt} onPlans={onPlans} />
        ) : (
          canManage && (
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              onClick={() => onAccept(s)}
              disabled={busy}
              // A full plan: said before the click that it's saved waiting.
              title={planFull ? tRoom('savedWaiting') : t('addOne')}
              aria-label={t('addOne')}
              data-guide="pick"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
            </Button>
          )
        )}
        {canDismiss && (
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground"
            onClick={() => onDismiss(s)}
            data-guide="dismiss-idea"
            disabled={busy}
            title={t('dismissOne')}
            aria-label={t('dismissOne')}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </li>
  );
});
