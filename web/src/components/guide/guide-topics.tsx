'use client';

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, Eye, MessageCircleQuestion, Play, Search } from 'lucide-react';
import { GuideClip, GuideClipStill, clipSeconds } from '@/components/guide/guide-clip';
import { strong, useGuideNames } from '@/components/guide/use-guide-names';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import type { GuideArea, GuideRow } from '@/lib/guide';
import { useClientSending } from '@/components/providers/plan-provider';
import { GUIDE_TOPICS, topicsFor, topicsOf, type GuideTopic } from '@/lib/guide-topics';
import { walkStart } from '@/lib/guide-walks';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';

/** How the Guide opens a page: the app's Link; in the public demo, its own. */
export type GuideLink = ComponentType<{
  href: string;
  className?: string;
  'aria-label'?: string;
  children: ReactNode;
}>;

const stepsOf = (topic: GuideTopic) => Array.from({ length: topic.steps }, (_, i) => i + 1);

function DoneMark() {
  const t = useTranslations('guide.walk');
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
      <Check className="size-3.5" aria-hidden />
      {t('done')}
    </span>
  );
}

/** The topic that is open: its clip, large, and the way to do it together. */
function OpenTopic({
  topic,
  names,
  isDone,
  onDo,
  manageOnly,
  ask,
}: {
  topic: GuideTopic;
  names: Record<string, string>;
  isDone: boolean;
  /** Starts it on the real page; none where it can't be done. */
  onDo?: () => void;
  manageOnly: boolean;
  ask?: (question: string) => void;
}) {
  const t = useTranslations('guide');
  const title = t(`topics.${topic.id}.title`, names);
  const [step, setStep] = useState(1);
  const showStep = useCallback((next: number) => setStep(next), []);
  const words = (n: number) => t.rich(`topics.${topic.id}.s${n}`, { ...names, b: strong });
  return (
    <div
      data-guide-topic={topic.id}
      className="mt-4 grid gap-x-6 gap-y-4 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
    >
      <GuideClip topic={topic.id} title={title} step={words} onStep={showStep} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3
            id="guide-topic"
            tabIndex={-1}
            className="scroll-mt-20 text-lg font-semibold text-balance outline-none"
          >
            {title}
          </h3>
          {isDone && <DoneMark />}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t(`topics.${topic.id}.why`, names)}</p>
        {manageOnly && <p className="mt-3 text-sm">{t('manageOnly')}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {onDo && (
            <Button size="lg" onClick={onDo}>
              {t('walk.together')}
              <ArrowRight className="rtl:rotate-180" aria-hidden />
            </Button>
          )}
          {ask && (
            <Button
              variant="outline"
              size="lg"
              onClick={() => ask(t('topicQuestion', { topic: title }))}
            >
              <MessageCircleQuestion aria-hidden />
              {t('askTopic')}
            </Button>
          )}
        </div>
        <ol className="mt-5 space-y-2 text-sm">
          {stepsOf(topic).map((n) => (
            <li
              key={n}
              data-now={step === n || undefined}
              className={cn(
                'flex gap-2.5 transition-colors',
                step === n ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span aria-hidden className="w-3 shrink-0 tabular-nums">
                {n}
              </span>
              <span className="min-w-0 flex-1">{words(n)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function TopicCard({
  topic,
  tab,
  names,
  isDone,
  isOpen,
  onOpen,
}: {
  topic: GuideTopic;
  /** The tab it belongs to, named beside a search's results. */
  tab?: string;
  names: Record<string, string>;
  isDone: boolean;
  /** It is the one shown above the cards. */
  isOpen: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations('guide');
  return (
    <li>
      <button
        type="button"
        data-guide-card={topic.id}
        aria-current={isOpen || undefined}
        onClick={onOpen}
        className={cn(
          'flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-start outline-none transition-colors hover:border-gold focus-visible:ring-2 focus-visible:ring-ring',
          isOpen && 'border-gold ring-2 ring-gold',
        )}
      >
        <span className="relative block w-full">
          <GuideClipStill topic={topic.id} />
          {isOpen && (
            <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-xs font-medium text-[#1c1a17]">
              <Eye className="size-3" aria-hidden />
              {t('walk.showing')}
            </span>
          )}
        </span>
        <span className="flex w-full flex-1 flex-col items-start justify-between gap-2 p-3">
          <span className="text-sm font-medium">
            {t(`topics.${topic.id}.title`, names)}
            {tab && (
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{tab}</span>
            )}
          </span>
          {isDone ? (
            <DoneMark />
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              <Play className="size-3" aria-hidden />
              {t('clip.seconds', { count: clipSeconds(topic.id) })}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

const CARDS = 'mt-3 grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4';

/**
 * An area whose tabs have how-to topics (lib/guide-topics.ts): its tabs in a
 * row; under the one open, a topic with its clip playing and its "Do it
 * together", then all the tab's as cards, the open one marked; and a search over every tab's.
 * The tab and the topic open are in the address, so a link opens on them.
 */
export function GuideTopics({
  area,
  areaName,
  lockedLabel,
  OpenLink,
  pages,
  canManage,
  done,
  onDo,
  ask,
  inAddress,
}: {
  area: GuideArea;
  areaName: string;
  /** Why a tab can't be opened on this plan; null when it can. */
  lockedLabel: (row: GuideRow) => string | null;
  OpenLink: GuideLink;
  /** The pages the person can open, by path. */
  pages: ReadonlySet<string>;
  canManage: boolean;
  /** The topics done together to the end. */
  done: ReadonlySet<string>;
  /** Does a topic together on its page; none where there is nothing to do it on. */
  onDo?: (topic: string, href: string) => void;
  ask?: (question: string) => void;
  /** Whether the tab and the topic open are kept in the address. */
  inAddress: boolean;
}) {
  const tAll = useTranslations();
  const t = useTranslations('guide');
  const names = useGuideNames();
  const clientSending = useClientSending();
  const all = useMemo(
    () =>
      topicsOf(area.rows.map((row) => row.id)).filter(
        ({ topic }) => topicsFor([topic], clientSending).length > 0,
      ),
    [area.rows, clientSending],
  );

  const [tab, setTab] = useState(area.rows[0]?.id ?? '');
  const [open, setOpen] = useState('');
  const [query, setQuery] = useState('');
  const words = useDeferredValue(query).trim().toLowerCase();
  useEffect(() => {
    if (!inAddress) return;
    // The address is read after mount, as the Guide's area is.
    const topic = readUrlParam('topic');
    const at = all.find((each) => each.topic.id === topic);
    const named = readUrlParam('tab');
    const next = at?.rowId ?? (area.rows.some((row) => row.id === named) ? named : '');
    if (next) setTab(next);
    if (at) setOpen(topic);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);

  const row = area.rows.find((each) => each.id === tab) ?? area.rows[0];
  if (!row) return null;
  const lockedTab = lockedLabel(row);
  const topics = topicsFor(GUIDE_TOPICS[row.id] ?? [], clientSending);
  const topic = topics.find((each) => each.id === open) ?? topics[0];
  const pick = (nextTab: string, nextTopic: string) => {
    setTab(nextTab);
    setOpen(nextTopic);
    setQuery('');
    if (inAddress) writeUrlParams({ tab: nextTab, topic: nextTopic }, { tab: area.rows[0].id });
  };

  const plain = (chunks: string) => chunks;
  const found = words
    ? all.filter(({ topic: each }) =>
        ['title', ...stepsOf(each).map((n) => `s${n}`), 'why'].some((part) =>
          t
            .markup(`topics.${each.id}.${part}`, { ...names, b: plain })
            .toLowerCase()
            .includes(words),
        ),
      )
    : [];
  const card = (rowId: string, each: GuideTopic, named?: boolean) => (
    <TopicCard
      key={each.id}
      topic={each}
      tab={named ? tAll(area.rows.find((one) => one.id === rowId)!.label) : undefined}
      names={names}
      isDone={done.has(each.id)}
      isOpen={!named && each === topic}
      onOpen={() => {
        pick(rowId, each.id);
        // What was picked is above the cards: bring it, and the reader, there.
        requestAnimationFrame(() => document.getElementById('guide-topic')?.focus());
      }}
    />
  );
  const start = topic && walkStart(topic.id);
  const mayManage = canManage || !topic?.manage;

  return (
    <div className="mt-5" data-slot="guide-topics">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label={t('tabs', { area: areaName })}
          className="flex flex-wrap gap-1.5"
        >
          {area.rows.map((each) => (
            <button
              key={each.id}
              type="button"
              aria-pressed={each.id === row.id}
              onClick={() => pick(each.id, '')}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                each.id === row.id
                  ? 'border-gold bg-gold/15 font-medium'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tAll(each.label)}
            </button>
          ))}
        </div>
        <div className="relative w-full @3xl:w-56">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('howDoI')}
            aria-label={t('howDoI')}
            className="ps-9"
          />
        </div>
      </div>

      {words ? (
        found.length > 0 ? (
          <ul className={CARDS}>{found.map((each) => card(each.rowId, each.topic, true))}</ul>
        ) : (
          <p className="py-6 text-sm text-muted-foreground">{t('noTopic')}</p>
        )
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
            <p className="text-muted-foreground">{t(`rows.${row.id}.see`)}</p>
            {lockedTab ? (
              <Badge variant="outline">{lockedTab}</Badge>
            ) : (
              row.href && (
                <OpenLink
                  href={row.href}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  {t('openTab', { tab: tAll(row.label) })}
                </OpenLink>
              )
            )}
          </div>
          {topic && (
            <OpenTopic
              key={topic.id}
              topic={topic}
              names={names}
              isDone={done.has(topic.id)}
              onDo={
                onDo && start && mayManage && !lockedTab && pages.has(start.split('?')[0])
                  ? () => onDo(topic.id, start)
                  : undefined
              }
              manageOnly={!mayManage}
              ask={ask}
            />
          )}
          {topics.length > 1 && (
            <section className="mt-6">
              <h3 className="text-sm font-semibold">{t('walk.allIn', { tab: tAll(row.label) })}</h3>
              <ul className={CARDS}>{topics.map((each) => card(row.id, each))}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
