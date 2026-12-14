---
title: Manage your brands in Settings
route: /dashboard/settings/brands
keywords: [brands, brand settings, content language, suggestions in the wrong language, all brands, add brand, switch brand, brand list, edit brand, stopped by ansvisor, brand stopped]
synonyms: [my brands, where are brand settings, show my all brands, brand page, brand gear, can't resume tracking, resume button missing]
plan: all
updated: 2026-12-14
last_checked: 2026-12-14
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/settings/brands-section.tsx, web/src/app/[locale]/(dashboard)/dashboard/settings/brands/[id]/page.tsx, web/src/components/layout/paused-brand-banner.tsx, web/src/lib/brand-freshness.ts]
---
Your brands and their settings are in **Settings › Brands**, the first section under **Brand & data**. You get there three ways: **Brands** in the Settings menu, the gear beside the brand at the top of the left menu, or **Show My All Brands** in the brand menu. Older links to the brands page still open here. **All brands**, at the top of the brand menu when you can see two brands or more, opens **Portfolio** instead: your brands' figures side by side.

## The brands list

**Brands** lists every brand you can see, with its domain, market, the prompts it tracks now (active ones, not paused) and status: **Tracking** or **Paused**. If you see only some brands, an admin gave you **Selected brands**. Under the list, Ansvisor shows how many brands your plan uses and allows. Admins and managers add a brand with **Add Brand**; at your plan's limit, the button leads to more brands. Click a brand, or **Open**, to open its settings.

## A brand's settings

A brand opens with **Brands › its name** at the top. Click **Brands** to go back, or click the brand's name, marked with a small arrow, to open another brand's settings. The tabs are as before: **General**, **Domains**, **Tracking**, **Competitors**, **Brand facts** where it's on, **Integrations**, **People** and **Danger zone**. Admins and managers change them; only admins delete a brand. Saving **General**, or changing the brand's domains or competitors, also checks its stored AI shopping cards again, so **Visibility › Products** shows your products under the names you saved. Topics and prompts are on the **Prompts** page.

## A paused brand

On a brand's **General** tab, admins pause and resume its tracking in the **Tracking** card. While a brand is paused, no new AI answers come in, and a band across the top of every page says so, with the day of the last run its numbers are from. Admins see **Resume tracking** on the band, which opens that card; others are asked to contact an admin.

Its figures stay on screen, dated, never as if they were new: the date range's **24h** reads **Last data:** and that day, and no change, "since yesterday" or next goal is shown. **Prompts** counts all its prompts, with **tracking paused**. **Today** shows **Paused** under **Prompts** instead of a count, and **Data health** says no answers are expected while the brand is paused.

## A brand Ansvisor stopped

Ansvisor can stop a brand, for example on a trial we set up for you. It is paused like any paused brand: no new AI answers come in, and its data stays on screen. Nothing new runs or changes for it either: no content, briefs, Site Audit, Chat or MCP writes on it. And nobody in your workspace can resume it. Its **Tracking** card says **Stopped by Ansvisor**, with no **Resume tracking**, and so does its status in **Brands**. The band across the top says Ansvisor stopped it. Contact us to start it again. Your other brands go on as before.

## When no run came in

A brand that isn't paused but whose last run finished more than 36 hours ago shows its figures the same way: dated by their last data, with no changes and no next goal. Once a run brings new answers, everything shows as before.

## The brand's content language

On a brand's **General** tab, **Content language** is the language Ansvisor writes the brand's prompt suggestions, topics and content in. It's set when you add the brand. Change it there if suggestions come in the wrong language, then click **Save changes**. Your tracked prompts stay as they are.

## The brand's logo

On the **General** tab, the **Brand logo** card holds the brand's one logo. Admins and managers upload a PNG, SVG or JPG there; on a plan with white label it goes on the cover of the brand's reports, beside "Prepared for" and the brand's name. Under the upload, **Or paste a logo URL** takes a link to a logo instead; click **Save URL**. Leave it empty and the brand shows its primary domain's favicon.
