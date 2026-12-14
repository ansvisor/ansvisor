import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * A Site Audit page's Target prompts: the suggestions' guessed monthly
 * searches become a Demand level here and never reach the page (owner,
 * 2026-12-14: no AI volume number to a user).
 */

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
  }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'https://api.example' }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/actions/prompt-suggestions', () => ({ acceptSuggestion: vi.fn() }));
vi.mock('@/lib/actions/prompt-workflow', () => ({ addPromptTargetUrl: vi.fn() }));

const { getAuditTargetPrompts } = await import('./audit-target-prompts');

const suggestion = (id: string, estVolume: number | null) => ({
  suggestionId: id,
  text: `prompt ${id}`,
  reason: { kind: 'title' },
  estVolume,
});

afterEach(() => vi.unstubAllGlobals());

describe('getAuditTargetPrompts', () => {
  it('gives each suggestion a Demand level among the others, and drops its searches', async () => {
    const targetPrompts = {
      pageUrl: 'https://example.com/shoes',
      suggested: [
        suggestion('a', 900),
        suggestion('b', 500),
        suggestion('c', 100),
        suggestion('d', null),
      ],
      suggestedTotal: 4,
    };
    const fetch = vi.fn(
      async () => new Response(JSON.stringify({ targetPrompts }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetch);

    const read = await getAuditTargetPrompts('audit-1');
    if (!read.ok) throw new Error('expected a read');
    expect(read.targetPrompts.suggested.map((s) => [s.suggestionId, s.demand])).toEqual([
      ['a', 'high'],
      ['b', 'medium'],
      ['c', 'low'],
      ['d', null],
    ]);
    expect(JSON.stringify(read.targetPrompts)).not.toContain('estVolume');
    expect(read.targetPrompts.suggestedTotal).toBe(4);
    expect(fetch.mock.calls[0]).toEqual([
      'https://api.example/api/audits/audit-1/target-prompts',
      expect.objectContaining({ headers: { Authorization: 'Bearer token' } }),
    ]);
  });
});
