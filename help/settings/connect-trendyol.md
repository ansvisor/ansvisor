---
title: Connect a Trendyol store
route: /dashboard/settings/integrations
keywords: [Trendyol, marketplace, seller API, product catalog, orders]
synonyms: [import Trendyol products, connect Trendyol seller account, Trendyol API key]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/trendyol/index.js]
---

Connect a Trendyol seller account to bring its approved products into a brand's product catalog: titles, brands, categories, images, barcodes, stock codes, prices, stock and each product's Trendyol page. Ansvisor also reads order totals per product, never the buyer's name, address, phone or e-mail.

## Find your API details

Sign in to the Trendyol seller panel as the main (admin) user and open **Account › Integration information**. Copy three values: the **Seller ID**, the **API key** and the **API secret**. Only the main user sees this page.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **Trendyol** card, under **Stores**. Its panel opens on the product catalog: choose **Connect Trendyol** and paste the three values. The key and secret are encrypted and never shown again. If Trendyol refuses them, copy all three again from the same page.

## What is read

One catalog item per barcode, grouped under its Trendyol product. Archived and blacklisted products are skipped; products that aren't on sale or have no stock show as out of stock. Prices are in Turkish lira. From orders, Ansvisor keeps the package number, dates, status, totals and, per product, quantity and revenue, for the last month at most on the first sync.

## Refresh the catalog

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store at once. When an AI answer links a Trendyol product page, Ansvisor matches it to your product.
