---
title: Daily Pulse email digest
route: /dashboard/settings/notifications
keywords: [rivals this week, who passed you, leaderboard rank in the pulse, daily pulse, digest, notifications, email summary, highlights, warnings, lost this week, lost spots, weekly pulse]
synonyms: [daily email, weekly email, brand digest, visibility alerts, stop the emails]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/daily-pulse.mdx]
---
The Daily Pulse is a short digest for each brand that goes out after its scheduled tracking run. It shows the headline numbers for the period, then lists what went well (highlights) and what needs attention (warnings). It comes by email on Ansvisor Cloud, and can also go to your webhook and to the brand's Slack channel (set in **Settings › Integrations**), on cloud and self-hosted alike.

## Choose how often it comes

Open **Settings › Notifications**. Under **Your e-mails**, **Daily Pulse** is in the **Brand Visibility** group: pick how often it comes to you, for all your brands or one brand apart, and press **Save changes**. Each teammate picks their own. The **Manage notification settings** link at the bottom of every pulse email opens this page.

- **Daily**: after every scheduled daily tracking run.
- **Weekly**: on Monday (UTC), the last 7 days' visibility score and its change, in your Monday summary with all your brands.
- **Only when notable** (the default): your first pulse always goes out, so you see your starting point. After that it is like Daily, but skipped when there are no highlights and no warnings.
- **Off**: you get no pulse email.

## Choose who else gets it

On agency plans and self-hosted installs, Admins can add people outside the workspace, such as a client, under **Send to people outside the workspace**: each brand has a list of addresses, separated by commas, and how often its pulse comes. Each address is checked when you save; invalid ones are listed under the field. Up to 50 addresses are stored. Since 25 December 2026, a teammate who hasn't saved their own choices gets no pulse: each turns it on in **Settings › Notifications**. The list reaches only people outside the workspace. The brand's frequency there also sets its webhook and Slack post; **Off** stops both.

## AI Traffic weekly digest

The **AI Traffic weekly digest** comes every Monday: last week's AI visits and their change, in your Monday summary with all your brands. Pick **Every Monday** or **Off** for it under **Your e-mails**, in the **AI Traffic** group. For people outside the workspace, an Admin ticks or unticks it under the brand; it isn't sent to them while the brand's Daily Pulse is **Off**.

## When it is sent

A pulse follows a brand's scheduled daily tracking run; manual runs and single-prompt refreshes never trigger one. It waits up to 90 minutes for late answers, so its numbers match the dashboard. Nobody gets a pulse whose frequency is **Off**, or **Weekly** when it isn't Monday. No pulse is sent when the brand already had one that day; when there are no tracking results in the window; when the frequency is **Only when notable**, it isn't the brand's first pulse and nothing is notable; or, on the cloud, when the workspace isn't on a paid subscription: no pulse comes during a free trial.

## What's in a pulse

The KPIs are the **Visibility score** (out of 100, not a percentage), the **7-day average** score with where it came from, such as **up from 41.8 the 7 days before** (a change under 1 reads **about the same**), **Mentions** and **Citations**, **Positive sentiment**, and **Prompts with a mention**, such as "135 of 227": 227 is the number of prompts with answers in the period. For Daily and Only when notable, the period is the latest completed tracking run, at most 24 hours, compared with the run before it. For Weekly, it is the last 7 days compared with the 7 days before. Lines that cover another period name it. The email subject carries the visibility score and the 7-day average; on Weekly, it says Weekly Pulse.

## Highlights

- **First citation**: a URL from a prompt's Target URLs list was cited by an AI engine for the first time. Up to 5 are listed.
- **Prompt gain**: a prompt's visibility score rose by 5 or more in the last 7 days versus the 7 days before. The top 3 are listed.
- **Competitor overtaken**: in the 7 days before, a competitor's score was at or above yours; in the last 7 days yours is higher.
- **New engine**: your brand was mentioned or cited on an AI platform for the first time ever.

## Warnings

- **Sharp drop**: your visibility score fell week over week by at least 3 and at least 30% of last week's score, for brands with 10 or more tracked prompts.
- **Competitor surge**: a competitor's score rose by 15 or more week over week.
- **Competitor crossed**: a competitor at or below your score last week is above it this week.
- **Lost citations**: a prompt whose keywords have Google searches was cited on at least 60% of its result days in the last 14 days, then not at all on its 3 most recent.

A smaller fall shows as **Visibility slipping**, in the email and the webhook alike.

## Rivals this week, on Weekly

A **Weekly** pulse, by email or in Slack, opens with **Rivals this week**: your place on the leaderboard by 7-day visibility score against the week before (#3 of 6, #4 the week before), who passed you and whom you passed, and the competitor to pass next with its lead in points. At #1, it names the one behind you.

**Recover ground lost to …** opens the action to win the place back, or the competitor when there's no action yet. Without a pass against you, **See the head-to-head** opens the competitor. In a weekly pulse, **Competitor overtaken** and **Competitor crossed** are listed here instead of under Highlights and Warnings.

## Lost this week, on Weekly

A **Weekly** pulse, by email or in Slack, also has **Lost this week**, when you lost any spots. A spot is a prompt on one AI engine that named you in the 7 days before and, in the last 7 days, doesn't or names you 2 or more places lower.

It says how many spots you lost and on how many prompts, which competitor took the most, and how many of the week before's lost spots are back. The first three are listed, each with its prompt, engine, your place before and now and who took your place. **See what you lost** opens the Lost prompts page of **Visibility**.

The same count comes in your Monday summary, under the brand's visibility. Daily and Only when notable pulses don't have it, and the webhook doesn't carry it.

## Repeats and collection problems

The same warning about the same subject, such as a surge by the same competitor, isn't repeated within 7 days. Highlights have no such pause. If an AI platform's result volume collapses on Ansvisor's side, the pulse treats it as a collection problem rather than a real change: **Sharp drop**, **Visibility slipping** and **Lost citations** are held back, and the email notes which platforms were affected.

## Send it to a webhook

Every pulse also goes to the brand's active webhook, if it is subscribed to the Daily Pulse event: under **Content**, open **Webhook Settings** and tick **Daily Pulse created**. On self-hosted installs, this is the only way the pulse is delivered. The webhook carries the same KPIs, highlights and warnings as the email. The brand's frequency under **Daily Pulse on Slack and webhooks** (**Send to people outside the workspace** on agency plans) applies to it too; the recipient list and people's own choices don't.
