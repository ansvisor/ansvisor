import { describe, expect, it } from 'vitest';
import { paidFacts } from './paid-facts.js';

/**
 * What a paid overlap action's signal measured (AC queue 6, 12-10): its
 * costliest prompt's Google Ads spend now and before, its clicks and terms.
 */

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '11111111-1111-4111-8111-111111111112';
const stored = [
  {
    id: P1,
    label: 'best crm for agencies',
    spend: [
      { currencyCode: 'EUR', amount: 1830.4 },
      { currencyCode: 'USD', amount: 5 },
    ],
    previousSpend: [
      { currencyCode: 'USD', amount: 900 },
      { currencyCode: 'EUR', amount: 920 },
    ],
    clicks: 412,
    terms: ['crm agencies', ' agency crm ', '', 'crm', 'more'],
  },
  { id: P2, label: 'agency crm pricing', spend: [], previousSpend: [], clicks: 0, terms: [] },
];
const signal = { kind: 'paid_overlap', payload: { targets: stored } };

describe('paidFacts', () => {
  it("reads the costliest prompt's spend in its first currency, and the one before", () => {
    const payload = {
      targetCount: 4,
      targets: [
        { id: P1, label: 'best crm for agencies' },
        { id: P2, label: 'agency crm pricing' },
      ],
    };
    expect(paidFacts(payload, [signal])).toEqual({
      prompt: 'best crm for agencies',
      currency: 'EUR',
      spend: 1830.4,
      before: 920,
      clicks: 412,
      terms: ['crm agencies', 'agency crm', 'crm'],
      total: 4,
    });
  });

  it("takes the signal's own targets, and 0 before with no spend in that currency", () => {
    const target = { ...stored[0], previousSpend: [{ currencyCode: 'USD', amount: 1 }] };
    const out = paidFacts({}, [{ ...signal, payload: { targets: [target] } }]);
    expect(out).toMatchObject({ prompt: 'best crm for agencies', before: 0, total: 1 });
  });

  it('names the prompt without figures when no spend was kept', () => {
    const payload = { targets: [{ id: P2, label: 'agency crm pricing' }] };
    expect(paidFacts(payload, [signal])).toMatchObject({
      prompt: 'agency crm pricing',
      currency: null,
      spend: null,
      before: null,
    });
  });

  it('reads nothing without a paid overlap signal or a prompt', () => {
    expect(paidFacts({}, [{ kind: 'sharp_drop' }])).toBeNull();
    expect(paidFacts({ targets: [{ id: 'x' }] }, [{ kind: 'paid_overlap' }])).toBeNull();
  });
});
