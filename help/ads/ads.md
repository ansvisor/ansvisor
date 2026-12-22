---
title: Ads: earn the AI answer, pay for it, or both
route: /dashboard/ads
keywords: [ads, advertising, paid ads, earn or pay, buying-intent prompts, sponsored ads, ads in chat, /earn-or-pay, /ad-drafts, paid opportunity, paid opportunity agent, chatgpt ads only, coming later]
synonyms: [ad campaigns, paid search, ppc, chatgpt ads, google ads, microsoft advertising, advertise in ai answers, pay for ai answers, weekly ads agent]
plan: all
updated: 2026-12-05
last_checked: 2026-12-05
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/messages/en.json, web/src/lib/ads/channels.ts, web/src/app/[locale]/(dashboard)/dashboard/ads/_ads-view.tsx, web/src/config/dashboard.ts, web/src/lib/menu-access.ts, server/src/routes/ads.js, skills/earn-or-pay/SKILL.md, skills/ad-drafts/SKILL.md, skills/paid-overlap/SKILL.md, web/src/lib/chat/registry/ads-tools.ts, web/src/lib/chat/agents/presets/paid-opportunity.json]
---
**Ads** shows, for each buying-intent prompt, whether to earn the AI answer with content, pay for an ad beside it, or do both. It sends the content fix to the **Action Center** and writes ChatGPT ad drafts from your approved brand facts. Ads sits under **Analytics & Data**, after **AI Traffic & Revenue**, with a **New** pill. It's still in preview, so it shows only where it's turned on.

## ChatGPT Ads first

Ads works with **ChatGPT Ads** for now. **Google Ads**, **Microsoft Advertising**, **Meta Ads** and **LinkedIn Ads** show as **Coming later** on **Connections**, and nothing in Ads uses them yet: no Google spend, Google drafts or Google Ads Editor files.

## The four tabs

- **Overview**: your buying-intent prompts, how many you cover, and the earn-or-pay bar.
- **Opportunities**: each prompt with its decision, and a drawer to act on it.
- **Campaigns**: the campaigns of your connected ChatGPT Ads accounts over the period, your plan and the safety rules.
- **Connections**: the ad platforms and Google Analytics.

The period switch (**7d**, **30d**, **90d**) works on **Overview**, **Opportunities** and **Campaigns**.

## Nothing reaches an ad platform

Ads never sends, publishes or launches an ad, and never spends. Decisions, Action Center tasks and ad drafts stay in Ansvisor. To run an ad, you copy a draft and use it in your own ChatGPT Ads account. Once an account is connected on **Connections**, its campaigns' spend and results show on **Campaigns**; Ansvisor only reads them.

## Who can do what

- Everyone who can see the brand reads Ads, copies drafts and copies a campaign brief.
- Admins and Managers change a prompt's decision, send fixes to the Action Center, and create and edit ad drafts.
- Only Admins change the earn-or-pay thresholds and connect ad accounts.

## Plans

Ads is included from the Growth plan. On Starter and in the free trial, you see the whole **Overview** and the first rows of **Opportunities**, with a lock row for the rest and **Upgrade**. **Campaigns** and **Connections** show what Growth adds. Changing decisions, sending fixes and ad drafts need Growth or above, and aren't part of the free trial.

## The demo brand

On the demo brand, Ads shows every tab and row as Growth has them, with the rule's own decisions. You can open every drawer, but nothing changes there: there's no decision menu, **Send to Action Center** or **Create ad drafts**.

## Ask Chat about Ads

Open beside **Ads**, Chat reads the page's period and suggests questions such as "Which buying-intent prompts should we pay for?". Elsewhere, it reads the last 30 days unless you name another period. Two skills cover Ads:

- **Earn or pay** (**/earn-or-pay**) explains a prompt's decision: why, who AI picks, where you stand and its searches, with one next step. It never changes a decision.
- **Ad drafts** (**/ad-drafts**) writes or rewrites a prompt's ChatGPT ad draft from your approved brand facts. Admins and Managers save it on a card they approve.

**Paid overlap**, which reads Google Ads spend, comes later with Google Ads.

Chat reads the rows your plan shows and says what isn't measured instead of guessing.

## The Paid Opportunity agent

**Paid Opportunity** is a ready-to-use agent in **Action Center › Agents**. It runs every Monday at 09:00 on **Auto, ask before changes**, with **Earn or pay**, then **Ad drafts**. Each run reads the last 30 days and starts with what changed since last week: new buying-intent prompts and decisions that moved. The first week just lists the prompts. Competitor spend isn't measured yet, and it says so.

It then suggests next steps, and writes drafts only for prompts that moved to **Pay** or **Earn + pay**. Nothing is saved by itself: drafts and Action Center fixes wait on cards in the agent owner's **Inbox** until they click **Approve**. On Starter and in the free trial, it reads only the first rows the page shows and can't save drafts.

## On the menu

Ads is a menu section like the others. Admins, and the managers they let, can take it off a role's menu or a person's in **Settings › Menu access**. People who pick what they work on see it with **Founders & leaders**, **Growth** and **Analytics**.
