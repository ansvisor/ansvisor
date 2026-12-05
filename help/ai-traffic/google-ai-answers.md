---
title: Google's AI answers from Search Console
route: /dashboard/traffic
keywords: [ai overviews, ai mode, google ai answers, generative ai report, search console generative ai, upload search console report, ai overviews clicks, ai overviews impressions]
synonyms: [google ai overview traffic, clicks from ai mode, sge traffic, google ai results, search console csv upload]
plan: all
updated: 2026-12-04
last_checked: 2026-12-04
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/messages/en.json, web/src/app/[locale]/(dashboard)/dashboard/traffic/_google-gen-ai.tsx, web/src/lib/gsc-gen-ai-import.ts, web/src/lib/actions/gsc-gen-ai.ts]
---
The **Google's AI answers** card on **AI Traffic**, in the Google Search part, shows how often Google's AI Overviews and AI Mode show your pages and how many clicks they send you. The numbers come from Search Console's Generative AI report. Search Console doesn't share them automatically, so you upload the report yourself. You don't need Search Console connected for this card.

## Upload the report

1. In Search Console, open **Performance** › **Generative AI** for your site.
2. Click **Export** and choose **Download CSV**.
3. On **AI Traffic**, click **Upload report** on the card and pick the zip file. You can also pick the CSV files from inside it.

Only admins and managers can upload. Search Console's main Performance report isn't accepted: the card says so and asks for the Generative AI report.

## What the card shows

- **Clicks**, **Impressions** and **CTR** for the date range you picked, with the change against the same number of days before when your uploads cover them.
- **Top pages**: the pages Google's AI answers showed most, from your latest upload's period.

AI Overviews and AI Mode come as one total, because Search Console reports them together.

## Keep it up to date

Each upload adds its days to the ones you uploaded before, and a day uploaded again takes the newer numbers. So upload a new report about once a month: the card reminds you when your last upload is over 30 days old. The pages list always shows the latest upload.
