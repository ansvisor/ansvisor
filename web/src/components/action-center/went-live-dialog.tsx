'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MAX_BACKDATE_DAYS, VERDICT_TARGET_PROMPTS, localDay } from '@/lib/action-center/went-live';
import {
  markActionLive,
  type LiveChangeType,
  type MarkLiveResult,
} from '@/lib/actions/action-center';

const CHANGE_TYPES: LiveChangeType[] = ['content', 'technical', 'outreach'];

export interface WentLiveInput {
  day: string;
  changeType: LiveChangeType;
  url: string | null;
}

/**
 * "When did the change go live?" (Proof Engine PR 2), asked as an action is
 * completed: the day (today or up to 30 days back), the kind of change and,
 * if the person wants, the page. Start measuring completes the action and
 * marks its change live; "I made no change" only completes it; closing the
 * dialog does neither. The ledger measures from tracking data already
 * collected, so it costs nothing.
 */
export function WentLiveDialog({
  open,
  onOpenChange,
  defaults,
  busy = false,
  onSkip,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaults: { changeType: LiveChangeType; url: string; targetPrompts: number | null };
  busy?: boolean;
  onSkip: () => void;
  onStart: (input: WentLiveInput) => void;
}) {
  const t = useTranslations('actionCenter.wentLive');
  const [day, setDay] = useState(() => localDay(new Date()));
  const [changeType, setChangeType] = useState<LiveChangeType>(defaults.changeType);
  const [url, setUrl] = useState(defaults.url);

  // Each opening starts from today and the action's own defaults, set as it
  // opens (React's "adjust state when a prop changes"), not in an effect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDay(localDay(new Date()));
      setChangeType(defaults.changeType);
      setUrl(defaults.url);
    }
  }

  const trimmed = url.trim();
  const badUrl = trimmed !== '' && !/^https?:\/\/\S+$/i.test(trimmed);
  const prompts = defaults.targetPrompts;

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" data-dialog="went-live">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="went-live-day" className="mb-1.5 block text-xs font-medium">
                {t('day')}
              </label>
              <DatePicker
                id="went-live-day"
                value={day}
                onChange={(next) => next && setDay(next)}
                min={localDay(new Date(), MAX_BACKDATE_DAYS)}
                max={localDay(new Date())}
                disabled={busy}
                data-action="actionCenter.wentLive.day"
              />
            </div>
            <div>
              <label htmlFor="went-live-kind" className="mb-1.5 block text-xs font-medium">
                {t('kind')}
              </label>
              <Select
                value={changeType}
                onValueChange={(value: string | null) =>
                  value && setChangeType(value as LiveChangeType)
                }
                items={CHANGE_TYPES.map((type) => ({ value: type, label: t(`kinds.${type}`) }))}
                disabled={busy}
              >
                <SelectTrigger id="went-live-kind" size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANGE_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`kinds.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label htmlFor="went-live-url" className="mb-1.5 block text-xs font-medium">
              {t('page')}
            </label>
            <Input
              id="went-live-url"
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              aria-invalid={badUrl || undefined}
              aria-describedby={badUrl ? 'went-live-url-error' : undefined}
              disabled={busy}
              className="h-8 text-sm"
            />
            {badUrl && (
              <p id="went-live-url-error" className="mt-1 text-xs text-destructive">
                {t('badUrl')}
              </p>
            )}
          </div>
          {prompts !== null && (
            <p
              className={
                prompts < VERDICT_TARGET_PROMPTS
                  ? 'rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground'
              }
              data-went-live-prompts={prompts}
            >
              {prompts < VERDICT_TARGET_PROMPTS
                ? t('fewPrompts', { count: prompts, needed: VERDICT_TARGET_PROMPTS })
                : t('prompts', { count: prompts })}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onSkip}
            data-action="actionCenter.wentLive.skip"
          >
            {t('skip')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || badUrl}
            onClick={() => onStart({ day, changeType, url: trimmed === '' ? null : trimmed })}
            data-action="actionCenter.wentLive.start"
          >
            {t('start')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Marks an action's change live and says how it went: measuring started,
 * started with too few prompts for a verdict, measured already since a day,
 * or why it didn't go through. True once the change is measured (new or
 * already), so the caller completes the action; false leaves it as it was.
 */
export function useMarkLive(brandId: string) {
  const t = useTranslations('actionCenter.wentLive');
  const serverError = useServerErrorText();
  return async (actionId: string, input: WentLiveInput): Promise<boolean> => {
    let result: MarkLiveResult;
    try {
      result = await markActionLive(brandId, actionId, input);
    } catch (err) {
      toast.error(serverError(err, t('failure.failed')));
      return false;
    }
    if (!result.ok) {
      toast.error(t(`failure.${result.failure}`, { days: MAX_BACKDATE_DAYS }));
      return false;
    }
    if (!result.created) {
      toast.info(t('already', { date: new Date(result.shippedAt) }));
    } else if (result.targetPrompts < VERDICT_TARGET_PROMPTS) {
      toast.warning(
        t('startedFew', { count: result.targetPrompts, needed: VERDICT_TARGET_PROMPTS }),
      );
    } else {
      toast.success(t('started'));
    }
    return true;
  };
}
