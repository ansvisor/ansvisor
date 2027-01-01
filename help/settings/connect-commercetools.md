---
title: Connect a commercetools catalog
route: /dashboard/settings/integrations
keywords: [commercetools, headless commerce, product catalog, API client, view_products]
synonyms: [import commercetools products, connect headless store, commercetools API]
plan: all
updated: 2026-12-26
last_checked: 2026-12-26
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/commercetools/index.js]
---

Connect a commercetools project to bring its published products into a brand's product catalog: names, descriptions, prices, discounted prices, stock, images, categories and product links. Each product variant becomes its own variant. Ansvisor never reads customers or orders.

## Create an API client in commercetools

In the Merchant Center, open **Settings › Developer settings** and create an API client with the **view_products** scope only. Copy the project key, client ID, client secret and API URL. The secret is shown once.

## Connect your project

Select the brand, open **Settings › Integrations** and click the **commercetools** card, under **Stores**. Choose **Connect commercetools**, then enter the region (or paste the API URL), the project key, the client ID and the secret.

In **Product page address**, type how your shop's product addresses look, with **{slug}**, **{key}**, **{id}** or **{sku}** where the product's own goes, such as `https://shop.example/p/{slug}`.

Then choose the language, the currency and, if your prices differ by country, the country. Variants without a price for that choice are skipped. Projects on the Modular product catalog model can't be read yet.

## Refresh the catalog

Choose **Sync now** to read the project again. Products unpublished or deleted in commercetools leave the active catalog.
