'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  MessagesSquare,
  Users,
} from 'lucide-react';
import { SourceAddress } from '@/components/citations/source-address';
import type {
  CitationRedditCommunity,
  CitationsFilters,
  CitationSocial,
  CitationSocialPrompt,
  CitationSocialShare,
  CitationSocialTrend,
} from '@/lib/actions/citations';
import {
  channelName,
  groupRedditCommunities,
  OTHER_CHANNEL,
  SOCIAL_CHANNELS,
  titleNamesBrand,
  trendChange,
  type RedditCommunityRow,
  type SocialChannelId,
  type SocialChannelSummary,
  type SocialPage,
  type SocialPost,
} from '@/lib/citations/social-channels';
import { getCitationRedditCommunities, getCitationSocialPrompts } from '@/lib/visibility-reads';
import { DomainFavicon, PlatformsCell } from '@/components/citations/source-cells';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager, usePagination } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { RowsLoading } from '@/components/ui/rows-loading';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';

export type SocialView = 'channels' | 'posts';
export type SocialPostView = 'posts' | 'communities' | 'pages';

/** The tab's view: Channels, or one channel's posts, communities or pages. */
export interface SocialViewState {
  view: SocialView;
  channel: SocialChannelId;
  postView: SocialPostView;
}

/** A read made when a row or view opens. */
type Read<T> = { state: 'loading' } | { state: 'failed' } | { state: 'done'; value: T };

/** Competitors shown in the share bar, beside the brand; the rest are in its title. */
const SHARE_COMPETITORS = 2;
/** Threads listed under an opened community. */
const COMMUNITY_THREADS = 3;
/** Posts per page. */
const POSTS_PAGE = 25;

const SHARE_COLORS = ['bg-foreground', 'bg-amber-500 dark:bg-amber-400', 'bg-stone-400'];
const LEGEND_COLORS = ['bg-foreground', 'bg-amber-500 dark:bg-amber-400', 'bg-stone-400'];

const pct = (part: number, whole: number) =>
  whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;

/** A channel's primary domain, for its icon. */
function channelDomain(id: SocialChannelId): string | null {
  return SOCIAL_CHANNELS.find((c) => c.id === id)?.domains[0] ?? null;
}

function ChannelIcon({ id }: { id: SocialChannelId }) {
  const domain = channelDomain(id);
  if (!domain) {
    return (
      <div className="flex h-6 w-6 items-center justify-center rounded border bg-muted">
        <Users className="h-3 w-3 text-muted-foreground" aria-hidden />
      </div>
    );
  }
  return <DomainFavicon domain={domain} />;
}

function Sparkline({ days }: { days: number[] }) {
  const width = 70;
  const height = 22;
  const max = Math.max(1, ...days);
  const step = days.length > 1 ? width / (days.length - 1) : width;
  const points = days
    .map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        opacity={0.8}
      />
    </svg>
  );
}

function TrendCell({ trend }: { trend: CitationSocialTrend | null | undefined }) {
  const t = useTranslations('citations.page.social');
  if (!trend) return <span className="text-xs text-muted-foreground">—</span>;
  const change = trendChange(trend.last, trend.previous);
  return (
    <span className="inline-flex items-center gap-1.5">
      <Sparkline days={trend.days} />
      {change === null ? (
        trend.last > 0 ? (
          <span className="text-xs text-emerald-600 dark:text-emerald-400">{t('trendNew')}</span>
        ) : null
      ) : (
        <span
          className={cn(
            'text-xs tabular-nums whitespace-nowrap',
            change > 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : change < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-muted-foreground',
          )}
        >
          {change > 0
            ? t('trendUp', { pct: change })
            : change < 0
              ? t('trendDown', { pct: -change })
              : t('trendFlat')}
        </span>
      )}
    </span>
  );
}

/** The brand's and competitors' share of the answers citing a channel or community. */
function ShareCell({
  share,
  top,
  names,
  brandName,
}: {
  share: CitationSocialShare | null | undefined;
  /** The competitors shown, in legend order. */
  top: string[];
  names: Map<string, string>;
  brandName: string;
}) {
  const t = useTranslations('citations.page.social');
  if (!share || share.answers <= 0) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const parts = [
    pct(share.brand, share.answers),
    ...top.map((id) => pct(share.competitors[id] ?? 0, share.answers)),
  ];
  const all = [
    `${brandName}: ${parts[0]}%`,
    ...Object.entries(share.competitors)
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${names.get(id) ?? id}: ${pct(n, share.answers)}%`),
  ].join('\n');
  return (
    <div className="flex min-w-[140px] flex-col gap-1" title={all}>
      <div
        className="flex h-1.5 w-full max-w-[150px] overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={t('shareLabel', { brand: parts[0] })}
      >
        {parts.map((value, i) => (
          <div key={i} className={SHARE_COLORS[i]} style={{ width: `${value}%` }} />
        ))}
      </div>
      <span className="text-[11px] tabular-nums whitespace-nowrap text-muted-foreground">
        <b className="font-semibold text-foreground">{parts[0]}%</b>
        {parts.slice(1).map((value, i) => (
          <Fragment key={i}> · {value}%</Fragment>
        ))}
      </span>
    </div>
  );
}

function ShareLegend({
  label,
  top,
  names,
  brandName,
}: {
  label: string;
  top: string[];
  names: Map<string, string>;
  brandName: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground">
      <span>{label}</span>
      {[brandName, ...top.map((id) => names.get(id) ?? id)].map((name, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <span className={cn('inline-block h-2 w-2 rounded-sm', LEGEND_COLORS[i])} aria-hidden />
          {name}
        </span>
      ))}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div
      className="inline-flex gap-0.5 rounded-md border p-0.5 text-xs"
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={cn(
            'rounded px-2.5 py-1 transition-colors',
            value === option.value ? GOLD_SELECTED : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <MessagesSquare className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      {body && <p className="mt-1 max-w-md text-xs text-muted-foreground">{body}</p>}
    </div>
  );
}

function PostPrompts({
  read,
  onRetry,
}: {
  read: Read<CitationSocialPrompt[]> | undefined;
  onRetry: () => void;
}) {
  const t = useTranslations('citations.page.social');
  if (!read || read.state === 'loading') {
    return (
      <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        {t('promptsLoading')}
      </div>
    );
  }
  if (read.state === 'failed') {
    return (
      <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
        {t('promptsFailed')}
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  if (read.value.length === 0) {
    return <p className="py-2 text-xs text-muted-foreground">{t('promptsEmpty')}</p>;
  }
  return (
    <div className="py-1">
      <p className="pb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {t('topPrompts')}
      </p>
      <ul className="flex flex-col gap-1">
        {read.value.map((prompt) => (
          <li key={prompt.promptId} className="flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate" title={prompt.promptText}>
              {prompt.promptText}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
              <PlatformsCell models={prompt.models} />
              <span className="tabular-nums">{t('answers', { count: prompt.answers })}</span>
              {prompt.named > 0 ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-400"
                >
                  {t('named', { count: prompt.named })}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px]">
                  {t('notNamed')}
                </Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A post's label without a title: its path. */
function pathLabel(url: string): string {
  try {
    const u = new URL(url);
    const path = `${u.pathname}${u.search}`;
    return path && path !== '/' ? `${u.host}${path}` : u.host;
  } catch {
    return url;
  }
}

function PostRow({
  post,
  rank,
  open,
  onToggle,
  read,
  onRetry,
  brandNames,
}: {
  post: SocialPost;
  rank: number;
  open: boolean;
  onToggle: () => void;
  read: Read<CitationSocialPrompt[]> | undefined;
  onRetry: () => void;
  brandNames: string[];
}) {
  const t = useTranslations('citations.page.social');
  const Chevron = open ? ChevronDown : ChevronRight;
  const named = post.title ? titleNamesBrand(post.title, brandNames) : false;
  return (
    <Fragment>
      <TableRow data-social-post={`${post.channel}:${post.key}`}>
        <TableCell className="text-xs text-muted-foreground tabular-nums">{rank}</TableCell>
        <TableCell>
          <div className="flex min-w-0 max-w-[360px] flex-col">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-medium" title={post.title || post.url}>
                {post.title || pathLabel(post.url)}
              </span>
              <a
                href={post.url}
                target="_blank"
                rel="noreferrer noopener"
                className="shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={t('openPost')}
                title={t('openPost')}
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
              {post.title && <SourceAddress url={post.url} className="max-w-[240px]" />}
              {post.community && <span>r/{post.community}</span>}
              {post.isShort && (
                <Badge variant="outline" className="text-[10px]" title={t('shortLinkTip')}>
                  {t('shortLink')}
                </Badge>
              )}
              {named && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-400"
                  title={t('namedInTitleTip')}
                >
                  {t('namedInTitle')}
                </Badge>
              )}
              {post.urls.length > 1 && (
                <span title={post.urls.join('\n')}>
                  {t('addresses', { count: post.urls.length })}
                </span>
              )}
            </div>
          </div>
        </TableCell>
        <TableCell>
          <PlatformsCell models={post.models} />
        </TableCell>
        <TableCell className="text-end text-xs tabular-nums">
          {formatNumber(post.citations)}
        </TableCell>
        <TableCell className="text-end text-xs tabular-nums">
          {formatNumber(post.answers)}
        </TableCell>
        <TableCell className="text-end" data-card-image="skip">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            aria-expanded={open}
            aria-label={open ? t('hidePrompts') : t('showPrompts')}
            onClick={onToggle}
          >
            <Chevron className="h-3.5 w-3.5" aria-hidden />
            {open ? t('hide') : t('show')}
          </Button>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="bg-muted/30 hover:bg-muted/30">
          <TableCell />
          <TableCell colSpan={5}>
            <PostPrompts read={read} onRetry={onRetry} />
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}

function PostsTable({
  posts,
  brandId,
  filters,
  brandNames,
  resetKey,
}: {
  posts: SocialPost[];
  brandId: string;
  filters: CitationsFilters;
  brandNames: string[];
  resetKey: string;
}) {
  const t = useTranslations('citations.page.social');
  const pager = usePagination(posts.length, resetKey, POSTS_PAGE);
  // Open rows and their prompts, for these filters; new filters start over.
  const [open, setOpen] = useState<{ key: string; ids: Set<string> }>({
    key: resetKey,
    ids: new Set(),
  });
  const [reads, setReads] = useState<{
    key: string;
    byId: Record<string, Read<CitationSocialPrompt[]>>;
  }>({
    key: resetKey,
    byId: {},
  });
  const openIds = open.key === resetKey ? open.ids : new Set<string>();
  const byId = reads.key === resetKey ? reads.byId : {};

  const readPrompts = (post: SocialPost) => {
    const id = `${post.channel}:${post.key}`;
    const key = resetKey;
    const set = (read: Read<CitationSocialPrompt[]>) =>
      setReads((prev) => ({ key, byId: { ...(prev.key === key ? prev.byId : {}), [id]: read } }));
    set({ state: 'loading' });
    getCitationSocialPrompts(brandId, post.urls, filters)
      .then((value) => set({ state: 'done', value }))
      .catch(() => set({ state: 'failed' }));
  };
  const toggle = (post: SocialPost) => {
    const id = `${post.channel}:${post.key}`;
    const opening = !openIds.has(id);
    setOpen((prev) => {
      const ids = new Set(prev.key === resetKey ? prev.ids : []);
      if (ids.has(id)) ids.delete(id);
      else ids.add(id);
      return { key: resetKey, ids };
    });
    if (opening && !byId[id]) readPrompts(post);
  };

  return (
    <>
      <Table scrollHint>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[48px] text-xs">{t('columns.rank')}</TableHead>
            <TableHead className="text-xs">{t('columns.post')}</TableHead>
            <TableHead className="text-xs">{t('columns.platforms')}</TableHead>
            <TableHead className="text-end text-xs">{t('columns.citations')}</TableHead>
            <TableHead className="text-end text-xs">{t('columns.answers')}</TableHead>
            <TableHead className="w-[96px] text-end text-xs" data-card-image="skip">
              {t('columns.prompts')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {posts.slice(pager.start, pager.end).map((post, i) => {
            const id = `${post.channel}:${post.key}`;
            return (
              <PostRow
                key={id}
                post={post}
                rank={pager.start + i + 1}
                open={openIds.has(id)}
                onToggle={() => toggle(post)}
                read={byId[id]}
                onRetry={() => readPrompts(post)}
                brandNames={brandNames}
              />
            );
          })}
        </TableBody>
      </Table>
      <TablePager
        page={pager.page}
        totalPages={pager.totalPages}
        total={posts.length}
        start={pager.start}
        end={pager.end}
        onPage={pager.setPage}
      />
    </>
  );
}

function PagesTable({ pages }: { pages: SocialPage[] }) {
  const t = useTranslations('citations.page.social');
  return (
    <Table scrollHint>
      <TableHeader>
        <TableRow>
          <TableHead className="text-xs">{t('columns.page')}</TableHead>
          <TableHead className="text-xs">{t('columns.profile')}</TableHead>
          <TableHead className="text-xs">{t('columns.platforms')}</TableHead>
          <TableHead className="text-end text-xs">{t('columns.citations')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pages.map((page) => (
          <TableRow key={page.url}>
            <TableCell>
              <div className="flex max-w-[380px] flex-col">
                <a
                  href={page.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="truncate text-sm hover:underline"
                  title={page.url}
                >
                  {page.title || pathLabel(page.url)}
                </a>
                {page.title && <SourceAddress url={page.url} className="self-start max-w-full" />}
              </div>
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">{page.label ?? '—'}</TableCell>
            <TableCell>
              <PlatformsCell models={page.models} />
            </TableCell>
            <TableCell className="text-end text-xs tabular-nums">
              {formatNumber(page.citations)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function CommunitiesTable({
  communities,
  unknown,
  read,
  onRetry,
  trends,
  top,
  names,
  brandName,
  onSeeAll,
}: {
  communities: RedditCommunityRow[];
  unknown: RedditCommunityRow | null;
  read: Read<CitationRedditCommunity[] | null> | undefined;
  onRetry: () => void;
  trends: Record<string, CitationSocialTrend> | null;
  top: string[];
  names: Map<string, string>;
  brandName: string;
  onSeeAll: () => void;
}) {
  const t = useTranslations('citations.page.social');
  const [openName, setOpenName] = useState<string | null>(null);
  const pager = usePagination(communities.length, communities.length, POSTS_PAGE);
  const shares = useMemo(() => {
    const map = new Map<string, CitationSocialShare>();
    if (read?.state === 'done' && read.value) {
      for (const row of read.value) map.set(row.name, row);
    }
    return map;
  }, [read]);

  const row = (community: RedditCommunityRow, isUnknown: boolean) => {
    const key = isUnknown ? '' : community.name;
    const open = openName === key;
    const Chevron = open ? ChevronDown : ChevronRight;
    const label = isUnknown ? t('unknownCommunity') : `r/${community.name}`;
    return (
      <Fragment key={`c:${key}`}>
        <TableRow data-reddit-community={key}>
          <TableCell>
            <div className="flex flex-col">
              <span className={cn('text-sm', isUnknown ? 'text-muted-foreground' : 'font-medium')}>
                {label}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {isUnknown
                  ? t('unknownCommunityHint')
                  : t('threadsCount', { count: community.posts.length })}
              </span>
            </div>
          </TableCell>
          <TableCell className="text-end text-xs tabular-nums">
            {formatNumber(community.citations)}
          </TableCell>
          <TableCell className="text-end text-xs tabular-nums">
            {formatNumber(community.answers)}
          </TableCell>
          <TableCell>
            {isUnknown ? (
              <span className="text-xs text-muted-foreground">—</span>
            ) : (
              <TrendCell trend={trends?.[community.name]} />
            )}
          </TableCell>
          <TableCell>
            {read?.state === 'loading' && !isUnknown ? (
              <Loader2
                className="h-3.5 w-3.5 animate-spin text-muted-foreground"
                aria-label={t('sharesLoading')}
              />
            ) : (
              <ShareCell
                share={isUnknown ? null : shares.get(community.name)}
                top={top}
                names={names}
                brandName={brandName}
              />
            )}
          </TableCell>
          <TableCell className="text-end" data-card-image="skip">
            {community.posts.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                aria-expanded={open}
                aria-label={
                  open ? t('hideThreadsOf', { name: label }) : t('showThreadsOf', { name: label })
                }
                onClick={() => setOpenName(open ? null : key)}
              >
                <Chevron className="h-3.5 w-3.5" aria-hidden />
                {open ? t('hide') : t('threads')}
              </Button>
            )}
          </TableCell>
        </TableRow>
        {open && (
          <TableRow className="bg-muted/30 hover:bg-muted/30">
            <TableCell colSpan={6}>
              <p className="pb-1.5 text-[11px] font-medium text-muted-foreground">
                {isUnknown ? t('topThreadsUnknown') : t('topThreads', { name: community.name })}
              </p>
              <ul className="flex flex-col gap-1">
                {community.posts.slice(0, COMMUNITY_THREADS).map((post) => (
                  <li key={post.key} className="flex items-baseline justify-between gap-3 text-xs">
                    <a
                      href={post.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="min-w-0 truncate hover:underline"
                      title={post.url}
                    >
                      {post.title || pathLabel(post.url)}
                    </a>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {t('citationsCount', { count: post.citations })}
                    </span>
                  </li>
                ))}
              </ul>
              {community.posts.length > COMMUNITY_THREADS && (
                <button
                  type="button"
                  onClick={onSeeAll}
                  className="pt-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                >
                  {t('moreThreads', { count: community.posts.length - COMMUNITY_THREADS })}
                </button>
              )}
            </TableCell>
          </TableRow>
        )}
      </Fragment>
    );
  };

  if (communities.length === 0 && !unknown) return <Empty title={t('communitiesEmpty')} />;
  return (
    <div className="space-y-2">
      {read?.state === 'failed' && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {t('sharesFailed')}
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>
            {t('retry')}
          </Button>
        </div>
      )}
      <ShareLegend
        label={t('shareLegendCommunity')}
        top={top}
        names={names}
        brandName={brandName}
      />
      <Table scrollHint>
        <TableHeader>
          <TableRow>
            <TableHead className="text-xs">{t('columns.community')}</TableHead>
            <TableHead className="text-end text-xs">{t('columns.citations')}</TableHead>
            <TableHead className="text-end text-xs">{t('columns.answers')}</TableHead>
            <TableHead className="text-xs">{t('columns.trend')}</TableHead>
            <TableHead className="text-xs">{t('columns.share')}</TableHead>
            <TableHead
              className="w-[96px]"
              data-card-image="skip"
              aria-label={t('columns.threads')}
            />
          </TableRow>
        </TableHeader>
        <TableBody>
          {communities.slice(pager.start, pager.end).map((c) => row(c, false))}
          {unknown && pager.page === pager.totalPages - 1 && row(unknown, true)}
        </TableBody>
      </Table>
      <TablePager
        page={pager.page}
        totalPages={pager.totalPages}
        total={communities.length}
        start={pager.start}
        end={pager.end}
        onPage={pager.setPage}
      />
    </div>
  );
}

/**
 * Citations › Social (#3647): the social and community channels AI answers
 * cite, side by side (citations, answers, 30-day trend, share vs
 * competitors), and per channel its most cited posts with the prompts and
 * platforms citing them; Reddit by community too. Read only from the
 * citations already stored: the channels' figures from the overview's
 * domain rows, the rest from the page's Social read, a post's prompts and
 * Reddit's community shares when opened.
 */
export function SocialTab({
  brandId,
  filters,
  loading,
  social,
  failed,
  onRetry,
  channels,
  totalCitations,
  state,
  onState,
  onOpenYoutube,
  brandName,
  brandNames,
}: {
  brandId: string;
  /** The tab's filters, for the reads made when a row or view opens. */
  filters: CitationsFilters;
  loading: boolean;
  social: CitationSocial | null;
  failed: boolean;
  onRetry: () => void;
  /** Every cited channel's figures, most cited first. */
  channels: SocialChannelSummary[];
  /** All citations of the range, for the channels' share. */
  totalCitations: number;
  state: SocialViewState;
  onState: (state: SocialViewState) => void;
  onOpenYoutube: () => void;
  brandName: string;
  /** The brand's name and aliases, for "Named in title". */
  brandNames: string[];
}) {
  const t = useTranslations('citations.page.social');
  const tPage = useTranslations('citations.page');
  const tReadError = useTranslations('brandVisibility.readError');
  const tLoading = useTranslations('brandVisibility');
  const filtersKey = JSON.stringify([brandId, filters]);

  const label = (id: SocialChannelId) =>
    id === OTHER_CHANNEL ? t('otherCommunities') : (channelName(id) ?? id);
  const names = useMemo(
    () => new Map((social?.competitors ?? []).map((c) => [c.id, c.name])),
    [social?.competitors],
  );
  // The competitors named most across the channels lead the share bars.
  const top = useMemo(() => {
    const totals = new Map<string, number>();
    for (const share of Object.values(social?.shares ?? {})) {
      for (const [id, n] of Object.entries(share.competitors))
        totals.set(id, (totals.get(id) ?? 0) + n);
    }
    return [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, SHARE_COMPETITORS)
      .map(([id]) => id);
  }, [social?.shares]);

  // Reddit's community shares: read once Communities first opens, again for new filters.
  const redditDomains = channels.find((c) => c.id === 'reddit')?.domains ?? [];
  const communitiesKey = JSON.stringify([filtersKey, redditDomains]);
  const [communityRead, setCommunityRead] = useState<{
    key: string;
    read: Read<CitationRedditCommunity[] | null>;
  } | null>(null);
  const readCommunities = () => {
    const key = communitiesKey;
    setCommunityRead({ key, read: { state: 'loading' } });
    getCitationRedditCommunities(brandId, filters, redditDomains)
      .then((value) => setCommunityRead({ key, read: { state: 'done', value } }))
      .catch(() => setCommunityRead({ key, read: { state: 'failed' } }));
  };
  const communitiesOpen =
    state.view === 'posts' && state.channel === 'reddit' && state.postView === 'communities';
  const currentCommunityRead =
    communityRead?.key === communitiesKey ? communityRead.read : undefined;
  const needsCommunities =
    communitiesOpen && Boolean(social) && !currentCommunityRead && redditDomains.length > 0;
  useEffect(() => {
    if (needsCommunities) readCommunities();
    // readCommunities reads the current key; the flag says when it's missing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsCommunities]);

  const reddit = useMemo(
    () => (social ? groupRedditCommunities(social.posts, social.pages) : null),
    [social],
  );

  if (failed) {
    return (
      <ReadError
        compact
        className="border-0 shadow-none"
        title={tReadError('social')}
        onRetry={onRetry}
      />
    );
  }
  if (loading || !social) {
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }

  const cited = channels.filter((c) => c.citations > 0);
  const socialCitations = cited.reduce((sum, c) => sum + c.citations, 0);
  const notCited = SOCIAL_CHANNELS.filter((c) => !cited.some((x) => x.id === c.id));
  const channel = cited.some((c) => c.id === state.channel)
    ? state.channel
    : (cited[0]?.id ?? 'reddit');
  const postView =
    channel === 'reddit' || state.postView !== 'communities' ? state.postView : 'posts';
  const posts = social.posts.filter((p) => p.channel === channel);
  const pages = social.pages.filter((p) => p.channel === channel);
  const go = (patch: Partial<SocialViewState>) => onState({ ...state, ...patch });

  const viewToggle = (
    <Segmented<SocialView>
      label={tPage('tabSocial')}
      value={state.view}
      onChange={(view) => go({ view })}
      options={[
        { value: 'channels', label: t('channels') },
        { value: 'posts', label: t('posts') },
      ]}
    />
  );

  if (cited.length === 0) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {viewToggle}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t('summaryNone')}
            <InfoTip label={tPage('howItWorks')} text={t('method')} />
          </p>
        </div>
        <Empty title={t('empty')} body={t('emptyBody')} />
      </div>
    );
  }

  const countsLine = (c: SocialChannelSummary) => {
    const p = social.posts.filter((x) => x.channel === c.id);
    const pg = social.pages.filter((x) => x.channel === c.id).length;
    const short = p.filter((x) => x.isShort).length;
    const parts = [t('postsCount', { count: p.length - short })];
    if (c.id === 'reddit' && reddit)
      parts.push(t('communitiesCount', { count: reddit.communities.length }));
    if (pg > 0 && c.id !== 'reddit') parts.push(t('pagesCount', { count: pg }));
    if (short > 0) parts.push(t('shortLinksCount', { count: short }));
    return parts.join(' · ');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {viewToggle}
          {state.view === 'posts' && (
            <>
              <Select
                value={channel}
                items={cited.map((c) => ({ value: c.id, label: label(c.id) }))}
                onValueChange={(value) => go({ channel: value as SocialChannelId })}
              >
                <SelectTrigger className="h-8 w-auto gap-2 text-xs" aria-label={t('channelPicker')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {cited.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      {label(c.id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Segmented<SocialPostView>
                label={label(channel)}
                value={postView}
                onChange={(value) => go({ postView: value })}
                options={[
                  { value: 'posts', label: t('posts') },
                  ...(channel === 'reddit'
                    ? [{ value: 'communities' as const, label: t('communities') }]
                    : []),
                  { value: 'pages', label: t('pages') },
                ]}
              />
            </>
          )}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {state.view === 'channels'
            ? t('summary', {
                citations: socialCitations,
                channels: cited.length,
                pct: pct(socialCitations, totalCitations),
              })
            : t('summaryChannel', {
                posts: posts.length,
                citations: cited.find((c) => c.id === channel)?.citations ?? 0,
              })}
          <InfoTip label={tPage('howItWorks')} text={t('method')} />
        </p>
      </div>

      {state.view === 'channels' ? (
        <>
          <ShareLegend label={t('shareLegend')} top={top} names={names} brandName={brandName} />
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">{t('columns.channel')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.citations')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.answers')}</TableHead>
                <TableHead className="text-xs">{t('columns.trend')}</TableHead>
                <TableHead className="text-xs">
                  <span className="inline-flex items-center gap-1">
                    {t('columns.share')}
                    <InfoTip label={tPage('howItWorks')} text={t('shareMethod')} />
                  </span>
                </TableHead>
                <TableHead
                  className="w-[100px]"
                  data-card-image="skip"
                  aria-label={t('columns.open')}
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {cited.map((c) => (
                <TableRow key={c.id} data-social-channel={c.id}>
                  <TableCell>
                    <div className="flex items-start gap-2">
                      <ChannelIcon id={c.id} />
                      <div className="flex min-w-0 flex-col">
                        <span className="text-sm font-medium">{label(c.id)}</span>
                        <span className="max-w-[220px] truncate text-[11px] text-muted-foreground">
                          {c.id === OTHER_CHANNEL
                            ? c.domains.slice(0, 3).join(', ')
                            : c.id === 'youtube'
                              ? c.domains.join(', ')
                              : countsLine(c)}
                        </span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-end text-xs tabular-nums">
                    {formatNumber(c.citations)}
                  </TableCell>
                  <TableCell className="text-end text-xs tabular-nums">
                    {formatNumber(c.answers)}
                  </TableCell>
                  <TableCell>
                    <TrendCell
                      trend={
                        social.trends
                          ? (social.trends[c.id] ?? { days: [], last: 0, previous: 0 })
                          : null
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <ShareCell
                      share={social.shares?.[c.id]}
                      top={top}
                      names={names}
                      brandName={brandName}
                    />
                  </TableCell>
                  <TableCell className="text-end" data-card-image="skip">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1 px-2 text-xs"
                      aria-label={t('openChannel', { name: label(c.id) })}
                      onClick={() =>
                        c.id === 'youtube'
                          ? onOpenYoutube()
                          : onState({ view: 'posts', channel: c.id, postView: 'posts' })
                      }
                    >
                      {c.id === 'youtube' ? t('openYoutube') : t('open')}
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {notCited.length > 0 && (
            <p className="flex flex-wrap items-center gap-1.5 border-t pt-2 text-xs text-muted-foreground">
              {t('notCited', { channels: notCited.map((c) => c.name).join(', ') })}
            </p>
          )}
        </>
      ) : postView === 'communities' && reddit ? (
        <CommunitiesTable
          communities={reddit.communities}
          unknown={reddit.unknown}
          read={currentCommunityRead}
          onRetry={readCommunities}
          trends={social.communityTrends}
          top={top}
          names={names}
          brandName={brandName}
          onSeeAll={() => go({ postView: 'posts' })}
        />
      ) : postView === 'pages' ? (
        pages.length === 0 ? (
          <Empty title={t('pagesEmpty', { channel: label(channel) })} />
        ) : (
          <PagesTable pages={pages} />
        )
      ) : posts.length === 0 ? (
        <Empty title={t('channelEmpty', { channel: label(channel) })} body={t('emptyBody')} />
      ) : (
        <PostsTable
          posts={posts}
          brandId={brandId}
          filters={filters}
          brandNames={brandNames}
          resetKey={`${filtersKey}:${channel}`}
        />
      )}
    </div>
  );
}
