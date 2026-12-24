'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import { pickOnOpen } from '@/lib/brand-prompts-link';
import { sectionFromPath } from '@/lib/prompts-routes';
import { useBrandStore } from '@/stores/use-brand-store';
import { useUserRole } from '@/hooks/use-user-role';
import {
  getGettingStarted,
  skipGettingStarted,
  startGettingStarted,
} from '@/lib/actions/getting-started';
import { hideCard, showCard } from '@/lib/actions/user-brand-state';
import { isCardHidden } from '@/lib/user-brand-state';
import type { GettingStartedStatus, GettingStartedStep } from '@/lib/getting-started/steps';
import { Button } from '@/components/ui/button';
import { TodaySection } from './today-parts';
import { useTodayPart, type TodayVisit } from './use-today';

/** Steps the card lists at a time; Show all steps lists them all. */
const NEXT_STEPS = 2;

/** The card a person hides for themselves: user_brand_state.hidden (00529). */
const SETUP_CARD = 'setup';

/** Brings a hidden "Finish setting up" back, with how many steps are left. */
export interface SetupReopen {
  left: number;
  reopen: () => void;
}

/**
 * Finish setting up on Action Center › Today: the 7 set-up
 * steps (the AI traffic snippet, KPIs, competitors, topics, prompts, Search
 * Console and Analytics, and an online store's product feed), worked out
 * from the brand's data, so the steps a brand already did count. The next 2
 * open steps with how long each takes, Show all steps and Hide; gone once
 * all are done. Hide skips Getting started for
 * the brand when an admin or manager hides it, and hides the card for the
 * person otherwise (or when the brand can't be changed: read-only, demo).
 * While it is hidden with steps left, `onReopen` gets a way to bring it
 * back (Today's header link "Getting started · 3 steps left"): it shows the
 * person's card again and, for an admin or manager, runs Getting started
 * for the brand again. A brand's skip that the person can't undo offers none.
 * A brand added beside others asks its admins and managers first, as
 * Actions did ("Run Getting started for this brand?"). Every brand with
 * steps left sees it, unless Getting started was skipped before. Read
 * with Today's other parts, and again after an answer.
 */
export function SetupSection({
  brandId,
  read,
  brandName,
  visit,
  onDone,
  onReopen,
}: {
  brandId: string;
  /** The steps' read, started with Today's others; null until the day is known. */
  read: Promise<GettingStartedStatus | null> | null;
  brandName: string | null;
  visit: TodayVisit;
  /** Steps done, for today_viewed. */
  onDone?: (done: number | null) => void;
  /** While the card is hidden with steps left and the person can bring it back; else null. */
  onReopen?: (reopen: SetupReopen | null) => void;
}) {
  const t = useTranslations('actionCenter.today.setup');
  const tAsk = useTranslations('actionCenter.gettingStarted.secondBrand');
  const serverError = useServerErrorText();
  const { canManage } = useUserRole();
  const [version, setVersion] = useState(0);
  const [expanded, setExpanded] = useState(false);
  // Hidden or brought back during this visit, before the person's state is read again.
  const [hiddenNow, setHiddenNow] = useState<{
    brandId: string;
    by: 'brand' | 'person';
  } | null>(null);
  const [shownNow, setShownNow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useTodayPart(read, () => getGettingStarted(brandId), version);

  const status = load.status === 'ready' ? load.data : null;
  const done = status ? status.done : null;
  useEffect(() => {
    onDone?.(done);
  }, [done, onDone]);

  const state = visit.state;
  const hiddenHere = hiddenNow?.brandId === brandId ? hiddenNow.by : null;
  const personHidden =
    hiddenHere === 'person' ||
    (shownNow !== brandId && state ? isCardHidden(state.hidden, SETUP_CARD) : false);
  // A brand's skip undone here shows the card at once, while the steps read again.
  const brandSkipped = hiddenHere === 'brand' || (Boolean(status?.skipped) && shownNow !== brandId);
  const hidden = personHidden || brandSkipped;
  const left = status ? status.total - status.done : 0;
  // Only what the person can undo: a brand's skip is an admin's or manager's.
  const reopenable =
    Boolean(status) && state !== undefined && hidden && left > 0 && (!brandSkipped || canManage);

  const reopen = async () => {
    setBusy(true);
    try {
      if (brandSkipped) await startGettingStarted(brandId);
      if (personHidden) {
        const shown = await showCard(brandId, SETUP_CARD);
        if (!shown.ok) throw new Error('not shown');
      }
      track('today_setup_reopened', { by: brandSkipped ? 'brand' : 'person' });
      setHiddenNow(null);
      setShownNow(brandId);
      if (brandSkipped) setVersion((v) => v + 1);
    } catch (err) {
      toast.error(serverError(err, t('reopenFailed')));
    } finally {
      setBusy(false);
    }
  };
  // The header's link calls the latest reopen, with this render's state.
  const reopenRef = useRef(reopen);
  useEffect(() => {
    reopenRef.current = reopen;
  });
  useEffect(() => {
    if (!onReopen) return;
    onReopen(reopenable && !busy ? { left, reopen: () => void reopenRef.current() } : null);
  }, [onReopen, reopenable, busy, left]);
  useEffect(() => (onReopen ? () => onReopen(null) : undefined), [onReopen]);

  // Shown once both the steps and the person's state are read, so it never flickers away.
  if (!status || state === undefined || hidden) return null;
  if (status.done >= status.total) return null;

  const hide = async () => {
    setBusy(true);
    let by: 'brand' | 'person' = 'person';
    try {
      if (canManage) {
        try {
          await skipGettingStarted(brandId);
          by = 'brand';
        } catch {
          // Read-only or the demo brand: hidden for the person instead.
        }
      }
      if (by === 'person') {
        const kept = await hideCard(brandId, SETUP_CARD, null);
        if (!kept.ok) throw new Error('not kept');
      }
      track('today_setup_hidden', { by });
      setHiddenNow({ brandId, by });
    } catch (err) {
      toast.error(serverError(err, t('hideFailed')));
    } finally {
      setBusy(false);
    }
  };

  const answer = async (run: boolean) => {
    setBusy(true);
    try {
      if (run) await startGettingStarted(brandId);
      else await skipGettingStarted(brandId);
      setVersion((v) => v + 1);
    } catch (err) {
      toast.error(serverError(err, t('askFailed')));
    } finally {
      setBusy(false);
    }
  };

  const open = status.steps.filter((step) => step.state === 'new');
  const listed = expanded ? status.steps : open.slice(0, NEXT_STEPS);
  const brand = brandName ?? '';

  return (
    <TodaySection
      part="setup"
      title={t('title')}
      aside={
        <span className="text-[13px] text-muted-foreground">
          {t('count', { done: status.done, total: status.total })}
        </span>
      }
      dashed
    >
      <span
        className="block h-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={status.total}
        aria-valuenow={status.done}
        aria-label={t('count', { done: status.done, total: status.total })}
      >
        <span
          className="block h-1 bg-foreground"
          style={{ width: `${Math.round((status.done / status.total) * 100)}%` }}
        />
      </span>
      {status.asking && canManage ? (
        <div className="space-y-2 text-sm">
          <p className="font-medium">{tAsk('title', { brand })}</p>
          <p className="text-muted-foreground">{tAsk('body')}</p>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => void answer(true)}>
              {tAsk('run')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void answer(false)}>
              {tAsk('skip')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <ul className="space-y-2 text-sm">
            {listed.map((step) => (
              <SetupStep key={step.key} brandId={brandId} step={step} />
            ))}
          </ul>
          <div className="flex gap-3.5 text-[13px] text-muted-foreground">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="underline underline-offset-2 hover:text-foreground"
              aria-expanded={expanded}
            >
              {expanded ? t('showFewer') : t('showAll')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void hide()}
              title={canManage ? t('hideHintBrand') : t('hideHintPerson')}
              className="underline underline-offset-2 hover:text-foreground"
            >
              {t('hide')}
            </button>
          </div>
        </>
      )}
    </TodaySection>
  );
}

/**
 * One step, linked to its page. A step on the Prompts page (Topics, Prompt
 * Suggestions), whose address names no brand, picks the card's brand as it
 * opens, here or in a new tab, as every link to it for one brand does
 * (lib/brand-prompts-link.ts). A step whose data has a line says it
 * (step.detail): the snippet's first AI visit beside its title, and Turn on
 * conversions' AI visits of the last 7 days under it.
 */
function SetupStep({ brandId, step }: { brandId: string; step: GettingStartedStep }) {
  const t = useTranslations('actionCenter.today.setup');
  const tSteps = useTranslations('actionCenter.gettingStarted.steps');
  const format = useFormatter();
  const setActiveBrand = useBrandStore((s) => s.setActiveBrand);
  const finished = step.state === 'done' || step.state === 'skipped';
  const detail = step.detail ?? null;
  const pick = sectionFromPath(step.href) ? pickOnOpen(() => setActiveBrand(brandId)) : null;
  return (
    <li data-setup-step={step.key}>
      <Link
        href={step.href}
        onClick={() => {
          pick?.onClick();
          track('today_setup_step_clicked', { step: step.key });
        }}
        onAuxClick={pick?.onAuxClick}
        className={cn(
          'flex justify-between gap-2 hover:underline',
          finished && 'text-muted-foreground',
        )}
      >
        <span className="flex items-center gap-1.5">
          {finished && <Check className="h-3.5 w-3.5" aria-label={t(`state.${step.state}`)} />}
          {tSteps(`${step.key}.title`)}
          {detail?.kind === 'first_visit' && (
            <span className="text-muted-foreground" data-step-detail>
              {t('detail.firstVisit', {
                date: format.dateTime(new Date(detail.at), { month: 'short', day: 'numeric' }),
              })}
            </span>
          )}
        </span>
        <span className="shrink-0 text-muted-foreground">
          {finished ? t(`state.${step.state}`) : t(`minutes.${step.key}`)}
        </span>
      </Link>
      {detail?.kind === 'recent_visits' && (
        <p className="mt-0.5 text-[13px] text-muted-foreground" data-step-detail>
          {t('detail.recentVisits', { count: detail.count })}
        </p>
      )}
    </li>
  );
}
