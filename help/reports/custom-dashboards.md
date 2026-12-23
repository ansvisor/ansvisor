---
title: Custom dashboards
route: /dashboard/dashboards
keywords: [dashboards, custom dashboard, widgets, board report, weekly report view, my own view, kpi board, share dashboard, public dashboard link]
synonyms: [build my own dashboard, saved view, report page, one page with my numbers]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/components/dashboards/dashboards-page.tsx, web/src/lib/dashboards/schema.ts, web/src/lib/dashboards/layout.ts, web/src/lib/dashboards/csv.ts, web/src/lib/actions/dashboard-share.ts, web/src/app/[locale]/share/dashboard/[token]/page.tsx]
---

A dashboard puts the numbers you report on in one place. Each widget is a card you already know from **Visibility**, **Citations**, **Mentions** or **AI Traffic & Revenue**, with the same numbers as that page. Open **Dashboards** at the end of the **Analytics** group in the menu.

## Start a dashboard

With no dashboard yet, pick a template: **Weekly board report**, **Competitor watch** or **Sources & mentions**. Later, **New dashboard** at the top right starts another one, blank or from a template. A new dashboard is private: only you see it. A brand can have up to 10 dashboards. Each brand has its own dashboards; switch brands to see theirs.

## Widgets

- **KPI**: one figure from the Visibility Overview, such as the visibility score or Share of Voice.
- **Visibility trend**: your score over time, with up to 5 competitors pinned.
- **Share of Voice**: the leaderboard, you against your competitors.
- **Platform breakdown**: your numbers on each AI platform.
- **Top cited domains**: the sites AI answers cite most.
- **Mentions trend**: answers naming your brand, over time.
- **AI traffic**: visits to your site from AI platforms.
- **Text note**: a short note of your own.

## Filters

The bar above the widgets sets the date range (7 days, 30 days, 90 days or 12 months), funnel stage, topic, location and AI platform for every widget. A widget that keeps its own range shows it above its card. The funnel stage narrows the Visibility widgets only, and AI traffic follows the date range only. If a widget can't load, press **Retry** on it.

## Edit a dashboard

Press **Edit**. You can edit your own dashboards; an Admin or a Manager can also edit team ones.

- **Add widget** adds one at the end. A dashboard holds up to 24.
- To move a widget, drag it onto another one, or use its arrows.
- The size button sets its width: one third, half, two thirds or full width.
- The settings button sets its title and, for most widgets, a date range of its own. A KPI also picks its metric, and Top cited domains its sources and rows.
- On the Visibility trend, the competitors you pin are saved with the widget. They don't change the Overview's pins.

The filters set while editing become the dashboard's defaults. Press **Save**. If someone else saved the dashboard while you were editing, nothing is overwritten: **Reload** to see their version.

## Download a widget's data

The download button above a widget saves what it shows as a CSV file, built from the data already on the page. On a public link it shows only when the link allows CSV downloads.

## Share with your team

A new dashboard is private. Its creator opens the **⋯** menu and chooses **Share with team**: everyone with access to the brand then sees it, and Admins and Managers can edit it. **Make private** takes it back. Only the creator changes this.

## Share a public link

Admins and Managers open the **⋯** menu and choose **Public link**. Anyone with the link sees the dashboard with live data, without signing in, and nothing else in your workspace. When you create a link, pick:

- the date ranges the viewer can switch between, and the one it opens on;
- whether the viewer may download each widget's CSV;
- how long it lasts: 7, 30 or 90 days.

A widget with its own range outside those follows the viewer's pick. Copy the link when it appears: it can't be shown again. **Turn off** stops a link at once. The data on a shared dashboard can be up to 15 minutes old.

## Delete a dashboard

Open the **⋯** menu next to **Edit** and choose **Delete dashboard**. It is deleted for everyone who sees it; your tracking data stays.
