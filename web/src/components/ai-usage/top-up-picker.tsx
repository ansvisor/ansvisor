'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Skeleton } from '@/components/ui/skeleton';
import { AskAdminButton } from '@/components/chat-access/ask-admin-button';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { formatPackPrice } from '@/components/settings/add-ons-card';
import {
  applyAddOnChange,
  readPlanAddOns,
  type AddOnChangeRefusal,
  type PlanAddOnsRead,
  type PlanAddOnsView,
} from '@/lib/actions/plan-add-ons';
import { packCart, type PackCounts } from '@/lib/billing/content-estimate';
import { cn } from '@/lib/utils';
import { ContentPackOptions, ContentPackTerms, usePackNames } from './content-pack';

/** Enterprise buys top-ups too (00566), when its plan lets this person buy. */
const buyStateOf = (view: PlanAddOnsView) =>
  view.state === 'enterprise' ? view.buyState : view.state;

/**
 * Buying a content pack (an AI usage top-up, 00547) in a window: Add pack's
 * and Get more's AI tab. An Admin picks how many of each size and pays them
 * at once, through the same cart as Billing (applyAddOnChange, the plan's
 * tracking and brands left as they are). Starter is told Growth comes with more; every other
 * state says why it can't buy.
 */
export function TopUpPicker({
  onBought,
  showUsage,
  askAdmin = false,
}: {
  onBought?: () => void;
  /** Also says the AI usage each size adds. */
  showUsage?: boolean;
  /** Offers Ask your Admin to who can't buy, where the window has no such button itself. */
  askAdmin?: boolean;
}) {
  const t = useTranslations('aiUsage.getMoreWindow.topUp');
  const tPack = useTranslations('contentPack');
  const tPlan = useTranslations('settings.planAddOns');
  const packNames = usePackNames();
  // The request is Chat's (chat-access-requests.ts): none with Chat off.
  const canAsk = useChatAgentic() && askAdmin;
  const [read, setRead] = useState<PlanAddOnsRead | undefined>(undefined);
  const [counts, setCounts] = useState<PackCounts>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readPlanAddOns()
      .catch((): PlanAddOnsRead => ({ ok: false, failure: 'failed' }))
      .then((next) => {
        if (cancelled) return;
        setRead(next);
        // One of the middle size to start with, for who can buy it.
        if (next.ok && buyStateOf(next.addOns) === 'open') {
          const options = next.addOns.topUps;
          const middle = options[Math.floor(options.length / 2)];
          setCounts(middle ? { [middle.multiplier]: 1 } : {});
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!read) return <Skeleton className="h-24 w-full" />;
  if (!read.ok) return <p className="text-sm text-muted-foreground">{tPlan('readFailed')}</p>;
  const view = read.addOns;

  if (view.state === 'starter') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
        <span>{t('starter')}</span>
        <Link
          href="/dashboard/settings/billing"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {t('seeGrowth')}
        </Link>
      </div>
    );
  }

  const shownState = buyStateOf(view);
  const open = shownState === 'open';
  const cart = packCart(view.topUps, counts);
  const money = (cents: number) => formatPackPrice(cents, view.currency);

  function refusal(answer: AddOnChangeRefusal): string {
    const base = tPlan(`errors.${answer.failure === 'below_usage' ? 'failed' : answer.failure}`);
    return answer.message ? `${base} ${answer.message}` : base;
  }

  async function pay() {
    if (!cart.count) return;
    setBusy(true);
    // An answer that never came back may still have charged: said so, never "failed".
    const answer = await applyAddOnChange({
      trackingUnits: view.current.trackingUnits,
      extraBrands: view.current.extraBrands,
      packs: Object.fromEntries(cart.lines.map((l) => [l.pack.multiplier, l.count])),
      packsOnly: true,
    }).catch((): AddOnChangeRefusal => ({ ok: false, failure: 'unconfirmed' }));
    setBusy(false);
    setConfirming(false);
    if (answer.ok) {
      setMessage({ tone: 'ok', text: tPack(cart.count > 1 ? 'doneMore' : 'done') });
      onBought?.();
    } else {
      setMessage({ tone: 'error', text: refusal(answer) });
    }
  }

  return (
    <div className="space-y-4" data-slot="top-up-picker">
      {!open && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {tPlan(`states.${shownState}`)}
        </p>
      )}
      <ContentPackOptions
        topUps={view.topUps}
        currency={view.currency}
        counts={counts}
        disabled={!open || busy}
        showUsage={showUsage}
        onCount={(multiplier, count) => {
          setCounts((now) => ({ ...now, [multiplier]: count }));
          setConfirming(false);
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <ContentPackTerms renewsOn={view.renewsOn} />
        </div>
        {open && cart.count > 0 && !confirming && (
          <Button size="sm" data-action="topUp.buy" onClick={() => setConfirming(true)}>
            {t('pay', { price: money(cart.cents) })}
          </Button>
        )}
        {canAsk && shownState === 'not_admin' && (
          <AskAdminButton
            variant="default"
            asked={tPack('ask')}
            ruleKind="plan"
            ruleDetail={tPlan('states.not_admin')}
          />
        )}
      </div>

      {open && cart.count > 0 && confirming && (
        <div role="group" className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          {cart.count > 1 && (
            <p className="font-medium">
              {cart.lines.map((l) => packNames.counted(l.pack.multiplier, l.count)).join(', ')}
            </p>
          )}
          <p>{t('confirm', { price: money(cart.cents) })}</p>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirming(false)}
              disabled={busy}
            >
              {t('cancel')}
            </Button>
            <Button size="sm" data-action="topUp.pay" onClick={() => void pay()} disabled={busy}>
              {busy ? t('paying') : t('pay', { price: money(cart.cents) })}
            </Button>
          </div>
        </div>
      )}

      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'text-sm',
            message.tone === 'error'
              ? 'text-red-600 dark:text-red-400'
              : 'text-emerald-700 dark:text-emerald-400',
          )}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
