'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { TrialPlansDialog } from '@/components/billing/trial-plans-dialog';
import { InfoTip } from '@/components/settings/info-tip';
import { CONTACT_SALES_URL } from '@/config/plans';
import { useUserRole } from '@/hooks/use-user-role';
import { getWritingUsage } from '@/lib/actions/prompt-suggestions';
import { formatDate, formatNumber } from '@/lib/format';
import { WRITING_OFF, isWritingRefusal, type WritingUsage } from '@/lib/prompts/writing-limits';
import { cn } from '@/lib/utils';

/**
 * The month's allowance of prompts AI writes (owner, 2026-12-28), for Find
 * New Prompts, By topic and the person's own keywords: how much of it is
 * used, and past it the plans. The API holds the limit; this only shows it.
 */
interface WritingLimit {
  /** null self-hosted, and until it is read. */
  usage: WritingUsage | null;
  /** Reads it again: a menu or a window opened, or prompts were written. */
  refresh: () => void;
  /** Whether a failure was the allowance's; if so the person was told. */
  refused: (failure: unknown) => boolean;
}

const WritingLimitContext = createContext<WritingLimit>({
  usage: null,
  refresh: () => {},
  refused: () => false,
});

export const useWritingLimit = () => useContext(WritingLimitContext);
export const WritingLimitProvider = WritingLimitContext.Provider;

const contact = () => window.open(CONTACT_SALES_URL, '_blank', 'noopener,noreferrer');

/** The allowance's state for one brand's card, and the plans' dialog it opens. */
export function useWritingLimitState(brandId: string) {
  const t = useTranslations('prompts.suggestions.writing');
  const { canAdmin } = useUserRole();
  const [read, setRead] = useState<{ brandId: string; usage: WritingUsage | null } | null>(null);
  const usage = read?.brandId === brandId ? read.usage : null;
  const [plansOpen, setPlansOpen] = useState(false);

  const load = useCallback(
    () =>
      getWritingUsage(brandId)
        .catch(() => null)
        .then((next) => {
          setRead({ brandId, usage: next });
          return next;
        }),
    [brandId],
  );

  const refused = useCallback(
    (failure: unknown) => {
      if (!isWritingRefusal(failure)) return false;
      if (failure === WRITING_OFF) {
        void load();
        toast.error(t('off'), { action: { label: t('contact'), onClick: contact } });
        return true;
      }
      void load().then((now) => {
        if (canAdmin && now) setPlansOpen(true);
        else {
          toast.error(
            now ? t('none', { limit: now.limit, date: formatDate(now.resetsAt) }) : t('noneShort'),
            canAdmin ? {} : { description: t('askAdmin') },
          );
        }
      });
      return true;
    },
    [load, t, canAdmin],
  );

  const limit = useMemo<WritingLimit>(
    () => ({ usage, refresh: () => void load(), refused }),
    [usage, load, refused],
  );
  const dialog = usage && (
    <TrialPlansDialog open={plansOpen} onOpenChange={setPlansOpen} writing={usage} />
  );
  return { limit, dialog };
}

/** "340 of 2,500 prompts written this month", and what is left when it is less than asked. */
export function WritingLimitLine({
  asked,
  read = false,
  className,
}: {
  /** The prompts about to be written. */
  asked: number;
  /** Read the count as the line shows: in a window that opens by itself. */
  read?: boolean;
  className?: string;
}) {
  const t = useTranslations('prompts.suggestions.writing');
  const { usage, refresh } = useWritingLimit();
  useEffect(() => {
    if (read) refresh();
  }, [read, refresh]);
  if (!usage) return null;
  const short = usage.enabled && usage.remaining > 0 && usage.remaining < asked;
  return (
    <div className={cn('text-xs text-muted-foreground', className)} data-slot="writing-limit">
      <p className="flex items-center gap-1">
        <span className="tabular-nums">
          {usage.enabled
            ? t('used', { used: formatNumber(usage.used), limit: formatNumber(usage.limit) })
            : t('off')}
        </span>
        {usage.enabled && (
          <InfoTip
            label={t('aboutLabel')}
            text={t('about', { date: formatDate(usage.resetsAt) })}
          />
        )}
      </p>
      {short && (
        <p className="text-amber-700 dark:text-amber-400">{t('left', { left: usage.remaining })}</p>
      )}
    </div>
  );
}
