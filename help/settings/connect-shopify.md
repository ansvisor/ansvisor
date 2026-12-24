---
title: Connect a Shopify store
route: /dashboard/settings/integrations
keywords: [Shopify, product catalog, myshopify, Shopify app]
synonyms: [import Shopify products, sync Shopify catalog]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [server/src/connectors/shopify/index.js, server/src/lib/shopify/connect.js]
---

Connect a Shopify store to bring its active products, variants, images and collections into a brand’s product catalog. The Shopify card shows only once the Shopify app is open to your workspace; until then it’s under **Coming soon**.

## Connect your store

An Ansvisor admin or manager with access to the brand can connect it. Select the brand, open **Settings › Integrations** and click the **Shopify** card, under **Stores**. Enter the store’s address ending in **.myshopify.com**, as your Shopify admin shows it, and choose **Continue to Shopify**.

Shopify asks you to approve read-only access to products. Ansvisor never changes your store. After you approve, you come back to the Shopify panel and the products are read in the background.

A store feeds one brand only. To move it, remove it from the other brand first.

## Refresh or reconnect

The catalog is read again every day, and **Sync now** reads it at once. A large store can take a few minutes. If Shopify refuses Ansvisor’s access, choose the key icon on the store’s row and **Reconnect**.
