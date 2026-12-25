'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, X } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  MAP_MAX_TOPICS,
  MAP_SITES_PER_TOPIC,
  clipLabel,
  layoutTopicMap,
  mapFocus,
  type TopicMapData,
  type TopicMapSiteKind,
} from '@/lib/topics/map';

/** The sites' colours: Citations › Source classes' Yours and Competitor; the rest neutral. */
const SITE_FILL: Record<TopicMapSiteKind, string> = {
  you: 'fill-[#257de0] dark:fill-[#338ced]',
  competitor: 'fill-[#f2a600] dark:fill-[#d28e05]',
  other: 'fill-[#b7b0a4] dark:fill-[#6b655b]',
};
const SITE_SWATCH: Record<TopicMapSiteKind, string> = {
  you: 'bg-[#257de0] dark:bg-[#338ced]',
  competitor: 'bg-[#f2a600] dark:bg-[#d28e05]',
  other: 'bg-[#b7b0a4] dark:bg-[#6b655b]',
};
const KIND_KEY = { you: 'yourSite', competitor: 'competitorSite', other: 'otherSite' } as const;

type Pick = { topicId: string } | { domain: string } | null;
interface Tip {
  x: number;
  y: number;
  title: string;
  rows: [string, string][];
}

/** Roughly how many characters of 12px text fit in `px`. */
const charsIn = (px: number, perChar = 6.5) => Math.max(4, Math.floor(px / perChar));

/**
 * Topics › Map (#3476): prompts, topics and the sites AI cites as three
 * columns joined by lines. Clicking (or Enter on) a topic or a site brings
 * forward what it is joined to and names it below, with Open; Esc clears.
 */
export function TopicMap({ data }: { data: TopicMapData }) {
  const t = useTranslations('topics.map');
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pick, setPick] = useState<Pick>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    // Less the px-5 padding either side.
    const measure = () => setWidth(Math.max(0, el.clientWidth - 40));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPick(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pickedTopicId = pick && 'topicId' in pick ? pick.topicId : null;
  const layout = useMemo(
    () => (width > 0 ? layoutTopicMap(data, width, pickedTopicId) : null),
    [data, width, pickedTopicId],
  );
  const focus = layout ? mapFocus(layout, pick) : null;
  const topicName = useMemo(() => new Map(data.topics.map((x) => [x.id, x.name])), [data.topics]);

  const showTip = (target: SVGGElement, title: string, rows: [string, string][]) => {
    const wrap = wrapRef.current?.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (!wrap) return;
    setTip({ x: box.left - wrap.left + box.width / 2, y: box.top - wrap.top, title, rows });
  };
  const nodeProps = (
    label: string,
    selected: boolean,
    onPick: (() => void) | null,
    tipTitle: string,
    tipRows: [string, string][],
  ) => ({
    tabIndex: 0,
    role: onPick ? 'button' : 'img',
    'aria-label': label,
    ...(onPick ? { 'aria-pressed': selected } : {}),
    className: 'group/node cursor-pointer outline-none',
    onClick: onPick ?? undefined,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (onPick && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onPick();
      }
    },
    onMouseEnter: (e: React.MouseEvent<SVGGElement>) => showTip(e.currentTarget, tipTitle, tipRows),
    onFocus: (e: React.FocusEvent<SVGGElement>) => showTip(e.currentTarget, tipTitle, tipRows),
    onMouseLeave: () => setTip(null),
    onBlur: () => setTip(null),
  });

  const dimTopic = (id: string) => (focus ? !focus.topics.has(id) : false);
  const dimSite = (domain: string) => (focus ? !focus.sites.has(domain) : false);
  const edgeOn = (from: string, to: string, weight: number) => {
    if (!pick) return null;
    if ('topicId' in pick) return weight === 0 ? to === pick.topicId : from === pick.topicId;
    return weight === 0 ? focus!.topics.has(to) : to === pick.domain;
  };

  const capped =
    data.totalTopics > MAP_MAX_TOPICS
      ? t('capNote', {
          shown: MAP_MAX_TOPICS,
          total: data.totalTopics,
          sites: MAP_SITES_PER_TOPIC,
        })
      : null;

  let detail: React.ReactNode;
  if (pick && 'topicId' in pick) {
    const topic = data.topics.find((x) => x.id === pick.topicId);
    const sites = focus ? layout!.sites.filter((s) => focus.sites.has(s.domain)) : [];
    detail = topic && (
      <>
        <span className="font-semibold">{topic.name}</span>
        <span className="min-w-0 truncate text-muted-foreground">
          {t('topicFacts', {
            mentions: topic.mentions,
            citations: topic.citations,
            prompts: topic.promptCount,
            sites: sites.length,
          })}
          {sites.length > 0 && !sites.some((s) => s.kind === 'you') && (
            <span className="text-amber-600 dark:text-amber-400"> · {t('notCited')}</span>
          )}
        </span>
        <DetailButtons
          onClear={() => setPick(null)}
          onOpen={() => router.push(`/dashboard/prompts/topics/${topic.id}`)}
        />
      </>
    );
  } else if (pick) {
    const site = layout?.sites.find((s) => s.domain === pick.domain);
    detail = site && (
      <>
        <span className="font-semibold">{site.domain}</span>
        <span className="min-w-0 truncate text-muted-foreground">
          {t('siteFacts', {
            kind: t(KIND_KEY[site.kind]),
            citations: site.citations,
            topics: site.topicIds.length,
          })}
        </span>
        <DetailButtons
          onClear={() => setPick(null)}
          onOpen={() => router.push(`/dashboard/citations?q=${encodeURIComponent(site.domain)}`)}
        />
      </>
    );
  } else {
    detail = <span className="text-muted-foreground">{t('pickHint')}</span>;
  }

  if (data.topics.length === 0) {
    return (
      <p
        className="px-6 pb-10 pt-4 text-center text-sm text-muted-foreground"
        data-slot="topic-map-empty"
      >
        {t('empty')}
      </p>
    );
  }

  const cols = layout?.columns;
  return (
    <div data-slot="topic-map">
      {/* The columns read left to right whatever the page's direction. */}
      <div ref={wrapRef} dir="ltr" className="relative px-5">
        {layout && cols && (
          <>
            <div
              className="relative h-5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
              aria-hidden
            >
              <span className="absolute" style={{ left: 0 }}>
                {t('columns.prompts')}
              </span>
              <span className="absolute" style={{ left: cols.topicLeft }}>
                {t('columns.topics')}
              </span>
              <span className="absolute" style={{ left: cols.siteX - 6 }}>
                {t('columns.sites')}
              </span>
            </div>
            <svg
              role="group"
              // Its circles are the picture, and the one picked is no tab.
              data-card-image="keep"
              aria-label={t('label')}
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="block overflow-visible"
              // The columns are laid out left to right whatever the page's direction.
              direction="ltr"
            >
              <g aria-hidden>
                {layout.edges.map((e) => {
                  const on = edgeOn(e.from, e.to, e.weight);
                  return (
                    <path
                      key={`${e.from}>${e.to}`}
                      d={e.d}
                      fill="none"
                      strokeWidth={
                        e.weight === 0
                          ? 1
                          : 0.8 + 3 * (e.weight / Math.max(1, layout.maxSiteCitations))
                      }
                      className={cn(
                        'transition-opacity',
                        on ? 'stroke-foreground/45' : 'stroke-foreground/15',
                        on === false && 'opacity-20',
                      )}
                    />
                  );
                })}
              </g>
              {layout.prompts.map((p) => (
                <g
                  key={p.id}
                  {...nodeProps(
                    t('promptLabel', { text: p.text, mentions: p.mentions }),
                    false,
                    // A prompt picks its topic.
                    () => setPick({ topicId: p.topicId }),
                    p.text,
                    [
                      [t('mentions'), formatNumber(p.mentions)],
                      [t('topic'), topicName.get(p.topicId) ?? ''],
                    ],
                  )}
                  className={cn(
                    'group/node cursor-pointer outline-none transition-opacity',
                    dimTopic(p.topicId) && 'opacity-20',
                  )}
                >
                  <circle
                    cx={cols.promptX}
                    cy={p.y}
                    r={p.r + 2.5}
                    fill="none"
                    className="stroke-transparent group-focus-visible/node:stroke-[var(--gold)] group-focus-visible/node:stroke-2"
                  />
                  <circle cx={cols.promptX} cy={p.y} r={p.r} className="fill-muted-foreground" />
                  <text
                    x={cols.promptX - 12}
                    y={p.y + 4}
                    textAnchor="end"
                    fontSize={12}
                    className="fill-foreground"
                  >
                    {clipLabel(p.text, charsIn(cols.promptX - 16, 6.3))}
                  </text>
                </g>
              ))}
              {layout.topics.map((topic) => {
                const selected = pickedTopicId === topic.id;
                return (
                  <g
                    key={topic.id}
                    {...nodeProps(
                      t('topicLabel', {
                        name: topic.name,
                        mentions: topic.mentions,
                        citations: topic.citations,
                      }),
                      selected,
                      () => setPick(selected ? null : { topicId: topic.id }),
                      topic.name,
                      [
                        [t('mentions'), formatNumber(topic.mentions)],
                        [t('citations'), formatNumber(topic.citations)],
                        [t('visibility'), String(topic.visibility)],
                        [t('prompts'), formatNumber(topic.promptCount)],
                      ],
                    )}
                    className={cn(
                      'group/node cursor-pointer outline-none transition-opacity',
                      dimTopic(topic.id) && 'opacity-20',
                    )}
                  >
                    <rect
                      x={cols.topicLeft}
                      y={topic.y - 11}
                      width={cols.topicRight - cols.topicLeft}
                      height={22}
                      rx={11}
                      className={cn(
                        'fill-card stroke-border dark:fill-muted',
                        'group-hover/node:stroke-[var(--gold)] group-focus-visible/node:stroke-[var(--gold)] group-focus-visible/node:stroke-2',
                        selected && 'stroke-[var(--gold)] stroke-2',
                      )}
                    />
                    <circle
                      cx={cols.topicLeft + 12}
                      cy={topic.y}
                      r={topic.r}
                      className="fill-foreground"
                    />
                    <text
                      x={cols.topicLeft + 24}
                      y={topic.y + 4}
                      fontSize={12.5}
                      fontWeight={500}
                      className="fill-foreground"
                    >
                      {clipLabel(topic.name, charsIn(cols.topicRight - cols.topicLeft - 56, 6.8))}
                    </text>
                    <text
                      x={cols.topicRight - 10}
                      y={topic.y + 4}
                      textAnchor="end"
                      fontSize={11}
                      className="fill-muted-foreground tabular-nums"
                    >
                      {formatNumber(topic.mentions)}
                    </text>
                  </g>
                );
              })}
              {layout.sites.map((site) => {
                const selected = pick !== null && 'domain' in pick && pick.domain === site.domain;
                const kind = t(KIND_KEY[site.kind]);
                return (
                  <g
                    key={site.domain}
                    {...nodeProps(
                      t('siteLabel', { domain: site.domain, kind, citations: site.citations }),
                      selected,
                      () => setPick(selected ? null : { domain: site.domain }),
                      site.domain,
                      [
                        [t('type'), kind],
                        [t('citations'), formatNumber(site.citations)],
                        [t('topics'), formatNumber(site.topicIds.length)],
                      ],
                    )}
                    className={cn(
                      'group/node cursor-pointer outline-none transition-opacity',
                      dimSite(site.domain) && 'opacity-20',
                    )}
                  >
                    <circle
                      cx={cols.siteX}
                      cy={site.y}
                      r={site.r + 2.5}
                      fill="none"
                      className={cn(
                        'stroke-transparent group-focus-visible/node:stroke-[var(--gold)] group-focus-visible/node:stroke-2',
                        selected && 'stroke-[var(--gold)] stroke-2',
                      )}
                    />
                    <circle
                      cx={cols.siteX}
                      cy={site.y}
                      r={site.r}
                      className={SITE_FILL[site.kind]}
                    />
                    <text
                      x={cols.siteX + 14}
                      y={site.y + 4}
                      fontSize={12}
                      fontWeight={site.kind === 'you' ? 600 : 400}
                      className="fill-foreground"
                    >
                      {clipLabel(site.domain, charsIn(layout.width - cols.siteX - 16, 6.6))}
                    </text>
                  </g>
                );
              })}
            </svg>
          </>
        )}
        {tip && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-30 max-w-64 rounded-lg border bg-popover px-2.5 py-2 text-xs shadow-md"
            // Centred over the node; the map is laid out left to right (dir="ltr").
            style={{ left: tip.x, top: tip.y - 8, transform: 'translate(-50%, -100%)' }}
          >
            <div className="mb-0.5 text-[13px] font-semibold">{tip.title}</div>
            {tip.rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 text-muted-foreground">
                <span>{k}</span>
                <span className="tabular-nums text-foreground">{v}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div
        className="mx-5 mt-1.5 flex min-h-[52px] items-center gap-3 border-t py-3 text-[13px]"
        aria-live="polite"
        data-slot="topic-map-detail"
        // "Pick a topic…" until something is.
        data-card-image={pick ? undefined : 'skip'}
      >
        {detail}
      </div>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 px-5 pb-4 text-xs text-muted-foreground">
        <Swatch className="bg-foreground">{t('legend.topic')}</Swatch>
        <Swatch className="bg-muted-foreground">{t('legend.prompt')}</Swatch>
        {(['you', 'competitor', 'other'] as const).map((kind) => (
          <Swatch key={kind} className={SITE_SWATCH[kind]}>
            {t(KIND_KEY[kind])}
          </Swatch>
        ))}
        <InfoTip label={t('legend.info')} text={t('legend.hint')} />
        {capped && <span className="ms-auto">{capped}</span>}
      </div>
    </div>
  );
}

function Swatch({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className={cn('inline-block h-2 w-2 rounded-full', className)} aria-hidden />
      {children}
    </span>
  );
}

function DetailButtons({ onClear, onOpen }: { onClear: () => void; onOpen: () => void }) {
  const t = useTranslations('topics.map');
  return (
    <span className="ms-auto flex shrink-0 gap-2">
      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={onClear}>
        <X className="h-3.5 w-3.5" aria-hidden />
        {t('clear')}
      </Button>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={onOpen}>
        {t('open')}
        <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
      </Button>
    </span>
  );
}
