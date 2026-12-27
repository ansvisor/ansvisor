import { load } from 'cheerio';
import { normalizeOptionName, optionKind } from '../../lib/catalog/variant-split.js';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * The Shopware 6 connector (#3493).
 *
 * Read over the store's own Admin API, signed in as an integration:
 *   - POST {store}/api/oauth/token: a token for the integration's access key,
 *     good for ten minutes;
 *   - POST {store}/api/search/sales-channel: the live sales channels and their
 *     domains. A domain is one shop address with its language and currency;
 *   - GET {store}/api/_proxy/store-api/{sales channel}/context: which price
 *     rules hold for a shopper without an account, and how the shop shows them
 *     a price;
 *   - POST {store}/api/_proxy/store-api/{sales channel}/product: the tax
 *     rates in that shopper's country, only when the shop's prices need them;
 *   - POST {store}/api/search/system-config: whether the shop hides what's
 *     sold out;
 *   - POST {store}/api/search/category: the categories of the shop's menu;
 *   - POST {store}/api/search/product: the products live in the sales channel.
 * The searches are POSTs because their filters go in the body; nothing is
 * changed. Nothing about customers or orders is read.
 *
 * A variant is a row of its own that leaves empty what it takes from its
 * product, which `sw-inheritance` fills in. A product with variants is sold
 * only as those: each one is an item under the product's id and name.
 */

/** Pages read at most of one list, so a store that pages forever can't hold the run. */
export const MAX_PAGES = 1000;
export const PER_PAGE = 100;

/** The store's default currency has this id in every Shopware, whichever currency it is. */
const DEFAULT_CURRENCY = 'b7d2554b0ce847cd82f3ac9bd1c0dfca';
/** Folders of the typed address searched for the API, for a store installed in one. */
const MAX_FOLDERS = 3;
/** Property groups that say what a product is made of, as normalizeOptionName spells them. */
const MATERIAL_NAMES = new Set([
  'material',
  'fabric',
  'stoff',
  'matiere',
  'materiale',
  'materiaal',
]);
const CATALOG_ERROR = "Shopware answered with a list that couldn't be read. Try syncing again.";
const IN_MAINTENANCE =
  'This shop is in maintenance mode, and Shopware gives no prices for it until it opens again.';

// The shared feed parser also accepts thousands separators. Give it an
// unambiguous decimal matching the catalog's two-place money columns.
const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const list = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

/** An address without what follows its path and without a last slash, or null when it isn't one. */
function plainAddress(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/** The address the person typed, or a ConnectError. It may be a page of the shop or its admin. */
function typedAddress(value) {
  const address = plainAddress(value);
  if (!address) {
    throw new ConnectError(
      "That isn't a Shopware store's address. Paste its HTTPS address, like https://shop.example.",
    );
  }
  if (!address.startsWith('https://')) {
    throw new ConnectError("The store's address must start with https://.");
  }
  return address;
}

/**
 * The Admin API at `apiUrl`, signed in again halfway through its token's
 * time: the other half is for a call that has to wait and try again.
 */
function adminApi(request, { apiUrl, clientId, clientSecret }) {
  let token;
  let renewAt = 0;

  async function signIn() {
    const { data } = await request(`${apiUrl}/api/oauth/token`, {
      method: 'POST',
      body: {
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      },
      idempotent: true,
    });
    token = text(data?.access_token);
    if (!token) {
      throw new ConnectorHttpError('bad_response', "Shopware's sign-in answered no token.");
    }
    const seconds = Number(data.expires_in) || 600;
    renewAt = Date.now() + (seconds / 2) * 1000;
  }

  async function call(path, { headers, ...options } = {}) {
    if (Date.now() >= renewAt) await signIn();
    const { data } = await request(`${apiUrl}/api/${path}`, {
      ...options,
      headers: { ...headers, authorization: `Bearer ${token}` },
    });
    return data;
  }

  return {
    apiUrl,
    signIn,
    get: (path, headers) => call(path, { headers }),
    // A POST that only reads: what to find goes in its body.
    find: (path, body, headers) => call(path, { method: 'POST', body, headers, idempotent: true }),
  };
}

/**
 * The API, signed in. It answers at the store's root, or in the folder a
 * store is installed in, but not in a language's folder: the typed address is
 * tried from its host down.
 */
async function findApi(request, typed, keys) {
  const { origin, pathname } = new URL(typed);
  const folders = pathname.split('/').filter(Boolean).slice(0, MAX_FOLDERS);
  let failed;
  for (let depth = 0; depth <= folders.length; depth += 1) {
    const apiUrl = [origin, ...folders.slice(0, depth)].join('/');
    const api = adminApi(request, { ...keys, apiUrl });
    try {
      await api.signIn();
      return api;
    } catch (err) {
      const answered =
        err instanceof ConnectorHttpError &&
        ['auth', 'http_error', 'bad_response'].includes(err.code);
      if (!answered) throw err;
      // What the root answered says the most, unless the key was refused further down.
      if (!failed || err.code === 'auth') failed = err;
    }
  }
  throw failed;
}

/** Every row of a search, read page by page. */
async function readAll(api, entity, criteria, headers) {
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const answer = await api.find(
      `search/${entity}`,
      { ...criteria, page, limit: PER_PAGE, 'total-count-mode': 1 },
      headers,
    );
    if (!Array.isArray(answer?.data) || !Number.isInteger(answer.total)) {
      throw new FeedFormatError(CATALOG_ERROR);
    }
    rows.push(...list(answer.data));
    if (page * PER_PAGE >= answer.total) return rows;
    // An empty page before the last one: reading on would drop the rest.
    if (!answer.data.length) throw new FeedFormatError(CATALOG_ERROR);
  }
  throw new FeedFormatError('This Shopware catalog has more pages than one sync reads.');
}

/** The web addresses of the live sales channels, those with https first. */
async function readDomains(api) {
  const channels = await readAll(api, 'sales-channel', {
    filter: [{ type: 'equals', field: 'active', value: true }],
    sort: [{ field: 'id' }],
    associations: { domains: { associations: { currency: {} } } },
    includes: {
      sales_channel: ['id', 'navigationCategoryId', 'maintenance', 'domains'],
      sales_channel_domain: ['url', 'languageId', 'currencyId', 'currency'],
      currency: ['id', 'isoCode', 'factor', 'itemRounding'],
    },
  });
  return channels
    .flatMap((channel) =>
      list(channel.domains).map((domain) => ({
        ...domain,
        channel,
        // A headless channel's may be a name only ("default.headless0").
        url: plainAddress(domain.url),
      })),
    )
    .filter((domain) => domain.url)
    .sort((a, b) => Number(b.url.startsWith('https:')) - Number(a.url.startsWith('https:')));
}

/**
 * The shop address the typed one belongs to: the longest one it starts with,
 * as Shopware matches a visit, with or without "www.". Without one (the shop
 * is only in folders, or on another host than its admin), the only one there is.
 */
function pickDomain(domains, typed) {
  const bare = (url) => `${url.replace(/^https?:\/\//, '')}/`;
  const withoutWww = (url) => bare(url).replace(/^www\./, '');
  for (const plain of [bare, withoutWww]) {
    const matching = domains.filter(({ url }) => plain(typed).startsWith(plain(url)));
    if (matching.length) {
      return matching.reduce((best, domain) =>
        plain(domain.url).length > plain(best.url).length ? domain : best,
      );
    }
  }
  const host = (url) => withoutWww(url).split('/')[0];
  const onHost = domains.filter(({ url }) => host(url) === host(typed));
  // An address with http and with https is one, and https comes first.
  const possible = (onHost.length ? onHost : domains).filter(
    ({ url }, i, all) => all.findIndex((other) => bare(other.url) === bare(url)) === i,
  );
  if (!possible.length) {
    throw new ConnectError(
      'None of the active sales channels in this Shopware has a web address. Add a domain to the sales channel, then connect it again.',
    );
  }
  if (possible.length === 1) return possible[0];
  // As it's typed here: with https.
  const urls = possible.slice(0, 5).map(({ url }) => url.replace(/^http:/, 'https:'));
  throw new ConnectError(
    `This Shopware has more than one shop address. Paste the one to read: ${urls.join(', ')}.`,
  );
}

/** The row for this sales channel, else the one for all of them. */
const forChannel = (rows, { channel }) =>
  rows.find((row) => row.salesChannelId === channel.id) ??
  rows.find((row) => row.salesChannelId == null);

const inLanguage = (domain) => ({ 'sw-language-id': domain.languageId });

/** What a shop answers for a shopper without an account, in its language and currency. */
const storeApi = (domain, path) => `_proxy/store-api/${domain.channel.id}/${path}`;

/**
 * Each tax's rate in the shopper's country. The integration may not read the
 * countries' rates, but the shop puts the one it used with a product's price.
 */
async function readTaxRates(api, domain, taxes) {
  const rates = new Map();
  for (const { id } of taxes) {
    const answer = await api.find(storeApi(domain, 'product'), {
      filter: [{ type: 'equals', field: 'taxId', value: id }],
      limit: 1,
      includes: {
        product: ['calculatedPrice'],
        calculated_price: ['taxRules'],
        cart_tax_rule: ['taxRate'],
      },
    });
    const [product] = list(answer?.elements);
    if (product) rates.set(id, product.calculatedPrice?.taxRules?.[0]?.taxRate);
  }
  return rates;
}

/**
 * What sets the price for a shopper without an account: the rules that hold,
 * first one first, whether it includes tax, and how it's rounded. `taxRates`
 * is set for a shop that works it out from the other price stored: the one
 * with tax from the one without, or the reverse.
 */
async function readPricing(api, domain) {
  const data = await api.get(storeApi(domain, 'context'), {
    ...inLanguage(domain),
    'sw-currency-id': domain.currencyId,
  });
  if (!Array.isArray(data?.context?.ruleIds)) throw new FeedFormatError(CATALOG_ERROR);
  const { ruleIds, taxState } = data.context;
  // A choice of the shop's since 6.7.17.
  const { displayGross, priceBasis } = data.currentCustomerGroup ?? {};
  const shown = displayGross ? 'gross' : 'net';
  const worksOut = priceBasis && priceBasis !== shown && taxState === shown;
  // Before 6.7 the answer is for the sales channel's own currency, whichever
  // is asked for: also which rules hold, when one depends on the currency.
  const forCurrency = data.currency?.id === domain.currencyId;
  return {
    rules: ruleIds,
    gross: taxState === 'gross',
    taxRates: worksOut ? await readTaxRates(api, domain, list(data.taxRules)) : null,
    // The shopper's country can round its own way, which 6.4 doesn't say.
    rounding: (forCurrency && data.itemRounding) || domain.currency.itemRounding,
  };
}

/** Whether the shop takes a product on clearance off its pages once it has run out. */
async function readHidesSoldOut(api, domain) {
  try {
    const settings = await readAll(api, 'system-config', {
      filter: [
        {
          type: 'equals',
          field: 'configurationKey',
          value: 'core.listing.hideCloseoutProductsWhenOutOfStock',
        },
      ],
      sort: [{ field: 'id' }],
      includes: { system_config: ['salesChannelId', 'configurationValue'] },
    });
    return forChannel(settings, domain)?.configurationValue === true;
  } catch (err) {
    // Before 6.4.2, View for Sales Channels doesn't let the integration read it.
    if (err instanceof ConnectorHttpError && err.code === 'auth') return false;
    throw err;
  }
}

/**
 * The categories in the shop's menu, with their paths, "Clothing > Men". A
 * hidden category hides those under it. One with a `stream` shows the
 * products of that dynamic product group, not the ones put in it.
 */
async function readCategories(api, domain) {
  const root = domain.channel.navigationCategoryId;
  const categories = await readAll(
    api,
    'category',
    {
      filter: [
        { type: 'equals', field: 'active', value: true },
        // `path` holds the ids above a category: "|root|clothing|".
        { type: 'contains', field: 'path', value: `|${root}|` },
      ],
      sort: [{ field: 'autoIncrement' }],
      includes: {
        category: ['id', 'path', 'translated', 'productAssignmentType', 'productStreamId'],
      },
    },
    inLanguage(domain),
  );
  const names = new Map(categories.map((c) => [c.id, text(c.translated?.name)]));
  return categories.flatMap(({ id, path, productAssignmentType, productStreamId }) => {
    const above = String(path).split('|').filter(Boolean);
    const branch = [...above.slice(above.indexOf(root) + 1), id].map((step) => names.get(step));
    const stream = productAssignmentType === 'product_stream' ? productStreamId : null;
    return branch.every(Boolean) ? [{ id, stream, path: branch.join(' > ') }] : [];
  });
}

/** What is asked of the products live in a sales channel. */
const productCriteria = (domain) => ({
  filter: [
    { type: 'equals', field: 'active', value: true },
    { type: 'equals', field: 'visibilities.salesChannelId', value: domain.channel.id },
  ],
  sort: [{ field: 'autoIncrement' }],
  associations: {
    manufacturer: {},
    cover: { associations: { media: {} } },
    media: { associations: { media: {} } },
    prices: {},
    categories: {},
    options: { associations: { group: {} } },
    properties: { associations: { group: {} } },
    seoUrls: {
      filter: [
        { type: 'equals', field: 'languageId', value: domain.languageId },
        { type: 'equals', field: 'isCanonical', value: true },
        { type: 'equals', field: 'isDeleted', value: false },
      ],
    },
  },
  includes: {
    product: [
      'id',
      'parentId',
      'childCount',
      'canonicalProductId',
      'translated',
      'productNumber',
      'manufacturerNumber',
      'ean',
      'manufacturer',
      'price',
      'prices',
      'taxId',
      'minPurchase',
      'stock',
      'availableStock',
      'available',
      'releaseDate',
      'restockTime',
      'cover',
      'media',
      'options',
      'properties',
      'categories',
      'streamIds',
      'seoUrls',
    ],
    product_manufacturer: ['translated'],
    product_media: ['position', 'media'],
    media: ['url', 'mimeType'],
    product_price: ['ruleId', 'quantityStart', 'quantityEnd', 'price'],
    category: ['id'],
    property_group_option: ['translated', 'group'],
    property_group: ['translated'],
    seo_url: ['salesChannelId', 'seoPathInfo'],
  },
});

const productHeaders = (domain) => ({ ...inLanguage(domain), 'sw-inheritance': '1' });

/** HTML descriptions are stored as text in the shared catalog. */
function plainText(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return load(value).text().replace(/\s+/g, ' ').trim().slice(0, 20000) || undefined;
}

/** To the nearest `step`. toFixed takes off the binary error that would round 409.49999999999994 steps down. */
const roundTo = (amount, step) => Math.round(Number((amount / step).toFixed(6))) * step;

/**
 * An amount as the shop rounds it: to the currency's decimals, then to its
 * smallest step (0.05 in many Swiss shops), which net prices can be left out
 * of.
 */
function roundedAmount(amount, { gross, rounding: { decimals, interval, roundForNet } }) {
  const rounded = roundTo(amount, 10 ** -decimals);
  return decimals <= 2 && (gross || roundForNet) ? roundTo(rounded, interval) : rounded;
}

/** What a stored price comes to for a shopper, with tax or without. */
function amountOf(price, taxId, { gross, taxRates }) {
  if (!taxRates) return gross ? price.gross : price.net;
  const withTax = 1 + taxRates.get(taxId) / 100;
  return gross ? price.net * withTax : price.gross / withTax;
}

/**
 * What a shopper without an account pays for the smallest amount they can
 * buy, and the price struck through beside it, if any. The first rule that
 * holds for them and has prices on the product decides, as in the shop;
 * without one, it's the product's own price.
 */
function pricesOf(product, pricing, currency) {
  const ruled = list(product.prices);
  const rule = pricing.rules.find((id) => ruled.some((row) => row.ruleId === id));
  const row = ruled
    .filter(({ ruleId }) => ruleId === rule)
    .sort((a, b) => a.quantityStart - b.quantityStart)
    .find(({ quantityEnd }) => (quantityEnd ?? Infinity) >= (product.minPurchase ?? 1));
  const prices = list(row ? row.price : product.price);
  // A price typed in the shop's currency, else the default currency's at its rate.
  const own = prices.find((price) => price.currencyId === currency.id);
  const found = own ?? prices.find((price) => price.currencyId === DEFAULT_CURRENCY);
  const rate = own ? 1 : currency.factor;
  const shown = (price) =>
    price ? roundedAmount(amountOf(price, product.taxId, pricing) * rate, pricing) : undefined;
  return { price: shown(found), listPrice: shown(found?.listPrice) };
}

const priceText = (amount, { isoCode }) =>
  Number.isFinite(amount) ? `${money.format(amount)} ${isoCode}` : undefined;

/**
 * What the shop's own product page says. A release date to come is a
 * pre-order. `available` is false only for a product on clearance that has
 * run out; any other stays on sale with no stock left, and one with a restock
 * time says when it's back.
 */
function availabilityOf(product, today) {
  if (Date.parse(product.releaseDate) > today) return 'preorder';
  if (product.available === false) return 'out of stock';
  const inStock = (product.availableStock ?? product.stock) >= (product.minPurchase ?? 1);
  return !inStock && product.restockTime ? 'backorder' : 'in stock';
}

/** The product's images, cover first. Its videos and 3D models are left out. */
function imagesOf(product) {
  const media = [...list(product.media)].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const files = [product.cover, ...media].map((entry) => entry?.media);
  return files.filter((file) => /^image\//.test(file?.mimeType ?? '')).map(({ url }) => url);
}

/** The product's page: its SEO address, or the plain one, which Shopware sends on to it. */
function linkOf(product, domain) {
  const seo = forChannel(list(product.seoUrls), domain);
  const path = text(seo?.seoPathInfo)?.replace(/^\/+/, '');
  return new URL(`${domain.url}/${path || `detail/${product.id}`}`).href;
}

/** Color, size and material: what a variant was picked by, else the product's properties. */
function attributesOf(product) {
  const found = {};
  for (const values of [product.options, product.properties]) {
    const named = {};
    for (const value of list(values)) {
      const group = value.group?.translated?.name;
      const field = MATERIAL_NAMES.has(normalizeOptionName(group)) ? 'material' : optionKind(group);
      const name = text(value.translated?.name);
      if (field && name) (named[field] ??= []).push(name);
    }
    // Sorted, as Shopware sends them in another order when the products around this one change.
    for (const [field, names] of Object.entries(named)) found[field] ??= names.sort().join(', ');
  }
  return { color: found.color, size: found.size, material: found.material };
}

/** The paths of the categories the shop shows a product in. */
function categoriesOf(product, categories) {
  const own = new Set(list(product.categories).map(({ id }) => id));
  const streams = new Set(product.streamIds);
  return categories
    .filter(({ id, stream }) => (stream ? streams.has(stream) : own.has(id)))
    .map(({ path }) => path);
}

/** Every product's items: one per variant, or one for a product without any. */
function buildItems(products, { domain, pricing, hidesSoldOut, categories, today }) {
  const byId = new Map(products.map((product) => [product.id, product]));
  // `childCount` comes from Shopware's queue, so it's late for a new product.
  const withVariants = new Set(products.map((product) => product.parentId));
  const isHidden = (product) => hidesSoldOut && product.available === false;
  const items = [];
  const errors = [];
  for (const product of products) {
    if (product.childCount > 0 || withVariants.has(product.id)) continue;
    if (isHidden(product)) continue;
    const parent = byId.get(product.parentId);
    // The one variant a shop may have picked as the page of them all.
    const main = byId.get(product.canonicalProductId);
    const images = imagesOf(product);
    const { price, listPrice } = pricesOf(product, pricing, domain.currency);
    const onSale = listPrice > price;
    const { item, error } = toItem(
      {
        id: product.id,
        item_group_id: product.parentId ?? product.id,
        // The product's own name: the catalog names a product after its items' titles.
        title: text(parent?.translated?.name) ?? text(product.translated?.name),
        description: plainText(product.translated?.description),
        link: linkOf(main && !isHidden(main) ? main : product, domain),
        image_link: images[0],
        additional_image_link: images.slice(1),
        brand: text(product.manufacturer?.translated?.name),
        gtin: text(product.ean),
        sku: text(product.productNumber),
        mpn: text(product.manufacturerNumber),
        price: priceText(onSale ? listPrice : price, domain.currency),
        sale_price: onSale ? priceText(price, domain.currency) : undefined,
        availability: availabilityOf(product, today),
        ...attributesOf(product),
        product_types: categoriesOf(product, categories),
      },
      items.length + errors.length + 1,
      'Item',
    );
    if (item) items.push(item);
    else errors.push(error);
  }
  return { items, errors };
}

/** A ConnectError for what the store answered, or the error itself when it says enough. */
function explain(err) {
  if (!(err instanceof ConnectorHttpError)) return err;
  if (err.code === 'auth') {
    return new ConnectError(
      'Shopware refused the access key. Copy the Access key ID and the Secret access key again. Without the secret, open the integration and press "Create new API key".',
    );
  }
  if (err.status >= 300 && err.status < 400) {
    return new ConnectError(
      'That address sends visitors on to another one. Open the shop in a browser and paste the address you end up on.',
    );
  }
  if (err.code === 'bad_response' || err.status < 500) {
    return new ConnectError(
      "That address didn't answer like a Shopware 6 store. Paste the address shoppers open, or the one its admin opens at.",
    );
  }
  return err;
}

/** Reads with one of the role's rights, and names the right when it's missing. */
async function withRight(name, read) {
  try {
    return await read();
  } catch (err) {
    if (err instanceof ConnectorHttpError && err.code === 'auth') {
      throw new ConnectError(
        `Shopware took the access key, but the integration can't read ${name}. In Settings › System › Users & permissions, tick View for Products and Sales Channels in its role.`,
      );
    }
    throw err;
  }
}

export default {
  kind: 'shopware',
  label: 'Shopware',
  fields: [
    {
      name: 'url',
      label: 'Store address',
      placeholder: 'https://shop.example',
      help: 'The address shoppers open. If each language or country has its own, paste the one to read, like https://shop.example/de.',
    },
    {
      name: 'clientId',
      label: 'Access key ID',
      placeholder: 'SWIA…',
      help: 'In the Shopware admin, open Settings › System › Users & permissions and create a role with View ticked for Products and Sales Channels only. Then add an integration under Settings › System › Integrations with that role, and leave Administrator off.',
    },
    {
      name: 'clientSecret',
      label: 'Secret access key',
      secret: true,
      help: 'Shown below the Access key ID. Copy it before you save the integration: Shopware shows it only once, and takes the keys only after you save.',
    },
  ],

  async connect(input, { request }) {
    const typed = typedAddress(input.url);
    const clientId = String(input.clientId ?? '').trim();
    const clientSecret = String(input.clientSecret ?? '').trim();
    if (!clientId || !clientSecret) {
      throw new ConnectError("Paste the integration's Access key ID and Secret access key.");
    }
    // Sales channels and people have keys too, which start otherwise. 6.4 answers 500 to one it can't place.
    if (!clientId.startsWith('SWIA')) {
      throw new ConnectError(
        "That isn't an integration's Access key ID, which starts with SWIA. Copy it from Settings › System › Integrations in the Shopware admin.",
      );
    }
    let api;
    try {
      api = await findApi(request, typed, { clientId, clientSecret });
    } catch (err) {
      throw explain(err);
    }
    const domain = await withRight('sales channels', async () => {
      const picked = pickDomain(await readDomains(api), typed);
      if (picked.channel.maintenance) {
        throw new ConnectError(`${IN_MAINTENANCE} Connect it then.`);
      }
      await readPricing(api, picked);
      return picked;
    });
    await withRight('products', () =>
      api.find(
        'search/product',
        { ...productCriteria(domain), page: 1, limit: 1 },
        productHeaders(domain),
      ),
    );
    return {
      account: domain.url.replace(/^https?:\/\//, ''),
      url: domain.url,
      credentials: { clientId, clientSecret, apiUrl: api.apiUrl },
    };
  },

  async readCatalog(source, { request, credentials }) {
    const api = adminApi(request, credentials);
    const domain = (await readDomains(api)).find(({ url }) => url === source.url);
    if (!domain) {
      throw new FeedFormatError(
        `No active sales channel in Shopware has the address ${source.url} any more. Connect the store again with its new address.`,
      );
    }
    if (domain.channel.maintenance) {
      throw new FeedFormatError(`${IN_MAINTENANCE} The next sync tries again.`);
    }
    const pricing = await readPricing(api, domain);
    const hidesSoldOut = await readHidesSoldOut(api, domain);
    const categories = await readCategories(api, domain);
    const products = await readAll(api, 'product', productCriteria(domain), productHeaders(domain));
    return {
      ...buildItems(products, { domain, pricing, hidesSoldOut, categories, today: Date.now() }),
      format: 'shopware',
    };
  },
};
