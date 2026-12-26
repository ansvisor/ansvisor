import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * For tests that check an address is a page of the dashboard (Help
 * articles' routes, What's new entries, Chat's routes and tools). Node
 * only: it reads the app folder.
 */

/** The dashboard's routes: web/src/app/[locale]/(dashboard). */
export const DASHBOARD_APP = path.resolve(__dirname, '../app/[locale]/(dashboard)');

/**
 * A folder and the route groups in it, which add nothing to the address:
 * Brand Visibility's tabs sit in `dashboard/(brand-visibility)`.
 */
function withGroups(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const groups = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\([^)]+\)$/.test(entry.name))
    .flatMap((entry) => withGroups(path.join(dir, entry.name)));
  return [dir, ...groups];
}

const DYNAMIC_SEGMENT = /^\[[^.\]]+\]$/;
const CATCH_ALL_SEGMENT = /^\[\.\.\.[^\]]+\]$/;
const OPTIONAL_CATCH_ALL_SEGMENT = /^\[\[\.\.\.[^\]]+\]\]$/;

function hasPage(dir: string): boolean {
  return existsSync(path.join(dir, 'page.tsx'));
}

/**
 * Whether an address (its query left out) is a page of the dashboard: a
 * folder per segment, `[param]` for one, `[...param]` for one or more,
 * or `[[...param]]` for zero or more, through route groups.
 */
export function pageExists(route: string, app: string = DASHBOARD_APP): boolean {
  let dirs = withGroups(app);
  for (const segment of route.split('?')[0].split('/').filter(Boolean)) {
    const next: string[] = [];
    for (const dir of dirs) {
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const child = path.join(dir, entry.name);
        if (CATCH_ALL_SEGMENT.test(entry.name) || OPTIONAL_CATCH_ALL_SEGMENT.test(entry.name)) {
          if (hasPage(child)) return true;
        } else if (entry.name === segment || DYNAMIC_SEGMENT.test(entry.name)) {
          next.push(...withGroups(child));
        }
      }
    }
    dirs = next;
  }
  return dirs.some((dir) => {
    if (hasPage(dir)) return true;
    if (!existsSync(dir)) return false;
    return readdirSync(dir, { withFileTypes: true }).some(
      (entry) =>
        entry.isDirectory() &&
        OPTIONAL_CATCH_ALL_SEGMENT.test(entry.name) &&
        hasPage(path.join(dir, entry.name)),
    );
  });
}
