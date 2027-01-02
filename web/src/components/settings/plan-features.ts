'use client';

import { useTranslations } from 'next-intl';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useSimulationOn } from '@/components/providers/menu-access-provider';
import { PLANS, isCloud, type PlanId } from '@/config/plans';
import { contentEstimate } from '@/lib/billing/content-estimate';
import { EARLY_ACCESS } from '@/lib/simulation/access';
import { MONTHLY_SIMULATED_PROMPTS } from '@/lib/simulation/allowance';

export interface PlanFeature {
  text: string;
  /**
   * The line's own key, for a line every language words its own way: the
   * cards compare lines by it (else by text), so "Everything in {plan}"
   * leaves out the same lines in every language.
   */
  id?: PlanLine;
  /** A longer word on it, shown on hover. */
  hint?: string;
  /** The plan can grow it with add-ons (00546): Growth's brands, prompts and AI usage. */
  expandable?: boolean;
}

/**
 * The plan cards' worded lines, each a key of settings.planCards.lines: one
 * string a key, so every language shows its own (a list in the messages
 * would show English, as only strings are taken over English).
 */
export type PlanLine =
  | 'chatAgents'
  | 'fullAuto'
  | 'mcpApi'
  | 'multiRegion'
  | 'whiteLabel'
  | 'lookerStudio'
  | 'customStart'
  | 'allEngines'
  | 'unlimitedContent'
  | 'ssoSupport'
  | 'invoiceApi'
  | 'ownKeys'
  | 'activityLog';

/** What a plan adds after its numbers, as the pricing page lists it. */
const PLAN_EXTRAS: Partial<Record<PlanId, readonly PlanLine[]>> = {
  starter: ['mcpApi'],
  growth: ['multiRegion', 'whiteLabel', 'lookerStudio'],
};

/** A plan's Chat points, with the new Chat on (chatMetered): Full auto from Growth up. */
const PLAN_EXTRAS_CHAT: Partial<Record<PlanId, readonly PlanLine[]>> = {
  starter: ['chatAgents'],
  growth: ['chatAgents', 'fullAuto'],
};

/** The custom (Enterprise) plan's points, from the pricing page. */
export const CUSTOM_PLAN_LINES: readonly PlanLine[] = [
  'customStart',
  'allEngines',
  'unlimitedContent',
  'ssoSupport',
  'invoiceApi',
  'ownKeys',
  // Settings › Activity log (00602): Enterprise and the agency plans (owner, 2026-12-26).
  'activityLog',
];

/** The custom plan's Chat points with the new Chat on: Growth's, so its card has them in "Everything in Growth". */
export const CUSTOM_PLAN_LINES_CHAT: readonly PlanLine[] = ['chatAgents', 'fullAuto'];

/** Worded lines as a card's features, in the interface language. */
export function usePlanLines(): (lines: readonly PlanLine[]) => PlanFeature[] {
  const t = useTranslations('settings.planCards.lines');
  return (lines) => lines.map((id) => ({ id, text: t(id) }));
}

/** The plans whose card says about how many pages its AI usage writes or optimizes. */
const ESTIMATED_PLANS: readonly PlanId[] = ['starter', 'growth'];

/**
 * How many prompts a plan simulates a month, as its card says it; nothing
 * with the customer simulation off (SIMULATION_ENABLED) or for a plan
 * without a number of its own.
 */
export function useSimulatedPromptsLine(): (
  plan: PlanId | keyof typeof MONTHLY_SIMULATED_PROMPTS,
) => string[] {
  const t = useTranslations('handOver.offer');
  // In early access no plan has it by itself: nothing to say of one.
  const on = useSimulationOn() && !(isCloud() && EARLY_ACCESS);
  return (plan) => {
    const numbers: Partial<Record<string, number>> = MONTHLY_SIMULATED_PROMPTS;
    const count = on ? numbers[plan] : undefined;
    return count ? [t('simulatedPrompts', { count })] : [];
  };
}

/** The plans whose brands, prompts and AI usage can be grown with add-ons. */
const EXPANDABLE_PLANS: readonly PlanId[] = ['growth'];

/** A plan's monthly AI allowance as a multiple of Starter's; null when either has none. */
export function aiUsageMultiple(planId: PlanId): number | null {
  const starterAi = PLANS.starter.limits.improveMonthlyBudgetUsd;
  const planAi = PLANS[planId].limits.improveMonthlyBudgetUsd;
  return starterAi > 0 && planAi > 0 ? Math.round(planAi / starterAi) : null;
}

/**
 * Whether the plan cards speak of the new Chat (chatMetered): as the AI
 * usage read says, and where none is read, with no plan active yet
 * (onboarding's plan step, Choose a plan once one ended, the demo's and the
 * trial's offers), as the workspace's CHAT_AGENTIC flag does: the flag the
 * server's chatMetered follows.
 */
export function usePlanCardsChatMetered(): boolean {
  const chatAgentic = useChatAgentic();
  return useAiUsage().usage?.chatMetered ?? chatAgentic;
}

/**
 * A plan card's list, as the pricing page puts it: brands, seats, prompts,
 * the answer engines it tracks, content briefs and site audits a month,
 * AI usage as a multiple of Starter's, then what the plan adds. Billing's
 * cards and the plan dialog show the same list. With the new Chat on
 * (chatMetered), AI usage's hint says Chat and agents draw on it, own keys
 * are Enterprise's (ownKeyAllowed), and the plan's Chat points (Full auto
 * from Growth up) come before what else it adds. With the customer
 * simulation on, how many prompts it simulates a month.
 */
export function usePlanFeatures(): (planId: PlanId) => PlanFeature[] {
  const tCards = useTranslations('settings.planCards');
  const chatMetered = usePlanCardsChatMetered();
  const planLines = usePlanLines();
  const simulated = useSimulatedPromptsLine();
  return (planId) => {
    const { limits } = PLANS[planId];
    const aiUsage = aiUsageMultiple(planId);
    const expandable = EXPANDABLE_PLANS.includes(planId);
    const items: PlanFeature[] = [
      {
        text:
          limits.maxBrands === -1
            ? tCards('unlimitedBrands')
            : tCards('brands', { count: limits.maxBrands }),
        expandable,
      },
      {
        text:
          limits.maxTeamMembers === -1
            ? tCards('unlimitedSeats')
            : tCards('seats', { count: limits.maxTeamMembers }),
      },
      { text: tCards('prompts', { count: limits.maxPrompts }), expandable },
      // How many AI platforms it tracks, the platforms named on hover.
      { text: tCards(`${planId}.engines`), hint: tCards(`${planId}.enginesHint`) },
      { text: tCards('briefs', { count: limits.maxBriefGenerations }) },
      { text: tCards('audits', { count: limits.maxSiteAudits }) },
      ...simulated(planId).map((text) => ({ text })),
    ];
    return [
      ...items,
      ...(aiUsage
        ? [
            {
              text: tCards('aiUsage', { count: aiUsage }),
              hint: tCards(chatMetered ? 'aiUsageHintChat' : 'aiUsageHint'),
              expandable,
            },
          ]
        : []),
      ...(aiUsage && ESTIMATED_PLANS.includes(planId)
        ? [
            {
              text: tCards('contentEstimate', { ...contentEstimate(aiUsage) }),
              hint: tCards('contentEstimateHint'),
            },
          ]
        : []),
      ...planLines(chatMetered ? (PLAN_EXTRAS_CHAT[planId] ?? []) : []),
      ...planLines(PLAN_EXTRAS[planId] ?? []),
    ];
  };
}
