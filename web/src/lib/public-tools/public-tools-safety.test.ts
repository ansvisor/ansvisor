// @vitest-environment node
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, problemsFrom } from './testing/page-safety';
import { PUBLIC_TOOLS } from './tools';

/**
 * The free public tools are open to anyone, so nothing their pages load may
 * reach a server action, a session, the database, a tracker or the network,
 * but our own /api/public/ for a tool whose list entry says so. The robots.txt
 * builder reaches nothing: what a visitor pastes never leaves the browser.
 */

const TOOLS = path.join(SRC, 'app/[locale]/tools');
/** The checkbox, and the "copied" message: neither sends anything. */
const packages = [/^@radix-ui\/react-checkbox$/, /^sonner$/];

/**
 * The one thing kept in the visitor's browser: the site they checked, when
 * they press Track my brand, for setup to fill in (#3833).
 */
const KEEPS: Record<string, string[]> = {
  'agent-readiness': ['lib/public-tools/checked-site.ts'],
  'compare-agent-readiness': ['lib/public-tools/checked-site.ts'],
};

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
const code = (dir: string) =>
  filesUnder(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'));

describe('the free public tools stay apart from accounts and data', () => {
  it.each(PUBLIC_TOOLS)('$slug reaches $reaches', ({ slug, reaches }) => {
    const entries = code(path.join(TOOLS, slug));
    const { files, problems } = problemsFrom(entries, {
      packages,
      publicApi: reaches === 'public-api',
      keeps: KEEPS[slug],
    });
    expect(problems).toEqual([]);
    // It did follow the imports, down to the shared page.
    expect([...files].some((f) => f.endsWith('public-tools/tool-page.tsx'))).toBe(true);
  });

  it('follows the robots.txt builder to the component the app shows', () => {
    const { files } = problemsFrom(code(path.join(TOOLS, 'robots-txt-builder')), { packages });
    for (const file of ['components/audit/robots-builder.tsx', 'lib/robots-builder.ts']) {
      expect([...files].map((f) => path.relative(SRC, f))).toContain(file);
    }
  });

  it('would notice: a dashboard page fails the same check, a public API allowed or not', () => {
    const page = path.join(SRC, 'app/[locale]/(dashboard)/dashboard/competitors/page.tsx');
    for (const publicApi of [true, false]) {
      const { problems } = problemsFrom([page], { packages, publicApi });
      expect(problems.some((p) => p.includes('a server action'))).toBe(true);
      expect(problems.some((p) => p.includes('server or session code'))).toBe(true);
    }
  }, 30_000);

  it('has a page for each tool on the list, and no other page or handler', () => {
    const slugs = PUBLIC_TOOLS.map((t) => t.slug);
    expect(readdirSync(TOOLS).sort()).toEqual([...slugs].sort());
    for (const slug of slugs) {
      expect(existsSync(path.join(TOOLS, slug, '[[...lang]]/page.tsx')), slug).toBe(true);
    }
    expect(code(TOOLS).filter((f) => /\/(route|layout)\.tsx?$/.test(f))).toEqual([]);
  });
});
