---
title: AI Traffic & Revenue page
route: /dashboard/traffic
keywords: [google search last 28 days, provisional google clicks, search console 24 hours, hubspot deals won, deals on the revenue card, ai traffic and revenue, traffic metric row arrows, card stripe colour, ai referral traffic, ai traffic analytics, ai visits, chatgpt visits, referral trend, ai revenue, revenue from ai, demand from ai]
synonyms: [traffic from ai, visitors from chatgpt, ai referrals, ai sessions, sales from ai, orders from ai, purchase revenue from ai]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/ai-traffic-analytics.mdx]
---
**AI Traffic & Revenue** in the sidebar (called AI Referral Traffic until December 2026) opens the page that measures real visits to your site from AI assistants, what those visits are worth, and whether AI is changing your Google traffic. Most analytics tools count these visits as direct or referral traffic; Ansvisor tells each assistant apart.

## The tabs

The page has six tabs under its header. The one open is kept in the page's address, so a link or a reload opens it again; the page opens on **Overview**.

- **Overview**: the Data sources strip, the summary line, the cards, the trend, **Platform Breakdown** and **Referrals by Platform**.
- **Pages**: **Top Landing Pages** and the pages by status.
- **Revenue ledger**: every order, form and deal from AI visits, then where AI visitors convert and the AI-sourced pipeline.
- **Google Search**: the Search Console tables.
- **AI bots**: which AI bots read your site.
- **Visits**: **Recent AI Referral Visits**.

The date range and **Export** sit at the right of the tabs. Each tab loads its data when you open it.

## Date range and changes

Pick a range: 24h, 7d, 30d, 90d, All or Custom. 7, 30 and 90 days are whole days (UTC), today included, for visits and revenue alike. The page opens on the last 30 days, then on the range you last picked in this browser. Every tab follows it, except that **Google Search** never shows less than 28 days: Google reports about two days late.

Each figure is compared with the period of the same length just before. Below 30 visits in either period, the change reads **Low sample** instead of a percentage. A platform or page with no visits before reads **new**. All time has no previous period.

## How visits are counted

- **One visit per session**: a reload, or a further link from the same answer, continues the visit. The visits card gives the pageviews beside the visits.
- **Snippet or Google Analytics, never both**: on days the tracking snippet sent any visit, the page counts the snippet's; on other days, Google Analytics'. The visits card says how many days came from Google Analytics.
- **Recent AI Referral Visits**, on the **Visits** tab, shows only the snippet's visits, one row per visit. Its search button (**Search by URL or path**) opens a box to search it by address; filter it by platform.
- **No snippet, no zero**: until the tracking snippet is seen on your site, the page says **Tracking code not detected** and how to add it, rather than showing 0 visits. With Google Analytics connected this is one line: **Show steps** opens the code.

## Summary line and cards

One or two sentences above the cards sum up the range, with facts the data backs. The cards:

- **AI revenue** or **Demand from AI**, first (see below);
- with revenue, **Purchases from AI** and **Assistants with sales**;
- **AI-referred visits**, with its change;
- **Top platform** and **Platforms**;
- **AI share of traffic**, **Engaged visits** and **Key events from AI**, which need Google Analytics;
- **Google clicks**, from Search Console: 24h shows Google's latest 24 hours, 7d its latest days. Ones Google is still counting say **provisional** and refresh every three hours.

The cards sit on one row, as on **Visibility**. As many as fit show at once; the round black arrows at the row's ends slide to the rest. A thin line on each card's top shows its change: green better, orange worse, yellow held. A card with no comparison, or a **Low sample**, has a blue-grey line.

## AI revenue or Demand from AI

The first card shows what AI visits are worth, from one source at a time:

1. **AI revenue from Google Analytics**, when your property reports purchases: purchases, revenue per AI session, and the last synced day. Orders from the Shopify pixel or Ansvisor tracking show on a line below, never added in.
2. **AI revenue from Shopify or Ansvisor tracking**, without Google Analytics revenue: the value of orders credited to an AI visit, live, each currency on its own.
3. **Demand from AI**, with no revenue anywhere: your conversions from AI visits by type when conversions are on, otherwise Google Analytics key events. The rate is compared with Google organic.

A range with no purchases says so; it isn't a missing number. Below 30 AI sessions (or 5 orders) in either period, the change is left out.

## When one order makes the change

With few purchases, one large order can move AI revenue on its own. When a single Google Analytics order is a quarter or more of the revenue, or of the period before's when revenue fell, the first card and the **Revenue ledger**'s sentence name its amount, day and share. Read such a change as that order, not as a trend.

## HubSpot deals on the first card

With HubSpot connected (on plans with CRM integrations), the first card adds a line for the deals of AI-sourced contacts won in the range, with their amounts: **HubSpot: 3 deals won · $12,400**. Deals are never added to the revenue above it.

## Sales from AI

Under the cards, **Sales from AI** (or **Demand from AI**) follows the first card's source: a daily chart by AI assistant, and tables.

- **Purchases**: each day's purchases with the assistant, the page the visit started on and the amount. **Which pages?** on the card opens it.
- **By landing page**: sessions, purchases and revenue of the pages that sold; the others share one row.
- **By assistant**: the same figures per assistant. With Google Analytics, both tables end in the same **Total**.

Without revenue, the tables show conversions, key events and the conversion rate against Google organic. The products bought aren't listed.

AI Overviews and AI Mode visits look like Google organic and aren't included. Visits without a referrer count as Direct. **Currency not known yet** beside an amount: the next daily sync brings it. The table has its own Excel and CSV buttons.

## Send purchase revenue from Google Analytics

Revenue appears once your Google Analytics property records the **purchase** event with a value and currency, usually through your shop platform's Google Analytics integration or Google Tag Manager. Check **Reports › Monetization** in Google Analytics: if it shows purchase revenue, Ansvisor reads it from the next daily sync on.

Without it, the first card shows **Demand from AI**, and **Send purchase revenue from Google Analytics** under it opens Chat with a question about these steps in its box.

## Trend and platforms

- **AI Referral Trend**: **By platform** shows visits per day, or per hour on 24h. **vs Google clicks** sets AI visits beside Google clicks; it needs Search Console and a range of 7 days or longer. On **vs Google clicks**, dashed lines mark the days actions entered the Action Center or prompts were added.
- **Platform Breakdown**: each AI platform's share of visits.
- **Referrals by Platform**: visits and change per platform, with **Engaged** and **Key events** from Google Analytics. Assistants that sent nothing share one row with 0, then a **Total**, and the AI visits that can't be measured apart, with why.
- **Top Landing Pages**, on the **Pages** tab: the pages with the most AI visits, and how often tracked answers cite them.

AI Overviews and AI Mode clicks are part of Google organic clicks, and Google doesn't let them be separated.

## Where AI visitors convert

On the **Revenue ledger** tab, below the ledger, with Google Analytics connected, two tables show what AI visits bring. The tag beside the title says **From Google Analytics**, or **Needs Google Analytics** until it's connected; Search Console sections do the same.

- **Top converting pages from AI**: landing pages ranked by key events from AI visits, or by revenue when the property reports it, with the best platform.
- **Topics citing converting pages**: the topics of your tracked prompts whose answers cite those converting pages, by AI platform. A page's key events count in every topic that cites it, so the rows don't add up: the totals are in the pages table.

A range with fewer than 30 AI visits uses the last 30 days here, and says so.

## Which AI assistants count

ChatGPT, Perplexity, Claude, Gemini, Copilot, Grok, DeepSeek, Meta AI, You.com, Phind, Poe and Google Labs. The snippet also counts Bing's Copilot answer links, as **Bing**. A visit counts when it comes from one of their sites, or from a link tagged with their name. Google Analytics' own **AI Assistant** channel also shows assistants that aren't on the list yet. AI visits that arrive with neither count as Direct, and nobody can tell how many they are. Without the snippet, Google Analytics counts Bing's AI answers with Bing search. Visits from ChatGPT Shopping product cards show as **ChatGPT Shopping**; they're part of ChatGPT's visits.

## Export the page

**Export**, the download icon beside the date range (point at it to see its name), gives the whole page, every tab, as **Excel (.xlsx)**, one sheet per section, or **CSV (.zip)**, one file per section. Each table also has its own Excel and CSV buttons. A range with more than 100,000 visits is too large to export at once.

## Weekly AI Traffic e-mail

Every Monday, your weekly summary shows each brand's AI visits for the week before and the change, if the brand had AI visits that week or the one before. It's one e-mail with all your brands and your other weekly e-mails.

Each person picks **Every Monday** or **Off** for it under **Your e-mails** in **Settings › Notifications**, for all their brands or one brand apart. People outside the workspace get an e-mail of its own: AI visits with the change, the top platform, the summary line, visits by day and platform, and the top changes. On agency plans, an Admin sets it for people outside the workspace under the brand; they don't get it while the brand's Daily Pulse is **Off**. The e-mail is on Ansvisor Cloud only, for paying workspaces, not during a free trial.
