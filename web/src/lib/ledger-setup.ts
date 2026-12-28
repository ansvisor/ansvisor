import type { ConversionSetup } from '@/lib/conversion-setup';
import type { GoogleSourceStatus, SnippetState } from '@/lib/traffic-sources';

/**
 * The Revenue ledger's set-up list (conversion setup, part 4; mockup
 * conversion-setup-1213 §1, owner 2026-12-13): with nothing in the ledger,
 * AI Traffic › Revenue ledger lists the five ways of filling it, the two
 * with no code first, each with its state and one button to where it is
 * set up, and how many are set up.
 *
 * Whether a way is ready is the database's answer (conversion_setup_facts,
 * 00617), never worked out here: Google Analytics, HubSpot and Shopify are
 * its sources of the same names, and a thank-you page's and a form's
 * conversions are both its `conversions` (stored conversions, or a test).
 * The rest only says what a way that isn't ready still needs: whether
 * conversions are on, Google Analytics' connection, the tag's status (00615)
 * and the thank-you pages listed (00616).
 */

/** The five ways, in the list's order: the two with no code first. */
export const LEDGER_WAYS = [
  'google_analytics',
  'thank_you_page',
  'forms',
  'shopify',
  'hubspot',
] as const;
export type LedgerWayId = (typeof LEDGER_WAYS)[number];

/** The ways set up with no code on the site. */
export const NO_CODE_WAYS: ReadonlySet<LedgerWayId> = new Set([
  'google_analytics',
  'thank_you_page',
]);

/**
 * A way's state, as its badge says it:
 *   * ready: the database's answer, conversion_setup_facts;
 *   * waiting: set up, with nothing measured yet;
 *   * todo: not set up (or, for an integration, not connected);
 *   * off: needs conversions on first;
 *   * locked: the plan doesn't bring it;
 *   * unavailable: this server can't connect it.
 */
export type LedgerWayState = 'ready' | 'waiting' | 'todo' | 'off' | 'locked' | 'unavailable';

/**
 * Where a way's button goes: the brand's conversions in Settings › Brands ›
 * Tracking, Settings › Integrations, HubSpot's card, the plans, or Google
 * Analytics' connection in place.
 */
export type LedgerWayTarget = 'conversions' | 'integrations' | 'hubspot' | 'plans' | 'connectGa';

export interface LedgerWay {
  id: LedgerWayId;
  state: LedgerWayState;
  /** The line under its name, a key under the way's messages. */
  line: string;
  /** Its button: a key under the way's messages, and where it goes; null without one. */
  action: { label: string; target: LedgerWayTarget } | null;
}

/** What the set-up list reads (getLedgerSetup), each part null when it couldn't be read. */
export interface LedgerSetupRead {
  /** conversion_setup_facts (00617): which way is ready. */
  facts: ConversionSetup | null;
  /** When the server last took an event from the tag with conversions (00615). */
  tagSeenAt: string | null;
  /** The thank-you pages listed (00616). */
  thankYouPages: number | null;
}

export interface LedgerSetupInput {
  read: LedgerSetupRead | null;
  conversionsEnabled: boolean;
  /** Google Analytics' state for the brand; null while unknown. */
  ga: GoogleSourceStatus | null;
  /** The plan brings HubSpot's deals (crm_integrations). */
  dealsAllowed: boolean;
  /** Admins and managers: they set the ways up. */
  canManage: boolean;
  /** Admins: they change the plan. */
  canAdmin: boolean;
}

export interface LedgerSetup {
  ways: LedgerWay[];
  /** The ways ready. */
  ready: number;
  /** Whether the database's answer was read: without it no way reads as ready, and no state is shown. */
  known: boolean;
}

/** Each way's state, line and button, as the viewer gets them. */
export function ledgerSetup(input: LedgerSetupInput): LedgerSetup {
  const { read, conversionsEnabled: on, ga, dealsAllowed, canManage, canAdmin } = input;
  const facts = read?.facts ?? null;
  const sources = facts?.sources;
  const pages = read?.thankYouPages ?? 0;
  const button = (label: string, target: LedgerWayTarget) =>
    (target === 'plans' ? canAdmin : canManage) ? { label, target } : null;

  const way = (id: LedgerWayId): LedgerWay => {
    switch (id) {
      case 'google_analytics':
        if (sources?.google_analytics) return { id, state: 'ready', line: 'ready', action: null };
        if (ga === 'not_configured')
          return { id, state: 'unavailable', line: 'unavailable', action: null };
        if (ga === 'connected') return { id, state: 'waiting', line: 'noKeyEvents', action: null };
        if (ga === 'syncing') return { id, state: 'waiting', line: 'syncing', action: null };
        if (ga === 'unmapped')
          return {
            id,
            state: 'todo',
            line: 'unmapped',
            action: button('pickProperty', 'integrations'),
          };
        // Not connected, or not known yet: Connect only once it's known.
        return {
          id,
          state: 'todo',
          line: 'todo',
          action: ga ? button('connect', 'connectGa') : null,
        };

      case 'thank_you_page':
        if (pages === 0)
          return {
            id,
            state: 'todo',
            line: on ? 'todo' : 'todoOff',
            action: button('add', 'conversions'),
          };
        if (!on) return { id, state: 'off', line: 'off', action: button('turnOn', 'conversions') };
        if (sources?.conversions) return { id, state: 'ready', line: 'ready', action: null };
        return { id, state: 'waiting', line: 'waiting', action: button('test', 'conversions') };

      case 'forms':
        if (!on) return { id, state: 'off', line: 'off', action: button('turnOn', 'conversions') };
        if (sources?.conversions) return { id, state: 'ready', line: 'ready', action: null };
        if (read?.tagSeenAt)
          return { id, state: 'waiting', line: 'waiting', action: button('test', 'conversions') };
        return { id, state: 'todo', line: 'todo', action: button('copyTag', 'conversions') };

      case 'shopify':
        if (sources?.shopify) return { id, state: 'ready', line: 'ready', action: null };
        if (!on) return { id, state: 'off', line: 'off', action: button('turnOn', 'conversions') };
        return { id, state: 'todo', line: 'todo', action: button('copyPixel', 'conversions') };

      case 'hubspot':
        if (!dealsAllowed)
          return { id, state: 'locked', line: 'locked', action: button('upgrade', 'plans') };
        if (sources?.hubspot) return { id, state: 'ready', line: 'ready', action: null };
        return { id, state: 'todo', line: 'todo', action: button('connect', 'hubspot') };
    }
  };

  const ways = LEDGER_WAYS.map(way);
  return {
    ways,
    ready: ways.filter((w) => w.state === 'ready').length,
    known: facts !== null,
  };
}

/** The states that count as set up: ready, or set up and waiting for the first record. */
const SET_UP: ReadonlySet<LedgerWayState> = new Set(['ready', 'waiting']);

/** The ways that only show under Other ways until they are set up. */
const OTHER_UNLESS_SET_UP: ReadonlySet<LedgerWayId> = new Set(['hubspot']);

export interface LedgerWayGroups {
  /** The ways set up; empty when none is, or when the database's answer wasn't read. */
  setUp: LedgerWay[];
  /** The ways listed in the card. */
  main: LedgerWay[];
  /** The ways under the collapsed Other ways. */
  other: LedgerWay[];
}

/**
 * The card's two lists (the owner, 22 Dec 2026). Once a way is set up, the
 * card lists the ways set up and puts every other one under Other ways.
 * Until then it lists the ways a brand can set up now; HubSpot, and a way
 * the plan or the server doesn't bring, wait under Other ways. Without the
 * database's answer no way counts as set up.
 */
export function ledgerWayGroups(setup: LedgerSetup): LedgerWayGroups {
  const setUp = setup.known ? setup.ways.filter((w) => SET_UP.has(w.state)) : [];
  if (setUp.length > 0) {
    return { setUp, main: setUp, other: setup.ways.filter((w) => !SET_UP.has(w.state)) };
  }
  const aside = (w: LedgerWay) =>
    OTHER_UNLESS_SET_UP.has(w.id) || w.state === 'locked' || w.state === 'unavailable';
  return {
    setUp,
    main: setup.ways.filter((w) => !aside(w)),
    other: setup.ways.filter(aside),
  };
}

/** The simplest next step on a forms or leads card with nothing in it, in order. */
export type LeadsStep = 'snippet' | 'conversions' | 'page' | 'waiting';

/**
 * The step that fills the leads card without another tool: the snippet on
 * the site, then conversions on, then a thank-you page; with one listed, only
 * a visitor is missing. An unknown snippet state isn't called missing.
 */
export function leadsNextStep(input: {
  snippet: SnippetState | null;
  conversionsEnabled: boolean;
  thankYouPages: number;
}): LeadsStep {
  if (input.snippet === 'not_detected') return 'snippet';
  if (!input.conversionsEnabled) return 'conversions';
  return input.thankYouPages === 0 ? 'page' : 'waiting';
}
