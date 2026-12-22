import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRelayServer, mapEventToEmbed, verifySecret } from './relay.mjs';

test('verifySecret performs constant-time comparison and rejects missing/wrong secrets', () => {
  assert.equal(verifySecret('s3cr3t', 's3cr3t'), true);
  assert.equal(verifySecret('wrong', 's3cr3t'), false);
  assert.equal(verifySecret('s3cr3t-longer', 's3cr3t'), false);
  assert.equal(verifySecret(undefined, 's3cr3t'), false);
  assert.equal(verifySecret('', ''), false);
});

test('maps daily_pulse.created, tracking_run.completed, and webhook.test from docs payloads', () => {
  const pulse = mapEventToEmbed({
    event: 'daily_pulse.created',
    brand: { id: 'uuid', name: 'Acme' },
    pulse: {
      date: '2026-07-30',
      kpis: { visibilityRate: 42.5, visiblePrompts: 17, promptCount: 40, mentions: 31, citations: 12, sentimentPct: 68 },
      highlights: [{ type: 'first_citation' }],
      warnings: [{ type: 'competitor_surge' }],
      insights_url: 'https://app.example.com/dashboard/insights',
    },
  });
  assert.equal(pulse.embeds[0].title, 'Daily Pulse — Acme (2026-07-30)');
  assert.match(pulse.embeds[0].description, /42\.5%/);
  assert.equal(pulse.embeds[0].url, 'https://app.example.com/dashboard/insights');

  const run = mapEventToEmbed({
    event: 'tracking_run.completed',
    brand: { id: 'uuid', name: 'Acme' },
    run: { date: '2026-12-17', source: 'cron', completed_at: '2026-12-17T01:12:30.000Z', result_count: 412 },
  });
  assert.equal(run.embeds[0].title, 'Tracking run completed — Acme');
  assert.match(run.embeds[0].description, /412/);

  const ping = mapEventToEmbed({
    event: 'webhook.test',
    message: 'This is a test webhook from AEO platform.',
    timestamp: '2026-07-30T10:00:00.000Z',
  });
  assert.equal(ping.embeds[0].title, 'Ansvisor webhook test');
  assert.equal(ping.embeds[0].timestamp, '2026-07-30T10:00:00.000Z');
});

test('unknown events return null and oversized fields are truncated to Discord limits', () => {
  assert.equal(mapEventToEmbed({ event: 'unknown.event' }), null);
  const long = mapEventToEmbed({
    event: 'webhook.test',
    message: 'x'.repeat(5000),
  });
  assert.ok(long.embeds[0].description.length <= 4096);

  const longBrand = mapEventToEmbed({
    event: 'tracking_run.completed',
    brand: { name: 'A'.repeat(400) },
    run: { date: '2026-12-17', source: 'cron', result_count: 1 },
  });
  assert.ok(longBrand.embeds[0].title.length <= 256);
});

test('HTTP server returns 401 on bad secret, 204 on unknown event, and forwards valid events', async (t) => {
  const forwarded = [];
  const server = createRelayServer({
    webhookSecret: 'top-secret',
    discordWebhookUrl: 'https://discord.example/api/webhooks/test',
    fetchImpl: async (url, init) => {
      forwarded.push({ url, body: JSON.parse(init.body) });
      return new Response(null, { status: 204 });
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const bad = await fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'nope' },
    body: JSON.stringify({ event: 'webhook.test' }),
  });
  assert.equal(bad.status, 401);

  const unknown = await fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'top-secret' },
    body: JSON.stringify({ event: 'other.event' }),
  });
  assert.equal(unknown.status, 204);

  const ok = await fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'top-secret' },
    body: JSON.stringify({ event: 'webhook.test', message: 'hello' }),
  });
  assert.equal(ok.status, 200);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].body.embeds[0].description, 'hello');
});
