import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

// Teams rejects messages over 28 KB. Stay a little under it (bytes of the whole posted body).
export const TEAMS_MAX_BYTES = 28_000;
const TITLE_LIMIT = 200;
const TEXT_LIMIT = 500;
const MAX_LIST_ITEMS = 5;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

/**
 * Truncate text cleanly so card fields stay short.
 */
export function truncate(text, max) {
  const str = String(text ?? '');
  if (str.length <= max) return str;
  return `${str.slice(0, Math.max(0, max - 1))}…`;
}

/**
 * Constant-time secret check for the X-Webhook-Secret header.
 */
export function verifySecret(receivedHeader, expectedSecret) {
  if (!expectedSecret) return false;
  const received = Buffer.from(typeof receivedHeader === 'string' ? receivedHeader : '');
  const expected = Buffer.from(expectedSecret);
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(received, expected);
}

function describeHighlight(h) {
  switch (h?.type) {
    case 'first_citation':
      return `First citation: ${h.label || h.url || 'a page'}`;
    case 'prompt_gain':
      return `Gained on "${h.promptText ?? 'a prompt'}"${h.gain !== undefined ? ` (+${h.gain})` : ''}`;
    case 'competitor_overtaken':
      return `Overtook ${h.competitorName ?? 'a competitor'}`;
    case 'new_engine':
      return `Now visible on ${h.platform ?? 'a new engine'}`;
    default:
      return h?.type ? String(h.type) : null;
  }
}

function describeWarning(w) {
  switch (w?.type) {
    case 'sharp_drop':
      return `Sharp visibility drop: ${w.from} → ${w.to}`;
    case 'visibility_slipping':
      return `Visibility slipping: ${w.from} → ${w.to}`;
    case 'competitor_surge':
      return `${w.competitorName ?? 'A competitor'} surged: ${w.from} → ${w.to}`;
    case 'competitor_crossed':
      return `${w.competitorName ?? 'A competitor'} passed you: ${w.competitorRate} vs ${w.brandRate}`;
    case 'lost_citations':
      return `Lost citations on "${w.promptText ?? 'a prompt'}"`;
    default:
      return w?.type ? String(w.type) : null;
  }
}

function titleBlock(text) {
  return {
    type: 'TextBlock',
    text: truncate(text, TITLE_LIMIT),
    weight: 'Bolder',
    size: 'Medium',
    wrap: true,
  };
}

function textBlock(text, extra = {}) {
  return { type: 'TextBlock', text: truncate(text, TEXT_LIMIT), wrap: true, ...extra };
}

function factSet(facts) {
  return {
    type: 'FactSet',
    facts: facts.map(([title, value]) => ({
      title: truncate(title, TITLE_LIMIT),
      value: truncate(value, TEXT_LIMIT),
    })),
  };
}

function listSection(heading, items, color) {
  const lines = items.filter(Boolean).slice(0, MAX_LIST_ITEMS);
  if (lines.length === 0) return [];
  const extra = items.filter(Boolean).length - lines.length;
  if (extra > 0) lines.push(`…and ${extra} more`);
  return [
    textBlock(heading, { weight: 'Bolder', spacing: 'Medium', ...(color ? { color } : {}) }),
    ...lines.map((line) => textBlock(`• ${line}`, { spacing: 'None' })),
  ];
}

/**
 * Wrap Adaptive Card body elements in the message shape the Teams Workflows
 * "When a Teams webhook request is received" trigger expects.
 */
export function wrapCard(body, actions = []) {
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          ...(actions.length > 0 ? { actions } : {}),
        },
      },
    ],
  };
}

export function byteSize(message) {
  return Buffer.byteLength(JSON.stringify(message), 'utf8');
}

/**
 * Keep a card under TEAMS_MAX_BYTES: drop body elements from the end (keeping the
 * title), then fall back to the title alone.
 */
export function fitCard(body, actions = []) {
  let parts = [...body];
  let message = wrapCard(parts, actions);
  while (byteSize(message) > TEAMS_MAX_BYTES && parts.length > 1) {
    parts = parts.slice(0, -1);
    message = wrapCard(parts, actions);
  }
  if (byteSize(message) > TEAMS_MAX_BYTES) {
    message = wrapCard([titleBlock('Ansvisor notification')]);
  }
  return message;
}

/**
 * Map supported Ansvisor webhook payloads to a Teams Adaptive Card message.
 * Returns null for unknown events (caller responds 204).
 */
export function mapEventToCard(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const event = payload.event;

  if (event === 'daily_pulse.created') {
    const brandName = payload.brand?.name || 'Brand';
    const pulse = payload.pulse ?? {};
    const kpis = pulse.kpis ?? {};
    const facts = [];
    if (kpis.visibilityRate !== undefined) {
      facts.push([
        'Visibility',
        `${kpis.visibilityRate}% (${kpis.visiblePrompts ?? '?'}/${kpis.promptCount ?? '?'} prompts)`,
      ]);
    }
    if (kpis.mentions !== undefined) facts.push(['Mentions', String(kpis.mentions)]);
    if (kpis.citations !== undefined) facts.push(['Citations', String(kpis.citations)]);
    if (kpis.sentimentPct !== undefined) facts.push(['Sentiment', `${kpis.sentimentPct}%`]);

    const body = [titleBlock(`Daily Pulse — ${brandName}${pulse.date ? ` (${pulse.date})` : ''}`)];
    if (facts.length > 0) body.push(factSet(facts));
    else body.push(textBlock('A new Daily Pulse report is ready.'));
    if (Array.isArray(pulse.highlights)) {
      body.push(...listSection('Highlights', pulse.highlights.map(describeHighlight), 'Good'));
    }
    if (Array.isArray(pulse.warnings)) {
      body.push(...listSection('Warnings', pulse.warnings.map(describeWarning), 'Attention'));
    }
    if (Array.isArray(pulse.degraded_platforms) && pulse.degraded_platforms.length > 0) {
      body.push(
        textBlock(
          `Data collection was low on ${pulse.degraded_platforms.join(', ')}; drops there are held back.`,
          { isSubtle: true },
        ),
      );
    }

    const actions = [];
    if (typeof pulse.insights_url === 'string' && pulse.insights_url.startsWith('https://')) {
      actions.push({ type: 'Action.OpenUrl', title: 'Open in Ansvisor', url: pulse.insights_url });
    }
    return fitCard(body, actions);
  }

  if (event === 'tracking_run.completed') {
    const brandName = payload.brand?.name || 'Brand';
    const run = payload.run ?? {};
    const facts = [
      ['Date', String(run.date ?? 'unknown')],
      ['Source', String(run.source ?? 'unknown')],
      ['Results stored', String(run.result_count ?? 0)],
    ];
    if (run.completed_at) facts.push(['Completed', String(run.completed_at)]);
    return fitCard([titleBlock(`Tracking run completed — ${brandName}`), factSet(facts)]);
  }

  if (event === 'webhook.test') {
    const body = [
      titleBlock('Ansvisor webhook test'),
      textBlock(payload.message || 'This is a test webhook from Ansvisor.'),
    ];
    if (payload.timestamp)
      body.push(textBlock(String(payload.timestamp), { isSubtle: true, spacing: 'None' }));
    return fitCard(body);
  }

  return null;
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/**
 * Create the Node HTTP server for relaying Ansvisor webhooks to Microsoft Teams.
 */
export function createRelayServer({
  webhookSecret = process.env.WEBHOOK_SECRET ?? '',
  teamsWebhookUrl = process.env.TEAMS_WEBHOOK_URL ?? '',
  fetchImpl = globalThis.fetch,
} = {}) {
  return http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('Method Not Allowed');
      return;
    }

    if (!verifySecret(req.headers['x-webhook-secret'], webhookSecret)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    let rawBody;
    try {
      rawBody = await readRawBody(req);
    } catch (err) {
      const code = err?.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, code, { error: code === 413 ? 'Payload too large' : 'Invalid body' });
      return;
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON' });
      return;
    }

    const teamsBody = mapEventToCard(payload);
    if (!teamsBody) {
      res.writeHead(204);
      res.end();
      return;
    }

    if (!teamsWebhookUrl) {
      sendJson(res, 500, { error: 'TEAMS_WEBHOOK_URL is not configured' });
      return;
    }

    try {
      const upstream = await fetchImpl(teamsWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(teamsBody),
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        sendJson(res, 502, { error: 'Teams rejected the message' });
        return;
      }
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 502, { error: 'Failed to reach Teams' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number.parseInt(process.env.PORT ?? '8787', 10);
  const server = createRelayServer();
  server.listen(port, () => {
    console.log(`Ansvisor Teams relay listening on :${port}`);
  });
}
