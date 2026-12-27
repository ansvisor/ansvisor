import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/logger.js', () => ({
  logger: {
    fatal: vi.fn(),
    warn: vi.fn(),
  },
}));

describe('createAnonSupabaseClient', () => {
  it('returns null when anonKey is missing instead of falling back to a service key', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret');
    vi.stubEnv('SUPABASE_ANON_KEY', '');

    const { createAnonSupabaseClient } = await import('./supabase.js');
    const create = vi.fn(() => ({ client: true }));

    expect(
      createAnonSupabaseClient({ url: 'https://example.supabase.co', anonKey: '', create }),
    ).toBeNull();
    expect(
      createAnonSupabaseClient({ url: 'https://example.supabase.co', anonKey: undefined, create }),
    ).toBeNull();
    expect(create).not.toHaveBeenCalled();

    vi.unstubAllEnvs();
  });

  it('creates a client with the provided anonKey when set', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-secret');
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon-key-value');

    const { createAnonSupabaseClient } = await import('./supabase.js');
    const fakeClient = { anon: true };
    const create = vi.fn(() => fakeClient);

    const client = createAnonSupabaseClient({
      url: 'https://example.supabase.co',
      anonKey: 'anon-key-value',
      create,
    });

    expect(client).toBe(fakeClient);
    expect(create).toHaveBeenCalledWith('https://example.supabase.co', 'anon-key-value');

    vi.unstubAllEnvs();
  });
});
