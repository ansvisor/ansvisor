'use client';

import { Fragment, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  PlaySquare,
  Plus,
  X,
} from 'lucide-react';
import { SourceAddress } from '@/components/citations/source-address';
import type {
  CitationsFilters,
  CitationYoutube,
  CitationYoutubePrompt,
} from '@/lib/actions/citations';
import {
  YOUTUBE_CHANNELS_MAX,
  youtubeSideTotals,
  type OwnedYoutubePage,
  type OwnedYoutubeVideo,
  type YoutubeSide,
} from '@/lib/citations/youtube';
import type { YoutubeOwnState } from '@/lib/actions/youtube-own';
import {
  addYoutubeChannel,
  removeYoutubeChannel,
  setYoutubeVideoOwn,
} from '@/lib/actions/youtube-own';
import { getCitationYoutubePrompts } from '@/lib/visibility-reads';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { PlatformsCell } from '@/components/citations/source-cells';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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
import { GOLD_BUTTON, GOLD_SELECTED } from '@/components/ui/selected';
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

/** "Ours" on a video or page: marked by hand, or on the brand's channel. */
function OursBadge({ reason }: { reason: 'marked' | 'channel' }) {
  const t = useTranslations('citations.page.youtube');
  return (
    <Badge
      variant="outline"
      className="border-emerald-300 bg-emerald-50 text-[10px] text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
      title={reason === 'channel' ? t('oursByChannel') : t('oursByMark')}
    >
      {t('ours')}
    </Badge>
  );
}

function VideoRow({
  video,
  rank,
  open,
  onToggle,
  read,
  onRetry,
  canEdit,
  saving,
  onToggleOwn,
}: {
  video: OwnedYoutubeVideo;
  rank: number;
  open: boolean;
  onToggle: () => void;
  read: PromptsRead | undefined;
  onRetry: () => void;
  canEdit: boolean;
  saving: boolean;
  onToggleOwn: () => void;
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
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                {video.own && <OursBadge reason={video.own} />}
                <SourceAddress url={video.url} />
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
                {/* A video on our channel is ours by its address: no mark to take off. */}
                {canEdit && video.own !== 'channel' && (
                  <button
                    type="button"
                    onClick={onToggleOwn}
                    disabled={saving}
                    aria-pressed={video.own === 'marked'}
                    data-youtube-mark={video.videoId}
                    data-card-image="skip"
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium text-foreground disabled:opacity-50',
                      video.own ? 'text-muted-foreground hover:bg-muted' : GOLD_BUTTON,
                    )}
                  >
                    {saving ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                    ) : video.own ? null : (
                      <Plus className="h-3 w-3" aria-hidden />
                    )}
                    {video.own ? t('unmark') : t('markOurs')}
                  </button>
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
            <VideoPrompts read={read} onRetry={onRetry} />
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}

function PagesTable({ pages }: { pages: OwnedYoutubePage[] }) {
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
              <div className="flex max-w-[420px] flex-col">
                <a
                  href={page.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="truncate text-sm hover:underline"
                  title={page.url}
                >
                  {page.title || pageLabel(page.url)}
                </a>
                {page.title && <SourceAddress url={page.url} className="self-start max-w-full" />}
              </div>
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                {page.channel ?? '—'}
                {page.own && <OursBadge reason="channel" />}
              </span>
            </TableCell>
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
 * The brand's channel handles (00696): an Admin or a Manager adds or removes
 * them, up to YOUTUBE_CHANNELS_MAX; everyone else sees them. Their cited
 * pages and the videos whose address names one of them count as ours.
 */
function ChannelControl({
  brandId,
  own,
  onOwnChange,
}: {
  brandId: string;
  own: YoutubeOwnState;
  onOwnChange: (state: YoutubeOwnState) => void;
}) {
  const t = useTranslations('citations.page.youtube');
  const caughtError = useCaughtErrorText();
  const [draft, setDraft] = useState('');
  // The handle being added or removed ('' while adding a typed one).
  const [busy, setBusy] = useState<string | null>(null);
  const { handles } = own;
  const listed = handles.join(', ');

  if (!own.canEdit) {
    return handles.length ? (
      <span className="max-w-[260px] truncate text-xs text-muted-foreground" title={listed}>
        {t('channelsAre', { handles: listed })}
      </span>
    ) : null;
  }

  const add = async () => {
    setBusy('');
    try {
      const handle = await addYoutubeChannel({ brandId, handle: draft });
      onOwnChange({
        ...own,
        handles: handles.includes(handle) ? handles : [...handles, handle].sort(),
      });
      setDraft('');
      toast.success(t('channelSaved', { handle }));
    } catch (err) {
      toast.error(caughtError(err, t('channelFailed', { max: YOUTUBE_CHANNELS_MAX })));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (handle: string) => {
    setBusy(handle);
    try {
      await removeYoutubeChannel({ brandId, handle });
      onOwnChange({ ...own, handles: handles.filter((h) => h !== handle) });
      toast.success(t('channelCleared', { handle }));
    } catch (err) {
      toast.error(caughtError(err, t('channelRemoveFailed')));
    } finally {
      setBusy(null);
    }
  };

  const full = handles.length >= YOUTUBE_CHANNELS_MAX;
  return (
    <div className="flex min-w-0 items-center gap-2">
      {handles.length > 0 && (
        <span className="max-w-[220px] truncate text-xs text-muted-foreground" title={listed}>
          {t('channelsAre', { handles: listed })}
        </span>
      )}
      <Popover onOpenChange={(next) => next && setDraft('')}>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className={cn('h-8 shrink-0 gap-1.5 text-xs', GOLD_BUTTON)}
            />
          }
          data-action="citations.youtube.channels"
        >
          {handles.length ? t('editChannels') : t('addChannel')}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[300px] max-w-[calc(100vw-2rem)] space-y-3">
          <p className="text-sm font-medium">{t('channelLabel')}</p>
          {handles.length > 0 && (
            <ul className="flex flex-col gap-1" data-youtube-channels>
              {handles.map((handle) => (
                <li
                  key={handle}
                  className="flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-sm"
                >
                  <span className="min-w-0 truncate">{handle}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0"
                    disabled={busy !== null}
                    aria-label={t('removeChannel', { handle })}
                    title={t('removeChannel', { handle })}
                    onClick={() => void remove(handle)}
                  >
                    {busy === handle ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <X className="h-3.5 w-3.5" aria-hidden />
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <div className="flex gap-2">
              <Input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={t('channelPlaceholder')}
                aria-label={t('channelInput')}
                autoComplete="off"
                disabled={full}
                className="h-8 min-w-0 flex-1 text-sm"
              />
              <Button type="submit" size="sm" disabled={busy !== null || full || !draft.trim()}>
                {busy === '' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                {t('add')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {full ? t('channelsFull', { max: YOUTUBE_CHANNELS_MAX }) : t('channelHint')}
            </p>
          </form>
        </PopoverContent>
      </Popover>
    </div>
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
  videos,
  pages,
  allVideos,
  own,
  onOwnChange,
  side,
  onSideChange,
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
  /** The videos on screen: the side picked, each told as ours or not. */
  videos: OwnedYoutubeVideo[];
  /** The pages on screen, the same way. */
  pages: OwnedYoutubePage[];
  /** Every video, for the sides' totals. */
  allVideos: OwnedYoutubeVideo[];
  /** The brand's marks; null until read, or when the read failed. */
  own: YoutubeOwnState | null;
  onOwnChange: (state: YoutubeOwnState) => void;
  side: YoutubeSide;
  onSideChange: (side: YoutubeSide) => void;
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
  const tLoading = useTranslations('brandVisibility');
  const caughtError = useCaughtErrorText();
  // Videos whose mark is being saved.
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());

  const toggleOwn = async (video: OwnedYoutubeVideo) => {
    if (!own) return;
    const marking = video.own !== 'marked';
    setSavingIds((prev) => new Set(prev).add(video.videoId));
    try {
      await setYoutubeVideoOwn({ brandId, videoId: video.videoId, own: marking });
      const ids = own.videoIds.filter((id) => id !== video.videoId);
      onOwnChange({ ...own, videoIds: marking ? [...ids, video.videoId] : ids });
    } catch (err) {
      toast.error(caughtError(err, t('markFailed')));
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(video.videoId);
        return next;
      });
    }
  };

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
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }

  const segmentButton = (picked: boolean, onClick: () => void, label: string) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={picked}
      className={cn(
        'rounded px-2.5 py-1 transition-colors',
        picked ? GOLD_SELECTED : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </button>
  );
  const viewButton = (value: YoutubeView, label: string) =>
    segmentButton(view === value, () => onViewChange(value), label);
  const sideButton = (value: YoutubeSide, label: string) =>
    segmentButton(side === value, () => onSideChange(value), label);
  const totals = youtubeSideTotals(allVideos);
  const canEdit = !!own?.canEdit;
  const emptySide = side === 'ours' ? t('oursEmpty') : side === 'others' ? t('othersEmpty') : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex gap-0.5 rounded-md border p-0.5 text-xs"
            role="group"
            aria-label={tPage('tabYoutube')}
          >
            {viewButton('videos', t('videos'))}
            {viewButton('pages', t('pages'))}
          </div>
          <div
            className="inline-flex gap-0.5 rounded-md border p-0.5 text-xs"
            role="group"
            aria-label={t('sideLabel')}
          >
            {sideButton('all', t('sideAll'))}
            {sideButton('ours', t('sideOurs'))}
            {sideButton('others', t('sideOthers'))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t('summary', { videos: youtube.videos.length, pages: youtube.pages.length })}
            <InfoTip label={tPage('howItWorks')} text={t('method')} />
          </p>
          {own && <ChannelControl brandId={brandId} own={own} onOwnChange={onOwnChange} />}
        </div>
      </div>

      {youtube.videos.length > 0 && (
        <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2" data-youtube-sides>
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="font-medium">{t('oursTitle')}</p>
            <p className="text-muted-foreground">
              {t('sideTotals', {
                videos: totals.ours.videos,
                citations: totals.ours.citations,
              })}
            </p>
          </div>
          <div className="rounded-md border bg-card px-3 py-2">
            <p className="font-medium">{t('othersTitle')}</p>
            <p className="text-muted-foreground">
              {t('sideTotals', {
                videos: totals.others.videos,
                citations: totals.others.citations,
              })}
            </p>
          </div>
        </div>
      )}

      {view === 'videos' && videos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <PlaySquare className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
          <p className="text-sm font-medium">
            {youtube.videos.length > 0 && emptySide ? emptySide : t('empty')}
          </p>
          {youtube.videos.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">{t('emptyBody')}</p>
          ) : side === 'ours' ? (
            <p className="mt-1 text-xs text-muted-foreground">{t('oursEmptyBody')}</p>
          ) : null}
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
                <TableHead className="w-[96px] text-end text-xs" data-card-image="skip">
                  {t('columns.prompts')}
                </TableHead>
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
                  canEdit={canEdit}
                  saving={savingIds.has(video.videoId)}
                  onToggleOwn={() => void toggleOwn(video)}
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
          <p className="text-sm font-medium">
            {youtube.pages.length > 0 && emptySide ? emptySide : t('pagesEmpty')}
          </p>
        </div>
      ) : (
        <PagesTable pages={pages} />
      )}
    </div>
  );
}
