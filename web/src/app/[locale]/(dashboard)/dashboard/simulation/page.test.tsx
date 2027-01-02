// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

/**
 * Customer simulation's page: in early access the cloud shows an example
 * also while SIMULATION_ENABLED is off; self-hosted it is not found then.
 */

const closed = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/access-requests', () => ({ askedForAccess: async () => true }));
vi.mock('@/lib/simulation/read-access', () => ({ simulationClosed: closed }));
vi.mock('@/lib/billing/simulation-packs', () => ({ readPackOffer: async () => null }));
vi.mock('./_closed', () => ({ ClosedView: () => null }));
vi.mock('@/components/early-access/early-access', () => ({ EarlyAccess: () => null }));
vi.mock('./_packs', () => ({ PackOfferProvider: () => null }));
vi.mock('./_sides', () => ({ SimulationSides: () => null }));
vi.mock('./_view', () => ({ SimulationView: () => null }));

const { default: Page } = await import('./page');
const { EarlyAccess } = await import('@/components/early-access/early-access');
const { PackOfferProvider } = await import('./_packs');

const open = async (cloud: boolean, on?: string) => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', String(cloud));
  vi.stubEnv('SIMULATION_ENABLED', on);
  return (await Page({ searchParams: Promise.resolve({}) })).type;
};

afterEach(() => {
  vi.unstubAllEnvs();
  closed.mockReset();
});

it('is the early access on the cloud while it is off, whatever the workspace has', async () => {
  closed.mockResolvedValue(null);
  expect(await open(true)).toBe(EarlyAccess);
  expect(closed).not.toHaveBeenCalled();
});

it('is not found self-hosted while it is off', async () => {
  await expect(open(false)).rejects.toThrow('NEXT_NOT_FOUND');
});

it('opens once it is on, for a workspace that has it', async () => {
  closed.mockResolvedValue('not_open');
  expect(await open(true, 'true')).toBe(EarlyAccess);
  closed.mockResolvedValue(null);
  expect(await open(true, 'true')).toBe(PackOfferProvider);
});
