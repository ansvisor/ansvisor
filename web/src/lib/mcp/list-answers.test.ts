// @vitest-environment node
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MCP's list_answers: GET /api/v1/answers' page as a tool, with a smaller
 * page for a model's context. Its params are checked before anything is
 * read; the read itself (answers-export.ts) is the API's, tested there.
 */

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

const listAnswersFor = vi.fn();
vi.mock('./answers-export', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./answers-export')>()),
  listAnswersFor: (...args: unknown[]) => listAnswersFor(...args),
}));

const { createMcpServer } = await import('./server');
const { encodeAnswersCursor } = await import('./answers-export');

const BRAND = '11111111-2222-3333-4444-555555555555';

async function connect() {
  const server = createMcpServer({
    userId: 'user-1',
    email: null,
    organizationId: 'org-1',
    apiKeyId: 'key-1',
    brandAccess: 'all',
    role: 'admin',
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

const textOf = (result: unknown) =>
  ((result as { content: { text: string }[] }).content[0]?.text ?? '') as string;

beforeEach(() => {
  listAnswersFor.mockReset().mockResolvedValue({ answers: [], next_cursor: null });
});

describe('list_answers', () => {
  it('reads 20 answers a page by default, with the filters given', async () => {
    const client = await connect();
    const cursor = encodeAnswersCursor({
      created_at: '2026-12-01T03:00:00.123456+00:00',
      id: '00000000-0000-0000-0000-000000000001',
    });
    const result = await client.callTool({
      name: 'list_answers',
      arguments: {
        brand_id: BRAND,
        date_from: '2026-12-01',
        date_to: '2026-12-01',
        platform: 'chatgpt',
        cursor,
      },
    });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toEqual({ answers: [], next_cursor: null });
    expect(listAnswersFor).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1' }),
      expect.objectContaining({
        brandId: BRAND,
        dateFrom: '2026-12-01',
        dateTo: '2026-12-01',
        platform: 'chatgpt',
        limit: 20,
        cursor: {
          created_at: '2026-12-01T03:00:00.123456+00:00',
          id: '00000000-0000-0000-0000-000000000001',
        },
      }),
    );
  });

  it('refuses a bad date, platform or cursor before reading', async () => {
    const client = await connect();
    for (const extra of [
      { date_from: 'yesterday' },
      { platform: 'Chat GPT' },
      { cursor: 'not-ours' },
    ]) {
      const result = await client.callTool({
        name: 'list_answers',
        arguments: { brand_id: BRAND, ...extra },
      });
      expect(result.isError, JSON.stringify(extra)).toBe(true);
    }
    expect(listAnswersFor).not.toHaveBeenCalled();
  });

  it('takes at most 100 a page', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'list_answers',
      arguments: { brand_id: BRAND, limit: 101 },
    });
    expect(result.isError).toBe(true);
    expect(listAnswersFor).not.toHaveBeenCalled();
  });

  it("answers not found for a brand the key can't read", async () => {
    listAnswersFor.mockResolvedValueOnce(null);
    const client = await connect();
    const result = await client.callTool({ name: 'list_answers', arguments: { brand_id: BRAND } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('Brand not found');
  });
});
