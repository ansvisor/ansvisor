import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractBearerToken, requireCronSecret } from './cron-secret.js';

describe('extractBearerToken', () => {
  it('extracts a valid Bearer token (case-insensitive scheme)', () => {
    expect(extractBearerToken('Bearer my-secret')).toBe('my-secret');
    expect(extractBearerToken('bearer my-secret')).toBe('my-secret');
    expect(extractBearerToken('  BEARER   my-secret  ')).toBe('my-secret');
  });

  it('rejects headers without a leading Bearer scheme', () => {
    expect(extractBearerToken('my-secret')).toBeNull();
    expect(extractBearerToken('Basic my-secret')).toBeNull();
    expect(extractBearerToken('prefix Bearer my-secret')).toBeNull();
    expect(extractBearerToken('Bearer')).toBeNull();
    expect(extractBearerToken('Bearer   ')).toBeNull();
    expect(extractBearerToken('')).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
  });
});

describe('requireCronSecret', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function makeRes() {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    return res;
  }

  it('calls next() when Authorization matches CRON_SECRET', () => {
    vi.stubEnv('CRON_SECRET', 'super-secret-value');
    const req = { headers: { authorization: 'Bearer super-secret-value' } };
    const res = makeRes();
    const next = vi.fn();

    requireCronSecret(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('returns 401 when secret is missing, wrong, or malformed', () => {
    vi.stubEnv('CRON_SECRET', 'super-secret-value');
    const headers = [
      undefined,
      'super-secret-value',
      'Basic super-secret-value',
      'prefix Bearer super-secret-value',
      'Bearer wrong-secret',
    ];

    for (const authorization of headers) {
      const req = { headers: { authorization } };
      const res = makeRes();
      const next = vi.fn();

      requireCronSecret(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Unauthorized' });
    }
  });

  it('returns 401 when CRON_SECRET is unset', () => {
    vi.stubEnv('CRON_SECRET', '');
    const req = { headers: { authorization: 'Bearer anything' } };
    const res = makeRes();
    const next = vi.fn();

    requireCronSecret(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });
});
