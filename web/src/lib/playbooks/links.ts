/**
 * Where a playbook step's button goes. A link goes to its page; the other
 * kinds open the screen that does the work today (the Content Editor's new
 * page, Agents, Integrations, Prompt Suggestions, Competitors) until their
 * flows run inside the step. Giving a step to a person has no page: it
 * shows once it can be done from the step.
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
  return PAGES[action.kind];
}
