'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PlatformChips } from '@/components/prompts/platform-chips';
import { useAllowedEngines } from '@/hooks/use-allowed-engines';
import { ALL_MODELS, PROMPT_SCRAPERS } from '@/config/prompt-options';

/** The platforms and API models new prompts are tracked on. */
export interface PickedEngines {
  platforms: string[];
  models: string[];
}

/** `keep`: the answer is kept for the next prompts, and nothing is tracked by it. */
type AskPlatforms = (count: number, options?: { keep?: boolean }) => Promise<PickedEngines | null>;

const PlatformConfirmContext = createContext<AskPlatforms | null>(null);

/** A brand's platforms picked with its first "+", kept while the dashboard is open. */
type KeptEngines = { brandId: string; engines: PickedEngines } | null;
type KeptState = [KeptEngines, (next: KeptEngines) => void];
const KeptEnginesContext = createContext<KeptState | null>(null);

/** Every platform and API model the plan includes, as chips. */
function usePlanEngineChoices() {
  const { visibleScrapers, visibleModels } = useAllowedEngines(false);
  return useMemo(
    () => [
      ...visibleScrapers.map((e) => ({ id: e.id, label: e.label })),
      ...visibleModels.map((e) => ({ id: e.id, label: e.label })),
    ],
    [visibleScrapers, visibleModels],
  );
}

function enginesOf(picked: readonly string[]): PickedEngines {
  const on = new Set(picked);
  return {
    platforms: PROMPT_SCRAPERS.filter((e) => on.has(e.id)).map((e) => e.id),
    models: ALL_MODELS.filter((e) => on.has(e.id)).map((e) => e.id),
  };
}

/**
 * Asks which platforms before any new prompt is tracked (owner, 2026-12-23):
 * one dialog for the dashboard, opened by usePlatformConfirm's askPlatforms.
 * Every platform the plan includes starts picked, each a chip with an ×;
 * Track resolves with the ones left, Cancel with null.
 */
export function PlatformConfirmProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations('prompts.platformConfirm');
  const tChips = useTranslations('prompts.platformChips');
  const choices = usePlanEngineChoices();
  const [count, setCount] = useState<number | null>(null);
  const [keep, setKeep] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [kept, setKept] = useState<KeptEngines>(null);
  const keptState = useMemo<KeptState>(() => [kept, setKept], [kept]);
  const resolver = useRef<((value: PickedEngines | null) => void) | null>(null);

  const askPlatforms = useCallback<AskPlatforms>(
    (n, options) =>
      new Promise((resolve) => {
        resolver.current?.(null);
        resolver.current = resolve;
        setPicked(choices.map((c) => c.id));
        setKeep(options?.keep === true);
        setCount(n);
      }),
    [choices],
  );
  const finish = (value: PickedEngines | null) => {
    resolver.current?.(value);
    resolver.current = null;
    setCount(null);
  };

  return (
    <PlatformConfirmContext.Provider value={askPlatforms}>
      <KeptEnginesContext.Provider value={keptState}>{children}</KeptEnginesContext.Provider>
      <Dialog
        open={count !== null}
        onOpenChange={(open) => {
          if (!open) finish(null);
        }}
      >
        <DialogContent data-slot="platform-confirm">
          <DialogHeader>
            <DialogTitle>{keep ? t('keepTitle') : t('title', { count: count ?? 0 })}</DialogTitle>
            <DialogDescription>{keep ? t('keepBody') : t('body')}</DialogDescription>
          </DialogHeader>
          <PlatformChips
            label={tChips('label')}
            choices={choices}
            picked={picked}
            onChange={setPicked}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => finish(null)}>
              {t('cancel')}
            </Button>
            <Button onClick={() => finish(enginesOf(picked))} disabled={picked.length === 0}>
              {keep ? t('keep') : t('confirm', { count: count ?? 0 })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PlatformConfirmContext.Provider>
  );
}

/**
 * `askPlatforms(count)`: the platforms the person picked for `count` new
 * prompts, or null when they cancelled. Outside the dashboard's provider
 * (a component rendered alone, as in tests) it answers at once with every
 * platform the plan includes.
 */
export function usePlatformConfirm(): { askPlatforms: AskPlatforms } {
  const ask = useContext(PlatformConfirmContext);
  const choices = usePlanEngineChoices();
  const fallback = useCallback<AskPlatforms>(
    async () => enginesOf(choices.map((c) => c.id)),
    [choices],
  );
  return { askPlatforms: ask ?? fallback };
}

/**
 * For a list whose prompts are added one by one with "+": the platforms are
 * asked with the first one and kept for the rest of the visit (owner,
 * 2026-12-29), so adding ten asks once. `labels` names the ones kept, empty
 * before; `change` asks again, for the next prompts. Another brand has its own.
 */
export function usePlatformsOnce(brandId: string) {
  const { askPlatforms } = usePlatformConfirm();
  const local = useState<KeptEngines>(null);
  const [kept, setKept] = useContext(KeptEnginesContext) ?? local;
  const engines = kept?.brandId === brandId ? kept.engines : null;
  const ask = async (count: number, options?: { keep?: boolean }) => {
    const picked = await askPlatforms(count, options);
    if (picked) setKept({ brandId, engines: picked });
    return picked;
  };
  return {
    labels: engines ? engineLabels(engines) : [],
    pick: async (count: number) => engines ?? (await ask(count)),
    change: () => ask(1, { keep: true }),
  };
}

/** The platforms and API models by name, in the order the app lists them. */
export function engineLabels({ platforms, models }: PickedEngines): string[] {
  const on = new Set([...platforms, ...models]);
  return [...PROMPT_SCRAPERS, ...ALL_MODELS].filter((e) => on.has(e.id)).map((e) => e.label);
}
