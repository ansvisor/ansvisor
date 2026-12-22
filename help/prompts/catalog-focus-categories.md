---
title: Focus categories for catalog suggestions
route: /dashboard/prompts/suggestions
keywords: [focus categories, catalog suggestions, choose categories, product categories, large catalog, category rotation, best-selling categories, shopping suggestions]
synonyms: [pick categories for suggestions, prioritise categories, which categories get prompts, suggestions for all categories, marketplace categories, more categories]
plan: all
updated: 2026-12-16
last_checked: 2026-12-16
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/src/app/[locale]/(dashboard)/dashboard/prompts/_catalog-focus.tsx, server/src/lib/catalog/suggestion-focus.js]
---
For an online shop with a product catalog, the **Suggestions from your catalog** strip on the **Suggestions** tab says which categories your shopping suggestions come from. Your focus categories come first. The other categories take turns, refresh after refresh, so every category gets suggestions over time, even in a catalog of thousands of categories.

## What the strip shows

- **Focus**: the categories you put first. With none, every category takes its turn.
- **Next in turn**: the categories the next refresh takes after your focus categories.
- The round: how many categories have had their turn so far. After the last one, a new round starts.

Each shopping suggestion from a category is marked **Focus** or **In turn**, beside the category's name.

## Choose focus categories

Admins and managers click **Choose focus categories**. Search the list, or scroll it with **Show more**. Each category shows its products, its price range and the units sold in the last 30 days. Tick the categories to put first. Your plan sets how many you can pick; the line at the bottom shows how many are left.

Under the list, pick the order the other categories take turns in:

- **Best-selling first**: most units sold and AI shopping cards in 30 days. Categories without sales come by their number of products.
- **Most products first**: the largest categories first.

**Save** keeps your choice, and the next refresh uses it. Changing the focus or the order starts the round again.

## Where the categories come from

The categories come from your product feed, so the list shows only the categories in it. To get suggestions for more categories, add them to your feed: **Manage catalog** under the list opens the product catalog in **Settings › Integrations**. New categories show up after the feed syncs.

## Which categories take turns

Only the most specific categories take turns: "Phones" takes its turn, not "Electronics" above it, so questions stay concrete. A category with only one product doesn't take a turn. If you pick a broad category as a focus, the categories under it take their turns first.

Each refresh takes all your focus categories, up to 10. With more than 10, they take turns among themselves.
