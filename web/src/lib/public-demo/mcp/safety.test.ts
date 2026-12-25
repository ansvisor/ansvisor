// @vitest-environment node
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, problemsFrom } from '@/lib/public-tools/testing/page-safety';

/**
 * The demo MCP server (#3840) is open to anyone, so nothing it loads may
 * reach the database, a session, a server action, the API, a model or the
 * network. This follows every import from its route down. A package not
 * listed here (an AI SDK, a Supabase client) fails it.
 */

const HANDLER = 'app/api/public/demo-mcp/route.ts';
const packages = [
  /^@modelcontextprotocol\/sdk\/(server\/(index|webStandardStreamableHttp)|types)\.js$/,
  /^zod$/,
];

describe('the demo MCP server stays apart from accounts and data', () => {
  it('reaches no database, session, API, model, network or secret', () => {
    const { files, problems } = problemsFrom([path.join(SRC, HANDLER)], {
      packages,
      handlers: [HANDLER],
    });
    expect(problems).toEqual([]);
    expect([...files].some((f) => f.endsWith('snapshots/brewline.json'))).toBe(true);
  });

  it('would notice: the signed-in MCP route fails the same check', () => {
    const signedIn = 'app/api/mcp/route.ts';
    const { problems } = problemsFrom([path.join(SRC, signedIn)], {
      packages,
      handlers: [signedIn],
    });
    expect(problems.some((p) => p.includes('server or session code'))).toBe(true);
    expect(problems.some((p) => p.includes('the network'))).toBe(true);
  }, 60_000);

  it('logs nothing but one fixed line', async () => {
    const { readFileSync } = await import('node:fs');
    const dir = path.join(SRC, 'lib/public-demo/mcp');
    const logs = [
      ...readdirSync(dir)
        .filter((f) => !f.includes('.test.'))
        .map((f) => path.join(dir, f)),
      path.join(SRC, HANDLER),
    ].flatMap((f) => readFileSync(f, 'utf8').match(/console\.\w+\(.*/g) ?? []);
    expect(logs).toEqual(["console.error('[demo-mcp] a request failed');"]);
  });
});
