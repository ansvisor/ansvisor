# Ansvisor Catalog for OpenCart

A small OpenCart extension that lets Ansvisor's OpenCart connector (`server/src/connectors/opencart/`) read a store's product catalog. It is free and read-only.

## Why an extension

OpenCart 4 has no way to read products from outside the store without one:

- its own API (`catalog/controller/api`) covers the checkout only: cart, customer, addresses, shipping, payment and orders;
- it ships no product feed. The Google Base feed of OpenCart 3 isn't in OpenCart 4, and a Google feed has no options, so no variants.

## How it works

- The extension adds one address to the store: `index.php?route=extension/ansvisor/feed/ansvisor`, with `page` and `limit` (100 at most). It answers JSON, to GET only.
- Every request needs the key from the extension's settings in an `X-Ansvisor-Key` header. Without it the store answers 401, and 403 while the extension is disabled.
- It answers the enabled products of that store in its default language, at the default customer group's prices (special prices and tax included where the store shows them, also when the store hides prices from guests), with stock, product codes, images, categories with their parents, the product's address, and its options with what each value adds to the price. An option value that tracks stock and has none left is marked unavailable, as the product page leaves it out.
- A variant product (OpenCart 4) names its master product and the option values it fixes, and lists the master's options it leaves to the shopper.
- It reads through OpenCart's own product model, writes nothing to the catalog, and knows nothing about customers or orders.

## Setup

Needs OpenCart 4.0.2 or later, served over HTTPS.

1. Zip the contents of the `ansvisor` folder as `ansvisor.ocmod.zip`, with `install.json` at the top of the zip:

   ```bash
   cd integrations/opencart/ansvisor && zip -r ../ansvisor.ocmod.zip .
   ```

2. In the OpenCart admin, open **Extensions › Installer**, upload the zip and install **Ansvisor Catalog**.
3. Open **Extensions › Extensions**, choose **Feeds**, install **Ansvisor Catalog** and edit it. Turn **Status** on and save.
4. In Ansvisor, open **Settings › Integrations › OpenCart** and paste the **Store address** and the **Key** the extension shows.

To cut the key off, choose **Generate a new key** and save, or turn **Status** off.

## Limits

- Each store of a multi-store OpenCart answers its own products on its own address. Connect each one separately.
- Prices are in the store's default currency, for the default customer group.
- Ansvisor keeps one item per combination of a product's required select and radio options, 100 at most; beyond that the product is one item. Checkbox, text, date and file options aren't variants, so what a required checkbox adds to the price isn't counted.
- A store in maintenance mode answers its maintenance page, so it can't be connected or synced until it's back.
- If the web server drops custom request headers, allow `X-Ansvisor-Key` through to PHP.
