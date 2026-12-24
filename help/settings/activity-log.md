---
title: See who changed what in the activity log
route: /dashboard/settings/activity-log
keywords: [activity log, audit log, who changed what, change history, download activity csv, team changes]
synonyms: [audit trail, history of changes, who deleted, who invited, security log, compliance log]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/components/settings/activity-log-section.tsx, supabase/migrations/00602_workspace_activity_log.sql, supabase/migrations/00642_account_exports.sql]
---
**Settings › Activity log** shows who changed what in your workspace, and when, newest first. Only admins see it, on the Enterprise plan. On other plans the page is locked, with **Contact sales**; changes are logged on every plan, so the log is already there when you upgrade.

## What it records

- **Team**: an invitation sent or cancelled, a member removed, a role changed, a member's brand access changed.
- **Brands**: a brand created or deleted, its tracking paused or resumed, its settings saved.
- **Prompts**: prompts added or deleted, one at a time or several at once, also through Chat and MCP.
- **CMS**: a page sent to your CMS as a draft or published there, and a CMS connected or disconnected. A page an agent sent says so.
- **Data export**: an export of your data started, and a ready one downloaded.

Each row shows when, who, the change and the brand. It never keeps passwords, keys or e-mail addresses.

## Filter and download

Pick a **Person**, a **Type** (Team, Brands, Prompts or CMS) and **From** and **To** days to narrow the list; **Clear filters** shows everything again. The list shows 50 changes a page: **Older** and **Newer** move between pages.

**Download CSV** saves what the filters show, up to the newest 5,000 changes, with the time, person, change, brand and details of each.

## How long changes are kept

Each change is kept for 18 months, then removed. Nobody can edit or delete a change in the log, admins included. A person who left the workspace shows as **Former member**. When a brand is deleted, its changes stay in the log, without its name; only the rows of its creation and deletion still name it.

## Send it to your SIEM

On Enterprise, Admins can also send each change to Splunk, Datadog, Elastic or an HTTPS endpoint within a minute: **Stream to your SIEM**, at the top of this page. Setting up, pausing and removing the stream are logged here too.
