---
title: Import keywords into Prompt Suggestions
route: /dashboard/prompts/suggestions
keywords: [import keywords, keyword file, keyword list, upload keywords, paste keywords, rank tracker export, search console queries, google ads keywords, keyword groups, keywords to prompts, write next, keyword import]
synonyms: [turn keywords into prompts, seo keywords to ai prompts, upload a csv of keywords, bring my keyword research, convert search terms to questions]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/lib/keyword-import.ts, server/src/lib/keyword-groups.js, server/src/lib/keyword-import-job.js]
---
**Import** on the **Suggestions** tab of the **Prompts** page turns a keyword list into prompts you can track. Upload a file from your rank tracker, Search Console or Google Ads, or paste a list. Ansvisor groups the keywords, writes a few prompts for each of the most searched groups, and adds them to **Suggestions**. Nothing is tracked until you add it.

## What file works

A CSV, TSV, TXT or XLSX file, or a pasted list, with up to 50,000 keywords. Ansvisor finds the keyword column by its name (Keyword, Query, Search term, Top queries) and a volume column if there is one (Volume, Search volume, Avg. monthly searches, Impressions, Clicks). Repeated keywords are merged. Before you import, the window shows how many keywords it read, how many repeats it merged, and which column it ranks them by.

## How keywords become prompts

Ansvisor groups your keywords without AI: keywords matching one of your topics go to that topic, the rest are grouped by the words they share. Keywords your tracked prompts already cover are left out. Groups are ranked by monthly searches, or by size when the file has no volumes. Ansvisor then writes 3 or 5 prompts for each top group, for the funnel stage you pick, and leaves out any prompt you already track or that is already waiting in **Suggestions**.

## While it runs

A card above the list shows the import as it groups and writes. You can leave the page; the card and a message tell you when the prompts are ready. **Stop** ends the round; prompts written so far stay. **Show** filters the list to the import's prompts, which carry a **Keyword import** badge; the **Keyword import** filter does the same later.

## Limits and AI usage

Each import writes prompts for the top groups, up to your plan's limit for one import. **Write next** writes the following groups; a brand can run up to three rounds a day. Writing prompts counts toward this month's AI usage, and the **Import** window says about how much one round takes; reading and grouping the file use none. If the AI usage runs out, prompts written so far stay and the rest wait. An import is kept for 30 days.
