// @vitest-environment node
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, problemsFrom } from '@/lib/public-tools/testing/page-safety';

/**
 * The public demo (/demo, #3839) is open to anyone, so nothing it loads may
 * reach a server action, a session, the database, the API or a tracker. This
 * follows every import from the page down, dynamic ones included, and fails
 * on the first file that could. Packages are an allowlist: a new one is a
 * decision to make here, not a surprise.
 */

const DEMO = path.join(SRC, 'app/[locale]/demo');
const DASHBOARD = path.join(SRC, 'app/[locale]/(dashboard)/dashboard');

const demoFiles = readdirSync(DEMO).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'));

describe('the public demo stays apart from accounts and data', () => {
  it('reaches no server action, session, database, API, tracker or secret', () => {
    const { files, problems } = problemsFrom(demoFiles.map((f) => path.join(DEMO, f)));
    expect(problems).toEqual([]);
    // It did follow the imports, down to the sample itself.
    expect(files.size).toBeGreaterThan(20);
    expect([...files].some((f) => f.endsWith('snapshots/brewline.json'))).toBe(true);
  });

  it('would notice: the signed-in page of the same name fails the same check', () => {
    const { problems } = problemsFrom([path.join(DASHBOARD, 'competitors/page.tsx')]);
    expect(problems.some((p) => p.includes('a server action'))).toBe(true);
    expect(problems.some((p) => p.includes('server or session code'))).toBe(true);
  }, 30_000);

  it('is one page: no other route, handler or layout sits under it', () => {
    const entries = readdirSync(DEMO, { withFileTypes: true });
    expect(entries.filter((e) => e.isDirectory()).map((e) => e.name)).toEqual([]);
    expect(demoFiles.filter((f) => !f.startsWith('_'))).toEqual(['page.tsx']);
  });
});
