'use client';

import { createContext, useContext, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/**
 * Settings › Integrations' cards say each integration's state, read from the
 * same data its own panel reads: the panel reports it here as it reads, and
 * its card on the page shows it. Nothing is read twice.
 *
 *   checking        still reading
 *   unavailable     its read failed or timed out
 *   no_brand        no brand picked
 *   connected       connected and working (`label`: its own word, as "On")
 *   not_connected   nothing connected yet
 *   not_configured  this server has no credentials for it
 *   soon            Ansvisor Cloud has no credentials for it yet: nothing the reader can fix
 *   attention       connected, but it needs someone ("Token refused", "Pick a channel")
 *   off             off for a reason it names ("Off for this brand")
 *   locked          the plan doesn't have it (`label`: the plan's name)
 *   manual          set up by hand: there is no API
 *   empty           nothing in it yet (the product catalog)
 */
export type IntegrationStateKind =
  | 'checking'
  | 'unavailable'
  | 'no_brand'
  | 'connected'
  | 'not_connected'
  | 'not_configured'
  | 'soon'
  | 'attention'
  | 'off'
  | 'locked'
  | 'manual'
  | 'empty';

export interface IntegrationReport {
  state: IntegrationStateKind;
  /** The badge's own words in place of the state's ("Token refused", "Growth"). */
  label?: string | null;
  /** A short line beside it: "Site: Acme · Blog Posts", "#ai-alerts". */
  meta?: string | null;
}

/** Where a panel's report goes: the page's cards, by the integration's key. */
export interface IntegrationReporter {
  report: (key: string, report: IntegrationReport | null) => void;
  /** A line a part of the panel adds (Search Console's "2 of 5 brands mapped"). */
  meta: (key: string, meta: string | null) => void;
}

export const IntegrationReportContext = createContext<IntegrationReporter | null>(null);

/**
 * A panel's state for its card, each time it changes; nothing outside
 * Settings › Integrations (no reporter), and the card goes back to
 * checking when the panel goes.
 */
export function useReportIntegration(key: string, report: IntegrationReport | null) {
  const reporter = useContext(IntegrationReportContext);
  const state = report?.state ?? null;
  const label = report?.label ?? null;
  const meta = report?.meta ?? null;
  useEffect(() => {
    if (!reporter) return;
    reporter.report(key, state ? { state, label, meta } : null);
    return () => reporter.report(key, null);
  }, [reporter, key, state, label, meta]);
}

/** A part of a panel's line for its card. */
export function useReportIntegrationMeta(key: string, meta: string | null) {
  const reporter = useContext(IntegrationReportContext);
  useEffect(() => {
    if (!reporter) return;
    reporter.meta(key, meta);
    return () => reporter.meta(key, null);
  }, [reporter, key, meta]);
}

/** How a state reads on its card: green, amber, or quiet. */
export type IntegrationTone = 'ok' | 'warn' | 'off';
/** The card's action word. */
export type IntegrationAction = 'manage' | 'connect' | 'addFeed' | 'details';

const TONES: Record<IntegrationStateKind, IntegrationTone> = {
  checking: 'off',
  unavailable: 'off',
  no_brand: 'off',
  connected: 'ok',
  not_connected: 'off',
  not_configured: 'warn',
  soon: 'off',
  attention: 'warn',
  off: 'off',
  locked: 'off',
  manual: 'off',
  empty: 'off',
};

const ACTIONS: Record<IntegrationStateKind, IntegrationAction> = {
  checking: 'details',
  unavailable: 'details',
  no_brand: 'details',
  connected: 'manage',
  not_connected: 'connect',
  not_configured: 'details',
  soon: 'details',
  attention: 'manage',
  off: 'details',
  locked: 'details',
  manual: 'details',
  empty: 'addFeed',
};

/** A report's tone and action word; a card with no report yet is checking. */
export function presentReport(report: IntegrationReport | null): {
  tone: IntegrationTone;
  action: IntegrationAction;
} {
  const state = report?.state ?? 'checking';
  return { tone: TONES[state], action: ACTIONS[state] };
}

/**
 * A report as this install shows it. On Ansvisor Cloud nobody reading the page can set the
 * server's credentials, so an integration without them is on its way there, not misconfigured.
 */
export function reportForInstall(
  report: IntegrationReport | null,
  isCloud: boolean,
): IntegrationReport | null {
  return isCloud && report?.state === 'not_configured' ? { state: 'soon' } : report;
}

/** Whether a card counts as connected (the Connected filter). */
export function isConnectedReport(report: IntegrationReport | null): boolean {
  return report?.state === 'connected';
}

/** A card's meta line: the panel's own, else a part's ("2 of 5 brands mapped"), else none. */
export function metaOf(report: IntegrationReport | null, partMeta: string | null): string | null {
  if (report?.meta) return report.meta;
  if (report?.state === 'not_configured') return null;
  return report?.state === 'connected' ? partMeta : null;
}

/** The status badge: the report's own word, or its state's. */
export function IntegrationStatusBadge({
  report,
  className,
}: {
  report: IntegrationReport | null;
  className?: string;
}) {
  const t = useTranslations('settings.integrationCards.status');
  const state = report?.state ?? 'checking';
  const { tone } = presentReport(report);
  return (
    <Badge
      variant="outline"
      data-slot="integration-status"
      data-state={state}
      data-tone={tone}
      className={cn(
        'shrink-0',
        tone === 'ok' &&
          'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
        tone === 'warn' && 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
        tone === 'off' && 'bg-muted text-muted-foreground',
        className,
      )}
    >
      {report?.label || t(state)}
    </Badge>
  );
}
