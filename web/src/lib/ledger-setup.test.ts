import { describe, expect, it } from 'vitest';
import type { ConversionSetup } from '@/lib/conversion-setup';
import {
  LEDGER_WAYS,
  ledgerSetup,
  ledgerWayGroups,
  type LedgerSetupInput,
  type LedgerSetupRead,
  type LedgerWayId,
  leadsNextStep,
} from './ledger-setup';

/**
 * The Revenue ledger's set-up list (conversion setup, part 4): each way's
 * state, line and button. Ready is conversion_setup_facts' answer only; the
 * rest says what a way still needs, and who gets its button.
 */

const facts = (sources: Partial<ConversionSetup['sources']> = {}): ConversionSetup => {
  const all = {
    conversions: false,
    google_analytics: false,
    hubspot: false,
    shopify: false,
    ...sources,
  };
  return {
    firstVisitAt: '2026-12-01T00:00:00Z',
    visits7d: 40,
    sources: all,
    ready: Object.values(all).some(Boolean),
  };
};

const read = (over: Partial<LedgerSetupRead> = {}): LedgerSetupRead => ({
  facts: facts(),
  tagSeenAt: null,
  thankYouPages: 0,
  ...over,
});

const setup = (over: Partial<LedgerSetupInput> = {}) =>
  ledgerSetup({
    read: read(),
    conversionsEnabled: false,
    ga: 'not_connected',
    dealsAllowed: true,
    canManage: true,
    canAdmin: true,
    ...over,
  });

const way = (s: ReturnType<typeof setup>, id: LedgerWayId) => s.ways.find((w) => w.id === id)!;

describe('ledgerSetup', () => {
  it('lists the five ways in order, the two with no code first', () => {
    expect(setup().ways.map((w) => w.id)).toEqual([...LEDGER_WAYS]);
    expect(LEDGER_WAYS.slice(0, 2)).toEqual(['google_analytics', 'thank_you_page']);
  });

  it('says what each way needs on a brand with nothing set up', () => {
    const s = setup();
    expect(s.known).toBe(true);
    expect(s.ready).toBe(0);
    expect(s.ways.map((w) => [w.id, w.state, w.line, w.action])).toEqual([
      ['google_analytics', 'todo', 'todo', { label: 'connect', target: 'connectGa' }],
      ['thank_you_page', 'todo', 'todoOff', { label: 'add', target: 'conversions' }],
      ['forms', 'off', 'off', { label: 'turnOn', target: 'conversions' }],
      ['shopify', 'off', 'off', { label: 'turnOn', target: 'conversions' }],
      ['hubspot', 'todo', 'todo', { label: 'connect', target: 'hubspot' }],
    ]);
  });

  it('takes ready from the database’s answer only, and counts it', () => {
    const s = setup({
      read: read({
        facts: facts({ google_analytics: true, hubspot: true, shopify: true }),
      }),
    });
    expect(way(s, 'google_analytics')).toMatchObject({ state: 'ready', action: null });
    expect(way(s, 'shopify')).toMatchObject({ state: 'ready', action: null });
    expect(way(s, 'hubspot')).toMatchObject({ state: 'ready', action: null });
    expect(s.ready).toBe(3);
    // Google Analytics connected is not ready without the database's key events.
    expect(way(setup({ ga: 'connected' }), 'google_analytics')).toMatchObject({
      state: 'waiting',
      line: 'noKeyEvents',
      action: null,
    });
  });

  it('gives Google Analytics’ connection its own line and button', () => {
    expect(way(setup({ ga: 'syncing' }), 'google_analytics')).toMatchObject({
      state: 'waiting',
      line: 'syncing',
    });
    expect(way(setup({ ga: 'unmapped' }), 'google_analytics')).toMatchObject({
      state: 'todo',
      line: 'unmapped',
      action: { label: 'pickProperty', target: 'integrations' },
    });
    expect(way(setup({ ga: 'not_configured' }), 'google_analytics')).toMatchObject({
      state: 'unavailable',
      action: null,
    });
    // Not known yet: no Connect until it is.
    expect(way(setup({ ga: null }), 'google_analytics')).toMatchObject({
      state: 'todo',
      action: null,
    });
  });

  it('follows the forms from off to the tag seen to ready', () => {
    const on = { conversionsEnabled: true };
    expect(way(setup(on), 'forms')).toMatchObject({
      state: 'todo',
      line: 'todo',
      action: { label: 'copyTag', target: 'conversions' },
    });
    expect(
      way(setup({ ...on, read: read({ tagSeenAt: '2026-12-12T10:00:00Z' }) }), 'forms'),
    ).toMatchObject({ state: 'waiting', action: { label: 'test', target: 'conversions' } });
    expect(
      way(setup({ ...on, read: read({ facts: facts({ conversions: true }) }) }), 'forms'),
    ).toMatchObject({ state: 'ready', line: 'ready', action: null });
  });

  it('counts a thank-you page set up once it is listed with conversions on and they come in', () => {
    const on = { conversionsEnabled: true };
    expect(way(setup(on), 'thank_you_page')).toMatchObject({ state: 'todo', line: 'todo' });
    expect(way(setup({ read: read({ thankYouPages: 2 }) }), 'thank_you_page')).toMatchObject({
      state: 'off',
      action: { label: 'turnOn', target: 'conversions' },
    });
    expect(way(setup({ ...on, read: read({ thankYouPages: 2 }) }), 'thank_you_page')).toMatchObject(
      { state: 'waiting', action: { label: 'test', target: 'conversions' } },
    );
    const ready = setup({
      ...on,
      read: read({ thankYouPages: 1, facts: facts({ conversions: true }) }),
    });
    expect(way(ready, 'thank_you_page')).toMatchObject({ state: 'ready', action: null });
    // A thank-you page's conversions are stored conversions: forms are ready too.
    expect(ready.ready).toBe(2);
  });

  it('asks for conversions on before the Shopify pixel', () => {
    expect(way(setup({ conversionsEnabled: true }), 'shopify')).toMatchObject({
      state: 'todo',
      action: { label: 'copyPixel', target: 'conversions' },
    });
  });

  it('locks HubSpot below its plan, with Upgrade for an admin only', () => {
    expect(way(setup({ dealsAllowed: false }), 'hubspot')).toMatchObject({
      state: 'locked',
      line: 'locked',
      action: { label: 'upgrade', target: 'plans' },
    });
    expect(way(setup({ dealsAllowed: false, canAdmin: false }), 'hubspot').action).toBeNull();
    // Connected but below the plan: still locked, as its deals don't show.
    expect(
      way(
        setup({ dealsAllowed: false, read: read({ facts: facts({ hubspot: true }) }) }),
        'hubspot',
      ).state,
    ).toBe('locked');
  });

  it('gives buttons to admins and managers only', () => {
    const s = setup({ canManage: false, canAdmin: false });
    expect(s.ways.every((w) => w.action === null)).toBe(true);
  });

  it('shows no way ready when the database’s answer couldn’t be read', () => {
    const s = setup({ read: read({ facts: null }) });
    expect(s.known).toBe(false);
    expect(s.ready).toBe(0);
    expect(setup({ read: null }).known).toBe(false);
  });
});

describe('ledgerWayGroups', () => {
  const ids = (ways: { id: string }[]) => ways.map((w) => w.id);

  it('lists what a brand can set up now and keeps HubSpot under Other ways until none is set up', () => {
    const g = ledgerWayGroups(setup());
    expect(g.setUp).toEqual([]);
    expect(ids(g.main)).toEqual(['google_analytics', 'thank_you_page', 'forms', 'shopify']);
    expect(ids(g.other)).toEqual(['hubspot']);
  });

  it('puts a way the plan or the server doesn’t bring under Other ways too', () => {
    const g = ledgerWayGroups(setup({ dealsAllowed: false, ga: 'not_configured' }));
    expect(ids(g.main)).toEqual(['thank_you_page', 'forms', 'shopify']);
    expect(ids(g.other)).toEqual(['google_analytics', 'hubspot']);
  });

  it('lists only the ways set up, ready or waiting, once one is, and the rest under Other ways', () => {
    const g = ledgerWayGroups(setup({ ga: 'connected' }));
    expect(ids(g.setUp)).toEqual(['google_analytics']);
    expect(ids(g.main)).toEqual(['google_analytics']);
    expect(ids(g.other)).toEqual(['thank_you_page', 'forms', 'shopify', 'hubspot']);

    const hubspot = ledgerWayGroups(setup({ read: read({ facts: facts({ hubspot: true }) }) }));
    expect(ids(hubspot.main)).toEqual(['hubspot']);
  });

  it('counts no way set up when the database’s answer couldn’t be read', () => {
    const g = ledgerWayGroups(setup({ read: read({ facts: null }), ga: 'connected' }));
    expect(g.setUp).toEqual([]);
    expect(ids(g.other)).toEqual(['hubspot']);
  });
});

describe('leadsNextStep', () => {
  const step = (over: Partial<Parameters<typeof leadsNextStep>[0]> = {}) =>
    leadsNextStep({ snippet: 'active', conversionsEnabled: true, thankYouPages: 0, ...over });

  it('goes snippet, conversions, page, then waits, and never names another tool', () => {
    expect(step({ snippet: 'not_detected', conversionsEnabled: false })).toBe('snippet');
    expect(step({ snippet: 'not_detected', thankYouPages: 2 })).toBe('snippet');
    expect(step({ conversionsEnabled: false, thankYouPages: 2 })).toBe('conversions');
    expect(step()).toBe('page');
    expect(step({ thankYouPages: 1 })).toBe('waiting');
  });

  it('doesn’t call the snippet missing while its state is unknown', () => {
    expect(step({ snippet: null })).toBe('page');
  });
});
