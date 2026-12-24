import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * n11 (#3772): a seller's products and, from its shipment packages, only
 * what the product needs (package id, dates, status, totals and line items).
 * Written from n11's REST API docs (developer.n11.com, read 2026-12-24),
 * which replaced its SOAP services for products (2024) and orders (2025):
 *
 *   - `GET https://api.n11.com/ms/product-query`: one row per stock code
 *     (SKU), grouped by `groupId`, paged by `page` and `size` (at most 250);
 *   - `GET https://api.n11.com/rest/delivery/v1/shipmentPackages`: packages
 *     between `startDate` and `endDate` (Unix ms, at most 15 days apart, from
 *     November 2024), by their last change when `orderByField=true`, 100 a
 *     page, 600 calls a minute.
 *
 * Every call sends the seller's `appKey` and `appSecret` headers.
 *
 * Packages carry the buyer's name, e-mail, national id, tax number, phone and
 * addresses. None of it leaves `normalizedOrder`: the shared writer
 * (lib/catalog/orders.js) gets an allowlist, and a raw package never
 * outlives its page.
 */

export const PRODUCTS_URL = 'https://api.n11.com/ms/product-query';
export const ORDERS_URL = 'https://api.n11.com/rest/delivery/v1/shipmentPackages';

export const PRODUCT_PAGE_SIZE = 250;
/** Product pages read at most: 250,000 products. */
export const MAX_PAGES = 1000;

export const ORDER_PAGE_SIZE = 100;
/** Order pages read in one sync at most; the next sync goes on from the last change read. */
export const ORDER_MAX_PAGES = 200;
/** How far back the first sync reads, and the widest range one query asks for (n11 allows 15 days). */
export const ORDER_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
export const ORDER_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const ORDER_OVERLAP_MS = 5 * 60 * 1000;

/** The gap kept between calls: well under n11's 600 order calls a minute. */
export const PAGE_GAP_MS = 250;

/** Statuses of a product live on n11; the rest (in approval, suspended, rejected…) aren't. */
const LIVE = new Set(['active']);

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

/** The key and secret go in headers, never in the address. */
function headers(credentials) {
  return {
    appkey: String(credentials?.appKey ?? ''),
    appsecret: String(credentials?.appSecret ?? ''),
  };
}

/** n11 names lira "TL"; the catalog keeps ISO codes. */
function currencyOf(value) {
  const code = String(value ?? '')
    .trim()
    .toUpperCase();
  if (!code || code === 'TL' || code === 'TRL') return 'TRY';
  return /^[A-Z]{3}$/.test(code) ? code : 'TRY';
}

const TR_LETTERS = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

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
 * The product page. The API gives none; n11's pages are
 * `/urun/<name>-<group id>`, the name ignored (merchant-detection.js reads
 * the same number from AI answers' links).
 */
function pageUrl(title, groupId) {
  return `https://www.n11.com/urun/${slugOf(title)}-${groupId}`;
}

const OPTION_NAMES = {
  brand: new Set(['marka', 'brand']),
  color: new Set(['renk', 'color', 'colour']),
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
      attribute?.attributeValue == null ? '' : String(attribute.attributeValue),
      300,
    );
    if (!value) continue;
    for (const [field, names] of Object.entries(OPTION_NAMES)) {
      if (names.has(name) && !values[field]) values[field] = value;
    }
  }
  return values;
}

function availabilityOf(product) {
  const quantity = number(product?.quantity);
  if (String(product?.saleStatus ?? '').toLowerCase() === 'out_of_stock') return 'out of stock';
  return quantity !== null && quantity <= 0 ? 'out of stock' : 'in stock';
}

/** One product row (a stock code) as the catalog's feed attributes. */
function attributesOf(product) {
  const id = idText(product?.n11ProductId);
  const groupId = idText(product?.groupId);
  const title = cleanText(product?.title);
  const currency = currencyOf(product?.currencyType);
  const list = number(product?.listPrice);
  const sale = number(product?.salePrice);
  const price = list ?? sale;
  const images = (Array.isArray(product?.imageUrls) ? product.imageUrls : [])
    .map((url) => cleanText(url, 2048))
    .filter(Boolean);
  const options = optionsOf(product?.attributes);
  const barcode = cleanText(product?.barcode == null ? '' : String(product.barcode), 50);
  return {
    id: id ?? undefined,
    item_group_id: groupId ?? cleanText(product?.productMainId, 300) ?? undefined,
    title: title ?? undefined,
    description: cleanText(product?.description, 20000) ?? undefined,
    link: title && groupId ? pageUrl(title, groupId) : undefined,
    image_link: images[0],
    additional_image_link: images.slice(1, 21),
    brand: options.brand,
    gtin: barcode && /^\d{8,14}$/.test(barcode) ? barcode : undefined,
    sku: cleanText(product?.stockCode, 300) ?? undefined,
    mpn: cleanText(product?.productMainId, 300) ?? undefined,
    price: price === null ? undefined : `${money.format(price)} ${currency}`,
    sale_price:
      sale !== null && price !== null && sale < price
        ? `${money.format(sale)} ${currency}`
        : undefined,
    availability: availabilityOf(product),
    color: options.color,
    size: options.size,
    material: options.material,
    // The number in the product page's `/urun/<name>-<id>`: what an AI answer links.
    marketplace_item_id: groupId ?? undefined,
  };
}

/** Every product, by page. A catalog that doesn't fit MAX_PAGES stops the sync. */
async function readProducts(request, credentials) {
  const pace = pacer(PAGE_GAP_MS);
  const products = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    await pace();
    const { data } = await request(PRODUCTS_URL, {
      headers: headers(credentials),
      query: { page, size: PRODUCT_PAGE_SIZE },
    });
    if (!Array.isArray(data?.content)) {
      throw new FeedFormatError("n11 answered with a product list that couldn't be read.");
    }
    products.push(...data.content);
    const totalPages = number(data.totalPages);
    if (
      !data.content.length ||
      data.last === true ||
      (totalPages !== null && page + 1 >= totalPages)
    ) {
      return products;
    }
  }
  throw new FeedFormatError(
    `This n11 store has more than ${(MAX_PAGES * PRODUCT_PAGE_SIZE).toLocaleString('en-US')} products, more than one sync reads.`,
  );
}

function msDate(value) {
  const ms = number(value);
  if (ms === null || ms <= 0) return null;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

const amount = (value) => {
  const parsed = number(value);
  return parsed === null ? 0 : Math.max(0, Math.round(parsed * 100) / 100);
};

/** The only package fields allowed past the connector: never spread a raw package. */
function normalizedOrder(pkg) {
  const packageId = idText(pkg?.id);
  const orderNumber = idText(pkg?.orderNumber);
  // A location-based delivery has no package id: its order number names it.
  const id = packageId ?? (orderNumber ? `order-${orderNumber}` : null);
  const histories = Array.isArray(pkg?.packageHistories) ? pkg.packageHistories : [];
  const created = histories.find(
    (entry) =>
      String(entry?.status ?? '')
        .trim()
        .toLowerCase() === 'created',
  );
  const modifiedAt = msDate(pkg?.lastModifiedDate);
  const placedAt = msDate(created?.createdDate) ?? modifiedAt;
  if (!id || !placedAt) return null;

  const items = [];
  let linesTotal = 0;
  for (const line of Array.isArray(pkg?.lines) ? pkg.lines : []) {
    const lineId = idText(line?.orderLineId);
    const productId = idText(line?.productId);
    const quantity = Number(line?.quantity);
    if (!lineId || !productId || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const invoiced = number(line?.sellerInvoiceAmount);
    const revenue =
      invoiced !== null
        ? invoiced
        : (number(line?.price) ?? 0) * quantity - (number(line?.totalSellerDiscountPrice) ?? 0);
    linesTotal += Math.max(0, revenue);
    items.push({
      external_line_id: lineId,
      external_product_id: productId,
      external_variation_id: cleanText(line?.stockCode, 300),
      quantity,
      revenue: amount(revenue),
    });
  }

  return {
    external_id: id,
    placed_at: placedAt,
    modified_at: modifiedAt,
    // n11's samples carry statuses with a stray leading space.
    status: cleanText(pkg?.shipmentPackageStatus, 50) ?? '',
    channel: 'n11',
    // n11's orders carry no currency: its marketplace sells in lira.
    currency: 'TRY',
    total: amount(pkg?.totalAmount ?? linesTotal),
    refunded_total: 0,
    items,
  };
}

export default {
  kind: 'n11',
  label: 'n11',
  fields: [
    {
      name: 'store',
      label: 'Store name',
      placeholder: 'acme',
      help: 'Your store’s name on n11, as in n11.com/magaza/<name>.',
    },
    {
      name: 'appKey',
      label: 'API key',
      secret: true,
      help: 'In the n11 seller panel (so.n11.com): My account › API accounts. Ansvisor only reads products and orders with it.',
    },
    {
      name: 'appSecret',
      label: 'API secret',
      secret: true,
      help: 'Paired with the API key. It is encrypted and never shown again.',
    },
  ],

  async connect(input, { request }) {
    const store = String(input.store ?? '')
      .trim()
      .toLowerCase();
    const appKey = String(input.appKey ?? '').trim();
    const appSecret = String(input.appSecret ?? '').trim();
    if (!/^[a-z0-9][a-z0-9._-]{1,99}$/.test(store)) {
      throw new ConnectError('Type your n11 store name, as in n11.com/magaza/<name>.');
    }
    if (!appKey) throw new ConnectError('Paste the n11 API key.');
    if (!appSecret) throw new ConnectError('Paste the n11 API secret.');
    const credentials = { appKey, appSecret };

    let data;
    try {
      ({ data } = await request(PRODUCTS_URL, {
        headers: headers(credentials),
        query: { page: 0, size: 1 },
      }));
    } catch (err) {
      if (err instanceof ConnectorHttpError && err.code === 'auth') {
        throw new ConnectError(
          'n11 refused this API key and secret. Copy both again from My account › API accounts.',
        );
      }
      throw err;
    }
    if (!Array.isArray(data?.content)) {
      throw new ConnectError("n11 didn't answer with this store's products. Try again.");
    }
    return {
      account: store,
      url: `https://www.n11.com/magaza/${encodeURIComponent(store)}`,
      label: cleanText(data.content[0]?.sellerNickname, 200) ?? store,
      credentials,
    };
  },

  async readCatalog(_source, { request, credentials }) {
    const items = [];
    const errors = [];
    let row = 0;
    for (const product of await readProducts(request, credentials)) {
      if (
        !LIVE.has(
          String(product?.status ?? '')
            .trim()
            .toLowerCase(),
        )
      )
        continue;
      row += 1;
      const out = toItem(attributesOf(product), row, 'Item');
      if (out.item) items.push(out.item);
      else errors.push(out.error);
    }
    return { items, errors, format: 'n11' };
  },

  /**
   * Packages changed since `since`, oldest change first, in windows of at
   * most two weeks; a sync that hits ORDER_MAX_PAGES stops there, and the
   * next one goes on from the last change read.
   */
  async syncOrders(_source, { request, credentials, since = null, now = Date.now() }) {
    const pace = pacer(PAGE_GAP_MS);
    const oldest = now - ORDER_LOOKBACK_MS + ORDER_OVERLAP_MS;
    const sinceMs = since ? Date.parse(since) : NaN;
    let start = Math.max(oldest, Number.isFinite(sinceMs) ? sinceMs - ORDER_OVERLAP_MS : oldest);
    const orders = [];
    let skipped = 0;
    let latest = null;
    let pages = 0;

    while (start < now) {
      const end = Math.min(start + ORDER_WINDOW_MS, now);
      for (let page = 0; ; page += 1) {
        if (pages >= ORDER_MAX_PAGES) {
          return { orders, skipped, truncated: true, ...(latest ? { cursor: latest } : {}) };
        }
        await pace();
        pages += 1;
        const { data } = await request(ORDERS_URL, {
          headers: headers(credentials),
          query: {
            startDate: start,
            endDate: end,
            page,
            size: ORDER_PAGE_SIZE,
            // By the package's last change, not the order's creation.
            orderByField: true,
            orderByDirection: 'ASC',
          },
        });
        if (!Array.isArray(data?.content)) {
          throw new ConnectorHttpError(
            'bad_response',
            "n11 answered with an order list that couldn't be read.",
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
        if (
          !data.content.length ||
          data.last === true ||
          (totalPages !== null && page + 1 >= totalPages)
        ) {
          break;
        }
      }
      start = end;
    }
    return { orders, skipped, truncated: false };
  },
};
