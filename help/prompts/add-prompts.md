---
title: Add prompts to track
route: /dashboard/prompts/tracked
keywords: [track now, just add, another tool, switch tools, import from another tool, match columns, bring competitors, countries in a file, prompt library, from the library, industry prompts, ready-made prompts, pick platforms, which platforms, every add asks, platform window, track on, bulk import platforms, drop a platform, add prompt, bulk import, csv import, paste prompts, prompt tags, track prompts, new prompt, generate by topic, track now]
synonyms: [add a question, add queries, track a search]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.4.0
approved: true
sources: [docs/guides/prompts.mdx]
---
A prompt is a question Ansvisor asks the AI engines for your brand every day, such as "best project management tool for agencies". Its answers show where your brand is named and cited. You can add prompts one at a time, many at once, from the prompt library, or from suggestions. Admins and managers can add prompts.

## Add a topic first

Prompts are grouped under topics, so a brand needs at least one topic before it can have prompts. Without one, **Add prompt**, **Bulk import**, **Track** and suggestions say **Add a topic first**. Admins and managers get an **Add a topic** button that opens **Prompts › Topics** with **Add Topic**. Other roles are asked to have an admin or a manager add one.

## Add one prompt

On **Prompts › Tracked Prompts**, click **Add prompt**. On the **Single** tab, type the question and pick its topic, platforms and AI models. If it looks similar to a tracked or queued prompt, Ansvisor warns you with **Skip** or **Add anyway**. **Add to list** queues several; the topic stays as picked for the next one. Then **Track now** adds them and asks the AI engines right away, and **Just add** leaves the first answers to the next daily run. It is tracked in the brand's location; add more later with **Track in more locations**.

## Add many at once

In the same dialog, open **Bulk import**. Upload an Excel or CSV file with a **Prompt** column, or paste prompts one per line; either takes up to 10,000. Optional **Topic** and **Tags** columns go with each row (separate tags with commas); **Download template** includes all three. A preview marks each row **New**, **Duplicate**, **Over the limit** or **Can't bring**; click a status to see only its rows. Likely near-duplicates show **Looks like** with **Skip** or **Add anyway** without blocking import; **Skip all similar** skips them all, also those past the preview's first 500 rows. A summary then counts what was added, waits or was skipped. If an import stops partway, earlier prompts stay saved: import the file again for the rest. Past your plan's limit, prompts save as **Waiting · plan full**. Rows use your brand location; rows without a topic take the batch's **Topic**.

## Bring prompts from another tool

In **Bulk import**, pick your tool under **Coming from another tool?**, or **Another tool**, then upload the CSV or Excel file you exported there. Ansvisor reads prompts, topics, tags, countries and competitors. Files it knows are matched for you; for any other, pick what each column holds under **Match the columns**.

A prompt listed for several countries becomes one, tracked in each, and each country counts on your plan. Rows without a country use your brand's location. Competitors in the file come ticked: untick any you don't want. Platforms come from **Track on**, not the file.

Past scores aren't brought. Each tool counts differently, so mixing them would show a change that never happened. To bring a separate file of competitors, click **Upload another** at the end.

## Add from the library

In the same dialog, open **From the library** for ready-made prompts by industry, such as SaaS, travel or fintech. Pick an **Industry** to preview its prompts, each marked Learn, Compare or Choose; the stage buttons show one stage at a time. Your brand's name is filled in. Type a **Category**, what you sell in a few words, to fill the prompts that name one: until then they say **Needs a category**. Prompts you already track say **Already tracked** and can't be picked.

Tick the prompts that fit, or the box at the top for every prompt shown. **Topic** keeps the library's topics, adding any your brand lacks, or puts every prompt under one of yours. Drop platforms under **Track on**, then click **Track now** or **Just add**. Past your plan's limit, prompts save as **Waiting · plan full**. Anyone can add an industry to the library on GitHub.

## Pick the platforms before importing

Above the buttons, **Track on** shows every platform your plan includes, each picked, as a chip. Click a chip's **×** to drop it, or its **+** to bring it back. The prompts are tracked only on the platforms left, and nothing is imported until you click **Track now** or **Just add**.

## Add from suggestions

Switch the list to **Suggestions**, beside **Tracked**. Add one suggestion with its **+** button, or every listed one with **Track All**. Click the pencil beside a suggestion to edit its words first.

To get prompts for chosen topics, open **Find New Prompts** and click **Topics**, pick topics, and Ansvisor writes 5 prompts for each. Review and edit them at the top of the list, then click **Add selected**.

## You pick the platforms every time

Before any new prompt is tracked, Ansvisor asks which platforms. This covers a suggestion's **+**, **Track All**, **Track** on Opportunities, a Playbook step, Today's cards, a topic's prompt ideas, People Also Ask, a fan-out query, a site audit and a page's prompts on Traffic. A window lists every platform your plan includes, all picked, each a chip. Click a chip's **×** to drop it, or its **+** to bring it back. Nothing is tracked until you click **Track**; **Cancel** adds nothing.

In Chat, the assistant says which platforms it will use, every one your plan includes unless you drop some, before you approve the add.

## When the first results come

A prompt has no results until it is first asked. In **Add prompt**, **Bulk import**, the library and **Track All** you choose: **Track now** asks the AI engines right away, within your plan's runs a day, and **Just add** waits for the next daily run. A suggestion added with its own **+** waits for that run too, as does a prompt whose run couldn't start. Until then, for its first two days, its row says **Within 24h**. To ask sooner, admins and managers click **Track now** on **Tracked Prompts**.

## What counts on your plan

Every prompt counts on your plan's prompt limit, once in each location it is tracked in. Paused prompts don't count. If adding would pass the limit, Ansvisor tracks the prompts that fit and saves the rest as **Waiting · plan full**: kept, but not tracked and not counted. A waiting prompt never starts by itself; in **Tracked Prompts**, admins and managers can **Make room** to swap one in. On Growth, **Add more tracking** opens your plan's add-ons in **Settings › Billing**.
