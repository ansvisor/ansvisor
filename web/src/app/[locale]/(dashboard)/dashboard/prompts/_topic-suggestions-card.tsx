'use client';

import { useEffect, useState, useCallback, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Card, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sparkles,
  Plus,
  X,
  RefreshCw,
  Loader2,
  Info,
  ChevronDown,
  ChevronRight,
  ShoppingBag,
  ArrowRight,
  Search,
  SearchCheck,
  BarChart3,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  getTopicSuggestions,
  refreshTopicSuggestions,
  acceptTopicSuggestion,
  dismissTopicSuggestion,
  type TopicSuggestion,
} from '@/lib/actions/topic-suggestions';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { readWithOneRetry, type ReadFailure } from '@/lib/api-failure';
import { LABEL_ICON, LABEL_TONE } from '@/lib/label-tones';
import { DISCOVER_TOPICS_HREF, byIdeaStrength } from '@/lib/topic-ideas';
import { cn } from '@/lib/utils';
import { SuggestionsLoadError } from './_suggestions-load-error';

interface Props {
  brandId: string;
  /** admin/manager only — read-only card when false (#463). */
  canManage: boolean;
  onAccepted?: () => void;
  /**
   * Once the tab's own data is in: the stored ideas are read then, so the
   * closed card names them (topic suggestions mockup, 2026-12-11) without
   * holding up the tab's read in Next's server-action queue (#313).
   */
  ready?: boolean;
}

/** localStorage key remembering whether the card is expanded across visits. */
const EXPANDED_KEY = 'aeo:topic-suggestions-expanded';

/** Ideas shown before "N more suggestions": three rows of two (the owner's mockup, 2026-11-30). */
const SHOWN = 6;

/** Ideas the closed card names before "+N". */
const NAMED = 2;

/**
 * The badge of an idea from the brand's own data (the owner's topic plan,
 * 2026-12-11), in the colour the Suggestions tab gives the same source: the
 * catalog cream and gold, Search Console green, GA4 orange, and the AI
 * engines' own searches green as in the owner's mockup, with a plain search
 * icon. The model's ideas have none.
 */
const SOURCE_BADGES = {
  catalog: { Icon: ShoppingBag, tone: LABEL_TONE.yours, icon: LABEL_ICON.yours },
  gsc: { Icon: SearchCheck, tone: LABEL_TONE.searchConsole, icon: LABEL_ICON.searchConsole },
  ga: { Icon: BarChart3, tone: LABEL_TONE.analytics, icon: LABEL_ICON.analytics },
  fanout: { Icon: Search, tone: LABEL_TONE.searchConsole, icon: LABEL_ICON.searchConsole },
} as const;

export function TopicSuggestionsCard({ brandId, canManage, onAccepted, ready = false }: Props) {
  const [suggestions, setSuggestions] = useState<TopicSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<ReadFailure | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  // Collapsed by default so the card is a one-line strip and the leaderboard
  // stays above the fold; the user's last choice is remembered. Starts false
  // on both server and client (no hydration mismatch), then the effect below
  // restores the stored preference.
  const [expanded, setExpanded] = useState(false);
  // Every idea, past the first SHOWN, once "N more suggestions" is clicked.
  const [showAll, setShowAll] = useState(false);
  const [, startTransition] = useTransition();
  // A read-only workspace (plan not active): generating, adding and
  // dismissing open the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tManagers = useTranslations('managersOnly');
  const t = useTranslations('prompts.topicSuggestions');
  const tSuggestions = useTranslations('prompts.suggestions');

  useEffect(() => {
    try {
      if (localStorage.getItem(EXPANDED_KEY) === '1') setExpanded(true);
    } catch {
      // Storage unavailable (private mode) — stay collapsed.
    }
    if (window.location.hash === '#topic-opportunities') {
      // Deep links mean "show me the suggestions" — expand (without touching
      // the stored preference) and scroll the card into view.
      setExpanded(true);
      document.getElementById('topic-opportunities')?.scrollIntoView();
    }
  }, []);

  const toggleExpanded = () => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(EXPANDED_KEY, next ? '1' : '0');
      } catch {
        // Preference just won't persist.
      }
      return next;
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    // Once more by itself when the API didn't answer, as while it restarts.
    const read = await readWithOneRetry(() => getTopicSuggestions(brandId));
    if (read.ok) {
      setSuggestions(byIdeaStrength(read.suggestions));
      setLoaded(true);
    } else {
      setError(read);
    }
    setLoading(false);
  }, [brandId]);

  // Fetch once the card is expanded, or once the tab's own data is in
  // (`ready`) — never on page load. A mount-time call would sit first in
  // Next's serialized action queue and stall the leaderboard's own data
  // fetch behind it (#313). Generation is a separate, explicit button —
  // this fetch only reads persisted rows.
  useEffect(() => {
    setLoaded(false);
    setSuggestions([]);
    setError(null);
  }, [brandId]);

  useEffect(() => {
    if ((expanded || ready) && !loaded && !loading && !error) {
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, ready, loaded, brandId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await refreshTopicSuggestions(brandId);
      setSuggestions(fresh);
      setLoaded(true);
      setError(null);
      toast.success(t('refreshed'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleAccept = (s: TopicSuggestion) => {
    setPendingId(s.id);
    startTransition(async () => {
      try {
        await acceptTopicSuggestion(s.id);
        setSuggestions((prev) => prev.filter((x) => x.id !== s.id));
        onAccepted?.();
        toast.success(t('added', { name: s.name }));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('addFailed'));
      } finally {
        setPendingId(null);
      }
    });
  };

  const handleDismiss = (s: TopicSuggestion) => {
    setPendingId(s.id);
    setSuggestions((prev) => prev.filter((x) => x.id !== s.id));
    dismissTopicSuggestion(s.id)
      .catch(() => {
        // Roll back on failure
        setSuggestions((prev) => [...prev, s]);
        toast.error(tSuggestions('dismissFailed'));
      })
      .finally(() => setPendingId(null));
  };

  /** Why an idea is suggested, in the brand's own numbers; null for the model's. */
  const evidence = (s: TopicSuggestion): string | null => {
    switch (s.source) {
      case 'catalog':
        return s.sourceData
          ? t('catalog.evidence', {
              category: s.sourceData.category,
              inStock: s.sourceData.inStock,
            })
          : null;
      case 'gsc':
        return s.sourceData
          ? t('gsc.evidence', {
              query: s.sourceData.query,
              impressions: s.sourceData.impressions,
            })
          : null;
      case 'ga':
        return s.sourceData
          ? t('ga.evidence', {
              page: s.sourceData.title ?? s.sourceData.page,
              sessions: s.sourceData.sessions,
            })
          : null;
      case 'fanout':
        return s.sourceData
          ? t('fanout.evidence', { query: s.sourceData.query, count: s.sourceData.answers })
          : null;
      default:
        return null;
    }
  };

  const hiddenCount = Math.max(0, suggestions.length - SHOWN);
  const shown = showAll ? suggestions : suggestions.slice(0, SHOWN);
  // Closed, with ideas: an open strip naming them, and the way to them.
  const strip = !expanded && loaded && suggestions.length > 0;
  const named = suggestions.slice(0, NAMED).map((s) => s.name);
  const unnamed = suggestions.length - named.length;

  return (
    <Card id="topic-opportunities" className="gap-0 py-0">
      <div className="flex items-center gap-2 px-4 py-3">
        <button
          type="button"
          onClick={toggleExpanded}
          aria-expanded={expanded}
          className="flex min-w-0 items-center gap-2 text-start"
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          {strip ? (
            <span data-topic-ideas-strip className="flex min-w-0 items-center gap-2 text-sm">
              <Sparkles className={cn('h-4 w-4 shrink-0', LABEL_ICON.yours)} />
              <CardTitle className="shrink-0 text-sm font-semibold">
                {t('strip.count', { count: suggestions.length })}
              </CardTitle>
              <span className="min-w-0 truncate text-muted-foreground">
                {t('strip.names', {
                  names: named.join(', '),
                  more: unnamed,
                })}
              </span>
            </span>
          ) : (
            <>
              <CardTitle className="text-sm font-semibold">{t('title')}</CardTitle>
              <Info
                className="h-3.5 w-3.5 shrink-0 cursor-help text-muted-foreground"
                aria-label={t('info')}
              >
                <title>{t('info')}</title>
              </Info>
            </>
          )}
          {strip ? null : loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          ) : loaded && suggestions.length > 0 ? (
            <Badge variant="secondary" className="text-xs tabular-nums">
              {suggestions.length}
            </Badge>
          ) : loaded ? (
            !expanded && <span className="text-xs text-muted-foreground">{t('noNewIdeas')}</span>
          ) : (
            !expanded && <span className="text-xs text-muted-foreground">{t('expandHint')}</span>
          )}
        </button>
        <span className="flex-1" />
        {/* Where ideas become a topic with its prompts: Prompts › Suggestions. */}
        {strip && canManage && (
          <Link
            href={DISCOVER_TOPICS_HREF}
            data-action="topics.openTopicIdeas"
            className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-foreground underline-offset-2 hover:underline"
          >
            {t('strip.open')}
            <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
          </Link>
        )}
        {/* Refresh, an icon named on hover (the owner's mockup, 2026-11-30). */}
        {expanded && canManage && (
          <HeaderIconAction
            label={refreshing ? tSuggestions('generatingSuggestions') : t('refresh')}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('refreshLabel')}
              onClick={guard(handleRefresh, { action: tActions('suggestTopics') })}
              disabled={refreshing}
              className="shrink-0 text-muted-foreground"
              data-action="refresh-topic-suggestions"
            >
              {refreshing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </Button>
          </HeaderIconAction>
        )}
      </div>
      {expanded &&
        (loading ? (
          <div className="flex items-center justify-center border-t py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="border-t px-4">
            <SuggestionsLoadError failure={error} onRetry={load} />
          </div>
        ) : suggestions.length === 0 ? (
          <div className="flex flex-col items-center justify-center border-t px-4 py-10 text-center">
            <Sparkles className="h-8 w-8 text-muted-foreground/40 mb-2" />
            <p className="text-sm font-medium mb-1">{tSuggestions('emptyTitle')}</p>
            <p className="text-xs text-muted-foreground mb-3 max-w-sm">
              {canManage ? t('emptyBody') : t('emptyBodyReadOnly')}
            </p>
            {canManage ? (
              <Button
                onClick={guard(handleRefresh, { action: tActions('suggestTopics') })}
                disabled={refreshing}
                size="sm"
                className="gap-2"
              >
                {refreshing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {tSuggestions('generate')}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">{tManagers('suggestTopics')}</p>
            )}
          </div>
        ) : (
          <>
            {/* Two columns from a tablet's width up, one row per idea: its
                name, then + (add) and × (dismiss). */}
            <ul className="grid sm:grid-cols-2" data-slot="topic-suggestions-grid">
              {shown.map((s) => {
                const busy = pendingId === s.id;
                // Why it's suggested: the data's evidence, then the reason.
                const detail = [evidence(s), s.reason].filter(Boolean).join(' ');
                const badge = s.source === 'llm' ? null : SOURCE_BADGES[s.source];
                return (
                  <li
                    key={s.id}
                    className="flex min-w-0 items-center gap-2 border-t px-4 py-2 transition-colors hover:bg-muted/40 sm:even:border-s"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-sm leading-snug break-words">{s.name}</p>
                        {/* From the brand's own data: a catalog category (AC plan P-8),
                            Search Console searches or GA4 pages no topic covers. */}
                        {badge && (
                          <Badge
                            variant="outline"
                            className={cn('gap-1.5 text-xs font-normal', badge.tone)}
                            title={t(`${s.source}.tooltip`)}
                            data-source={s.source}
                          >
                            <badge.Icon className={cn('h-3.5 w-3.5', badge.icon)} />
                            {t(`${s.source}.badge`)}
                          </Badge>
                        )}
                      </div>
                      {/* Two lines at most, all of it on hover. */}
                      {detail && (
                        <p
                          className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground"
                          title={detail}
                        >
                          {detail}
                        </p>
                      )}
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="icon-sm"
                          variant="outline"
                          onClick={guard(() => handleAccept(s), {
                            action: tActions('addTopics'),
                          })}
                          disabled={busy}
                          title={t('addOne')}
                          aria-label={t('addOne')}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="text-muted-foreground"
                          onClick={guard(() => handleDismiss(s), {
                            action: tActions('dismissSuggestions'),
                          })}
                          disabled={busy}
                          title={tSuggestions('dismissOne')}
                          aria-label={tSuggestions('dismissOne')}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {hiddenCount > 0 && (
              <div className="border-t px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => setShowAll((all) => !all)}
                  aria-expanded={showAll}
                  className="text-[13px] text-muted-foreground transition-colors hover:text-foreground hover:underline"
                >
                  {showAll ? t('fewer') : t('more', { count: hiddenCount })}
                </button>
              </div>
            )}
          </>
        ))}
    </Card>
  );
}
