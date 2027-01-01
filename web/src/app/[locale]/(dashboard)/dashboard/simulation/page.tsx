import { notFound } from 'next/navigation';
import { simulationAgentsEnabled, simulationEnabled } from '@/lib/simulation/flag';
import { simulationClosed } from '@/lib/simulation/read-access';
import { readPackOffer } from '@/lib/billing/simulation-packs';
import { ClosedView } from './_closed';
import { PackOfferProvider } from './_packs';
import { SimulationSides } from './_sides';
import { SimulationView } from './_view';

// SIMULATION_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';
// Finding 100 prompts for a page takes longer than an action gets by itself.
export const maxDuration = 300;

/**
 * Customer simulation: not there while it is off (lib/simulation/flag.ts),
 * and one card where the workspace may not use it (lib/simulation/access.ts).
 * Its AI agents come with a switch of their own.
 */
export default async function SimulationPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string | string[] }>;
}) {
  if (!simulationEnabled()) notFound();
  const closed = await simulationClosed();
  if (closed) return <ClosedView why={closed} />;
  const [{ side }, offer] = await Promise.all([searchParams, readPackOffer()]);
  return (
    <PackOfferProvider offer={offer}>
      {simulationAgentsEnabled() ? <SimulationSides first={String(side)} /> : <SimulationView />}
    </PackOfferProvider>
  );
}
