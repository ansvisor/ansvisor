---
title: Connect a Hepsiburada store
route: /dashboard/settings/integrations
keywords: [Hepsiburada, marketplace, merchant API, product catalog, orders]
synonyms: [import Hepsiburada products, connect Hepsiburada merchant account, Hepsiburada service key]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/hepsiburada/index.js]
---

Connect a Hepsiburada merchant account to bring its listings into a brand's product catalog: product names, brands, categories, images, barcodes, your stock codes, prices, campaign prices and stock. Ansvisor also reads order totals per product, never the buyer's name, address, phone, e-mail or ID number.

## Find your API details

In the Hepsiburada merchant panel, open **My information › Integration**. Copy the **Merchant ID** ("Mağaza ID"). On the **Integrator information** tab, find your integrator under **My integrators**: note its user name and copy its **Service key**. If you have no integrator yet, ask Hepsiburada for API access through a support request.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **Hepsiburada** card, under **Stores**. Its panel opens on the product catalog: choose **Connect Hepsiburada** and paste the three values. The service key is encrypted and never shown again. If Hepsiburada refuses them, check all three on the Integration page.

## What is read

One catalog item per Hepsiburada SKU, grouped by its variant group. A listing that isn't for sale, or has no stock, shows as out of stock. Prices are in Turkish lira. From orders, Ansvisor keeps the package number, order date, status, totals and, per product, quantity and revenue, for the last month at most on the first sync.

## Refresh the catalog

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store at once. When an AI answer links a Hepsiburada product page, Ansvisor matches it to your product.
