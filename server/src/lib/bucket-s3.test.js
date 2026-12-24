import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BucketError,
  assumeRole,
  clearS3Sessions,
  keyPath,
  putS3Object,
  s3ObjectUrl,
  signV4,
  xmlTag,
} from './bucket-s3.js';

/** AWS's documented example values (Signature Version 4 docs). */
const EXAMPLE = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};

describe('signV4', () => {
  it('matches the S3 docs’ GET Object example', () => {
    const headers = signV4({
      method: 'GET',
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      headers: { range: 'bytes=0-9' },
      service: 's3',
      region: 'us-east-1',
      credentials: EXAMPLE,
      now: new Date('2013-05-24T00:00:00Z'),
      payloadHeader: true,
    });
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
    expect(headers['x-amz-date']).toBe('20130524T000000Z');
    expect(headers.host).toBeUndefined();
  });

  it('signs the session token when there is one', () => {
    const headers = signV4({
      method: 'PUT',
      url: 'https://b.s3.eu-west-1.amazonaws.com/a',
      body: 'x',
      service: 's3',
      region: 'eu-west-1',
      credentials: { ...EXAMPLE, sessionToken: 'tok' },
      now: new Date('2026-12-17T06:12:00Z'),
      payloadHeader: true,
    });
    expect(headers['x-amz-security-token']).toBe('tok');
    expect(headers.authorization).toContain(
      'SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token',
    );
  });
});

describe('keys and URLs', () => {
  it('encodes each segment of a key, keeping the slashes', () => {
    expect(keyPath('ansvisor/answers/date=2026-12-17/brand=acme.ndjson.gz')).toBe(
      'ansvisor/answers/date%3D2026-12-17/brand%3Dacme.ndjson.gz',
    );
  });

  it('uses path-style URLs for buckets with dots', () => {
    expect(s3ObjectUrl('acme', 'eu-west-1', 'a/b')).toBe(
      'https://acme.s3.eu-west-1.amazonaws.com/a/b',
    );
    expect(s3ObjectUrl('acme.data', 'eu-west-1', 'a/b')).toBe(
      'https://s3.eu-west-1.amazonaws.com/acme.data/a/b',
    );
  });

  it('reads a tag from an AWS answer', () => {
    expect(xmlTag('<Error><Code>AccessDenied</Code></Error>', 'Code')).toBe('AccessDenied');
    expect(xmlTag('<x/>', 'Code')).toBeNull();
  });
});

const ENV = {
  WAREHOUSE_EXPORT_AWS_ACCESS_KEY_ID: 'AKIDOWN',
  WAREHOUSE_EXPORT_AWS_SECRET_ACCESS_KEY: 'secret',
};
const CONN = {
  bucket: 'acme-analytics',
  region: 'eu-west-1',
  roleArn: 'arn:aws:iam::555000111222:role/ansvisor-export',
  externalId: 'ansvisor-org1',
};
const STS_OK = `<AssumeRoleResponse><AssumeRoleResult><Credentials>
  <AccessKeyId>ASIATEMP</AccessKeyId><SecretAccessKey>tempsecret</SecretAccessKey>
  <SessionToken>temptoken</SessionToken></Credentials></AssumeRoleResult></AssumeRoleResponse>`;
const answer = (status, text = '') => ({ ok: status < 300, status, text: async () => text });

describe('assumeRole', () => {
  beforeEach(() => clearS3Sessions());

  it('refuses when our own identity is not set up', async () => {
    await expect(assumeRole(CONN, { env: {}, fetchImpl: vi.fn() })).rejects.toMatchObject({
      code: 'not_configured',
    });
  });

  it('asks STS with the role and External ID, and keeps the credentials', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer(200, STS_OK));
    const creds = await assumeRole(CONN, { env: ENV, fetchImpl });
    expect(creds).toEqual({
      accessKeyId: 'ASIATEMP',
      secretAccessKey: 'tempsecret',
      sessionToken: 'temptoken',
    });
    const body = new URLSearchParams(fetchImpl.mock.calls[0][1].body);
    expect(body.get('RoleArn')).toBe(CONN.roleArn);
    expect(body.get('ExternalId')).toBe('ansvisor-org1');
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toContain('Credential=AKIDOWN/');
    await assumeRole(CONN, { env: ENV, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('tells the customer’s refusal from our own key’s', async () => {
    const denied = vi
      .fn()
      .mockResolvedValue(answer(403, '<Error><Code>AccessDenied</Code></Error>'));
    await expect(assumeRole(CONN, { env: ENV, fetchImpl: denied })).rejects.toMatchObject({
      code: 'role_denied',
    });
    const ours = vi
      .fn()
      .mockResolvedValue(answer(403, '<Error><Code>InvalidClientTokenId</Code></Error>'));
    await expect(assumeRole(CONN, { env: ENV, fetchImpl: ours })).rejects.toMatchObject({
      code: 'server_credentials',
    });
  });
});

describe('putS3Object', () => {
  beforeEach(() => clearS3Sessions());

  const run = (putAnswer) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(answer(200, STS_OK))
      .mockResolvedValueOnce(putAnswer);
    return {
      fetchImpl,
      promise: putS3Object(CONN, 'a/b.gz', Buffer.from('x'), 'application/gzip', {
        env: ENV,
        fetchImpl,
      }),
    };
  };

  it('puts the file with the role’s credentials', async () => {
    const { fetchImpl, promise } = run(answer(200));
    await promise;
    const [url, init] = fetchImpl.mock.calls[1];
    expect(url).toBe('https://acme-analytics.s3.eu-west-1.amazonaws.com/a/b.gz');
    expect(init.method).toBe('PUT');
    expect(init.headers['x-amz-security-token']).toBe('temptoken');
    expect(init.headers.authorization).toContain('Credential=ASIATEMP/');
  });

  it.each([
    [403, 'AccessDenied', 'write_denied'],
    [404, 'NoSuchBucket', 'bucket_not_found'],
    [301, 'PermanentRedirect', 'wrong_region'],
    [500, 'InternalError', 'write_failed'],
  ])('maps %s %s to %s', async (status, code, want) => {
    const { promise } = run(answer(status, `<Error><Code>${code}</Code></Error>`));
    await expect(promise).rejects.toBeInstanceOf(BucketError);
    await expect(promise).rejects.toMatchObject({ code: want });
  });
});
