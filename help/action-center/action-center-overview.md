---
title: Action Center overview
route: /dashboard/action-center
keywords: [action center, actions, signals, kpis, history, prioritized work, today, playbook, all actions]
synonyms: [to-do list, work list, what to do next, recommendations, home page]
plan: all
updated: 2026-12-29
last_checked: 2026-12-29
owner: Cihan
app_version: 0.5.0
approved: true
sources: [docs/guides/action-center.mdx]
---
The **Action Center** is where Ansvisor turns what changed in AI search into a ranked list of work. Open it from **Action Center**, first under **Execution** in the main menu, above the **Analytics & Data** group: it opens on **Today**, and its tabs are listed under it too. When you sign in, Ansvisor opens on **Brand Visibility › Overview** once the brand you're on has answers, on **Prompts › Tracked Prompts** before that, or on **Today** when neither is on your menu. Everything in it is per brand: switch brands to see another brand's work.

## The tabs

Every tab is titled **Action Center**, with a line about the tab under it. At the right of the tabs sit the tab's date range and its actions, such as **Export CSV**; a less used action shows as an icon that names itself when you point at it.

- **Actions**: the work, in one card with three views. **Today** is what to do now, **Playbook** your 14-day road map, and **All** every action, ranked by Priority Score.
- **Signals**: what changed across your AI visibility data.
- **Agents**: your agents and ready-to-use ones, when Chat's agents are on for your workspace.

Past actions are in **All** with **Status: Completed**; the month and **Results by kind** are on **All › Summary**, where **KPIs** opens.

Admins and managers open **Needs review**, where tasks the AI wrote without some of their details wait for a person, from **Waiting for your OK** on Today.

## How the work flows

Signals are detected after your daily tracking run. Ansvisor groups related signals into one action, so a long list of findings becomes a few pieces of work. At most five new actions are added per brand per day, so the list stays short enough to act on. Each action comes with tasks. When you close an action as **Completed**, History measures what changed afterwards.

## While the first tracking runs

While a new brand's first tracking runs, one thin line sits under the tabs: **First tracking running**, how many of its checks are done and about how long is left. If another analysis is running, the line says **First tracking queued** until its turn comes. Click **Details** to read what it means and follow the run on Visibility. Actions, signals and KPIs fill in once it finishes, and the line goes away. Meanwhile, Today asks you to check the prompts we track and lists the set-up steps left.

## A weekly routine

Start each day from **Do these first** on **Today**, and look over **All** each week. Assign each action, set a due date, and close it as **Completed** when its tasks are done, so History can measure the result.
