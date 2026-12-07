---
title: Make a side panel wider
route: /dashboard/prompts/tracked
keywords: [panel size, wide, full screen, compact, see positions, action panel, opportunity panel, bigger panel]
synonyms: [widen the panel, expand the drawer, make it full screen, panel too narrow, see more in the panel]
plan: all
updated: 2026-12-07
last_checked: 2026-12-07
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/ui/panel-size.tsx, web/src/lib/sheet-size.ts]
---
Some panels open on the right side of the page: **See positions** on Tracked Prompts, an action on Actions, and an opportunity on Content. At the top right of each, next to the close button, three buttons set its size, as in the Chat panel:

- **Compact** is the panel's usual width.
- **Wide** makes it wider, with room left beside it.
- **Full screen** fills the page beside the menu; an opportunity's panel covers the whole window, menu included. Click it again to go back to the size you had before.

## Nothing is lost at any size

Only the width changes. Every field, tab and button stays where it was, so you can assign an action, change its status or open a draft at any size.

## Your size is remembered

Each panel remembers its own size in this browser. On a small screen the panel is already full width, so the buttons don't show.

## Dates under the days in See positions

In **See positions**, a period of up to a month shows one block per day. When the panel is **Wide** or **Full screen**, the blocks stretch into one row with the dates written under them, so you can see on which day a platform stopped mentioning you without hovering over each block. Longer periods keep the small blocks; hover a block for its day.

## Tasks beside an action in Full screen

When an action is open in **Full screen**, its task list sits on the right, next to **Overview**, **Affected**, **Signals** and **History**, so you can tick a task while you read why it matters. Everything a task offers stays there: status, details, Send, Check now and Add task. At **Compact** and **Wide**, tasks keep their own **Tasks** tab.

## An opportunity's buttons stay in view

When you open an opportunity from the Content list, its buttons (**Send to Action Center**, **Build brief**, **Send to Editor**, **Write this**, **Export** and **⋯**) stay at the top of the panel while you scroll through its basket, score and brief. You can start the work the moment you have read enough, at any panel size.
