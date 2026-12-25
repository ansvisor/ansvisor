import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/api-reference/openapi.yaml describes every versioned REST API route
// (web/src/app/api/v1/*), and each one has a docs page with a playground
// that docs/mint.json lists. A new route, or one taken away, fails here
// until the spec and the docs follow.
const ROOT = path.resolve(__dirname, '../../..');
const ROUTES_DIR = path.join(ROOT, 'web/src/app/api/v1');
const SPEC = path.join(ROOT, 'docs/api-reference/openapi.yaml');
const MINT = path.join(ROOT, 'docs/mint.json');

const HTTP_METHODS = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS';

function routes(dir = ROUTES_DIR, prefix = '/api/v1'): { path: string; method: string }[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const children = entries
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) =>
      routes(path.join(dir, entry.name), `${prefix}/${entry.name.replace(/^\[(\w+)\]$/, '{$1}')}`),
    );
  const route = path.join(dir, 'route.ts');
  if (!existsSync(route)) return children;

  // The v1 routes either declare their handlers or re-export an MCP handler.
  const source = readFileSync(route, 'utf8');
  const exportedMethods = new RegExp(
    `^export (?:async function |\\{\\s*)(${HTTP_METHODS})\\b`,
    'gm',
  );
  const handlers = [...source.matchAll(exportedMethods)].map((match) => ({
    path: prefix,
    method: match[1],
  }));
  expect(handlers, route).not.toHaveLength(0);
  return [...children, ...handlers];
}

/** Read path keys and their HTTP operations from the spec's indentation. */
function specOperations(spec: string): string[] {
  const paths = [...spec.matchAll(/^ {2}(\/api\/v1\/[a-z0-9_/{}/-]+):\s*$/gm)];
  const methodPattern = new RegExp(`^ {4}(${HTTP_METHODS.toLowerCase()}):\\s*$`, 'gm');
  return paths
    .flatMap((match, index) => {
      const block = spec.slice(
        (match.index ?? 0) + match[0].length,
        paths[index + 1]?.index ?? spec.indexOf('\ncomponents:'),
      );
      return [...block.matchAll(methodPattern)].map(
        (operation) => `${operation[1].toUpperCase()} ${match[1]}`,
      );
    })
    .sort();
}

function mintPages(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(mintPages);
  if (node && typeof node === 'object' && 'pages' in node) {
    return mintPages((node as { pages: unknown }).pages);
  }
  return [];
}

describe('OpenAPI spec of the versioned REST API', () => {
  const spec = readFileSync(SPEC, 'utf8');
  const mint = JSON.parse(readFileSync(MINT, 'utf8')) as {
    openapi?: string;
    navigation: unknown[];
  };

  it('is OpenAPI 3.1', () => {
    expect(spec).toMatch(/^openapi: 3\.1\.\d+$/m);
  });

  it('describes every /api/v1 route and no other', () => {
    expect(specOperations(spec)).toEqual(
      routes()
        .map((route) => `${route.method} ${route.path}`)
        .sort(),
    );
  });

  it('is what docs/mint.json points at', () => {
    expect(mint.openapi).toBe('api-reference/openapi.yaml');
  });

  it('gives every route a docs page that mint.json lists', () => {
    const pages = new Set(mintPages(mint.navigation));
    for (const { path: route, method } of routes()) {
      const slug = route.slice('/api/v1/'.length).replace(/\{(\w+)\}/g, '$1');
      const page = `api-reference/v1/${slug}`;
      expect(pages, page).toContain(page);
      const mdx = readFileSync(path.join(ROOT, 'docs', `${page}.mdx`), 'utf8');
      expect(mdx).toContain(`openapi: "${method} ${route}"`);
    }
  });
});
