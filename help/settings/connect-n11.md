---
title: Connect an n11 store
route: /dashboard/settings/integrations
keywords: [n11, marketplace, seller API, product catalog, orders]
synonyms: [import n11 products, connect n11 seller account, n11 API key]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/n11/index.js]
---

Connect an n11 seller account to bring its active products into a brand's product catalog: titles, brands, images, barcodes, stock codes, prices, sale prices and stock. Ansvisor also reads order totals per product, never the buyer's name, address, phone, e-mail or ID number.

## Find your API details

Sign in to the n11 seller panel (so.n11.com) and open **My account › API accounts**. Create an API account if you have none, and copy its **API key** and **API secret**. You also need your store's name, as in n11.com/magaza/your-store.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **n11** card, under **Stores**. Its panel opens on the product catalog: choose **Connect n11** and type the store name, API key and API secret. The key and secret are encrypted and never shown again. If n11 refuses them, copy both again.

## What is read

One catalog item per stock code, grouped under its n11 product. Products in approval, suspended or rejected are skipped; products out of stock show as out of stock. Prices are in Turkish lira. From orders, Ansvisor keeps the package number, dates, status, totals and, per product, quantity and revenue, for the last month at most on the first sync.

## Refresh the catalog

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store at once. When an AI answer links an n11 product page, Ansvisor recognises it as n11 and matches it to your product.
