import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const {
  BATCH_MAX,
  StreamInput,
  activityEvent,
  answerError,
  backoffMinutes,
  buildRequest,
  mergeRows,
  postUrl,
  scimEvent,
  streamTarget,
  testEvent,
  tokenNeeded,
} = await import('./log-stream.js');

const ORG = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-23T14:02:11.000Z');

const activityRow = (n, at = `2026-12-23T14:0${n}:00.123456+00:00`) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  organization_id: ORG,
  brand_id: null,
  actor_id: '9b0f3e11-0000-4000-8000-000000000001',
  action: 'team.role_changed',
  target_type: 'member',
  target_id: '51aa07c4-0000-4000-8000-000000000001',
  details: { role: 'manager', previousRole: 'analyst' },
  created_at: at,
});
const scimRow = (n, at) => ({
  id: `10000000-0000-4000-8000-00000000000${n}`,
  organization_id: ORG,
  at,
  event: 'user_deactivated',
  outcome: 'ok',
  reason: null,
  identity_id: 'a0000000-0000-4000-8000-000000000001',
  group_id: null,
  user_id: 'b0000000-0000-4000-8000-000000000001',
  detail: {},
});

const STREAMS = {
  splunk: {
    destination: 'splunk',
    url: 'https://splunk.acme.com:8088',
    options: { index: 'security' },
  },
  datadog: {
    destination: 'datadog',
    url: 'https://http-intake.logs.datadoghq.eu',
    options: { site: 'datadoghq.eu' },
  },
  elastic: {
    destination: 'elastic',
    url: 'https://acme.es.example.com',
    options: { dataStream: 'logs-ansvisor-default' },
  },
  https: {
    destination: 'https',
    url: 'https://siem.acme.com/ingest',
    options: { headerName: 'Authorization' },
  },
};

describe('events', () => {
  it('sends an activity row with its ids and details, as the log keeps it', () => {
    expect(activityEvent(activityRow(1))).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      time: '2026-12-23T14:01:00.123Z',
      source: 'activity',
      action: 'team.role_changed',
      outcome: 'ok',
      workspace_id: ORG,
      brand_id: null,
      actor_id: '9b0f3e11-0000-4000-8000-000000000001',
      target: { type: 'member', id: '51aa07c4-0000-4000-8000-000000000001' },
      details: { role: 'manager', previousRole: 'analyst' },
    });
  });

  it('redacts details that hold a secret or a person’s details, as the activity log does', () => {
    for (const details of [
      { email: 'x' },
      { note: 'sam@acme.com' },
      { nested: { apiKey: 'k' } },
      { header: 'Bearer abc' },
    ]) {
      expect(activityEvent({ ...activityRow(1), details }).details).toEqual({ redacted: true });
      expect(scimEvent({ ...scimRow(1, NOW.toISOString()), detail: details }).details).toEqual({
        redacted: true,
      });
    }
    expect(activityEvent({ ...activityRow(1), details: null }).details).toEqual({});
  });

  it('names a SCIM row scim.<event>, about its person, with its reason', () => {
    const event = scimEvent({
      ...scimRow(1, '2026-12-23T14:00:00Z'),
      outcome: 'skipped',
      reason: 'other_domain',
    });
    expect(event).toMatchObject({
      source: 'scim',
      action: 'scim.user_deactivated',
      outcome: 'skipped',
      target: { type: 'user', id: 'b0000000-0000-4000-8000-000000000001' },
      details: { reason: 'other_domain' },
    });
    expect(JSON.stringify(event)).not.toContain('identity');
  });

  it('merges both logs oldest first, at most the batch, and moves each log’s place past what went', () => {
    const activity = [
      activityRow(1, '2026-12-23T14:00:00Z'),
      activityRow(3, '2026-12-23T14:02:00Z'),
    ];
    const scim = [scimRow(2, '2026-12-23T14:01:00Z')];
    const all = mergeRows(activity, scim);
    expect(all.events.map((e) => e.source)).toEqual(['activity', 'scim', 'activity']);
    expect(all.after).toEqual({
      activity: { at: '2026-12-23T14:02:00Z', id: activity[1].id },
      scim: { at: '2026-12-23T14:01:00Z', id: scim[0].id },
    });
    const two = mergeRows(activity, scim, 2);
    expect(two.events).toHaveLength(2);
    expect(two.after.activity.id).toBe(activity[0].id);
    expect(mergeRows([], []).after).toEqual({ activity: null, scim: null });
    expect(BATCH_MAX).toBe(500);
  });
});

describe('each destination’s format', () => {
  const events = [activityEvent(activityRow(1)), scimEvent(scimRow(2, '2026-12-23T14:05:00Z'))];

  it('Splunk: one HEC event a line, with its sourcetype and index, and the Splunk token header', () => {
    const req = buildRequest(STREAMS.splunk, 'hec-token', events, NOW);
    expect(req.url).toBe('https://splunk.acme.com:8088/services/collector/event');
    expect(req.headers.authorization).toBe('Splunk hec-token');
    const lines = req.body.split('\n').map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      time: Date.parse('2026-12-23T14:01:00.123Z') / 1000,
      source: 'ansvisor',
      sourcetype: 'ansvisor:activity',
      index: 'security',
      event: { action: 'team.role_changed' },
    });
    expect(lines[1].sourcetype).toBe('ansvisor:scim');
    const noIndex = buildRequest({ ...STREAMS.splunk, options: {} }, 't', events, NOW);
    expect(JSON.parse(noIndex.body.split('\n')[0])).not.toHaveProperty('index');
  });

  it('Datadog: a JSON array to the site’s v2 intake, with DD-API-KEY', () => {
    const req = buildRequest(STREAMS.datadog, 'dd-key', events, NOW);
    expect(req.url).toBe('https://http-intake.logs.datadoghq.eu/api/v2/logs');
    expect(req.headers['dd-api-key']).toBe('dd-key');
    const body = JSON.parse(req.body);
    expect(body).toHaveLength(2);
    expect(body[0]).toMatchObject({
      ddsource: 'ansvisor',
      service: 'ansvisor',
      ddtags: 'source:activity,action:team.role_changed',
      message: 'team.role_changed',
      date: '2026-12-23T14:01:00.123Z',
      ansvisor: { workspace_id: ORG },
    });
  });

  it('Elastic: _bulk NDJSON creating into the data stream, ECS fields, ApiKey header', () => {
    const req = buildRequest(STREAMS.elastic, 'es-key', events, NOW);
    expect(req.url).toBe('https://acme.es.example.com/_bulk');
    expect(req.headers).toMatchObject({
      authorization: 'ApiKey es-key',
      'content-type': 'application/x-ndjson',
    });
    expect(req.body.endsWith('\n')).toBe(true);
    const lines = req.body
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toEqual({ create: { _index: 'logs-ansvisor-default' } });
    expect(lines[1]).toMatchObject({
      '@timestamp': '2026-12-23T14:01:00.123Z',
      event: { action: 'team.role_changed', dataset: 'ansvisor.activity', outcome: 'success' },
    });
  });

  it('HTTPS: JSON lines, the token in the header named, and a signature of the time and body', () => {
    const req = buildRequest(STREAMS.https, 'Bearer abc123', events, NOW);
    expect(req.url).toBe('https://siem.acme.com/ingest');
    expect(req.headers.authorization).toBe('Bearer abc123');
    expect(req.headers['x-ansvisor-timestamp']).toBe('1798034531');
    const expected = createHmac('sha256', 'Bearer abc123')
      .update(`1798034531.${req.body}`)
      .digest('hex');
    expect(req.headers['x-ansvisor-signature']).toBe(`sha256=${expected}`);
    expect(req.body.split('\n').map((l) => JSON.parse(l).action)).toEqual([
      'team.role_changed',
      'scim.user_deactivated',
    ]);
  });

  it('keeps a Splunk or Elastic address given with its path', () => {
    expect(postUrl({ ...STREAMS.splunk, url: 'https://s.example/services/collector' })).toBe(
      'https://s.example/services/collector/event',
    );
    expect(postUrl({ ...STREAMS.splunk, url: 'https://s.example/services/collector/event' })).toBe(
      'https://s.example/services/collector/event',
    );
    expect(postUrl({ ...STREAMS.elastic, url: 'https://e.example/_bulk' })).toBe(
      'https://e.example/_bulk',
    );
  });

  it('a test event says what it is', () => {
    expect(testEvent(ORG, NOW, 'id-1')).toMatchObject({
      id: 'id-1',
      source: 'test',
      action: 'stream.test',
      workspace_id: ORG,
    });
  });
});

describe('answers and retries', () => {
  it('reads an answer as taken or as the error the panel explains', () => {
    expect(answerError(STREAMS.splunk, 200, '{"text":"Success"}')).toBeNull();
    expect(answerError(STREAMS.datadog, 202)).toBeNull();
    expect(answerError(STREAMS.elastic, 200, '{"took":3,"errors":false}')).toBeNull();
    expect(answerError(STREAMS.elastic, 200, '{"took":3,"errors":true,"items":[]}')).toBe(
      'rejected',
    );
    expect(answerError(STREAMS.splunk, 401)).toBe('unauthorized');
    expect(answerError(STREAMS.splunk, 403)).toBe('unauthorized');
    expect(answerError(STREAMS.splunk, 404)).toBe('not_found');
    expect(answerError(STREAMS.splunk, 413)).toBe('too_large');
    expect(answerError(STREAMS.splunk, 429)).toBe('rate_limited');
    expect(answerError(STREAMS.splunk, 302)).toBe('redirect');
    expect(answerError(STREAMS.splunk, 503)).toBe('server_error');
    expect(answerError(STREAMS.splunk, 400)).toBe('rejected');
  });

  it('waits 1, 2, 4… at most 60 minutes', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map(backoffMinutes)).toEqual([
      0, 1, 2, 4, 8, 16, 32, 60, 60,
    ]);
  });
});

describe('the stream as saved', () => {
  it('takes only https addresses without credentials, and safe option names', () => {
    const ok = (v) => StreamInput.safeParse(v).success;
    expect(ok({ destination: 'splunk', url: 'https://s.example:8088', options: {} })).toBe(true);
    expect(ok({ destination: 'splunk', url: 'http://s.example:8088', options: {} })).toBe(false);
    expect(ok({ destination: 'splunk', url: 'https://u:p@s.example', options: {} })).toBe(false);
    expect(ok({ destination: 'splunk', url: 'https://s.example', options: { index: 'a b' } })).toBe(
      false,
    );
    expect(ok({ destination: 'datadog', options: { site: 'datadoghq.eu' } })).toBe(true);
    expect(ok({ destination: 'datadog', options: { site: 'evil.example' } })).toBe(false);
    expect(
      ok({ destination: 'elastic', url: 'https://e.example', options: { dataStream: 'logs-a' } }),
    ).toBe(true);
    for (const headerName of ['Content-Type', 'Host', 'X-Ansvisor-Signature', 'bad header']) {
      expect(ok({ destination: 'https', url: 'https://h.example', options: { headerName } })).toBe(
        false,
      );
    }
    expect(
      ok({ destination: 'https', url: 'https://h.example', options: { headerName: 'X-Api-Key' } }),
    ).toBe(true);
  });

  it('keeps Datadog’s intake from its site, and an address without query or trailing slash', () => {
    expect(
      streamTarget({ destination: 'datadog', options: { site: 'us5.datadoghq.com' } }),
    ).toEqual({
      destination: 'datadog',
      url: 'https://http-intake.logs.us5.datadoghq.com',
      options: { site: 'us5.datadoghq.com' },
    });
    expect(
      streamTarget({
        destination: 'splunk',
        url: 'https://s.example:8088/?x=1',
        options: { index: '' },
      }),
    ).toEqual({ destination: 'splunk', url: 'https://s.example:8088', options: {} });
  });

  it('asks for the token again whenever the place it goes changes', () => {
    const saved = { ...STREAMS.https };
    expect(tokenNeeded(null, saved)).toBe(true);
    expect(tokenNeeded(saved, { ...saved })).toBe(false);
    expect(tokenNeeded(saved, { ...saved, url: 'https://elsewhere.example' })).toBe(true);
    expect(tokenNeeded(saved, { ...saved, options: { headerName: 'X-Key' } })).toBe(true);
    expect(tokenNeeded(STREAMS.splunk, { ...STREAMS.splunk, options: { index: 'other' } })).toBe(
      false,
    );
    expect(tokenNeeded(STREAMS.splunk, STREAMS.elastic)).toBe(true);
  });
});
