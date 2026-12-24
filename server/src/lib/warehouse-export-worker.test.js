import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const {
  buildBrandDay,
  connectionOf,
  dayWriter,
  orgAllowed,
  ownedPut,
  verifyOwnership,
  writeBrandDay,
} = await import('./warehouse-export-worker.js');
const { PAGE_ROWS } = await import('./warehouse-export.js');

const EXP = {
  id: 'e1',
  organization_id: 'org-1',
  provider: 's3',
  bucket: 'acme-analytics',
  prefix: 'ansvisor',
  region: 'eu-west-1',
  role_arn: 'arn:aws:iam::555000111222:role/ansvisor-export',
  format: 'ndjson',
};
const BRAND = { id: 'b1', name: 'Acme', slug: 'acme', sentiment_enabled: true };
const prompts = new Map([['p1', { text: 'best tents', topic: 'Camping' }]]);

const row = (i, extra = {}) => ({
  id: `r${String(i).padStart(5, '0')}`,
  created_at: `2026-12-17T03:00:00.${String(i % 1000).padStart(3, '0')}+00:00`,
  prompt_id: 'p1',
  platform: i % 2 ? 'gemini' : 'chatgpt',
  model_used: null,
  region: 'US',
  response: 'text',
  citations: [],
  mention_count: 1,
  mention_position: 1,
  mentioned_entity_count: 1,
  citation_count: 0,
  competitor_mentions: [],
  visibility_score: 50,
  sentiment: 'neutral',
  ...extra,
});

/** A day of `n` answers, served a page at a time. */
const pages = (n) => {
  const all = Array.from({ length: n }, (_, i) => row(i));
  return vi.fn(async (_brandId, _day, after) => {
    const from = after ? all.findIndex((r) => r.id === after.id) + 1 : 0;
    return all.slice(from, from + PAGE_ROWS);
  });
};

const lines = (buf) => gunzipSync(buf).toString('utf8').trim().split('\n');

describe('connectionOf', () => {
  it('uses the workspace’s own External ID', () => {
    expect(connectionOf(EXP)).toMatchObject({
      provider: 's3',
      roleArn: EXP.role_arn,
      externalId: 'ansvisor-org-1',
    });
  });
});

const GCS = { ...EXP, provider: 'gcs', region: null, role_arn: null };

describe('connectionOf on GCS', () => {
  it('writes in the workspace’s own folder, under the folder typed', () => {
    expect(connectionOf(GCS)).toEqual({
      provider: 'gcs',
      bucket: 'acme-analytics',
      prefix: 'ansvisor/ansvisor-org-1',
      basePrefix: 'ansvisor',
    });
    expect(connectionOf({ ...GCS, prefix: '' }).prefix).toBe('ansvisor-org-1');
  });

  it('puts the day’s files in the workspace’s folder', async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    await writeBrandDay(
      GCS,
      BRAND,
      '2026-12-17',
      { written_keys: [], byte_size: 0 },
      {
        prompts,
        put,
        readPageImpl: pages(1),
      },
    );
    expect(put.mock.calls[0][1]).toBe(
      'ansvisor/ansvisor-org-1/summary/date=2026-12-17/brand=acme.ndjson.gz',
    );
  });
});

describe('ownedPut', () => {
  it('checks ownership once, before the first file', async () => {
    const order = [];
    const verify = vi.fn(async () => order.push('verify'));
    const put = vi.fn(async (_c, key) => order.push(key));
    const owned = ownedPut(put, verify);
    await owned({}, 'a');
    await owned({}, 'b');
    expect(order).toEqual(['verify', 'a', 'b']);
  });

  it('writes nothing when the check fails', async () => {
    const put = vi.fn();
    const owned = ownedPut(
      put,
      vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'bucket_not_verified' })),
    );
    await expect(owned({}, 'a')).rejects.toMatchObject({ code: 'bucket_not_verified' });
    await expect(owned({}, 'b')).rejects.toMatchObject({ code: 'bucket_not_verified' });
    expect(put).not.toHaveBeenCalled();
  });
});

describe('verifyOwnership', () => {
  it('asks nothing of an S3 bucket', async () => {
    const fetchImpl = vi.fn();
    await verifyOwnership(connectionOf(EXP), { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('orgAllowed', () => {
  it('needs Enterprise and an active subscription', () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(orgAllowed({ plan: 'enterprise', subscription_status: 'active' })).toBe(true);
    expect(orgAllowed({ plan: 'growth', subscription_status: 'active' })).toBe(false);
    expect(orgAllowed({ plan: 'enterprise', subscription_status: 'canceled' })).toBe(false);
    expect(orgAllowed(null)).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe('buildBrandDay', () => {
  it('reads every page and builds the answers and the summary', async () => {
    const readPageImpl = pages(PAGE_ROWS + 3);
    const built = await buildBrandDay(EXP, BRAND, '2026-12-17', { prompts, readPageImpl });
    expect(readPageImpl).toHaveBeenCalledTimes(2);
    expect(built.rows).toBe(PAGE_ROWS + 3);
    const answers = lines(built.answers);
    expect(answers).toHaveLength(PAGE_ROWS + 3);
    expect(JSON.parse(answers[0])).toMatchObject({ prompt: 'best tents', brand: 'Acme', run: 1 });
    const summary = lines(built.summary).map((l) => JSON.parse(l));
    expect(summary.map((s) => s.platform)).toEqual(['chatgpt', 'gemini', 'all']);
    expect(summary[2].answers).toBe(PAGE_ROWS + 3);
  });

  it('starts CSV files with their header', async () => {
    const built = await buildBrandDay({ ...EXP, format: 'csv' }, BRAND, '2026-12-17', {
      prompts,
      readPageImpl: pages(2),
    });
    expect(lines(built.answers)[0]).toMatch(/^id,day,created_at,/);
    expect(lines(built.summary)[0]).toMatch(/^day,brand_id,brand,platform,/);
  });

  it('is null for a day without answers', async () => {
    expect(
      await buildBrandDay(EXP, BRAND, '2026-12-17', { prompts, readPageImpl: pages(0) }),
    ).toBeNull();
  });
});

describe('writeBrandDay', () => {
  const claimed = { written_keys: [], byte_size: 0 };

  it('puts the summary, then the answers', async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    const result = await writeBrandDay(EXP, BRAND, '2026-12-17', claimed, {
      prompts,
      put,
      readPageImpl: pages(3),
    });
    expect(put.mock.calls.map((c) => c[1])).toEqual([
      'ansvisor/summary/date=2026-12-17/brand=acme.ndjson.gz',
      'ansvisor/answers/date=2026-12-17/brand=acme.ndjson.gz',
    ]);
    expect(put.mock.calls[0][0].externalId).toBe('ansvisor-org-1');
    expect(result).toMatchObject({ status: 'written', row_count: 3 });
    expect(result.written_keys).toHaveLength(2);
    expect(result.byte_size).toBeGreaterThan(0);
  });

  it('skips the files a first try put, and says which went before a failure', async () => {
    const summaryKey = 'ansvisor/summary/date=2026-12-17/brand=acme.ndjson.gz';
    const put = vi.fn().mockRejectedValue(Object.assign(new Error('no'), { code: 'write_denied' }));
    const err = await writeBrandDay(
      EXP,
      BRAND,
      '2026-12-17',
      { written_keys: [summaryKey], byte_size: 10 },
      { prompts, put, readPageImpl: pages(3) },
    ).catch((e) => e);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][1]).toContain('/answers/');
    expect(err.code).toBe('write_denied');
    expect(err.writtenKeys).toEqual([summaryKey]);
    expect(err.byteSize).toBe(10);
  });

  it('marks a day without answers empty, with no file', async () => {
    const put = vi.fn();
    const result = await writeBrandDay(EXP, BRAND, '2026-12-17', claimed, {
      prompts,
      put,
      readPageImpl: pages(0),
    });
    expect(put).not.toHaveBeenCalled();
    expect(result.status).toBe('empty');
  });
});

describe('dayWriter on BigQuery', () => {
  const BQ = {
    id: 'e2',
    organization_id: 'org-1',
    provider: 'bigquery',
    bq_project: 'acme-data',
    bq_dataset: 'ansvisor',
  };

  it('gets the dataset ready once a pass, then writes each day into it', async () => {
    const prepare = vi.fn().mockResolvedValue({ location: 'EU' });
    const writeBigQuery = vi.fn().mockResolvedValue({ status: 'written' });
    const put = vi.fn();
    const write = dayWriter(BQ, { prepare, writeBigQuery });
    const readPageImpl = pages(1);
    await write(BRAND, '2026-12-17', {}, { prompts, put, readPageImpl });
    await write(BRAND, '2026-12-16', {}, { prompts, put, readPageImpl });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0].slice(0, 2)).toEqual([
      { provider: 'bigquery', project: 'acme-data', dataset: 'ansvisor' },
      'org-1',
    ]);
    expect(writeBigQuery).toHaveBeenCalledTimes(2);
    expect(writeBigQuery.mock.calls[0][4]).toEqual({ location: 'EU' });
    expect(put).not.toHaveBeenCalled();
  });

  it('writes nothing when the dataset isn’t the workspace’s', async () => {
    const err = Object.assign(new Error('x'), { code: 'dataset_not_verified' });
    const writeBigQuery = vi.fn();
    const write = dayWriter(BQ, { prepare: vi.fn().mockRejectedValue(err), writeBigQuery });
    await expect(write(BRAND, '2026-12-17', {}, { prompts })).rejects.toBe(err);
    expect(writeBigQuery).not.toHaveBeenCalled();
  });

  it('leaves buckets to the file writer', async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    const prepare = vi.fn();
    const write = dayWriter(EXP, { prepare });
    await write(
      BRAND,
      '2026-12-17',
      { written_keys: [] },
      { prompts, put, readPageImpl: pages(1) },
    );
    expect(put).toHaveBeenCalledTimes(2);
    expect(prepare).not.toHaveBeenCalled();
  });
});
