'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { usePlanContext } from '@/components/providers/plan-provider';
import { buttonVariants } from '@/components/ui/button-variants';
import { Link } from '@/i18n/navigation';
import { packsHref, PLANS_HREF, type PackOffer, type PackReturn } from '@/lib/simulation/packs';
import { cn } from '@/lib/utils';
import { keepPlace, type Kept } from './_resume';

const Offer = createContext<PackOffer>(null);

/** What the workspace can do for more simulations, read with the page so that nothing pops in. */
export function PackOfferProvider({ offer, children }: { offer: PackOffer; children: ReactNode }) {
  return <Offer.Provider value={offer}>{children}</Offer.Provider>;
}

/** Null where packs aren't for this workspace, or for who can't pay: it writes to us instead. */
export function usePackOffer(): PackOffer {
  const offer = useContext(Offer);
  // Plans staff made for an account are bought with us, without Billing's add-ons.
  const { offer: own } = usePlanContext();
  return own ? null : offer;
}

export interface Buying {
  brandId: string;
  from: PackReturn;
  /** What was picked, to find it again on the way back. */
  keep: () => Kept;
}

/** To Billing's packs, with enough picked for what is missing; on Starter, to the plans. */
export function BuyPacks({ need = 0, brandId, from, keep }: Buying & { need?: number }) {
  const t = useTranslations('simulation.packs');
  const offer = usePackOffer();
  if (!offer) return null;
  return (
    <Link
      data-slot="buy-packs"
      href={offer === 'buy' ? packsHref(from, need) : PLANS_HREF}
      onClick={() => keepPlace(brandId, from, keep())}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'bg-card text-foreground')}
    >
      {t(offer)}
    </Link>
  );
}
