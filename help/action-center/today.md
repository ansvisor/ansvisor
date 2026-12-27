---
title: Today in the Action Center
route: /dashboard/action-center/today
keywords: [today, action center, status box, result will be measured, list or board, today board, to do, in progress, done today, let the agent do it, review and approve, start the first task, agent can do, assigned to me, done yesterday, open a new area, see topic ideas, playbook tab, your playbook, next step, todays focus, since yesterday, changes in the last 7 days, lasting change, seen in runs, 30 days, waiting for you, finish setting up, where you stand, rank, primary rivals, visibility score, new area to track, waiting because the plan is full, up next, later, source chips, daily suggestion, where an action came from, collecting data, being watched, early findings, ready now, weekly plan, data maturity, 7 runs, 28 days, lasts 3 runs, one-night drop, why no action yet, 0 measured conversions, set up conversions, yesterday ai brought, ai revenue yesterday, orders from ai yesterday, revenue ledger line]
synonyms: [start page, home page, daily summary, what to do today, my day]
plan: all
updated: 2026-12-23
last_checked: 2026-12-20
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/action-center.mdx, web/src/lib/action-center/since.ts, server/src/lib/action-center/maturity.js, web/src/lib/actions/today-new-areas.ts]
---
**Today** is the **Action Center**'s home tab: what changed since your last visit, what to do today and what is waiting for you, on one page per brand. Open it from **Action Center**, first under **Execution** in the main menu. When you sign in, Ansvisor opens on **Brand Visibility › Overview** once the brand you're on has answers, and on **Prompts › Tracked Prompts** before that, so a brand you just added opens on its prompts; Today is one click away. When neither is on your menu, Ansvisor opens here instead.

## The tabs

The Action Center has five tabs: **Playbook**, **Today**, **Actions**, **Signals** and **Agents**. **Playbook** is your brand's 14-day road map: the Action Center opens there until your first wins are done, then here. **Agents** (formerly Agent Center) is there when Chat's agents are on for your workspace and on your menu. **KPIs** opens from **Actions › Summary**; past actions are on **Actions › List**. Admins and managers open **Needs review** from **Waiting for you** on Today.

Beside **Agents** is how many of your agent runs wait for you.

## The top of the page

The top line has the date, the brand and when AI answers last came in, with how many changes and things wait for you. Under the tabs, the loop strip follows your brand's daily loop: **Prompts** (how many are tracked: active prompts only, not paused ones or those waiting because the plan is full), **AI answers**, **Actions** (open ones: new, in progress or on hold, whoever has them, the same number as **All** on the Actions tab; under it, how many are on hold and how many are yours), **Done** (this week; under it, how many shipped changes are still being measured, linked to **What Ansvisor did for you**) and **Results** (your score out of 100 and its change). A thin coloured line tops each step: green on **AI answers**, yellow on **Actions**, orange on **Results** and blue-grey on the others.

## What AI brought yesterday

When the **Revenue ledger** has something for yesterday, a line near the top of Today says what AI visitors brought, such as **Yesterday AI brought 3 orders, ₺5,630**. Orders show their revenue in the currency most of them came in; other currencies are counted, never added together. Forms, Google Analytics purchases or key events, and HubSpot deals won or opened follow on their own, never added to the orders. Yesterday is the date before today on your clock, with the figures the ledger shows for that date. Click the line to open **AI Traffic › Revenue ledger**. Everyone who can open the brand sees it; with nothing yesterday, it doesn't show.

## AI visits with no conversions measured

For admins and managers, when the AI Traffic snippet has seen AI visits but nothing measures who became a customer yet, one line above **Waiting for you** says so, such as **31 AI visits in the last 7 days, 0 measured conversions**. **Set up** opens **AI Traffic › Revenue ledger**, which lists every way; two need no code: connect Google Analytics, or add a thank-you page. The line goes away once one way is ready: conversions on with one counted, Google Analytics reporting key events or purchases from AI sessions, HubSpot connected, or a Shopify order. In a week with no AI visit, it doesn't show, and it never shows beside the line about what AI brought yesterday.

## Waiting for you and Where you stand

Under the loop strip sit two cards (stacked on a narrow screen):

- **Waiting for you**: this brand's agent work waiting for your OK, drafts waiting for your review (whoever wrote them, linked to **Library › In review**), tasks due today or overdue, weekly reminders, and for admins and managers, tasks in **Needs review** and new prompt ideas from Search Console or Analytics. Sections off your menu are left out.
- **Where you stand**: your Visibility score out of 100 from the latest run, dated, its change since the run before, your rank among primary rivals (marked **Direct competitor**) or, with none marked, competitors named in 10+ prompts, and the gap to the next brand. Before a score is in, it says so.

Each card keeps its place and fills in once its own data is in. To ask about any of it, use **Ask Ansvisor** in the header, on every page.

## A paused brand, or no new run

For a paused brand, or one whose last run finished more than 36 hours ago, **Where you stand** shows the day of that run in place of the change, and **Results** in the loop shows the score without one: nothing new came in to move it. A paused brand's **Prompts** cell says **Paused**.

## Today's focus on the List

On the **List**, the work comes first: under the line about what AI brought yesterday sits the dark **Today's focus** strip (how many tasks, about how long those left take, how many are done today, and **Start the first task**), then **Today's focus** itself. Each row starts with a status box: empty for to do, blue for in progress, green with a tick for done. Each has one main button (**Let the agent do it**, **Review and approve**, **Continue** or **Start**) that keeps its place; a long label ends in "…". Tasks completed today follow the open ones, with the time they were done and "Result will be measured on the next runs". After a plan ends, the strip and done rows don't show.

## Today's focus

It runs across the page, at the top of the List.

**Today's focus** shows your three highest-impact actions, picked as Chat's daily suggestion picks them and shown highest impact first (Critical, High, Medium, Low), then by priority. Each card's first step names the action's own prompts, pages or rivals, the same count as its title. They stay until you finish them; **Skip for now** hides one from your focus for 7 days without changing it. A new one is marked **New**.

## Changes in the last 7 days

Up to 5 rows of the biggest changes over the period you pick: **Yesterday**, **7 days** or **30 days**. A brand's first week opens on **Yesterday**, then on **7 days**; your pick is remembered.

- Each row is marked **Up**, **Down** or **Rival** and says how many of the period's runs it was seen in ("Seen in 5 of 5 runs").
- **Lasting change**: seen in 3 or more runs in a row, up to the latest.
- **Why?** opens the signal; click a row to open its action.
- Over 7 or 30 days, a line shows your average score against the period before and your rank move (#6 → #3).

Single-day swings are normal in AI answers, so **Yesterday** is for information only. Changes of one kind share a row; **Show all** lists each. Rival rows name them: **Acme, Bravo and 1 more**. Low-impact ones are in **All signals**.

## Up next, Later and the source chips

Under **Today's focus**, **Up next** lists the next 7 actions by the same ranking, each with its status box, Priority Score, where it came from and the steps done. **Start** or **Continue** opens one. **Later** says how many more there are and opens the **Board**.

Each action is tagged with where it came from, and the chips above the focus show only those:

- **Lost**: a Recover action, about visibility, citations or traffic you lost.
- **Content Plan**: sent from a draft in the Content Editor.
- **Opportunities**: sent from **Content › Opportunities** or a Visibility opportunity.
- **Site Audit**: sent from a Site Audit report.
- **Daily suggestion**: today's suggestion for you in the Chat Inbox.

A chip shows only when an action has that source. Actions the nightly check raised on its own are under **All**. The chips don't change the order.

## List or Board

At the right of the tabs, **List** and **Board** switch how Today shows your work, as on the Actions tab. **List** is the page described above and is where Today opens. The choice is kept in the page's address, so a refresh or a shared link keeps it.

## Today's Board

**Board** shows the dark **Today's focus** strip (how many tasks today has, about how long those left take, why to start with the first, how many are done, and **Start the first task**), then three columns:

- **To do** and **In progress**: your focus, the same actions **Today's focus** lists.
- **Done**: actions completed on the brand today, on your clock. A done card says its result will be measured on the next runs.

Chips show only what an agent can do, high impact, a category or what is assigned to you. A card's main button (**Let the agent do it**, **Review and approve**, **Continue** or **Start**) opens it. Drag a card, or use its small button, to change its status; completing asks when the change went live. Under the board, how many tasks were done yesterday.

## Your playbook

Above **Today's focus**, **Your playbook** shows the next step of your 14-day playbook: what to do, why, who usually does it, the day of the 14 and how many steps are done. **Go to the step** opens it on **Playbook**. Before a route is picked, it names the recommended route to your goal and **Choose a route** opens the choice. It shows on a brand's first day too, and is gone once every step is done.

## Finish setting up

The set-up steps (the AI traffic snippet, turning on conversions once AI visits come in, KPIs, competitors, topics, prompts, Search Console and Analytics, and an online store's product feed) are now the **Setup** phase of your **Playbook**, so **Your playbook** leads you through them and Today shows no separate set-up card. Only when the playbook can't be read does **Finish setting up** show under **Today's focus** instead, with the next of those steps; **Hide** hides it for the brand when an admin or manager hides it, and for you otherwise, and **Getting started · 2 steps left** at the top of Today brings it back.

## Prompts waiting · plan full

When your plan's prompt locations are all in use, prompts you add are saved as **Waiting · plan full**: kept, but not tracked. Admins and managers see them under **Waiting for you**, with **Make room**, and on Starter, **See Growth**. A waiting prompt never starts by itself when a prompt location frees up; Today says "1 prompt location free" instead, so you pick which one to track.

**Make room** opens Tracked Prompts and lists prompts you could pause, least useful first: low demand, and AI rarely names you there. Your other brands' prompts are listed too, since the limit is shared. A prompt in several locations needs that many prompt locations. **Pause it and track this one** does both at once; if tracking fails, the paused prompts are tracked again.

## A brand's first day

Before the first answers are in, Today asks you to check the prompts we track for you: remove any that don't fit, add your own, then **Looks good**. Suggestions already stored for the brand show under **Worth tracking too**, and **While you wait** lists the set-up steps left and Chat's tour.

## While your data builds up

For a new brand, a bar at the top of Today says how far its data has come, such as **Collecting data · 3/7 runs**. Ansvisor opens an action only once its evidence is strong enough:

- **Ready now**: Site Audit fixes and urgent alerts, measured from your site. They don't wait.
- **Being watched**: early findings from AI answers, not actions yet. Each says how far it has come, such as "3/7 runs". Actions from AI answers wait for 7 tracking runs, so each prompt has 7 answers on every platform.
- **Weekly plan**: your first weekly plan opens on run 7.

Search Console, Analytics and AI traffic trends wait for 28 days of data, and a drop across your brand opens once it has held 3 nights. Until then the bar lists them as watched. It goes away once nothing is waiting.

## Changes must last before an action opens

On any brand, new or not, a change seen in AI answers or trends opens an action only after it lasts about 3 runs: a single day's swing is normal, so a one-night drop is watched, never acted on. The bar shows it as "Lasted 1/3 runs". Site Audit fixes and urgent alerts still come right away.

## Mondays

On Mondays, once the brand has a full week of answers, **Last week** sums up visibility against the week before, the actions done and the results that came in, with a link to Reports. The focus reads **This week's focus**.

## Open a new area

In a brand's first two weeks, admins and managers may see **Next step: Open a new area** under the focus, when topic ideas are waiting on **Prompts › Suggestions**. It says how many of your catalog's categories no topic covers, or names the ideas. **See topic ideas** opens **New topics** on Prompt Suggestions, where one click adds a topic with its prompts; the first answers come within 24 hours. **Not now** hides it for you for 30 days. From the third week, **New area to track** takes its place.

## New area to track

On your Monday, or once today's focus is finished, admins and managers may see **New area to track** under the focus: one topic you don't track yet, when what Ansvisor already has makes a strong case for it. That is a catalog category with 3 or more products, 3 or more Search Console or Analytics prompt ideas about it, or prompt ideas from ChatGPT Business Hub. The card says why, and how many prompt locations it needs and has left on your plan. It waits until your workspace is two weeks old.

**Suggest 5 prompts** adds the topic and lists the prompt ideas you already have for it; with none, it writes 5. Tick the ones to track: past your plan's prompt locations, they are saved as waiting. **Not now** hides that topic for you for 30 days.

## After a plan or trial ends

Tracking stops, and Today shows one card instead: your plan or free trial ended, with **See plans** for an admin. Everything you set up stays, and a plan brings Today back.
