import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { rpc: (...a) => rpc(...a) } }));
const warn = vi.fn();
vi.mock('./logger.js', () => ({ logger: { warn: (...a) => warn(...a) } }));

const { purgeTrash, MAX_TRASH_PURGE_CALLS, TRASH_PURGE_BATCH } = await import('./trash.js');

beforeEach(() => {
  rpc.mockReset();
  warn.mockReset();
});

describe('purgeTrash', () => {
  it('deletes expired items in small batches until a call deletes fewer', async () => {
    rpc
      .mockResolvedValueOnce({ data: TRASH_PURGE_BATCH, error: null })
      .mockResolvedValueOnce({ data: 3, error: null });
    await purgeTrash();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith('trash_purge', { p_limit: TRASH_PURGE_BATCH });
    expect(warn).not.toHaveBeenCalled();
  });

  it('stops after its call budget, and on an error', async () => {
    rpc.mockResolvedValue({ data: TRASH_PURGE_BATCH, error: null });
    await purgeTrash();
    expect(rpc).toHaveBeenCalledTimes(MAX_TRASH_PURGE_CALLS);
    expect(warn).toHaveBeenCalledWith(
      { calls: MAX_TRASH_PURGE_CALLS },
      '[trash] purge stopped early; the rest goes tomorrow',
    );

    rpc.mockReset().mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await purgeTrash();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
