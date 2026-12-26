# Ansvisor Microsoft Teams Relay

Zero-dependency Node.js 20 HTTP server that forwards Ansvisor webhooks to a Microsoft Teams channel. It checks Ansvisor's `X-Webhook-Secret` header in constant time, turns supported events into an [Adaptive Card](https://adaptivecards.io/) and posts it to a Teams Workflows webhook URL.

## Supported events

| Event                    | Card                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `daily_pulse.created`    | Brand and date, visibility / mentions / citations / sentiment, up to 5 highlights and 5 warnings, an **Open in Ansvisor** button |
| `tracking_run.completed` | Brand, run date, source, answers stored, finish time                                                                             |
| `webhook.test`           | The test message and its time                                                                                                    |

- Unknown events get `204 No Content` and are not forwarded.
- A missing or wrong `X-Webhook-Secret` gets `401 Unauthorized` and is not forwarded.
- Cards stay under Teams' 28 KB message limit: long text is shortened, long lists are cut to 5 lines with "…and N more".
- `GET /health` answers `200 {"ok":true}`.

## Environment variables

| Variable            | Required | Description                                       |
| ------------------- | :------: | ------------------------------------------------- |
| `WEBHOOK_SECRET`    |   Yes    | The secret key set in Ansvisor's webhook settings |
| `TEAMS_WEBHOOK_URL` |   Yes    | The URL of your Teams workflow (see below)        |
| `PORT`              |    No    | Port to listen on (default: `8787`)               |

Keep both values out of version control, for example in your host's secret settings.

## Setup

### 1. In Teams: create the workflow

1. In the channel that should get the notifications, open **⋯ → Workflows**.
2. Pick the template **Post to a channel when a webhook request is received** (its trigger is _When a Teams webhook request is received_).
3. Name it (for example "Ansvisor"), choose the team and channel, and click **Add workflow**.
4. Copy the URL Teams shows. This is your `TEAMS_WEBHOOK_URL`. Anyone with it can post to the channel, so treat it like a password.

### 2. Start the relay

```bash
WEBHOOK_SECRET="your-secret" \
TEAMS_WEBHOOK_URL="https://….logic.azure.com/workflows/…" \
node integrations/teams-relay/relay.mjs
```

Run it anywhere that Ansvisor can reach over HTTPS (a small VM, a container, a serverless host behind a reverse proxy). The secret travels in a request header, so only expose the relay over `https://`.

### 3. In Ansvisor: point the webhook at the relay

1. Open **Content → Configure Webhook**.
2. Set **Webhook URL** to your relay's HTTPS URL.
3. Set **Secret Key (optional)** to the same value as `WEBHOOK_SECRET`.
4. Under **Events to send**, tick **Daily Pulse created** and/or **Tracking data ready**, and save. Other events reach the relay but are ignored.
5. Click **Test Webhook**: an "Ansvisor webhook test" card appears in the channel.

Ansvisor has one webhook per brand, so the relay takes the place of any other tool on that brand's webhook. To feed both, put a small fan-out (for example an n8n workflow) in front and have it call the relay.

## What a card looks like

A `daily_pulse.created` card:

```
Daily Pulse — Acme (2026-07-30)
Visibility   42.5% (17/40 prompts)
Mentions     31
Citations    12
Sentiment    68%
Highlights
• First citation: Acme guide
Warnings
• Globex surged: 20 → 31
[ Open in Ansvisor ]
```

## Testing

```bash
node --test integrations/teams-relay/relay.test.mjs
```

The tests use the sample payloads from the [webhook reference](../../docs/api-reference/webhooks.mdx) and a fake Teams endpoint; they make no network calls.
