/**
 * Whether a person keeps the menu open lives in their browser (the sidebar
 * store). This cookie hands it to the server, so a page arrives with the menu
 * at the width it keeps: without it, every page came with the icon rail and
 * moved 176 pixels aside as the browser opened the menu. The sidebar writes
 * it whenever the choice changes; it decides nothing but the first draw.
 * Named anew when open became the default (29 Dec 2026): the old cookie,
 * ansvisor_sidebar, said closed for everyone who never chose.
 */
export const SIDEBAR_COOKIE = 'ansvisor_menu';

/** How long the cookie is kept, in seconds: a year, as the store keeps its choice. */
const SIDEBAR_MAX_AGE = 365 * 24 * 60 * 60;

/** The cookie for the menu's state, as document.cookie takes it. */
export function sidebarCookie(collapsed: boolean, { secure }: { secure: boolean }): string {
  return `${SIDEBAR_COOKIE}=${collapsed ? 'closed' : 'open'}; path=/; max-age=${SIDEBAR_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** Whether the menu is the icon rail: open without the cookie, the store's own default. */
export function isSidebarCollapsedValue(value: string | null | undefined): boolean {
  return value === 'closed';
}
