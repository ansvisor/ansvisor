import { notFound } from 'next/navigation';
import { EarlyAccess } from '@/components/early-access/early-access';
import { askedForAccess } from '@/lib/access-requests';
import { EARLY_ACCESS } from '@/lib/simulation/access';
import { simulationAgentsEnabled, simulationEnabled, simulationShown } from '@/lib/simulation/flag';
import { simulationClosed } from '@/lib/simulation/read-access';
import { readPackOffer } from '@/lib/billing/simulation-packs';
import { ClosedView } from './_closed';
import { ExampleWords } from '@/components/early-access/example-words';
import { PackOfferProvider } from './_packs';
import { SimulationSides } from './_sides';
import { SimulationView } from './_view';

// SIMULATION_ENABLED is read for each request, never kept from the build.
export const dynamic = 'force-dynamic';
// Finding 100 prompts for a page takes longer than an action gets by itself.
export const maxDuration = 300;

/**
 * Customer simulation. In early access it is the same page, filled with an
 * example (lib/simulation/sample.ts), and whatever would start, save or send
 * something asks for access; on the cloud also while it is off
 * (lib/simulation/flag.ts). Self-hosted it is not there while off. One card
 * where the workspace may no longer use it (lib/simulation/access.ts).
 * Its AI agents come with a switch of their own.
 */
export default async function SimulationPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string | string[] }>;
}) {
  if (!simulationShown()) notFound();
  // Off, it is nobody's yet, whatever staff gave the workspace.
  const closed = simulationEnabled() ? await simulationClosed() : 'not_open';
  if (closed === 'not_open' && EARLY_ACCESS)
    return (
      <EarlyAccess area="simulation_access" asked={await askedForAccess('simulation_access')}>
        <ExampleWords area="simulation">
          <SimulationView />
        </ExampleWords>
      </EarlyAccess>
    );
  if (closed) return <ClosedView why={closed} />;
  const [{ side }, offer] = await Promise.all([searchParams, readPackOffer()]);
  return (
    <PackOfferProvider offer={offer}>
      {simulationAgentsEnabled() ? <SimulationSides first={String(side)} /> : <SimulationView />}
    </PackOfferProvider>
  );
}
