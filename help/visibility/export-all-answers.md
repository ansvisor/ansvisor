---
title: Export all AI answers
route: /dashboard/insights
keywords: [export answers, download answers, answer text, export all answers, my exports, csv export, ndjson]
synonyms: [download ai responses, full answer text, bulk export, raw data export, export to data warehouse, answers file]
plan: growth
updated: 2026-12-24
last_checked: 2026-12-17
owner: Cihan
app_version: 0.4.0
approved: false
sources: [docs/guides/answer-engine-insights.mdx, supabase/migrations/00641_answer_text_retention.sql]
---

On Visibility, the **Export** menu has two ways out. **Download this view (CSV)** downloads the page's summary columns at once. **Export all answers…** prepares a file with the full text of every AI answer of a period, with its sources and the competitors it names, in the background. You can leave the page while it is prepared; we e-mail you when it is ready.

## Start an export

1. On Visibility, open **Export** and choose **Export all answers…**.
2. Pick a date range: the last 7, 30 or 90 days, last month, or **Custom**. One export covers at most 92 days; split a longer period into several.
3. The page's filters (platform, region, topic and funnel stage) apply to the export.
4. Pick **CSV** for Excel and Google Sheets, or **NDJSON** for data warehouses and code. Both come compressed.
5. Pick **One file**, or **One file per day**: a .zip with a file for each day, each with its own header. An Excel sheet holds about a million rows, so a large brand's month needs one file per day.
6. Choose **Start export**.

The dialog shows about how many answers and how large the file will be. A workspace can prepare two exports at a time.

## What each row holds

Each row is one AI answer: when it came, the prompt and its topic, the platform, model and region, and the **run** column. Then its mention and citation counts, visibility score, sentiment, sources, the competitors it names, and the full answer. The last column, **competitor_sentiments**, says how the answer treats each competitor it names: positive, neutral or negative. It is read in the same analysis as your own sentiment, and is empty for answers tracked before it was added.

**Run** is 1 for a prompt's first answer of a day (UTC) on that platform, model and region. A prompt asked more than once a day has 2, 3 or 4 for the day's later answers. Visibility averages a day's answers.

## Download it

When the file is ready we e-mail you a link to **My exports**, in the same **Export** menu. There, **Download** saves the file. The list shows each export's progress, who started it and when its file is removed.

A file is kept for 7 days after it is ready. After that, **Create again** prepares it again. A queued export can be cancelled; a failed one can be tried again.

## How long the full answer text is kept

On Ansvisor Cloud we keep each AI answer's full text for 13 months. After that the text is removed, but the answer stays: its date, platform, scores, mentions, sources and competitors. So every chart, trend and total looks the same as before. An export or API read of an answer older than 13 months has an empty answer column. To keep the full text longer, export it before it turns 13 months old.
