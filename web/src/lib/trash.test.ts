import { describe, expect, it, vi } from 'vitest';
import { putInTrash, restoreAll, trashDaysLeft, TrashTooLong, type RestoreResult } from './trash';

const NOW = Date.parse('2026-12-30T10:00:00Z');
const DAY = 86_400_000;

describe('trashDaysLeft', () => {
  it('counts the last day as one, and never goes below none', () => {
    const at = (ms: number) => new Date(NOW + ms).toISOString();
    expect(trashDaysLeft(at(30 * DAY), NOW)).toBe(30);
    expect(trashDaysLeft(at(3 * DAY - 1000), NOW)).toBe(3);
    expect(trashDaysLeft(at(1000), NOW)).toBe(1);
    expect(trashDaysLeft(at(-DAY), NOW)).toBe(0);
  });
});

describe('putInTrash', () => {
  const client = (answer: unknown) => {
    const rpc = vi.fn(async () => answer);
    return { rpc } as unknown as Parameters<typeof putInTrash>[0] & { rpc: typeof rpc };
  };

  it('says whether it moved, and throws what went wrong', async () => {
    const moved = client({ data: 'trash-id', error: null });
    expect(await putInTrash(moved, 'topic', 't1')).toBe(true);
    expect(moved.rpc).toHaveBeenCalledExactlyOnceWith('trash_put', {
      p_kind: 'topic',
      p_item: 't1',
    });
    expect(await putInTrash(client({ data: null, error: null }), 'topic', 't1')).toBe(false);
    await expect(
      putInTrash(client({ data: null, error: { message: 'demo_brand' } }), 'topic', 't1'),
    ).rejects.toThrow('demo_brand');
    const slow = client({ data: null, error: { code: '57014', message: 'canceling statement' } });
    await expect(putInTrash(slow, 'prompt', 'p1')).rejects.toBeInstanceOf(TrashTooLong);
  });
});

describe('restoreAll', () => {
  it('goes on past one that fails, and counts what the person should know', async () => {
    const back = (rest = {}): RestoreResult => ({
      ok: true,
      kind: 'prompt',
      waiting: false,
      lostTopic: false,
      ...rest,
    });
    const restore = vi
      .fn()
      .mockResolvedValueOnce(back({ waiting: true }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: false, reason: 'gone' })
      .mockResolvedValueOnce({ ok: false, reason: 'role' })
      .mockResolvedValueOnce(back({ lostTopic: true }));
    const refs = ['1', '2', '3', '4', '5'].map((id) => ({ id }));
    expect(await restoreAll(refs, restore)).toEqual({
      restored: 2,
      waiting: 1,
      lostTopic: 1,
      failed: 3,
      why: ['role'],
    });
  });
});
