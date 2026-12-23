---
title: Connect an OpenCart catalog
route: /dashboard/settings/integrations
keywords: [OpenCart, product catalog, Ansvisor Catalog extension, catalog key]
synonyms: [import OpenCart products, sync OpenCart store, connect OpenCart store]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/opencart/index.js, integrations/opencart/README.md]
---

Connect an OpenCart store to bring its enabled products, options, prices, stock, images, categories and product links into a brand’s product catalog. Only catalog data is read; orders and customer details are never imported.

## Install the extension

OpenCart has no built-in way to read products from outside the store, so Ansvisor reads them through its free, open-source **Ansvisor Catalog** extension, for OpenCart 4.0.2 or later. The store must be served over HTTPS.

In your OpenCart admin, upload the extension under **Extensions › Installer** and install it. Then open **Extensions › Extensions**, choose **Feeds**, install **Ansvisor Catalog** and edit it: turn **Status** on and save. The page shows your **Store address** and a **Key**. The key only reads the catalog.

## Connect your store

An Ansvisor admin or manager with access to the brand can connect its catalog. Select the brand, open **Settings › Integrations** and click the **OpenCart** card, under **Stores**. Its panel opens on the product catalog: choose **Connect OpenCart** and paste the store address and the key.

If the key is refused, check that the extension is enabled and saved, and copy the key again. If the address isn’t recognised, check that the extension is installed, that the store isn’t in maintenance mode, and that you pasted the address shoppers open.

## What is read

Ansvisor reads the store’s enabled products in its default language, at the prices of the default customer group, sale prices included. A product whose required list or radio options must be picked becomes one item per combination, each with its own price. Optional extras, such as gift wrap, aren’t separate items. A product with more than 100 combinations is kept as one item.

A product with no stock left is out of stock, or a pre-order when the store says so. So is a combination with an option value that has run out.

## Refresh or disconnect

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store immediately. Products disabled or removed in OpenCart leave the active catalog.

To cut off access from the store’s side, choose **Generate a new key** in the extension and save, or turn its **Status** off. Removing the store in Ansvisor deletes its saved key and its products.
