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

/** In the order Settings shows them: the default, Last used, first (owner, 2026-12-09). */
export const OPEN_IN_CHOICES = ['last', 'workspace', 'chat'] as const;
export type OpenIn = (typeof OPEN_IN_CHOICES)[number];
export const openInChoice = z.enum(OPEN_IN_CHOICES);

/**
 * Last used (owner, 2026-12-09; 00594): a new person lands in the Workspace
 * until they have been in Chat, then where they were last. Before, the
 * default was Workspace, which everyone who had a row by then keeps.
 */
export const DEFAULT_OPEN_IN: OpenIn = 'last';

/** The two modes of the app (the sidebar's Chat and Workspace switch). */
export const APP_MODES = ['chat', 'workspace'] as const;
export type AppMode = (typeof APP_MODES)[number];
export const appMode = z.enum(APP_MODES);

/** A choice saved on the person; Last used for none or one this build doesn't know. */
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
