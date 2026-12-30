import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * deletePrompts takes a few prompts per call (PROMPT-006): each prompt's
 * answers and citations go with it, and a whole page in one statement outran
 * the 8-second timeout on big brands. The page calls it in turn.
 */

let trashed: string[] = [];
let visible: Set<string>;
let failWith: string | null = null;
let failAt = 'p1';
let failCode: string | undefined;

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/actions/volumes', () => ({ getPromptVolumes: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => ({ getPromptVisibilitySummaries: vi.fn() }));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: vi.fn() }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: async () => ({ data: [], error: null }),
        in: async (_column: string, ids: string[]) => ({
          data: ids.filter((id) => visible.has(id)).map((id) => ({ id })),
          error: null,
        }),
      }),
    }),
    // trash_put (00797): null for a prompt the caller can't delete.
    rpc: async (fn: string, { p_kind, p_item }: { p_kind: string; p_item: string }) => {
      if (failWith && p_item === failAt)
        return { data: null, error: { message: failWith, code: failCode } };
      if (fn !== 'trash_put' || p_kind !== 'prompt' || !visible.has(p_item)) {
        return { data: null, error: null };
      }
      trashed.push(p_item);
      return { data: `trash-${p_item}`, error: null };
    },
  })),
}));

const { deletePrompt, deletePrompts } = await import('./prompt');
const { PROMPT_DELETE_BATCH } = await import('@/lib/prompt-bulk-actions');

describe('deletePrompts', () => {
  beforeEach(() => {
    trashed = [];
    failAt = 'p1';
    visible = new Set(['p1', 'p2', 'p3', 'p4']);
    failWith = null;
    failCode = undefined;
  });

  it('moves one batch to the trash and returns the ids the caller could delete', async () => {
    visible.delete('p2');
    const result = await deletePrompts(['p1', 'p2', 'p3']);
    expect(result).toEqual({ deletedIds: ['p1', 'p3'] });
    expect(trashed).toEqual(['p1', 'p3']);
  });

  it('refuses more than a batch in one call, and deletes nothing', async () => {
    const ids = Array.from({ length: PROMPT_DELETE_BATCH + 1 }, (_, i) => `p${i + 1}`);
    const result = await deletePrompts(ids);
    expect(result).toEqual({ error: `At most ${PROMPT_DELETE_BATCH} prompts per call.` });
    expect(trashed).toEqual([]);
  });

  it('says when a history was too long to move in time, and nothing went', async () => {
    failWith = 'canceling statement due to statement timeout';
    failCode = '57014';
    expect(await deletePrompts(['p1'])).toEqual({ deletedIds: [], tooLong: true });
    expect(await deletePrompt('p1')).toEqual({ tooLong: true });
    expect(trashed).toEqual([]);
    expect(await deletePrompt('p2')).toEqual({ tooLong: false });
  });

  it('returns a database error as a value', async () => {
    failWith = 'canceling statement due to statement timeout';
    const result = await deletePrompts(['p1']);
    expect(result).toEqual({ error: 'canceling statement due to statement timeout' });
  });

  it('keeps the ones moved before a failure, and stops there', async () => {
    failWith = 'canceling statement due to statement timeout';
    failAt = 'p2';
    expect(await deletePrompts(['p1', 'p2', 'p3'])).toEqual({ deletedIds: ['p1'] });
    expect(trashed).toEqual(['p1']);
  });

  it('makes no call for an empty list', async () => {
    expect(await deletePrompts([])).toEqual({ deletedIds: [] });
    expect(trashed).toEqual([]);
  });
});
