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
import { ChevronRight, MessageCircleQuestion, Play, Search } from 'lucide-react';
import { GuideClip, clipSeconds } from '@/components/guide/guide-clip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import type { GuideArea, GuideRow } from '@/lib/guide';
import { GUIDE_NAMES, GUIDE_TOPICS, topicsOf, type GuideTopic } from '@/lib/guide-topics';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';

/** How the Guide opens a page: the app's Link; in the public demo, its own. */
export type GuideLink = ComponentType<{
  href: string;
  className?: string;
  'aria-label'?: string;
  children: ReactNode;
}>;

const strong = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>;

/** The names of the screen's own buttons, for the topics' words. */
function useNames(): Record<string, string> {
  const t = useTranslations();
  return useMemo(
    () => Object.fromEntries(Object.entries(GUIDE_NAMES).map(([name, key]) => [name, t(key)])),
    [t],
  );
}

function TopicItem({
  topic,
  tab,
  open,
  onToggle,
  names,
  OpenLink,
  canOpen,
  canManage,
  ask,
}: {
  topic: GuideTopic;
  /** The tab it belongs to, named beside a search's results. */
  tab?: string;
  open: boolean;
  onToggle: () => void;
  names: Record<string, string>;
  OpenLink: GuideLink;
  canOpen: boolean;
  canManage: boolean;
  ask?: (question: string) => void;
}) {
  const t = useTranslations('guide');
  const title = t(`topics.${topic.id}.title`, names);
  const [step, setStep] = useState(0);
  const showStep = useCallback((next: number) => setStep(next), []);
  const bodyId = `guide-topic-${topic.id}`;
  const steps = Array.from({ length: topic.steps }, (_, i) => i + 1);
  return (
    <li data-guide-topic={topic.id} className="border-t first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="flex w-full items-center gap-2 rounded-md py-2.5 text-start text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          {title}
          {topic.clip && (
            <Badge variant="secondary" className="font-normal tabular-nums">
              <Play aria-hidden />
              {t('clip.seconds', { count: clipSeconds(topic.clip) })}
            </Badge>
          )}
          {tab && <span className="text-xs font-normal text-muted-foreground">{tab}</span>}
        </span>
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
            open ? 'rotate-90' : 'rtl:rotate-180',
          )}
        />
      </button>
      <div id={bodyId} hidden={!open}>
        {open && (
          <div
            className={cn(
              'grid gap-5 pb-5',
              topic.clip && '@4xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]',
            )}
          >
            <div>
              <ol className="space-y-2 text-sm">
                {steps.map((n) => (
                  <li key={n} className="flex gap-2.5">
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-5.5 shrink-0 items-center justify-center rounded-full text-xs tabular-nums transition-colors',
                        topic.clip && step === n ? 'bg-gold text-[#1c1a17]' : 'bg-muted',
                      )}
                    >
                      {n}
                    </span>
                    <span className="min-w-0 flex-1 pt-px">
                      {t.rich(`topics.${topic.id}.s${n}`, { ...names, b: strong })}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 rounded-lg bg-gold/15 px-3 py-2 text-sm">
                {t(`topics.${topic.id}.why`, names)}
              </p>
              {topic.manage && !canManage && (
                <p className="mt-2 text-xs text-muted-foreground">{t('manageOnly')}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {canOpen && (canManage || !topic.manage) && (
                  <OpenLink href={topic.href} className={buttonVariants({ size: 'sm' })}>
                    {t('tryIt')}
                  </OpenLink>
                )}
                {ask && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => ask(t('topicQuestion', { topic: title }))}
                  >
                    <MessageCircleQuestion aria-hidden />
                    {t('askTopic')}
                  </Button>
                )}
              </div>
            </div>
            {topic.clip && <GuideClip clip={topic.clip} title={title} onStep={showStep} />}
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * An area whose tabs have how-to topics (lib/guide-topics.ts): its tabs in a
 * row, the one open with what it shows and its topics by group, and a search
 * over every tab's. The tab and the topic open are in the address, so a link
 * opens on them.
 */
export function GuideTopics({
  area,
  areaName,
  lockedLabel,
  OpenLink,
  pages,
  canManage,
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
  ask?: (question: string) => void;
  /** Whether the tab and the topic open are kept in the address. */
  inAddress: boolean;
}) {
  const tAll = useTranslations();
  const t = useTranslations('guide');
  const names = useNames();
  const all = useMemo(() => topicsOf(area.rows.map((row) => row.id)), [area.rows]);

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
  const address = (nextTab: string, topic: string) =>
    inAddress && writeUrlParams({ tab: nextTab, topic }, { tab: area.rows[0].id });
  const toggle = (rowId: string, id: string) => {
    const next = open === id ? '' : id;
    setOpen(next);
    if (next) setTab(rowId);
    address(next ? rowId : tab, next);
  };

  const plain = (chunks: string) => chunks;
  const found = words
    ? all.filter(({ topic }) =>
        ['title', ...Array.from({ length: topic.steps }, (_, i) => `s${i + 1}`), 'why'].some(
          (part) =>
            t
              .markup(`topics.${topic.id}.${part}`, { ...names, b: plain })
              .toLowerCase()
              .includes(words),
        ),
      )
    : [];
  const item = (rowId: string, topic: GuideTopic, named?: boolean) => (
    <TopicItem
      key={topic.id}
      topic={topic}
      tab={named ? tAll(area.rows.find((each) => each.id === rowId)!.label) : undefined}
      open={open === topic.id}
      onToggle={() => toggle(rowId, topic.id)}
      names={names}
      OpenLink={OpenLink}
      canOpen={pages.has(topic.href.split('?')[0])}
      canManage={canManage}
      ask={ask}
    />
  );

  return (
    <div className="mt-5" data-slot="guide-topics">
      <div className="relative">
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

      {words ? (
        found.length > 0 ? (
          <ul className="mt-3">{found.map(({ rowId, topic }) => item(rowId, topic, true))}</ul>
        ) : (
          <p className="py-6 text-sm text-muted-foreground">{t('noTopic')}</p>
        )
      ) : (
        <>
          <div
            role="group"
            aria-label={t('tabs', { area: areaName })}
            className="mt-4 flex flex-wrap gap-1.5"
          >
            {area.rows.map((each) => (
              <button
                key={each.id}
                type="button"
                aria-pressed={each.id === row.id}
                onClick={() => {
                  setTab(each.id);
                  setOpen('');
                  address(each.id, '');
                }}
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
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
            <p className="text-muted-foreground">
              {t(`rows.${row.id}.see`)} {!GUIDE_TOPICS[row.id] && t(`rows.${row.id}.do`)}
            </p>
            {lockedTab ? (
              <Badge variant="outline">{lockedTab}</Badge>
            ) : (
              row.href && (
                <OpenLink
                  href={row.href}
                  className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('openTab', { tab: tAll(row.label) })}
                </OpenLink>
              )
            )}
          </div>
          {(GUIDE_TOPICS[row.id] ?? []).map((group) => (
            <section key={group.id} className="mt-4">
              <h3 className="border-b pb-1.5 text-xs font-medium text-muted-foreground">
                {t(`topicGroups.${group.id}`)}
              </h3>
              <ul>{group.topics.map((topic) => item(row.id, topic))}</ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
