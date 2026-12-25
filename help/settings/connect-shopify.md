---
title: Connect a Shopify store
route: /dashboard/settings/integrations
keywords: [Shopify, product catalog, myshopify, Shopify app, product FAQ, structured data, theme app embed]
synonyms: [import Shopify products, sync Shopify catalog, Shopify product schema, Shopify FAQ block]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [server/src/connectors/shopify/index.js, server/src/lib/shopify/connect.js, server/src/lib/shopify/faq.js, integrations/shopify-app/extensions/ansvisor-theme/blocks/product-faq.liquid]
---

Connect a Shopify store to bring its active products, variants, images and collections into a brand’s product catalog. The Shopify card shows only once the Shopify app is open to your workspace; until then it’s under **Coming soon**.

## Connect your store

An Ansvisor admin or manager with access to the brand can connect it. Select the brand, open **Settings › Integrations** and click the **Shopify** card, under **Stores**. Enter the store’s address ending in **.myshopify.com**, as your Shopify admin shows it, and choose **Continue to Shopify**.

Shopify asks you to approve read-only access to products. Ansvisor never changes your products. After you approve, you come back to the Shopify panel and the products are read in the background.

A store feeds one brand only. To move it, remove it from the other brand first. If the brand also reads the same store from a product feed or an uploaded file, the panel warns that products may be counted twice: choose **Remove feed** to keep only Shopify.

## Install from Shopify

You can also install the Ansvisor app from Shopify. After you approve it, sign in to Ansvisor, or create an account. Then choose the brand the store feeds, or choose **Create a brand for this store** to make one from the store’s name and website. The link works once, for 30 minutes; if it expires, open the app in your Shopify admin again. Opening the app later from Shopify takes you to the store’s panel.

## Add product data to your product pages

The Ansvisor app adds structured data that AI assistants and search engines read: price, availability, brand and, when your store keeps Shopify's product ratings, its reviews. In your Shopify admin, open **Online Store › Themes › Customize › App embeds** and turn on **Ansvisor product data**. Turn it off to remove it. If your theme already adds product structured data, turn off **Add product structured data** in the embed's settings.

## Show a product FAQ

On the store's row in **Settings › Integrations**, choose **Product FAQ**. Choose **Draft** on a product: Ansvisor writes questions and answers from its details, on your AI budget. Edit them, then **Approve** the ones to show. Only approved answers reach your store; **Unpublish** takes one off. In the theme editor, add the **Ansvisor product FAQ** block to your product template. Removing the block or the app removes the FAQ.

## Refresh or reconnect

Product changes in Shopify reach Ansvisor within minutes. The catalog is also read again every day, and **Sync now** reads it at once. A large store can take a few minutes. If Shopify refuses Ansvisor’s access, choose the key icon on the store’s row and **Reconnect**.

## Remove the store

Removing the store in Ansvisor also removes the app from your Shopify store. If you remove the app in Shopify instead, the store’s row says **App removed** and its products stay until you remove the row or reconnect. Shopify asks Ansvisor to delete the store’s data 48 hours after the app is removed, and Ansvisor does. Ansvisor never reads your customers.
