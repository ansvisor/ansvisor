# Ansvisor Discord Webhook Relay

Zero-dependency Node.js 20 HTTP server that verifies Ansvisor's `X-Webhook-Secret` header in constant time, maps supported events to Discord embeds (clamped to Discord's title `256` and description `4096` character limits), and posts them to a Discord channel webhook.

## Supported Events

- `daily_pulse.created`
- `tracking_run.completed`
- `webhook.test`

Unknown events return `204 No Content` without forwarding. Requests with a missing or invalid `X-Webhook-Secret` return `401 Unauthorized`.

## Environment Variables

| Variable | Required | Description |
| --- | :---: | --- |
| `WEBHOOK_SECRET` | Yes | Shared secret configured in Ansvisor |
| `DISCORD_WEBHOOK_URL` | Yes | Destination Discord channel webhook URL |
| `PORT` | No | Port to listen on (default: `8787`) |

## Setup

1. In Discord: **Channel Settings → Integrations → Webhooks → New Webhook**, copy the URL.
2. Start the relay:

```bash
WEBHOOK_SECRET="your-secret" \
DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/..." \
node integrations/discord-relay/relay.mjs
```

3. In Ansvisor: **Content → Configure Webhook**:
   - Set **Webhook URL** to your HTTPS relay URL.
   - Set **Secret key** to the same `WEBHOOK_SECRET`.
   - Tick **Daily Pulse** / **Tracking data ready** as needed, then click **Test Webhook**.

## Testing

```bash
node --test integrations/discord-relay/relay.test.mjs
```
