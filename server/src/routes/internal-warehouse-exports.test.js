import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * What the Settings › Integrations panel asks of this server (00645): who to
 * give access to, a test file, and a pass now. CRON_SECRET only.
 */

const putObject = vi.fn();
const runWarehouseExports = vi.fn();
const verifyOwnership = vi.fn();
vi.mock('../lib/warehouse-export-worker.js', () => ({
  putObject: (...args) => putObject(...args),
  runWarehouseExports: (...args) => runWarehouseExports(...args),
  verifyOwnership: (...args) => verifyOwnership(...args),
}));

const prepareDataset = vi.fn();
vi.mock('../lib/warehouse-bigquery.js', async (importOriginal) => ({
  ...(await importOriginal()),
  prepareDataset: (...args) => prepareDataset(...args),
}));

const { default: router } = await import('./internal-warehouse-exports.js');
const { BucketError } = await import('../lib/bucket-s3.js');

const ORG = '22222222-2222-2222-2222-222222222222';
const S3 = {
  provider: 's3',
  bucket: 'acme-analytics',
  prefix: 'ansvisor',
  region: 'eu-west-1',
  roleArn: 'arn:aws:iam::555000111222:role/ansvisor-export',
};
let server;
let url;

const call = (path, { method = 'GET', body, secret = 'secret' } = {}) =>
  fetch(`${url}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    body: body ? JSON.stringify(body) : undefined,
  });

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  putObject.mockReset().mockResolvedValue(undefined);
  runWarehouseExports.mockReset().mockResolvedValue({});
  verifyOwnership.mockReset().mockResolvedValue(undefined);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.log = { warn: vi.fn(), error: vi.fn() };
    next();
  });
  app.use('/api/internal/warehouse-exports', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/warehouse-exports`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

describe('internal warehouse exports', () => {
  it('refuses without the secret', async () => {
    expect((await call('/identity', { secret: 'nope' })).status).toBe(401);
  });

  it('says who to give access to, only once set up', async () => {
    expect(await (await call('/identity')).json()).toEqual({
      success: true,
      awsAccountId: null,
      gcsServiceAccount: null,
      bigqueryServiceAccount: null,
    });
    vi.stubEnv('WAREHOUSE_EXPORT_AWS_ACCESS_KEY_ID', 'AKID');
    vi.stubEnv('WAREHOUSE_EXPORT_AWS_SECRET_ACCESS_KEY', 's');
    vi.stubEnv('WAREHOUSE_EXPORT_AWS_ACCOUNT_ID', '123456789012');
    vi.stubEnv(
      'WAREHOUSE_EXPORT_GCS_KEY',
      JSON.stringify({ client_email: 'sa@x.iam.gserviceaccount.com', private_key: 'k' }),
    );
    expect(await (await call('/identity')).json()).toMatchObject({
      awsAccountId: '123456789012',
      gcsServiceAccount: 'sa@x.iam.gserviceaccount.com',
      // No project for BigQuery's jobs: not set up for BigQuery.
      bigqueryServiceAccount: null,
    });
    vi.stubEnv('WAREHOUSE_EXPORT_BQ_JOB_PROJECT', 'ansvisor-jobs');
    expect((await (await call('/identity')).json()).bigqueryServiceAccount).toBe(
      'sa@x.iam.gserviceaccount.com',
    );
  });

  it('writes a test file with the workspace’s External ID', async () => {
    const res = await call('/test', {
      method: 'POST',
      body: { organizationId: ORG, connection: { ...S3, externalId: 'theirs' } },
    });
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.url).toMatch(/^s3:\/\/acme-analytics\/ansvisor\/_ansvisor_test\/.+\.json$/);
    const [conn, key, content, type] = putObject.mock.calls[0];
    expect(conn.externalId).toBe(`ansvisor-${ORG}`);
    expect(key).toMatch(/^ansvisor\/_ansvisor_test\//);
    expect(JSON.parse(content.toString())).toMatchObject({ ansvisor: 'test' });
    expect(type).toBe('application/json');
  });

  it('answers why a test file was refused', async () => {
    putObject.mockRejectedValue(new BucketError('role_denied', 'AccessDenied'));
    const body = await (
      await call('/test', { method: 'POST', body: { organizationId: ORG, connection: S3 } })
    ).json();
    expect(body).toEqual({ success: true, ok: false, error: 'role_denied' });
  });

  it('writes a GCS test file in the workspace’s folder, after the ownership check', async () => {
    const body = await (
      await call('/test', {
        method: 'POST',
        body: {
          organizationId: ORG,
          connection: { provider: 'gcs', bucket: 'acme-analytics', prefix: 'ansvisor' },
        },
      })
    ).json();
    expect(body.ok).toBe(true);
    expect(body.url).toMatch(
      new RegExp(`^gs://acme-analytics/ansvisor/ansvisor-${ORG}/_ansvisor_test/.+\\.json$`),
    );
    expect(verifyOwnership.mock.calls[0][0]).toMatchObject({
      provider: 'gcs',
      prefix: `ansvisor/ansvisor-${ORG}`,
      basePrefix: 'ansvisor',
    });
  });

  it('writes no test file to a GCS bucket that isn’t the workspace’s', async () => {
    verifyOwnership.mockRejectedValue(new BucketError('bucket_not_verified'));
    const body = await (
      await call('/test', {
        method: 'POST',
        body: { organizationId: ORG, connection: { provider: 'gcs', bucket: 'acme-analytics' } },
      })
    ).json();
    expect(body).toEqual({ success: true, ok: false, error: 'bucket_not_verified' });
    expect(putObject).not.toHaveBeenCalled();
  });

  it('refuses a connection that isn’t one before writing', async () => {
    const body = await (
      await call('/test', {
        method: 'POST',
        body: { organizationId: ORG, connection: { ...S3, roleArn: 'x' } },
      })
    ).json();
    expect(body).toEqual({ success: true, ok: false, error: 'role_arn' });
    expect(putObject).not.toHaveBeenCalled();
  });

  it('checks a BigQuery dataset and makes its tables, with no file', async () => {
    prepareDataset.mockResolvedValueOnce({ location: 'EU' });
    const connection = { provider: 'bigquery', project: 'acme-data', dataset: 'ansvisor' };
    const body = await (
      await call('/test', { method: 'POST', body: { organizationId: ORG, connection } })
    ).json();
    expect(body).toMatchObject({ success: true, ok: true });
    expect(body.url).toContain('console.cloud.google.com/bigquery?project=acme-data');
    expect(prepareDataset).toHaveBeenCalledWith(connection, ORG);
    expect(putObject).not.toHaveBeenCalled();
  });

  it('answers why a BigQuery dataset was refused', async () => {
    prepareDataset.mockRejectedValueOnce(new BucketError('dataset_not_verified'));
    const connection = { provider: 'bigquery', project: 'acme-data', dataset: 'ansvisor' };
    const body = await (
      await call('/test', { method: 'POST', body: { organizationId: ORG, connection } })
    ).json();
    expect(body).toEqual({ success: true, ok: false, error: 'dataset_not_verified' });
  });

  it('starts a pass for the workspace', async () => {
    const res = await call('/run', { method: 'POST', body: { organizationId: ORG } });
    expect(res.status).toBe(202);
    expect(runWarehouseExports).toHaveBeenCalledWith({ organizationId: ORG });
    expect((await call('/run', { method: 'POST', body: { organizationId: 'x' } })).status).toBe(
      400,
    );
  });
});
