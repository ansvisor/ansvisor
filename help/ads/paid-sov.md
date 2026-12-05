---
title: Paid SoV: coming later
route: /dashboard/ads
keywords: [paid sov, paid share of voice, sponsored ads, ads in ai answers, who pays, not measured, coming later]
synonyms: [paid share, sponsored results, competitor ads in chatgpt, ads in ai overviews, rival pays]
plan: growth
updated: 2026-12-05
last_checked: 2026-12-05
owner: Cihan
app_version: 0.3.0
approved: false
todo: complete when Google Ads is live and Paid SoV comes back (the tab's figures, its Overview card and drawer line, Overlap, paid share by platform); until then it says it comes later
sources: [web/messages/en.json, web/src/lib/ads/channels.ts, web/src/lib/ads/tabs.ts, web/src/app/[locale]/(dashboard)/dashboard/ads/_ads-view.tsx, web/src/app/[locale]/(dashboard)/dashboard/ads/_overview.tsx, server/src/lib/ads/overview.js, server/src/lib/ads/decision.js]
---
**Paid SoV** stands for Paid Share of Voice: your share of the sponsored ads shown in AI answers. It comes later, with Google Ads, so **Ads** has no **Paid SoV** tab or card for now. Ansvisor doesn't capture sponsored ads in AI answers yet, and nothing is estimated.

## Where Ads says Not measured

- **Overview**: **Covered** counts earned prompts only, and the bar shows only **Earned (cited)** and **Neither**.
- **Opportunities**: a line says who pays on these prompts isn't measured yet, and each drawer's reasons say the same. **What AI answers today** shows no sponsored ads.
- Chat and the **Paid Opportunity** agent say who pays isn't measured, instead of guessing.

## How it affects decisions

While who pays isn't measured, decisions read AI answers and Google searches only. The rule doesn't pick **Pay** by itself: that needs to know a competitor pays on a prompt you lead. Admins and Managers on Growth or above can still set **Pay** on a row.
