import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ record: vi.fn(async () => true) }));
vi.mock('./record', () => ({
  recordPromptChange: h.record,
  sessionActorId: async () => 'user-1',
}));

const { logChangedPrompts } = await import('./prompts');

type Client = Parameters<typeof logChangedPrompts>[0];

const client = {
  from: (table: string) => ({
    select: () => ({
      in: async () => ({
        data:
          table === 'prompt_sets'
            ? [
                { id: 's1', brand_id: 'b1' },
                { id: 's2', brand_id: 'b1' },
                { id: 's3', brand_id: 'b2' },
              ]
            : [],
      }),
      eq: () => ({ maybeSingle: async () => ({ data: { organization_id: 'org-1' } }) }),
    }),
  }),
} as unknown as Client;

describe('logChangedPrompts', () => {
  beforeEach(() => h.record.mockClear());

  it('writes one row per brand, with who did it and what it changed to', async () => {
    await logChangedPrompts(
      client,
      'frequency_changed',
      [
        { id: 'p1', text: 'a', prompt_set_id: 's1' },
        { id: 'p2', text: 'b', prompt_set_id: 's2' },
        { id: 'p3', text: 'c', prompt_set_id: 's3' },
      ],
      { frequency: 'weekly', day: 1 },
    );
    const shared = {
      organizationId: 'org-1',
      actorId: 'user-1',
      details: { frequency: 'weekly', day: 1 },
    };
    expect(h.record.mock.calls).toEqual([
      [
        'frequency_changed',
        {
          ...shared,
          brandId: 'b1',
          prompts: [
            { id: 'p1', text: 'a' },
            { id: 'p2', text: 'b' },
          ],
        },
      ],
      ['frequency_changed', { ...shared, brandId: 'b2', prompts: [{ id: 'p3', text: 'c' }] }],
    ]);
  });

  it('writes nothing when nothing changed, and never throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await logChangedPrompts(client, 'paused', []);
    expect(h.record).not.toHaveBeenCalled();
    h.record.mockRejectedValueOnce(new Error('down'));
    await expect(
      logChangedPrompts(client, 'paused', [{ id: 'p1', text: 'a', prompt_set_id: 's1' }]),
    ).resolves.toBeUndefined();
  });
});
