---
title: See all your brands on one screen with Portfolio
route: /dashboard/portfolio
keywords: [portfolio picture, portfolio, all brands, every brand, brands overview, compare brands, brand list, brands down, lost prompts, open actions, last report, ai revenue, revenue from ai, client, client group, owner, filter by client, filter by owner, bulk actions, select brands, pause tracking, pause several brands, generate reports, bulk report, work, work tab, suggested, to do, in progress, done this month, agents, stuck, waiting for approval]
synonyms: [see all my brands together, which brand dropped, compare my brands, all brands dashboard, multi-brand view, brands at a glance, how much ai sells for each brand, group brands by client, who looks after this brand, my clients' brands, pause many brands at once, make a report for every brand, report for all clients, what is each brand working on, work across brands, which brand is stuck, how much did agents do]
plan: all
updated: 2026-12-28
last_checked: 2026-12-25
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/app/[locale]/(dashboard)/dashboard/portfolio/page.tsx, web/src/components/layout/portfolio-nav-link.tsx, web/src/app/[locale]/(dashboard)/dashboard/portfolio/_bulk-actions.tsx, web/src/lib/actions/portfolio.ts, web/src/app/[locale]/(dashboard)/dashboard/portfolio/_work-tab.tsx, web/src/lib/actions/portfolio-work.ts]
---
**Portfolio** shows every brand of your account on one screen: its visibility, how it moved since last week, its AI revenue, its lost prompts, its open actions and its last report. It's there when you can see two brands or more; the sample brand doesn't count. Open it from **Portfolio**, with the briefcase icon, first in the left menu under the brand menu, or from **All brands** at the top of the brand menu. While you're on Portfolio, the brand menu shows **All brands**.

Portfolio has two tabs: **Visibility**, described below, and **Work**.

## The summary cards

- **Account brands**: how many brands you can see. If an admin gave you **Selected brands**, only those count.
- **Average visibility**: the brands' average AI visibility score over the last 7 days, and how much it moved since the 7 days before.
- **Brands down this week**: how many brands' scores fell since last week, and their lost prompts in all.
- **Open actions**: actions that are new, in progress or on hold, across the brands.

## The brands table

- **Client** and **Owner**: the client the brand is grouped under and the person who looks after it, or **—**.
- **Visibility · 4 weeks**: the brand's AI visibility score over the last 7 days, the same score **Visibility › Overview** shows for that range. The small line beside it is the score of each of the last four weeks. Each brand's line has its own scale, so compare its shape, not its height against another brand's.
- **Change**: how much the score moved since last week, such as **+2.1**, red when it fell and green when it rose.
- **Lost prompts**: the prompts on the brand's **Lost prompts** page, under **Visibility › Overview**.
- **Open actions**: the brand's actions that are new, in progress or on hold.
- **Last report**: the date of the brand's last report, or **No report yet**.

A paused brand has **Paused** beside its name.

## AI revenue

**AI revenue · 4 weeks** shows what visits from AI assistants bought for each brand in the last four weeks, as Google Analytics records purchases. The line under it is the change against the four weeks before, green when it rose and red when it fell. The **(i)** beside the column says the same.

Each brand is in its own Google Analytics property's currency, so Portfolio never adds brands up or sorts by it.

**—** means the brand has no Google Analytics data, or no purchases from AI in either period. Connect Analytics in **Settings › Integrations** to fill it in.

## Group brands by client and owner

Admins and Managers can group brands by client and name who looks after each. Click the pencil at the end of a brand's row, type a **Client** (the clients you already use are offered) and pick an **Owner** from your team, then **Save**. Leave a field empty to clear it. Only Portfolio uses them.

Once a brand has a client or an owner, filters appear above the table: **All clients**, one client or **No client**, and **Anyone**, one person or **No owner**. The summary cards then add up only the brands shown, so you can see one client's brands on their own. **Clear filters** shows every brand again.

## Bulk actions

Admins and Managers can act on several brands at once. Tick the box at the start of a brand's row, or the header's box for every brand shown. A bar above the table shows how many you selected, with two actions:

- **Pause tracking** stops daily tracking for those brands, as pausing in a brand's settings does. Brands already paused are skipped.
- **Generate report** makes one report for each brand. Pick a template from the **Reports** page, such as **Board Report**; each uses its usual period and is saved in that brand's **Reports**.

Both ask first and name how many brands they change. The brands then run a few at a time, and each line shows its result, such as **Paused**, **Report made**, **Skipped: already paused** or **Failed**. One failure doesn't stop the others. Changing a filter clears the selection. Analysts and Viewers don't see the boxes.

## Sort and open a brand

The table opens with **Drops first**: the biggest fall since last week at the top. **Visibility** and **Open actions** put the highest first; **A–Z** sorts by name. Brands without a figure go last.

Click a row, or press Enter on it, to open that brand on **Visibility › Overview**. Picking a brand in the brand menu does the same.

If a brand's figures can't be read, its row says so and the other brands still show. If the page can't load, click **Try again**.

## Save as a picture

On both tabs, the icon above the summary cards saves them as one picture, and the one beside the sorting buttons saves the table. The picture names the client or owner you filtered by. The tick boxes and the pencil are left out, and a long table shows its first 20 brands.

## The Work tab

**Work** shows each brand's work as its **Action Center › Actions** counts it. The cards add up the brands shown:

- **Done in** this month: how many actions were completed, by agents and by the team.
- **Waiting for a decision**: **Suggested** actions no one has taken on yet.
- **Waiting for approval**: open work with a task in review.
- **Stuck**: open work with no change for a month, or past its due date.

The table has the same numbers for each brand, plus **To do**, **In progress** and **Measured**, which counts this month's actions that have a measured result. **Agents · team** splits the month's done work between the two.

The table opens with **Stuck first**. The **Client** and **Owner** filters work as they do on Visibility. Click a row to open that brand's **Actions › Summary**.
