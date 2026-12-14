import { redirect } from 'next/navigation';

// Prompts › Volumes (named Insights before) was removed on 2026-12-14: users
// see a Demand level on Tracked instead of estimated AI search volumes. Links
// to it (bookmarks, e-mails, older builds) land on Tracked.
export default function PromptsInsightsPage() {
  redirect('/dashboard/prompts/tracked');
}
