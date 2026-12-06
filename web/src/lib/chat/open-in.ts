import { z } from 'zod';
import { CHAT_AGENTIC_HREF } from '@/lib/dashboard-navigation';

/**
 * Settings › Appearance › Open Ansvisor in (the redesign, 2026-11-30): where a
 * person lands after signing in while the new Chat is on, kept on them
 * (chat_user_prefs.open_in, 00572). Chat opens Chat Home; Workspace, their
 * home among the areas (/dashboard, config/home.ts), as before; Last used,
 * the one of the two they were in last (chat_user_prefs.last_mode). No React
 * and no server code here: the settings page, the dashboard layout's
 * recorder and the sign-in landing read these.
 */

export const OPEN_IN_CHOICES = ['chat', 'workspace', 'last'] as const;
export type OpenIn = (typeof OPEN_IN_CHOICES)[number];
export const openInChoice = z.enum(OPEN_IN_CHOICES);

/** Workspace: where everyone landed before the choice. */
export const DEFAULT_OPEN_IN: OpenIn = 'workspace';

/** The two modes of the app (the sidebar's Chat and Workspace switch). */
export const APP_MODES = ['chat', 'workspace'] as const;
export type AppMode = (typeof APP_MODES)[number];
export const appMode = z.enum(APP_MODES);

/** A choice saved on the person; Workspace for none or one this build doesn't know. */
export function openInOf(value: unknown): OpenIn {
  const parsed = openInChoice.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_OPEN_IN;
}

/** A mode saved on the person, or null for none. */
export function appModeOf(value: unknown): AppMode | null {
  const parsed = appMode.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The mode a dashboard address is in, as the sidebar shows it (a path
 * without its locale prefix): Chat on Chat's addresses, none on Settings'
 * (neither is current there), Workspace everywhere else.
 */
export function appModeOfPath(pathname: string): AppMode | null {
  if (pathname === CHAT_AGENTIC_HREF || pathname.startsWith(`${CHAT_AGENTIC_HREF}/`)) {
    return 'chat';
  }
  if (pathname === '/dashboard/settings' || pathname.startsWith('/dashboard/settings/')) {
    return null;
  }
  return pathname === '/dashboard' || pathname.startsWith('/dashboard/') ? 'workspace' : null;
}

/**
 * The mode a sign-in opens in: the person's choice, Last used being the
 * mode they were in last (Workspace before they were in one). Chat only
 * while it is on their menu: nobody lands on a page their menu doesn't show.
 */
export function startModeOf({
  openIn,
  lastMode,
  chatOnMenu,
}: {
  openIn: OpenIn;
  lastMode: AppMode | null;
  chatOnMenu: boolean;
}): AppMode {
  const mode = openIn === 'last' ? (lastMode ?? 'workspace') : openIn;
  return mode === 'chat' && chatOnMenu ? 'chat' : 'workspace';
}
