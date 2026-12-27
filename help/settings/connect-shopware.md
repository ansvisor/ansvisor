---
title: Connect a Shopware catalog
route: /dashboard/settings/integrations
keywords: [Shopware, Shopware 6, product catalog, integration, access key]
synonyms: [import Shopware products, connect Shopware store, Shopware Admin API]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/shopware/index.js]
---

Connect a Shopware 6 store to bring its active products into a brand's product catalog: names, descriptions, prices, stock, images, categories and product links. Each variant, such as a size and colour, is its own item under the product. Ansvisor never reads customers or orders.

## Create an integration in Shopware

In the Shopware admin, open **Settings › System › Users & permissions** and choose **Create role**. Name it, tick **View** for **Products** and for **Sales Channels**, leave the rest empty and save.

Then open **Settings › System › Integrations** and choose **Add integration**. Name it, pick that role under **Roles** and leave **Administrator** off. Copy the **Access key ID**, which starts with **SWIA**, and the **Secret access key**, then choose **Save integration**. Shopware shows the secret only this once, and the keys work only after you save.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **Shopware** card, under **Stores**. Choose **Connect Shopware**, then enter the store address and the two keys.

A Shopware store can have an address for each language or country, such as one ending in **/de**, each with its own currency. Open the one to read in your browser and paste its address. If Ansvisor can't tell which one you mean, it lists them for you to pick from.

If the keys are refused, open the integration in Shopware, choose **Create new API key**, save, and paste both keys again. A shop in maintenance mode connects once it's open again. One you've already connected keeps the catalog it has until then.

## What is read

Ansvisor reads the products of the address you connected, in its language. Prices are the ones a shopper without an account sees there, in its currency: sale prices, and advanced prices whose rule holds for that shopper, included. If the shop shows prices without tax, so does the catalog. Before Shopware 6.7, an advanced price whose rule depends on the currency follows the sales channel's own currency, not the one of the address.

Shopware keeps selling a product with no stock left unless it's on clearance, so only a clearance product that has run out is out of stock. If the shop hides those, the catalog leaves them out too. A product with a release date still to come is a pre-order.

## Refresh or disconnect

Ansvisor reads the store again every day. Choose **Sync now** to read it at once. Products deactivated or deleted in Shopware leave the active catalog.

Removing the store in Ansvisor deletes its saved keys and its products. To end its access in Shopware too, delete the integration there.
