import type { Permission } from '@/lib/permissions';
import type { ChatTool, ToolArea } from './define-tool';

/**
 * The custom-role permission (00670, #3649) a Chat tool needs, on top of its
 * minRole: a person who holds a custom role without it is refused the call
 * (precedence step 3). Null: any role that may call the tool may, a custom
 * one too (every read, which `view` covers, and the person's own things).
 *
 * Every EXECUTE goes live or sends: `publish`. A WRITE is named here, or
 * takes its area's permission; an area not named needs `daily`, so a new
 * tool is never open to a custom role by default.
 *
 * Plain module (no 'use server').
 */

/** WRITEs that aren't their area's. */
const BY_TOOL: Readonly<Record<string, Permission | null>> = {
  // The person's own: asking an Admin for access, their memory.
  request_access: null,
  save_memory: null,
  forget_memory: null,
  // Prompt suggestions are every member's to dismiss, as the table's rule (00048).
  dismiss_prompt_suggestion: 'daily',
  // An opportunity's status is the content plan's; the rest of the content area is the Editor's.
  update_opportunity: 'drafts',
};

const BY_AREA: Partial<Readonly<Record<ToolArea, Permission>>> = {
  prompts: 'prompts',
  topics: 'prompts',
  competitors: 'prompts',
  action_center: 'daily',
  content: 'daily',
  site_audit: 'daily',
  ads: 'drafts',
  scheduling: 'drafts',
  agents: 'agents',
  skills: 'agents',
  images: 'ai',
  reports: 'ai',
};

export function toolPermission(tool: Pick<ChatTool, 'name' | 'class' | 'area'>): Permission | null {
  if (tool.class === 'read') return null;
  if (tool.class === 'execute') return 'publish';
  if (tool.name in BY_TOOL) return BY_TOOL[tool.name];
  return BY_AREA[tool.area] ?? 'daily';
}
