---
title: Connect a Shopify store
route: /dashboard/settings/integrations
keywords: [Shopify, product catalog, myshopify, Shopify app, product FAQ, structured data, theme app embed, AI shopping readiness, Shopify Flow]
synonyms: [import Shopify products, sync Shopify catalog, Shopify product schema, Shopify FAQ block, product readiness score, dropped from AI shopping cards]
plan: all
updated: 2026-12-31
last_checked: 2026-12-31
owner: Cihan
app_version: 0.5.0
approved: false
sources: [server/src/connectors/shopify/index.js, server/src/lib/shopify/connect.js, server/src/lib/shopify/faq.js, integrations/shopify-app/extensions/ansvisor-theme/blocks/product-faq.liquid, server/src/lib/shopify/readiness.js, server/src/lib/shopify/flow.js]
---

Connect a Shopify store to bring its active products, variants, images and collections into a brand’s product catalog. The store connects once the Shopify app is open to your workspace. Until then, the **Shopify** card under **More tools** opens the brand’s **Tracking** tab, where the Shopify pixel counts orders from AI visits.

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

## See AI shopping readiness in Shopify

Open a product in your Shopify admin to see its **AI shopping readiness** block, scored out of 100. It uses data Ansvisor already has. Points to fix come two at a time, the costliest first; **Next** shows the rest. Each shows what it costs and how to fix it: a barcode, a photo, stock, a price, a description that says what the product is in its first 40 words, a collection, the vendor, the product page’s structured data, and whether tracked AI answers showed it on a shopping card in the last 30 days.

Some checks need data first. Structured data needs a Site Audit of the product page, and shopping cards need Shopping mode and shopping questions. Until then, they’re marked **Not checked yet** and left out of the score. **Open in Ansvisor** opens the product in Product Visibility. The block needs Product Visibility in your plan.

## Act on drops with Shopify Flow

In Shopify Flow, start a workflow with the trigger **Product dropped from AI shopping cards**. It runs once when a product that was on an AI shopping card in the last 7 days is missing from the latest answers to every question it appeared on. Ansvisor checks every hour.

The trigger gives the product, so the workflow can tag it, alert your team or create a task. It also gives the product’s title, when it was last seen, the AI platforms and a link to the product in Ansvisor. If the product comes back and drops again, the trigger runs again.

## Refresh or reconnect

Product changes in Shopify reach Ansvisor within minutes. The catalog is also read again every day, and **Sync now** reads it at once. A large store can take a few minutes. If Shopify refuses Ansvisor’s access, choose the key icon on the store’s row and **Reconnect**.

## Remove the store

Removing the store in Ansvisor also removes the app from your Shopify store. If you remove the app in Shopify instead, the store’s row says **App removed** and its products stay until you remove the row or reconnect. Shopify asks Ansvisor to delete the store’s data 48 hours after the app is removed, and Ansvisor does. Ansvisor never reads your customers.
