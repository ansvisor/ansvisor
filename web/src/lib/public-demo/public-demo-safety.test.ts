// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The public demo (/demo, #3839) is open to anyone, so nothing it loads may
 * reach a server action, a session, the database, the API or a tracker. This
 * follows every import from the page down, dynamic ones included, and fails
 * on the first file that could. Packages are an allowlist: a new one is a
 * decision to make here, not a surprise.
 */

const SRC = path.resolve(__dirname, '../..');
const DEMO = path.join(SRC, 'app/[locale]/demo');
const DASHBOARD = path.join(SRC, 'app/[locale]/(dashboard)/dashboard');

const PACKAGES = [
  /^react$/,
  /^next$/,
  /^next\/(link|navigation|dynamic)$/,
  /^next-intl$/,
  // The page's own title and description, on the server.
  /^next-intl\/(server|routing)$/,
  /^next-themes$/,
  /^@base-ui\/react\//,
  /^lucide-react$/,
  /^recharts$/,
  /^(clsx|tailwind-merge|class-variance-authority)$/,
];

/** What a file must not hold, by what it would reach. */
const FORBIDDEN: [string, RegExp][] = [
  ['a server action', /^\s*['"]use server['"]/m],
  [
    'the network',
    /\b(fetch|sendBeacon|importScripts)\s*\(|\bnew\s+(XMLHttpRequest|WebSocket|EventSource)\b/,
  ],
  ['the app API', /['"`]\/api\//],
  ['an environment secret', /process\.env\.(?!NODE_ENV\b|NEXT_PUBLIC_)/],
  ['a cookie or browser storage', /document\.cookie|\b(local|session)Storage\b|indexedDB/],
];
const FORBIDDEN_FILES = /\/lib\/(supabase|actions)\/|\/stores\/|\/app\/api\//;

function resolveLocal(from: string, spec: string): string | null {
  const base = spec.startsWith('@/')
    ? path.join(SRC, spec.slice(2))
    : spec.startsWith('.')
      ? path.resolve(path.dirname(from), spec)
      : null;
  if (!base) return null;
  const found = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((end) => base + end)
    .find((file) => existsSync(file) && statSync(file).isFile());
  if (!found) throw new Error(`${from} imports ${spec}, which wasn't found`);
  return found;
}

/** Every module a file loads when it runs; type-only imports are gone by then. */
function importsOf(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const typesOnly =
        clause?.isTypeOnly ||
        (clause &&
          !clause.name &&
          named &&
          ts.isNamedImports(named) &&
          named.elements.length > 0 &&
          named.elements.every((e) => e.isTypeOnly));
      if (!typesOnly) out.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      out.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const [spec] = node.arguments;
      out.push(
        spec && ts.isStringLiteralLike(spec) ? spec.text : '(an import worked out at run time)',
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return out;
}

function problemsFrom(entries: string[]): { files: Set<string>; problems: string[] } {
  const files = new Set<string>();
  const problems: string[] = [];
  const queue = entries.map((file) => ({ file, via: '' }));
  while (queue.length > 0) {
    const { file, via } = queue.shift()!;
    if (files.has(file)) continue;
    files.add(file);
    const name = `${via}${path.relative(SRC, file)}`;
    if (FORBIDDEN_FILES.test(file)) problems.push(`${name} is server or session code`);
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    for (const [what, pattern] of FORBIDDEN) {
      if (pattern.test(source)) problems.push(`${name} could reach ${what}`);
    }
    for (const spec of importsOf(file, source)) {
      const local = resolveLocal(file, spec);
      if (local) queue.push({ file: local, via: `${name} > ` });
      else if (!PACKAGES.some((p) => p.test(spec))) problems.push(`${name} loads ${spec}`);
    }
  }
  return { files, problems };
}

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
