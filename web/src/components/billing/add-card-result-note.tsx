'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CheckCircle2, Info } from 'lucide-react';
import { NO_CARD_TRIAL } from '@/config/plans';

/** The mark api/stripe/add-card leaves on Billing's address: how the card went. */
export const ADD_CARD_RESULT_PARAM = 'card';

type AddCardOutcome = 'started' | 'saved' | 'extended' | 'payment_failed';

function asOutcome(value: string | null): AddCardOutcome | null {
  return value === 'started' ||
    value === 'saved' ||
    value === 'extended' ||
    value === 'payment_failed'
    ? value
    : null;
}

/**
 * Said once on Billing, back from adding a card to a trial without one
 * (00582): the plan started, the card saved, the trial extended (00655), or
 * the payment refused. Read
 * after mount, and the mark is taken off the address, so a reload doesn't
 * say it again.
 */
export function AddCardResultNote() {
  const t = useTranslations('noCardTrial.result');
  const [outcome, setOutcome] = useState<AddCardOutcome | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search ?? '');
    const read = asOutcome(params.get(ADD_CARD_RESULT_PARAM));
    if (!read) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setOutcome(read);
    params.delete(ADD_CARD_RESULT_PARAM);
    const search = params.toString();
    const { pathname, hash } = window.location;
    try {
      window.history.replaceState(
        window.history.state,
        '',
        `${pathname}${search ? `?${search}` : ''}${hash}`,
      );
    } catch {
      // The note still shows; only a reload would say it again.
    }
  }, []);

  if (!outcome) return null;
  const Icon = outcome === 'payment_failed' ? Info : CheckCircle2;
  return (
    <div
      role="status"
      data-slot="add-card-result"
      className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <p>
        {t(outcome, {
          days: NO_CARD_TRIAL.extension.days,
          prompts: NO_CARD_TRIAL.extension.maxPrompts,
        })}
      </p>
    </div>
  );
}
