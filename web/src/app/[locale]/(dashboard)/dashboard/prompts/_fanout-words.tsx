'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, FilePlus2 } from 'lucide-react';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getSiteWordPages, type QueryFanoutData, type SiteWordPages } from '@/lib/actions/fanout';
import {
  WORD_KINDS,
  FREQUENT_WORD_SHARE,
  checkableOnSite,
  fanoutWordKpis,
  fanoutWords,
  type FanoutWord,
  type WordKind,
} from '@/lib/fanout-words';
import type { DialogPreset } from '@/components/content/new-content-dialog';
import { siteTypeOf } from '@/lib/content/page-types';
import { numberFormat } from '@/lib/number-format';
import { useBrandStore } from '@/stores/use-brand-store';
import { cn } from '@/lib/utils';
import { FanoutInfo } from './_fanout-engines';

// New content loads only when Create is clicked.
const NewContentDialog = dynamic(
  () => import('@/components/content/new-content-dialog').then((m) => m.NewContentDialog),
  { ssr: false },
);

/** Words listed per kind. */
export const WORDS_SHOWN = 10;

/** localStorage key remembering whether the card is open across visits (closed by default). */
const EXPANDED_KEY = 'aeo:fanout-words-expanded';

function readExpanded(): boolean {
  try {
    return localStorage.getItem(EXPANDED_KEY) === '1';
  } catch {
    // Storage unavailable (private mode): stay folded.
    return false;
  }
}

function subscribeStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

type SiteRead = { key: string; pages: SiteWordPages | null };

/**
 * Words AI adds to your prompts (owner's mockup, 21 Dec 2026): above the
 * Fan-outs lists, how often AI searched the web for the tracked prompts,
 * the words its searches added to them, kept and dropped, and whether the
 * brand's audited pages carry the added ones. Create on an added word no
 * page carries opens New content on the prompt AI searched it for.
 * Folded by default, as Topic Suggestions is (owner, 22 Dec 2026): its
 * title opens it, and the choice is kept; the site's pages are read once
 * it opens.
 */
export function FanoutWords({ brandId, data }: { brandId: string; data: QueryFanoutData }) {
  const t = useTranslations('prompts.fanout.words');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId) ?? null);
  const [contentPreset, setContentPreset] = useState<DialogPreset | null>(null);
  const onCreate = guard(
    (prompt: { id: string; text: string }) =>
      setContentPreset({ kind: 'prompt', ...prompt, method: 'create' }),
    { action: tActions('createContent') },
  );
  const locale = useLocale();
  const f = numberFormat(locale);
  const words = useMemo(() => fanoutWords(data.subQueries), [data.subQueries]);
  const kpis = useMemo(() => fanoutWordKpis(words, data.promptCoverage), [words, data]);
  const [kind, setKind] = useState<WordKind>('added');
  // Open once the person opened it on an earlier visit; folded on the server.
  const stored = useSyncExternalStore(subscribeStorage, readExpanded, () => false);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const expanded = toggled ?? stored;
  const toggleExpanded = () => {
    const next = !expanded;
    setToggled(next);
    try {
      localStorage.setItem(EXPANDED_KEY, next ? '1' : '0');
    } catch {
      // The choice just won't be kept.
    }
  };

  // The added words a page could carry, for "On your site".
  const stems = useMemo(
    () =>
      words.added
        .slice(0, Math.max(WORDS_SHOWN, kpis.frequentAdded.length))
        .map((w) => w.stem)
        .filter(checkableOnSite),
    [words.added, kpis.frequentAdded.length],
  );
  const siteKey = JSON.stringify([brandId, stems]);
  const [site, setSite] = useState<SiteRead | null>(null);
  useEffect(() => {
    if (!expanded || !stems.length) return;
    let cancelled = false;
    getSiteWordPages(brandId, stems)
      .then((pages) => !cancelled && setSite({ key: siteKey, pages }))
      .catch(() => !cancelled && setSite({ key: siteKey, pages: null }));
    return () => {
      cancelled = true;
    };
  }, [expanded, brandId, stems, siteKey]);
  const siteRead = site?.key === siteKey ? site : null;
  const audited = siteRead?.pages?.audited ?? 0;

  if (words.searches === 0) return null;

  const frequentCheckable = kpis.frequentAdded.filter((w) => checkableOnSite(w.stem));
  const onPages = frequentCheckable.filter(
    (w) => (siteRead?.pages?.pages[w.stem]?.count ?? 0) > 0,
  ).length;
  const rows = words[kind].slice(0, WORDS_SHOWN);

  return (
    <Card data-slot="fanout-words" data-expanded={expanded || undefined}>
      <CardHeader className={cn('space-y-1', expanded && 'pb-3')}>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleExpanded}
            aria-expanded={expanded}
            data-slot="fanout-words-toggle"
            className="flex min-w-0 items-center gap-2 text-start"
          >
            {expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
          </button>
          <FanoutInfo label={t('about')} paragraphs={[t('aboutLong'), t('siteNote')]} />
          {expanded && <CardImage card="fanout-words" className="ms-auto" />}
        </div>
        <p className="ps-6 text-xs text-muted-foreground">{t('description')}</p>
      </CardHeader>
      {expanded && (
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              slot="answers-searched"
              label={t('kpi.answersSearched')}
              value={f.number(kpis.answersSearched)}
              sub={t('kpi.ofAnswers', { answers: kpis.answers })}
            />
            <Kpi
              slot="searches-per-answer"
              label={t('kpi.searchesPerAnswer')}
              value={
                kpis.searchesPerAnswer === null
                  ? '—'
                  : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
                      kpis.searchesPerAnswer,
                    )
              }
              sub={t('kpi.searchesPerAnswerSub')}
            />
            <Kpi
              slot="words-added"
              label={t('kpi.wordsAdded')}
              value={f.number(kpis.frequentAdded.length)}
              sub={t('kpi.wordsAddedSub', { pct: f.percent(FREQUENT_WORD_SHARE * 100, 0) })}
            />
            <Kpi
              slot="on-your-pages"
              label={t('kpi.onYourPages')}
              value={
                !siteRead
                  ? '…'
                  : audited === 0 || !frequentCheckable.length
                    ? '—'
                    : t('kpi.ofWords', { found: onPages, words: frequentCheckable.length })
              }
              sub={
                !siteRead
                  ? ''
                  : audited === 0
                    ? t('kpi.noAudits')
                    : t('kpi.toAdd', { count: frequentCheckable.length - onPages })
              }
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">{t('listTitle')}</h3>
            <div
              role="tablist"
              aria-label={t('kindsLabel')}
              className="flex rounded-md border p-0.5"
            >
              {WORD_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  data-kind={k}
                  aria-selected={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    'rounded px-3 py-1 text-xs font-medium transition-colors',
                    kind === k
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t(`kind.${k}`)}
                </button>
              ))}
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground" data-slot="words-empty">
              {t(`empty.${kind}`)}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 text-start font-medium">{t('col.word')}</th>
                  <th className="py-2 text-start font-medium">
                    {kind === 'dropped' ? t('col.searchesWithout') : t('col.searchesWith')}
                  </th>
                  {kind === 'added' && (
                    <th className="py-2 text-start font-medium">{t('col.onSite')}</th>
                  )}
                  {kind === 'added' && (
                    <th className="py-2">
                      <span className="sr-only">{t('col.action')}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((w) => (
                  <WordRow
                    key={w.stem}
                    word={w}
                    kind={kind}
                    site={siteRead}
                    audited={audited}
                    onCreate={onCreate}
                  />
                ))}
              </tbody>
            </table>
          )}
          <p className="text-[11px] text-muted-foreground" data-card-image="skip">
            {t('hoverNote')}
          </p>
          {contentPreset && (
            <NewContentDialog
              open
              onOpenChange={(open) => !open && setContentPreset(null)}
              brandId={brandId}
              siteType={siteTypeOf(brand ?? {})}
              preset={contentPreset}
            />
          )}
        </CardContent>
      )}
    </Card>
  );
}

function Kpi({
  slot,
  label,
  value,
  sub,
}: {
  slot: string;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div data-slot={`fanout-kpi-${slot}`} className="rounded-lg border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}

function WordRow({
  word,
  kind,
  site,
  audited,
  onCreate,
}: {
  word: FanoutWord;
  kind: WordKind;
  site: SiteRead | null;
  audited: number;
  onCreate: (prompt: { id: string; text: string }) => void;
}) {
  const t = useTranslations('prompts.fanout.words');
  const locale = useLocale();
  const f = numberFormat(locale);
  const checkable = checkableOnSite(word.stem);
  const pages = site?.pages?.pages[word.stem];
  const missing = kind === 'added' && checkable && audited > 0 && pages?.count === 0;
  const prompt = word.prompts[0];
  const hover = [
    t('hoverSearches', { queries: word.queries.join(' · ') }),
    t('hoverPrompts', {
      prompts: word.prompts
        .slice(0, 3)
        .map((p) => p.text)
        .join(' · '),
    }),
  ].join('\n');

  return (
    <tr data-slot="fanout-word" data-word={word.stem} className="border-b last:border-0">
      <td className="py-2 pe-3">
        <span title={hover} className="font-medium">
          {word.word}
        </span>
      </td>
      <td className="py-2 pe-3">
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn(
                'h-full rounded-full',
                kind === 'dropped'
                  ? 'bg-stone-400 dark:bg-stone-500'
                  : 'bg-amber-500 dark:bg-amber-400',
              )}
              style={{ width: `${Math.round(word.share * 100)}%` }}
            />
          </div>
          <span className="text-xs tabular-nums">{f.percent(word.share * 100, 0)}</span>
        </div>
      </td>
      {kind === 'added' && (
        <td className="py-2 pe-3 text-xs" data-slot="word-on-site">
          {!checkable || audited === 0 || !site?.pages ? (
            <span className="text-muted-foreground">—</span>
          ) : missing ? (
            <span className="font-medium text-red-700 dark:text-red-400">{t('none')}</span>
          ) : (
            <span title={pages?.urls.join('\n')} className="tabular-nums">
              {t('pages', { count: pages?.count ?? 0 })}
            </span>
          )}
        </td>
      )}
      {kind === 'added' && (
        <td className="py-2 text-end">
          {missing && prompt && (
            <Button
              size="sm"
              variant="outline"
              data-slot="word-create"
              aria-label={t('createLabel', { word: word.word, prompt: prompt.text })}
              onClick={() => onCreate(prompt)}
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden />
              {t('create')}
            </Button>
          )}
        </td>
      )}
    </tr>
  );
}
