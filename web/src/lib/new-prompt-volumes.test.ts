// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Saved prompts' keyword analysis (funnel stage, Demand) asked of the API
 * at once, rather than left to the nightly sweep; a lost ask never fails
 * the save.
 */

vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));

const { askNewPromptVolumes } = await import('./new-prompt-volumes');

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'secret');
  fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 202 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('askNewPromptVolumes', () => {
  it('asks the API for the brand’s new prompts, with the shared secret', async () => {
    await askNewPromptVolumes('brand-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/api/internal/new-prompt-volumes');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer secret');
    expect(JSON.parse(init.body)).toEqual({ brandId: 'brand-1' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('says when a person picked them, so a first day asks them at once', async () => {
    await askNewPromptVolumes('brand-1', { firstPicks: true });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      brandId: 'brand-1',
      firstPicks: true,
    });
  });

  it('says when they count toward the first 25', async () => {
    await askNewPromptVolumes('brand-1', { firstPicks: true, untilGoal: true });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      brandId: 'brand-1',
      firstPicks: true,
      untilGoal: true,
    });
  });

  it('asks nothing without a brand or the secret', async () => {
    await askNewPromptVolumes(null);
    vi.stubEnv('CRON_SECRET', '');
    await askNewPromptVolumes('brand-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never fails the save when the API can’t be reached', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error('timeout'));
    await expect(askNewPromptVolumes('brand-1')).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
