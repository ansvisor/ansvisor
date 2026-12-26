---
title: Connect a Magento or Adobe Commerce catalog
route: /dashboard/settings/integrations
keywords: [Magento, Adobe Commerce, product catalog, integration, access token]
synonyms: [import Magento products, connect Magento 2 store, Magento REST API]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/magento/index.js]
---

Connect a Magento 2 or Adobe Commerce store to bring its enabled products into a brand's product catalog: names, descriptions, prices, special prices, stock, images, categories and product links. Each child of a configurable product, such as a size and colour, becomes its own variant. Ansvisor never reads customers or orders.

## Create an integration in Magento

In the Magento admin, open **System › Extensions › Integrations** and choose **Add New Integration**. Under **API**, give it access to **Catalog › Inventory › Products** and **Categories**, **Stores › Settings › All Stores** and **Stores › Attributes › Product**. Save it, choose **Activate**, then **Allow**, and copy the **Access Token**.

Magento lets an integration change what it can open, but Ansvisor only reads. On Magento 2.4.4 or later, also set **Stores › Configuration › Services › OAuth › Consumer Settings › Allow OAuth Access Tokens to be used as standalone Bearer tokens** to **Yes**.

## Connect your store

Select the brand, open **Settings › Integrations** and click the **Magento** card, under **Stores**. Choose **Connect Magento**, then enter the store address shoppers open and the access token.

Product links end in **.html**, Magento's default. If your store uses another suffix, type it in **Product URL suffix**, or type **none** if it uses none.

## Refresh the catalog

Choose **Sync now** to read the store again. Products disabled or removed in Magento leave the active catalog.
