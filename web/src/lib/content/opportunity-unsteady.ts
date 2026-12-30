import type { ContentOpportunity } from '@/types';

/** Named in at least this share of the 30 days' answers, a page is close. */
const QUICK_WIN_SHARE = 0.4;

type Opportunity = Pick<ContentOpportunity, 'unsteady' | 'decision' | 'sourceData'>;

/** The brand's own page an unsteady opportunity works on; null when it is a new one. */
export function unsteadyPage({ decision, sourceData }: Omit<Opportunity, 'unsteady'>) {
  if (!decision || decision === 'create') return null;
  return sourceData?.targetPages?.find((page) => page?.url)?.url ?? null;
}

/** Sometimes named, often enough, and with a page to strengthen. */
export function isQuickWin(opportunity: Opportunity): boolean {
  return (
    !!opportunity.unsteady &&
    opportunity.unsteady.month >= QUICK_WIN_SHARE &&
    unsteadyPage(opportunity) !== null
  );
}
