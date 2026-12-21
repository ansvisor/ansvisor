import { load } from 'cheerio';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';

const API_ORIGIN = 'https://api.squarespace.com';
const WEBSITE_URL = `${API_ORIGIN}/1.0/authorization/website`;
const STORE_PAGES_URL = `${API_ORIGIN}/1.0/commerce/store_pages`;
const PRODUCTS_URL = `${API_ORIGIN}/1.0/commerce/products`;

/** Pages read at most in one sync (up to 50 products per page). */
export const MAX_PAGES = 500;

const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const OPTION_FIELDS = {
  color: new Set(['color', 'colour', 'farbe', 'couleur', 'kleur', 'cor', 'renk']),
  size: new Set(['size', 'sizes', 'maat', 'groesse', 'grosse', 'taille', 'talla', 'beden']),
  material: new Set(['material', 'fabric', 'stoff', 'matiere', 'materiale']),
};

const cleanText = (value, max = 20000) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

function plainText(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return load(value).text().replace(/\s+/g, ' ').trim().slice(0, 20000) || undefined;
}

function authHeaders(credentials) {
  return { authorization: `Bearer ${credentials.apiKey}` };
}

function storeOriginOf(value) {
  const raw = cleanText(value, 2048);
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
    return null;
  }
  return url.origin;
}

function productLink(product, storeOrigin) {
  const raw = cleanText(product?.url, 2048);
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (storeOrigin && raw.startsWith('/') && !raw.startsWith('//')) {
    return `${storeOrigin}${raw}`;
  }
  return undefined;
}

function moneyText(amountObj) {
  if (!amountObj || typeof amountObj !== 'object') return undefined;
  const raw = amountObj.value;
  if (raw == null || String(raw).trim() === '') return undefined;
  const numeric = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(numeric) || numeric < 0) return undefined;
  const formatted = money.format(numeric);
  const currency = cleanText(amountObj.currency, 10)?.toUpperCase();
  return currency && /^[A-Z]{3}$/.test(currency) ? `${formatted} ${currency}` : formatted;
}

function normalizedOptionName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function variantOptions(attributes) {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return {};
  const values = {};
  for (const [rawKey, rawValue] of Object.entries(attributes)) {
    const key = normalizedOptionName(rawKey);
    const value = cleanText(rawValue == null ? '' : String(rawValue), 300);
    if (!key || !value) continue;
    for (const [field, names] of Object.entries(OPTION_FIELDS)) {
      if (names.has(key) && !values[field]) values[field] = value;
    }
  }
  return values;
}

function productImagesOf(product) {
  if (!Array.isArray(product?.images)) return [];
  return product.images
    .map((image, index) => ({
      url: cleanText(image?.url, 2048),
      order: Number.isFinite(image?.orderIndex) ? image.orderIndex : index,
      index,
    }))
    .filter((image) => image.url)
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map((image) => image.url);
}

function availabilityOf(product, variant) {
  const stock = variant?.stock;
  if (stock && typeof stock === 'object') {
    if (stock.unlimited === true) return 'in stock';
    if (stock.quantity != null && String(stock.quantity).trim() !== '') {
      const quantity = Number(stock.quantity);
      if (Number.isFinite(quantity)) {
        if (quantity > 0) return 'in stock';
        return stock.backordered === true ? 'backorder' : 'out of stock';
      }
    }
    return undefined;
  }
  if (product?.type === 'DIGITAL' || product?.type === 'GIFT_CARD' || product?.type === 'SERVICE') {
    return 'in stock';
  }
  return undefined;
}

/**
 * Reads a cursor-paginated Squarespace Commerce collection. Always builds the
 * URL locally against `api.squarespace.com` rather than following `nextPageUrl`
 * from the response, and fails closed if pagination is incomplete or hits the cap.
 */
async function* pages(ctx, endpoint, collectionKey, maxPages = MAX_PAGES) {
  let cursor = null;
  const seenCursors = new Set();

  for (let page = 0; page < maxPages; page += 1) {
    const { data } = await ctx.request(endpoint, {
      headers: authHeaders(ctx.credentials),
      ...(cursor ? { query: { cursor } } : {}),
    });
    if (!data || typeof data !== 'object' || !Array.isArray(data[collectionKey])) {
      throw new FeedFormatError(
        'Squarespace returned an incomplete catalog page. Try syncing again.',
      );
    }
    yield data[collectionKey];

    const paging = data.pagination;
    if (paging == null) return;
    if (typeof paging !== 'object' || Array.isArray(paging)) {
      throw new FeedFormatError(
        'Squarespace returned an incomplete catalog page. Try syncing again.',
      );
    }
    if (!paging.hasNextPage) return;

    const nextCursor = cleanText(paging.nextPageCursor, 2048);
    if (!nextCursor) {
      throw new FeedFormatError(
        'Squarespace returned an incomplete catalog page. Try syncing again.',
      );
    }
    if (seenCursors.has(nextCursor)) {
      throw new FeedFormatError(
        'Squarespace returned a repeated pagination cursor. Try syncing again.',
      );
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  throw new FeedFormatError('This Squarespace catalog exceeds the page limit.');
}

async function readStorePages(ctx) {
  const storePages = new Map();
  try {
    for await (const page of pages(ctx, STORE_PAGES_URL, 'storePages')) {
      for (const storePage of page) {
        const id = cleanText(storePage?.id == null ? '' : String(storePage.id), 200);
        if (id) storePages.set(id, storePage);
      }
    }
  } catch (err) {
    if (err?.status === 404) return storePages;
    throw err;
  }
  return storePages;
}

function appendItem(attributes, items, errors) {
  const out = toItem(attributes, items.length + errors.length + 1, 'Item');
  if (out.item) items.push(out.item);
  else errors.push(out.error);
}

function appendProduct(product, storePages, storeOrigin, items, errors) {
  if (!product || typeof product !== 'object' || Array.isArray(product)) {
    throw new FeedFormatError('Squarespace returned a malformed product entry. Try syncing again.');
  }
  if (product.isVisible === false) return;

  const storePageId = cleanText(
    product.storePageId == null ? '' : String(product.storePageId),
    200,
  );
  const storePage = storePageId ? storePages.get(storePageId) : null;
  if (storePage && storePage.isEnabled === false) return;

  const category = cleanText(storePage?.title, 750);
  const productTypes = category ? [category] : [];
  const title = cleanText(product.name, 1000) ?? undefined;
  const description = plainText(product.description);
  const link = productLink(product, storeOrigin);
  const images = productImagesOf(product);
  const variants = Array.isArray(product.variants) ? product.variants : [];

  if (variants.length > 0) {
    for (const variant of variants) {
      const options = variantOptions(variant?.attributes);
      const pricing = variant?.pricing ?? product.pricing;
      const primaryImage = cleanText(variant?.image?.url, 2048) ?? images[0];
      appendItem(
        {
          id: variant?.id == null ? undefined : String(variant.id),
          item_group_id: product.id == null ? undefined : String(product.id),
          title,
          description,
          link,
          image_link: primaryImage ?? undefined,
          additional_image_link: images.filter((url) => url !== primaryImage),
          sku: cleanText(variant?.sku, 300) ?? undefined,
          gtin: cleanText(variant?.gtin, 50) ?? undefined,
          mpn: cleanText(variant?.mpn, 300) ?? undefined,
          price: moneyText(pricing?.basePrice),
          sale_price: pricing?.onSale === true ? moneyText(pricing?.salePrice) : undefined,
          availability: availabilityOf(product, variant),
          color: options.color,
          size: options.size,
          material: options.material,
          product_types: productTypes,
        },
        items,
        errors,
      );
    }
    return;
  }

  // Digital products (and any single-offer product without variants) carry pricing at product level.
  appendItem(
    {
      id: product.id == null ? undefined : String(product.id),
      title,
      description,
      link,
      image_link: images[0],
      additional_image_link: images.slice(1),
      price: moneyText(product.pricing?.basePrice),
      sale_price:
        product.pricing?.onSale === true ? moneyText(product.pricing?.salePrice) : undefined,
      availability: availabilityOf(product, null),
      product_types: productTypes,
    },
    items,
    errors,
  );
}

export default {
  kind: 'squarespace',
  label: 'Squarespace',
  fields: [
    {
      name: 'apiKey',
      label: 'Commerce API key',
      secret: true,
      help: 'Settings › Developer Tools › Developer API Keys in Squarespace (requires a Commerce plan). Create a key with Products set to Read Only.',
    },
  ],

  async connect(input, { request }) {
    const apiKey = String(input?.apiKey ?? '').trim();
    if (!apiKey) throw new ConnectError('Paste the Squarespace Commerce API key.');

    const headers = authHeaders({ apiKey });
    const { data: website } = await request(WEBSITE_URL, { headers });
    if (!website || typeof website !== 'object' || Array.isArray(website)) {
      throw new ConnectError(
        "Squarespace didn't return site details for that API key. Check the key and try again.",
      );
    }

    const url = storeOriginOf(website.url);
    const host = url ? new URL(url).host.toLowerCase() : null;
    const account =
      host ??
      cleanText(website.siteId == null ? '' : String(website.siteId), 200) ??
      cleanText(website.id == null ? '' : String(website.id), 200);
    if (!account) {
      throw new ConnectError(
        "Squarespace didn't return site details for that API key. Check the key and try again.",
      );
    }

    let productsRes;
    try {
      productsRes = await request(PRODUCTS_URL, { headers });
    } catch (err) {
      if (err?.code === 'auth' && err?.status === 403) {
        throw new ConnectError(
          'This API key cannot read Squarespace products. Create a Commerce API key with Products set to Read Only (requires a Squarespace Commerce plan).',
        );
      }
      throw err;
    }

    if (!Array.isArray(productsRes?.data?.products)) {
      throw new ConnectError(
        "Squarespace didn't answer with a product list. Check the API key and try again.",
      );
    }

    return {
      account,
      url,
      label: cleanText(website.title, 200),
      credentials: { apiKey },
    };
  },

  async readCatalog(source, ctx) {
    const storeOrigin = storeOriginOf(source?.url);
    const storePages = await readStorePages(ctx);
    const items = [];
    const errors = [];

    for await (const page of pages(ctx, PRODUCTS_URL, 'products')) {
      for (const product of page) {
        appendProduct(product, storePages, storeOrigin, items, errors);
      }
    }

    return { items, errors, format: 'squarespace' };
  },
};
