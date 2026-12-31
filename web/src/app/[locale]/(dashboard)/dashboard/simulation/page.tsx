import { notFound } from 'next/navigation';
import { simulationEnabled } from '@/lib/simulation/flag';
import { simulationClosed } from '@/lib/simulation/read-access';
import { ClosedView } from './_closed';
import { SimulationView } from './_view';

// SIMULATION_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';

/**
 * Customer simulation: not there while it is off (lib/simulation/flag.ts),
 * and one card where the workspace may not use it (lib/simulation/access.ts).
 */
export default async function SimulationPage() {
  if (!simulationEnabled()) notFound();
  const closed = await simulationClosed();
  return closed ? <ClosedView why={closed} /> : <SimulationView />;
}
