'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { hideCard, readUserBrandState, showCard } from '@/lib/actions/user-brand-state';
import { VALUE_CARD_KEYS, isCardHidden } from '@/lib/user-brand-state';
import { EarnedCard } from './_earned-card';
import { ThisMonthCard } from './_this-month-card';

type ValueCard = keyof typeof VALUE_CARD_KEYS;
type Hidden = Record<ValueCard, boolean>;

const CARDS: ValueCard[] = ['thisMonth', 'earned'];
const NONE: Hidden = { thisMonth: false, earned: false };

const rememberKey = (brandId: string) => `ansvisor:value-cards-hidden:${brandId}`;

/** The cards hidden on the brand, as last known in this browser, or null. */
function remembered(brandId: string): Hidden | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = JSON.parse(window.localStorage.getItem(rememberKey(brandId)) ?? 'null');
    if (!value || typeof value !== 'object') return null;
    return { thisMonth: value.thisMonth === true, earned: value.earned === true };
  } catch {
    return null;
  }
}

function remember(brandId: string, hidden: Hidden) {
  try {
    window.localStorage.setItem(rememberKey(brandId), JSON.stringify(hidden));
  } catch {
    // Private mode or storage full: the server's answer still comes.
  }
}

/**
 * The Overview's two value cards (Plan v3 items 4 and 5), side by side once
 * the page is wide enough: "Ansvisor this month for you" and "What we earned
 * you". Each can be hidden with the icon at its corner, for the person on the
 * brand (user_brand_state.hidden, VALUE_CARD_KEYS), so it holds on every
 * device; a line in their place names what is hidden, with Show to bring it
 * back. Until the server answers, the last answer known in this browser
 * stands, so a hidden card doesn't flash in. A change shows at once and goes
 * back, with a toast, when it doesn't save.
 */
export function ValueCards({
  brandId,
  brandName,
  createdAt,
}: {
  brandId: string;
  brandName: string;
  createdAt: string | null | undefined;
}) {
  const t = useTranslations('insights.valueCards');
  const tMonth = useTranslations('insights.thisMonth');
  const tEarned = useTranslations('insights.earned');
  const [hidden, setHidden] = useState<Hidden>(() => remembered(brandId) ?? NONE);

  useEffect(() => {
    let live = true;
    readUserBrandState(brandId)
      .then((state) => {
        if (!live || !state) return;
        const next = {
          thisMonth: isCardHidden(state.hidden, VALUE_CARD_KEYS.thisMonth),
          earned: isCardHidden(state.hidden, VALUE_CARD_KEYS.earned),
        };
        remember(brandId, next);
        setHidden(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId]);

  const change = async (cards: ValueCard[], hide: boolean) => {
    const before = hidden;
    const next = { ...hidden };
    for (const card of cards) next[card] = hide;
    setHidden(next);
    remember(brandId, next);
    let saved = false;
    try {
      const results = await Promise.all(
        cards.map((card) =>
          hide
            ? hideCard(brandId, VALUE_CARD_KEYS[card], null)
            : showCard(brandId, VALUE_CARD_KEYS[card]),
        ),
      );
      saved = results.every((r) => r.ok);
    } catch {
      saved = false;
    }
    if (!saved) {
      setHidden(before);
      remember(brandId, before);
      toast.error(t(hide ? 'hideFailed' : 'showFailed'));
    }
  };

  const shown = CARDS.filter((card) => !hidden[card]);
  const gone = CARDS.filter((card) => hidden[card]);
  const titles = { thisMonth: tMonth('title'), earned: tEarned('title') };

  return (
    <div className="@container space-y-2" data-testid="value-cards">
      {shown.length > 0 && (
        <div className="grid gap-4 @4xl:grid-cols-2">
          {!hidden.thisMonth && (
            <ThisMonthCard brandId={brandId} onHide={() => void change(['thisMonth'], true)} />
          )}
          {!hidden.earned && (
            <EarnedCard
              brandId={brandId}
              brandName={brandName}
              createdAt={createdAt}
              onHide={() => void change(['earned'], true)}
            />
          )}
        </div>
      )}
      {gone.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-2 text-sm text-muted-foreground">
          <span className="min-w-0 truncate">
            {t('hiddenLine', { cards: gone.map((card) => titles[card]).join(' · ') })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 rounded-full"
            onClick={() => void change(gone, false)}
          >
            {t('show')}
          </Button>
        </div>
      )}
    </div>
  );
}
