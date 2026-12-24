---
title: Action history and results
route: /dashboard/action-center/actions
keywords: [history, history moved, action results, result column, closed filter, scorecard, success rate, measured outcome, by play]
synonyms: [what worked, past actions, completed actions, did it work]
plan: all
updated: 2026-12-18
last_checked: 2026-12-18
owner: Cihan
app_version: 0.3.0
approved: false
sources: [docs/guides/action-center.mdx]
---
Past actions and their results are on **Actions**: the History tab is gone, and its old link opens **Actions › List** with **Status: Completed**. A result is measured after the action, not proven to be caused by it.

## Find a past action

On **Actions › List**, set **Status** to **Completed** or **Dismissed**. A **Closed** filter then picks when it closed: the past 7, 30 or 90 days, or any time. With **Completed** or **All**, the list has a **Result** column: what was measured once the action closed. Click an action to open it, with its proof and, for an Improve action, its positions.

## How a result is measured

Only a completed action is measured. Its metrics are read three times, over the week ending 7, 14 and 30 days after it closed, each against the 7 days before it was raised. Until the final reading on day 30, the result reads *so far*. Before the first reading, **Result** says **Not measured**.

An action that names its prompts or pages is measured on them, with the brand-wide figures beside. An action about a topic is measured on that topic's prompts. Its prompts' change is also shown net of the brand's prompts it didn't touch, so a change that hit every prompt, such as an engine's update, is told apart from its own. A Site Audit fix is judged by its pages audited again since it closed.

## What a result means

- **Improved**, **Mixed**, **No meaningful change** or **Declined**: judged by the action's main metric, the first one it names. **Mixed** means another metric it names moved the other way.
- **Not measured**: not read yet, or the action was dismissed.
- **Not measurable**: it has no metric to read, or its main metric is mentions or citations and tracking missed more than two nights in one of its weeks.

## Actions sent from Improve

An action sent from a prompt's Improve tab reports on how many platforms its position improved. It is read again daily while the action is open, and for 30 days after it is completed.

## Results by kind

**Actions › Summary** ends with **Results by kind**: what each kind of action did at this brand over the past 90 days. It shows how many were completed, their results so far, the **Success rate** (the share of results that improved, shown once a kind has three), the median change in each action's main metric, and how many were dismissed, with the reason given most often. It counts this brand's own actions only.

## Results by kind, by play

When an action asks for new content, the page its prompts pick is its play, such as a comparison page or a how-to guide. In **Results by kind**, switch from **By kind** to **By play** to see what each play did at this brand, whichever kind of action it was for. Only actions opened with a play count there. A play's results also weigh on the priority of new actions opened with it, once one of them has a result.

## When a problem comes back

When an action is closed, its condition can open a new action after a two-week rest if it is still firing. The old one stays on **Actions › List**, Status: Completed, as the record of that round of work.
