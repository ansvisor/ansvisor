import { stripLocalePrefix } from '@/i18n/strip-locale';

/** The public demo's address (#3839). */
export const PUBLIC_DEMO_PATH = '/demo';

/** Whether an address is the public demo: PostHog and Vercel Analytics stay off there. */
export function isPublicDemoPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = stripLocalePrefix(pathname);
  return path === PUBLIC_DEMO_PATH || path.startsWith(`${PUBLIC_DEMO_PATH}/`);
}
