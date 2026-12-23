---
title: Custom dashboards
route: /dashboard/dashboards
keywords: [dashboards, custom dashboard, widgets, board report, weekly report view, my own view, kpi board]
synonyms: [build my own dashboard, saved view, report page, one page with my numbers]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/components/dashboards/dashboards-page.tsx, web/src/lib/dashboards/schema.ts]
---

A dashboard puts the numbers you report on in one place. Each widget is a card you already know from **Visibility**, **Citations**, **Mentions** or **AI Traffic & Revenue**, with the same numbers as that page. Open **Dashboards** at the end of the **Analytics** group in the menu.

## Start a dashboard

With no dashboard yet, pick a template: **Weekly board report**, **Competitor watch** or **Sources & mentions**. Later, **New dashboard** at the top right starts another one from a template. A new dashboard is private: only you see it. A brand can have up to 10 dashboards. Each brand has its own dashboards; switch brands to see theirs.

## Widgets

- **KPI**: one figure from the Visibility Overview, such as the visibility score or Share of Voice.
- **Visibility trend**: your score over time, with up to 3 competitors pinned.
- **Share of Voice**: the leaderboard, you against your competitors.
- **Platform breakdown**: your numbers on each AI platform.
- **Top cited domains**: the sites AI answers cite most.
- **Mentions trend**: answers naming your brand, over time.
- **AI traffic**: visits to your site from AI platforms.
- **Text note**: a short note of your own.

## Filters

The bar above the widgets sets the date range (7 days, 30 days, 90 days or 12 months), funnel stage, topic, location and AI platform for every widget. A widget that keeps its own range shows it above its card. The funnel stage narrows the Visibility widgets only, and AI traffic follows the date range only. If a widget can't load, press **Retry** on it.
