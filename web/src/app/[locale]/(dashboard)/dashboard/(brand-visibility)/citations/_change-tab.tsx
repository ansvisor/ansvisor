'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { TrendingDown, TrendingUp } from 'lucide-react';
import type {
  CitationDecay,
  CitationDecayPage,
  CitationRise,
  CitationsFilters,
} from '@/lib/actions/citations';
import { DecayDrawer } from './_decay-drawer';
import { DecayTab, Segments, type DecayOwnerFilter } from './_decay-tab';
import { RiseDrawer, type OpenRisePage } from './_rise-drawer';
import { RiseTab } from './_rise-tab';

/** Change's two lists, by their ?list= value. */
export type ChangeView = 'rising' | 'decay';

/**
 * Citations › Change (owner, 29 Dec 2026): the pages AI cites more, and the
 * ones it cites less, in one tab. Each list is read when it is opened; whose
 * pages are listed stays when going from one to the other.
 */
export function ChangeTab({
  brandId,
  filters,
  view,
  onView,
  onRise,
  onDecay,
}: {
  brandId: string;
  filters: CitationsFilters;
  view: ChangeView;
  onView: (view: ChangeView) => void;
  /** The lists read, for the page's CSV and Google Sheets export. */
  onRise: (rise: CitationRise | null) => void;
  onDecay: (decay: CitationDecay | null) => void;
}) {
  const t = useTranslations('citations.change');
  const [owner, setOwner] = useState<DecayOwnerFilter>('all');
  const [risePage, setRisePage] = useState<OpenRisePage | null>(null);
  const [decayPage, setDecayPage] = useState<CitationDecayPage | null>(null);

  const views = (
    <Segments
      label={t('tab')}
      value={view}
      onValue={onView}
      options={[
        [
          'rising',
          <>
            <TrendingUp className="h-3.5 w-3.5" aria-hidden />
            {t('rising')}
          </>,
        ],
        [
          'decay',
          <>
            <TrendingDown className="h-3.5 w-3.5" aria-hidden />
            {t('falling')}
          </>,
        ],
      ]}
    />
  );
  const shared = { brandId, filters, views, owner, onOwner: setOwner };

  return view === 'rising' ? (
    <>
      <RiseTab
        {...shared}
        onLoaded={onRise}
        onOpenPage={(page, weeks) => setRisePage({ page, weeks })}
      />
      <RiseDrawer
        brandId={brandId}
        filters={filters}
        open={risePage}
        onClose={() => setRisePage(null)}
      />
    </>
  ) : (
    <>
      <DecayTab {...shared} onLoaded={onDecay} onOpenPage={setDecayPage} />
      <DecayDrawer
        brandId={brandId}
        filters={filters}
        page={decayPage}
        onClose={() => setDecayPage(null)}
      />
    </>
  );
}
