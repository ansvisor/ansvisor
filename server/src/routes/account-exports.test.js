import { Blob } from 'node:buffer';
import { gzipSync } from 'node:zlib';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The account export's download (00642): a link the app signed for an
 * Admin, a ready export, its sections zipped as they stream with a README.
 */

const state = vi.hoisted(() => ({ job: null, person: null, parts: {}, manifest: null }));

const single = (value) => ({
  select: () => single(value),
  eq: () => single(value),
  maybeSingle: async () => ({ data: value(), error: null }),
});

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) =>
      single(() =>
        table === 'account_exports'
          ? state.job
          : table === 'profiles'
            ? state.person
            : { name: 'Brewline', slug: 'brewline' },
      ),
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
vi.mock('../lib/account-export-worker.js', () => ({
  readyParts: async () => Object.keys(state.parts),
  readManifest: async () => state.manifest,
}));

const { signDownload } = await import('../lib/account-export.js');
const { readZip } = await import('../lib/read-zip.test-helper.js');
const { default: router } = await import('./account-exports.js');

const ID = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const log = { error: vi.fn(), warn: vi.fn() };
let server;
let base;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  state.job = {
    id: ID,
    organization_id: 'org',
    scope: 'brands',
    brand_ids: ['b1'],
    format: 'csv',
    status: 'ready',
    created_at: '2026-12-17T10:00:00Z',
    ready_at: '2026-12-17T11:00:00Z',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  };
  state.person = { id: USER, role: 'admin' };
  state.manifest = {
    brands: [{ id: 'b1', name: 'Acme', slug: 'acme' }],
    sections: [
      { kind: 'table', path: 'brands/acme/topics.csv', format: 'csv', columns: ['id', 'name'] },
      { kind: 'table', path: 'brands/acme/reports.ndjson', format: 'ndjson', columns: ['id'] },
    ],
  };
  state.parts = {
    's0000-0001.gz': gzipSync(Buffer.from('t2,Tea\n')),
    's0000-0000.gz': gzipSync(Buffer.from('t1,Coffee\n')),
    'manifest.json.gz': gzipSync(Buffer.from('{}')),
  };
  const app = express();
  app.use((req, _res, next) => ((req.log = log), next()));
  app.use('/api/account-exports', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/account-exports`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const link = ({ id = ID, user = USER, signedFor = USER, secret = 'secret' } = {}) => {
  const expires = Math.floor(Date.now() / 1000) + 300;
  return `${base}/${id}/download?u=${user}&expires=${expires}&signature=${signDownload(id, signedFor, expires, secret)}`;
};

describe('GET /api/account-exports/:id/download', () => {
  it('zips the README and each section, a CSV with its header, in order', async () => {
    const res = await fetch(link());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="ansvisor-export_brewline_2026-12-17.zip"',
    );
    const entries = readZip(Buffer.from(await res.arrayBuffer()));
    expect(entries.map((e) => e.name)).toEqual([
      'README.md',
      'brands/acme/topics.csv',
      'brands/acme/reports.ndjson',
    ]);
    expect(entries[0].text).toContain('Workspace: Brewline');
    expect(entries[1].text).toBe('id,name\nt1,Coffee\nt2,Tea\n');
    expect(entries[2].text).toBe('');
  });

  it('refuses a link it did not sign, or signed for someone else', async () => {
    expect((await fetch(link({ secret: 'other' }))).status).toBe(403);
    expect((await fetch(link({ signedFor: 'someone' }))).status).toBe(403);
    expect((await fetch(`${base}/${ID}/download`)).status).toBe(403);
  });

  it('refuses a person who is no longer the workspace’s Admin', async () => {
    state.person = { id: USER, role: 'analyst' };
    expect((await fetch(link())).status).toBe(403);
    state.person = null;
    expect((await fetch(link())).status).toBe(403);
  });

  it('answers gone for an export that is not ready or has expired', async () => {
    state.job.status = 'running';
    expect((await fetch(link())).status).toBe(410);
    state.job.status = 'ready';
    state.job.expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await fetch(link())).status).toBe(410);
  });
});
