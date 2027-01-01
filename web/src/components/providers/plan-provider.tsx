'use client';

import { createContext, useContext } from 'react';
import { PLANS, type PlanId } from '@/config/plans';
import { clientSendingOffered, type ContractPlanId } from '@/lib/agency-plans';
import type { HandOverAccess } from '@/lib/hand-over';
import type { PlanOffer } from '@/lib/plan-offer';
import type { PlanEnd } from '@/lib/billing/tracking-stopped';
import { effectivePlanIdForBrand, isDemoSelected } from '@/lib/demo/demo-brand';
import { useBrandStore } from '@/stores/use-brand-store';

interface PlanContextValue {
  /**
   * The plan the brand on screen is shown with: the organization's, or
   * Growth's on the demo brand (effectivePlanIdForBrand), so the demo opens
   * the whole product. What it locks and marks follows this one.
   */
  planId: PlanId;
  /** The organization's own plan, whichever brand is on screen (Billing). */
  ownPlanId: PlanId;
  isCloud: boolean;
  /**
   * Effective API-model allowlist for the org, with Enterprise
   * `plan_overrides` already merged server-side (dashboard layout).
   * `null` means every model is allowed (self-host, or a plan without an
   * `allowedModels` restriction). Consumers must read this instead of the
   * static `PLANS[planId].limits.allowedModels`, which can't see
   * per-customer overrides.
   */
  allowedModelIds: string[] | null;
  /**
   * The engines a prompt may be set to where the plan has tracking slots
   * (00564): the platforms with slots, and ChatGPT Shopping. Null where the
   * plan's own list (or every engine) applies.
   */
  promptPlatformIds: string[] | null;
  /**
   * Whether the org's plan is active (or trialing). When it isn't, the
   * dashboard is read-only: every page opens, and an action opens the
   * upgrade dialog instead of running (useUpgradeGate). Always true
   * self-hosted.
   */
  subscriptionActive: boolean;
  /** Stripe's subscription status, for why it isn't active; null self-hosted. */
  subscriptionStatus: string | null;
  /**
   * When a canceled plan ends: it runs to the end of its paid period (00386),
   * and every page says so. Null when it renews, and self-hosted.
   */
  planEndsAt: string | null;
  /** When the trial ends, while the plan is a trial; null otherwise, and self-hosted. */
  trialEndsAt: string | null;
  /** The workspace's name, as the account menu says it; null where it isn't read. */
  workspaceName: string | null;
  /**
   * The organization's agency contract plan (00618, lib/agency-plans.ts),
   * which Billing and the account menu name instead of Enterprise; null
   * otherwise, and self-hosted.
   */
  contractPlan: ContractPlanId | null;
  /**
   * Whether the trial runs without a card (00582): its smaller limits, and
   * the band that offers to start the plan. False self-hosted.
   */
  noCardTrial: boolean;
  /** Whether that trial has a card saved for Starter at its end. */
  trialCardSaved: boolean;
  /**
   * Whether that trial was extended once with a card (00655): its larger
   * limits, and the offer to extend it gone.
   */
  trialExtended: boolean;
  /** The plan that trial is for (no_card_trial_plan); null for any other workspace. */
  trialPlan: 'starter' | 'growth' | null;
  /**
   * Once the plan isn't active: whether a free trial ended unpaid or the
   * plan did, and when, for the "tracking stopped" card (planEndOf). Null
   * while the plan is active, and self-hosted.
   */
  planEnd: PlanEnd | null;
  /**
   * How staff left an account a brand was handed over to, and until when its
   * trial is open (lib/hand-over.ts); null for any other.
   */
  handOver: { access: HandOverAccess; until: string | null } | null;
  /**
   * The only plans the workspace may see and buy, where staff set them
   * (lib/plan-offer.ts); null where it buys as everyone does.
   */
  offer: PlanOffer | null;
  /** What it bought from that offer; a deal's name is its plan's. Null for nothing yet. */
  boughtOffer: { name: string | null } | null;
}

const PlanContext = createContext<PlanContextValue>({
  planId: 'self_hosted',
  ownPlanId: 'self_hosted',
  isCloud: false,
  allowedModelIds: null,
  promptPlatformIds: null,
  subscriptionActive: true,
  subscriptionStatus: null,
  planEndsAt: null,
  trialEndsAt: null,
  workspaceName: null,
  contractPlan: null,
  noCardTrial: false,
  trialCardSaved: false,
  trialExtended: false,
  trialPlan: null,
  planEnd: null,
  handOver: null,
  offer: null,
  boughtOffer: null,
});

export function PlanProvider({
  planId,
  allowedModelIds = null,
  promptPlatformIds = null,
  subscriptionActive = true,
  subscriptionStatus = null,
  planEndsAt = null,
  trialEndsAt = null,
  workspaceName = null,
  contractPlan = null,
  noCardTrial = false,
  trialCardSaved = false,
  trialExtended = false,
  trialPlan = null,
  planEnd = null,
  handOver = null,
  offer = null,
  boughtOffer = null,
  children,
}: {
  planId: PlanId;
  allowedModelIds?: string[] | null;
  promptPlatformIds?: string[] | null;
  subscriptionActive?: boolean;
  subscriptionStatus?: string | null;
  planEndsAt?: string | null;
  trialEndsAt?: string | null;
  workspaceName?: string | null;
  contractPlan?: ContractPlanId | null;
  noCardTrial?: boolean;
  trialCardSaved?: boolean;
  trialExtended?: boolean;
  trialPlan?: 'starter' | 'growth' | null;
  planEnd?: PlanEnd | null;
  handOver?: PlanContextValue['handOver'];
  offer?: PlanOffer | null;
  boughtOffer?: PlanContextValue['boughtOffer'];
  children: React.ReactNode;
}) {
  const isCloud = process.env.NEXT_PUBLIC_IS_CLOUD === 'true';
  const effectivePlan: PlanId = isCloud ? planId : 'self_hosted';
  const demoSelected = useBrandStore(isDemoSelected);
  const shownPlan = effectivePlanIdForBrand(effectivePlan, isCloud && demoSelected);
  // The demo's plan brings its own model allow-list; the layout's is the
  // organization's (Enterprise overrides merged).
  const demoModels = PLANS[shownPlan].limits.allowedModels;
  const shownModels =
    shownPlan === effectivePlan ? allowedModelIds : demoModels ? [...demoModels] : null;

  return (
    <PlanContext.Provider
      value={{
        planId: shownPlan,
        ownPlanId: effectivePlan,
        isCloud,
        allowedModelIds: isCloud ? shownModels : null,
        // The demo brand shows its own plan's engines.
        promptPlatformIds: isCloud && shownPlan === effectivePlan ? promptPlatformIds : null,
        subscriptionActive: isCloud ? subscriptionActive : true,
        subscriptionStatus: isCloud ? subscriptionStatus : null,
        planEndsAt: isCloud ? planEndsAt : null,
        trialEndsAt: isCloud ? trialEndsAt : null,
        workspaceName,
        contractPlan: isCloud && effectivePlan === 'enterprise' ? contractPlan : null,
        noCardTrial: isCloud && noCardTrial,
        trialCardSaved: isCloud && noCardTrial && trialCardSaved,
        trialExtended: isCloud && noCardTrial && trialExtended,
        trialPlan: isCloud && noCardTrial ? trialPlan : null,
        planEnd: isCloud && !subscriptionActive ? planEnd : null,
        handOver: isCloud ? handOver : null,
        offer: isCloud ? offer : null,
        boughtOffer: isCloud ? boughtOffer : null,
      }}
    >
      {children}
    </PlanContext.Provider>
  );
}

export function usePlanContext() {
  return useContext(PlanContext);
}

/** Whether what sends work to clients shows (clientSendingOffered). */
export function useClientSending(): boolean {
  return clientSendingOffered(useContext(PlanContext));
}
