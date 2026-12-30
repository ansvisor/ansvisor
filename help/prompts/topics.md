---
title: Topics tab for prompts grouped by theme
route: /dashboard/prompts/topics
keywords: [trash, restore a topic, topics, topic, add topic, go to suggestions, from ai searches, delete topic, rename topic, manage topics, export topics, topic suggestions, topic leaderboard, topic visibility, top competitor, catalog topics, search console topics, google analytics topics]
synonyms: [themes, prompt groups, clusters, categories]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/topics.mdx, docs/guides/prompts.mdx, docs/guides/add-your-first-brand.mdx, server/src/routes/topics.js, server/src/lib/topic-ideas.js]
---
**Topics** is a tab of the **Prompts** page, after **Tracked** and **Suggestions**; the number beside it is how many topics your brand has. It groups your tracked prompts by theme, so you can see how your brand does in AI answers at a higher level than single prompts.

The **Topics** tab of a brand in **Brands** opens this tab too, with that brand picked, as its **Prompts** tab opens **Tracked Prompts**. You add, rename and delete topics right here, in **Manage topics** (see below).

The tab uses the page's date range (24h, 7d, 30d, 90d or custom), at the top of the leaderboard beside its views, and opens on the last 24 hours. It sets the cards at the top too. It has no Location selector, because topics aren't split by location.

## The cards at the top

Four cards sum up your topics:

- **Tracked topics**: how many topics you have, and how many prompts have no topic yet.
- **Best performer**: the topic with the highest Visibility score.
- **Biggest gap**: the topic with the lowest score, among those above 0.
- **Top mover**: the topic whose score rose most; when every topic fell, the one that fell least.

## The Topic leaderboard

The **Topic leaderboard** has a row per topic:

- the topic's name and how many prompts it has;
- **Visibility**: the 0 to 100 score over the topic's answers, the same score as on the **Visibility** page;
- **SoV**, **Mentions** and **Citations**;
- **Trend**: a small line and how much the score moved against the window of the same length just before;
- **Top competitor**: the competitor with the largest share of voice in the topic;
- **Last run**.

Click **Prompts**, **Visibility**, **SoV**, **Mentions**, **Citations** or **Last run** to sort by it; the table opens sorted by Visibility. Click a topic to open its page.

## The buttons beside the tabs

At the right of the tabs:

- **Export CSV**, the download icon, downloads the leaderboard as a CSV file. With no topics yet it's off, and its label says why.
- **Manage topics**, the sliders icon, opens a panel on the side of this tab to add, rename and delete topics.
- **Add Topic** opens the same panel, ready to type a new topic's name. Only admins and managers see it.

The two icons show their names when you point at them or move to them with the keyboard.

## A topic's page

A topic's page shows all of its results, not only the date range picked on the Topics tab:

- **Visibility**, **Brand mentions**, **Citations** and **Positive sentiment** for the topic;
- **Visibility trend**: your daily visibility on the topic against the competitor average;
- **Share of voice by platform**: you against competitors on each answer engine;
- **Competitor comparison**: the top six brands on this topic, ranked by their score, with yours marked **YOU**;
- **Prompt performance**: the topic's **Top performers** and the prompts under **Needs improvement**, from its last 50 runs.

**View all prompt results for this topic** opens **Visibility** filtered to the topic.

## Topic Suggestions

The **Topic Suggestions** card starts folded and remembers whether you left it open. Folded with ideas waiting, it names them, the strongest first: for example **4 new topic ideas · School uniforms, Kids swimwear, +2**. Admins and managers also see **Go to suggestions**, which opens **New topics** on the **Suggestions** tab: there one click writes an idea's prompts and adds the topic with them.

Open the card for the ideas in two columns: six show, and **N more suggestions** shows the rest. Topics you already track and ideas you dismissed don't come back.

Admins and managers use the refresh icon for new ideas, **+** to add an idea as a topic, or **×** to dismiss it. A topic added with **+** starts empty: assign prompts to it to track it.

## What topic ideas look like

A new brand gets its first ideas by itself once its first AI answers are in. After that, each refresh writes up to 10 ideas. Each is a short category of one to three words, such as **Running shoes** or **Email marketing**, never a question: the questions about it become its prompts. On an online shop, at least a third are the product categories it sells. Close variants of your topics, such as **Kids apparel** beside **Kids clothing**, don't come back either.

Ideas from your own data come first, each with a badge and a line saying why: your catalog's, Search Console's and GA4's, then those from AI searches. AI research fills the rest of the 10.

## Ideas from your own data

- **Product catalog**: on an online shop with a product catalog, a category with at least three products in stock that none of your topics covers yet, with how many are in stock. Adding one creates a topic named after the category, which links it to that category.
- **Search Console**: with Search Console connected in **Settings › Integrations**, searches that showed your site on Google at least 30 times in the last 28 days and that none of your topics or prompts covers. Up to three topics, each naming its strongest search and how often it showed your site.
- **Google Analytics (GA4)**: with Google Analytics connected, pages of your site with at least 10 visits in the last 28 days whose subject none of your topics or prompts covers. Up to two topics, each naming its busiest page and its visits.

## Ideas from AI searches

Ideas can also come from the searches AI engines made while answering your prompts: a search made in at least two answers over the last 30 days, whose theme no topic covers. They come after your own data's, marked **From AI searches**, with the search and how many times AI made it.

## New area to track

On the Action Center's **Today** tab, admins and managers may also see **Open a new area** in a brand's first two weeks, then **New area to track**: a topic worth adding, with why and **Suggest 5 prompts**.

## Add and rename topics

Only admins and managers can change topics; other roles can open **Manage topics** to view them.

- **Add Topic**, or the field at the top of **Manage topics**: type a name, then press Enter or click **Add**. The new topic starts empty.
- To rename a topic, click the pencil beside it in **Manage topics**, type the new name, then press Enter or click away. Esc keeps the old name. Its prompts stay attached.

The leaderboard, the cards and the count beside the tab update after each change.

Keep topic names short (two to four words) and intent-driven: "Pricing" works better than a long descriptive phrase.

## Delete a topic

Admins and managers open the **…** menu at the end of a topic's row and choose **Delete topic**, or click the trash icon beside the topic in **Manage topics**. The dialog says how many prompts are in the topic.

The prompts aren't deleted: they keep their tracking and results, and move to prompts without a topic. After you confirm, **Undo** puts the topic back for 10 seconds. Only **Undo** stops the delete: leaving the tab or the page, or closing or reloading it, in that time still deletes the topic. After that, **Settings › Trash** keeps it for 30 days: **Restore** gives it back the prompts that still have no topic.

## Use topics for planning

- **Editorial planning**: pick the topic with the lowest score and the weakest competitor lead; it's a good candidate for your next content sprint.
- **Reporting**: topic-level stories, such as which themes you own and which you're losing, are easier to share than prompt-level metrics.
- **Spotting drift**: a topic that drops while others stay flat usually signals one competitor's surge or content that has aged.
