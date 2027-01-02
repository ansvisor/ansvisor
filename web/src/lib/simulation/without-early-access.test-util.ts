import type * as access from './access';

/**
 * The simulation's access as it is once its early access is over, for
 * `vi.mock('@/lib/simulation/access', withoutEarlyAccess)`: these tests are
 * about the plans, packs and free days that come after it.
 */
export async function withoutEarlyAccess(original: () => Promise<unknown>): Promise<typeof access> {
  const real = (await original()) as typeof access;
  return {
    ...real,
    EARLY_ACCESS: false,
    simulationAccess: (org, own, now) => real.simulationAccess(org, own, now, false),
  };
}
