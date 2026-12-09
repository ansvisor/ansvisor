import { beforeEach, describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
const rpc = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { rpc: (...a) => rpc(...a) } }));

const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
vi.mock('./logger.js', () => ({ logger: log, default: log }));

const { refreshLostSnapshot, resetLostSnapshots } = await import('./lost-snapshot.js');

beforeEach(() => {
  rpc.mockReset();
  log.error.mockReset();
  resetLostSnapshots();
});

describe('refreshLostSnapshot (00595)', () => {
  it('stores the brand’s view through the database function', async () => {
    rpc.mockResolvedValue({ error: null });
    await expect(refreshLostSnapshot('b1')).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith('refresh_visibility_lost_snapshot', { p_brand_id: 'b1' });
  });

  it('logs a failed store and never throws: the reads stay live', async () => {
    rpc.mockResolvedValueOnce({ error: { message: 'timeout' } });
    await expect(refreshLostSnapshot('b1')).resolves.toBe(false);
    rpc.mockRejectedValueOnce(new Error('network'));
    await expect(refreshLostSnapshot('b1')).resolves.toBe(false);
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  it('says nothing on a database before 00595', async () => {
    rpc.mockResolvedValue({ error: { code: 'PGRST202', message: 'no function' } });
    await expect(refreshLostSnapshot('b1')).resolves.toBe(false);
    expect(log.error).not.toHaveBeenCalled();
  });

  // A store asked while one runs may come after newer rollups than the
  // running one read: it runs once more when that ends, however many asked.
  it('runs one store per brand at a time, and once more for those asked meanwhile', async () => {
    let release;
    rpc.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    rpc.mockResolvedValue({ error: null });

    const first = refreshLostSnapshot('b1');
    const second = refreshLostSnapshot('b1');
    const third = refreshLostSnapshot('b1');
    const other = refreshLostSnapshot('b2');
    expect(rpc).toHaveBeenCalledTimes(2); // b1's first store, and b2's

    release({ error: null });
    await expect(Promise.all([first, second, third, other])).resolves.toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(rpc.mock.calls.map(([, args]) => args.p_brand_id)).toEqual(['b1', 'b2', 'b1']);

    // Done: the next ask stores again.
    await refreshLostSnapshot('b1');
    expect(rpc).toHaveBeenCalledTimes(4);
  });
});
