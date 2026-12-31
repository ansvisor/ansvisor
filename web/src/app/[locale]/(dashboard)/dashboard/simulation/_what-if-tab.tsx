'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { CardImageScope } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { platformLabel } from '@/config/platform-labels';
import {
  getSimulatedPrompts,
  getSimulationDemand,
  getSimulationWhatIf,
} from '@/lib/actions/simulation';
import type { PredictionDetail, TriedPrompt } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import {
  whatIfPlatform,
  whatIfScope,
  whatIfTables,
  whatIfWorkbook,
  type WhatIfSource,
} from '@/lib/simulation/what-if-files';
import { changeText } from '@/lib/simulation/words';
import { FileMenu, useFileWords, useSimulationFiles } from './_files';
import { OwnPageFacts } from './_own-page';
import { WithPrediction } from './_prediction';
import { PromptPicker } from './_prompt-picker';
import { ResultCard, Untested } from './_result-parts';
import { NO_DRAFT, priceOf, WhatIfCard, type WhatIfDraft } from './_what-if';

/** "What if?" for any prompt that was simulated, on any of its platforms. */
export function WhatIfTab({
  brandId,
  picked,
  onPick,
  notDone,
  onRest,
}: {
  brandId: string;
  /** A prediction's id; null before one is picked. */
  picked: string | null;
  onPick: (id: string) => void;
  /** Tracked prompts no simulation was run for; null when it isn't known. */
  notDone: number | null;
  /** Goes to where those are picked; null for whoever can't. */
  onRest: (() => void) | null;
}) {
  const t = useTranslations('simulation');
  const [prompts, setPrompts] = useState<TriedPrompt[] | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<WhatIfDraft>(NO_DRAFT);

  useEffect(() => {
    let current = true;
    getSimulatedPrompts(brandId)
      .catch(() => 'failed' as const)
      .then((read) => {
        if (current) setPrompts(read);
      });
    return () => {
      current = false;
    };
  }, [brandId, attempt]);

  if (!prompts) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (prompts === 'failed') {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
      >
        <p>{t('results.loadFailed')}</p>
        <Button
          variant="outline"
          onClick={() => {
            setPrompts(null);
            setAttempt((n) => n + 1);
          }}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }
  if (!prompts.length) return <p className="text-sm text-muted-foreground">{t('results.none')}</p>;

  const promptOf = (id: string | null) =>
    prompts.find((p) => Object.values(p.platforms).some((one) => one === id));
  const prompt = promptOf(picked) ?? prompts[0];
  const platforms = orderPlatforms(Object.keys(prompt.platforms));
  const platform = platforms.find((key) => prompt.platforms[key] === picked) ?? platforms[0];
  const id = prompt.platforms[platform];

  return (
    <div className="space-y-4">
      <PromptPicker
        prompts={prompts}
        id={id}
        onPick={(next) => {
          // The ticks stay; a price is another product's.
          if (promptOf(next) !== prompt) setDraft((was) => ({ ...was, text: '' }));
          onPick(next);
        }}
      />
      {onRest && Boolean(notDone) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <p className="text-muted-foreground">
            {t('history.countBoth', { count: prompts.length, rest: notDone! })}
          </p>
          <Button variant="outline" size="sm" onClick={onRest}>
            {t('history.rest')}
          </Button>
        </div>
      )}
      <Untested />
      <WithPrediction brandId={brandId} id={id}>
        {(prediction) =>
          // Older rules can't be played again.
          prediction.why ? (
            <CardImageScope
              range={`${prompt.text} · ${platformLabel(platform)} · ${t('results.notForecast')}`}
            >
              <div className="space-y-4">
                <div className="flex justify-end">
                  <Files brandId={brandId} prompt={prompt} detail={prediction} draft={draft} />
                </div>
                <WhatIfCard
                  key={prediction.id}
                  brandId={brandId}
                  detail={prediction}
                  draft={draft}
                  onDraft={setDraft}
                />
                <ResultCard
                  image="simulation-own-page"
                  title={t('results.page.title')}
                  hint={t('results.page.help')}
                >
                  <OwnPageFacts row={prediction} />
                </ResultCard>
              </div>
            </CardImageScope>
          ) : (
            <p className="text-sm text-muted-foreground">{t('whatIf.failed')}</p>
          )
        }
      </WithPrediction>
    </div>
  );
}

/** What is chosen, and each change alone, for every platform of the prompt. */
function Files({
  brandId,
  prompt,
  detail,
  draft,
}: {
  brandId: string;
  prompt: TriedPrompt;
  detail: PredictionDetail;
  draft: WhatIfDraft;
}) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const files = useSimulationFiles(brandId);
  const words = useFileWords();
  const day = new Date().toISOString().slice(0, 10);
  const rest = `what-if_${day}`;

  const read = async (): Promise<WhatIfSource> => {
    const price = priceOf(draft.text);
    const some = draft.on.length > 0 || price !== null;
    const ask = async (platform: string) => {
      const id = prompt.platforms[platform];
      const [base, chosen] = await Promise.all([
        getSimulationWhatIf(brandId, id, { on: [], price: null }),
        some ? getSimulationWhatIf(brandId, id, { on: draft.on, price }) : null,
      ]);
      if (!base || (some && !chosen)) throw new Error('what-if not worked out');
      return { base, result: whatIfPlatform(platform, base, chosen, detail.customers) };
    };
    const [demands, all] = await Promise.all([
      getSimulationDemand(brandId, [prompt.promptId]),
      Promise.all(orderPlatforms(Object.keys(prompt.platforms)).map(ask)),
    ]);
    const priced = detail.needs.find((n) => n.kind === 'price' && n.currency);
    return {
      prompt,
      needs: detail.needs,
      demands,
      platforms: all.map((one) => one.result),
      choice: [
        // A tick of another prompt changes nothing here.
        ...draft.on
          .filter((id) => all.some(({ base }) => base.options.some((o) => o.id === id)))
          .map((id) => changeText(t, id, detail.needs)),
        ...(price !== null && priced
          ? [
              t('whatIf.savedPrice', {
                price: format.number(price, {
                  style: 'currency',
                  currency: priced.currency!,
                  maximumFractionDigits: 2,
                }),
              }),
            ]
          : []),
      ],
    };
  };

  return (
    <FileMenu
      label={t('history.download')}
      choices={[
        {
          kind: 'pdf',
          title: t('whatIf.report'),
          hint: t(files.hasPdf ? 'history.listHint' : 'download.noPdf'),
          off: !files.hasPdf,
          make: async () => {
            const source = await read();
            const number = (n: number, signed = false) =>
              format.number(n, { signDisplay: signed ? 'exceptZero' : 'auto' });
            await files.savePdf(rest, async (branding) => {
              const { tablesPdf } = await import('./_report-pdf');
              return tablesPdf(
                {
                  title: `“${prompt.text}”`,
                  brand: files.brandName,
                  days: whatIfScope(source, words),
                  notes: [t('results.notForecast'), t('whatIf.honest')],
                  tables: whatIfTables(source, { ...words, number }),
                },
                t('download.notHere'),
                branding,
              );
            });
          },
        },
        {
          kind: 'xlsx',
          title: t('history.table'),
          hint: t('whatIf.tableHint'),
          make: async () => {
            const sheets = whatIfWorkbook(await read(), words, {
              rightToLeft: files.rightToLeft,
            });
            await files.saveExcel(rest, sheets, sheets[0].data!.length - 1);
          },
        },
      ]}
    />
  );
}
