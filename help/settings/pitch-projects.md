---
title: Pitch a prospect with a pitch project
route: /dashboard/brands/new
keywords: [pitch project, new pitch project, prospect, pitch, convert to brand, agency, trial brand for a client]
synonyms: [demo a client, show a prospect, temporary brand, try a brand before the deal, pitch ended, pitch deleted, pitch days left]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/lib/pitch-projects.ts, web/src/lib/reports/pitch-report.ts, web/src/components/reports/report-share-dialog.tsx, web/src/components/layout/brand-switcher.tsx, web/src/components/layout/pitch-brand-banner.tsx, web/src/components/pitch/convert-pitch-dialog.tsx, server/src/lib/pitch-sweep.js]
---
A pitch project shows a prospect how AI platforms talk about them before the deal. It is a brand that runs for 7 days and is tracked and reported like any other, with up to 25 prompts of its own. It doesn't use your plan's brands or prompts. Pitch projects come with the agency plans; your plan sets how many can run at once and how many you can start each month.

## Start a pitch project

Open the brand menu at the top of the left menu and choose **New pitch project**. Under it you see how many are running and how many you started this month; when none are left, it is greyed out and says why. Only Admins and Managers can start one. Fill in the prospect's brand name and website, then go through the same steps as a new brand. Its prompts run once a day, in one location. A website pitched in your workspace in the last 90 days can't be pitched again.

## While it runs

A blue band across every page says how many days are left and when tracking stops. In the brand menu, the pitch has a **Pitch** badge and its days left. To show the prospect, choose **Share with prospect** in the band: it opens the pitch's Executive Summary for its days, made if it isn't there yet, with the share window open. A pitch's link lasts **Until** the day the pitch is deleted, or 7 days if you pick that.

## When it ends

After 7 days, tracking stops and its numbers stay as they were after the last run. The band turns amber and says the day the pitch is deleted: 14 days after it ended. Whoever started it and your Admins get an e-mail 2 days before it ends, when it ends, and 2 days before it is deleted. After that day, the pitch and everything in it are deleted for good. Need a few more days? Ask Ansvisor support: a pitch can be extended once, by 7 days.

## Convert it to a brand

Won the client? Choose **Convert to brand** in the band. The dialog shows how many of your plan's brands and prompt locations it will use. The pitch becomes an ordinary brand and keeps its prompts, competitors, history, reports and links, and tracking goes on with no end date. You need a free brand on your plan and room for its prompts; if there isn't, the dialog says what to free in **Settings › Brands**. Only Admins and Managers can convert a pitch.
