'use client';

import { useTranslations } from 'next-intl';
import { CardImageScope } from '@/components/card-image';
import { platformLabel } from '@/config/platform-labels';
import { promptsOf, type ResultRow } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { WithPrediction } from './_prediction';
import { PromptPicker } from './_prompt-picker';
import { Untested } from './_result-parts';
import { WhatIfCard } from './_what-if';

/** "What if?" for any prompt of the latest run, on any of its platforms. */
export function WhatIfTab({
  brandId,
  rows,
  picked,
  onPick,
}: {
  brandId: string;
  rows: ResultRow[];
  /** A prediction's id; null before one is picked. */
  picked: string | null;
  onPick: (id: string) => void;
}) {
  const t = useTranslations('simulation');
  if (!rows.length) return <p className="text-sm text-muted-foreground">{t('results.none')}</p>;
  const first = promptsOf(rows)[0].byPlatform;
  const row = rows.find((r) => r.id === picked) ?? first.get(orderPlatforms([...first.keys()])[0])!;
  return (
    <div className="space-y-4">
      <PromptPicker rows={rows} row={row} onPick={onPick} />
      <Untested />
      <WithPrediction brandId={brandId} id={row.id}>
        {(prediction) =>
          // Older rules can't be played again.
          prediction.why ? (
            <CardImageScope
              range={`${row.text} · ${platformLabel(row.platform)} · ${t('results.notForecast')}`}
            >
              <WhatIfCard key={prediction.id} brandId={brandId} detail={prediction} />
            </CardImageScope>
          ) : (
            <p className="text-sm text-muted-foreground">{t('whatIf.failed')}</p>
          )
        }
      </WithPrediction>
    </div>
  );
}
