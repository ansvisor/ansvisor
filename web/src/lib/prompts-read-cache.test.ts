import { describe, expect, it, vi } from 'vitest';
import { cachedRead, forgetBrandReads, READ_CACHE_MS, readCacheKey } from './prompts-read-cache';

describe('cachedRead', () => {
  it('reads once within a minute, and again after it', async () => {
    const read = vi.fn(async () => 'rows');
    const key = readCacheKey('u1', 'b1', 'pageData', { days: 30 });
    await cachedRead(key, read, 1000);
    await cachedRead(key, read, 1000 + READ_CACHE_MS - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await cachedRead(key, read, 1000 + READ_CACHE_MS);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps people and options apart', async () => {
    const read = vi.fn(async () => 'rows');
    await cachedRead(readCacheKey('u2', 'b1', 'pageData', null), read, 0);
    await cachedRead(readCacheKey('u3', 'b1', 'pageData', null), read, 0);
    await cachedRead(readCacheKey('u3', 'b1', 'pageData', { days: 7 }), read, 0);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('forgets a failed read at once', async () => {
    const key = readCacheKey('u4', 'b1', 'pageData', null);
    await expect(cachedRead(key, async () => Promise.reject(new Error('x')), 0)).rejects.toThrow();
    await expect(cachedRead(key, async () => 'ok', 1)).resolves.toBe('ok');
  });

  it('forgets a brand’s reads on demand', async () => {
    const read = vi.fn(async () => 'rows');
    const key = readCacheKey('u5', 'b9', 'pageData', null);
    await cachedRead(key, read, 0);
    forgetBrandReads('b9');
    await cachedRead(key, read, 1);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
