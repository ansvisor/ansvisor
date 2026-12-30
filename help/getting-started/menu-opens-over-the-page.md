---
title: Open the menu over the page
route: /dashboard
keywords: [left menu, sidebar, icons only, collapsed menu, keep menu open, pin the menu, account menu, brand menu, settings menu]
synonyms: [menu shrinks, sidebar closes, menu folds to icons, menu too narrow, sidebar keeps collapsing]
plan: all
updated: 2026-12-29
last_checked: 2026-12-29
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/layout/sidebar.tsx, web/src/components/layout/user-profile-nav-item.tsx]
---

The left menu starts open with its names; in a narrow window it starts as icons. You can keep it as icons, so the page has more room, and it stays the way you leave it. You can still open it with its labels whenever you need them, without changing how you keep it.

## Open it for a moment

Rest the pointer on the icons for a moment and the menu opens over the page with its labels. It folds back to icons when the pointer leaves it, when you press Escape or when you click the page. To keep it open, click the pin at its bottom.

## It stays open while you use its menus

The brand menu at the top and the account menu under your name at the bottom open beside the left menu. While one of them is open, the left menu stays open with its labels, even when the pointer moves into that menu or its **Language** list. After the menu closes, the left menu folds back to icons only once the pointer is off it.

## Always open in Settings

In **Settings**, the left menu lists Settings' sections, such as **Account** and **Plans & billing**. There it always stays open with their names, even if you keep the menu as icons elsewhere. It has no collapse button or pin there. When you leave Settings, the menu goes back to how you keep it.
