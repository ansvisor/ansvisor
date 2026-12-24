import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * Hepsiburada (#1276): a merchant's listings with their catalog details and,
 * from its packages, only what the product needs (package number, dates,
 * status, currency, totals and line items). Written from Hepsiburada's
 * seller API docs (developers.hepsiburada.com, read 2026-12-24):
 *
 *   - Listing API `GET /listings/merchantid/{merchantId}`: price, stock and
 *     state per listing (`hepsiburadaSku`), paged by `offset` and `limit`;
 *   - Catalog API `GET /product/api/products/all-products-of-merchant/{merchantId}`:
 *     name, brand, barcode, images, category and description per product,
 *     paged by `page` and `size` (at most 100), 180 calls a minute per IP;
 *   - Order API `GET /packages/merchantid/{merchantId}`: packages added
 *     between `begindate` and `enddate` (at most 24 hours apart), 10 a page
 *     by `offset`.
 *
 * Every call signs in with HTTP Basic (merchant id and service key) and sends
 * the integrator's name in `User-Agent`, which Hepsiburada requires. The
 * docs show test (SIT) hosts; production drops "-sit" from them.
 *
 * Packages carry the buyer's name, e-mail, phone, addresses, tax and national
 * id numbers. None of it leaves `normalizedOrder`: the shared writer
 * (lib/catalog/orders.js) gets an allowlist, and a raw package never
 * outlives its page.
 */

const HOSTS = {
  production: {
    listing: 'https://listing-external.hepsiburada.com',
    catalog: 'https://mpop.hepsiburada.com/product',
    orders: 'https://oms-external.hepsiburada.com',
  },
  test: {
    listing: 'https://listing-external-sit.hepsiburada.com',
    catalog: 'https://mpop-sit.hepsiburada.com/product',
    orders: 'https://oms-external-sit.hepsiburada.com',
  },
};

/** Hepsiburada's production hosts; HEPSIBURADA_ENV=test points a server at its SIT ones. */
export function hosts(env = process.env) {
  return String(env.HEPSIBURADA_ENV ?? '').trim() === 'test' ? HOSTS.test : HOSTS.production;
}

export const LISTING_PAGE_SIZE = 100;
export const PRODUCT_PAGE_SIZE = 100;
/** Pages read at most from either list: 100,000 listings. */
export const MAX_PAGES = 1000;

/** Hepsiburada answers 10 packages a page. */
export const ORDER_PAGE_SIZE = 10;
/** Package pages read in one sync at most; the next sync goes on from there. */
export const ORDER_MAX_PAGES = 300;
/** How far back the first sync reads, and the window one query asks for (at most 24 hours). */
export const ORDER_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
export const ORDER_WINDOW_MS = 6 * 60 * 60 * 1000;
const ORDER_OVERLAP_MS = 5 * 60 * 1000;

/** The gap kept between calls: under the catalog's 180 a minute per IP. */
export const PAGE_GAP_MS = 350;

/** Hepsiburada's prices: the API's listings carry no currency, and it sells in lira. */
const CURRENCY = 'TRY';

/** Waits between calls; tests replace `sleep`. */
export const pacing = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function pacer(gap) {
  let last = 0;
  return async () => {
    const wait = last + gap - Date.now();
    if (last && wait > 0) await pacing.sleep(wait);
    last = Date.now();
  };
}

const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const cleanText = (value, max = 1000) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

const number = (value) => {
  if (value == null || value === '') return null;
  const parsed = Number(typeof value === 'string' ? value.replace(',', '.') : value);
  return Number.isFinite(parsed) ? parsed : null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A Hepsiburada SKU: HBCV00002LJ9YU, HBV0000058C3H. */
const HB_SKU = /^[A-Z0-9]{4,40}$/;

const skuOf = (value) => {
  const text = cleanText(value == null ? '' : String(value), 40)?.toUpperCase();
  return text && HB_SKU.test(text) ? text : null;
};

/** The key goes in the Authorization header, never in the address. */
function headers(credentials) {
  const user = String(credentials?.merchantId ?? '');
  const key = String(credentials?.serviceKey ?? '');
  return {
    authorization: `Basic ${Buffer.from(`${user}:${key}`, 'utf8').toString('base64')}`,
    'user-agent': String(credentials?.userAgent ?? ''),
  };
}

const TR_LETTERS = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** A product page's slug, as Hepsiburada's own: lowercase ASCII words joined by dashes. */
function slugOf(name) {
  return (
    String(name ?? '')
      .toLocaleLowerCase('tr')
      .replace(/[çğıöşü]/g, (letter) => TR_LETTERS[letter])
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120)
      .replace(/-+$/, '') || 'urun'
  );
}

/**
 * The product page. The APIs give none; Hepsiburada's pages end in
 * `-p-<HBSKU>`, as its links in AI answers show (merchant-detection.js).
 */
function pageUrl(name, sku) {
  return `https://www.hepsiburada.com/${slugOf(name)}-p-${sku}`;
}

const OPTION_NAMES = {
  color: new Set(['renk', 'color', 'colour', 'web color']),
  size: new Set(['beden', 'size', 'boyut', 'ebat', 'numara']),
  material: new Set(['materyal', 'material', 'kumaş', 'kumas', 'malzeme']),
};

function optionsOf(product) {
  const values = {};
  for (const list of [product?.variantTypeAttributes, product?.baseAttributes]) {
    for (const attribute of Array.isArray(list) ? list : []) {
      const name = String(attribute?.name ?? '')
        .trim()
        .toLocaleLowerCase('tr');
      const value = cleanText(attribute?.value == null ? '' : String(attribute.value), 300);
      if (!value) continue;
      for (const [field, names] of Object.entries(OPTION_NAMES)) {
        if (names.has(name) && !values[field]) values[field] = value;
      }
    }
  }
  return values;
}

/** The price the buyer pays now: the lowest current campaign price, if under the list price. */
function salePriceOf(listing, price, now) {
  let best = null;
  for (const pricing of Array.isArray(listing?.pricings) ? listing.pricings : []) {
    const final = number(pricing?.finalPrice);
    if (final === null || final <= 0) continue;
    const start = pricing?.startDate ? Date.parse(pricing.startDate) : NaN;
    const end = pricing?.endDate ? Date.parse(pricing.endDate) : NaN;
    if (Number.isFinite(start) && start > now) continue;
    if (Number.isFinite(end) && end < now) continue;
    if (best === null || final < best) best = final;
  }
  return best !== null && price !== null && best < price ? best : null;
}

function availabilityOf(listing) {
  const stock = number(listing?.availableStock);
  if (
    listing?.isSalable === false ||
    listing?.isSuspended === true ||
    listing?.isLocked === true ||
    listing?.isFrozen === true
  ) {
    return 'out of stock';
  }
  return stock !== null && stock <= 0 ? 'out of stock' : 'in stock';
}

/** One listing, with its catalog product, as the catalog's feed attributes. */
function attributesOf(listing, product, sku, now) {
  const price = number(listing?.price) ?? number(product?.price);
  const sale = salePriceOf(listing, price, now);
  const images = (Array.isArray(product?.images) ? product.images : [])
    .map((image) => cleanText(typeof image === 'string' ? image : image?.url, 2048))
    .filter(Boolean);
  const name = cleanText(product?.productName);
  const barcode = cleanText(product?.barcode == null ? '' : String(product.barcode), 50);
  const options = optionsOf(product);
  return {
    id: sku,
    item_group_id: cleanText(product?.variantGroupId ?? listing?.variantGroupId, 300) ?? undefined,
    title: name ?? undefined,
    description: cleanText(product?.description, 20000) ?? undefined,
    link: name ? pageUrl(name, sku) : undefined,
    image_link: images[0],
    additional_image_link: images.slice(1, 21),
    brand: cleanText(product?.brand, 300) ?? undefined,
    gtin: barcode && /^\d{8,14}$/.test(barcode) ? barcode : undefined,
    sku: cleanText(listing?.merchantSku ?? product?.merchantSku, 300) ?? undefined,
    price: price === null ? undefined : `${money.format(price)} ${CURRENCY}`,
    sale_price: sale === null ? undefined : `${money.format(sale)} ${CURRENCY}`,
    availability: availabilityOf(listing),
    color: options.color,
    size: options.size,
    material: options.material,
    product_type: cleanText(product?.categoryName, 750) ?? undefined,
    // The `-p-<HBSKU>` of the product page: what an AI answer links.
    marketplace_item_id: sku,
  };
}

/** Every listing, by offset. A list that doesn't fit MAX_PAGES stops the sync. */
async function readListings(request, credentials, pace) {
  const url = `${hosts().listing}/listings/merchantid/${credentials.merchantId}`;
  const listings = [];
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    await pace();
    const { data } = await request(url, {
      headers: headers(credentials),
      query: { offset, limit: LISTING_PAGE_SIZE },
    });
    if (!Array.isArray(data?.listings)) {
      throw new FeedFormatError("Hepsiburada answered with a listing list that couldn't be read.");
    }
    listings.push(...data.listings);
    offset += data.listings.length;
    const total = number(data.totalCount);
    if (
      !data.listings.length ||
      (total !== null ? offset >= total : data.listings.length < LISTING_PAGE_SIZE)
    ) {
      return listings;
    }
  }
  throw new FeedFormatError(
    `This Hepsiburada store has more than ${(MAX_PAGES * LISTING_PAGE_SIZE).toLocaleString('en-US')} listings, more than one sync reads.`,
  );
}

/** Every catalog product, by page, keyed by its HBSKU. */
async function readProducts(request, credentials, pace) {
  const url = `${hosts().catalog}/api/products/all-products-of-merchant/${credentials.merchantId}`;
  const bySku = new Map();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    await pace();
    const { data } = await request(url, {
      headers: headers(credentials),
      query: { page, size: PRODUCT_PAGE_SIZE },
    });
    if (!Array.isArray(data?.data)) {
      throw new FeedFormatError("Hepsiburada answered with a product list that couldn't be read.");
    }
    for (const product of data.data) {
      const sku = skuOf(product?.hbSku);
      if (sku) bySku.set(sku, product);
    }
    const totalPages = number(data.totalPages);
    if (
      !data.data.length ||
      data.last === true ||
      (totalPages !== null && page + 1 >= totalPages)
    ) {
      return bySku;
    }
  }
  throw new FeedFormatError(
    `This Hepsiburada store has more than ${(MAX_PAGES * PRODUCT_PAGE_SIZE).toLocaleString('en-US')} products, more than one sync reads.`,
  );
}

const isoDate = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value.trim());
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

const amountOf = (money) => {
  const parsed = number(money?.amount ?? money);
  return parsed === null ? 0 : Math.max(0, Math.round(parsed * 100) / 100);
};

/** The only package fields allowed past the connector: never spread a raw package. */
function normalizedOrder(pkg) {
  const id =
    cleanText(pkg?.packageNumber == null ? '' : String(pkg.packageNumber), 300) ??
    cleanText(pkg?.id == null ? '' : String(pkg.id), 300);
  const lines = Array.isArray(pkg?.items) ? pkg.items : [];
  const placedAt = isoDate(pkg?.orderDate) ?? isoDate(lines[0]?.orderDate);
  if (!id || !placedAt) return null;

  const currency = String(pkg?.totalPrice?.currency ?? lines[0]?.totalPrice?.currency ?? '')
    .trim()
    .toUpperCase();
  const items = [];
  for (const line of lines) {
    const lineId = cleanText(line?.lineItemId == null ? '' : String(line.lineItemId), 300);
    const sku = skuOf(line?.hbSku ?? line?.sku);
    const quantity = Number(line?.quantity);
    if (!lineId || !sku || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const total =
      line?.totalPrice != null ? amountOf(line.totalPrice) : amountOf(line?.price) * quantity;
    items.push({
      external_line_id: lineId,
      external_product_id: sku,
      external_variation_id: null,
      quantity,
      revenue: Math.round(total * 100) / 100,
    });
  }

  return {
    external_id: id,
    placed_at: placedAt,
    modified_at: null,
    status: cleanText(pkg?.status, 50) ?? '',
    channel: 'hepsiburada',
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
    total: amountOf(pkg?.totalPrice),
    refunded_total: 0,
    items,
  };
}

/** Hepsiburada's dates in queries: ISO 8601 in UTC, to the second. */
const queryDate = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export default {
  kind: 'hepsiburada',
  label: 'Hepsiburada',
  fields: [
    {
      name: 'merchantId',
      label: 'Merchant ID',
      placeholder: '00000000-0000-0000-0000-000000000000',
      help: 'In the Hepsiburada merchant panel: My information › Integration, "Mağaza ID".',
    },
    {
      name: 'userAgent',
      label: 'Integrator user name',
      placeholder: 'acme_dev',
      help: 'The developer user listed under Integration › Integrator information › My integrators.',
    },
    {
      name: 'serviceKey',
      label: 'Service key',
      secret: true,
      help: 'Integration › Integrator information › My integrators › Service key. It is encrypted and never shown again.',
    },
  ],

  async connect(input, { request }) {
    const merchantId = String(input.merchantId ?? '')
      .trim()
      .toLowerCase();
    const userAgent = String(input.userAgent ?? '').trim();
    const serviceKey = String(input.serviceKey ?? '').trim();
    if (!UUID.test(merchantId)) {
      throw new ConnectError(
        'Paste your Hepsiburada merchant ID ("Mağaza ID"): it looks like 1a2b3c4d-…, in My information › Integration.',
      );
    }
    if (!/^[\w.@-]{2,100}$/.test(userAgent)) {
      throw new ConnectError('Type the integrator user name, as listed in My integrators.');
    }
    if (!serviceKey) throw new ConnectError('Paste the Hepsiburada service key.');
    const credentials = { merchantId, userAgent, serviceKey };

    let data;
    try {
      ({ data } = await request(`${hosts().listing}/listings/merchantid/${merchantId}`, {
        headers: headers(credentials),
        query: { offset: 0, limit: 1 },
      }));
    } catch (err) {
      if (err instanceof ConnectorHttpError && err.code === 'auth') {
        throw new ConnectError(
          'Hepsiburada refused this merchant ID, user name and service key. Check all three in My information › Integration.',
        );
      }
      throw err;
    }
    if (!Array.isArray(data?.listings)) {
      throw new ConnectError("Hepsiburada didn't answer with this store's listings. Try again.");
    }
    return {
      account: merchantId,
      label: 'Hepsiburada',
      credentials,
    };
  },

  async readCatalog(_source, { request, credentials, now = Date.now() }) {
    const pace = pacer(PAGE_GAP_MS);
    const listings = await readListings(request, credentials, pace);
    const products = await readProducts(request, credentials, pace);
    const items = [];
    const errors = [];
    const seen = new Set();
    let row = 0;
    for (const listing of listings) {
      const sku = skuOf(listing?.hepsiburadaSku);
      if (!sku || seen.has(sku)) continue;
      seen.add(sku);
      row += 1;
      const out = toItem(attributesOf(listing, products.get(sku), sku, now), row, 'Item');
      if (out.item) items.push(out.item);
      else errors.push(out.error);
    }
    return { items, errors, format: 'hepsiburada' };
  },

  /**
   * Packages added since `since`, oldest window first, six hours a query (the
   * API takes at most 24). A sync that hits ORDER_MAX_PAGES stops at the
   * window it was reading, and the next one reads that window again.
   */
  async syncOrders(_source, { request, credentials, since = null, now = Date.now() }) {
    const url = `${hosts().orders}/packages/merchantid/${credentials.merchantId}`;
    const pace = pacer(PAGE_GAP_MS);
    const oldest = now - ORDER_LOOKBACK_MS;
    const sinceMs = since ? Date.parse(since) : NaN;
    let start = Math.max(oldest, Number.isFinite(sinceMs) ? sinceMs - ORDER_OVERLAP_MS : oldest);
    const orders = [];
    let skipped = 0;
    let pages = 0;
    let first = true;

    while (start < now) {
      const end = Math.min(start + ORDER_WINDOW_MS, now);
      for (let offset = 0; ; offset += ORDER_PAGE_SIZE) {
        if (pages >= ORDER_MAX_PAGES) {
          // Read this window again next time; a first window too big to finish moves on.
          const cursor = new Date(first ? end : start).toISOString();
          return { orders, skipped, truncated: true, cursor };
        }
        await pace();
        pages += 1;
        const { data } = await request(url, {
          headers: headers(credentials),
          query: {
            begindate: queryDate(start),
            enddate: queryDate(end),
            offset,
            limit: ORDER_PAGE_SIZE,
          },
        });
        if (!Array.isArray(data)) {
          throw new ConnectorHttpError(
            'bad_response',
            "Hepsiburada answered with a package list that couldn't be read.",
          );
        }
        // Only the normalized order outlives its page: the raw one carries the buyer.
        for (const pkg of data) {
          const order = normalizedOrder(pkg);
          if (order) orders.push(order);
          else skipped += 1;
        }
        if (data.length < ORDER_PAGE_SIZE) break;
      }
      first = false;
      start = end;
    }
    return { orders, skipped, truncated: false };
  },
};
