import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * Trendyol (#1276): a seller's approved products and, from its orders, only
 * what the product needs (package id, dates, status, currency, totals and
 * line items). Written from Trendyol's seller API docs
 * (developers.trendyol.com, read 2026-12-24):
 *
 *   - `GET /integration/product/sellers/{sellerId}/products/approved`: one
 *     content (product) per row, its variants inside, with stock and prices.
 *     Paged by `page` and `size` (at most 100) up to page × size = 10,000,
 *     then by `nextPageToken`;
 *   - `GET /integration/order/sellers/{sellerId}/v2/orders`: shipment
 *     packages, between `startDate` and `endDate` (Unix ms, at most two weeks
 *     apart, at most a month back), ordered by their last change. One query
 *     answers at most 10,000 packages (pages 0 to 49 of 200).
 *
 * Every call signs in with HTTP Basic (API key and secret) and names the
 * seller in `User-Agent` ("<sellerId> - SelfIntegration"), which Trendyol
 * requires. Trendyol allows 50 calls to one endpoint in 10 seconds, and as
 * few as 30 order calls a minute for a small seller: the connector paces its
 * calls under both, and the HTTP client waits out a 429.
 *
 * Packages carry the buyer's name, e-mail, national id, tax number and
 * addresses. None of it leaves `normalizedOrder`: the shared writer
 * (lib/catalog/orders.js) gets an allowlist, and a raw package never
 * outlives its page.
 */

/** Trendyol's production API. TRENDYOL_API_URL points a server at its stage one. */
export const API_ROOT = 'https://apigw.trendyol.com/integration';
const STAGE_ROOT = 'https://stageapigw.trendyol.com/integration';

export const PRODUCT_PAGE_SIZE = 100;
/** page × size Trendyol answers by page number; past it, by `nextPageToken`. */
export const PAGED_LIMIT = 10_000;
/** Product pages read at most: 100,000 products. */
export const MAX_PAGES = 1000;

export const ORDER_PAGE_SIZE = 200;
/** The last page one order query answers (10,000 packages). */
export const ORDER_LAST_PAGE = 49;
/** Order pages read in one sync at most; the next sync goes on from the last change read. */
export const ORDER_MAX_PAGES = 100;
/** How far back Trendyol answers orders, and the widest range one query may ask for. */
export const ORDER_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
export const ORDER_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const ORDER_OVERLAP_MS = 5 * 60 * 1000;

/**
 * The gap kept between two calls: under 50 in 10 seconds for products, and
 * 30 a minute for orders (Trendyol's smallest seller tier).
 */
export const PRODUCT_GAP_MS = 250;
export const ORDER_GAP_MS = 2_100;

/** Trendyol gives `orderDate` in Turkey's time (GMT+3) as if it were UTC. */
const ORDER_DATE_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Trendyol's prices carry no currency: its marketplace sells in lira. */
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

const idText = (value) => {
  const text = value == null ? '' : String(value).trim();
  return /^\d{1,20}$/.test(text) ? text : null;
};

const number = (value) => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** The API's root: production, or TRENDYOL_API_URL's stage address. */
export function apiRoot(env = process.env) {
  const configured = cleanText(env.TRENDYOL_API_URL, 200)?.replace(/\/+$/, '');
  return configured === STAGE_ROOT ? STAGE_ROOT : API_ROOT;
}

function sellerIdOf(value) {
  const id = idText(value);
  if (!id) {
    throw new ConnectError(
      'Type your Trendyol seller ID: the number in Account › Integration information.',
    );
  }
  return id;
}

/** The key and secret go in the Authorization header, never in the address. */
function headers(credentials) {
  const key = String(credentials?.apiKey ?? '');
  const secret = String(credentials?.apiSecret ?? '');
  return {
    authorization: `Basic ${Buffer.from(`${key}:${secret}`, 'utf8').toString('base64')}`,
    'user-agent': `${credentials?.sellerId} - SelfIntegration`,
  };
}

function productsUrl(sellerId) {
  return `${apiRoot()}/product/sellers/${sellerId}/products/approved`;
}

function ordersUrl(sellerId) {
  return `${apiRoot()}/order/sellers/${sellerId}/v2/orders`;
}

/** Trendyol's attribute names for a variant's color, size and material, Turkish or English. */
const OPTION_NAMES = {
  color: new Set(['renk', 'color', 'colour', 'web color']),
  size: new Set(['beden', 'size', 'boyut', 'ebat', 'numara']),
  material: new Set(['materyal', 'material', 'kumaş', 'kumas', 'malzeme']),
};

function optionsOf(attributes) {
  const values = {};
  for (const attribute of Array.isArray(attributes) ? attributes : []) {
    const name = String(attribute?.attributeName ?? '')
      .trim()
      .toLocaleLowerCase('tr');
    const value = cleanText(
      attribute?.attributeValue ?? attribute?.attributeValues?.[0]?.attributeValue,
      300,
    );
    if (!value) continue;
    for (const [field, names] of Object.entries(OPTION_NAMES)) {
      if (names.has(name) && !values[field]) values[field] = value;
    }
  }
  return values;
}

/** The product page, without the seller and campaign parameters Trendyol adds. */
function pageUrl(value) {
  try {
    const url = new URL(String(value ?? ''));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    return `${url.origin}${url.pathname}`;
  } catch {
    return undefined;
  }
}

function availabilityOf(variant) {
  const quantity = number(variant?.stock?.quantity ?? variant?.quantity);
  if (variant?.onSale === false || variant?.locked === true) return 'out of stock';
  if (quantity !== null && quantity <= 0) return 'out of stock';
  return 'in stock';
}

/** A variant that isn't on Trendyol any more: not a live product. */
function isGone(variant) {
  return variant?.archived === true || variant?.blacklisted === true;
}

/** One variant as the catalog's feed attributes (lib/feeds/item.js). */
function attributesOf(content, variant) {
  const contentId = idText(content?.contentId);
  const price = number(variant?.price?.listPrice ?? variant?.listPrice);
  const sale = number(variant?.price?.salePrice ?? variant?.salePrice);
  const listPrice = price ?? sale;
  const images = (Array.isArray(content?.images) ? content.images : [])
    .map((image) => cleanText(image?.url, 2048))
    .filter(Boolean);
  const options = { ...optionsOf(content?.attributes), ...optionsOf(variant?.attributes) };
  const barcode = cleanText(variant?.barcode, 300);
  const category = cleanText(content?.category?.name ?? content?.categoryName, 750);

  return {
    // The barcode names a variant everywhere at Trendyol, orders included.
    id: barcode ?? idText(variant?.variantId) ?? undefined,
    item_group_id: contentId ?? undefined,
    title: cleanText(content?.title) ?? undefined,
    description: cleanText(content?.description, 20000) ?? undefined,
    link: pageUrl(variant?.productUrl),
    image_link: images[0],
    additional_image_link: images.slice(1, 21),
    brand: cleanText(content?.brand?.name ?? content?.brand, 300) ?? undefined,
    gtin: barcode && /^\d{8,14}$/.test(barcode) ? barcode : undefined,
    sku: cleanText(variant?.stockCode, 300) ?? undefined,
    mpn: cleanText(content?.productMainId, 300) ?? undefined,
    price: listPrice === null ? undefined : `${money.format(listPrice)} ${CURRENCY}`,
    sale_price:
      sale !== null && listPrice !== null && sale < listPrice
        ? `${money.format(sale)} ${CURRENCY}`
        : undefined,
    availability: availabilityOf(variant),
    color: options.color,
    size: options.size,
    material: options.material,
    product_type: category ?? undefined,
    // The number in the product page's `-p-<id>`: what an AI answer links.
    marketplace_item_id: contentId ?? undefined,
  };
}

/** One page of products, or a FeedFormatError. */
function contentOf(data) {
  if (!Array.isArray(data?.content)) {
    throw new FeedFormatError("Trendyol answered with a product list that couldn't be read.");
  }
  return data.content;
}

/**
 * Every approved product: by page number up to Trendyol's 10,000, then by
 * `nextPageToken`. A catalog that doesn't fit MAX_PAGES stops the sync,
 * since reading part of it would mark the rest removed.
 */
async function readContents(request, credentials) {
  const url = productsUrl(credentials.sellerId);
  const pace = pacer(PRODUCT_GAP_MS);
  const contents = [];
  let page = 0;
  let token = null;
  for (let read = 0; read < MAX_PAGES; read += 1) {
    await pace();
    const { data } = await request(url, {
      headers: headers(credentials),
      query: token
        ? { size: PRODUCT_PAGE_SIZE, nextPageToken: token }
        : { size: PRODUCT_PAGE_SIZE, page },
    });
    const content = contentOf(data);
    contents.push(...content);

    if (token) {
      const next = cleanText(data?.nextPageToken, 2000);
      if (!content.length || !next || next === token) return contents;
      token = next;
      continue;
    }
    const totalPages = number(data?.totalPages);
    if (!content.length || totalPages === null || page + 1 >= totalPages) return contents;
    if ((page + 2) * PRODUCT_PAGE_SIZE <= PAGED_LIMIT) {
      page += 1;
      continue;
    }
    token = cleanText(data?.nextPageToken, 2000);
    if (!token) {
      throw new FeedFormatError(
        'Trendyol listed more products than it let us read. Try syncing again.',
      );
    }
  }
  throw new FeedFormatError(
    `This Trendyol store has more than ${(MAX_PAGES * PRODUCT_PAGE_SIZE).toLocaleString('en-US')} products, more than one sync reads.`,
  );
}

function msDate(value, offset = 0) {
  const ms = number(value);
  if (ms === null || ms <= 0) return null;
  const date = new Date(ms - offset);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

const amount = (value) => {
  const parsed = number(value);
  return parsed === null ? 0 : Math.max(0, Math.round(parsed * 100) / 100);
};

/**
 * The only package fields allowed past the connector: never spread a raw
 * package. The docs name some fields two ways (the guide's sample and the
 * reference schema): both are read.
 */
function normalizedOrder(pkg) {
  const id = idText(pkg?.shipmentPackageId ?? pkg?.id);
  const placedAt = msDate(pkg?.orderDate, ORDER_DATE_OFFSET_MS);
  if (!id || !placedAt) return null;

  const lines = Array.isArray(pkg?.lines) ? pkg.lines : [];
  const currency = String(pkg?.currencyCode ?? lines[0]?.currencyCode ?? '')
    .trim()
    .toUpperCase();
  const items = [];
  for (const line of lines) {
    const lineId = idText(line?.lineId ?? line?.id);
    const contentId = idText(line?.contentId ?? line?.productCode);
    const quantity = Number(line?.quantity);
    if (!lineId || !contentId || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const unit = number(line?.lineUnitPrice ?? line?.price);
    const gross = unit !== null ? unit * quantity : number(line?.lineGrossAmount ?? line?.amount);
    const discount = number(line?.lineTotalDiscount ?? line?.discount) ?? 0;
    items.push({
      external_line_id: lineId,
      external_product_id: contentId,
      external_variation_id: cleanText(line?.barcode, 300),
      quantity,
      revenue: amount((gross ?? 0) - discount),
    });
  }

  return {
    external_id: id,
    placed_at: placedAt,
    modified_at: msDate(pkg?.lastModifiedDate),
    status: cleanText(pkg?.status ?? pkg?.shipmentPackageStatus, 50) ?? '',
    channel: 'trendyol',
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
    total: amount(pkg?.packageTotalPrice ?? pkg?.totalPrice),
    refunded_total: 0,
    items,
  };
}

export default {
  kind: 'trendyol',
  label: 'Trendyol',
  fields: [
    {
      name: 'sellerId',
      label: 'Seller ID',
      placeholder: '123456',
      help: 'In the Trendyol seller panel: Account › Integration information. Only the main (admin) user sees it.',
    },
    {
      name: 'apiKey',
      label: 'API key',
      secret: true,
      help: 'On the same page. Ansvisor only reads products and orders with it.',
    },
    {
      name: 'apiSecret',
      label: 'API secret',
      secret: true,
      help: 'On the same page, next to the API key. It is encrypted and never shown again.',
    },
  ],

  async connect(input, { request }) {
    const sellerId = sellerIdOf(input.sellerId);
    const apiKey = String(input.apiKey ?? '').trim();
    const apiSecret = String(input.apiSecret ?? '').trim();
    if (!apiKey) throw new ConnectError('Paste the Trendyol API key.');
    if (!apiSecret) throw new ConnectError('Paste the Trendyol API secret.');
    const credentials = { sellerId, apiKey, apiSecret };

    let data;
    try {
      ({ data } = await request(productsUrl(sellerId), {
        headers: headers(credentials),
        query: { page: 0, size: 1 },
      }));
    } catch (err) {
      if (err instanceof ConnectorHttpError && err.code === 'auth') {
        throw new ConnectError(
          'Trendyol refused this seller ID, key and secret. Copy all three again from Account › Integration information.',
        );
      }
      throw err;
    }
    if (!Array.isArray(data?.content)) {
      throw new ConnectError("Trendyol didn't answer with this seller's products. Try again.");
    }
    return {
      account: sellerId,
      label: `Trendyol ${sellerId}`,
      credentials,
    };
  },

  async readCatalog(_source, { request, credentials }) {
    const items = [];
    const errors = [];
    let row = 0;
    for (const content of await readContents(request, credentials)) {
      for (const variant of Array.isArray(content?.variants) ? content.variants : []) {
        if (isGone(variant)) continue;
        row += 1;
        const out = toItem(attributesOf(content, variant), row, 'Item');
        if (out.item) items.push(out.item);
        else errors.push(out.error);
      }
    }
    return { items, errors, format: 'trendyol' };
  },

  /**
   * Packages changed since `since`, oldest change first, in windows of at
   * most two weeks. A query that hits Trendyol's 10,000 goes on from its
   * last change; a sync that hits ORDER_MAX_PAGES stops there, and the next
   * one goes on from it.
   */
  async syncOrders(_source, { request, credentials, since = null, now = Date.now() }) {
    const url = ordersUrl(credentials.sellerId);
    const pace = pacer(ORDER_GAP_MS);
    const oldest = now - ORDER_LOOKBACK_MS + ORDER_OVERLAP_MS;
    const sinceMs = since ? Date.parse(since) : NaN;
    let start = Math.max(oldest, Number.isFinite(sinceMs) ? sinceMs - ORDER_OVERLAP_MS : oldest);
    const orders = [];
    let skipped = 0;
    let latest = null;
    let pages = 0;

    while (start < now) {
      const end = Math.min(start + ORDER_WINDOW_MS, now);
      let restartAt = null;
      for (let page = 0; page <= ORDER_LAST_PAGE; page += 1) {
        if (pages >= ORDER_MAX_PAGES) {
          return { orders, skipped, truncated: true, ...(latest ? { cursor: latest } : {}) };
        }
        await pace();
        pages += 1;
        const { data } = await request(url, {
          headers: headers(credentials),
          query: {
            startDate: start,
            endDate: end,
            page,
            size: ORDER_PAGE_SIZE,
            orderByField: 'PackageLastModifiedDate',
            orderByDirection: 'ASC',
          },
        });
        if (!Array.isArray(data?.content)) {
          throw new ConnectorHttpError(
            'bad_response',
            "Trendyol answered with an order list that couldn't be read.",
          );
        }
        // Only the normalized order outlives its page: the raw one carries the buyer.
        for (const pkg of data.content) {
          const modified = msDate(pkg?.lastModifiedDate);
          if (modified && (!latest || modified > latest)) latest = modified;
          const order = normalizedOrder(pkg);
          if (order) orders.push(order);
          else skipped += 1;
        }
        const totalPages = number(data.totalPages);
        if (!data.content.length || totalPages === null || page + 1 >= totalPages) break;
        // Trendyol's 10,000 reached: the window goes on from the last change read.
        if (page === ORDER_LAST_PAGE) {
          const next = latest ? Date.parse(latest) : NaN;
          restartAt = Number.isFinite(next) && next > start ? next : end;
        }
      }
      start = restartAt ?? end;
    }
    return { orders, skipped, truncated: false };
  },
};
