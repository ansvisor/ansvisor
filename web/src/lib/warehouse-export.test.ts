import { describe, expect, it } from 'vitest';
import {
  checkWarehouseConnection,
  failedDays,
  groupFilesByDay,
  lastWrittenDay,
  warehouseBigQueryDayQuery,
  warehouseBigQueryLabelCommand,
  warehouseBigQueryUrl,
  warehouseBucketUrl,
  warehouseErrorKey,
  warehouseErrorOf,
  warehouseExternalId,
  warehouseFileKey,
  warehouseGcsCondition,
  warehouseS3Policy,
  warehouseWritePrefix,
  warehouseWriteUrl,
  type WarehouseFile,
} from './warehouse-export';

const file = (over: Partial<WarehouseFile>): WarehouseFile => ({
  brandId: 'b1',
  day: '2026-12-17',
  status: 'written',
  rowCount: 100,
  byteSize: 1000,
  error: null,
  writtenAt: '2026-12-17T06:12:00Z',
  ...over,
});

describe('connection', () => {
  it('checks the fields as the server does', () => {
    expect(
      checkWarehouseConnection({
        provider: 's3',
        bucket: 'acme-analytics',
        prefix: '/ansvisor/',
        region: 'eu-west-1',
        roleArn: 'arn:aws:iam::555000111222:role/ansvisor-export',
      }),
    ).toMatchObject({ ok: true, value: { prefix: 'ansvisor' } });
    expect(checkWarehouseConnection({ provider: 'gcs', bucket: 'A', prefix: '' })).toEqual({
      ok: false,
      error: 'bucket',
    });
    expect(
      checkWarehouseConnection({ provider: 's3', bucket: 'acme', prefix: '', region: 'eu-west-1' }),
    ).toEqual({ ok: false, error: 'role_arn' });
  });

  it('builds the addresses the panel shows', () => {
    expect(warehouseExternalId('org1')).toBe('ansvisor-org1');
    expect(warehouseBucketUrl({ provider: 'gcs', bucket: 'acme', prefix: 'x' })).toBe(
      'gs://acme/x/',
    );
    expect(
      warehouseFileKey({
        prefix: '',
        day: '2026-12-17',
        brandSlug: 'Acme Outdoor',
        format: 'ndjson',
      }),
    ).toBe('answers/date=2026-12-17/brand=acme-outdoor.ndjson.gz');
    expect(JSON.parse(warehouseS3Policy('acme', 'ansvisor'))).toEqual({
      Version: '2012-10-17',
      Statement: [
        { Effect: 'Allow', Action: 's3:PutObject', Resource: 'arn:aws:s3:::acme/ansvisor/*' },
      ],
    });
  });

  it('keeps GCS files in the workspace’s own folder', () => {
    expect(warehouseWritePrefix({ provider: 'gcs', prefix: '/x/' }, 'org1')).toBe(
      'x/ansvisor-org1',
    );
    expect(warehouseWritePrefix({ provider: 'gcs', prefix: '' }, 'org1')).toBe('ansvisor-org1');
    expect(warehouseWritePrefix({ provider: 's3', prefix: 'x' }, 'org1')).toBe('x');
    expect(warehouseWriteUrl({ provider: 'gcs', bucket: 'acme', prefix: 'x' }, 'org1')).toBe(
      'gs://acme/x/ansvisor-org1/',
    );
    expect(warehouseGcsCondition('acme', 'x', 'org1')).toBe(
      'resource.name.startsWith("projects/_/buckets/acme/objects/x/ansvisor-org1/")',
    );
    expect(warehouseErrorOf('bucket_not_verified')).toBe('bucket_not_verified');
  });

  it('checks a BigQuery project and dataset as the server does, with no bucket', () => {
    expect(
      checkWarehouseConnection({
        provider: 'bigquery',
        bucket: 'ignored',
        prefix: 'ignored',
        project: ' acme-data ',
        dataset: 'ansvisor_1',
      }),
    ).toEqual({
      ok: true,
      value: {
        provider: 'bigquery',
        bucket: '',
        prefix: '',
        project: 'acme-data',
        dataset: 'ansvisor_1',
      },
    });
    expect(
      checkWarehouseConnection({
        provider: 'bigquery',
        bucket: '',
        prefix: '',
        project: 'Acme',
        dataset: 'x',
      }),
    ).toEqual({ ok: false, error: 'project' });
    expect(
      checkWarehouseConnection({
        provider: 'bigquery',
        bucket: '',
        prefix: '',
        project: 'acme-data',
        dataset: 'my-set',
      }),
    ).toEqual({ ok: false, error: 'dataset' });
  });

  it('builds what the BigQuery panel shows and copies', () => {
    expect(
      warehouseWriteUrl(
        { provider: 'bigquery', bucket: '', prefix: '', project: 'acme-data', dataset: 'ansvisor' },
        'org1',
      ),
    ).toBe('acme-data.ansvisor');
    expect(warehouseBigQueryUrl('acme-data', 'ansvisor')).toBe(
      'https://console.cloud.google.com/bigquery?project=acme-data&ws=!1m4!1m3!3m2!1sacme-data!2sansvisor',
    );
    expect(warehouseBigQueryLabelCommand('org1', 'acme-data', 'ansvisor')).toBe(
      'bq update --set_label ansvisor_workspace:org1 acme-data:ansvisor',
    );
    expect(
      warehouseBigQueryDayQuery({
        project: 'acme-data',
        dataset: 'ansvisor',
        day: '2026-12-17',
        brandId: 'b1',
      }),
    ).toBe(
      "SELECT * FROM `acme-data.ansvisor.answers` WHERE day = '2026-12-17' AND brand_id = 'b1'",
    );
  });

  it('words a refusal for BigQuery where the bucket words don’t fit', () => {
    expect(warehouseErrorKey('write_denied', 'bigquery')).toBe('errorsBigQuery.write_denied');
    expect(warehouseErrorKey('write_denied', 's3')).toBe('errors.write_denied');
    expect(warehouseErrorKey('dataset_not_found', 'bigquery')).toBe('errors.dataset_not_found');
    expect(warehouseErrorOf('dataset_not_verified')).toBe('dataset_not_verified');
  });

  it('reads an unknown code as a failed write', () => {
    expect(warehouseErrorOf('role_denied')).toBe('role_denied');
    expect(warehouseErrorOf('weird')).toBe('write_failed');
  });
});

describe('files', () => {
  const files = [
    file({ brandId: 'b2', day: '2026-12-17', writtenAt: '2026-12-17T06:20:00Z' }),
    file({ brandId: 'b1', day: '2026-12-17' }),
    file({ brandId: 'b1', day: '2026-12-16', status: 'failed', writtenAt: null }),
    file({ brandId: 'b2', day: '2026-12-16', status: 'failed', writtenAt: null }),
  ];

  it('groups by day, newest first, brands in order', () => {
    const groups = groupFilesByDay(files, ['b1', 'b2']);
    expect(groups.map((g) => g.day)).toEqual(['2026-12-17', '2026-12-16']);
    expect(groups[0].files.map((f) => f.brandId)).toEqual(['b1', 'b2']);
    expect(groups[0].writtenAt).toBe('2026-12-17T06:20:00Z');
    expect(groups[1].failed).toBe(true);
  });

  it('sums the last day written', () => {
    expect(lastWrittenDay(files)).toEqual({
      day: '2026-12-17',
      writtenAt: '2026-12-17T06:20:00Z',
      brands: 2,
      answers: 200,
      bytes: 2000,
    });
    expect(lastWrittenDay([])).toBeNull();
  });

  it('lists the failed days of the last week', () => {
    expect(failedDays(files, '2026-12-17')).toEqual(['2026-12-16']);
    expect(failedDays(files, '2027-01-30')).toEqual([]);
  });
});
