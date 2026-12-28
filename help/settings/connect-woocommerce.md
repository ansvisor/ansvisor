---
title: Connect a WooCommerce catalog
route: /dashboard/settings/integrations
keywords: [WooCommerce, WordPress, product catalog, consumer key, consumer secret, prices, tax, sale price]
synonyms: [import WooCommerce products, sync WooCommerce store, connect WordPress shop]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/woocommerce/index.js]
---

Connect a WooCommerce store to bring its published products, variations, prices, stock, images, categories and product links into a brand’s product catalog. Each variation, such as a size and a color, becomes its own variant. Ansvisor also reads orders: their dates, statuses and totals, and the products in them. It never keeps who placed them.

## Make a key in WooCommerce

In your WordPress admin, open **WooCommerce › Settings › Advanced › REST API** and choose **Add key**. Describe it, set **Permissions** to **Read** and choose **Generate API key**. Copy the **Consumer key** and the **Consumer secret** right away, since WooCommerce shows them only once.

## Connect your store

An Ansvisor admin or manager with access to the brand can connect its catalog. Select the brand, open **Settings › Integrations** and click the **WooCommerce** card, under **Stores**. Its panel opens on the product catalog: choose **Connect WooCommerce**, then enter your site’s address, not its admin page, and the two keys. The store must be served over HTTPS.

## Which prices are read

Prices are the ones a visitor sees on your product pages: with tax if your store shows prices with tax, and with a sale price only while the sale runs. A sale you’ve scheduled reaches the catalog with the first sync after it starts. A grouped product has the price of its cheapest product, and a variation without a price is skipped.

Prices stay as you typed them, without the tax your store adds, when that tax depends on where each visitor is, or when your store can’t be asked for them: a security plugin closes its product list to visitors, or it’s too busy to answer.

## Refresh or disconnect

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store immediately. Products unpublished or deleted in WooCommerce leave the active catalog.

To cut off access from the store’s side, choose **Revoke** next to the key in WooCommerce. Removing the store in Ansvisor deletes its saved keys and its products.
