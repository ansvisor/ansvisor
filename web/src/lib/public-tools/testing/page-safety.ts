import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * For tests: what a public page (/demo, /tools) could reach. Follows every
 * import from the page down, dynamic ones included, and names each file that
 * could reach a server action, a session, the database, the API or a tracker.
 * Packages are an allowlist: a new one is a decision to make, not a surprise.
 */

export const SRC = path.resolve(__dirname, '../../..');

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

/**
 * Every file the entries load, and what is wrong with it. `publicApi`: the
 * page may call our own /api/public/ routes, so fetch and their address pass.
 * `keeps`: the files that may use browser storage, by their path in src.
 * `handlers`: the API routes among the entries, by their path in src; what
 * they import is checked like the rest.
 */
export function problemsFrom(
  entries: string[],
  {
    packages = [],
    publicApi = false,
    keeps = [],
    handlers = [],
  }: {
    packages?: RegExp[];
    publicApi?: boolean;
    keeps?: string[];
    handlers?: string[];
  } = {},
): { files: Set<string>; problems: string[] } {
  const allowed = [...PACKAGES, ...packages];
  const files = new Set<string>();
  const problems: string[] = [];
  const queue = entries.map((file) => ({ file, via: '' }));
  while (queue.length > 0) {
    const { file, via } = queue.shift()!;
    if (files.has(file)) continue;
    files.add(file);
    const name = `${via}${path.relative(SRC, file)}`;
    const isHandler = handlers.includes(path.relative(SRC, file));
    if (FORBIDDEN_FILES.test(file) && !isHandler)
      problems.push(`${name} is server or session code`);
    if (!/\.tsx?$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    const mayKeep = keeps.includes(path.relative(SRC, file));
    const source = publicApi
      ? text.replace(/(['"`])\/api\/public\//g, '$1').replace(/\bfetch\s*\(/g, '(')
      : text;
    for (const [what, pattern] of FORBIDDEN) {
      if (mayKeep && what === 'a cookie or browser storage') continue;
      if (pattern.test(source)) problems.push(`${name} could reach ${what}`);
    }
    for (const spec of importsOf(file, text)) {
      const local = resolveLocal(file, spec);
      if (local) queue.push({ file: local, via: `${name} > ` });
      else if (!allowed.some((p) => p.test(spec))) problems.push(`${name} loads ${spec}`);
    }
  }
  return { files, problems };
}
