'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { markFirstWeekStep } from '@/lib/actions/first-week';
import { track } from '@/lib/analytics';
import { WEEK_PLACES } from '@/lib/onboarding/first-week';
import { setWeek, useWeekPlace } from '@/lib/onboarding/first-week-place';

/**
 * In the keywords' window, while it is the first week's step: the way on for
 * someone with no list, to the step after it.
 */
export function NoKeywordList({ brandId, onLeave }: { brandId: string; onLeave: () => void }) {
  const t = useTranslations('firstWeek');
  const router = useRouter();
  const place = useWeekPlace(brandId);
  if (place.off || place.step !== 'keywords') return null;
  return (
    <button
      type="button"
      data-slot="no-keyword-list"
      className="w-fit rounded-sm text-start text-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => {
        track('first_week', { step: 'keywords', how: 'skip' });
        void markFirstWeekStep(brandId, 'keywords', 'skipped').catch(() => undefined);
        setWeek(brandId, {
          step: 'overview',
          stop: 0,
          quiet: false,
          marked: [...place.marked, 'keywords'],
        });
        onLeave();
        router.push(WEEK_PLACES.overview.href);
      }}
    >
      {t('noKeywordList')}
    </button>
  );
}
