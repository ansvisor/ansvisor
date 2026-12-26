// @vitest-environment node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { expect, it } from 'vitest';

/**
 * What a page may not bring with its first download: code only a chart, an
 * opened answer or the editor needs, and the app's texts a second time. One
 * import of a small helper is enough to pull all of it in (26 Dec 2026:
 * Competitors downloaded every English text for five of them, 1.3 MB). Load
 * such code with next/dynamic or import(), and keep helpers the page needs in
 * a module of their own.
 */
const HEAVY = [
  /^recharts$/,
  /^@tiptap\//,
  /^react-markdown$/,
  /^shiki$/,
  /^marked$/,
  /messages\/en\.json$/,
];

const PAGES = [
  '(brand-visibility)/insights',
  '(brand-visibility)/mentions',
  '(brand-visibility)/citations',
  '(brand-visibility)/shopping',
  'action-center/actions',
  'audit',
  'competitors',
  'content',
  'dashboards',
  'prompts',
  'traffic',
];

const SRC = join(process.cwd(), 'src');
const file = (path: string) =>
  ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((end) => path + end)
    .find((p) => existsSync(p) && statSync(p).isFile());

/** The modules a file imports for their code: not its types, nor its import() calls. */
function staticImports(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  for (const [, names, from] of code.matchAll(
    /^(?:import|export)\s+(?!type\b)([\w\s{},*$]*?)\s*from\s+['"]([^'"]+)['"]/gm,
  )) {
    const listed = /^\{([\s\S]*)\}$/.exec(names.trim())?.[1].split(',');
    const onlyTypes = listed?.every((n) => !n.trim() || n.trim().startsWith('type '));
    if (!onlyTypes) found.push(from);
  }
  for (const [, from] of code.matchAll(/^import\s+['"]([^'"]+)['"]/gm)) found.push(from);
  return found;
}

/** The first way from the page to something heavy, file by file; null when there is none. */
function wayToHeavy(page: string): string[] | null {
  const start = file(join(SRC, 'app/[locale]/(dashboard)/dashboard', page, 'page.tsx'))!;
  const cameFrom = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  for (let at = queue.shift(); at; at = queue.shift()) {
    const source = readFileSync(at, 'utf8');
    // A server action: the browser gets a call to it, not its code.
    if (/^\s*['"]use server['"]/.test(source)) continue;
    for (const from of staticImports(source)) {
      if (HEAVY.some((h) => h.test(from))) {
        const way = [from];
        for (let f: string | null | undefined = at; f; f = cameFrom.get(f)) {
          way.unshift(relative(SRC, f));
        }
        return way;
      }
      const base = from.startsWith('@/')
        ? join(SRC, from.slice(2))
        : from.startsWith('.')
          ? join(dirname(at), from)
          : null;
      const next = base && file(base);
      if (next && /\.tsx?$/.test(next) && !cameFrom.has(next)) {
        cameFrom.set(next, at);
        queue.push(next);
      }
    }
  }
  return null;
}

it.each(PAGES)('%s opens without the charts, the editor or a second copy of the texts', (page) => {
  expect(wayToHeavy(page)).toBeNull();
});

it('reads imports as the bundler does', () => {
  expect(
    staticImports(
      [
        "import a, { b } from 'one';",
        "import type { C } from 'types';",
        "import { type D, type E } from 'types';",
        "import {\n  type F,\n  g,\n} from 'two';",
        "export { h } from 'three';",
        "import 'four';",
        "const I = dynamic(() => import('later'));",
      ].join('\n'),
    ),
  ).toEqual(['one', 'two', 'three', 'four']);
});
