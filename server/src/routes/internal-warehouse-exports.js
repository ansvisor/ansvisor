/**
 * Warehouse exports (00645, scale plan PR 18): what the app's Settings ›
 * Integrations panel asks of this server, after it has checked the person is
 * the workspace's Admin on a plan with `warehouse_export` (web
 * lib/actions/warehouse-export.ts). Server to server, CRON_SECRET auth, as
 * the other internal endpoints. The workspace is the app's, from the
 * person's session.
 *
 * GET  /identity  → 200 { success, awsAccountId, gcsServiceAccount, bigqueryServiceAccount }
 *   Who the customer gives write access to: our AWS account, our GCS
 *   service account, and the same service account for BigQuery when this
 *   server also has a project for its jobs (null when not set up).
 * POST /test { organizationId, connection } → 200 { success, ok, url } | { success, ok: false, error }
 *   Write a small test file to the bucket as typed (a new name each time).
 *   On GCS, in the workspace's own folder, after the ownership check
 *   (warehouse-export-worker.js verifyOwnership): 'bucket_not_verified'
 *   when the bucket also takes files outside it.
 *   On BigQuery { provider: 'bigquery', project, dataset }: no file; the
 *   dataset must carry the workspace's label ('dataset_not_verified'
 *   otherwise), and its tables are made (warehouse-bigquery.js
 *   prepareDataset). `url` is the dataset in the Google Cloud console.
 * POST /run { organizationId } → 202
 *   A pass over the workspace's connection now (warehouse-export-worker.js),
 *   after a connect, a "Try again now" or a "Write a past day…".
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { ownGcsKey } from '../lib/bucket-gcs.js';
import { ownAwsCredentials } from '../lib/bucket-s3.js';
import { logger } from '../lib/logger.js';
import {
  bucketUrl,
  checkConnection,
  errorCodeOf,
  testFileBody,
  testKey,
  writeConnection,
} from '../lib/warehouse-export.js';
import { putObject, runWarehouseExports, verifyOwnership } from '../lib/warehouse-export-worker.js';
import { bigQueryReady, datasetUrl, prepareDataset } from '../lib/warehouse-bigquery.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

router.use((req, res, next) => {
  const auth = req.headers.authorization;
  const secret = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return next();
});

const ACCOUNT_ID = /^[0-9]{12}$/;

router.get('/identity', (_req, res) => {
  const account = process.env.WAREHOUSE_EXPORT_AWS_ACCOUNT_ID ?? '';
  return res.json({
    success: true,
    awsAccountId: ownAwsCredentials() && ACCOUNT_ID.test(account) ? account : null,
    gcsServiceAccount: ownGcsKey()?.clientEmail ?? null,
    bigqueryServiceAccount: bigQueryReady() ? (ownGcsKey()?.clientEmail ?? null) : null,
  });
});

const TestBody = z.object({
  organizationId: z.guid(),
  connection: z.object({
    provider: z.enum(['s3', 'gcs', 'bigquery']),
    bucket: z.string().max(63).optional(),
    prefix: z.string().max(200).optional(),
    region: z.string().max(40).optional(),
    roleArn: z.string().max(600).optional(),
    project: z.string().max(30).optional(),
    dataset: z.string().max(1024).optional(),
  }),
});

router.post('/test', async (req, res) => {
  const parsed = TestBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'Invalid request' });
  }
  const checked = checkConnection(parsed.data.connection);
  if (!checked.ok) return res.json({ success: true, ok: false, error: checked.error });
  if (checked.value.provider === 'bigquery') {
    try {
      await prepareDataset(checked.value, parsed.data.organizationId);
      return res.json({ success: true, ok: true, url: datasetUrl(checked.value) });
    } catch (err) {
      const error = errorCodeOf(err);
      req.log?.warn(
        { organizationId: parsed.data.organizationId, provider: 'bigquery', error },
        '[warehouse-export] dataset refused',
      );
      return res.json({ success: true, ok: false, error });
    }
  }
  const conn = writeConnection(checked.value, parsed.data.organizationId);
  const now = new Date();
  const key = testKey(conn.prefix, now);
  try {
    await verifyOwnership(conn);
    await putObject(conn, key, Buffer.from(testFileBody(now), 'utf8'), 'application/json');
    return res.json({
      success: true,
      ok: true,
      url: `${bucketUrl({ provider: conn.provider, bucket: conn.bucket, prefix: '' })}${key}`,
    });
  } catch (err) {
    const error = errorCodeOf(err);
    req.log?.warn(
      { organizationId: parsed.data.organizationId, provider: conn.provider, error },
      '[warehouse-export] test file refused',
    );
    return res.json({ success: true, ok: false, error });
  }
});

const RunBody = z.object({ organizationId: z.guid() });

router.post('/run', (req, res) => {
  const parsed = RunBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'Invalid request' });
  }
  void runWarehouseExports({ organizationId: parsed.data.organizationId }).catch((err) =>
    logger.error({ err }, '[warehouse-export] asked pass crashed'),
  );
  return res.status(202).json({ success: true });
});

export default router;
