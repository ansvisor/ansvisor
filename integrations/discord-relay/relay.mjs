import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const DISCORD_TITLE_LIMIT = 256;
const DISCORD_DESCRIPTION_LIMIT = 4096;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

/**
 * Truncate text cleanly so Discord embeds stay within platform limits.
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

/**
 * Map supported Ansvisor webhook payloads to a Discord embed payload.
 * Returns null for unknown events (caller responds 204).
 */
export function mapEventToEmbed(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const event = payload.event;

  if (event === 'daily_pulse.created') {
    const brandName = payload.brand?.name || 'Brand';
    const pulse = payload.pulse ?? {};
    const kpis = pulse.kpis ?? {};
    const lines = [];
    if (kpis.visibilityRate !== undefined) {
      lines.push(`**Visibility:** ${kpis.visibilityRate}% (${kpis.visiblePrompts ?? '?'}/${kpis.promptCount ?? '?'} prompts)`);
    }
    if (kpis.mentions !== undefined) lines.push(`**Mentions:** ${kpis.mentions}`);
    if (kpis.citations !== undefined) lines.push(`**Citations:** ${kpis.citations}`);
    if (kpis.sentimentPct !== undefined) lines.push(`**Sentiment:** ${kpis.sentimentPct}%`);
    if (Array.isArray(pulse.highlights) && pulse.highlights.length > 0) {
      lines.push(`**Highlights:** ${pulse.highlights.length}`);
    }
    if (Array.isArray(pulse.warnings) && pulse.warnings.length > 0) {
      lines.push(`**Warnings:** ${pulse.warnings.length}`);
    }
    const embed = {
      title: truncate(`Daily Pulse — ${brandName}${pulse.date ? ` (${pulse.date})` : ''}`, DISCORD_TITLE_LIMIT),
      description: truncate(lines.join('\n') || 'A new Daily Pulse report is ready.', DISCORD_DESCRIPTION_LIMIT),
      color: 0x3b82f6,
    };
    if (typeof pulse.insights_url === 'string' && pulse.insights_url.startsWith('https://')) {
      embed.url = pulse.insights_url;
    }
    return { embeds: [embed] };
  }

  if (event === 'tracking_run.completed') {
    const brandName = payload.brand?.name || 'Brand';
    const run = payload.run ?? {};
    const lines = [
      `**Date:** ${run.date ?? 'unknown'}`,
      `**Source:** ${run.source ?? 'unknown'}`,
      `**Results stored:** ${run.result_count ?? 0}`,
    ];
    if (run.completed_at) lines.push(`**Completed:** ${run.completed_at}`);
    return {
      embeds: [
        {
          title: truncate(`Tracking run completed — ${brandName}`, DISCORD_TITLE_LIMIT),
          description: truncate(lines.join('\n'), DISCORD_DESCRIPTION_LIMIT),
          color: 0x10b981,
        },
      ],
    };
  }

  if (event === 'webhook.test') {
    const desc = payload.message || 'This is a test webhook from Ansvisor.';
    return {
      embeds: [
        {
          title: truncate('Ansvisor webhook test', DISCORD_TITLE_LIMIT),
          description: truncate(desc, DISCORD_DESCRIPTION_LIMIT),
          color: 0x64748b,
          ...(payload.timestamp ? { timestamp: payload.timestamp } : {}),
        },
      ],
    };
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

/**
 * Create the Node HTTP server for relaying Ansvisor webhooks to Discord.
 */
export function createRelayServer({
  webhookSecret = process.env.WEBHOOK_SECRET ?? '',
  discordWebhookUrl = process.env.DISCORD_WEBHOOK_URL ?? '',
  fetchImpl = globalThis.fetch,
} = {}) {
  return http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('Method Not Allowed');
      return;
    }

    if (!verifySecret(req.headers['x-webhook-secret'], webhookSecret)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    let rawBody;
    try {
      rawBody = await readRawBody(req);
    } catch (err) {
      const code = err?.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: code === 413 ? 'Payload too large' : 'Invalid body' }));
      return;
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid JSON' }));
      return;
    }

    const discordBody = mapEventToEmbed(payload);
    if (!discordBody) {
      res.writeHead(204);
      res.end();
      return;
    }

    if (!discordWebhookUrl) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'DISCORD_WEBHOOK_URL is not configured' }));
      return;
    }

    try {
      const upstream = await fetchImpl(discordWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(discordBody),
      });
      if (!upstream.ok) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Discord rejected the webhook' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Failed to reach Discord' }));
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number.parseInt(process.env.PORT ?? '8787', 10);
  const server = createRelayServer();
  server.listen(port, () => {
    console.log(`Ansvisor Discord relay listening on :${port}`);
  });
}
