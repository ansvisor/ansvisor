import { notFound } from 'next/navigation';
import { simulationEnabled } from '@/lib/simulation/flag';
import { SimulationView } from './_view';

// SIMULATION_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';

/** Customer simulation: not there while it is off (lib/simulation/flag.ts). */
export default function SimulationPage() {
  if (!simulationEnabled()) notFound();
  return <SimulationView />;
}
