'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { AskAccess } from '@/components/early-access/ask-access';
import {
  UpgradeDialogContext,
  useUpgradeDialog,
  type UpgradeDialogState,
} from '@/components/providers/upgrade-gate';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { AccessKind } from '@/lib/purchase-requests';

/**
 * An area in early access (owner, 2027-01-02): its own pages, as they are once
 * it is open, filled with an example. Every button that would start, save or
 * send something goes through the plan's gate (useUpgradeGate); here that gate
 * asks for access instead. A workspace whose plan ended, and the demo brand,
 * keep their own dialog.
 */

interface Early {
  area: AccessKind;
  asked: boolean;
  onAsked: () => void;
  /** Opens the ask. */
  ask: () => void;
  /** The plan's own gate: the request itself is only for a plan that is active. */
  plan: UpgradeDialogState | null;
}
const EarlyContext = createContext<Early | null>(null);

/** Opens the ask, for what no gate holds back; null where the area is open. */
export const useEarlyAccess = (): Early['ask'] | null => useContext(EarlyContext)?.ask ?? null;

/** Addresses of the example's own: nothing is behind them. */
const EXAMPLE_LINKS = 'a[href*="nike.com"], a[href*="/dashboard/insights/"]';

export function EarlyAccess({
  area,
  asked: askedBefore,
  children,
}: {
  area: AccessKind;
  asked: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('earlyAccess');
  const plan = useUpgradeDialog();
  const [asked, setAsked] = useState(askedBefore);
  const [open, setOpen] = useState(false);
  // What was pressed isn't said: those labels are about a plan ("needs a plan").
  const ask = useCallback(() => setOpen(true), []);
  const onAsked = useCallback(() => setAsked(true), []);
  const early = useMemo(
    () => ({ area, asked, onAsked, ask, plan }),
    [area, asked, onAsked, ask, plan],
  );
  const gate = useMemo(
    () =>
      plan?.isLocked
        ? plan
        : { reason: 'ended' as const, adminName: null, ...plan, isLocked: true, openUpgrade: ask },
    [plan, ask],
  );
  const holdLinks = (event: MouseEvent) => {
    if (!(event.target as Element).closest?.(EXAMPLE_LINKS)) return;
    event.preventDefault();
    event.stopPropagation();
    ask();
  };
  return (
    <>
      <EarlyContext.Provider value={early}>
        <UpgradeDialogContext.Provider value={gate}>
          <div onClickCapture={holdLinks}>{children}</div>
        </UpgradeDialogContext.Provider>
      </EarlyContext.Provider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md" data-slot="early-access-dialog">
          <DialogHeader>
            <DialogTitle>{t(`dialog.${area}`)}</DialogTitle>
            <DialogDescription>{t('dialog.text')}</DialogDescription>
          </DialogHeader>
          <AskAccess area={area} asked={asked} onAsked={onAsked} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Beside the page's title. */
export function EarlyBadge() {
  const t = useTranslations('nav');
  return useContext(EarlyContext) && <Badge variant="outline">{t('adsEarlyAccess')}</Badge>;
}

/** Under the title: what fills the page, and the way to one's own brand. */
export function EarlyBand() {
  const t = useTranslations('earlyAccess');
  const early = useContext(EarlyContext);
  if (!early) return null;
  return (
    <section
      data-slot="early-access-band"
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gold bg-card p-4"
    >
      <div className="min-w-0 flex-[1_1_18rem] space-y-1">
        <h2 className="font-medium">{t('band.title')}</h2>
        <p className="text-sm text-muted-foreground">{t(`band.${early.area}`)}</p>
      </div>
      <UpgradeDialogContext.Provider value={early.plan}>
        <AskAccess area={early.area} asked={early.asked} onAsked={early.onAsked} />
      </UpgradeDialogContext.Provider>
    </section>
  );
}
