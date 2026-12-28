// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Suggestions decided and drafts written in the web app, noted for the
 * activity log (#3891): one row an action and brand, whose workspace the
 * database says, and never an error for what they are about.
 */

const ORG = 'org-1';
/** Tables as the service role reads them, by the filters that find a row. */
let admin: Record<string, (filters: Record<string, unknown>) => unknown>;
vi.mock('./record', () => ({
  admin: async () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => ((filters[column] = value), query),
        maybeSingle: async () => ({ data: admin[table]?.(filters) ?? null, error: null }),
      };
      return query;
    },
  }),
  sessionActorId: async () => 'user-1',
}));
const written = vi.fn();
const decided = vi.fn();
/** What waits for the answer. */
let waiting: Promise<void>[];
vi.mock('./usage', () => ({
  logAfterAnswer: (log: () => Promise<void>) => void waiting.push(log()),
  logContentWritten: async (entry: unknown) => void written(entry),
  logSuggestions: async (entry: unknown) => void decided(entry),
}));

const { noteDraftWritten, noteRunDismissed, noteSuggestions, noteSuggestionsById } =
  await import('./suggestions');
const { currentVia, viaHeaders, withVia } = await import('./via');

/** The signed-in person's client: the suggestions they can read, by id. */
const session = (brandOf: Record<string, string>, asked: string[][] = []) =>
  ({
    from: () => ({
      select: () => ({
        in: async (_: string, ids: string[]) => {
          asked.push(ids);
          return {
            data: ids.filter((id) => brandOf[id]).map((id) => ({ brand_id: brandOf[id] })),
            error: null,
          };
        },
      }),
    }),
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  waiting = [];
  admin = {
    brands: ({ id }) => (String(id).startsWith('b') ? { organization_id: ORG } : null),
  };
});
const settle = () => Promise.all(waiting);

describe('noteSuggestionsById', () => {
  it('writes one row a brand for suggestions dismissed together, never one each', async () => {
    const asked: string[][] = [];
    const ids = Array.from({ length: 120 }, (_, i) => `s${i}`);
    const brandOf = Object.fromEntries(ids.map((id, i) => [id, i < 2 ? 'b2' : 'b1']));
    delete brandOf.s119; // not theirs to read
    noteSuggestionsById(session(brandOf, asked), { kind: 'prompt', decision: 'dismissed', ids });
    await settle();
    expect(asked.map((list) => list.length)).toEqual([100, 20]);
    const row = { kind: 'prompt', decision: 'dismissed', organizationId: ORG, userId: 'user-1' };
    expect(decided.mock.calls.map(([entry]) => entry)).toEqual([
      { ...row, brandId: 'b2', count: 2, via: undefined },
      { ...row, brandId: 'b1', count: 117, via: undefined },
    ]);
  });

  it('reads and writes nothing for none', async () => {
    noteSuggestionsById(session({}), { kind: 'topic', decision: 'dismissed', ids: [] });
    expect(waiting).toEqual([]);
  });
});

describe('noteSuggestions', () => {
  it('takes the workspace from the brand, and says when an agent did it', async () => {
    withVia('agent', () =>
      noteSuggestions(
        { userId: 'user-2' },
        { kind: 'opportunity', decision: 'accepted', brandId: 'b1', count: 1 },
      ),
    );
    noteSuggestions(session({}), {
      kind: 'prompt',
      decision: 'accepted',
      brandId: 'gone',
      count: 3,
    });
    await settle();
    expect(decided.mock.calls).toEqual([
      [
        {
          kind: 'opportunity',
          decision: 'accepted',
          brandId: 'b1',
          count: 1,
          organizationId: ORG,
          userId: 'user-2',
          via: 'agent',
        },
      ],
    ]);
  });

  it('never throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.brands = () => {
      throw new Error('down');
    };
    noteSuggestions(session({}), { kind: 'topic', decision: 'accepted', brandId: 'b1', count: 1 });
    await expect(settle()).resolves.toBeDefined();
    expect(decided).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('what Chat and its agents did', () => {
  it('is written only for a draft or a suggestion of the person’s workspace', async () => {
    const own = (filters: Record<string, unknown>) =>
      filters['brands.organization_id'] === ORG ? { brand_id: 'b1' } : null;
    admin.content_drafts = own;
    admin.prompt_suggestions = own;
    withVia('chat', () => {
      noteDraftWritten({ userId: 'user-1', organizationId: ORG }, 'd1', 'edits');
      noteDraftWritten({ userId: 'user-1', organizationId: 'org-2' }, 'd1', 'edits');
      noteDraftWritten({ userId: 'user-1', organizationId: null }, 'd1', 'edits');
      noteRunDismissed({ userId: 'user-1', organizationId: ORG }, 's1');
      noteRunDismissed({ userId: 'user-1', organizationId: 'org-2' }, 's1');
    });
    await settle();
    const who = { organizationId: ORG, brandId: 'b1', userId: 'user-1', via: 'chat' };
    expect(written.mock.calls).toEqual([[{ ...who, kind: 'edits', draftId: 'd1' }]]);
    expect(decided.mock.calls).toEqual([
      [{ ...who, kind: 'prompt', decision: 'dismissed', count: 1 }],
    ]);
  });

  it('is told to the API in a header, only inside a Chat write', async () => {
    expect(viaHeaders()).toEqual({});
    await withVia('chat', async () => {
      await Promise.resolve();
      expect(viaHeaders()).toEqual({ 'X-Activity-Via': 'chat' });
    });
    expect(currentVia()).toBeUndefined();
  });
});
