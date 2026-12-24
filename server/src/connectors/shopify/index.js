import { load } from 'cheerio';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import {
  REMOVED_WORDS,
  SHOPIFY_API_VERSION,
  SHOP_DOMAIN,
  shopifyConfig,
} from '../../lib/shopify/config.js';
import { ShopifyGrantError, freshGrant } from '../../lib/shopify/tokens.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * Shopify (#1266): a store connected over OAuth (routes/shopify.js), its
 * catalog read with the Admin GraphQL API and the grant `read_products`.
 *
 *   - A small store is read page by page (PAGE_SIZE products a call).
 *   - A store with more than BULK_FROM active products is read with a bulk
 *     operation: Shopify writes the whole catalog to a JSONL file on its side,
 *     and the file is read line by line. Only one runs at a time per shop, so
 *     a read that finds one still running (a read before it ran out of time)
 *     waits for that one instead of starting another: the read resumes.
 *   - Each variant is a catalog item, grouped by its product. Collections are
 *     the categories. Draft and archived products aren't read.
 *
 * The access token goes only to the shop's own Admin API, never to the bulk
 * file's address. The grant expires hourly and is refreshed here, its new
 * pair kept at once (`ctx.saveCredentials`).
 */

export const PAGE_SIZE = 5;
export const PAGE_VARIANTS = 100;
export const MEDIA_PER_PRODUCT = 10;
export const COLLECTIONS_PER_PRODUCT = 10;
export const MAX_PAGES = 1000;
/** Above this many active products, a bulk operation reads the store. */
export const BULK_FROM = 500;
/** How long a read waits for a bulk operation before the next sync takes it up. */
export const BULK_WAIT_MS = 8 * 60 * 1000;
/** The largest bulk file read. */
export const BULK_MAX_BYTES = 150 * 1024 * 1024;
/** GraphQL calls tried again when Shopify throttles. */
const THROTTLE_RETRIES = 4;

const ACTIVE = 'status:active';

const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function graphqlUrl(shop) {
  if (!SHOP_DOMAIN.test(shop ?? '')) {
    throw new FeedFormatError('This Shopify source has no shop. Reconnect the store.');
  }
  return `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
}

/** A GraphQL call with the shop's token; throttling waits and tries again. */
export async function graphql(ctx, shop, query, variables = {}) {
  const sleep = ctx.sleep ?? sleepFor;
  for (let attempt = 0; ; attempt++) {
    const { data: body } = await ctx.request(graphqlUrl(shop), {
      method: 'POST',
      headers: { 'X-Shopify-Access-Token': ctx.token },
      body: { query, variables },
    });
    const errors = Array.isArray(body?.errors) ? body.errors : [];
    const throttled = errors.some((e) => e?.extensions?.code === 'THROTTLED');
    if (throttled && attempt < THROTTLE_RETRIES) {
      await sleep(2000 * 2 ** attempt);
      continue;
    }
    if (errors.some((e) => e?.extensions?.code === 'ACCESS_DENIED')) {
      throw new ConnectorHttpError('auth', 'Shopify refused the grant (ACCESS_DENIED)');
    }
    if (errors.length || !body?.data) {
      throw new FeedFormatError(
        throttled
          ? 'Shopify asked to wait. The next sync tries again.'
          : 'Shopify returned an answer that couldn’t be read. Try syncing again.',
      );
    }
    return body.data;
  }
}

const PRODUCT_FIELDS = `
  id
  handle
  title
  descriptionHtml
  vendor
  productType
  onlineStoreUrl`;

const VARIANT_FIELDS = `
  id
  title
  sku
  barcode
  price
  compareAtPrice
  availableForSale
  selectedOptions { name value }`;

export const SHOP_QUERY = `query Shop($q: String!) {
  shop { currencyCode primaryDomain { url } }
  productsCount(query: $q) { count }
}`;

export const PAGE_QUERY = `query Products($cursor: String, $q: String!) {
  products(first: ${PAGE_SIZE}, after: $cursor, query: $q, sortKey: ID) {
    pageInfo { hasNextPage endCursor }
    nodes {${PRODUCT_FIELDS}
      media(first: ${MEDIA_PER_PRODUCT}) { nodes { ... on MediaImage { image { url } } } }
      collections(first: ${COLLECTIONS_PER_PRODUCT}) { nodes { title } }
      variants(first: ${PAGE_VARIANTS}) { nodes {${VARIANT_FIELDS} } }
    }
  }
}`;

/** The bulk query: the same fields, every connection in full. */
export const BULK_QUERY = `{
  products(query: "${ACTIVE}") {
    edges { node {${PRODUCT_FIELDS}
      media { edges { node { ... on MediaImage { image { url } } } } }
      collections { edges { node { title } } }
      variants { edges { node {${VARIANT_FIELDS} } } }
    } }
  }
}`;

const START_BULK = `mutation Start($query: String!) {
  bulkOperationRunQuery(query: $query) {
    bulkOperation { id status }
    userErrors { field message }
  }
}`;

const CURRENT_BULK = `{
  currentBulkOperation(type: QUERY) { id status errorCode objectCount url query }
}`;

const gid = (id, type) => {
  const match = new RegExp(`^gid://shopify/${type}/(\\d+)$`).exec(String(id ?? ''));
  return match ? match[1] : null;
};

const plain = (html) => (html ? load(html).text().replace(/\s+/g, ' ').trim() : undefined);

const toMoney = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** A product's address on the store: its online store page, or the shop's domain and handle. */
function productLink(product, origin) {
  if (typeof product.onlineStoreUrl === 'string' && /^https:\/\//.test(product.onlineStoreUrl)) {
    return product.onlineStoreUrl;
  }
  return origin && product.handle
    ? `${origin}/products/${encodeURIComponent(product.handle)}`
    : undefined;
}

/**
 * A product's items, one a variant, added to `items` (or `errors`).
 *
 * @param {{ id: string, handle?: string, title: string, descriptionHtml?: string, vendor?: string, productType?: string, onlineStoreUrl?: string|null, images: string[], collections: string[], variants: object[] }} product
 */
export function appendProduct(product, { origin, currency }, items, errors) {
  const productId = gid(product.id, 'Product');
  const types = [...new Set(product.collections.filter(Boolean))].sort();
  if (product.productType && !types.includes(product.productType)) types.push(product.productType);
  const link = productLink(product, origin);
  const description = plain(product.descriptionHtml);
  const [image, ...more] = product.images;
  for (const variant of product.variants) {
    const options = Object.fromEntries(
      (variant.selectedOptions ?? []).flatMap((o) =>
        typeof o?.name === 'string' ? [[o.name.toLowerCase(), o.value]] : [],
      ),
    );
    const price = toMoney(variant.price);
    const was = toMoney(variant.compareAtPrice);
    // Shopify's price is what the shopper pays; compare-at, when higher, the price before.
    const onSale = price !== null && was !== null && was > price;
    const amount = (n) => (n === null ? undefined : `${money.format(n)} ${currency}`.trim());
    const single = product.variants.length === 1 || variant.title === 'Default Title';
    const { item, error } = toItem(
      {
        id: gid(variant.id, 'ProductVariant') ?? undefined,
        item_group_id: productId ?? undefined,
        title: single ? product.title : `${product.title} - ${variant.title}`,
        description,
        link,
        price: amount(onSale ? was : price),
        sale_price: onSale ? amount(price) : undefined,
        sku: variant.sku || undefined,
        gtin: variant.barcode || undefined,
        brand: product.vendor || undefined,
        color: options.color ?? options.colour,
        size: options.size,
        material: options.material,
        availability: variant.availableForSale ? 'in stock' : 'out of stock',
        image_link: image,
        additional_image_link: more,
        product_types: types,
      },
      items.length + errors.length + 1,
      'Variant',
    );
    if (item) items.push(item);
    else errors.push(error);
  }
}

const nodes = (connection) => (Array.isArray(connection?.nodes) ? connection.nodes : []);
const imageUrls = (media) =>
  media.map((m) => m?.image?.url).filter((u) => typeof u === 'string' && u);

/** A page query's product, as appendProduct takes it. */
function fromPage(node) {
  return {
    ...node,
    images: imageUrls(nodes(node.media)),
    collections: nodes(node.collections).map((c) => c?.title),
    variants: nodes(node.variants),
  };
}

async function readPages(ctx, shop, shopInfo, items, errors) {
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await graphql(ctx, shop, PAGE_QUERY, { cursor, q: ACTIVE });
    const connection = data.products;
    if (!connection || !Array.isArray(connection.nodes) || !connection.pageInfo) {
      throw new FeedFormatError('Shopify returned an incomplete product page. Try syncing again.');
    }
    for (const node of connection.nodes) appendProduct(fromPage(node), shopInfo, items, errors);
    if (!connection.pageInfo.hasNextPage) return;
    cursor = connection.pageInfo.endCursor;
  }
  throw new FeedFormatError('This Shopify catalog exceeds the page limit.');
}

/**
 * A bulk file's products: each JSONL line is a product, or a node of one of
 * its connections naming its product in `__parentId`. Lines come after the
 * product they belong to.
 */
export function productsFromJsonl(text) {
  const byId = new Map();
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new FeedFormatError('Shopify’s catalog export couldn’t be read. Try syncing again.');
    }
    const parent = row.__parentId ? byId.get(row.__parentId) : null;
    if (!row.__parentId && gid(row.id, 'Product')) {
      byId.set(row.id, { ...row, images: [], collections: [], variants: [] });
    } else if (parent && gid(row.id, 'ProductVariant')) {
      parent.variants.push(row);
    } else if (parent && typeof row.title === 'string' && gid(row.id, 'Collection')) {
      parent.collections.push(row.title);
    } else if (parent && typeof row.image?.url === 'string') {
      parent.images.push(row.image.url);
    }
  }
  return [...byId.values()];
}

/** The shop's bulk operation, started or the one still running; done or failed. */
async function runBulk(ctx, shop) {
  const now = ctx.now ?? Date.now;
  const sleep = ctx.sleep ?? sleepFor;
  const started = now();
  let { currentBulkOperation: op } = await graphql(ctx, shop, CURRENT_BULK);
  const running = op && ['CREATED', 'RUNNING'].includes(op.status);
  if (!running || op.query?.replace(/\s+/g, '') !== BULK_QUERY.replace(/\s+/g, '')) {
    if (running) {
      throw new FeedFormatError(
        'Shopify is running another export for this app. The next sync tries again.',
      );
    }
    const data = await graphql(ctx, shop, START_BULK, { query: BULK_QUERY });
    const result = data.bulkOperationRunQuery;
    if (result?.userErrors?.length || !result?.bulkOperation) {
      throw new FeedFormatError('Shopify couldn’t start the catalog export. Try syncing again.');
    }
    op = result.bulkOperation;
  }
  for (let wait = 2000; ; wait = Math.min(wait * 1.5, 15_000)) {
    if (op.status === 'COMPLETED') return op;
    if (!['CREATED', 'RUNNING'].includes(op.status)) {
      throw new FeedFormatError('Shopify’s catalog export failed. Try syncing again.');
    }
    if (now() - started > BULK_WAIT_MS) {
      throw new FeedFormatError(
        'Shopify is still preparing the catalog export. The next sync picks it up.',
      );
    }
    await sleep(wait);
    ({ currentBulkOperation: op } = await graphql(ctx, shop, CURRENT_BULK));
    if (!op) throw new FeedFormatError('Shopify’s catalog export was lost. Try syncing again.');
  }
}

async function readBulk(ctx, shop, shopInfo, items, errors) {
  const op = await runBulk(ctx, shop);
  // No product at all: Shopify writes no file.
  if (!op.url) return;
  // The file's address is signed by Shopify: the token never goes there.
  const { data: text } = await ctx.request(op.url, { text: true, maxBytes: BULK_MAX_BYTES });
  for (const product of productsFromJsonl(text)) appendProduct(product, shopInfo, items, errors);
}

export default {
  kind: 'shopify',
  label: 'Shopify',
  oauth: true,
  fields: [],
  removedWords: REMOVED_WORDS,
  refusedWords:
    'Shopify refused Ansvisor’s access. Reconnect the store to read its products again.',
  async connect() {
    throw new ConnectError('Connect Shopify with its Continue to Shopify button.');
  },
  async readCatalog(source, ctx) {
    const config = ctx.config ?? shopifyConfig();
    if (!config) throw new FeedFormatError('Shopify isn’t set up on this server.');
    const shop = source.account;
    let credentials;
    try {
      credentials = await freshGrant(shop, ctx.credentials, config, {
        request: ctx.request,
        save: ctx.saveCredentials ?? (async () => {}),
      });
    } catch (err) {
      if (err instanceof ShopifyGrantError) throw new ConnectorHttpError('auth', err.message);
      throw err;
    }
    const call = { ...ctx, token: credentials.accessToken };
    const info = await graphql(call, shop, SHOP_QUERY, { q: ACTIVE });
    const origin = (() => {
      try {
        return new URL(info.shop?.primaryDomain?.url).origin;
      } catch {
        return `https://${shop}`;
      }
    })();
    const shopInfo = { origin, currency: info.shop?.currencyCode ?? '' };
    const items = [];
    const errors = [];
    const count = Number(info.productsCount?.count ?? 0);
    if (count > BULK_FROM) await readBulk(call, shop, shopInfo, items, errors);
    else await readPages(call, shop, shopInfo, items, errors);
    return { items, errors, format: 'shopify' };
  },
  /**
   * The store removed in Ansvisor: its grant is given back to Shopify, which
   * removes the app from the store (and sends app/uninstalled). Best effort:
   * disconnectStore removes the source whatever happens here.
   */
  async disconnect(source, ctx) {
    const config = ctx.config ?? shopifyConfig();
    if (!config) return;
    const shop = source.account;
    const { accessToken } = await freshGrant(shop, ctx.credentials, config, {
      request: ctx.request,
      save: async () => {},
    });
    await ctx.request(`https://${shop}/admin/api_permissions/current.json`, {
      method: 'DELETE',
      headers: { 'X-Shopify-Access-Token': accessToken },
      retries: 0,
    });
  },
};
