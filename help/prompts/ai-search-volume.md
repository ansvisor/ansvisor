---
title: How estimated AI search volume works
route: /dashboard/prompts/tracked
keywords: [ai search volume, estimate, confidence, volume range, demand level, demand bars, google searches, why no ai search volume, head terms, ai adoption rate]
synonyms: [how many people ask, monthly AI searches, AI volume, est. ai volume]
plan: all
updated: 2026-12-14
last_checked: 2026-12-14
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx]
---
AI assistants don't publish how often people ask them something, so every AI search volume would be an estimate. Since 14 December 2026, Ansvisor's pages, Chat and the MCP server show none. **Tracked Prompts**, the Action Center's **Affected** tab and each prompt's page show **Demand** instead: green bars from Google searches, with each keyword's monthly searches when you point at them. Site Audit shows a **High**, **Medium** or **Low** level. Ansvisor still estimates AI searches behind the scenes, to rank suggestions, opportunities and actions. This article explains how.

## How it's estimated

The estimate is the median monthly Google searches for the prompt's related keywords, times the AI adoption rate: the share of Google searches that now get an AI answer (45% by default; a self-hosted server can change it).

Every night, Ansvisor analyzes the tracked prompts that have no volume yet: it picks two or three Google searches made of each prompt's own words and two or three broader ones close to its topic, and reads their monthly Google searches in the brand's country. Keywords Google has no data for are left out, and the median of the rest is the prompt's Google volume.

## How the range is set

The range is the AI share of the middle half of the keywords, kept within half to twice the estimate and at least 25% either side of it. With only one keyword to go by, the range is half to twice the estimate.

## Confidence levels

- **High**: at least 3 of the prompt's keywords have Google search data, and the middle half of them are within 4× of each other.
- **Medium**: at least 2 have data, within 15× of each other.
- **Low**: anything else, including an estimate of 0.

Volumes fetched over six months ago count one level less until the nightly analysis reads them again.

## How Demand is set

Demand uses neither the AI estimate nor Search Console. It adds up the monthly Google searches of the prompt's own keywords, the ones made of its words, and ranks the brand's active prompts by that total in fifths, from 5 bars down to 1; equal totals get the same bars. The broader searches that feed it show beside them and don't count. A prompt whose keywords aren't analyzed yet shows **Not enough data**. Chat, the MCP server and exports name the bars as a level: 4 or 5 bars are **High**, 2 or 3 **Medium**, fewer **Low**.

Site Audit's suggestions aren't tracked yet, so each is ranked by its estimate among the suggestions shown there instead.

A low-confidence estimate isn't used to rank on its own, and suggestions written by AI rank by the AI's guess until you track them.

## In Chat and the MCP server

Chat and AI tools connected through the MCP server get the same levels and no AI search numbers. Each tracked prompt carries its **Demand** level, from the same bars as **Tracked Prompts**. Prompt suggestions and Visibility's opportunities are each **High**, **Medium** or **Low** compared with the others. Playbook goals, content opportunities, and the Action Center's actions and signals come without the estimates that rank them. Ads still gives Google's own monthly searches.
