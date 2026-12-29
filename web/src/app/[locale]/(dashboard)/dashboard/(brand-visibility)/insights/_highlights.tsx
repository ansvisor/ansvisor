'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { BrandChangesResult } from '@/lib/actions/change-alerts';
import type { RivalSignalsResult } from '@/lib/actions/rival-alerts';
import { hideCard, showCard } from '@/lib/actions/user-brand-state';
import type { PlatformTableRow } from '@/lib/insights-summary';
import { HIGHLIGHTS_HIDDEN, isCardHidden } from '@/lib/user-brand-state';
import { readUserBrandState } from '@/lib/visibility-reads';
import { ChangeAlerts, useChangeAlerts } from './_change-alerts';
import { KeptRoom } from './_kept-room';
import { RivalAlerts, useRivalAlerts } from './_rival-alerts';
import { SectionHeading } from './_section-heading';

/** Alert lines shown before "Show N more", the competitors' and the changes' together. */
const SHOWN = 2;

const rememberKey = (brandId: string) => `ansvisor:highlights-hidden:${brandId}`;

/** Whether the section was hidden, as last known in this browser. */
function remembered(brandId: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(rememberKey(brandId)) === '1';
  } catch {
    return false;
  }
}

function remember(brandId: string, hidden: boolean) {
  try {
    window.localStorage.setItem(rememberKey(brandId), hidden ? '1' : '0');
  } catch {
    // Private mode or storage full: the server's answer still comes.
  }
}

/**
 * "Highlights" at the top of the Overview (the owner, 29 Dec 2026): the
 * summary line (`children`), the competitor that passed you and the sharp
 * changes, in one card where each used to be its own. Two alert lines show;
 * the card's foot opens the rest. The heading counts them, open or hidden.
 *
 * The eye hides the card for the person on the brand
 * (user_brand_state.hidden, HIGHLIGHTS_HIDDEN), so it holds on every device;
 * until the server answers, what this browser last knew stands. A change
 * shows at once and goes back, with a toast, when it doesn't save. Render it
 * with the brand's id as its key.
 */
export function Highlights({
  brandId,
  rivals,
  changes,
  platforms,
  rangeLabel,
  children,
}: {
  brandId: string;
  /** The page's reads; undefined while they are on their way. */
  rivals: RivalSignalsResult | undefined;
  changes: BrandChangesResult | undefined;
  platforms?: readonly PlatformTableRow[] | null;
  rangeLabel?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('insights.highlights');
  const tChanges = useTranslations('insights.changeAlerts');
  const [hidden, setHidden] = useState(() => remembered(brandId));
  const rivalAlerts = useRivalAlerts(brandId, rivals);
  const changeAlerts = useChangeAlerts(brandId, changes);

  useEffect(() => {
    let live = true;
    readUserBrandState(brandId)
      .then((state) => {
        if (!live || !state) return;
        const next = isCardHidden(state.hidden, HIGHLIGHTS_HIDDEN);
        remember(brandId, next);
        setHidden(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId]);

  const toggle = async () => {
    const next = !hidden;
    setHidden(next);
    remember(brandId, next);
    const saved = await (
      next ? hideCard(brandId, HIGHLIGHTS_HIDDEN, null) : showCard(brandId, HIGHLIGHTS_HIDDEN)
    ).catch(() => ({ ok: false }));
    if (!saved.ok) {
      setHidden(!next);
      remember(brandId, !next);
      toast.error(t('saveFailed'));
    }
  };

  const { passed, overtook } = rivalAlerts;
  const up = changeAlerts.up + (overtook ? 1 : 0);
  const down = changeAlerts.down + (passed ? 1 : 0);
  const rivalLines = (passed ? 1 : 0) + (overtook ? 1 : 0);

  return (
    <section aria-label={t('title')} data-slot="highlights" className="space-y-1.5">
      <SectionHeading
        title={t('title')}
        detail={
          up + down > 0 && (
            <span data-slot="highlights-counts">
              {tChanges.rich('counts', {
                up,
                down,
                rise: (chunks) => (
                  <span className="text-green-700 dark:text-green-400">{chunks}</span>
                ),
                fall: (chunks) => <span className="text-red-700 dark:text-red-400">{chunks}</span>,
              })}
            </span>
          )
        }
        hidden={hidden}
        label={t(hidden ? 'show' : 'hide')}
        action="visibility.highlightsToggle"
        onToggle={() => void toggle()}
      />
      {!hidden && (
        <div data-slot="highlights-card" className="overflow-hidden rounded-xl border bg-card">
          {children}
          <KeptRoom
            name="overview-highlights"
            brandId={brandId}
            waiting={!rivals || !changes}
            className="divide-y border-t empty:hidden"
          >
            {/* A competitor that passed you, or one you overtook, by name (Plan v3 item 6). */}
            <RivalAlerts alerts={rivalAlerts} />
            {/* The brand's and its competitors' sharp changes of the week (change alerts, 00691). */}
            <ChangeAlerts
              alerts={changeAlerts}
              lead={Math.max(0, SHOWN - rivalLines)}
              platforms={platforms}
              rangeLabel={rangeLabel}
            />
          </KeptRoom>
        </div>
      )}
    </section>
  );
}
