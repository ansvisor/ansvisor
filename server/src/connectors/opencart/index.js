import { load } from 'cheerio';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * The OpenCart connector (#3501).
 *
 * OpenCart 4's own API covers the checkout only (cart, customer, order), and
 * the core ships no product feed, so the store's catalog is read from the
 * Ansvisor Catalog extension (integrations/opencart): a free, read-only JSON
 * endpoint on the store's own address,
 *   GET {store}/index.php?route=extension/ansvisor/feed/ansvisor&page=1&limit=50
 *   → `{ store: { name, url, currency }, page, limit, total, products: [...] }`,
 * with the key from the extension's settings in an `X-Ansvisor-Key` header.
 * It answers the store's enabled products at the default customer group's
 * prices, and nothing about customers or orders.
 */

/** Pages read at most, so a store that pages forever can't hold the run. */
export const MAX_PAGES = 1000;
export const PER_PAGE = 50;
/**
 * Items one product becomes at most. A product whose required options
 * combine into more is kept as one item, at its own price.
 */
export const MAX_VARIANTS = 100;

const ROUTE = 'extension/ansvisor/feed/ansvisor';
const CATALOG_ERROR =
  "OpenCart answered with a product list that couldn't be read. Update the Ansvisor Catalog extension, then sync again.";
/** The options a shopper must pick one value of: each combination is one item. */
const CHOICE_TYPES = new Set(['select', 'radio']);
const OPTION_FIELDS = { color: 'color', colour: 'color', size: 'size', material: 'material' };

// The shared feed parser also accepts thousands separators. Give it an
// unambiguous decimal matching the catalog's two-place money columns.
const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** The store's base address, which may be a folder ("https://example.com/shop"), or a ConnectError. */
function storeBase(value) {
  let url;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    throw new ConnectError(
      "That isn't an OpenCart store's address. Paste its HTTPS address, like https://shop.example.",
    );
  }
  if (url.protocol !== 'https:') {
    throw new ConnectError("The store's address must start with https://.");
  }
  if (!url.hostname || url.username || url.password || url.search || url.hash) {
    throw new ConnectError(
      "Paste the store's HTTPS address without a login, query string, or fragment.",
    );
  }
  const path = url.pathname.replace(/\/index\.php$/i, '').replace(/\/+$/, '');
  return { url: `${url.origin}${path}`, account: `${url.host.toLowerCase()}${path}` };
}

/**
 * The extension's address on the saved store. Production requests still pass
 * through ctx.request, which enforces HTTPS, public addresses, and safe ports.
 * The harness may use its private HTTP fake host in tests.
 */
function endpoint(value) {
  let url;
  try {
    url = new URL(String(value ?? ''));
  } catch {
    throw new ConnectorHttpError('invalid_url', "OpenCart's store address isn't valid.");
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new ConnectorHttpError('invalid_url', "OpenCart's store address isn't valid.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/index.php`;
}

/** One page of the catalog. The key goes in a header, never in the address. */
async function readPage(request, storeUrl, apiKey, page, limit) {
  const { data } = await request(endpoint(storeUrl), {
    headers: { 'x-ansvisor-key': apiKey },
    query: { route: ROUTE, page, limit },
  });
  if (
    !data ||
    typeof data.store !== 'object' ||
    data.store === null ||
    !Array.isArray(data.products) ||
    data.page !== page ||
    !Number.isInteger(data.limit) ||
    data.limit < 1 ||
    !Number.isInteger(data.total) ||
    data.total < 0
  ) {
    throw new FeedFormatError(CATALOG_ERROR);
  }
  return data;
}

/** HTML descriptions are stored as text in the shared catalog. */
function plainText(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return load(value).text().replace(/\s+/g, ' ').trim().slice(0, 20000) || undefined;
}

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/**
 * The picks a product is sold in: one value of each required select or radio
 * option. A product without such options, or with more combinations than
 * MAX_VARIANTS, is one item with no pick. A required option with no values
 * leaves nothing to buy (`null`).
 */
function picksOf(product) {
  const choices = (Array.isArray(product.options) ? product.options : [])
    .filter(
      (option) => option?.required && CHOICE_TYPES.has(option.type) && Array.isArray(option.values),
    )
    .map((option) => ({
      name: option.name,
      values: option.values.filter(
        (value) => value && typeof value === 'object' && value.id != null,
      ),
    }));
  if (choices.some((option) => !option.values.length)) return null;
  let picks = [[]];
  for (const option of choices) {
    if (picks.length * option.values.length > MAX_VARIANTS) return [[]];
    picks = picks.flatMap((pick) =>
      option.values.map((value) => [...pick, { name: option.name, value }]),
    );
  }
  return picks;
}

/** Color, size and material, from the options named so. */
function optionFields(pairs) {
  const fields = {};
  for (const { name, value } of pairs) {
    const field =
      OPTION_FIELDS[
        String(name ?? '')
          .trim()
          .toLowerCase()
      ];
    if (field && typeof value === 'string' && value.trim()) fields[field] ??= value.trim();
  }
  return fields;
}

function availabilityOf(product, buyable) {
  if (!buyable) return 'out of stock';
  if (Number(product.quantity) > 0) return 'in stock';
  // What the store shows for a product with no stock left, in its own words.
  return /pre[\s-]?order/i.test(product.stock_status ?? '') ? 'preorder' : 'out of stock';
}

function priceText(amount, currency) {
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  return currency ? `${money.format(amount)} ${currency}` : money.format(amount);
}

/** One product's items, one per pick, added to `items` or `errors`. */
function appendProduct(product, currency, items, errors) {
  const master = product.master && typeof product.master === 'object' ? product.master : null;
  const images = (Array.isArray(product.images) ? product.images : []).filter(
    (url) => typeof url === 'string' && url,
  );
  const types = [
    ...new Set((Array.isArray(product.categories) ? product.categories : []).map(text)),
  ]
    .filter(Boolean)
    .sort();
  const picks = picksOf(product);
  const price = typeof product.price === 'number' ? product.price : NaN;
  const special = typeof product.special === 'number' ? product.special : null;
  // An OpenCart 4 variant is its master with some options already chosen.
  const chosen = Array.isArray(product.variant) ? product.variant : [];

  for (const pick of picks ?? [[]]) {
    const extra = pick.reduce((sum, { value }) => sum + (Number(value.price) || 0), 0);
    const sale = special === null ? NaN : special + extra;
    // The store sells at its special price, even one above the usual price.
    const amount = sale > price + extra ? sale : price + extra;
    // A value that tracks stock and has none left can't be bought, as on the product page.
    const buyable = picks !== null && pick.every(({ value }) => value.available !== false);
    const { item, error } = toItem(
      {
        // The same id whatever order the store lists its options in.
        id:
          product.id == null
            ? undefined
            : [product.id, ...pick.map(({ value }) => value.id).sort((a, b) => a - b)].join('-'),
        item_group_id: String(master?.id ?? product.id ?? ''),
        // The product's own name: the catalog names a product after its items' title.
        title: text(master?.name) ?? product.name,
        description: plainText(product.description),
        link: product.url,
        image_link: images[0],
        additional_image_link: images.slice(1),
        brand: text(product.manufacturer),
        gtin: text(product.ean) ?? text(product.upc) ?? text(product.jan) ?? text(product.isbn),
        sku: text(product.sku) ?? text(product.model),
        mpn: text(product.mpn),
        price: priceText(amount, currency),
        sale_price: sale < amount ? priceText(sale, currency) : undefined,
        availability: availabilityOf(product, buyable),
        ...optionFields([
          ...chosen,
          ...pick.map(({ name, value }) => ({ name, value: value.name })),
        ]),
        product_types: types,
      },
      items.length + errors.length + 1,
      'Item',
    );
    if (item) items.push(item);
    else errors.push(error);
  }
}

export default {
  kind: 'opencart',
  label: 'OpenCart',
  fields: [
    {
      name: 'url',
      label: 'Store address',
      placeholder: 'https://shop.example',
      help: 'The address shoppers open. It is shown in the Ansvisor Catalog extension, under Extensions › Extensions › Feeds in your OpenCart admin.',
    },
    {
      name: 'apiKey',
      label: 'Catalog key',
      secret: true,
      help: 'Install the free Ansvisor Catalog extension, enable it, save, and copy its key. The key reads products only: no customers, no orders.',
    },
  ],

  async connect(input, { request }) {
    const base = storeBase(input.url);
    const apiKey = String(input.apiKey ?? '').trim();
    if (!apiKey) throw new ConnectError('Paste the key from the Ansvisor Catalog extension.');
    let data;
    try {
      data = await readPage(request, base.url, apiKey, 1, 1);
    } catch (err) {
      if (err instanceof ConnectorHttpError && err.code === 'auth') {
        throw new ConnectError(
          'OpenCart refused the key. In your OpenCart admin, open Extensions › Extensions › Feeds › Ansvisor Catalog, check it is enabled and saved, and copy the key again.',
        );
      }
      if (
        err instanceof FeedFormatError ||
        (err instanceof ConnectorHttpError && (err.status === 404 || err.code === 'bad_response'))
      ) {
        throw new ConnectError(
          "That address didn't answer like an OpenCart store with the Ansvisor Catalog extension. Install and enable the extension, check the store isn't in maintenance mode, then try again.",
        );
      }
      throw err;
    }
    return {
      account: base.account,
      url: base.url,
      label: text(data.store.name) ?? null,
      credentials: { apiKey },
    };
  },

  async readCatalog(source, { request, credentials }) {
    const items = [];
    const errors = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const data = await readPage(request, source.url, credentials.apiKey, page, PER_PAGE);
      const currency = /^[A-Za-z]{3}$/.test(data.store.currency ?? '')
        ? data.store.currency.toUpperCase()
        : null;
      for (const product of data.products) {
        if (product && typeof product === 'object') {
          appendProduct(product, currency, items, errors);
        }
      }
      if (page * data.limit >= data.total) return { items, errors, format: 'opencart' };
      // An empty page before the last one: reading on would drop the rest of the catalog.
      if (!data.products.length) throw new FeedFormatError(CATALOG_ERROR);
    }
    throw new FeedFormatError('This OpenCart catalog has more pages than one sync reads.');
  },
};
