---
title: Add prompts to track
route: /dashboard/prompts/tracked
keywords: [add prompt, bulk import, paste prompts, track prompts, new prompt, generate by topic, track now]
synonyms: [add a question, add queries, track a search]
plan: all
updated: 2026-12-01
last_checked: 2026-12-01
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx]
---
A prompt is a question Ansvisor asks the AI engines for your brand every day, such as "best project management tool for agencies". Its answers show where your brand is named and cited. You can add prompts one at a time, many at once, or from suggestions. Admins and managers can add prompts.

## Add a topic first

Prompts are grouped under topics, so a brand needs at least one topic before it can have prompts. Without one, **Add prompt**, **Bulk import**, **Track** and suggestions say **Add a topic first**. Admins and managers get an **Add a topic** button that opens **Prompts › Topics** with **Add Topic**. Other roles are asked to have an admin or a manager add one.

## Add one prompt

On **Prompts › Tracked Prompts**, click **Add prompt**. On the **Single** tab, type the question and pick its topic, platforms and AI models. **Add to list** queues several, and **Save & close** or **Save & add more** saves them. After **Save & add more**, the cursor is back in the question box and the topic stays as picked, ready for the next one. It is tracked in the brand's location; add more later with **Track in more locations**.

## Add many at once

In the same dialog, open the **Bulk import** tab. Upload a one-column Excel or CSV file of prompts, or paste them in the **Paste prompts** box, one per line; either takes up to 1,000. A preview marks each row **Valid**, **Duplicate** or **Error**, and the valid rows are imported; past your plan's limit, the rest are saved as **Waiting · plan full**. They get the platforms and models picked in the dialog, the **Topic** picked for the batch (**No topic** unless you pick one) and the brand's location. Change a prompt's topic later from its **Edit**, and add locations with **Track in more locations**.

## Add from suggestions

Switch the list to **Suggestions**, beside the date range. Add one suggestion with its **+** button, or every listed one with **Add All**. Click the pencil beside a suggestion to edit its words first.

To get prompts for chosen topics, click **By topic**, pick topics, and Ansvisor writes 5 prompts for each. Review and edit them at the top of the list, then click **Add selected**.

## When the first results come

A prompt has no results until it is first asked. **Add prompt**, **Bulk import** and **Add selected** start right away when they can, and every Visibility tab counts the answers within a minute of their arrival. A prompt added from suggestions, or one whose analysis couldn't start, gets its first results with the next daily run. Until then, for its first two days, its row says **Within 24h**. To ask sooner, admins and managers click **Track now** on **Tracked Prompts**.

## What counts on your plan

Every prompt counts on your plan's prompt limit, once in each location it is tracked in. Paused prompts don't count. If adding would pass the limit, Ansvisor tracks the prompts that fit and saves the rest as **Waiting · plan full**: kept, but not tracked and not counted. A waiting prompt never starts by itself; in **Tracked Prompts**, admins and managers can **Make room** to swap one in. On Growth, **Add more tracking** opens your plan's add-ons in **Settings › Billing**.
