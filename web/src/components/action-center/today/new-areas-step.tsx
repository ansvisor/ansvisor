'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { snoozeUntil } from '@/lib/action-center/topic-card';
import { getTodayNewAreas } from '@/lib/actions/today-new-areas';
import { hideCard } from '@/lib/actions/user-brand-state';
import { DISCOVER_TOPICS_HREF } from '@/lib/topic-ideas';
import { NEW_AREAS_CARD } from '@/lib/user-brand-state';
import { useUserRole } from '@/hooks/use-user-role';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { useTodayRead } from './use-today';

/**
 * "Next step: open a new area" on Action Center › Today in a brand's first
 * days (topic suggestions mockup, 2026-12-11): the topic ideas waiting on
 * Prompts › Suggestions, the catalog's categories no topic covers named
 * first, and the way to them. For admins and managers with Prompts on their
 * menu, on a plan with topic suggestions, never on the demo brand; from the
 * workspace's 14th day "New area to track" takes over. Not now hides it for
 * the person for 30 days.
 */
export function NewAreasStep({ brandId }: { brandId: string }) {
  const t = useTranslations('topicCard.newAreas');
  const tCard = useTranslations('topicCard');
  const { canManage } = useUserRole();
  const hidden = useHiddenMenuSections();
  const { canUse } = useFeatureGate();
  const { isDemo } = useDemoBrand();
  const allowed = canManage && !hidden.has('prompts') && !isDemo && canUse('topic_suggestions');
  const load = useTodayRead(allowed ? brandId : null, () => getTodayNewAreas(brandId));
  const data = load.status === 'ready' ? load.data : null;
  const [gone, setGone] = useState(false);

  const shown = !!data;
  const fromCatalog = (data?.catalog ?? 0) > 0;
  useEffect(() => {
    if (shown) track('today_new_areas_shown', { catalog: fromCatalog });
  }, [shown, fromCatalog]);

  if (!allowed || !data || gone) return null;

  const notNow = async () => {
    track('today_new_areas_not_now');
    setGone(true);
    const kept = await hideCard(brandId, NEW_AREAS_CARD, snoozeUntil(new Date())).catch(() => ({
      ok: false,
    }));
    if (!kept.ok) {
      setGone(false);
      toast.error(tCard('notNowFailed'));
    }
  };

  return (
    <section
      aria-labelledby="today-new-areas-title"
      data-today-part="new-areas"
      className="space-y-3 rounded-xl border border-dashed p-5"
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('eyebrow')}
        </p>
        <h2 id="today-new-areas-title" className="text-base font-semibold">
          {t('title')}
        </h2>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {fromCatalog
          ? t('catalog', { count: data.catalog })
          : t('ideas', { count: data.total, names: data.names.join(', ') })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          href={DISCOVER_TOPICS_HREF}
          onClick={() => track('today_new_areas_opened', { catalog: fromCatalog })}
          data-action="today.newAreas"
          className={buttonVariants({ size: 'sm' })}
        >
          {t('open')}
        </Link>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void notNow()}
          className="text-muted-foreground underline underline-offset-2"
        >
          {tCard('notNow')}
        </Button>
      </div>
    </section>
  );
}
