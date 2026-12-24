import { describe, expect, it, vi } from 'vitest';
import type { McpAuthContext } from '@/lib/mcp-auth';

/**
 * list_prompt_suggestions hands each suggestion on with a Demand level among
 * the brand's pending ones, never the AI's guess of its searches (owner,
 * 2026-12-14).
 */

const FUTURE = '2099-01-01T00:00:00Z';
const suggestion = (id: string, est: number | null) => ({
  id,
  suggested_text: `Question ${id}?`,
  topic_name: 'Coffee',
  topic_id: 't1',
  reason: null,
  est_volume: est,
  relevance: 0.8,
  source: 'ai',
  source_data: null,
  generated_at: '2026-12-01T00:00:00Z',
  expires_at: FUTURE,
});
const rows = [
  suggestion('s1', 9000),
  suggestion('s2', 4000),
  suggestion('s3', 300),
  suggestion('s4', null),
];

function builder(table: string) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: async () => ({ data: rows, error: null }),
    maybeSingle: async () => ({ data: table === 'brands' ? { id: 'b1' } : null, error: null }),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (table: string) => builder(table) },
}));

const { listPromptSuggestionsForAgents } = await import('./data');

const auth: McpAuthContext = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  apiKeyId: 'key-1',
  brandAccess: 'all',
  role: 'admin',
};

describe('listPromptSuggestionsForAgents', () => {
  it('gives each suggestion a Demand level among them, and no guessed searches', async () => {
    const read = await listPromptSuggestionsForAgents(auth, 'b1');
    expect(read?.stale).toBe(false);
    expect(read?.suggestions.map((s) => [s.id, s.demand])).toEqual([
      ['s1', 'high'],
      ['s2', 'medium'],
      ['s3', 'low'],
      // No guess, no level.
      ['s4', null],
    ]);
    expect(JSON.stringify(read)).not.toContain('est_volume');
    expect(read?.suggestions[0]).toMatchObject({ suggested_text: 'Question s1?', relevance: 0.8 });
  });

  it('answers null for a brand outside the organization', async () => {
    expect(
      await listPromptSuggestionsForAgents({ ...auth, organizationId: null }, 'b1'),
    ).toBeNull();
  });
});
