---
title: Ads Overview: buying-intent prompts and the earn-or-pay bar
route: /dashboard/ads
keywords: [ads overview, buying-intent prompts, covered prompts, earn or pay bar, earned, earned + paid, paid only, neither, open prompts, google ad spend, overlap, /paid-overlap, ai-assisted signups, cost per ai-assisted signup, not analysed]
synonyms: [ads summary, ads kpis, earned vs paid, buying prompts, cost per signup]
plan: all
updated: 2026-12-01
last_checked: 2026-12-01
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/messages/en.json, web/src/app/[locale]/(dashboard)/dashboard/ads/_overview.tsx, server/src/lib/ads/overview.js, server/src/lib/ads/paid.js, server/src/lib/ads/intent.js, server/src/config/ads.js, skills/paid-overlap/SKILL.md]
---
The **Overview** tab of **Ads** sums up your brand's buying-intent prompts for the period you pick beside the tabs: **7d**, **30d** (the default) or **90d**. It shows how many you cover in AI answers and how many are still open.

## Buying-intent prompts

A buying-intent prompt is a tracked prompt where people compare and choose. By default, it's a prompt whose intent is **Comparison**, **Best / Top**, **vs. / Review** or **Recommendation**, as the **Volumes** tab of **Prompts** shows it. Admins can move this line with **Thresholds** on **Opportunities**.

A prompt whose intent isn't analysed yet is never guessed. **Not analysed**, under the count, says how many there are and opens the **Volumes** tab of **Prompts**, where Admins and Managers run the volume analysis.

## Covered (earned or paid)

**Covered** is the share of your buying-intent prompts where AI answers cite one of your pages, or you paid for matching Google search terms, during the period. Until a Google Ads account is connected and read, paid isn't measured, and the line under it says the count is earned only.

## Paid SoV and cost per signup

**Paid SoV** says **Not measured**: sponsored ads in AI answers aren't captured yet. **Who pays per prompt** opens the **Paid SoV** tab.

**Cost per AI-assisted signup** is the period's ad spend on your Google Ads and ChatGPT Ads campaigns, divided by its AI-assisted signups. It says **Not measured** until an ad account is connected and read in **Connections**. With spend in several currencies, it says **Several currencies**: amounts aren't added across currencies. With no signups yet, it shows the spend alone; with no spend in the period, **No ad spend**.

Under it, you see the period's AI-assisted signups, counted from conversions from AI visits. With those off, it says **AI-assisted signups: not measured**. Admins and Managers turn them on from the brand's **Tracking** tab in **Settings › Brands**.

## The earn-or-pay bar

**Earn or pay** puts each buying-intent prompt in one part, so the parts add up to the total:

- **Earned (cited)**: AI cites one of your pages.
- **Earned + paid**: AI cites you, and you also paid for matching Google search terms.
- **Paid only**: you paid for matching Google search terms, and AI cites no page of yours.
- **Neither**: AI cites no page of yours, and you paid nothing matching.

Paid parts need a Google Ads account connected in **Connections** and read once. Until then, the bar shows only **Earned (cited)** and **Neither**, and says so.

## What you paid on Google

Once Google is read, the lines under the bar say what you paid for the period's search terms, in each account's currency:

- On prompts AI already cites you for: the overlap, where you may pay for clicks you'd earn anyway.
- On all your tracked prompts.
- On search terms that match no tracked prompt.

ChatGPT Ads spend is on **Campaigns**: it doesn't say which question an ad showed on.

## The open prompts

The button under the bar counts the open prompts, such as **See 4 open prompts**, and opens **Opportunities**, where each prompt has its decision.

## On Starter and in the free trial

You see the whole **Overview**. Under the bar, a line says how many more prompts in **Opportunities** are included from the Growth plan.

## Ask Chat: /paid-overlap

**Paid overlap** (**/paid-overlap**) in Chat explains the Google spend lines: the costliest prompts where you pay and AI already cites you, the ones you pay for without being cited, and one next step for each. It uses only the amounts Ads matched, never adds currencies and never estimates savings. Bids and campaigns stay yours to change in Google Ads.
