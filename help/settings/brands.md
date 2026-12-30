---
title: Manage your brands in Settings
route: /dashboard/settings/brands
keywords: [brands, brand settings, content language, suggestions in the wrong language, all brands, add brand, switch brand, brand list, edit brand, stopped by ansvisor, brand stopped, daily tracking time, tracking time zone]
synonyms: [my brands, where are brand settings, show my all brands, brand page, brand gear, can't resume tracking, resume button missing, when does tracking run, what time is my brand tracked, change tracking hour, does a paused brand use my plan, free up prompts by pausing a brand, data not fresh in the morning]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/settings/brands-section.tsx, web/src/app/[locale]/(dashboard)/dashboard/settings/brands/[id]/page.tsx, web/src/app/[locale]/(dashboard)/dashboard/settings/brands/[id]/_tracking-time-card.tsx, web/src/components/layout/paused-brand-banner.tsx, web/src/lib/brand-freshness.ts]
---
Your brands and their settings are in **Settings › Brands**, the first section under **Brand & data**. You get there three ways: **Brands** in the Settings menu, the gear beside the brand at the top of the left menu, or **Show My All Brands** in the brand menu. Older links to the brands page still open here. **All brands**, at the top of the brand menu when you can see two brands or more, opens **Portfolio** instead: your brands' figures side by side.

## The brands list

**Brands** lists every brand you can see, with its domain, market, the prompts it tracks now (active ones, not paused) and status: **Tracking** or **Paused**. If you see only some brands, an admin gave you **Selected brands**. Under the list, Ansvisor shows how many brands your plan uses and allows. Admins and managers add a brand with **Add Brand**; at your plan's limit, the button leads to more brands. Click a brand, or **Open**, to open its settings.

## A brand's settings

A brand opens with **Brands › its name** at the top. Click **Brands** to go back, or click the brand's name, marked with a small arrow, to open another brand's settings. The tabs are as before: **General**, **Domains**, **Tracking**, **Competitors**, **Brand facts** where it's on, **Integrations**, **People** and **Danger zone**. Admins and managers change them; only admins delete a brand. Saving **General**, or changing the brand's domains or competitors, also checks its stored AI shopping cards again, so **Visibility › Products** shows your products under the names you saved. Topics and prompts are on the **Prompts** page.

## A paused brand

On a brand's **General** tab, admins pause and resume its tracking in the **Tracking** card. While a brand is paused, no new AI answers come in, and a band across the top of every page says so, with the day of the last run its numbers are from. Admins see **Resume tracking** on the band, which opens that card; others are asked to contact an admin.

Its figures stay on screen, dated, never as if they were new: the date range's **24h** reads **Last data:** and that day, and no change, "since yesterday" or next goal is shown. **Prompts** counts all its prompts, with **tracking paused**. **Today** says **tracking paused** beside the score, with the day of the last run, and **Data health** says no answers are expected while the brand is paused.

## A paused brand and your plan

A paused brand's prompts use none of your plan's prompt locations, so you can track other prompts in their place. When you resume it and the plan has no room for all of them, its newest prompts wait, marked **Waiting · plan full**, and a message says how many. No other brand's prompt changes.

## Daily tracking time

Ansvisor tracks each brand once a night. On a brand's **General** tab, **Daily tracking time** sets the time zone it follows: the run starts at about 3:00 AM there, so fresh answers are ready by morning. A new brand gets the time zone of the person who added it: the one picked in **Settings › Account**, else their browser's. Admins and managers change it. A change applies from the next night, and a brand already tracked that day isn't tracked again. **Not set** keeps the brand in the shared run at 2:00 AM UTC. Where 3:00 AM falls in the three hours before midnight UTC, as in Dubai or India, the run starts at midnight UTC instead: 4:00 to 6:30 AM there. A self-hosted install tracks every brand at the time its server sets, so the card isn't shown there.

## A brand Ansvisor stopped

Ansvisor can stop a brand, for example on a trial we set up for you. It is paused like any paused brand: no new AI answers come in, and its data stays on screen. Nothing new runs or changes for it either: no content, briefs, Site Audit, Chat or MCP writes on it. And nobody in your workspace can resume it. Its **Tracking** card says **Stopped by Ansvisor**, with no **Resume tracking**, and so does its status in **Brands**. The band across the top says Ansvisor stopped it. Contact us to start it again. Your other brands go on as before.

## When no run came in

A brand that isn't paused but whose last run finished more than 36 hours ago shows its figures the same way: dated by their last data, with no changes and no next goal. Once a run brings new answers, everything shows as before.

## The brand's content language

On a brand's **General** tab, **Content language** is the language Ansvisor writes the brand's prompt suggestions, topics and content in. It's set when you add the brand. Change it there if suggestions come in the wrong language, then click **Save changes**. The list holds every common language; type in its search box to find one. The brand's **Region** works the same way, with every country Ansvisor tracks from (over 200). Your tracked prompts stay as they are.

## The brand's logo

On the **General** tab, the **Brand logo** card holds the brand's one logo. Admins and managers upload a PNG, SVG or JPG there; on a plan with white label it goes on the cover of the brand's reports, beside "Prepared for" and the brand's name. Under the upload, **Or paste a logo URL** takes a link to a logo instead; click **Save URL**. Leave it empty and the brand shows its primary domain's favicon.
