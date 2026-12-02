'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * Onboarding's plan step, the other way in: the demo brand, a made-up brand
 * with sample data and no card. One small line under the plans, so the free
 * trial stays the main path. As the first screen, there is no brand of the
 * person's own yet: it is set up once a plan is bought. After a brand's setup
 * (the old order), that brand stays as set up, and its tracking starts once a
 * plan is picked. The page holds the one explore action (useExploreDemo) and
 * its setup screen.
 */

/** Under the plans, for someone not ready to add a card: one line, straight into the demo. */
export function ExploreDemoLine({
  opening,
  onExplore,
  className,
}: {
  opening: boolean;
  onExplore: () => void;
  className?: string;
}) {
  const t = useTranslations('demo.onboarding');
  const tDemo = useTranslations('demo');
  return (
    <p
      data-slot="explore-demo"
      className={cn('text-center text-sm text-muted-foreground', className)}
    >
      {t.rich('notReady', {
        link: (chunks) => (
          <button
            type="button"
            onClick={onExplore}
            disabled={opening}
            className="inline-flex items-center gap-1 rounded-sm font-semibold text-foreground underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:no-underline"
          >
            {opening ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                {tDemo('settingUp')}
              </>
            ) : (
              chunks
            )}
          </button>
        ),
      })}
    </p>
  );
}
