---
title: See who signed in and who changed what in the activity log
route: /dashboard/settings/activity-log
keywords: [activity log, audit log, who signed in, sign-in history, api key created, mcp connected, who changed what, change history, download activity csv, team changes, share link created, integration connected, sso changed, agent run, skill used, who exported data, who downloaded csv, who imported, who started site audit, who had content written, who dismissed suggestion, who accepted suggestion, ip address, where someone signed in from]
synonyms: [audit trail, history of changes, who deleted, who invited, security log, compliance log]
plan: enterprise
updated: 2027-01-01
last_checked: 2027-01-01
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/components/settings/activity-log-section.tsx, supabase/migrations/00602_workspace_activity_log.sql, supabase/migrations/00642_account_exports.sql, supabase/migrations/00714_activity_log_sign_ins.sql, supabase/migrations/00842_activity_log_ip_address.sql, web/src/lib/activity-log/client-address.ts, web/src/lib/activity-log/usage.ts, web/src/lib/activity-log/suggestions.ts, web/src/lib/activity-log/transfers.ts, server/src/lib/activity-usage.js, web/src/lib/agency-plans.ts]
---
**Settings › Activity log** shows who signed in, who changed what in your workspace, and when, newest first. Only admins see it, on Enterprise and the agency plans. On other plans the page is locked, with **Contact sales**; changes are logged on every plan, so the log of them is already there when you upgrade.

## What it records

- **Sign-ins**: when a person signed in, and how: SSO, a password, Google or GitHub, or an e-mail link. A refused password isn't logged.
- **Team**: an invitation sent or cancelled, a member joined with company sign-in or removed, a role or brand access changed.
- **Security**: the IP allowlist and company sign-in (SSO) changed.
- **API keys**: a key created or revoked, by its label.
- **MCP and webhooks**: an app connected or disconnected through MCP, a brand's webhook set up or changed, a delivery sent again.
- **Data export**: an export of your data started, and a ready one downloaded.

It never keeps passwords, key values or e-mail addresses.

## Brands, prompts, CMS and notifications

- **Brands**: a brand created or deleted, its tracking paused or resumed, its settings saved.
- **Prompts**: prompts added, deleted, paused or resumed, and changes to how often they run, one at a time or several at once, also through Chat and MCP.
- **CMS**: a page sent to your CMS as a draft or published there, and a CMS connected or disconnected.
- **Notifications**: which e-mails a person turned on or off. Whether they open one is never tracked.

## Integrations and share links

**Integrations** shows who connected, changed or disconnected Google Search Console, Google Analytics, Slack, a store or product feed, Bing Webmaster Tools, IndexNow, an AI bot log source or the daily export to your own storage. For Slack, it names the channel posts go to. Google Sheets, Google Docs and Notion are each person's own sign-in, so connecting them isn't logged.

**Share links** shows who made or turned off a public link to a report, a dashboard or a draft, its title and how many days it works. The link itself is never shown, and opening one isn't logged.

## Agents and skills

**Agents and skills** shows each agent run once it ends: the agent, the skills it used, the brand, and whether it failed or stopped before the end. The person is who clicked **Run now** or **Run agent**. For a run that starts on a schedule, after a change in your data or from another agent, it is the person the agent works for, and the row says how it started. A run that had nothing to do isn't logged.

It also shows each skill used in Chat, whether the person called it by its name or Chat picked it. The messages, the agent's instructions and what they wrote are never in the log.

## Content and suggestions

- **Content**: who had a new page, a page optimization, edits, a content brief, FAQs or ad drafts written, and for which brand. It is logged when the work is asked for, so a page that fails to finish still shows. Typing in the editor isn't logged, nor are the fixes it asks for by itself.
- **Suggestions**: who accepted or dismissed prompt suggestions, topic suggestions and content opportunities. An opportunity counts as accepted when it is sent out, sent to the Action Center, or a draft is started from it. Several at once are one row with their number; very long lists can take a few rows.

The row says when it came through Chat, an agent or MCP. Titles, prompts and texts never show under these two types. A prompt added from a suggestion also shows under **Prompts**, with its text.

## Site Audits, exports and imports

- **Site Audit**: who started an audit and of how many pages, from the app, Chat or MCP. Audits Ansvisor runs by itself aren't logged.
- **File exports**: who saved data as a file (CSV, Excel, Word, PDF and others) or sent it to Google Sheets, Google Docs or Notion, with the brand, the kind of data for a file, and the number of rows when it is a table. Copying and saving a card as a picture aren't logged.
- **Imports**: who brought in competitors, keywords, ChatGPT Business Hub numbers, AI bot logs or a Search Console report, and how many rows. Imported prompts show under **Prompts**, as added.

The file's name and what is in it are never in the log.

## When usage is logged

Agent runs, skills, content, suggestions, Site Audits, exports and imports are logged only while your plan has the activity log, so they start on the day you upgrade. They aren't sent to your SIEM.

## IP addresses

**IP address** shows where the person was when they did it, so you can spot a sign-in from a place you don't know. In a narrow window it sits under the person's name. A dash means there is none:

- The change was made by an agent's run, on a schedule, or by an AI app connected through MCP.
- It was made before your plan had the activity log, or before addresses were kept.
- It is older than 90 days: the address is deleted then, and the rest of the row stays.

Addresses are in the **CSV**, but not in your SIEM or in a data export. When a person's account is deleted, their addresses go with it. Self-hosted, addresses show once your server knows which header from your proxy to trust, as for the **IP allowlist**.

## Filter and download

The time is in your own time zone, to the second. Pick a **Person**, a **Type** (Sign-ins, Team, API keys and more) and **From** and **To** days to narrow the list; **Clear filters** shows everything again. The list shows 50 changes a page: **Older** and **Newer** move between pages.

**Download CSV** saves what the filters show, up to the newest 5,000 changes, with the time, person, IP address, change, brand and details of each.

## How long changes are kept

Each change is kept for 18 months, then removed. Nobody can edit or delete a change in the log, admins included. A person who left the workspace shows as **Former member**. When a brand is deleted, its changes stay in the log, without its name; only the rows of its creation and deletion still name it.

## Send it to your SIEM

On Enterprise only, Admins can also send each change to Splunk, Datadog, Elastic or an HTTPS endpoint within a minute: **Stream to your SIEM**, at the top of this page. Setting up, pausing and removing the stream are logged here too.
