---
title: Stream the activity log to your SIEM
route: /dashboard/settings/activity-log
keywords: [siem, splunk, datadog, elastic, log stream, audit log export, security logs]
synonyms: [send audit log to splunk, datadog logs, elasticsearch, security monitoring, http event collector, forward activity log]
plan: enterprise
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/components/settings/log-stream-card.tsx, web/src/components/settings/log-stream-dialog.tsx]
---
**Stream to your SIEM** sends your workspace's activity log to Splunk, Datadog, Elastic or your own HTTPS endpoint as it happens, so your security team sees every change in the tools they already watch. It comes with the Enterprise plan and only Admins set it up; on other plans the card shows what it does, with **Contact sales**.

## Set up a stream

Open **Settings › Activity log** and click **Set up stream**. Pick a destination:

- **Splunk**: your HTTP Event Collector's address, an HEC token and, if you like, an index.
- **Datadog**: your Datadog site and an API key.
- **Elastic**: your Elasticsearch address, an API key that may write, and a data stream.
- **HTTPS endpoint**: your address, and the header and value that let Ansvisor in. Each request is also signed with that value.

Click **Send test event** to check it, then **Save and start**. The token is kept encrypted and never shown again: only its last four characters are.

## What is sent, and when

Every minute, new changes go out together in one request: the activity log (sign-ins, team, security, API keys, integrations, share links, brands, prompts, CMS, notifications, data exports) and, if you tick it, SCIM sync (people and groups your identity provider added, changed or turned off). Agent runs, skills used, content written, suggestions decided, Site Audits, file exports and imports stay on the page and aren't sent. The stream starts when you save it; earlier changes stay in the log and its CSV.

Each event holds only what the log keeps: ids, the change, roles, counts and titles. Never a name, an e-mail address or a token. Sending never slows down or blocks the change itself.

## When a delivery fails

If your SIEM refuses a delivery or doesn't answer, the card shows **Retrying** with the reason, such as a wrong token. Ansvisor tries again after 1, 2, 4 and up to 60 minutes. Nothing is lost: the waiting events go out in order once it works. Click **Try again now** after fixing it, or **Replace token**.

**Recent deliveries** lists the last requests of the past 7 days, with their events, answer and time.

## Pause, change or remove

**Pause** stops sending; changes made meanwhile go out when you click **Resume**. **Edit** changes the destination or what is sent; a new address asks for the token again. **Remove** stops the stream and deletes its token; the activity log itself stays.
