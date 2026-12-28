---
title: What visibility, position, mentions and citations mean
route: /dashboard/insights
keywords: [visibility score, how changes are written, pts, points, up from, about the same, citation position, rank among sources, platform filter, position, mentions, citations, coverage, share of voice, citation rate, net sentiment, performance, named first, chosen first, citation share, win rate]
synonyms: [metrics explained, where is my site among the sources, first source, what is visibility, ranking in AI answers, why is my score zero, what is coverage, what is share of voice, how often am I named first, who does AI recommend first, share of cited links]
plan: all
updated: 2026-12-26
last_checked: 2026-12-25
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/answer-engine-insights.mdx, docs/concepts/visibility-scoring.mdx, docs/guides/prompts.mdx, docs/guides/add-your-first-brand.mdx]
---
Ansvisor describes how AI answers treat your brand with a few metrics: visibility, mentions, citations, position and the rates built on them. They are counted from real AI answers, not estimated, so they never carry an **Estimate** badge.

## Read your visibility score

Visibility is a score from 0 to 100, not a percentage. It blends how often AI answers mention your brand, how often they cite your site and how early they name you; **Formulas** on the **Visibility** page shows the exact formula. A rough guide, not bands the app shows:

- **Under 15**: cold start. AI engines barely know the brand on these prompts.
- **15 to 35**: emerging presence. AI sometimes mentions you, but competitors dominate.
- **35 to 60**: established. You're reliably mentioned; focus on the one or two platforms or topics still trailing.
- **Over 60**: category leader. Your job is defending your place against new entrants.

The right threshold depends on how competitive the category is: in a crowded category, 20 can already be leadership.

## Watch the change, not the number

Don't fixate on the absolute number; watch how it moves. A brand growing from 18 to 24 in a quarter is healthier than one stuck at 50.

Every change compares the selected range with the period of the same length just before it, over only the prompts answered in both.

## How changes are written

Ansvisor shows both numbers rather than a difference in points:

- **Visibility**, a score from 0 to 100: **12/100, up from 11**. Its card's (i) adds how often AI names you, such as **Named in 1 in 5 AI answers**.
- **Shares** (Share of voice, Citation rate, Named first, Citation share, Coverage): **18%, up from 11%**; in a narrow column, **was 11%**.
- **Counts** (Mentions, Citations): how many more or fewer, short on the card (**1.7K fewer**); the (i) gives the exact numbers and the percent.
- **Rank**: **#11 of 22**.
- A change under 1 either way reads **about the same**.

## A score of 0

A score of 0 doesn't mean something is broken. New, niche or B2B brands often start at 0 on most prompts. AI engines need either plenty of training data that mentions your brand or live citations from trusted sources, and the score stays at 0 only while both are missing.

## Coverage, share of voice and the other rates

The key metric cards on the **Visibility** page also show:

- **Coverage**: the share of answered prompts where you appear at least once.
- **Share of voice**: your mentions out of all mentions of tracked brands.
- **Avg. position**: where you're named in the answers that name you. Lower is better.
- **Citation rate**: the share of answers that cite your domain.
- **Named first**: of the answers that name you, the share that name you before any other brand.
- **Citation share**: of every link the answers cite, the share that points to your site. Citation rate counts answers; this counts links.
- **Net sentiment**: the positive minus the negative share of the answers that name you.

A rate based on fewer than 20 answers, or for Citation share 20 links, says **Low sample** and shows no change.

## Named first and Chosen first

Both count the answers that name you before any other tracked brand; they differ in what they divide by:

- **Named first** looks only at the answers that already name you, on every prompt: once AI names you, how often are you first?
- **Chosen first** looks at all answers to your Choose prompts (best-of and recommendation questions), so an answer that leaves you out lowers it: when people choose, how often does AI put you first?

If 25 of 100 answers name you and 20 of them name you first, Named first is 80% and, on Choose prompts, Chosen first is 20%. Find Named first among the key metric cards, and Chosen first as a tab of **You vs. rivals**, beside every rival's rate. Under 20 answers, both say **Low sample**.

## One platform at a time

The **AI model** filter on the **Visibility** page narrows every key metric card to one platform's answers. While it is set, a line above the cards says so, such as **ChatGPT only**, and the **Tracked AI answers** card says it too, so a smaller answer count isn't read as every platform's. **Show all platforms** clears the filter.

## Position and Performance

Position is where your brand is named among the brands an AI answer lists; named earlier is better. The **Performance** filter in **Tracked Prompts** groups prompts by it, over the selected range and across every platform the prompt tracks:

- **Best**: named in the first third of the brands an answer lists.
- **Good**: in the middle third.
- **Late**: in the last third.
- **Missing**: named in fewer than one in five answers, or never.

A prompt with no answers in the range, such as a new one, has no performance yet. The **Positions** column shows your average position and its change; hover it for each platform.

## Mentions and citations

A mention is each time an AI answer names your brand or your domain; one answer can add several. The **Mentions** card counts them. Mention detection ignores upper and lower case, so name the brand exactly as it's named in the wild, not by an abbreviation.

A citation is a source page that comes with an AI answer. The **Citations** card counts how often answers cited your pages, and the **Citations** tab of the **Visibility** page shows which domains and pages AI engines cite for your prompts.

## How mentions are counted

Your site's address counts as one mention, also when it is your brand's name. A brand named after its site, such as acme.com, is also counted where an answer calls it Acme in a list of sites, at the start of a list line or in a link to your site. Elsewhere it may be an everyday word, so it isn't counted. The sources Google AI Mode shows inside its answer are citations, not mentions. Competitors are counted the same way.

## Citation position

Citation position is where your site sits among the sources of an AI answer that cites it: 1 means your page is the first source shown. Each answer counts the rank of your first page; a page the answer lists twice counts once, at its first place. The figure is the average over the answers that cite your domain, so lower is better, and answers that don't cite you aren't in it.

It shows as the **Citation position** card on the **Citations** tab's **Summary** and as an optional **Citation position** column in **Tracked Prompts**, each with its change against the period before. A green arrow means your site moved up the list. Hover the card or a cell for each platform's figure.

## Prompts that skew your metrics

Prompts that include your brand name almost always score high, because the AI obviously talks about you when asked. They don't measure how AI engines discover you on their own, and they distort your averages, so keep tracked prompts free of your brand name.
