# Ansvisor AI Bots for WordPress

A small WordPress plugin that sends the AI bot requests a WordPress site answers to Ansvisor's AI Traffic report, for sites without Cloudflare, Vercel, Fastly, Netlify or access to their server logs.

## How it works

- On each request, after the page is sent, the plugin checks the user agent against the AI bots Ansvisor verifies (GPTBot, ClaudeBot, PerplexityBot and the rest of `server/src/lib/ai-bots.json`). Other requests are left alone.
- A bot request is queued in a WordPress option. Once the queue holds 50 requests, or its oldest is a minute old, the plugin posts it to `/bots/ingest` as JSON in the **Any server (webhook)** format, with the connection's secret as a bearer token.
- The post is sent after the response is finished (`fastcgi_finish_request()` where PHP-FPM has it) and without waiting for an answer. A batch that fails is dropped, never retried during a page load.
- Ansvisor still verifies every request: the user agent must name a bot and the IP must be in that bot's published ranges.

## Setup

1. In Ansvisor, open **AI Traffic Analytics**, choose **Connect** on the **AI bots** card, pick **Any server (webhook)** and create the connection. Copy the endpoint and the secret (`abot_…`).
2. Copy the `ansvisor-ai-bots` folder to `wp-content/plugins/` (or upload it as a zip) and activate **Ansvisor AI Bots**.
3. In WordPress, open **Settings › Ansvisor AI bots** and paste the endpoint and the secret.
4. If the site is behind a proxy or CDN, choose the header that carries the visitor's IP (for example `CF-Connecting-IP`), so the bot's IP can be verified.

A self-hosted Ansvisor works the same way: use its own API address as the endpoint.

## Limits

Requests served from a page cache or a CDN in front of WordPress never reach PHP, so the plugin can't see them. Use that cache's or CDN's own sender when it has one.
