---
title: Compare your AI visibility with competitors
route: /dashboard/competitors
keywords: [competitors, head-to-head, competitor comparison, gaps, strengths, where they win, where you win, you trail by, you lead by, platform breakdown, prompt-by-prompt, competitor types, next goal, road to #1, rank, sentiment, competitor sentiment, positive, neutral, negative]
synonyms: [benchmark competitors, how do we compare, competitor visibility, us versus them, competitor score, filter competitors, group competitors, how do I climb, pass a competitor, beat competitors]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/competitors.mdx, docs/concepts/visibility-scoring.mdx]
---
The **Competitors** page, under **Analytics & Data** in the sidebar, right after **Prompts**, compares the AI visibility of the competitors you track with yours, across your tracked prompts and AI platforms. You can also open it with **Head-to-Head** on the **Leaderboard** card of **Visibility**, or by clicking a competitor's name there. **Tracked Competitors** lists them with their visibility; select one to see it head-to-head with your brand.

## Your next goal

Above **Tracked Competitors**, **Your next goal** names the competitor ranked right above you, such as **Pass Acme for #5**, both scores, how much to close (**Close 3.4 to pass them**) and a bar of your score against theirs. At **#1** it says **Stay #1 and show up in more prompts**, how far behind your nearest follower is, and **Discover new prompts** opens **Prompts › Suggestions**; on the same score as a competitor, that you're level. With fewer than 10 prompts naming you, it says you're not ranked yet.

**Fastest way up** shows the AI platform where their share of your prompts leads yours most, and up to three topics where they score higher, each from 10 runs or more. **Build my plan to pass them** opens Chat beside the page with the request in its box, ready to send. **Compare head-to-head** opens your comparison with them below.

## Road to #1

**Road to #1** lists you, then each brand ranked above you, the nearest first, with how much more it scores, such as **+3.4**. Those within 4 stand out and the farther ones are muted; with two or more within 4, a line says how many places are within reach. On a narrow screen the row scrolls sideways.

When a competitor was ahead of you in the period of the same length just before and is behind you now, a line names it: **This month**, **You passed Surfer.** It needs that earlier period, so it doesn't show with **All**.

The goal and the road follow the **Date Range** and rank every competitor, whatever the type filter shows.

## A paused brand, or no new run

When the brand is paused, or its last run finished more than 36 hours ago, **Your next goal** and **Road to #1** wait, with a line saying they come back once tracking resumes or with the next run. The cards keep their scores, without changes, and the date range's **24h** reads **Last data:** and the day the scores are from.

## The same goal as on Visibility

Your next goal names the period it's set over, such as **Your next goal · last 24 hours**. Change the **Date Range** and the goal changes with it.

Visibility's Overview sets its goal the same way, so over the same date range both pages show the same goal. The range carries between them: **Head-to-Head** on Visibility's **Leaderboard** opens this page on Visibility's range, and **Open this period on Visibility**, beside the date range here, opens the Overview on this one, a custom range with its days. Visibility can also filter by topic, region or AI model; its goal then says **with your filters** and can differ from the one here, which has no filters.

## Tracked Competitors

The **Tracked Competitors** card lists every competitor with its logo (its site's icon or initials), its domain and:

- its AI Visibility Score from 0 to 100, the same score as on the Visibility page's leaderboard: how often answers name it, cite its site, and how early it's named. Hover it for its answers, citations and position factor.
- the prompts it's visible in, out of the prompts with answers in the window, such as 12/40 prompts.

- its sentiment bar (see **Sentiment**).

Grey placeholders show while scores load. **No data** means no answer in the window measured that competitor yet.

The **Date Range** under the title (Visibility's: **24h**, the latest run, by default) sets the window for these scores; the line under the list says which days they cover, such as "Scores cover the last 7 days." The card's **Export CSV** icon downloads every brand's scores, visible prompts, mentions and citations.

## Sentiment

Under each card's domain, a short bar shows how the AI answers that name the brand talk about it: green for positive, grey for neutral and red for negative, with each share, such as 58% 34% 8%. Your own card shows yours. The key, **Sentiment** with **Positive**, **Neutral** and **Negative**, sits under the list's title; point at its (i) for how it's read. Point at a bar for the number of answers behind it.

Each answer's sentiment is read for your brand and every tracked competitor it names, in one analysis. The bars cover the **Date Range**'s days. Answers from before 24 December 2026 have no competitor sentiment, so a competitor's bar appears once new answers name it. When sentiment is turned off for your brand, the page shows no bars.

## Order and rank

The cards run from the highest score to the lowest, each with its rank, such as **#2**. Your brand sits among them in its place as **You**, with its logo (the one in the sidebar's brand menu), its primary domain and a thicker border. Beside the domain, its score's change against the period of the same length before, such as **+0.1 this month**. One named in fewer than 10 prompts in the window shows **Low sample** and no rank, after the ranked ones.

With more than 12 competitors, the first 12 show: **Show 7 more**, with the number left, opens the rest, and **Show fewer** folds them again. Each type's group folds the same way. Your brand's card always shows, even ranked lower, and so does the competitor open in the comparison.

## Filter and group by type

Once one of your competitors has a type, each card shows it under the domain, and two controls sit above the list:

- the type menu, **All types** at first, shows only the competitors of one type, or those with **No type**;
- **Group by type** lists them under a heading per type, with how many each has, the ones without a type last.

They only change which cards show and in what order: scores, the date range and the head-to-head stay as they are. **Export CSV** has a type column. Setting a type is in **Add competitors to track**.

## Open a head-to-head comparison

Click a competitor's card, or press Enter on it, and the page scrolls to **Your brand vs competitor**, with both names filled in, to compare it with yours. The selected card has a dark border. Click it again to close the comparison. The selected competitor is kept in the page's address, so a refresh or a shared link opens the same one.

The comparison reads the same **Date Range** as the cards: its scores, both win lists, **Prompt-by-Prompt** and the runs you open cover those days, and change with it. Its scores are the same AI Visibility Score as the cards, from 0 to 100 and not a percentage, for your brand and for the competitor alike over your answers: for the whole comparison, each platform, each prompt and each answer.

When there's nothing to compare yet, it says **No comparison data**: run tracking for your prompts first.

## Scores and Platform Breakdown

At the top of the comparison, **Your Visibility score** and **Their Visibility score** show each side's score out of 100 over the date range, the same numbers as the two cards, and **You lead by**, **You trail by** or **Level** gives how much one scores more than the other.

**Platform Breakdown** shows your score and the competitor's on each AI platform, with the difference. A competitor can lead on one platform and trail on another, so aim your work at the platforms where it's ahead. It lists the platforms your plan tracks, with **No answers in this period** for one without answers yet. Bing AI Mode is listed under its own name. Platforms outside your plan, such as Claude on Growth, aren't shown; a line under the card names them.

## Where they win and where you win

- **Where Acme wins**, named after the competitor, lists up to 10 prompt and platform combinations where the competitor scores higher, grouped by prompt, the widest gap first.
- **Where you win** lists up to 10 where you score higher, your biggest lead first.

A prompt with several platforms opens to show each one.

Each gap has two next steps. **Create action** opens Chat beside the page with a request to send the gap to the Action Center; Chat writes its tasks, checks for an action that already covers it and asks before creating it. **Ask Ansvisor** asks why the competitor is ahead there and what to change first. Both wait in Chat's box for you to send.

## Prompt-by-Prompt Comparison

**Prompt-by-Prompt Comparison** lists every prompt with **You**, **Them** and **Diff**, the most recently run first, and how many platforms and runs it has.

Click a prompt to see each platform once, with its scores, and its locations under it, each with its runs. A location answered by two models names the model. A score from fewer than 10 runs is marked **Low sample**: one answer can move it a lot. Click a location with more than one run to see its **Previous runs**, with the date, both scores, the difference and the sentiment. The eye icon opens an AI answer.

**Export CSV** beside the comparison's title downloads it per prompt and platform: the model, region, runs, both scores, the difference and the latest run.


## Find a prompt in the comparison

Above the list, **Search prompts** keeps the prompts with every word you type. Sort them **Most recent first** or **Widest gap first**, and pick a **Category** when your prompts have them. The list shows 20 prompts at a time; **Show more** adds the next ones. When two prompts differ only in letter case, a line says so: pause the extra copy on **Prompts** so their answers count once.
## The competitor's pages over time

Below the comparison, a card shows why the competitor may be rising. Its chart shows the answers that mentioned the competitor, and your brand, each week for the last twelve weeks. A marker sits on each week something happened to its pages; the events are listed newest first:

- **First cited in your tracked answers**: the first day an AI answer to one of your prompts cited one of its pages. When a competitor is added, Ansvisor reads back 90 days of your answers once, so the first date is the first within that window.
- **Changed**: once a week, Ansvisor reads again the 10 competitor pages your answers cited most over the last two weeks. When a page's words changed by more than a date or a price moving, it says so, with the Site Audit checks it gained or lost, such as an FAQ or a table.

## How the pages are read

The card needs the competitor's domain to find its pages. Pages are read for free from their public address, within a few reads a day, never from a site whose robots.txt keeps crawlers out. The brand's daily page reads are shared with the Action Center's tasks, which go first.

Only what Site Audit's checks found and a summary of the page's words are kept, never its text. Nothing is compared with another brand's answers.

## Close a visibility gap

1. On **Where Acme wins**, find the prompts where the competitor leads most.
2. Open the AI answer with the eye icon: what is the competitor named or cited for? The pages-over-time card shows whether its pages changed, and **Competitor Gaps** on Visibility's **Citations** tab lists the sources AI cites with the competitor and not with you.
3. Create content for that prompt in **Content**.
4. Publish it, earn placements on those sources, and watch the prompt in the comparison as new answers are tracked.

## Which prompts a count is out of

Point at a card's prompt count, such as 12/40 prompts, to see which prompts it's out of: "40 prompts with answers in the last 30 days". It counts the prompts that got an AI answer in the date range, so it changes with the range. A report counts its own period, and Today counts the prompts you track now, active ones only, so their numbers can differ from this one.
