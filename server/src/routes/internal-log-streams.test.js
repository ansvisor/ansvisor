import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * What Settings › Activity log › Stream to your SIEM asks of this server
 * (00681): save, a test event, and a pass now. CRON_SECRET only; the token
 * is sealed and never answered.
 */

const db = { saved: null, updates: [], inserts: [] };
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: db.saved, error: null }),
        update: (values) => {
          db.updates.push(values);
          return chain;
        },
        insert: async (values) => {
          db.inserts.push(values);
          return { error: null };
        },
        then: (resolve) => resolve({ error: null }),
      };
      return chain;
    },
  },
}));

const runLogStreams = vi.fn();
const sendTestEvent = vi.fn();
const credentialsConfigured = vi.fn();
vi.mock('../lib/log-stream-worker.js', () => ({
  credentialsConfigured: () => credentialsConfigured(),
  openToken: (stream) => (stream.secret === 'sealed:saved-token' ? 'saved-token' : null),
  runLogStreams: (...args) => runLogStreams(...args),
  sealToken: (id, token) => `sealed:${token}`,
  sendTestEvent: (...args) => sendTestEvent(...args),
}));

const { default: router } = await import('./internal-log-streams.js');

const ORG = '22222222-2222-4222-8222-222222222222';
const ACTOR = '55555555-5555-4555-8555-555555555555';
const SPLUNK = {
  destination: 'splunk',
  url: 'https://splunk.acme.com:8088',
  options: { index: 'security' },
};
let server;
let url;

const call = (path, { body, secret = 'secret' } = {}) =>
  fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    body: JSON.stringify(body ?? {}),
  });

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  db.saved = null;
  db.updates = [];
  db.inserts = [];
  runLogStreams.mockReset().mockResolvedValue({});
  sendTestEvent.mockReset().mockResolvedValue({ ok: true, status: 200, error: null, ms: 12 });
  credentialsConfigured.mockReset().mockReturnValue(true);
  const app = express();
  app.use(express.json());
  app.use('/api/internal/log-streams', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/log-streams`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

describe('internal log streams', () => {
  it('refuses a caller without the cron secret', async () => {
    const res = await call('/run', { body: { organizationId: ORG }, secret: 'nope' });
    expect(res.status).toBe(401);
    expect(runLogStreams).not.toHaveBeenCalled();
  });

  it('makes a stream with its token sealed, and answers neither token nor secret', async () => {
    const res = await call('/save', {
      body: {
        organizationId: ORG,
        actorId: ACTOR,
        stream: SPLUNK,
        token: 'hec-token-1234',
        sources: ['scim', 'activity'],
      },
    });
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, created: true });
    expect(JSON.stringify(body)).not.toContain('hec-token');
    expect(db.inserts[0]).toMatchObject({
      organization_id: ORG,
      destination: 'splunk',
      url: 'https://splunk.acme.com:8088',
      options: { index: 'security' },
      secret: 'sealed:hec-token-1234',
      secret_last4: '1234',
      sources: ['activity', 'scim'],
      created_by: ACTOR,
    });
  });

  it('needs a token for a new stream, and again when the place it goes changes', async () => {
    let res = await call('/save', {
      body: { organizationId: ORG, actorId: ACTOR, stream: SPLUNK, sources: ['activity'] },
    });
    expect(await res.json()).toMatchObject({ ok: false, error: 'token_required' });

    db.saved = { id: 's1', organization_id: ORG, ...SPLUNK, secret: 'sealed:saved-token' };
    res = await call('/save', {
      body: {
        organizationId: ORG,
        actorId: ACTOR,
        stream: { ...SPLUNK, options: {} },
        sources: ['activity'],
      },
    });
    expect(await res.json()).toMatchObject({ ok: true, created: false });
    expect(db.updates[0]).not.toHaveProperty('secret');

    res = await call('/save', {
      body: {
        organizationId: ORG,
        actorId: ACTOR,
        stream: { ...SPLUNK, url: 'https://elsewhere.example' },
        sources: ['activity'],
      },
    });
    expect(await res.json()).toMatchObject({ ok: false, error: 'token_required' });
  });

  it('says when this server has no key to seal a token with', async () => {
    credentialsConfigured.mockReturnValue(false);
    const res = await call('/save', {
      body: {
        organizationId: ORG,
        actorId: ACTOR,
        stream: SPLUNK,
        token: 'hec-token-1234',
        sources: ['activity'],
      },
    });
    expect(await res.json()).toMatchObject({ ok: false, error: 'not_configured' });
    expect(db.inserts).toEqual([]);
  });

  it('refuses an address that isn’t https', async () => {
    const res = await call('/save', {
      body: {
        organizationId: ORG,
        actorId: ACTOR,
        stream: { ...SPLUNK, url: 'http://splunk.acme.com' },
        token: 'hec-token-1234',
        sources: ['activity'],
      },
    });
    expect(res.status).toBe(400);
  });

  it('tests a typed stream with the typed token, recording nothing', async () => {
    const res = await call('/test', {
      body: { organizationId: ORG, stream: SPLUNK, token: 'typed-token-1' },
    });
    expect(await res.json()).toMatchObject({ ok: true, status: 200 });
    expect(sendTestEvent).toHaveBeenCalledWith({
      organizationId: ORG,
      stream: { ...SPLUNK, url: 'https://splunk.acme.com:8088' },
      token: 'typed-token-1',
      saved: null,
    });
  });

  it('tests the saved stream with its saved token, never a changed place with it', async () => {
    db.saved = { id: 's1', organization_id: ORG, ...SPLUNK, secret: 'sealed:saved-token' };
    let res = await call('/test', { body: { organizationId: ORG } });
    expect(await res.json()).toMatchObject({ ok: true });
    expect(sendTestEvent.mock.calls[0][0]).toMatchObject({ token: 'saved-token', saved: db.saved });

    res = await call('/test', {
      body: { organizationId: ORG, stream: { ...SPLUNK, url: 'https://attacker.example' } },
    });
    expect(await res.json()).toMatchObject({ ok: false, error: 'token_required' });
    expect(sendTestEvent).toHaveBeenCalledTimes(1);
  });

  it('starts a pass for the workspace', async () => {
    const res = await call('/run', { body: { organizationId: ORG } });
    expect(res.status).toBe(202);
    expect(runLogStreams).toHaveBeenCalledWith({ organizationId: ORG });
  });
});
