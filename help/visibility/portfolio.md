---
title: See all your brands on one screen with Portfolio
route: /dashboard/portfolio
keywords: [portfolio, all brands, every brand, brands overview, compare brands, brand list, brands down, lost prompts, open actions, last report]
synonyms: [see all my brands together, which brand dropped, compare my brands, all brands dashboard, multi-brand view, brands at a glance]
plan: all
updated: 2026-12-08
last_checked: 2026-12-08
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/app/[locale]/(dashboard)/dashboard/portfolio/page.tsx, web/src/lib/actions/portfolio.ts]
---
**Portfolio** shows every brand of your account on one screen: its visibility, how it moved since last week, its lost prompts, its open actions and its last report. It's there when you can see two brands or more; the sample brand doesn't count. Open it from **Portfolio**, first in the left menu under the brand menu, or from **All brands** at the top of the brand menu. While you're on Portfolio, the brand menu shows **All brands**.

## The summary cards

- **Account brands**: how many brands you can see. If an admin gave you **Selected brands**, only those count.
- **Average visibility**: the brands' average AI visibility score over the last 7 days, and how much it moved since the 7 days before.
- **Brands down this week**: how many brands' scores fell since last week, and their lost prompts in all.
- **Open actions**: actions that are new, in progress or on hold, across the brands.

## The brands table

- **Visibility · 4 weeks**: the brand's AI visibility score over the last 7 days, the same score **Visibility › Overview** shows for that range. The small line beside it is the score of each of the last four weeks. Each brand's line has its own scale, so compare its shape, not its height against another brand's.
- **Change**: points since last week, red when it fell and green when it rose.
- **Lost prompts**: the prompts on the brand's **Lost this week** tab.
- **Open actions**: the brand's actions that are new, in progress or on hold.
- **Last report**: the date of the brand's last report, or **No report yet**.

A paused brand has **Paused** beside its name.

## Sort and open a brand

The table opens with **Drops first**: the biggest fall since last week at the top. **Visibility** and **Open actions** put the highest first; **A–Z** sorts by name. Brands without a figure go last.

Click a row, or press Enter on it, to open that brand on **Visibility › Overview**. Picking a brand in the brand menu does the same.

If a brand's figures can't be read, its row says so and the other brands still show. If the page can't load, click **Try again**.
