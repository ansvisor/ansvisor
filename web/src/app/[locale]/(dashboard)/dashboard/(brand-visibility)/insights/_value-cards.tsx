'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getThisMonthWork } from '@/lib/actions/insights-this-month';
import { hideCard, readUserBrandState, showCard } from '@/lib/actions/user-brand-state';
import { brandDayNumber, inValueCardsEarlyDays, sinceCreated } from '@/lib/insights-value-cards';
import { VALUE_CARD_KEYS, VALUE_CARD_OPEN_KEYS, isCardHidden } from '@/lib/user-brand-state';
import { EarnedCard } from './_earned-card';
import { ThisMonthCard } from './_this-month-card';

type ValueCard = keyof typeof VALUE_CARD_KEYS;
type Hidden = Record<ValueCard, boolean>;

const CARDS: ValueCard[] = ['thisMonth', 'earned'];
const NONE: Hidden = { thisMonth: false, earned: false };
const BOTH: Hidden = { thisMonth: true, earned: true };

/**
 * Whether the brand's value cards wait lower on the page (lib/insights-value-cards.ts)
 * and, when they do, the brand's day for the progress strip; null when they
 * stand at the top. Only a brand in its first days reads anything: its
 * completed actions since it was created, the first of which brings the
 * cards up. Until that read answers, an early brand counts as early (most
 * have completed nothing yet), and a failed read leaves it so.
 */
export function useValueCardsEarly(
  brandId: string,
  createdAt: string | null | undefined,
  isDemo: boolean | undefined,
  read: typeof getThisMonthWork = getThisMonthWork,
): number | null {
  // Read once, when the Overview opens: the day doesn't move under the page.
  const [now] = useState(() => Date.now());
  const early = inValueCardsEarlyDays({ createdAt, isDemo, now });
  const [done, setDone] = useState<{ brandId: string; completed: boolean } | null>(null);
  useEffect(() => {
    if (!early || !createdAt) return;
    let live = true;
    read(brandId, sinceCreated(createdAt, now))
      .then((result) => {
        if (live && result.ok) setDone({ brandId, completed: result.work.completed > 0 });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId, createdAt, early, now, read]);
  if (!early) return null;
  if (done?.brandId === brandId && done.completed) return null;
  return brandDayNumber(createdAt, now);
}

const rememberKey = (brandId: string, startHidden: boolean) =>
  `ansvisor:value-cards-hidden:${brandId}${startHidden ? ':top' : ''}`;

/** The cards hidden on the brand, as last known in this browser, or null. */
function remembered(brandId: string, startHidden: boolean): Hidden | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = JSON.parse(
      window.localStorage.getItem(rememberKey(brandId, startHidden)) ?? 'null',
    );
    if (!value || typeof value !== 'object') return null;
    return { thisMonth: value.thisMonth === true, earned: value.earned === true };
  } catch {
    return null;
  }
}

function remember(brandId: string, startHidden: boolean, hidden: Hidden) {
  try {
    window.localStorage.setItem(rememberKey(brandId, startHidden), JSON.stringify(hidden));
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
 * back, with a toast, when it doesn't save. With startHidden (at the top, past
 * a brand's first days) both start as that line, and Show keeps a card open
 * (VALUE_CARD_OPEN_KEYS); a brand's first days show them, lower on the page.
 */
export function ValueCards({
  brandId,
  brandName,
  createdAt,
  startHidden = false,
}: {
  brandId: string;
  brandName: string;
  createdAt: string | null | undefined;
  startHidden?: boolean;
}) {
  const t = useTranslations('insights.valueCards');
  const tMonth = useTranslations('insights.thisMonth');
  const tEarned = useTranslations('insights.earned');
  const [hidden, setHidden] = useState<Hidden>(
    () => remembered(brandId, startHidden) ?? (startHidden ? BOTH : NONE),
  );

  useEffect(() => {
    let live = true;
    readUserBrandState(brandId)
      .then((state) => {
        if (!live || !state) return;
        // Hidden for good wins; otherwise, at the top, a card shows only once opened.
        const isHidden = (card: ValueCard) =>
          isCardHidden(state.hidden, VALUE_CARD_KEYS[card]) ||
          (startHidden && !isCardHidden(state.hidden, VALUE_CARD_OPEN_KEYS[card]));
        const next = { thisMonth: isHidden('thisMonth'), earned: isHidden('earned') };
        remember(brandId, startHidden, next);
        setHidden(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId, startHidden]);

  const change = async (cards: ValueCard[], hide: boolean) => {
    const before = hidden;
    const next = { ...hidden };
    for (const card of cards) next[card] = hide;
    setHidden(next);
    remember(brandId, startHidden, next);
    let saved = true;
    try {
      // One write at a time: each reads and rewrites the person's state.
      for (const card of cards) {
        const steps = [
          () =>
            hide
              ? hideCard(brandId, VALUE_CARD_KEYS[card], null)
              : showCard(brandId, VALUE_CARD_KEYS[card]),
          ...(startHidden
            ? [
                () =>
                  hide
                    ? showCard(brandId, VALUE_CARD_OPEN_KEYS[card])
                    : hideCard(brandId, VALUE_CARD_OPEN_KEYS[card], null),
              ]
            : []),
        ];
        for (const step of steps) {
          if (!(await step()).ok) saved = false;
        }
      }
    } catch {
      saved = false;
    }
    if (!saved) {
      setHidden(before);
      remember(brandId, startHidden, before);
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
          {/* The whole line, wrapped between words: cut on one line on a
              narrow page (owner, 24 Dec 2026). */}
          <span data-slot="value-cards-hidden" className="min-w-0 break-words">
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
