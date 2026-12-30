---
title: Bring back deleted prompts, topics and content from Trash
route: /dashboard/settings/trash
keywords: [trash, recycle bin, restore, undelete, undo delete, deleted prompt, deleted topic, deleted content, deleted draft, delete for good, delete now, days left, 30 days]
synonyms: [bin, recover, get back a prompt, i deleted by mistake, bring back]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/components/settings/trash-section.tsx, web/src/lib/actions/trash.ts, web/src/lib/trash.ts, supabase/migrations/00797_trash.sql, server/src/lib/trash.js]
---
**Settings › Trash** keeps the prompts, topics and content you delete for 30 days. Then they are deleted for good. Admins and managers see it, for the brands they can open.

## What Trash shows

Each row has what was deleted, its brand, who deleted it and when, and the days left. Under 7 days the number turns amber. The tabs show only prompts, topics or content; you can also pick a brand or search.

What is in Trash shows nowhere else: not in lists, counts, scores, exports, the API, MCP or Chat. A deleted prompt stops being tracked right away and doesn't count toward your plan.

## Restore

**Restore** on a row brings it back. Tick several rows to restore them together. Right after a delete, **Undo** in the message does the same.

- **A prompt** comes back with its answers, scores, tags and topic. The days it spent in Trash stay empty, as it wasn't asked. If its topic was deleted, before or after it, it comes back without one, and the message says so.
- **A topic** takes back its prompts that still have no topic. If you made a topic with the same name meanwhile, they go under that one.
- **Content** comes back with its versions and suggestions. Its share link works again.

If your plan has no room, a prompt comes back waiting for a spot. It is tracked once there is room. Countries, runs a day and weekly tracking count as they do on your plan.

## When it can't be deleted or restored

- **Your role**: some custom roles may delete content but not write it. They can't restore it; an admin can.
- **A very long history**: moving a prompt with a very long history can take too long. Then nothing changes and the message says so. Pause the prompt to stop tracking it, or try again later. A restore that takes too long leaves the item in Trash.

## Delete now

**Delete now**, the trash icon on a row, deletes it for good after you confirm. This can't be undone.

Deleting a brand or your account also deletes what is in its Trash.
