'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Info } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DotBadge } from '@/components/ui/dot-badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PLANS, isSubscriptionActive, type PlanId, type PlanLimits } from '@/config/plans';
import { Link, useRouter } from '@/i18n/navigation';
import {
  CONTRACT_PLAN_IDS,
  contractPlanOverrides,
  isContractPlanId,
  type ContractPlanId,
} from '@/lib/agency-plans';
import {
  assignContractPlan,
  changeContractPlan,
  removeContractPlan,
  setAgencyPlans,
  startAccount,
  stopAccount,
  type StaffAccountResult,
} from '@/lib/actions/staff-accounts';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { setBrandStopped } from '@/lib/actions/staff-brand-stop';
import { saveAutomationSettings } from '@/lib/actions/staff-automation';
import { saveDailyRuns } from '@/lib/actions/staff-daily-runs';
import { saveWeeklyTracking } from '@/lib/actions/staff-weekly-tracking';
import { weeklyTrackingAllowed, type WeeklyTrackingOverride } from '@/lib/weekly-tracking';
import { DAILY_RUNS_CHOICES, dailyRunsAllowedOn } from '@/lib/daily-runs';
import type {
  AccountDetail,
  BrandUsage,
  DailyRunsState,
  StaffChange,
  WeeklyTrackingState,
} from '@/lib/staff-accounts';
import {
  AUTOMATION_JOBS,
  MAX_MONTHLY_CAP,
  NIGHTLY_DEMAND_PROMPTS,
  capFromInput,
  hasCap,
  type AutomationJobs,
} from '@/lib/staff-automation';
import { USAGE_DAYS } from '@/lib/staff-usage';
import { isOverrideKey } from '@/lib/staff-plan-overrides';
import { cn } from '@/lib/utils';
import { AccountStatusBadge, usePlanName } from '../_account-status';
import { StaffTitle } from '../_accounts-list';
import { Count, EstCost, useUsd } from '../_usage';
import { PlanLimitsCard, platformNames } from './_plan-limits';
import { SsoCard } from './_sso';
import type { SsoConnectionState } from '@/lib/staff-sso';
import type { StaffPitch } from '@/lib/staff-pitches';
import { writingFromStored, type PromptWritingState } from '@/lib/staff-prompt-writing';
import type { StaffSimulationState } from '@/lib/staff-simulation';
import type { AccountAccessState } from '@/lib/staff-account-access';
import { ACCESS_LEVELS, type AccessLevel } from '@/lib/staff-account-access';
import { handOverOf } from '@/lib/hand-over';
import { mayInviteAdmin, type AccountMember, type WaitingInvitation } from '@/lib/staff-members';
import { parseOffer, planOfferOf } from '@/lib/plan-offer';
import { AccountAccessCard } from './_account-access';
import { PlanOfferCard } from './_plan-offer';
import { PromptWritingCard } from './_prompt-writing';
import { FREE_DAYS, TRY_PROMPTS } from '@/lib/simulation/access';
import { SimulationCard } from './_simulation';
import { PitchProjectsCard } from './_pitch-projects';
import { BrandMoveDialog, InviteAdminCard } from './_brand-move';
import { MembersCard } from './_members';

/** The limits the Now / After table compares, in the mockup's order. */
const LIMIT_ROWS = [
  ['brands', 'maxBrands'],
  ['prompts', 'maxPrompts'],
  ['platforms', 'maxPlatforms'],
  ['aiUsage', 'improveMonthlyBudgetUsd'],
  ['briefs', 'maxBriefGenerations'],
  ['opportunities', 'maxOpportunitiesPerMonth'],
  ['siteAudits', 'maxSiteAudits'],
  ['volumeAnalyses', 'maxVolumeAnalyses'],
  ['runNow', 'maxDailyOnDemand'],
] as const satisfies readonly (readonly [string, keyof PlanLimits])[];

/** AI usage as the billing cards say it: a multiple of Starter's allowance. */
const aiMultiple = (usd: number) => Math.round(usd / PLANS.starter.limits.improveMonthlyBudgetUsd);

type Pending =
  | { mode: 'assign' | 'change'; preset: ContractPlanId }
  | { mode: 'remove' | 'stop' | 'start' };

/** The confirm window's words and button for each change. */
const CONFIRM_BUTTON = {
  assign: 'confirm.assign',
  change: 'confirm.change',
  remove: 'confirm.remove',
  stop: 'confirm.stop',
  start: 'confirm.start',
} as const;

/**
 * One workspace on the staff's Accounts page (00618), as the approved
 * mockup lays it out: Subscription and Agency plans side by side, what the
 * account and each brand used in the last USAGE_DAYS days and what it cost
 * us (00623), the contract plan, the staff's changes at the bottom. Assigning,
 * changing and removing a contract plan each ask for the account's name;
 * the agency plans switch (00621) changes at a click, as it charges nothing.
 * Stopping the whole account (00625) asks for its name too; starting it
 * again only to confirm. Below the brands, its automatic jobs (00631), saved
 * with one button, its runs per day (00638) and its weekly tracking (00659).
 */
export function AccountDetailView({
  account,
  automation,
  dailyRuns,
  weeklyTracking,
  sso,
  pitches = [],
  promptWriting = null,
  simulation = null,
  access = null,
  members = [],
  invitations = [],
  changes,
}: {
  account: AccountDetail;
  automation: AutomationJobs;
  dailyRuns: DailyRunsState;
  weeklyTracking: WeeklyTrackingState;
  sso: SsoConnectionState;
  /** Its pitch projects (00677), newest first. */
  pitches?: StaffPitch[];
  /** The prompts AI writes for it, and staff's settings for them (00765). */
  promptWriting?: PromptWritingState | null;
  /** Null while customer simulation is off. */
  simulation?: StaffSimulationState | null;
  /** What it may do; null where its plan decides. */
  access?: AccountAccessState | null;
  /** The people in it (00837), admins first. */
  members?: AccountMember[];
  /** Its invitations nobody has accepted yet. */
  invitations?: WaitingInvitation[];
  changes: StaffChange[];
}) {
  // Handed-over accounts only: the plans they may buy.
  const offer = planOfferOf(account.planOverrides);
  const t = useTranslations('staffAccounts');
  const tContract = useTranslations('contractPlans');
  const planName = usePlanName();
  const router = useRouter();
  const [preset, setPreset] = useState<ContractPlanId>(
    account.contractPlan === 'agency_10' ? 'agency_25' : 'agency_10',
  );
  const [customerId, setCustomerId] = useState(account.stripeCustomerId ?? '');
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The agency plans switch: shown at once, put back if the change fails.
  const [agencyPlans, setAgencyPlansShown] = useState(account.agencyPlans);
  const [switching, setSwitching] = useState(false);

  const count = (n: number) => (n < 0 ? t('unlimited') : formatNumber(n));
  const limitValue = (key: (typeof LIMIT_ROWS)[number][1], value: number) =>
    value < 0
      ? t('unlimited')
      : key === 'improveMonthlyBudgetUsd'
        ? t('contract.aiUsageValue', { count: aiMultiple(value) })
        : formatNumber(value);
  const after = contractPlanOverrides(preset);
  // The features a plan gives: an agency contract plan's are Growth's.
  const nowFeatures = account.contractPlan ? PLANS.growth.name : PLANS[account.planId].name;
  const since = changes.find(
    (change) =>
      change.action === 'contract_plan_assigned' || change.action === 'contract_plan_changed',
  );
  const otherPreset = CONTRACT_PLAN_IDS.find((id) => id !== account.contractPlan) ?? 'agency_25';

  function open(next: Pending) {
    setPending(next);
    setTyped('');
    setError(null);
  }

  async function toggleAgencyPlans() {
    const next = !agencyPlans;
    setSwitching(true);
    setAgencyPlansShown(next);
    try {
      const result = await setAgencyPlans(account.id, next);
      if (!result.ok) {
        setAgencyPlansShown(!next);
        toast.error(t(`errors.${result.reason}`));
        return;
      }
      toast.success(t(next ? 'done.agencyPlansOn' : 'done.agencyPlansOff'));
      router.refresh();
    } catch (err) {
      setAgencyPlansShown(!next);
      toast.error(t('errors.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSwitching(false);
    }
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      let result: StaffAccountResult;
      if (pending.mode === 'assign') {
        result = await assignContractPlan(account.id, pending.preset, customerId.trim(), typed);
      } else if (pending.mode === 'change') {
        result = await changeContractPlan(account.id, pending.preset, typed);
      } else if (pending.mode === 'stop') {
        result = await stopAccount(account.id, typed);
      } else if (pending.mode === 'start') {
        result = await startAccount(account.id);
      } else {
        result = await removeContractPlan(account.id, typed);
      }
      if (!result.ok) {
        setError(t(`errors.${result.reason}`));
        return;
      }
      toast.success(
        pending.mode === 'assign' || pending.mode === 'change'
          ? t(pending.mode === 'assign' ? 'done.assigned' : 'done.changed', {
              plan: tContract(pending.preset),
            })
          : t(
              pending.mode === 'stop'
                ? 'done.accountStopped'
                : pending.mode === 'start'
                  ? 'done.accountStarted'
                  : 'done.removed',
            ),
      );
      setPending(null);
      router.refresh();
    } catch (err) {
      setError(t('errors.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  const statusDate = account.subscriptionEndsAt
    ? account.cancelAtPeriodEnd
      ? t('subscription.ends', { date: formatDate(account.subscriptionEndsAt) })
      : account.status === 'trialing'
        ? t('subscription.trialEnds', { date: formatDate(account.subscriptionEndsAt) })
        : account.status === 'active'
          ? t('subscription.renews', { date: formatDate(account.subscriptionEndsAt) })
          : null
    : null;

  const nameTyped = typed.trim() !== '' && typed.trim() === account.name.trim();
  // Starting a stopped account again asks for no name: it only gives back what it had.
  const asksName = pending?.mode !== 'start';

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <StaffTitle title={account.name}>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <Link
            href="/dashboard/admin/accounts"
            className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            {t('back')}
          </Link>
          <span aria-hidden>·</span>
          <span>
            {account.ownerEmail
              ? t('ownerLine', { email: account.ownerEmail, count: account.memberCount })
              : t('noOwnerLine', { count: account.memberCount })}
          </span>
        </p>
      </StaffTitle>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card data-slot="staff-subscription">
          <CardHeader>
            <CardTitle>{t('subscription.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t('subscription.plan')}</dt>
              <dd>{planName(account.planId, account.contractPlan)}</dd>
              <dt className="text-muted-foreground">{t('subscription.status')}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <AccountStatusBadge
                  status={account.status}
                  endsAt={account.subscriptionEndsAt}
                  stoppedAt={account.stoppedAt}
                />
                {statusDate && <span className="text-muted-foreground">{statusDate}</span>}
              </dd>
              <dt className="text-muted-foreground">{t('subscription.stripeCustomer')}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {account.stripeCustomerId ? (
                  <>
                    <span className="font-mono text-xs">{account.stripeCustomerId}</span>
                    <a
                      href={`https://dashboard.stripe.com/customers/${encodeURIComponent(account.stripeCustomerId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm underline underline-offset-4"
                    >
                      {t('subscription.openInStripe')}
                    </a>
                  </>
                ) : (
                  <span className="text-muted-foreground">{t('none')}</span>
                )}
              </dd>
              <dt className="text-muted-foreground">{t('subscription.usage')}</dt>
              <dd className="tabular-nums">
                {t('subscription.usageValue', {
                  brands: formatNumber(account.brandsUsed),
                  brandLimit: count(account.brandLimit),
                  prompts: formatNumber(account.promptsUsed),
                  promptLimit: count(account.promptLimit),
                })}
              </dd>
            </dl>
          </CardContent>
        </Card>

        <Card data-slot="staff-agency-plans">
          <CardHeader>
            <CardTitle>{t('agencyPlans.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start gap-3">
              {/* Nothing is charged here: the customer buys a plan in Billing. */}
              <button
                type="button"
                role="switch"
                aria-checked={agencyPlans}
                aria-label={t('agencyPlans.toggle')}
                disabled={switching}
                onClick={() => void toggleAgencyPlans()}
                data-slot="staff-agency-plans-switch"
                className={cn(
                  'relative mt-0.5 h-[18px] w-[30px] shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60',
                  agencyPlans ? 'bg-foreground' : 'bg-muted-foreground/40',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'absolute top-0.5 size-3.5 rounded-full bg-background transition-[inset-inline-start]',
                    agencyPlans ? 'start-[14px]' : 'start-0.5',
                  )}
                />
              </button>
              <div>
                <p className="text-sm font-medium">{t('agencyPlans.toggle')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('agencyPlans.hint')}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t('agencyPlans.note')}</p>
          </CardContent>
        </Card>
      </div>

      <UsageCard account={account} />
      {members.length + invitations.length > 0 && (
        <MembersCard
          accountId={account.id}
          accountName={account.name}
          members={members}
          invitations={invitations}
          companySignIn={sso.connection !== null}
        />
      )}
      {mayInviteAdmin(members, handOverOf(account.planOverrides) !== null) && (
        <InviteAdminCard accountId={account.id} empty={members.length === 0} />
      )}
      {access && <AccountAccessCard accountId={account.id} access={access} />}
      {offer && <PlanOfferCard key={JSON.stringify(offer)} accountId={account.id} offer={offer} />}
      <BrandsCard account={account} />
      <PitchProjectsCard accountId={account.id} pitches={pitches} />
      <AutomationCard accountId={account.id} jobs={automation} />
      <DailyRunsCard accountId={account.id} planId={account.planId} state={dailyRuns} />
      <WeeklyTrackingCard accountId={account.id} planId={account.planId} state={weeklyTracking} />
      {promptWriting && <PromptWritingCard accountId={account.id} state={promptWriting} />}
      {simulation && <SimulationCard accountId={account.id} state={simulation} />}

      <Card data-slot="staff-contract-plan">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {t('contract.title')}
            <span title={t('contract.info')} aria-label={t('contract.info')}>
              <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
            </span>
            {account.contractPlan && (
              <Badge variant="default">{tContract(account.contractPlan)}</Badge>
            )}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t('contract.description')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {account.handMadeEnterprise ? (
            <p
              data-slot="staff-hand-made"
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
            >
              {t('contract.handMade')}
            </p>
          ) : account.contractPlan ? (
            <>
              <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
                {since && (
                  <>
                    <dt className="text-muted-foreground">{t('contract.since')}</dt>
                    <dd>
                      {t('contract.sinceValue', {
                        date: formatDate(since.createdAt),
                        email: since.staffEmail,
                      })}
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">{t('contract.stripeCustomer')}</dt>
                <dd className="font-mono text-xs">{account.stripeCustomerId ?? t('none')}</dd>
                <dt className="text-muted-foreground">{t('contract.limits')}</dt>
                <dd>
                  {t('contract.limitsValue', {
                    brands: count(account.limits.maxBrands),
                    prompts: count(account.limits.maxPrompts),
                    ai: aiMultiple(account.limits.improveMonthlyBudgetUsd),
                  })}
                </dd>
              </dl>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => open({ mode: 'change', preset: otherPreset })}
                >
                  {t('contract.changeTo', { plan: tContract(otherPreset) })}
                </Button>
                <Button variant="outline" size="sm" onClick={() => open({ mode: 'remove' })}>
                  {t('contract.remove')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <div
                  role="radiogroup"
                  aria-label={t('contract.presets')}
                  className="inline-flex gap-1 rounded-lg bg-transparent p-0.5 dark:bg-muted/40"
                >
                  {CONTRACT_PLAN_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={preset === id}
                      onClick={() => setPreset(id)}
                      className={cn(
                        'rounded-md px-3 py-1 text-sm transition-colors',
                        preset === id ? SEGMENT_ON : SEGMENT_OFF,
                      )}
                    >
                      {tContract(id)}
                    </button>
                  ))}
                </div>
                <div className="min-w-60 flex-1 space-y-1">
                  <Label htmlFor="staff-stripe-customer" className="text-xs text-muted-foreground">
                    {t('contract.stripeCustomer')}
                    {account.stripeCustomerId &&
                      customerId === account.stripeCustomerId &&
                      ` · ${t('contract.prefilled')}`}
                  </Label>
                  <Input
                    id="staff-stripe-customer"
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                    placeholder="cus_…"
                    className="font-mono"
                  />
                </div>
              </div>

              <table className="w-full max-w-xl text-sm" data-slot="staff-limits">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="py-1 text-start font-medium">{t('contract.limit')}</th>
                    <th className="py-1 text-end font-medium">{t('contract.now')}</th>
                    <th className="py-1 text-end font-medium">{t('contract.after')}</th>
                  </tr>
                </thead>
                <tbody>
                  {LIMIT_ROWS.map(([row, key]) => {
                    const now = account.limits[key];
                    const next = after[key];
                    const up = next !== now && (now >= 0 ? next > now : false);
                    return (
                      <tr key={row} className="border-t">
                        <td className="py-1.5">{t(`contract.rows.${row}`)}</td>
                        <td className="py-1.5 text-end tabular-nums">{limitValue(key, now)}</td>
                        <td
                          className={cn(
                            'py-1.5 text-end tabular-nums',
                            up && 'font-semibold text-emerald-700 dark:text-emerald-400',
                          )}
                        >
                          {limitValue(key, next)}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="border-t">
                    <td className="py-1.5">{t('contract.rows.features')}</td>
                    <td className="py-1.5 text-end">{nowFeatures}</td>
                    <td className="py-1.5 text-end">{PLANS.growth.name}</td>
                  </tr>
                </tbody>
              </table>

              <div className="flex justify-end">
                <Button size="sm" onClick={() => open({ mode: 'assign', preset })}>
                  {t('contract.assign', { plan: tContract(preset) })}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {(account.handMadeEnterprise || account.contractPlan) && <PlanLimitsCard account={account} />}
      <SsoCard accountId={account.id} brands={account.brandStates} state={sso} />

      <Card data-slot="staff-account-stop">
        <CardHeader>
          <CardTitle>{t('accountStop.title')}</CardTitle>
          {!account.stoppedAt && isSubscriptionActive(account.status) && (
            <p className="text-sm text-muted-foreground">{t('accountStop.description')}</p>
          )}
        </CardHeader>
        <CardContent>
          {account.stoppedAt ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p
                data-slot="staff-account-stopped-note"
                className="max-w-2xl rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
              >
                {t('accountStop.stopped', { date: formatDate(account.stoppedAt) })}
              </p>
              <Button
                variant="outline"
                size="sm"
                data-action="staff-account.start"
                onClick={() => open({ mode: 'start' })}
              >
                {t('accountStop.start')}
              </Button>
            </div>
          ) : isSubscriptionActive(account.status) ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                data-action="staff-account.stop"
                className="text-destructive hover:text-destructive"
                onClick={() => open({ mode: 'stop' })}
              >
                {t('accountStop.stop')}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('accountStop.readOnly')}</p>
          )}
        </CardContent>
      </Card>

      <Card data-slot="staff-changes">
        <CardHeader>
          <CardTitle>{t('log.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {changes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('log.empty')}</p>
          ) : (
            <ul className="divide-y text-sm">
              {changes.map((change) => (
                <li
                  key={change.id}
                  className="grid gap-1 py-2 sm:grid-cols-[9rem_14rem_1fr] sm:gap-3"
                >
                  <span className="text-muted-foreground">{formatDateTime(change.createdAt)}</span>
                  <span className="truncate">{change.staffEmail}</span>
                  <span>
                    <ChangeLine change={change} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={pending != null} onOpenChange={(next) => !next && !busy && setPending(null)}>
        {pending && (
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                {pending.mode === 'assign'
                  ? t('confirm.assignTitle', {
                      plan: tContract(pending.preset),
                      name: account.name,
                    })
                  : pending.mode === 'change'
                    ? t('confirm.changeTitle', {
                        plan: tContract(pending.preset),
                        name: account.name,
                      })
                    : t(
                        pending.mode === 'stop'
                          ? 'confirm.stopTitle'
                          : pending.mode === 'start'
                            ? 'confirm.startTitle'
                            : 'confirm.removeTitle',
                        { name: account.name },
                      )}
              </DialogTitle>
              <DialogDescription>
                {pending.mode === 'assign'
                  ? t('confirm.assignBody', {
                      plan: tContract(pending.preset),
                      customer: customerId.trim() || t('none'),
                    })
                  : pending.mode === 'change'
                    ? t('confirm.changeBody', { plan: tContract(pending.preset) })
                    : t(
                        pending.mode === 'stop'
                          ? 'confirm.stopBody'
                          : pending.mode === 'start'
                            ? 'confirm.startBody'
                            : 'confirm.removeBody',
                      )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              {asksName && (
                <>
                  <Label htmlFor="staff-confirm-name" className="text-sm text-muted-foreground">
                    {t('confirm.typeName')}
                  </Label>
                  <Input
                    id="staff-confirm-name"
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    placeholder={account.name}
                    aria-label={t('confirm.nameLabel')}
                    autoComplete="off"
                  />
                </>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setPending(null)}>
                {t('confirm.cancel')}
              </Button>
              <Button
                variant={
                  pending.mode === 'remove' || pending.mode === 'stop' ? 'destructive' : 'default'
                }
                disabled={(asksName && !nameTyped) || busy}
                onClick={() => void confirm()}
              >
                {busy ? t('confirm.working') : t(CONFIRM_BUTTON[pending.mode])}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

/**
 * The AI work that runs by itself for this account (00631, scale plan PR 6),
 * as the approved mockup lays it out: each job's last USAGE_DAYS days of AI
 * uses and cost where the ledger tells them apart, a monthly cap and an on
 * switch, saved together. Sentiment's switch turns every brand of the
 * account (one brand by itself is on the staff Sentiment page); Site Audit's
 * cap also counts the audits the customer starts.
 */
function AutomationCard({ accountId, jobs }: { accountId: string; jobs: AutomationJobs }) {
  const t = useTranslations('staffAccounts.automation');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const usd = useUsd();
  const [enabled, setEnabled] = useState(() =>
    Object.fromEntries(AUTOMATION_JOBS.map((job) => [job, jobs.settings[job].enabled])),
  );
  const [caps, setCaps] = useState(() =>
    Object.fromEntries(
      AUTOMATION_JOBS.map((job) => [job, jobs.settings[job].monthlyCap?.toString() ?? '']),
    ),
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    const settings: Record<string, { enabled: boolean; monthlyCap: number | null }> = {};
    for (const job of AUTOMATION_JOBS) {
      const monthlyCap = capFromInput(caps[job]);
      if (monthlyCap === undefined) {
        toast.error(t('invalidCap', { max: MAX_MONTHLY_CAP }));
        return;
      }
      settings[job] = { enabled: enabled[job], monthlyCap };
    }
    setSaving(true);
    try {
      const result = await saveAutomationSettings(accountId, settings);
      if (!result.ok) {
        toast.error(tErrors(result.reason));
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  const dash = <span className="text-muted-foreground">—</span>;

  return (
    <Card data-slot="staff-automation">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-baseline gap-x-2">
          {t('title')}
          <span className="text-sm font-normal text-muted-foreground">
            {t('subtitle', { days: USAGE_DAYS })}
          </span>
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.job')}</TableHead>
              <TableHead>{t('columns.runs')}</TableHead>
              <TableHead className="text-end">{t('columns.aiUses')}</TableHead>
              <TableHead className="text-end">{t('columns.estCost')}</TableHead>
              <TableHead>{t('columns.cap')}</TableHead>
              <TableHead className="text-end">{t('columns.on')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {AUTOMATION_JOBS.map((job) => {
              const usage = jobs.usage[job];
              const on = enabled[job];
              const { off, total } = jobs.sentimentBrands;
              return (
                <TableRow key={job} data-job={job}>
                  <TableCell className="whitespace-normal">
                    <p className="font-medium">{t(`jobs.${job}.name`)}</p>
                    {job === 'sentiment' && (
                      <Link
                        href="/dashboard/admin/sentiment"
                        className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                      >
                        {off > 0 ? t('sentimentOff', { off, total }) : t('jobs.sentiment.note')}
                      </Link>
                    )}
                    {job === 'site_audit' && (
                      <p className="text-xs text-muted-foreground">{t('jobs.site_audit.note')}</p>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal text-muted-foreground">
                    {t(`jobs.${job}.runs`, { prompts: NIGHTLY_DEMAND_PROMPTS })}
                  </TableCell>
                  <TableCell className="text-end">
                    {usage ? <Count value={usage.uses} /> : dash}
                  </TableCell>
                  <TableCell className="text-end">
                    {usage ? <span className="tabular-nums">{usd(usage.costUsd)}</span> : dash}
                  </TableCell>
                  <TableCell>
                    {hasCap(job) ? (
                      <Input
                        inputMode="numeric"
                        value={caps[job]}
                        onChange={(event) =>
                          setCaps((current) => ({ ...current, [job]: event.target.value }))
                        }
                        placeholder={t('noCap')}
                        aria-label={t('capLabel', { job: t(`jobs.${job}.name`) })}
                        className="h-8 w-20"
                        data-slot="staff-automation-cap"
                      />
                    ) : (
                      dash
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={t('switchLabel', { job: t(`jobs.${job}.name`) })}
                      disabled={saving}
                      onClick={() => setEnabled((current) => ({ ...current, [job]: !on }))}
                      data-slot="staff-automation-switch"
                      className={cn(
                        'relative inline-block h-[18px] w-[30px] shrink-0 rounded-full align-middle transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60',
                        on ? 'bg-foreground' : 'bg-muted-foreground/40',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'absolute top-0.5 size-3.5 rounded-full bg-background transition-[inset-inline-start]',
                          on ? 'start-[14px]' : 'start-0.5',
                        )}
                      />
                    </button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">{t('footer')}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={saving}
          onClick={() => void save()}
          data-action="staff-automation.save"
        >
          {saving ? t('saving') : t('save')}
        </Button>
      </CardContent>
    </Card>
  );
}

/** What the account used in the last USAGE_DAYS days, and what that cost us. */
function UsageCard({ account }: { account: AccountDetail }) {
  const t = useTranslations('staffAccounts.usage');
  const { usage } = account;
  const figures = [
    ['answers', usage.answers],
    ['aiUses', usage.aiUses],
    ['contentDrafts', usage.contentDrafts],
    ['opportunities', usage.opportunities],
    ['siteAudits', usage.siteAudits],
  ] as const;
  return (
    <Card data-slot="staff-usage">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {t('title', { days: USAGE_DAYS })}
          <span title={t('info')} aria-label={t('info')}>
            <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {figures.map(([key, value]) => (
            <div key={key} className="rounded-lg border px-3 py-2">
              <dt className="text-xs text-muted-foreground">{t(`figures.${key}`)}</dt>
              <dd className="mt-0.5 text-lg font-semibold">
                <Count value={value} />
              </dd>
            </div>
          ))}
          <div className="rounded-lg border bg-card px-3 py-2" data-slot="staff-usage-cost">
            <dt className="flex items-center gap-1 text-xs text-muted-foreground">
              {t('figures.estCost')}
              <span title={t('estCostInfo')} aria-label={t('estCostInfo')}>
                <Info className="h-3 w-3" aria-hidden />
              </span>
            </dt>
            <dd className="mt-0.5 text-lg">
              <EstCost value={usage.estCostUsd} strong />
            </dd>
          </div>
        </dl>
        {usage.estCostUsd === null && (
          <p className="mt-2 text-xs text-muted-foreground">{t('noRate')}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Each brand with its state and usage; what isn't tied to a brand last. */
/**
 * The account's brands with their usage, each one's state, and Stop / Start
 * again (00624): a stopped brand runs nothing that costs, and only staff
 * start it again. One question before either.
 */
function BrandsCard({ account }: { account: AccountDetail }) {
  const t = useTranslations('staffAccounts.brands');
  const tConfirm = useTranslations('staffAccounts.confirm');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [pending, setPending] = useState<{ brand: BrandUsage; stop: boolean } | null>(null);
  const [moving, setMoving] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirmStop() {
    const brandId = pending?.brand.id;
    if (!pending || !brandId) return;
    const { brand, stop } = pending;
    setBusy(true);
    try {
      const result = await setBrandStopped(account.id, brandId, stop);
      if (!result.ok) {
        toast.error(result.reason === 'not_found' ? t('notFound') : tErrors('invalid'));
        return;
      }
      toast.success(t(stop ? 'doneStopped' : 'doneStarted', { brand: brand.name ?? '' }));
      setPending(null);
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-slot="staff-brands">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-baseline gap-x-2">
          {t('title')}
          <span className="text-sm font-normal text-muted-foreground">
            {t('subtitle', { days: USAGE_DAYS })}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {account.brands.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.brand')}</TableHead>
                <TableHead className="text-end">{t('columns.prompts')}</TableHead>
                <TableHead className="text-end">{t('columns.answers')}</TableHead>
                <TableHead className="text-end">{t('columns.aiUses')}</TableHead>
                <TableHead className="text-end">{t('columns.content')}</TableHead>
                <TableHead className="text-end">{t('columns.siteAudits')}</TableHead>
                <TableHead className="text-end">{t('columns.estCost')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('actionsLabel')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {account.brands.map((brand) => (
                <TableRow
                  key={brand.id ?? 'not-tied'}
                  data-brand-id={brand.id ?? undefined}
                  className={brand.id === null ? 'text-muted-foreground' : undefined}
                >
                  <TableCell className={brand.id === null ? 'italic' : 'font-medium'}>
                    <span className="block">{brand.name ?? t('notTied')}</span>
                    {brand.id !== null && (
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs font-normal text-muted-foreground">
                        <DotBadge
                          tone={brand.stoppedAt ? 'red' : brand.active ? 'green' : 'muted'}
                          data-slot="staff-brand-state"
                        >
                          {brand.stoppedAt
                            ? t('stopped')
                            : brand.active
                              ? t('running')
                              : t('paused')}
                        </DotBadge>
                        {brand.stoppedAt && formatDate(brand.stoppedAt)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-end" data-slot="staff-brand-prompts">
                    {brand.id !== null && <Count value={brand.prompts} />}
                  </TableCell>
                  <TableCell className="text-end">
                    <Count value={brand.usage.answers} />
                    {brand.lastAnswerAt && (
                      <span
                        className="block whitespace-nowrap text-xs text-muted-foreground"
                        data-slot="staff-brand-last-answer"
                      >
                        {t('lastAnswer', { date: formatDate(brand.lastAnswerAt) })}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    <Count value={brand.usage.aiUses} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Count value={brand.usage.contentDrafts} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Count value={brand.usage.siteAudits} />
                  </TableCell>
                  <TableCell className="text-end">
                    <EstCost value={brand.usage.estCostUsd} />
                  </TableCell>
                  <TableCell className="text-end">
                    {brand.id !== null && (
                      <div className="flex flex-col items-end gap-2 xl:flex-row xl:justify-end">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-action="staff-brand.move"
                          onClick={() =>
                            setMoving({ id: brand.id as string, name: brand.name ?? '' })
                          }
                        >
                          {t('move')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-action={brand.stoppedAt ? 'staff-brand.start' : 'staff-brand.stop'}
                          onClick={() => setPending({ brand, stop: !brand.stoppedAt })}
                        >
                          {brand.stoppedAt ? t('start') : t('stop')}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {account.brands.some((b) => !b.active && b.usage.answers > 0) && (
          <p className="mt-3 text-xs text-muted-foreground" data-slot="staff-brands-note">
            {t('stoppedNote', { days: USAGE_DAYS })}
          </p>
        )}
      </CardContent>
      {moving && (
        <BrandMoveDialog accountId={account.id} brand={moving} onClose={() => setMoving(null)} />
      )}
      <Dialog open={pending !== null} onOpenChange={(open) => !open && !busy && setPending(null)}>
        <DialogContent data-slot="staff-brand-stop-dialog">
          <DialogHeader>
            <DialogTitle>
              {t(pending?.stop ? 'stopTitle' : 'startTitle', { brand: pending?.brand.name ?? '' })}
            </DialogTitle>
            <DialogDescription>{t(pending?.stop ? 'stopBody' : 'startBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              {tConfirm('cancel')}
            </Button>
            <Button
              type="button"
              variant={pending?.stop ? 'destructive' : 'default'}
              disabled={busy}
              onClick={() => void confirmStop()}
            >
              {busy ? tConfirm('working') : t(pending?.stop ? 'confirmStop' : 'confirmStart')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** One line of the staff's log, from the change's before and after. */
function ChangeLine({ change }: { change: StaffChange }) {
  const t = useTranslations('staffAccounts.log');
  const tAccounts = useTranslations('staffAccounts');
  const tLimits = useTranslations('staffAccounts.planLimits');
  const tContract = useTranslations('contractPlans');
  const { before = {}, after = {} } = change.details;
  const contractName = (value: unknown) =>
    isContractPlanId(value) ? tContract(value) : String(value ?? '—');
  const planName = (value: unknown) =>
    typeof value === 'string' && value in PLANS
      ? PLANS[value as PlanId].name
      : String(value ?? '—');
  if (change.action === 'contract_plan_assigned') {
    return t('assigned', {
      plan: contractName(after.contract_plan),
      customer: String(after.stripe_customer_id ?? '—'),
    });
  }
  if (change.action === 'agency_plans_turned_on') return t('agencyPlansOn');
  if (change.action === 'agency_plans_turned_off') return t('agencyPlansOff');
  if (change.action === 'brand_sentiment_turned_off') {
    return t('brandSentimentOff', { brand: String(after.brand_name ?? '—') });
  }
  if (change.action === 'brand_sentiment_turned_on') {
    return t('brandSentimentOn', { brand: String(after.brand_name ?? '—') });
  }
  if (change.action === 'brand_moved_out') {
    return t('brandMovedOut', { brand: String(after.brand_name ?? '—') });
  }
  if (change.action === 'brand_moved_in') {
    return t('brandMovedIn', { brand: String(after.brand_name ?? '—') });
  }
  if (change.action === 'member_invited') return t('memberInvited');
  if (change.action === 'member_removed') {
    return t('memberRemoved', { person: change.person ?? '—' });
  }
  if (change.action === 'brand_stopped') {
    return t('brandStopped', { brand: String(after.brand_name ?? '—') });
  }
  if (change.action === 'brand_started') {
    return t('brandStarted', { brand: String(after.brand_name ?? '—') });
  }
  if (
    change.action === 'pitch_extended' ||
    change.action === 'pitch_ended' ||
    change.action === 'pitch_deleted'
  ) {
    const key =
      change.action === 'pitch_extended'
        ? 'pitchExtended'
        : change.action === 'pitch_ended'
          ? 'pitchEnded'
          : 'pitchDeleted';
    const until = typeof after.expires_at === 'string' ? formatDate(after.expires_at) : '—';
    return t(key, { brand: String(after.brand_name ?? '—'), date: until });
  }
  if (change.action === 'account_stopped') {
    return t('accountStopped', { status: String(before.subscription_status ?? '—') });
  }
  if (change.action === 'account_access_changed') {
    const level = (value: unknown) =>
      (ACCESS_LEVELS as readonly unknown[]).includes(value)
        ? tAccounts(`access.levels.${value as AccessLevel}`)
        : '—';
    return t('accessChanged', { from: level(before.access), to: level(after.access) });
  }
  if (change.action === 'plan_offer_changed') {
    const offer = parseOffer(after.offer);
    const names = [
      ...(offer?.deal ? [offer.deal.name] : []),
      ...(offer?.plans ?? []).map((id) => PLANS[id].name),
    ];
    return names.length ? t('offerChanged', { plans: names.join(', ') }) : t('offerNone');
  }
  if (change.action === 'automation_settings_changed') return t('automationChanged');
  if (change.action === 'weekly_tracking_changed') {
    const side = (value: unknown) =>
      value === 'on' || value === 'off' ? value : ('plan' as const);
    return t('weeklyTrackingChanged', {
      from: side(before.weekly_tracking),
      to: side(after.weekly_tracking),
    });
  }
  if (change.action === 'simulation_allowance_changed') {
    const side = (value: unknown) => (typeof value === 'number' ? value : -1);
    const count = side(after.monthly_prompts);
    if (typeof after.free_from === 'string') {
      const until = new Date(Date.parse(after.free_from) + FREE_DAYS * 86_400_000).toISOString();
      return t('simulationFree', { count, date: formatDate(until) });
    }
    if (typeof after.deal === 'number') return t('simulationDeal', { count: after.deal });
    if (after.by_hand) {
      if (count < 0)
        return t('simulationTry', {
          count: typeof after.trial === 'number' ? after.trial : TRY_PROMPTS,
        });
      return count ? t('simulationPaying', { count }) : t('simulationClosed');
    }
    return t('simulationChanged', {
      from: side(before.monthly_prompts),
      to: side(after.monthly_prompts),
    });
  }
  if (change.action === 'prompt_writing_changed') {
    // The settings as the card sent them, `extra` a number: not as the column keeps it.
    const side = (value: unknown) => {
      const { enabled, monthly } = writingFromStored(value);
      const extra = (value as { extra?: unknown } | null)?.extra;
      return { enabled, monthly: monthly ?? -1, extra: typeof extra === 'number' ? extra : 0 };
    };
    const from = side(before.prompt_writing);
    const to = side(after.prompt_writing);
    return [
      ...(from.enabled !== to.enabled
        ? [t(to.enabled ? 'promptWritingOn' : 'promptWritingOff')]
        : []),
      ...(from.monthly !== to.monthly
        ? [t('promptWritingMonthly', { from: from.monthly, to: to.monthly })]
        : []),
      ...(from.extra !== to.extra
        ? [t('promptWritingExtra', { from: from.extra, to: to.extra })]
        : []),
    ].join(' · ');
  }
  if (change.action === 'daily_runs_changed') {
    const runs = (value: unknown) => (typeof value === 'number' && value > 1 ? value : 1);
    return t('dailyRunsChanged', {
      from: runs(before.max_daily_runs),
      to: runs(after.max_daily_runs),
    });
  }
  if (
    change.action === 'sso_connected' ||
    change.action === 'sso_changed' ||
    change.action === 'sso_disconnected'
  ) {
    const side = change.action === 'sso_disconnected' ? before : after;
    const domains = Array.isArray(side.domains) ? side.domains.join(', ') : '—';
    const key =
      change.action === 'sso_connected'
        ? 'ssoConnected'
        : change.action === 'sso_changed'
          ? 'ssoChanged'
          : 'ssoDisconnected';
    return t(key, { domains });
  }
  if (change.action === 'account_started') {
    return t('accountStarted', { status: String(after.subscription_status ?? '—') });
  }
  if (change.action === 'plan_limit_changed') {
    const key = Object.keys(after)[0];
    if (key === 'allowedScrapers') {
      const names = (value: unknown) =>
        Array.isArray(value) ? platformNames(value) : t('planDefault');
      return t('limitChanged', {
        limit: tLimits('rows.maxPlatforms'),
        from: names(before[key]),
        to: names(after[key]),
      });
    }
    const limit =
      isOverrideKey(key) || key === 'maxPlatforms' ? tLimits(`rows.${key}`) : String(key ?? '—');
    const shown = (value: unknown) =>
      typeof value !== 'number'
        ? t('planDefault')
        : value < 0
          ? tAccounts('unlimited')
          : formatNumber(value);
    return t('limitChanged', { limit, from: shown(before[key]), to: shown(after[key]) });
  }
  if (change.action === 'contract_plan_changed') {
    return t('changed', {
      from: contractName(before.contract_plan),
      to: contractName(after.contract_plan),
    });
  }
  return t('removed', { from: contractName(before.contract_plan), to: planName(after.plan) });
}

/**
 * Runs per day (00638): off unless the customer asks. Staff turn it on for
 * a Growth or Enterprise account and pick the most runs a prompt can have;
 * the customer's Admins and Managers then choose each prompt's runs. Each
 * change saves at once. Turning it off or lowering it brings the prompts
 * above it down at once; nothing is deleted.
 */
function DailyRunsCard({
  accountId,
  planId,
  state,
}: {
  accountId: string;
  planId: PlanId;
  state: DailyRunsState;
}) {
  const t = useTranslations('staffAccounts.dailyRuns');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [allowance, setAllowance] = useState(state.allowance);
  const [saving, setSaving] = useState(false);
  const allowed = dailyRunsAllowedOn(planId);
  const on = allowance > 1;

  async function save(next: number) {
    const before = allowance;
    setAllowance(next);
    setSaving(true);
    try {
      const result = await saveDailyRuns(accountId, next);
      if (!result.ok) {
        setAllowance(before);
        toast.error(result.reason === 'plan' ? t('planOnly') : tErrors(result.reason));
        return;
      }
      toast.success(next > 1 ? t('saved', { runs: next }) : t('turnedOff'));
      router.refresh();
    } catch (err) {
      setAllowance(before);
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="staff-daily-runs">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>{t('title')}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={t('toggle')}
            disabled={saving || (!allowed && !on)}
            onClick={() => void save(on ? 1 : DAILY_RUNS_CHOICES[0])}
            data-slot="staff-daily-runs-switch"
            className={cn(
              'relative mt-0.5 h-[18px] w-[30px] shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
              on ? 'bg-foreground' : 'bg-muted-foreground/40',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'absolute top-0.5 size-3.5 rounded-full bg-background transition-[inset-inline-start]',
                on ? 'start-[14px]' : 'start-0.5',
              )}
            />
          </button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!allowed && !on ? (
          <p className="text-sm text-muted-foreground">{t('planOnly')}</p>
        ) : (
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t('most')}</p>
              <div className="mt-1.5 flex gap-1.5" role="group" aria-label={t('most')}>
                {DAILY_RUNS_CHOICES.map((runs) => (
                  <button
                    key={runs}
                    type="button"
                    disabled={saving || !on || !allowed}
                    aria-pressed={allowance === runs}
                    onClick={() => void save(runs)}
                    className={cn(
                      'h-7 min-w-8 rounded-full px-2.5 text-xs tabular-nums disabled:cursor-not-allowed',
                      allowance === runs ? SEGMENT_ON : SEGMENT_OFF,
                      !on && 'opacity-50',
                    )}
                  >
                    {runs}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t('inUse')}</p>
              <p className="mt-1.5 text-sm">
                {t('inUseLine', {
                  prompts: formatNumber(state.promptsOnMore),
                  locations: formatNumber(state.extraLocations),
                })}
              </p>
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t('note')}</p>
      </CardContent>
    </Card>
  );
}

/** The choices on the weekly tracking card, in order. */
const WEEKLY_CHOICES = ['plan', 'on', 'off'] as const;
type WeeklyChoice = (typeof WEEKLY_CHOICES)[number];

/**
 * Weekly tracking (00659), as the approved mockup lays it out: follow the
 * plan (Growth and Enterprise have it), on, or off, with its weekly prompts
 * now. Taking it away moves every weekly prompt back to daily, saved at a
 * click like the runs per day.
 */
function WeeklyTrackingCard({
  accountId,
  planId,
  state,
}: {
  accountId: string;
  planId: PlanId;
  state: WeeklyTrackingState;
}) {
  const t = useTranslations('staffAccounts.weeklyTracking');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [choice, setChoice] = useState<WeeklyChoice>(state.override ?? 'plan');
  const [saving, setSaving] = useState(false);
  const planHas = weeklyTrackingAllowed(PLANS[planId], null);

  async function save(next: WeeklyChoice) {
    const before = choice;
    setChoice(next);
    setSaving(true);
    try {
      const result = await saveWeeklyTracking(accountId, next);
      if (!result.ok) {
        setChoice(before);
        toast.error(tErrors(result.reason));
        return;
      }
      const override: WeeklyTrackingOverride = next === 'plan' ? null : next;
      toast.success(weeklyTrackingAllowed(PLANS[planId], override) ? t('savedOn') : t('savedOff'));
      router.refresh();
    } catch (err) {
      setChoice(before);
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="staff-weekly-tracking">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t('allowed')}</p>
            <div className="mt-1.5 flex gap-1.5" role="group" aria-label={t('allowed')}>
              {WEEKLY_CHOICES.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={saving}
                  aria-pressed={choice === id}
                  onClick={() => void save(id)}
                  data-choice={id}
                  className={cn(
                    'h-7 rounded-full px-2.5 text-xs disabled:cursor-not-allowed',
                    choice === id ? SEGMENT_ON : SEGMENT_OFF,
                  )}
                >
                  {id === 'plan' ? t('planDefault', { on: planHas ? 'on' : 'off' }) : t(id)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t('inUse')}</p>
            <p className="mt-1.5 text-sm">
              {t('inUseLine', {
                prompts: formatNumber(state.weeklyPrompts),
                locations: formatNumber(state.planLocations),
              })}
            </p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t('note')}</p>
      </CardContent>
    </Card>
  );
}
