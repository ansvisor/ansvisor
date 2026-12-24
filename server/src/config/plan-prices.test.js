import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIRST_MONTH_PERCENT_OFF, PLAN_PRICES } from './plans.js';

/** The web's plan config, where Billing reads the prices the server copies. */
const web = readFileSync(new URL('../../../web/src/config/plans.ts', import.meta.url), 'utf8');

describe('the plan prices the server copies from the web', () => {
  it('match each plan’s pricing in web/src/config/plans.ts', () => {
    for (const [plan, { monthly, annual }] of Object.entries(PLAN_PRICES)) {
      const block = new RegExp(
        `\\n  ${plan}: \\{[\\s\\S]*?pricing: \\{ monthly: (\\d+), annual: (\\d+) \\}`,
      );
      const found = block.exec(web);
      expect(found, plan).not.toBeNull();
      expect([Number(found[1]), Number(found[2])], plan).toEqual([monthly, annual]);
    }
  });

  it('match the first-month offer’s discount', () => {
    const found = /FIRST_MONTH_OFFER = \{[\s\S]*?percentOff: (\d+)/.exec(web);
    expect(Number(found?.[1])).toBe(FIRST_MONTH_PERCENT_OFF);
  });
});
