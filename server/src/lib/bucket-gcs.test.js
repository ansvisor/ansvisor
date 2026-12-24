import { createVerify, generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkGcsOwnership,
  clearGcsToken,
  gcsToken,
  gcsUploadUrl,
  ownGcsKey,
  putGcsObject,
  serviceAccountJwt,
} from './bucket-gcs.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const KEY_JSON = JSON.stringify({
  type: 'service_account',
  client_email: 'ansvisor-exports@ansvisor.iam.gserviceaccount.com',
  private_key: privateKey,
});
const ENV = { WAREHOUSE_EXPORT_GCS_KEY: KEY_JSON };

describe('ownGcsKey', () => {
  it('reads the key file as is or as base64', () => {
    expect(ownGcsKey(ENV)?.clientEmail).toBe('ansvisor-exports@ansvisor.iam.gserviceaccount.com');
    expect(
      ownGcsKey({ WAREHOUSE_EXPORT_GCS_KEY: Buffer.from(KEY_JSON).toString('base64') })
        ?.clientEmail,
    ).toBe('ansvisor-exports@ansvisor.iam.gserviceaccount.com');
  });

  it('is null when missing or not a key', () => {
    expect(ownGcsKey({})).toBeNull();
    expect(ownGcsKey({ WAREHOUSE_EXPORT_GCS_KEY: '{"a":1}' })).toBeNull();
  });
});

describe('serviceAccountJwt', () => {
  it('is an RS256 JWT for the token endpoint, signed with the key', () => {
    const key = ownGcsKey(ENV);
    const jwt = serviceAccountJwt(key, new Date('2026-12-17T06:00:00Z'));
    const [head, claims, sig] = jwt.split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    });
    const c = JSON.parse(Buffer.from(claims, 'base64url').toString());
    expect(c.iss).toBe(key.clientEmail);
    expect(c.aud).toBe('https://oauth2.googleapis.com/token');
    expect(c.exp - c.iat).toBe(3600);
    const ok = createVerify('RSA-SHA256')
      .update(`${head}.${claims}`)
      .verify(publicKey, Buffer.from(sig, 'base64url'));
    expect(ok).toBe(true);
  });
});

const json = (status, body) => ({ ok: status < 300, status, json: async () => body });

describe('putGcsObject', () => {
  beforeEach(() => clearGcsToken());

  it('only ever adds a new file', () => {
    expect(gcsUploadUrl('acme-analytics', 'a/date=1/b.gz')).toBe(
      'https://storage.googleapis.com/upload/storage/v1/b/acme-analytics/o?uploadType=media&ifGenerationMatch=0&name=a%2Fdate%3D1%2Fb.gz',
    );
  });

  it('refuses when our service account is not set up', async () => {
    await expect(gcsToken({ env: {}, fetchImpl: vi.fn() })).rejects.toMatchObject({
      code: 'not_configured',
    });
  });

  it('signs in once and uploads with the token', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { access_token: 'tok', expires_in: 3600 }))
      .mockResolvedValue(json(200, {}));
    const deps = { env: ENV, fetchImpl };
    await putGcsObject({ bucket: 'acme' }, 'a.gz', Buffer.from('x'), 'application/gzip', deps);
    await putGcsObject({ bucket: 'acme' }, 'b.gz', Buffer.from('x'), 'application/gzip', deps);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[1][1].headers.authorization).toBe('Bearer tok');
  });

  it.each([
    [412, 'already_exists'],
    [403, 'write_denied'],
    [404, 'bucket_not_found'],
    [401, 'server_credentials'],
    [500, 'write_failed'],
  ])('maps %s to %s', async (status, code) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { access_token: 'tok' }))
      .mockResolvedValueOnce(json(status, {}));
    await expect(
      putGcsObject({ bucket: 'acme' }, 'a.gz', Buffer.from('x'), 'application/gzip', {
        env: ENV,
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code });
  });
});

describe('checkGcsOwnership', () => {
  beforeEach(() => clearGcsToken());

  const probe = (status) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { access_token: 'tok' }))
      .mockResolvedValueOnce(json(status, {}));
    const run = checkGcsOwnership(
      { bucket: 'acme' },
      'ansvisor-00000000-0000-0000-0000-000000000000/_ansvisor_ownership_check.json',
      { env: ENV, fetchImpl },
    );
    return { run, fetchImpl };
  };

  it('passes when the bucket refuses a file outside the workspace’s folder', async () => {
    const { run, fetchImpl } = probe(403);
    await expect(run).resolves.toBeUndefined();
    expect(fetchImpl.mock.calls[1][0]).toContain(
      'name=ansvisor-00000000-0000-0000-0000-000000000000%2F_ansvisor_ownership_check.json',
    );
  });

  it.each([200, 412])('refuses a bucket that takes it (%s)', async (status) => {
    await expect(probe(status).run).rejects.toMatchObject({ code: 'bucket_not_verified' });
  });

  it('passes on the bucket’s own errors', async () => {
    await expect(probe(404).run).rejects.toMatchObject({ code: 'bucket_not_found' });
  });
});
