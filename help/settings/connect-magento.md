---
title: Connect a Magento or Adobe Commerce catalog
route: /dashboard/settings/integrations
keywords: [Magento, Adobe Commerce, product catalog, integration, access token, stock, bundle, grouped product]
synonyms: [import Magento products, connect Magento 2 store, Magento REST API]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/magento/index.js]
---

Connect a Magento 2 or Adobe Commerce store to bring its enabled products into a brand's product catalog: names, descriptions, prices, special prices, stock, images, categories and product links. Each child of a configurable product, such as a size and colour, becomes its own variant. Ansvisor never reads customers or orders.

## Create an integration in Magento

In the Magento admin, open **System › Extensions › Integrations** and choose **Add New Integration**. Under **API**, give it access to **Catalog › Inventory › Products** and **Categories**, **Stores › Settings › All Stores**, **Stores › Inventory › Stocks** and **Stores › Attributes › Product**. Save it, choose **Activate**, then **Allow**, and copy the **Access Token**.

Magento lets an integration change what it can open, but Ansvisor only reads. On Magento 2.4.4 or later, also set **Stores › Configuration › Services › OAuth › Consumer Settings › Allow OAuth Access Tokens to be used as standalone Bearer tokens** to **Yes**.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **Magento** card, under **Stores**. Choose **Connect Magento**, then enter the store address shoppers open and the access token.

Product links end in **.html**, Magento's default. If your store uses another suffix, type it in **Product URL suffix**, or type **none** if it uses none.

## Bundles and grouped products

A bundle or a grouped product is one product in the catalog, at the lowest price a shopper can buy it for: the price its page in the store starts from.

For a bundle, that's the cheapest choice in stock of everything it requires, or, if the bundle has a fixed price, that price and what those choices add to it. For a grouped product, that's the price of its cheapest product in stock. The sale price is the same price with today's special prices.

A bundle is out of stock when something it requires is sold out, and a grouped product when all its products are.

## Let Ansvisor read stock

A product is in stock when the website of your default store view can sell it now, from any of its warehouses, as its product page shows. When a configurable product itself is out of stock, so are its variants.

If Ansvisor says the integration can't read stock, open it in Magento, tick **Stores › Inventory › Stocks** under **API** and save it. The access token stays the same, so just connect again, or choose **Sync now**. Magento ticks the boxes under **Stocks** too. You can untick those: Ansvisor never changes stock.

A store without Magento's Inventory Management (sources and stocks) has no **Stocks** box. It needs nothing more, unless it runs Magento 2.4.0 or older: then tick **Stores › Settings › Configuration › Inventory Section**.

## Refresh the catalog

Choose **Sync now** to read the store again. Products disabled or removed in Magento leave the active catalog.
