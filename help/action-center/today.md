---
title: Today: what to do now
route: /dashboard/action-center/today
keywords: [today, action center, status box, result will be measured, list or board, today board, to do, in progress, done today, let the agent do it, review and approve, agent can do, assigned to me, done yesterday, open a new area, see topic ideas, your playbook, next step, waiting for you, finish setting up, rank, visibility score, new area to track, waiting because the plan is full, daily suggestion, where an action came from, collecting data, being watched, early findings, ready now, weekly plan, data maturity, 7 runs, 28 days, lasts 3 runs, one-night drop, why no action yet, 0 measured conversions, set up conversions, yesterday ai brought, ai revenue yesterday, orders from ai yesterday, revenue ledger line, actions tab, today playbook all, waiting for your ok, do these first, next in your playbook, facts row]
synonyms: [start page, home page, daily summary, what to do today, my day]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: true
sources: [docs/guides/action-center.mdx, web/src/lib/action-center/since.ts, server/src/lib/action-center/maturity.js, web/src/lib/actions/today-new-areas.ts]
---
**Today** is the first view of the **Actions** tab in the **Action Center**: what to do now for one brand, in one list. **Action Center**, first under **Execution** in the main menu, always opens here. When you sign in, Ansvisor opens on **Brand Visibility › Overview** once the brand you're on has answers, and on **Prompts › Tracked Prompts** before that, so a brand you just added opens on its prompts; Today is one click away. When neither is on your menu, Ansvisor opens here instead.

## Actions, Signals and Agents

The Action Center has three tabs: **Actions**, **Signals** and **Agents**. **Agents** (formerly Agent Center) is there when Chat's agents are on for your workspace and on your menu; beside it is how many of your agent runs wait for you.

The **Actions** card switches between three views, each with its count:

- **Today**: what to do now.
- **Playbook**: your brand's 14-day road map, with how many steps are left.
- **All**: every action in one table, with how many are open.

**KPIs** opens from **All › Summary**, and past actions are in **All** with **Status: Completed**. What changed is on **Signals**.

## The top of the page

The top line has the date, the brand and when AI answers last came in. Under the tabs, one thin row says how the brand is doing. It is the same on **Today**, **Playbook** and **All**:

- **Visibility score**: out of 100 over the 7 days up to the latest run, and its change from the 7 days before. One day's change is mostly noise, so it isn't shown.
- **Rank**: among your **Direct competitor** brands or, with none marked, competitors named in 10+ prompts.
- **Done this week**: actions completed this week. Beside it, how many shipped changes are still being measured, linked to **What Ansvisor did for you**.
- **Playbook**: the steps done and the day of the 14, or **choose a route** before it starts.

A dash means there is nothing to show yet. To ask about any of it, use **Ask Ansvisor** in the header.

## What AI brought yesterday

When the **Revenue ledger** has something for yesterday, a line under the card on Today says what AI visitors brought, such as **Yesterday AI brought 3 orders, ₺5,630**. Orders show their revenue in the currency most of them came in; other currencies are counted, never added together. Forms, Google Analytics purchases or key events, and HubSpot deals won or opened follow on their own, never added to the orders. Yesterday is the date before today on your clock, with the figures the ledger shows for that date. Click the line to open **AI Traffic › Revenue ledger**. Everyone who can open the brand sees it; with nothing yesterday, it doesn't show.

## AI visits with no conversions measured

For admins and managers, when the AI Traffic snippet has seen AI visits but nothing measures who became a customer yet, one line under the card says so, such as **31 AI visits in the last 7 days, 0 measured conversions**. **Set up** opens **AI Traffic › Revenue ledger**, which lists every way; two need no code: connect Google Analytics, or add a thank-you page. The line goes away once one way is ready: conversions on with one counted, Google Analytics reporting key events or purchases from AI sessions, HubSpot connected, or a Shopify order. In a week with no AI visit, it doesn't show, and it never shows beside the line about what AI brought yesterday.

## Waiting for your OK

**Waiting for your OK** comes first on Today, and only when something waits. Each row has one button that opens it:

- agent work waiting for your OK
- drafts waiting for review, whoever wrote them
- tasks due today or overdue, and weekly reminders
- for admins and managers: tasks in **Needs review**, new prompt ideas from Search Console or Analytics, and prompts waiting because the plan is full

What broke, such as a failed agent run, comes first. Sections off your menu are left out.

## A paused brand, or no new run

For a paused brand, or one whose last run finished more than 36 hours ago, **Visibility score** shows the day of that run in place of the change: nothing new came in to move it.

## Do these first

**Do these first** shows your three highest-impact actions, picked as Chat's daily suggestion picks them, highest impact first, then by priority. They stay until you finish them.

Each row has the Priority Score, the title, where the action came from, why it matters and how many of its steps are done. **Start**, **Continue** or **Review** opens it. **Let the agent do it** shows when an agent can do the first step. **Skip** hides an action from Today for 7 days without changing it. A new one is marked **New**.

What was completed today follows the open rows, with the time and "Result will be measured on the next runs".

## Where the changes are

What moved is on the other pages, so Today keeps to the work. **Signals** lists every change with its evidence, over 7, 30 or 90 days. **Brand Visibility › Overview** sums up what moved under your goal, and **Visibility › Lost this week** lists what slipped. You can also ask Chat "What changed since yesterday?".

Single-day swings are normal in AI answers, so one bad night is never a task on its own.

## What comes after the first three

Open **All** on the same card: it lists every open action, highest Priority Score first, so the ones after Today's three follow in order. Each row says where the action came from, and the **Source** filter lists one source's actions, such as **Site Audit** or **Content**.

## List or Board

At the right of the tabs, **List** and **Board** switch how Today shows your work, as on **Playbook** and **All**. **List** is the page described above and is where Today opens. The choice is kept in the page's address, so a refresh or a shared link keeps it.

## Today's Board

**Board** shows your work in three columns:

- **To do** and **In progress**: the same actions **Do these first** lists.
- **Done**: actions completed on the brand today, on your clock. A done card says its result will be measured on the next runs.

Chips show only what an agent can do, high impact, a category or what is assigned to you. A card's main button (**Let the agent do it**, **Review and approve**, **Continue** or **Start**) opens it. Drag a card, or use its small button, to change its status; completing asks when the change went live. Under the board, how many tasks were done yesterday.

## Next in your playbook

The last group on Today has the next two open steps of your 14-day playbook, with the same buttons as on **Playbook**: do the step, or **Skip for now**. Before a route is picked, one row names the recommended route and **Choose** opens the choice. The group is gone once every step is done. To give a step to a teammate, open **Playbook**.

## Set-up steps

The set-up steps, such as the AI traffic snippet, competitors, topics, Search Console and Analytics, are the **Setup** phase of your **Playbook**. The next open ones show on Today under **Next in your playbook**. More to connect is in **Guide › Recommended setup**.

## Prompts waiting · plan full

When your plan's prompt locations are all in use, prompts you add are saved as **Waiting · plan full**: kept, but not tracked. Admins and managers see them under **Waiting for your OK**, with **Swap**, and on Starter, **See Growth**. A waiting prompt never starts by itself when a prompt location frees up; Today says "1 prompt location free" instead, so you pick which one to track.

**Swap** opens Tracked Prompts and lists prompts you could pause, least useful first: low demand, and AI rarely names you there. Your other brands' prompts are listed too, since the limit is shared. A prompt in several locations needs that many prompt locations. **Pause it and track this one** does both at once; if tracking fails, the paused prompts are tracked again.

## A brand's first day

Before the first answers are in, Today lists the setup, with how many answers have come in:

- **Check the prompts we track for you**: **Check** opens the list on the page. Remove any that don't fit, add your own, then **Looks good**. Suggestions already stored for the brand show under **Worth tracking too**.
- The playbook's open set-up steps, each with its button, then choosing a route.

**Coming next** says your first actions come with your first AI answers. Steps already done fold into one line, and **Recommended setup in Guide** lists more to connect.

## While your data builds up

For a new brand, a bar on **Signals**, and on Today while nothing is there to do first, says how far its data has come, such as **Collecting data · 3/7 runs**. Ansvisor opens an action only once its evidence is strong enough:

- **Ready now**: Site Audit fixes and urgent alerts, measured from your site. They don't wait.
- **Being watched**: early findings from AI answers, not actions yet. Each says how far it has come, such as "3/7 runs". Actions from AI answers wait for 7 tracking runs, so each prompt has 7 answers on every platform.
- **Weekly plan**: your first weekly plan opens on run 7.

Search Console, Analytics and AI traffic trends wait for 28 days of data, and a drop across your brand opens once it has held 3 nights. Until then the bar lists them as watched. It goes away when nothing waits.

## Changes must last before an action opens

On any brand, new or not, a change seen in AI answers or trends opens an action only after it lasts about 3 runs: a single day's swing is normal, so a one-night drop is watched, never acted on. The bar shows it as "Lasted 1/3 runs". Site Audit fixes and urgent alerts still come right away.

## Mondays

On Mondays, once the brand has a full week of answers, **Last week** sums up visibility against the week before, the actions done and the results that came in, with a link to Reports. It sits under the card.

## Open a new area

In a brand's first two weeks, admins and managers may see **Next step: Open a new area** under the card, when topic ideas are waiting on **Prompts › Suggestions**. It says how many of your catalog's categories no topic covers, or names the ideas. **See topic ideas** opens **New topics** on Prompt Suggestions, where one click adds a topic with its prompts; the first answers come within 24 hours. **Not now** hides it for you for 30 days. From the third week, **New area to track** takes its place.

## New area to track

On your Monday, or once **Do these first** is finished, admins and managers may see **New area to track** under the card: one topic you don't track yet, when what Ansvisor already has makes a strong case for it. That is a catalog category with 3 or more products, 3 or more Search Console or Analytics prompt ideas about it, or prompt ideas from ChatGPT Business Hub. The card says why, and how many prompt locations it needs and has left on your plan. It waits until your workspace is two weeks old.

**Suggest 5 prompts** adds the topic and lists the prompt ideas you already have for it; with none, it writes 5. Tick the ones to track: past your plan's prompt locations, they are saved as waiting. **Not now** hides that topic for you for 30 days.

## After a plan or trial ends

Tracking stops, and Today says your plan or free trial ended, with **See plans** for an admin. The row at the top shows what the trial brought: your score, what was done, the open actions and the prompts saved. The open actions stay listed under **Ready when you pick a plan**. Everything you set up stays, and a plan brings Today back.
