import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TEAMS_MAX_BYTES,
  byteSize,
  createRelayServer,
  mapEventToCard,
  verifySecret,
} from './relay.mjs';

// Sample payloads from docs/api-reference/webhooks.mdx.
const DAILY_PULSE = {
  event: 'daily_pulse.created',
  brand: { id: 'uuid', name: 'Acme' },
  pulse: {
    date: '2026-07-30',
    frequency: 'daily',
    kpis: {
      visibilityRate: 42.5,
      visiblePrompts: 17,
      promptCount: 40,
      weekRate: 44.1,
      prevWeekRate: 45.3,
      weekTrend: -1.2,
      mentions: 31,
      mentionsChange: 4,
      citations: 12,
      citationsChange: -2,
      sentimentPct: 68,
      sentimentChange: 3,
      totalResults: 120,
    },
    highlights: [
      {
        type: 'first_citation',
        key: 'first_citation:https://acme.example/guide',
        url: 'https://acme.example/guide',
        label: 'Acme guide',
        promptText: 'best widgets',
      },
    ],
    warnings: [
      {
        type: 'competitor_surge',
        key: 'competitor_surge:<id>',
        competitorName: 'Globex',
        from: 20,
        to: 31,
      },
    ],
    degraded_platforms: [],
    insights_url: 'https://app.example.com/dashboard/insights',
  },
};

const TRACKING_RUN = {
  event: 'tracking_run.completed',
  brand: { id: 'uuid', name: 'Acme' },
  run: {
    id: 'uuid',
    source: 'cron',
    date: '2026-12-17',
    started_at: '2026-12-17T00:00:04.000Z',
    completed_at: '2026-12-17T01:12:30.000Z',
    result_count: 412,
  },
};

const WEBHOOK_TEST = {
  event: 'webhook.test',
  message: 'This is a test webhook from AEO platform.',
  timestamp: '2026-07-30T10:00:00.000Z',
};

function card(message) {
  assert.equal(message.type, 'message');
  assert.equal(message.attachments.length, 1);
  assert.equal(message.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  const content = message.attachments[0].content;
  assert.equal(content.type, 'AdaptiveCard');
  return content;
}

function allText(content) {
  return JSON.stringify(content.body);
}

test('verifySecret performs constant-time comparison and rejects missing/wrong secrets', () => {
  assert.equal(verifySecret('s3cr3t', 's3cr3t'), true);
  assert.equal(verifySecret('wrong', 's3cr3t'), false);
  assert.equal(verifySecret('s3cr3t-longer', 's3cr3t'), false);
  assert.equal(verifySecret(undefined, 's3cr3t'), false);
  assert.equal(verifySecret(['s3cr3t'], 's3cr3t'), false);
  assert.equal(verifySecret('', ''), false);
});

test('maps daily_pulse.created to a card with KPIs, highlights, warnings and a link', () => {
  const content = card(mapEventToCard(DAILY_PULSE));
  assert.equal(content.body[0].text, 'Daily Pulse — Acme (2026-07-30)');
  const facts = content.body.find((b) => b.type === 'FactSet').facts;
  assert.deepEqual(facts[0], { title: 'Visibility', value: '42.5% (17/40 prompts)' });
  assert.ok(facts.some((f) => f.title === 'Sentiment' && f.value === '68%'));
  const text = allText(content);
  assert.match(text, /First citation: Acme guide/);
  assert.match(text, /Globex surged: 20 → 31/);
  assert.doesNotMatch(text, /Data collection was low/);
  assert.deepEqual(content.actions, [
    {
      type: 'Action.OpenUrl',
      title: 'Open in Ansvisor',
      url: 'https://app.example.com/dashboard/insights',
    },
  ]);
});

test('daily pulse drops non-https links and notes degraded platforms', () => {
  const content = card(
    mapEventToCard({
      ...DAILY_PULSE,
      pulse: {
        ...DAILY_PULSE.pulse,
        insights_url: 'javascript:alert(1)',
        degraded_platforms: ['gemini'],
      },
    }),
  );
  assert.equal(content.actions, undefined);
  assert.match(allText(content), /Data collection was low on gemini/);
});

test('daily pulse with no KPIs still says a report is ready', () => {
  const content = card(
    mapEventToCard({ event: 'daily_pulse.created', brand: { name: 'Acme' }, pulse: {} }),
  );
  assert.equal(content.body[0].text, 'Daily Pulse — Acme');
  assert.match(allText(content), /A new Daily Pulse report is ready\./);
});

test('long highlight lists are capped with an "and N more" line', () => {
  const highlights = Array.from({ length: 8 }, (_, i) => ({
    type: 'new_engine',
    platform: `engine-${i}`,
  }));
  const content = card(
    mapEventToCard({ ...DAILY_PULSE, pulse: { ...DAILY_PULSE.pulse, highlights } }),
  );
  const text = allText(content);
  assert.match(text, /engine-4/);
  assert.doesNotMatch(text, /engine-5/);
  assert.match(text, /…and 3 more/);
});

test('maps tracking_run.completed and webhook.test from the docs payloads', () => {
  const run = card(mapEventToCard(TRACKING_RUN));
  assert.equal(run.body[0].text, 'Tracking run completed — Acme');
  assert.ok(run.body[1].facts.some((f) => f.title === 'Results stored' && f.value === '412'));

  const ping = card(mapEventToCard(WEBHOOK_TEST));
  assert.equal(ping.body[0].text, 'Ansvisor webhook test');
  assert.equal(ping.body[1].text, 'This is a test webhook from AEO platform.');
  assert.equal(ping.body[2].text, '2026-07-30T10:00:00.000Z');
});

test('unknown or malformed events return null', () => {
  assert.equal(mapEventToCard({ event: 'unknown.event' }), null);
  assert.equal(mapEventToCard({ event: 'opportunity.sent' }), null);
  assert.equal(mapEventToCard(null), null);
  assert.equal(mapEventToCard('webhook.test'), null);
});

test('cards stay within the Teams 28 KB limit for oversized payloads', () => {
  const huge = '𝔸'.repeat(20000); // 4 bytes per character in UTF-8
  const messages = [
    mapEventToCard({ event: 'webhook.test', message: huge, timestamp: huge }),
    mapEventToCard({
      event: 'tracking_run.completed',
      brand: { name: huge },
      run: { date: huge, source: huge },
    }),
    mapEventToCard({
      ...DAILY_PULSE,
      brand: { name: huge },
      pulse: {
        ...DAILY_PULSE.pulse,
        degraded_platforms: Array.from({ length: 500 }, () => huge.slice(0, 50)),
        highlights: Array.from({ length: 50 }, () => ({
          type: 'prompt_gain',
          promptText: huge,
          gain: 3,
        })),
        warnings: Array.from({ length: 50 }, () => ({ type: 'lost_citations', promptText: huge })),
      },
    }),
  ];
  for (const message of messages) {
    assert.ok(byteSize(message) <= TEAMS_MAX_BYTES, `card is ${byteSize(message)} bytes`);
    assert.ok(byteSize(message) <= 28 * 1024);
    card(message);
  }
});

async function startServer(t, options) {
  const server = createRelayServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

function post(base, body, headers = {}) {
  return fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('HTTP server: 401 on wrong/missing secret, 204 on unknown event, forwards valid events', async (t) => {
  const forwarded = [];
  const base = await startServer(t, {
    webhookSecret: 'top-secret',
    teamsWebhookUrl: 'https://teams.example/workflows/test',
    fetchImpl: async (url, init) => {
      forwarded.push({ url, body: JSON.parse(init.body) });
      return new Response(null, { status: 202 });
    },
  });

  assert.equal((await post(base, WEBHOOK_TEST, { 'X-Webhook-Secret': 'nope' })).status, 401);
  assert.equal((await post(base, WEBHOOK_TEST)).status, 401);
  assert.equal(forwarded.length, 0);

  assert.equal(
    (await post(base, { event: 'other.event' }, { 'X-Webhook-Secret': 'top-secret' })).status,
    204,
  );
  assert.equal((await post(base, '{not json', { 'X-Webhook-Secret': 'top-secret' })).status, 400);
  assert.equal(forwarded.length, 0);

  const ok = await post(base, TRACKING_RUN, { 'X-Webhook-Secret': 'top-secret' });
  assert.equal(ok.status, 200);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, 'https://teams.example/workflows/test');
  assert.equal(card(forwarded[0].body).body[0].text, 'Tracking run completed — Acme');

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
});

test('HTTP server: 502 when Teams rejects or is unreachable, 500 when not configured', async (t) => {
  const rejecting = await startServer(t, {
    webhookSecret: 's',
    teamsWebhookUrl: 'https://teams.example/x',
    fetchImpl: async () => new Response('bad', { status: 400 }),
  });
  assert.equal((await post(rejecting, WEBHOOK_TEST, { 'X-Webhook-Secret': 's' })).status, 502);

  const failing = await startServer(t, {
    webhookSecret: 's',
    teamsWebhookUrl: 'https://teams.example/x',
    fetchImpl: async () => {
      throw new Error('network');
    },
  });
  assert.equal((await post(failing, WEBHOOK_TEST, { 'X-Webhook-Secret': 's' })).status, 502);

  const unconfigured = await startServer(t, { webhookSecret: 's', teamsWebhookUrl: '' });
  assert.equal((await post(unconfigured, WEBHOOK_TEST, { 'X-Webhook-Secret': 's' })).status, 500);
});
