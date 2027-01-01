import { notFound } from 'next/navigation';
import { simulationAgentsEnabled, simulationEnabled } from '@/lib/simulation/flag';
import { simulationClosed } from '@/lib/simulation/read-access';
import { ClosedView } from './_closed';
import { SimulationSides } from './_sides';
import { SimulationView } from './_view';

// SIMULATION_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';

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
  const { side } = await searchParams;
  return simulationAgentsEnabled() ? <SimulationSides first={String(side)} /> : <SimulationView />;
}
