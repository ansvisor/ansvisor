/**
 * Where a playbook step's button goes when it opens a page: a link's page;
 * an agent's set-up, for its ready agent. The rest work in the step
 * (playbook-step-actions) and fall back on these pages where they can't:
 * the Content Editor's new page, Integrations, Prompt Suggestions,
 * Competitors. Giving a step to a person has no page.
 */

import { CONTENT_NEW_PATH } from '@/lib/content/drafts';
import { sectionFor } from '@/lib/prompts-routes';
import type { StepAction } from './definitions';

const PAGES: Record<Exclude<StepAction['kind'], 'link' | 'assign'>, string> = {
  editor: CONTENT_NEW_PATH,
  agent: '/dashboard/agents',
  connect: '/dashboard/settings/integrations',
  add_prompts: sectionFor('all', 'suggestions').href,
  add_competitors: '/dashboard/competitors',
};

/** The page a step's button opens, or null for one with none yet. */
export function stepActionHref(action: StepAction): string | null {
  if (action.kind === 'link') return action.href;
  if (action.kind === 'assign') return null;
  if (action.kind === 'agent') return `/dashboard/agents/new?preset=${action.preset}`;
  return PAGES[action.kind];
}
