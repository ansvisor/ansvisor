---
title: Connect a PrestaShop catalog
route: /dashboard/settings/integrations
keywords: [PrestaShop, product catalog, webservice key, permissions]
synonyms: [import PrestaShop products, sync PrestaShop store, connect PrestaShop shop]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONNECTORS.md, server/src/connectors/prestashop/index.js]
---

Connect a PrestaShop store to bring its products, combinations, prices, stock, images, categories and product links into a brand’s product catalog. Each combination, such as a size and a color, becomes its own variant. Only catalog data is read; orders and customer details are never imported.

## Make a key in PrestaShop

In your PrestaShop admin, open **Advanced Parameters › Webservice**, turn on **Enable PrestaShop’s webservice** and save. Then choose **Add new webservice key** and **Generate**, and under **Permissions** tick **View (GET)**, and nothing else, for each of these: **products**, **combinations**, **categories**, **product_options**, **product_option_values**, **stock_availables**, **currencies**, **languages** and **groups**. Customer groups are read only to know how visitors see your prices: with or without tax, and with a discount on everything if they get one. Save, and copy the key.

The store must be served over HTTPS, with **Friendly URL** on under **Shop Parameters › Traffic & SEO**.

## Connect your store

An Ansvisor admin or manager with access to the brand can connect its catalog. Select the brand, open **Settings › Integrations** and click the **PrestaShop** card, under **Stores**. Its panel opens on the product catalog: choose **Connect PrestaShop**, then enter the address shoppers open and the key.

If your store has several languages, end the address with the one to read, such as **/fr** for French. Without that, Ansvisor reads the language your store had first.

If PrestaShop refuses a key that’s right, your server may be dropping it: turn on **Enable CGI mode for PHP** on the same **Webservice** page.

## What is read

Ansvisor reads the products that are on and that shoppers can find, at the prices of a visitor who isn’t signed in: with or without tax, as your store shows them, and with discounts as sale prices. If your store shows prices only after signing in, they’re read all the same, and so are products in a category that only some customer groups may open. A single product whose price you hide is skipped.

A product or combination with none left is out of stock, or on backorder when your store takes orders for it. A pack goes by its own quantity. PrestaShop doesn’t give a key your product addresses or that stock setting, so each sync also opens one or a few of your public product pages. If those don’t say whether you take orders, what’s sold out counts as out of stock.

## Refresh or disconnect

Ansvisor syncs connected stores daily, and you can choose **Sync now** to read the store immediately. Products turned off or removed in PrestaShop leave the active catalog.

To cut off access from the store’s side, turn off or delete the key in PrestaShop. Removing the store in Ansvisor deletes its saved key and its products.
