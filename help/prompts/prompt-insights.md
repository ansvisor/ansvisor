---
title: Prompts Volumes tab and volume analysis
route: /dashboard/prompts/insights
keywords: [volumes tab, prompt volumes, prompt insights, analyze volumes, refresh volumes, intent, similar topics, high opportunity prompts, high opportunity tab]
synonyms: [prompt volume, search demand, keyword volume, volume analysis, insights tab]
plan: all
updated: 2026-12-10
last_checked: 2026-11-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx]
---
The **Volumes** tab of the **Prompts** page (named **Insights** before) shows the estimated AI search volume of your tracked prompts, their intent and the highest-demand prompts. It has no date range, because volume estimates aren't tied to a period.

## Run a volume analysis

Volumes come from an analysis that admins and managers run:

- **Analyze Volumes** the first time;
- **Analyze New Prompts** for prompts added since, shown while some have no volume;
- **Refresh Volumes** for newer Google data;
- **Re-analyze Keywords** to analyze every prompt again, keywords included.

On plans with a monthly analysis limit, each analysis counts against it, and the toolbar shows how many are left. **Tracked Prompts** also says, in a line under its filters, how many prompts aren't analyzed yet, with **Analyze**.

## What the tab shows

For analyzed prompts you see:

- **Prompts Analyzed**, with how many keywords they cover, and **Total Est. AI Volume** and **Avg. AI Volume** across your prompts.
- Two **Prompt Volumes** cards: a chart of the total by answer engine, and a table with two tabs, both searchable:
  - **High opportunity**, open first: the prompts with the most estimated AI searches, marked High or Medium; low-confidence estimates aren't listed on their own. With none, the table shows **All** alone.
  - **All**: every analyzed prompt with its **Google Vol. (head terms)** and **Est. AI Vol.** Hover a cut prompt (…) to read it in full.
- Each prompt's **Intent**: Comparison, How-to, What is, Best / Top, vs. / Review, Recommendation, Problem Solving or Other.
- **Similar Topics**: the most-searched keyword clusters across your prompts. **See all** opens its own page.
- **AI Adoption Rate**: the share of Google searches that get an AI answer, used in every estimate.

## Where else estimated volumes show

- **Tracked Prompts**: the **Volume** column.
- A prompt's own page: an **AI searches a month** card, when the prompt has a volume.
- **Prompt Suggestions**: each AI suggestion's monthly range.
- Outside Prompts: the Action Center's affected prompts and topic opportunities, Opportunities on Visibility's Overview, and a content opportunity's **Est. AI Volume**.

Exports mark estimated volumes, with their range and confidence, so a spreadsheet doesn't read them as counts.
