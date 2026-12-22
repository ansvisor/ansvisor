---
title: Connect a Squarespace catalog
route: /dashboard/settings/integrations
keywords: [Squarespace, Squarespace Commerce, product catalog, API key]
synonyms: [import Squarespace products, sync Squarespace variants, connect Squarespace store]
plan: all
updated: 2026-12-21
last_checked: 2026-12-21
owner: Cihan
app_version: 0.4.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/squarespace/index.js]
---

Connect a Squarespace store to bring its visible products, variants, prices, stock, images and product links into a brand’s product catalog. Only catalog data is read; orders and customer details are never imported.

## Requirements and API key

Access to the Squarespace Commerce API requires a Squarespace Commerce plan. Sites on lower Squarespace plans cannot generate Commerce API keys.

An Ansvisor admin or manager with access to the brand can connect its catalog. In Squarespace, open **Settings › Developer Tools › Developer API Keys** and generate a key with **Products** set to **Read Only**. Copy the key right away, since Squarespace shows it only once.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **Squarespace** card, under **Stores**. Its panel opens on the product catalog: choose **Connect Squarespace** and paste your Commerce API key. Ansvisor reads the store name and public storefront address from Squarespace automatically. If the key is refused, check that your site is on a Commerce plan and that **Products** is set to **Read Only**.

## Refresh the catalog

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store immediately. Hidden products and products on disabled store pages are skipped. Products removed or hidden in Squarespace leave the active catalog.
