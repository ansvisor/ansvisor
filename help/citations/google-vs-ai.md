---
title: Google vs AI on the Citations tab
route: /dashboard/citations
keywords: [google vs ai, search console, google position, google clicks, google only, ai only, strong on both, rank on google not cited, pages to improve, seo and ai, gsc]
synonyms: [why doesn't chatgpt cite us, we rank on google but ai doesn't cite us, google ranking vs ai citations, search console and ai answers, pages google ranks but ai ignores]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/citations.mdx]
---
The **Google vs AI** tab of **Top Sources** on Visibility's **Citations** tab puts each of your pages' Google results next to its AI citations. It answers "we rank on Google, so why doesn't ChatGPT cite us?". It needs Google Search Console connected for the brand. It reads the Search Console data and citations Ansvisor already stores.

## What each row shows

- **Page**: the page's title or address, with a link that opens it.
- **Google**: its average position on Google over the last 28 days, and its clicks.
- **AI citations**: how often tracked AI answers cited it over the same 28 days, in how many answers and on how many platforms.
- **Status**: **Google only**, **AI only** or **Strong on both**.

**Google only** pages come first, the most Google clicks first: they already win on Google, so they are the quickest to win in AI answers. **Optimize** opens New content on that page. Click **Google** or **AI citations** to sort by that column.

## How pages are labelled

- **Strong on Google**: an average position of 10 or better (Google's first page) and at least 10 clicks in the 28 days.
- **Strong on AI**: cited at least once by a tracked AI answer in the same days.

**Strong on both** meets both; **Google only** and **AI only** meet one. Pages weak on both aren't listed; the (i) says how many. Checkout, login, account and legal pages are left out.

The 28 days end on the latest day Search Console has reported, usually two days ago. The date range doesn't apply here. The platform, country and topic filters narrow the citations. A single-prompt filter shows nothing, as the tab looks at all prompts.

## The views

**All pages**, **Google only**, **AI only** and **Strong on both** narrow the list. The line above the table counts each, and a note leads with the Google-only pages and the clicks they bring; **Show them** opens that view.

**Export CSV** downloads the list with each page's position, clicks, impressions, citations, answers and platforms.

## Without Search Console

When Search Console isn't connected for the brand, the tab says what it shows and offers **Connect**, which opens Search Console in Settings › Integrations. Just after connecting, it says the data is on its way: the first sync can take up to a day.
