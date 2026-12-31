import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import * as copy from './access';
import { MONTHLY_SIMULATED_PROMPTS } from './allowance';

/** The server's rule and its copy here give the same answer to every account. */

const server = async () => {
  const file = path.resolve(process.cwd(), '../server/src/config/simulation-access.js');
  const source = readFileSync(file, 'utf8')
    .replace(/^import .*$/m, `const MONTHLY = ${JSON.stringify(MONTHLY_SIMULATED_PROMPTS)};`)
    .replace(/^export /gm, '');
  return new Function(
    `${source}; return { FREE_DAYS, ONCE_PROMPTS, TRY_PROMPTS, planPrompts, madeByHand, simulationAccess };`,
  )() as typeof copy;
};

it('is what the API decides', async () => {
  const theirs = await server();
  for (const key of ['FREE_DAYS', 'ONCE_PROMPTS', 'TRY_PROMPTS'] as const)
    expect(copy[key]).toBe(theirs[key]);
  const from = Date.parse('2027-01-10T09:30:00Z');
  const days = (n: number) => from + n * 86_400_000;
  let compared = 0;
  for (const plan of ['starter', 'growth', 'enterprise', null])
    for (const contract_plan of [null, 'agency_10', 'agency_25', 'gone'])
      for (const subscription_status of ['active', 'trialing', 'canceled', null])
        for (const trial_without_card of [true, false, null])
          for (const own of [
            null,
            { monthly_prompts: 0, free_from: null },
            { monthly_prompts: 30, free_from: null },
            { monthly_prompts: 10, free_from: new Date(from).toISOString() },
          ])
            for (const now of [days(0), days(14) - 1, days(14), days(15)]) {
              const org = { plan, contract_plan, subscription_status, trial_without_card };
              expect(copy.simulationAccess(org, own, now), JSON.stringify([org, own, now])).toEqual(
                theirs.simulationAccess(org, own, now),
              );
              compared++;
            }
  expect(compared).toBe(3072);
});
