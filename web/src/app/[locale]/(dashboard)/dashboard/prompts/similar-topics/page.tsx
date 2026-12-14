import { redirect } from 'next/navigation';

// Similar Topics listed the keywords behind the estimated AI search volumes,
// which users no longer see (2026-12-14). Links to it land on Tracked.
export default function SimilarTopicsPage() {
  redirect('/dashboard/prompts/tracked');
}
