import { load } from 'cheerio';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * The Magento 2 / Adobe Commerce connector (#3492).
 *
 * Read over the store's own REST API with an integration's access token, sent
 * as `Authorization: Bearer …`, and with GET calls only:
 *   - GET {store}/rest/V1/store/storeConfigs: the store views' currency and
 *     their link and media addresses (the default view's is used);
 *   - GET {store}/rest/V1/categories: the category tree;
 *   - GET {store}/rest/V1/products?searchCriteria[…]: the enabled products,
 *     paged, `{ items, search_criteria, total_count }`;
 *   - GET {store}/rest/V1/products/attributes/{code}/options: the labels of
 *     the option ids products carry for color, size, material and brand;
 *   - GET {store}/rest/V1/store/websites: the code of the store view's website;
 *   - GET {store}/rest/V1/inventory/dump-stock-index-data/website/{code}: what
 *     that website sells now, `[{ sku, qty, is_salable }]`. Connecting only
 *     checks the permission it takes, with GET {store}/rest/V1/inventory/stocks;
 *   - in a store without multi-source inventory, which answers 404 to those
 *     two, GET {store}/rest/V1/stockItems/lowStock/: the catalog's own stock,
 *     paged, and GET {store}/rest/V1/stockItems/{sku} for a product it leaves out.
 * The product list never says what's in stock: Magento sends `stock_item` with
 * a single product only. Nothing about customers or orders is read.
 *
 * A configurable product becomes one item per enabled child simple product,
 * under the parent's id, name and link. A child that's "Not Visible
 * Individually" and has no enabled parent isn't sold on its own, so it's
 * left out. A bundle or a grouped product becomes one item, priced by its
 * parts: Magento gives it no price of its own, or only a part of it.
 */

/** Pages read at most, so a store that pages forever can't hold the run. */
export const MAX_PAGES = 1000;
export const PER_PAGE = 100;
/** Rows per page of the catalog's own stock, two short fields each. */
export const STOCK_PER_PAGE = 1000;
/** Products that list leaves out, asked about one by one at most: a store's read has ten minutes. */
export const MAX_ASKED = 500;
/** Magento's own product URL suffix, used when the person leaves the field empty. */
export const DEFAULT_URL_SUFFIX = '.html';

/** `visibility` 1: "Not Visible Individually", a configurable's child. */
const NOT_VISIBLE = 1;
/** Option attributes whose ids are turned into labels, by the catalog field they fill. */
const OPTION_ATTRIBUTES = {
  color: 'color',
  size: 'size',
  material: 'material',
  manufacturer: 'brand',
};
const CATALOG_ERROR =
  "Magento answered with a product list that couldn't be read. Try syncing again.";
const STOCK_ERROR = "Magento answered with a stock list that couldn't be read. Try syncing again.";

// The shared feed parser also accepts thousands separators. Give it an
// unambiguous decimal matching the catalog's two-place money columns.
const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** To cents as Magento rounds: half a cent goes up, also when 1.15 × 0.9 comes out a hair below. */
const cents = (amount) => Math.round(Number((amount * 100).toFixed(6))) / 100;

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** The store's base address, which may be a folder ("https://example.com/shop"), or a ConnectError. */
function storeBase(value) {
  let url;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    throw new ConnectError(
      "That isn't a Magento store's address. Paste its HTTPS address, like https://shop.example.",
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
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/(index\.php|rest(\/V1)?)$/i, '')
    .replace(/\/+$/, '');
  return { url: `${url.origin}${path}`, account: `${url.host.toLowerCase()}${path}` };
}

/** The URL suffix the person typed, ".html" when empty, or a ConnectError. */
function urlSuffix(value) {
  const suffix = String(value ?? '').trim();
  if (!suffix) return DEFAULT_URL_SUFFIX;
  if (suffix.toLowerCase() === 'none') return '';
  if (!/^[\w.-]{1,20}$/.test(suffix) || suffix.startsWith('-')) {
    throw new ConnectError(
      'Type the product URL suffix as Magento shows it, like .html, or "none" when there is none.',
    );
  }
  return suffix;
}

/**
 * The REST address on the saved store. Production requests still pass
 * through ctx.request, which enforces HTTPS, public addresses, and safe ports.
 * The harness may use its private HTTP fake host in tests.
 */
function restUrl(storeUrl, path) {
  let url;
  try {
    url = new URL(String(storeUrl ?? ''));
  } catch {
    throw new ConnectorHttpError('invalid_url', "Magento's store address isn't valid.");
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new ConnectorHttpError('invalid_url', "Magento's store address isn't valid.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/rest/V1/${path}`;
}

/** One GET; the token goes in the Authorization header, never in the address. */
async function get(request, storeUrl, token, path, query) {
  const { data } = await request(restUrl(storeUrl, path), {
    headers: { authorization: `Bearer ${token}` },
    query,
  });
  return data;
}

/** The default store view's website, currency and addresses. */
async function storeConfig(request, storeUrl, token) {
  const views = await get(request, storeUrl, token, 'store/storeConfigs');
  if (!Array.isArray(views) || !views.length) {
    throw new FeedFormatError("Magento didn't say which store view to read. Try syncing again.");
  }
  const view =
    views.find((v) => v?.code === 'default') ?? views.find((v) => v && typeof v === 'object');
  const currency = [view?.default_display_currency_code, view?.base_currency_code].find(
    (code) => typeof code === 'string' && /^[A-Za-z]{3}$/.test(code),
  );
  const origin = (value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) ? url.href.replace(/\/?$/, '/') : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    website: view?.website_id,
    currency: currency?.toUpperCase(),
    links: origin(view?.secure_base_link_url) ?? origin(view?.base_link_url),
    media: origin(view?.secure_base_media_url) ?? origin(view?.base_media_url),
  };
}

/** One page of enabled products. */
function readPage(request, storeUrl, token, page, pageSize) {
  return get(request, storeUrl, token, 'products', {
    'searchCriteria[filterGroups][0][filters][0][field]': 'status',
    'searchCriteria[filterGroups][0][filters][0][value]': 1,
    'searchCriteria[filterGroups][0][filters][0][conditionType]': 'eq',
    'searchCriteria[sortOrders][0][field]': 'entity_id',
    'searchCriteria[sortOrders][0][direction]': 'ASC',
    'searchCriteria[pageSize]': pageSize,
    'searchCriteria[currentPage]': page,
  });
}

/** Every enabled product, read page by page. */
async function readProducts(request, storeUrl, token) {
  const products = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await readPage(request, storeUrl, token, page, PER_PAGE);
    if (
      !data ||
      !Array.isArray(data.items) ||
      !Number.isInteger(data.total_count) ||
      data.total_count < 0
    ) {
      throw new FeedFormatError(CATALOG_ERROR);
    }
    products.push(...data.items.filter((p) => p && typeof p === 'object'));
    // Magento answers a page past the last one with the last page again, so
    // the total says when to stop.
    if (page * PER_PAGE >= data.total_count) return products;
    // An empty page before the last one: reading on would drop the rest.
    if (!data.items.length) throw new FeedFormatError(CATALOG_ERROR);
  }
  throw new FeedFormatError('This Magento catalog has more pages than one sync reads.');
}

const notFound = (err) => err instanceof ConnectorHttpError && err.status === 404;

/**
 * Reads stock from Magento's multi-source inventory or, in a store that
 * answers 404 to it (it runs without it, or on a Magento before 2.3.2), from
 * the catalog's own. The token has opened the products by then, so a refusal
 * is thrown as `Refused`, naming the one permission that's missing.
 */
async function readStock(Refused, inventory, catalog) {
  const naming = (permission, err) =>
    err instanceof ConnectorHttpError && err.code === 'auth'
      ? new Refused(
          `This integration can't read stock. In the Magento admin, open it, tick ${permission} under API, save it and try again.`,
        )
      : err;
  try {
    return await inventory();
  } catch (err) {
    if (!notFound(err)) throw naming('Stores › Inventory › Stocks', err);
  }
  try {
    return await catalog();
  } catch (err) {
    // From Magento 2.4.1, the products' own permission opens this one.
    throw naming('Stores › Settings › Configuration › Inventory Section', err);
  }
}

/**
 * Whether the store view's website sells each product now, by product id, as
 * its product pages say it: from any warehouse it ships from, on backorder, or
 * with stock not tracked. A product it doesn't sell has no row, and a SKU
 * written in another case is another product's, there and on those pages.
 */
async function readWebsiteStock(request, storeUrl, token, website, products) {
  const websites = await get(request, storeUrl, token, 'store/websites');
  const code = Array.isArray(websites) && text(websites.find((w) => w?.id === website)?.code);
  if (!code) throw new FeedFormatError(STOCK_ERROR);
  const path = `inventory/dump-stock-index-data/website/${encodeURIComponent(code)}`;
  const rows = await get(request, storeUrl, token, path);
  if (!Array.isArray(rows)) throw new FeedFormatError(STOCK_ERROR);
  const bySku = new Map(rows.map((row) => [row?.sku, row?.is_salable === true]));
  return new Map(products.map((p) => [String(p.id), bySku.get(p.sku)]));
}

/** One page of the catalog's own stock. Every quantity Magento can keep is under 100 million. */
async function readStockPage(request, storeUrl, token, page, pageSize) {
  const data = await get(request, storeUrl, token, 'stockItems/lowStock/', {
    scopeId: 0,
    qty: 1e8,
    pageSize,
    currentPage: page,
    fields: 'items[product_id,is_in_stock],total_count',
  });
  if (!Number.isInteger(data?.total_count)) throw new FeedFormatError(STOCK_ERROR);
  return data;
}

/** Whether each product is in stock in the catalog's own stock, by product id. */
async function readCatalogStock(request, storeUrl, token, products) {
  const stock = new Map();
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await readStockPage(request, storeUrl, token, page, STOCK_PER_PAGE);
    const rows = Array.isArray(data.items) ? data.items : [];
    for (const row of rows) stock.set(String(row?.product_id), row?.is_in_stock === true);
    // No rows where the total says there are some: reading on would miss them.
    if (!rows.length && (page - 1) * STOCK_PER_PAGE < data.total_count) {
      throw new FeedFormatError(STOCK_ERROR);
    }
    if (page * STOCK_PER_PAGE >= data.total_count) break;
  }
  // The list leaves out products saved without a quantity, so ask about each.
  // One the store can't find, or past the most we ask about, counts as in stock.
  const unlisted = products.filter((p) => !stock.has(String(p.id)));
  for (const [n, { id, sku }] of unlisted.entries()) {
    let item;
    if (n < MAX_ASKED) {
      const path = `stockItems/${encodeURIComponent(sku)}`;
      item = await get(request, storeUrl, token, path).catch((err) => {
        if (!notFound(err)) throw err;
      });
    }
    stock.set(String(id), item?.is_in_stock !== false);
  }
  return stock;
}

/** Category paths by id, from the tree: "Gear > Bags". The root and the store's root are left out. */
async function readCategories(request, storeUrl, token) {
  const tree = await get(request, storeUrl, token, 'categories');
  const paths = new Map();
  const walk = (node, names) => {
    if (!node || typeof node !== 'object') return;
    const name = text(node.name);
    const keep = node.level >= 2 && name && node.is_active !== false;
    const here = keep ? [...names, name] : names;
    if (keep) paths.set(String(node.id), here.join(' > '));
    // An inactive category hides its children on the storefront too.
    if (node.level >= 2 && !keep) return;
    for (const child of Array.isArray(node.children_data) ? node.children_data : []) {
      walk(child, here);
    }
  };
  walk(tree, []);
  return paths;
}

/** A product's custom attribute value by code. */
function attr(product, code) {
  const found = (Array.isArray(product.custom_attributes) ? product.custom_attributes : []).find(
    (a) => a?.attribute_code === code,
  );
  return found?.value;
}

/** Option labels by attribute code and option id, for the codes the products use. */
async function readOptionLabels(request, storeUrl, token, products) {
  const used = Object.keys(OPTION_ATTRIBUTES).filter((code) =>
    products.some((p) => {
      const value = attr(p, code);
      return value != null && value !== '';
    }),
  );
  const labels = {};
  for (const code of used) {
    let options;
    try {
      options = await get(request, storeUrl, token, `products/attributes/${code}/options`);
    } catch (err) {
      // A store without this attribute, or one that's a text field.
      if (err instanceof ConnectorHttpError && err.status === 404) continue;
      throw err;
    }
    labels[code] = new Map(
      (Array.isArray(options) ? options : []).flatMap((o) =>
        o && o.value != null && text(o.label) ? [[String(o.value), text(o.label)]] : [],
      ),
    );
  }
  return labels;
}

/** An option attribute's label: ids turned into labels, a multiselect's joined. */
function optionLabel(product, code, labels) {
  const value = attr(product, code);
  if (value == null || value === '') return undefined;
  const names = String(value)
    .split(',')
    .map((id) => labels[code]?.get(id.trim()) ?? (/^\d+$/.test(id.trim()) ? undefined : id.trim()))
    .filter(Boolean);
  return names.length ? names.join(', ') : undefined;
}

/** HTML descriptions are stored as text in the shared catalog. */
function plainText(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return load(value).text().replace(/\s+/g, ' ').trim().slice(0, 20000) || undefined;
}

/** The product's images, main image first, as full addresses. */
function imagesOf(product, media) {
  if (!media) return [];
  const entries = (
    Array.isArray(product.media_gallery_entries) ? product.media_gallery_entries : []
  )
    .filter((e) => e && !e.disabled && (e.media_type ?? 'image') === 'image' && text(e.file))
    .sort(
      (a, b) =>
        Number((b.types ?? []).includes('image')) - Number((a.types ?? []).includes('image')) ||
        (a.position ?? 0) - (b.position ?? 0),
    );
  const base = `${media}catalog/product/`;
  return [...new Set(entries.map((e) => base + e.file.replace(/^\/+/, '')))];
}

function priceText(amount, currency) {
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  return currency ? `${money.format(amount)} ${currency}` : money.format(amount);
}

/** The special price, when it's on today and lower than the price. */
function salePrice(product, price, today) {
  const special = Number(attr(product, 'special_price'));
  if (!Number.isFinite(special) || special <= 0 || !(special < price)) return undefined;
  // Dates are "2026-12-01 00:00:00" in the store's time zone; the day is enough.
  const day = (value) => (typeof value === 'string' ? value.slice(0, 10) : undefined);
  const from = day(attr(product, 'special_from_date'));
  const to = day(attr(product, 'special_to_date'));
  if ((from && from > today) || (to && to < today)) return undefined;
  return special;
}

/**
 * What a shopper picks in a bundle or a grouped product: for each choice, the
 * links of the parts to take one of. A bundle's choices are its required
 * options, or all its parts as one when it requires none. A grouped product is
 * one choice between its products.
 */
function choicesOf(product) {
  if (product.type_id === 'grouped') {
    const links = (product.product_links ?? []).filter((l) => l?.link_type === 'associated');
    return [{ required: true, links: links.map((l) => ({ sku: l.linked_product_sku })) }];
  }
  const options = (product.extension_attributes?.bundle_product_options ?? []).map((o) => ({
    required: o?.required === true,
    links: o?.product_links ?? [],
  }));
  const required = options.filter((o) => o.required);
  return required.length ? required : [{ required: false, links: options.flatMap((o) => o.links) }];
}

/**
 * A product's price, its sale price and whether its parts can be bought. A
 * bundle or a grouped product costs what its cheapest parts in stock do, the
 * price the store shows as "From" or "Starting at". A bundle with a fixed price
 * costs that, and what the parts add to it. The lowest price and the lowest
 * sale price can come from two parts, as in Magento. One that needs a sold-out
 * part can't be bought, and keeps that part in its price.
 */
function offerOf(product, { bySku, inStock, today }) {
  const price = Number(product.price);
  const isBundle = product.type_id === 'bundle';
  if (!isBundle && product.type_id !== 'grouped') {
    return { price, sale: salePrice(product, price, today), available: true };
  }
  const fixed = isBundle && Number(attr(product, 'price_type')) === 1;
  // A bundle's special price isn't an amount but the percentage that's left to pay.
  const paid = isBundle ? (salePrice(product, 100, today) ?? 100) / 100 : 1;
  const costOf = ({ link, part }) => {
    const qty = Number(link.qty) || 1;
    // To a fixed price, a part adds an amount or a percentage of that price.
    const list = fixed
      ? (Number(link.price) || 0) * (link.price_type === 1 ? price / 100 : 1)
      : Number(part.price) || 0;
    const special = fixed ? undefined : salePrice(part, list, today);
    return { full: cents(list) * qty, now: cents((special ?? list) * paid) * qty };
  };

  let full = fixed ? price : 0;
  let now = full * paid;
  let available = true;
  for (const { required, links } of choicesOf(product)) {
    // A disabled part isn't in the product list, nor offered in the store.
    const parts = links
      .map((link) => ({ link, part: bySku.get(link?.sku) }))
      .filter(({ part }) => part);
    const salable = parts.filter(({ part }) => inStock(part));
    if (!salable.length) available = false;
    // An optional part changes nothing about the price a fixed one starts at.
    if (!parts.length || (fixed && !required)) continue;
    const costs = (salable.length ? salable : parts).map(costOf);
    full += Math.min(...costs.map((c) => c.full));
    now += Math.min(...costs.map((c) => c.now));
  }
  return { price: cents(full), sale: cents(now), available };
}

/** The storefront link: the product's URL key and the store's suffix. */
function linkOf(product, links, suffix) {
  if (!links) return undefined;
  const key = text(attr(product, 'url_key'));
  return key
    ? `${links}${encodeURI(key)}${suffix}`
    : `${links}catalog/product/view/id/${product.id}`;
}

function categoriesOf(product, categories) {
  const links = product.extension_attributes?.category_links;
  const ids = Array.isArray(links)
    ? links.map((l) => l?.category_id)
    : [attr(product, 'category_ids')].flat();
  return [...new Set(ids.map((id) => categories.get(String(id))).filter(Boolean))].sort();
}

/** Every product's items: one per configurable child, one for each other product sold alone. */
function buildItems(products, { categories, labels, stock, config, suffix, today }) {
  const byId = new Map(products.filter((p) => p.id != null).map((p) => [String(p.id), p]));
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const childOf = new Map();
  for (const parent of products) {
    if (parent.type_id !== 'configurable') continue;
    for (const id of parent.extension_attributes?.configurable_product_links ?? []) {
      if (!childOf.has(String(id))) childOf.set(String(id), parent);
    }
  }
  const inStock = (product) => stock.get(String(product.id)) === true;
  const items = [];
  const errors = [];
  const append = (product, parent) => {
    const group = parent ?? product;
    const images = imagesOf(product, config.media);
    const groupImages = parent ? imagesOf(parent, config.media) : [];
    const all = [...new Set([...images, ...groupImages])];
    const { price, sale, available } = offerOf(product, { bySku, inStock, today });
    const { item, error } = toItem(
      {
        id: product.id == null ? undefined : String(product.id),
        item_group_id: String(group.id ?? ''),
        // The product's own name: the catalog names a product after its items' title.
        title: text(group.name),
        description: plainText(attr(group, 'description') ?? attr(group, 'short_description')),
        link: linkOf(group, config.links, suffix),
        image_link: all[0],
        additional_image_link: all.slice(1),
        brand:
          optionLabel(product, 'manufacturer', labels) ??
          optionLabel(group, 'manufacturer', labels),
        gtin: ['gtin', 'ean', 'upc', 'barcode']
          .map((code) => text(String(attr(product, code) ?? '')))
          .find(Boolean),
        sku: text(product.sku),
        mpn: text(String(attr(product, 'mpn') ?? '')),
        price: priceText(price, config.currency),
        sale_price: sale < price ? priceText(sale, config.currency) : undefined,
        availability:
          available && inStock(product) && (!parent || inStock(parent))
            ? 'in stock'
            : 'out of stock',
        color: optionLabel(product, 'color', labels),
        size: optionLabel(product, 'size', labels),
        material: optionLabel(product, 'material', labels),
        product_types: categoriesOf(group, categories),
      },
      items.length + errors.length + 1,
      'Item',
    );
    if (item) items.push(item);
    else errors.push(error);
  };

  for (const product of products) {
    if (product.type_id === 'configurable') {
      if (product.visibility === NOT_VISIBLE) continue;
      for (const id of product.extension_attributes?.configurable_product_links ?? []) {
        const child = byId.get(String(id));
        if (child && childOf.get(String(id)) === product) append(child, product);
      }
      continue;
    }
    // Sold under its configurable parent, or not sold on its own.
    if (childOf.has(String(product.id))) continue;
    if (product.visibility === NOT_VISIBLE) continue;
    append(product, null);
  }
  return { items, errors };
}

export default {
  kind: 'magento',
  label: 'Magento',
  fields: [
    {
      name: 'url',
      label: 'Store address',
      placeholder: 'https://shop.example',
      help: 'The address shoppers open. Ansvisor calls its REST API at /rest/V1.',
    },
    {
      name: 'accessToken',
      label: 'Access token',
      secret: true,
      help: 'In the Magento admin, open System › Extensions › Integrations, add an integration with access to Catalog › Inventory › Products and Categories, Stores › Settings › All Stores, Stores › Inventory › Stocks (if the store has it) and Stores › Attributes › Product, activate it and copy its Access Token. Ansvisor only reads with it.',
    },
    {
      name: 'urlSuffix',
      label: 'Product URL suffix (optional)',
      placeholder: '.html',
      help: 'Leave it empty for .html, Magento’s default. Type "none" if product addresses end without one. It is under Stores › Configuration › Catalog › Catalog › Search Engine Optimization.',
    },
  ],

  async connect(input, { request }) {
    const base = storeBase(input.url);
    const accessToken = String(input.accessToken ?? '').trim();
    if (!accessToken) throw new ConnectError("Paste the integration's access token.");
    const suffix = urlSuffix(input.urlSuffix);
    try {
      await storeConfig(request, base.url, accessToken);
      const page = await readPage(request, base.url, accessToken, 1, 1);
      if (!page || !Array.isArray(page.items)) throw new FeedFormatError(CATALOG_ERROR);
      await readStock(
        ConnectError,
        () =>
          get(request, base.url, accessToken, 'inventory/stocks', {
            'searchCriteria[pageSize]': 1,
          }),
        () => readStockPage(request, base.url, accessToken, 1, 1),
      );
    } catch (err) {
      if (err instanceof ConnectorHttpError && err.code === 'auth') {
        throw new ConnectError(
          'Magento refused the token. Check that the integration is active and can open Products, Categories, All Stores, Stocks and Product attributes, and copy its Access Token again. On Magento 2.4.4 or later, also set Stores › Configuration › Services › OAuth › Consumer Settings › "Allow OAuth Access Tokens to be used as standalone Bearer tokens" to Yes.',
        );
      }
      if (
        err instanceof FeedFormatError ||
        (err instanceof ConnectorHttpError && (err.status === 404 || err.code === 'bad_response'))
      ) {
        throw new ConnectError(
          "That address didn't answer like a Magento 2 store's REST API. Check the address, and that the store isn't in maintenance mode, then try again.",
        );
      }
      throw err;
    }
    return {
      account: base.account,
      url: base.url,
      // Not secret: kept with the token so the sync builds the same links.
      credentials: { accessToken, urlSuffix: suffix },
    };
  },

  async readCatalog(source, { request, credentials }) {
    const token = credentials.accessToken;
    const config = await storeConfig(request, source.url, token);
    const categories = await readCategories(request, source.url, token);
    const products = await readProducts(request, source.url, token);
    const labels = await readOptionLabels(request, source.url, token, products);
    const stock = await readStock(
      FeedFormatError,
      () => readWebsiteStock(request, source.url, token, config.website, products),
      () => readCatalogStock(request, source.url, token, products),
    );
    const { items, errors } = buildItems(products, {
      categories,
      labels,
      stock,
      config,
      suffix: credentials.urlSuffix ?? DEFAULT_URL_SUFFIX,
      today: new Date().toISOString().slice(0, 10),
    });
    return { items, errors, format: 'magento' };
  },
};
