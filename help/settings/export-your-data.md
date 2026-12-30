---
title: Export all of your workspace's data
route: /dashboard/settings/organization
keywords: [export your data, download all data, data export, gdpr request, kvkk request, contract ends, zip export, take my data]
synonyms: [data portability, backup my workspace, download everything, leave ansvisor, account export, data takeout]
plan: all
updated: 2026-12-30
last_checked: 2026-12-17
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/components/settings/account-export-section.tsx, server/src/lib/account-export.js, supabase/migrations/00642_account_exports.sql]
---
**Settings › Organization › Export your data** prepares everything Ansvisor holds for your brands as one .zip file. Use it when a contract ends or for a GDPR or KVKK data request. Only Admins see it. It works on every plan, also while your workspace is read-only after a trial or a cancelled plan.

## Start an export

Click **Prepare export…**. Choose **Whole workspace** (every brand, the team and the Activity log) or **Some brands** and tick the brands. Choose how answers and sources come: **CSV** for Excel and Google Sheets, or **NDJSON** for data warehouses and code. The dialog shows about how many answers there are and how big the file will be. Click **Start export**.

The package is prepared in the background. You can leave the page: we e-mail you when it's ready. While it runs, the card shows how far it has got, and you can cancel it.

## What the package holds

The .zip has a folder for each brand and a README that explains every file:

- the brand and its settings, topics and prompts, competitors and domains;
- every AI answer, one file a month, with its sources, scores and competitors;
- daily visibility, your notes on the trend, Action Center tasks, content drafts and opportunities, site audits, brand facts and reports;
- for the whole workspace: the organization, its members, invitations and the Activity log.

Left out: passwords, API keys and other secrets, billing details, and Chat conversations. We keep an answer's full text for 13 months; older answers come without it. The package holds members' names and e-mails, so share it with care.

## Download and limits

When the export is ready, click **Download** on its row. The file is kept for 7 days, then removed; **Create again** makes a new one. One export runs at a time, and a workspace can make 3 in 7 days. A package can be at most 4 GB: if yours would be larger, export fewer brands at a time.

Every export started and every download is written to the Activity log.
