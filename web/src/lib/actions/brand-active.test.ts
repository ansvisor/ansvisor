import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * setBrandActive (#286) and a brand Ansvisor staff stopped (00624): it stays
 * paused, so its Resume is refused with BrandStoppedError, whose digest the
 * browser words (brand_stopped); a pause, and a brand not stopped, go on.
 */

const state = vi.hoisted(() => ({
  stoppedAt: null as string | null,
  updates: [] as Record<string, unknown>[],
  activity: vi.fn(),
  fit: vi.fn(),
}));

vi.mock('@/lib/prompt-capacity', () => ({ fitResumedBrand: state.fit }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: state.activity,
  sessionActorId: async () => 'user-1',
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { staff_stopped_at: state.stoppedAt },
            error: null,
          }),
        }),
      }),
      update: (row: Record<string, unknown>) => {
        state.updates.push(row);
        return {
          eq: () => ({
            select: async () => ({ data: [{ id: 'b1', organization_id: 'o1' }], error: null }),
          }),
        };
      },
    }),
  })),
}));

const { setBrandActive } = await import('./brand');
const { BrandStoppedError } = await import('@/lib/subscription-guard');

beforeEach(() => {
  state.stoppedAt = null;
  state.updates = [];
  state.activity.mockReset();
  state.fit.mockReset().mockResolvedValue(0);
});

describe('setBrandActive', () => {
  it('resumes a paused brand', async () => {
    await expect(setBrandActive('b1', true)).resolves.toEqual({ waiting: 0 });
    expect(state.updates).toEqual([{ is_active: true }]);
    expect(state.activity).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'brand.resumed' }),
    );
  });

  it('says how many of its prompts wait when the plan has no room for all (00810)', async () => {
    state.fit.mockResolvedValue(12);
    await expect(setBrandActive('b1', true)).resolves.toEqual({ waiting: 12 });
    expect(state.fit).toHaveBeenCalledWith('o1', 'b1');
  });

  it('pauses the brand again when it can’t be fitted into the plan', async () => {
    state.fit.mockRejectedValue(new Error('down'));
    await expect(setBrandActive('b1', true)).rejects.toThrow('down');
    expect(state.updates).toEqual([{ is_active: true }, { is_active: false }]);
    expect(state.activity).not.toHaveBeenCalled();
  });

  it('refuses to resume a brand Ansvisor stopped, writing nothing', async () => {
    state.stoppedAt = '2026-12-14T10:00:00Z';
    const refused = setBrandActive('b1', true);
    await expect(refused).rejects.toBeInstanceOf(BrandStoppedError);
    await expect(refused).rejects.toMatchObject({ digest: 'brand_stopped' });
    expect(state.updates).toEqual([]);
    expect(state.activity).not.toHaveBeenCalled();
  });

  it('still pauses it', async () => {
    state.stoppedAt = '2026-12-14T10:00:00Z';
    await setBrandActive('b1', false);
    expect(state.updates).toEqual([{ is_active: false }]);
    expect(state.fit).not.toHaveBeenCalled();
  });
});
