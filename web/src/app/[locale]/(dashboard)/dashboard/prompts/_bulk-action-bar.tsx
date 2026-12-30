'use client';

import {
  ChevronDown,
  Lightbulb,
  Repeat,
  Loader2,
  MapPin,
  Pause,
  Play,
  Radar,
  Layers,
  FolderInput,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ResumeQuota } from './_resume-quota';

/**
 * The prompts table's bulk action bar (PROMPT-006): shown while rows are
 * selected, with the row menu's own actions for all of them at once. Pause
 * and Resume each show only when some selected prompt can take them;
 * Locations adds locations to them or stops some (PROMPT-015). Track now
 * shows when some selected prompts have no answers yet, and starts tracking
 * those now. Resume says beforehand how many of the plan's prompt locations
 * it uses, and waits for room when they don't all fit (UX-04). While a bulk
 * delete runs, a few prompts per call, it shows how
 * far it has got, even with nothing selected.
 */
export function BulkActionBar({
  count,
  activeCount,
  busy,
  suggesting,
  suggestBlockedReason,
  deleting,
  trackNowCount = 0,
  trackNowBusy = false,
  onTrackNow,
  onPause,
  onResume,
  resumeQuota = null,
  resumeUpgrade,
  onSuggestContent,
  onFrequency,
  onAddLocations,
  onRemoveLocations,
  onTopic,
  onAddTags,
  onRemoveTags,
  onAddPlatforms,
  onRemovePlatforms,
  onReplace,
  onDelete,
  onClear,
}: {
  count: number;
  /** How many of the selected prompts are being tracked now. */
  activeCount: number;
  /** A pause, resume or suggestion run is going; the actions wait for it. */
  busy: boolean;
  suggesting: boolean;
  /** Why Suggest content can't take this selection now; null when it can. */
  suggestBlockedReason: string | null;
  /** How far the delete that is running has got; null when none is. */
  deleting: { done: number; total: number } | null;
  /** How many selected prompts have no answers yet: Track now starts them. */
  trackNowCount?: number;
  /** A Track now run is starting. */
  trackNowBusy?: boolean;
  /** Undefined for those who can't track. */
  onTrackNow?: () => void;
  onPause: () => void;
  onResume: () => void;
  /** What Resume takes from the plan's prompt locations; null says nothing. */
  resumeQuota?: ResumeQuota | null;
  /** The way to more prompt locations, shown when Resume doesn't fit. */
  resumeUpgrade?: ReactNode;
  onSuggestContent: () => void;
  /** Open the locations dialog on the selection, to add or to stop some. */
  /** Frequency (00638, 00659); absent where the workspace may only run prompts daily, once. */
  onFrequency?: () => void;
  onAddLocations: () => void;
  onRemoveLocations: () => void;
  /** Open the topic dialog on the selection. */
  onTopic?: () => void;
  /** Open the tags dialog on the selection, to add or to remove some. */
  onAddTags: () => void;
  onRemoveTags: () => void;
  /** Open the platforms dialog on the selection (00564); undefined hides it. */
  onAddPlatforms?: () => void;
  onRemovePlatforms?: () => void;
  onReplace?: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('prompts.bulkDelete');
  const tLocations = useTranslations('prompts.addLocations');
  const tTopic = useTranslations('prompts.bulkTopic');
  const tTags = useTranslations('prompts.bulkTags');
  const tPlatforms = useTranslations('prompts.bulkPlatforms');
  const tTrack = useTranslations('prompts.trackNow');
  const tResume = useTranslations('prompts.bulkResume');
  const tBar = useTranslations('prompts.bulkBar');
  const tPrompts = useTranslations('prompts');
  const tCommon = useTranslations('common');
  const pausedCount = count - activeCount;
  const progress = deleting && (
    <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Loader2 className="h-3 w-3 animate-spin" />
      {t('progress', deleting)}
    </span>
  );
  // Nothing selected: only the delete's progress, at the bar's usual height.
  if (count === 0) {
    return <div className="flex h-11 items-center border-b bg-muted/50 px-4">{progress}</div>;
  }
  return (
    <div
      role="toolbar"
      aria-label={tBar('label')}
      className="flex flex-wrap items-center gap-2 border-b bg-muted/50 px-4 py-2"
    >
      <span className="text-xs font-medium">
        {tPrompts('suggestions.selectedCount', { count })}
      </span>
      {progress}
      <div className="ms-auto flex flex-wrap items-center justify-end gap-1">
        {/* The bar's main action, dark like Add prompt: asking now is what selecting new prompts is for. */}
        {onTrackNow && trackNowCount > 0 && (
          <Button
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={onTrackNow}
            disabled={busy || trackNowBusy}
            title={tTrack('bulkTitle', { count: trackNowCount })}
          >
            {trackNowBusy ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Radar className="h-3 w-3" />
            )}
            {trackNowCount < count ? tTrack('bulkSome', { count: trackNowCount }) : tTrack('track')}
          </Button>
        )}
        {activeCount > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={onPause}
            disabled={busy}
          >
            <Pause className="h-3 w-3" />
            {pausedCount > 0 ? tBar('pauseCount', { count: activeCount }) : tBar('pause')}
          </Button>
        )}
        {pausedCount > 0 && resumeQuota && (
          <span
            data-resume-quota
            className={
              resumeQuota.fits
                ? 'px-1 text-[11px] text-muted-foreground'
                : 'px-1 text-[11px] text-amber-700 dark:text-amber-400'
            }
          >
            {resumeQuota.fits
              ? tResume('uses', { count: resumeQuota.adding, left: resumeQuota.left })
              : tResume('over', { count: resumeQuota.adding, left: resumeQuota.left })}
          </span>
        )}
        {pausedCount > 0 && resumeQuota && !resumeQuota.fits && resumeUpgrade}
        {pausedCount > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={onResume}
            data-guide="resume-prompts"
            disabled={busy || (resumeQuota !== null && !resumeQuota.fits)}
          >
            <Play className="h-3 w-3" />
            {activeCount > 0 ? tBar('resumeCount', { count: pausedCount }) : tBar('resume')}
          </Button>
        )}
        {/* Frequency (00638, 00659): only where the workspace may run prompts more than once a day or weekly. */}
        {onFrequency && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={onFrequency}
            disabled={busy}
          >
            <Repeat className="h-3 w-3" />
            {tPrompts('frequency.bulkButton')}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" />}
            disabled={busy}
          >
            <MapPin className="h-3 w-3" />
            {tLocations('bulkButton')}
            <ChevronDown className="h-3 w-3" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onAddLocations}>{tLocations('bulkAdd')}</DropdownMenuItem>
            <DropdownMenuItem onClick={onRemoveLocations}>
              {tLocations('bulkRemove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {onTopic && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={onTopic}
            disabled={busy}
          >
            <FolderInput className="h-3 w-3" />
            {tTopic('bulkButton')}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" />}
            disabled={busy}
          >
            <Tags className="h-3 w-3" />
            {tTags('bulkButton')}
            <ChevronDown className="h-3 w-3" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onAddTags}>{tTags('bulkAdd')}</DropdownMenuItem>
            <DropdownMenuItem onClick={onRemoveTags}>{tTags('bulkRemove')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {onAddPlatforms && onRemovePlatforms && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" />}
              disabled={busy}
            >
              <Layers className="h-3 w-3" />
              {tPlatforms('bulkButton')}
              <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={onAddPlatforms}>{tPlatforms('bulkAdd')}</DropdownMenuItem>
              <DropdownMenuItem onClick={onRemovePlatforms}>
                {tPlatforms('bulkRemove')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {suggestBlockedReason && !suggesting && (
          <span className="px-1 text-[11px] text-muted-foreground">{suggestBlockedReason}</span>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-xs"
          onClick={onSuggestContent}
          disabled={busy || suggestBlockedReason !== null}
        >
          {suggesting ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Lightbulb className="h-3 w-3" />
          )}
          {tPrompts('rowMenu.suggest')}
        </Button>
        {onReplace && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={busy}
            onClick={onReplace}
          >
            {tPrompts('findReplace.title')}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-xs text-red-600 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
          onClick={onDelete}
          disabled={busy}
        >
          <Trash2 className="h-3 w-3" />
          {tCommon('delete')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          onClick={onClear}
          aria-label={tBar('clear')}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
