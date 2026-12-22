'use client';

import { Fragment, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, ExternalLink, Loader2, PlaySquare } from 'lucide-react';
import type {
  CitationsFilters,
  CitationYoutube,
  CitationYoutubePrompt,
} from '@/lib/actions/citations';
import type { YoutubePage, YoutubeVideo } from '@/lib/citations/youtube';
import { getCitationYoutubePrompts } from '@/lib/visibility-reads';
import { PlatformsCell } from '@/components/citations/source-cells';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

export type YoutubeView = 'videos' | 'pages';

/** One video's prompts, as read when its row is opened. */
type PromptsRead =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'done'; prompts: CitationYoutubePrompt[] };

/** A page's label without a title: its path. */
function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    const path = `${u.pathname}${u.search}`;
    return path && path !== '/' ? path : u.host;
  } catch {
    return url;
  }
}

function VideoPrompts({ read, onRetry }: { read: PromptsRead | undefined; onRetry: () => void }) {
  const t = useTranslations('citations.page.youtube');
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
  if (read.prompts.length === 0) {
    return <p className="py-2 text-xs text-muted-foreground">{t('promptsEmpty')}</p>;
  }
  return (
    <div className="py-1">
      <p className="pb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {t('topPrompts')}
      </p>
      <ul className="flex flex-col gap-1">
        {read.prompts.map((prompt) => (
          <li key={prompt.promptId} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="min-w-0 truncate" title={prompt.promptText}>
              {prompt.promptText}
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {t('answers', { count: prompt.answers })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VideoRow({
  video,
  rank,
  open,
  onToggle,
  read,
  onRetry,
}: {
  video: YoutubeVideo;
  rank: number;
  open: boolean;
  onToggle: () => void;
  read: PromptsRead | undefined;
  onRetry: () => void;
}) {
  const t = useTranslations('citations.page.youtube');
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <Fragment>
      <TableRow data-youtube-video={video.videoId}>
        <TableCell className="text-xs text-muted-foreground tabular-nums">{rank}</TableCell>
        <TableCell>
          <div className="flex min-w-0 items-start gap-2">
            <PlaySquare className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="flex min-w-0 max-w-[420px] flex-col">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm font-medium" title={video.title || video.url}>
                  {video.title || t('untitled', { id: video.videoId })}
                </span>
                <a
                  href={video.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={t('openVideo')}
                  title={t('openVideo')}
                >
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                <span className="font-mono">{video.videoId}</span>
                {video.isShort && (
                  <Badge variant="outline" className="text-[10px]">
                    {t('short')}
                  </Badge>
                )}
                {video.urls.length > 1 && (
                  <span title={video.urls.join('\n')}>
                    {t('addresses', { count: video.urls.length })}
                  </span>
                )}
              </div>
            </div>
          </div>
        </TableCell>
        <TableCell>
          <PlatformsCell models={video.models} />
        </TableCell>
        <TableCell className="text-end text-xs tabular-nums">
          {formatNumber(video.citations)}
        </TableCell>
        <TableCell className="text-end text-xs tabular-nums">
          {formatNumber(video.answers)}
        </TableCell>
        <TableCell className="text-end">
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
            <VideoPrompts read={read} onRetry={onRetry} />
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}

function PagesTable({ pages }: { pages: YoutubePage[] }) {
  const t = useTranslations('citations.page.youtube');
  return (
    <Table scrollHint>
      <TableHeader>
        <TableRow>
          <TableHead className="text-xs">{t('columns.page')}</TableHead>
          <TableHead className="text-xs">{t('columns.channel')}</TableHead>
          <TableHead className="text-xs">{t('columns.platforms')}</TableHead>
          <TableHead className="text-end text-xs">{t('columns.citations')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pages.map((page) => (
          <TableRow key={page.url}>
            <TableCell>
              <a
                href={page.url}
                target="_blank"
                rel="noreferrer noopener"
                className="block max-w-[420px] truncate text-sm hover:underline"
                title={page.url}
              >
                {page.title || pageLabel(page.url)}
              </a>
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">{page.channel ?? '—'}</TableCell>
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

/**
 * Citations › YouTube (#3535): the YouTube videos AI answers cite, folded
 * from every address of a video to its id, with the platforms citing it,
 * its citations and answers, and, when its row is opened, the prompts it is
 * cited on most. Channel, playlist and other pages without a video are a
 * second view. Read only from the citations already stored; the page owns
 * the list's read, this tab the prompts'.
 */
export function YoutubeTab({
  brandId,
  filters,
  loading,
  youtube,
  failed,
  onRetry,
  view,
  onViewChange,
  page,
  totalPages,
  start,
  end,
  onPage,
}: {
  brandId: string;
  /** The tab's filters, for each video's prompts. */
  filters: CitationsFilters;
  loading: boolean;
  youtube: CitationYoutube | null;
  failed: boolean;
  onRetry: () => void;
  view: YoutubeView;
  onViewChange: (view: YoutubeView) => void;
  page: number;
  totalPages: number;
  start: number;
  end: number;
  onPage: (page: number) => void;
}) {
  const t = useTranslations('citations.page.youtube');
  const tPage = useTranslations('citations.page');
  const tReadError = useTranslations('brandVisibility.readError');

  // Open rows and their prompts, for these filters; new filters start over.
  const filtersKey = JSON.stringify([brandId, filters]);
  const [openFor, setOpenFor] = useState<{ key: string; ids: Set<string> }>({
    key: filtersKey,
    ids: new Set(),
  });
  const [prompts, setPrompts] = useState<{ key: string; reads: Record<string, PromptsRead> }>({
    key: filtersKey,
    reads: {},
  });
  const openIds = openFor.key === filtersKey ? openFor.ids : new Set<string>();
  const reads = prompts.key === filtersKey ? prompts.reads : {};

  // A video's prompts, read when its row is first opened (or on Retry), and
  // kept under the filters they were read with.
  const readPrompts = (id: string) => {
    const key = filtersKey;
    const setRead = (read: PromptsRead) =>
      setPrompts((prev) => ({
        key,
        reads: { ...(prev.key === key ? prev.reads : {}), [id]: read },
      }));
    setRead({ state: 'loading' });
    getCitationYoutubePrompts(brandId, id, filters)
      .then((list) => setRead({ state: 'done', prompts: list }))
      .catch(() => setRead({ state: 'failed' }));
  };

  const toggle = (id: string) => {
    const opening = !openIds.has(id);
    setOpenFor((prev) => {
      const ids = new Set(prev.key === filtersKey ? prev.ids : []);
      if (ids.has(id)) ids.delete(id);
      else ids.add(id);
      return { key: filtersKey, ids };
    });
    if (opening && !reads[id]) readPrompts(id);
  };

  if (failed) {
    return (
      <ReadError
        compact
        className="border-0 shadow-none"
        title={tReadError('youtube')}
        onRetry={onRetry}
      />
    );
  }
  if (loading || !youtube) {
    return (
      <div className="flex items-center justify-center py-16" role="status">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  const { videos, pages } = youtube;
  const viewButton = (value: YoutubeView, label: string) => (
    <button
      type="button"
      onClick={() => onViewChange(value)}
      aria-pressed={view === value}
      className={cn(
        'rounded px-2.5 py-1 transition-colors',
        view === value
          ? 'bg-muted font-medium text-foreground'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border p-0.5 text-xs">
          {viewButton('videos', t('videos'))}
          {viewButton('pages', t('pages'))}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {t('summary', { videos: videos.length, pages: pages.length })}
          <InfoTip label={tPage('howItWorks')} text={t('method')} />
        </p>
      </div>

      {view === 'videos' && videos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <PlaySquare className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
          <p className="text-sm font-medium">{t('empty')}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t('emptyBody')}</p>
        </div>
      ) : view === 'videos' ? (
        <>
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[56px] text-xs">{t('columns.rank')}</TableHead>
                <TableHead className="text-xs">{t('columns.video')}</TableHead>
                <TableHead className="text-xs">{t('columns.platforms')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.citations')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.answers')}</TableHead>
                <TableHead className="w-[96px] text-end text-xs">{t('columns.prompts')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {videos.slice(start, end).map((video, i) => (
                <VideoRow
                  key={video.videoId}
                  video={video}
                  rank={start + i + 1}
                  open={openIds.has(video.videoId)}
                  onToggle={() => toggle(video.videoId)}
                  read={reads[video.videoId]}
                  onRetry={() => readPrompts(video.videoId)}
                />
              ))}
            </TableBody>
          </Table>
          <TablePager
            page={page}
            totalPages={totalPages}
            total={videos.length}
            start={start}
            end={end}
            onPage={onPage}
          />
        </>
      ) : pages.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <PlaySquare className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
          <p className="text-sm font-medium">{t('pagesEmpty')}</p>
        </div>
      ) : (
        <PagesTable pages={pages} />
      )}
    </div>
  );
}
