import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Pointing admins to conversion setup (conversion setup, part 5; mockup
 * conversion-setup-1213 §4, owner 2026-12-13). Once the tracking snippet
 * sees AI visits and the brand has no way of measuring customers from them
 * ready, its admins and managers are shown how to set one up: a set-up step
 * in Getting started and the Playbook, a line on Today and one in the
 * weekly summary e-mail. Once a source is ready, all of it goes.
 *
 * Whether a source is ready is the database's answer (conversion_setup_facts,
 * 00617), never worked out here: a new way of measuring (a thank-you page, a
 * test conversion) joins that function, and every place that reads it
 * follows. This module reads it and decides who sees what. The API server's
 * weekly summary follows the same rule (lib/notifications/conversion-setup.js).
 */

/** The ways of measuring customers from AI visits the database checks (00617). */
export const CONVERSION_SOURCES = [
  'conversions',
  'google_analytics',
  'hubspot',
  'shopify',
] as const;
export type ConversionSource = (typeof CONVERSION_SOURCES)[number];

export interface ConversionSetup {
  /** The tracking snippet's first AI visit (ISO), null before any. */
  firstVisitAt: string | null;
  /** AI visits in the last 7 days, as AI Traffic counts visits. */
  visits7d: number;
  /** Each way, ready or not. */
  sources: Record<ConversionSource, boolean>;
  /** A way is ready: the database's answer. */
  ready: boolean;
}

/**
 * Where setup lives: AI Traffic › Revenue ledger, which lists every way of
 * filling it, each with its state and its button (Brand settings › Tracking
 * for conversions, Settings › Integrations for Google Analytics and HubSpot).
 */
export const CONVERSION_SETUP_HREF = '/dashboard/traffic?tab=conversions';

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** conversion_setup_facts' jsonb, or null for a brand the caller can't see. */
export function parseConversionSetup(raw: unknown): ConversionSetup | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const given = (r.sources && typeof r.sources === 'object' ? r.sources : {}) as Record<
    string,
    unknown
  >;
  const sources = Object.fromEntries(
    CONVERSION_SOURCES.map((source) => [source, given[source] === true]),
  ) as Record<ConversionSource, boolean>;
  const visits = Number(r.visits_7d);
  return {
    firstVisitAt: str(r.first_visit_at),
    visits7d: Number.isFinite(visits) && visits > 0 ? Math.floor(visits) : 0,
    sources,
    ready: r.ready === true,
  };
}

/** The brand needs a way of measuring customers: the snippet has seen AI visits and none is ready. */
export function needsConversionSetup(
  setup: ConversionSetup | null | undefined,
): setup is ConversionSetup {
  return Boolean(setup) && setup!.firstVisitAt !== null && !setup!.ready;
}

/**
 * The guidance shows (Today's line, the weekly e-mail's): the brand needs a
 * way of measuring customers and the viewer is an admin or a manager, who
 * alone can turn one on.
 */
export function showsConversionGuidance(
  setup: ConversionSetup | null | undefined,
  canManage: boolean,
): setup is ConversionSetup {
  return canManage && needsConversionSetup(setup);
}

/**
 * A set-up step's line from the brand's data, in Getting started and the
 * Playbook: when the snippet saw its first AI visit (its step, done), or the
 * AI visits of the last 7 days (Turn on conversions, to do).
 */
export type SetupStepDetail =
  | { kind: 'first_visit'; at: string }
  | { kind: 'recent_visits'; count: number };

/** "Turn on conversions" in the set-up steps: done once a source is ready. */
export interface ConversionStep {
  ready: boolean;
  /** AI visits in the last 7 days, for the step's line. */
  visits7d: number;
}

/**
 * The set-up step "Turn on conversions" as a viewer gets it: listed for an
 * admin or a manager once the snippet has seen AI visits, and done once a
 * source is ready, so it ticks rather than vanishes; null where it isn't
 * listed (no AI visit yet, anyone else, or the facts couldn't be read).
 */
export function conversionStepFor(
  setup: ConversionSetup | null | undefined,
  canManage: boolean,
): ConversionStep | null {
  if (!setup || !canManage || setup.firstVisitAt === null) return null;
  return { ready: setup.ready, visits7d: setup.visits7d };
}

/**
 * The brand's facts (conversion_setup_facts), read with `db`: the person's
 * client (the function answers only for a brand they can see) or the
 * service role after a brand check. Null when it can't be read, logged: a
 * database without 00617 shows no guidance rather than wrong guidance.
 */
export async function readConversionSetup(
  db: SupabaseClient,
  brandId: string,
): Promise<ConversionSetup | null> {
  const { data, error } = await db.rpc('conversion_setup_facts', { p_brand_id: brandId });
  if (error) {
    console.error('[conversion-setup] could not read the facts:', error.message);
    return null;
  }
  return parseConversionSetup(data);
}
