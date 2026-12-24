import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/api-reference/openapi.yaml describes every Public Metrics API route
// (web/src/app/api/v1/*), and each one has a docs page with a playground
// that docs/mint.json lists. A new route, or one taken away, fails here
// until the spec and the docs follow.
const ROOT = path.resolve(__dirname, '../../..');
const ROUTES_DIR = path.join(ROOT, 'web/src/app/api/v1');
const SPEC = path.join(ROOT, 'docs/api-reference/openapi.yaml');
const MINT = path.join(ROOT, 'docs/mint.json');

function routePaths(): string[] {
  return readdirSync(ROUTES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(path.join(ROUTES_DIR, entry.name, 'route.ts')))
    .map((entry) => `/api/v1/${entry.name}`)
    .sort();
}

/** The keys under `paths:`, read from their two-space indent: no YAML parser needed. */
function specPaths(spec: string): string[] {
  return [...spec.matchAll(/^ {2}(\/api\/v1\/[a-z0-9-]+):\s*$/gm)].map((m) => m[1]).sort();
}

function mintPages(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(mintPages);
  if (node && typeof node === 'object' && 'pages' in node) {
    return mintPages((node as { pages: unknown }).pages);
  }
  return [];
}

describe('OpenAPI spec of the Public Metrics API', () => {
  const spec = readFileSync(SPEC, 'utf8');
  const mint = JSON.parse(readFileSync(MINT, 'utf8')) as {
    openapi?: string;
    navigation: unknown[];
  };

  it('is OpenAPI 3.1', () => {
    expect(spec).toMatch(/^openapi: 3\.1\.\d+$/m);
  });

  it('describes every /api/v1 route and no other', () => {
    expect(specPaths(spec)).toEqual(routePaths());
  });

  it('is what docs/mint.json points at', () => {
    expect(mint.openapi).toBe('api-reference/openapi.yaml');
  });

  it('gives every route a docs page that mint.json lists', () => {
    const pages = new Set(mintPages(mint.navigation));
    for (const route of routePaths()) {
      const slug = route.slice('/api/v1/'.length);
      const page = `api-reference/v1/${slug}`;
      expect(pages, page).toContain(page);
      const mdx = readFileSync(path.join(ROOT, 'docs', `${page}.mdx`), 'utf8');
      expect(mdx).toContain(`openapi: "GET ${route}"`);
    }
  });
});
