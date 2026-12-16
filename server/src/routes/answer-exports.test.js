import { Blob } from 'node:buffer';
import { gunzipSync, gzipSync } from 'node:zlib';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The answer export's download (00633): a link the app signed, a ready
 * export, its parts streamed as one gzip file.
 */

const state = vi.hoisted(() => ({ job: null, parts: {}, brand: { slug: 'acme' } }));

const single = (value) => ({
  select: () => single(value),
  eq: () => single(value),
  maybeSingle: async () => ({ data: value(), error: null }),
});

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => single(() => (table === 'answer_exports' ? state.job : state.brand)),
    storage: {
      from: () => ({
        download: async (path) => ({
          data: new Blob([state.parts[path.split('/').pop()]]),
          error: null,
        }),
      }),
    },
  },
}));
vi.mock('../lib/answer-export-worker.js', () => ({
  readyParts: async () => Object.keys(state.parts),
}));

const { signDownload } = await import('../lib/answer-export.js');
const { readZip } = await import('../lib/read-zip.test-helper.js');
const { default: router } = await import('./answer-exports.js');

const ID = '11111111-1111-4111-8111-111111111111';
const log = { error: vi.fn(), warn: vi.fn() };
let server;
let base;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  state.job = {
    id: ID,
    organization_id: 'org',
    brand_id: 'brand',
    day_from: '2026-12-01',
    day_to: '2026-12-02',
    format: 'csv',
    status: 'ready',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  };
  state.parts = {
    'd2026-12-01-000.gz': gzipSync(Buffer.from('row one\n')),
    '0000-header.gz': gzipSync(Buffer.from('header\n')),
    'd2026-12-02-000.gz': gzipSync(Buffer.from('row two\n')),
  };
  const app = express();
  app.use((req, _res, next) => ((req.log = log), next()));
  app.use('/api/answer-exports', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/answer-exports`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const link = (id = ID, secret = 'secret') => {
  const expires = Math.floor(Date.now() / 1000) + 300;
  return `${base}/${id}/download?expires=${expires}&signature=${signDownload(id, expires, secret)}`;
};

describe('GET /api/answer-exports/:id/download', () => {
  it('streams the parts in order as one gzip file, named by brand and range', async () => {
    const res = await fetch(link());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/gzip');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="acme_answers_2026-12-01_2026-12-02.csv.gz"',
    );
    const text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8');
    expect(text).toBe('header\nrow one\nrow two\n');
  });

  it('refuses a link it did not sign', async () => {
    expect((await fetch(link(ID, 'other'))).status).toBe(403);
    expect((await fetch(`${base}/${ID}/download`)).status).toBe(403);
  });

  it('answers gone for an export that is not ready or has expired', async () => {
    state.job.status = 'running';
    expect((await fetch(link())).status).toBe(410);
    state.job.status = 'ready';
    state.job.expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await fetch(link())).status).toBe(410);
    state.job = null;
    expect((await fetch(link())).status).toBe(410);
  });

  it('zips one file per day, each with the CSV header, when the export asks for it', async () => {
    state.job.layout = 'daily';
    state.parts['d2026-12-02-001.gz'] = gzipSync(Buffer.from('row three\n'));
    const res = await fetch(link());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="acme_answers_2026-12-01_2026-12-02.zip"',
    );
    expect(readZip(Buffer.from(await res.arrayBuffer()))).toEqual([
      { name: 'acme_answers_2026-12-01.csv', text: 'header\nrow one\n' },
      { name: 'acme_answers_2026-12-02.csv', text: 'header\nrow two\nrow three\n' },
    ]);
  });

  it('zips NDJSON days with no header', async () => {
    state.job.layout = 'daily';
    state.job.format = 'ndjson';
    delete state.parts['0000-header.gz'];
    const res = await fetch(link());
    expect(readZip(Buffer.from(await res.arrayBuffer()))).toEqual([
      { name: 'acme_answers_2026-12-01.ndjson', text: 'row one\n' },
      { name: 'acme_answers_2026-12-02.ndjson', text: 'row two\n' },
    ]);
  });

  it('gives an export with no parts as an empty gzip file', async () => {
    state.parts = {};
    const res = await fetch(link());
    expect(res.status).toBe(200);
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8')).toBe('');
  });
});
