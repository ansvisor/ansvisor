import { load } from 'cheerio';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * The commercetools connector (#3498).
 *
 * Read over the project's HTTP API with an API client's sign-in (OAuth's
 * client credentials flow), and the `view_products` scope only:
 *   - POST https://auth.{region}.commercetools.com/oauth/token: a token
 *     limited to `view_products`, whatever else the client may do. It's asked
 *     for at the start of each sync (it lasts 48 hours) and never kept;
 *   - GET https://api.{region}.commercetools.com/{projectKey}/product-projections:
 *     the published products, paged by id, with each variant's price for the
 *     chosen currency and country, and the categories and their ancestors
 *     expanded (expanding needs no scope beyond the products' own).
 * Nothing about customers or orders is read.
 *
 * A headless shop has no address of its own in commercetools, so the person
 * gives the pattern of its product pages.
 */

/** Pages read at most, so a project that pages forever can't hold the run. */
export const MAX_PAGES = 1000;
export const PER_PAGE = 100;

const PLACEHOLDERS = ['slug', 'key', 'id', 'sku'];
const CATALOG_ERROR =
  "commercetools answered with a product list that couldn't be read. Try syncing again.";
const MODULAR_ERROR =
  'This commercetools project keeps its variants apart from its products (the Modular product catalog model), which Ansvisor can’t read yet.';

/** Attribute names (lowercase letters and digits only) read into each catalog field. */
const ATTRIBUTE_NAMES = {
  color: ['color', 'colour', 'colorlabel', 'colourlabel'],
  size: ['size', 'sizelabel'],
  material: ['material', 'fabric'],
  brand: ['brand', 'manufacturer'],
  gtin: ['gtin', 'ean', 'upc', 'barcode'],
  mpn: ['mpn'],
};

// The shared feed parser also accepts thousands separators. Give it an
// unambiguous decimal matching the catalog's two-place money columns.
const money = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const list = (value) => (Array.isArray(value) ? value : []);

/** The region of the API hosts, as typed or taken from a pasted API or auth URL, or a ConnectError. */
function regionOf(value) {
  const region = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https:\/\//, '')
    .replace(/^(api|auth)\./, '')
    .replace(/\/.*$/, '')
    .replace(/\.commercetools\.com$/, '');
  if (!/^[a-z0-9-]+\.(gcp|aws)$/.test(region)) {
    throw new ConnectError(
      'Type the region as in your API URL, like europe-west1.gcp or us-east-2.aws.',
    );
  }
  return region;
}

/** The product page pattern the person typed, or a ConnectError. */
function urlPattern(value) {
  const pattern = String(value ?? '').trim();
  let url;
  try {
    url = new URL(pattern);
  } catch {
    throw new ConnectError(
      "That isn't a product page address. Type one with a placeholder, like https://shop.example/p/{slug}.",
    );
  }
  if (url.protocol !== 'https:' || url.username || url.password || /[{}]|%7b/i.test(url.host)) {
    throw new ConnectError(
      'The product page address must start with https:// and your shop’s domain, without a login.',
    );
  }
  const used = [...pattern.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
  if (!used.length || used.some((name) => !PLACEHOLDERS.includes(name))) {
    throw new ConnectError(
      'Put {slug}, {key}, {id} or {sku} in the product page address where the product’s own goes.',
    );
  }
  return { pattern, origin: url.origin };
}

/** What the person typed, checked before any call, or a ConnectError. */
function settingsOf(input) {
  const typed = (name) => String(input?.[name] ?? '').trim();
  const region = regionOf(input?.region);
  const projectKey = typed('projectKey');
  if (!/^[a-z0-9_-]{2,36}$/i.test(projectKey)) {
    throw new ConnectError('Type the project key, as the Merchant Center shows it.');
  }
  const clientId = typed('clientId');
  const clientSecret = typed('clientSecret');
  if (!clientId || !clientSecret) {
    throw new ConnectError("Paste the API client's ID and secret.");
  }
  const { pattern, origin } = urlPattern(input?.productUrl);
  const locale = typed('locale');
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(locale)) {
    throw new ConnectError('Type the language as your project writes it, like en or en-US.');
  }
  const currency = typed('currency').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new ConnectError('Type the currency as its three-letter code, like EUR.');
  }
  const country = typed('country').toUpperCase();
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new ConnectError('Type the country as its two-letter code, like DE, or leave it empty.');
  }
  return {
    origin,
    credentials: {
      region,
      projectKey,
      clientId,
      clientSecret,
      productUrl: pattern,
      locale,
      currency,
      country,
    },
  };
}

/** A token that can only read products. The secret goes in a header, never in the address. */
async function signIn(request, { region, projectKey, clientId, clientSecret }) {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const { data } = await request(`https://auth.${region}.commercetools.com/oauth/token`, {
    method: 'POST',
    headers: { authorization: `Basic ${basic}` },
    form: { grant_type: 'client_credentials', scope: `view_products:${projectKey}` },
  });
  const token = text(data?.access_token);
  if (!token) throw new FeedFormatError("commercetools didn't answer the sign-in with a token.");
  return token;
}

/** One page of published products after the id `after`, in id order. */
async function readPage(request, settings, token, { after, limit }) {
  const { region, projectKey, currency, country } = settings;
  const { data } = await request(
    `https://api.${region}.commercetools.com/${projectKey}/product-projections`,
    {
      headers: { authorization: `Bearer ${token}` },
      query: {
        staged: 'false',
        sort: 'id asc',
        limit,
        withTotal: 'false',
        priceCurrency: currency,
        priceCountry: country || undefined,
        expand: 'categories[*].ancestors[*]',
        where: after ? `id > "${after}"` : undefined,
      },
    },
  );
  if (!data || !Array.isArray(data.results)) throw new FeedFormatError(CATALOG_ERROR);
  for (const product of data.results) {
    if (!text(product?.id)) throw new FeedFormatError(CATALOG_ERROR);
    // Always there in the Classic model, and always empty in the Modular one.
    if (product.masterVariant?.id == null) throw new FeedFormatError(MODULAR_ERROR);
  }
  return data.results;
}

/** Every published product, page by page. */
async function* products(request, settings, token) {
  const seen = new Set();
  let after;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const results = await readPage(request, settings, token, { after, limit: PER_PAGE });
    yield* results;
    if (results.length < PER_PAGE) return;
    after = results.at(-1).id;
    if (seen.has(after)) throw new FeedFormatError(CATALOG_ERROR);
    seen.add(after);
  }
  throw new FeedFormatError('This commercetools catalog has more pages than one sync reads.');
}

/** A localized text in the chosen language, else in another region's version of it. */
function localized(value, locale) {
  if (!value || typeof value !== 'object') return undefined;
  const wanted = locale.toLowerCase();
  const language = wanted.split('-')[0];
  const entries = Object.entries(value).filter(([, v]) => text(v));
  const found =
    entries.find(([key]) => key.toLowerCase() === wanted) ??
    entries.find(([key]) => key.toLowerCase() === language) ??
    entries.find(([key]) => key.toLowerCase().split('-')[0] === language);
  return text(found?.[1]);
}

/** An attribute's value as text: a text, a number, an enum's label, a localized one, or a set of them. */
function attributeText(value, locale) {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) {
    return text(
      value
        .map((v) => attributeText(v, locale))
        .filter(Boolean)
        .join(', '),
    );
  }
  if (!value || typeof value !== 'object') return undefined;
  if ('label' in value) return attributeText(value.label, locale) ?? text(value.key);
  return localized(value, locale);
}

/** The catalog fields the attributes fill; the variant's own come before the product's. */
function attributesOf(product, variant, locale) {
  const values = new Map();
  for (const attribute of [...list(variant.attributes), ...list(product.attributes)]) {
    const name = String(attribute?.name ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const value = attributeText(attribute?.value, locale);
    if (value && !values.has(name)) values.set(name, value);
  }
  return Object.fromEntries(
    Object.entries(ATTRIBUTE_NAMES).map(([field, names]) => [
      field,
      names.map((name) => values.get(name)).find(Boolean),
    ]),
  );
}

/** An amount of money in its currency's units, from cents or the high-precision amount. */
function amountOf(value) {
  const units = value?.type === 'highPrecision' ? value.preciseAmount : value?.centAmount;
  const digits = value?.fractionDigits ?? 2;
  if (!Number.isFinite(units) || units < 0 || !Number.isInteger(digits)) return undefined;
  return units / 10 ** digits;
}

const priceText = (amount, currency) =>
  amount === undefined ? undefined : `${money.format(amount)} ${currency}`;

/** The variant's stock. One without an inventory entry isn't tracked, so it can be bought. */
function availabilityOf({ availability }) {
  if (!availability) return 'in stock';
  const channels = Object.values(availability.channels ?? {});
  if (availability.isOnStock === undefined && !channels.length) return 'in stock';
  const inStock = availability.isOnStock === true || channels.some((c) => c?.isOnStock === true);
  return inStock ? 'in stock' : 'out of stock';
}

/** Category paths: "Shoes > Boots". */
function categoriesOf(product, locale) {
  const paths = list(product.categories).map(({ obj } = {}) => {
    const name = localized(obj?.name, locale);
    if (!name) return undefined;
    const above = list(obj.ancestors).map((a) => localized(a?.obj?.name, locale));
    return [...above, name].filter(Boolean).join(' > ');
  });
  return [...new Set(paths.filter(Boolean))].sort();
}

const imagesOf = (variant) =>
  list(variant.images)
    .map((image) => text(image?.url))
    .filter(Boolean);

/** Descriptions may hold HTML; the shared catalog stores text. */
function plainText(value) {
  if (!value) return undefined;
  return load(value).text().replace(/\s+/g, ' ').trim().slice(0, 20000) || undefined;
}

/** The product page's address, or undefined when the product lacks what the pattern asks for. */
function linkOf(pattern, values) {
  let missing = false;
  const link = pattern.replace(/\{(\w+)\}/g, (_, name) => {
    if (!values[name]) missing = true;
    return encodeURIComponent(values[name] ?? '');
  });
  return missing ? undefined : link;
}

/** One product's variants, each as the attributes of an item. */
function variantsOf(product, { locale, currency, productUrl }) {
  const master = product.masterVariant;
  const shared = {
    item_group_id: product.id,
    title: localized(product.name, locale),
    description: plainText(localized(product.description, locale)),
    product_types: categoriesOf(product, locale),
  };
  return [master, ...list(product.variants)].map((variant) => {
    const own = imagesOf(variant);
    const images = own.length ? own : imagesOf(master);
    const price = amountOf(variant.price?.value);
    const discounted = amountOf(variant.price?.discounted?.value);
    const sku = text(variant.sku);
    return {
      ...shared,
      // A variant's id is only unique within its product.
      id: `${product.id}-${variant.id}`,
      link: linkOf(productUrl, {
        slug: localized(product.slug, locale),
        key: text(product.key),
        id: product.id,
        sku,
      }),
      image_link: images[0],
      additional_image_link: images.slice(1),
      sku,
      price: priceText(price, currency),
      sale_price: discounted < price ? priceText(discounted, currency) : undefined,
      availability: availabilityOf(variant),
      ...attributesOf(product, variant, locale),
    };
  });
}

export default {
  kind: 'commercetools',
  label: 'commercetools',
  fields: [
    {
      name: 'region',
      label: 'Region',
      placeholder: 'europe-west1.gcp',
      help: 'The part of your API URL between "api." and ".commercetools.com". You can paste the whole API URL.',
    },
    {
      name: 'projectKey',
      label: 'Project key',
      placeholder: 'my-project',
    },
    {
      name: 'clientId',
      label: 'Client ID',
      secret: true,
      help: 'In the Merchant Center, open Settings › Developer settings and create an API client with the view_products scope only.',
    },
    {
      name: 'clientSecret',
      label: 'Client secret',
      secret: true,
      help: 'Shown once, when the API client is created.',
    },
    {
      name: 'productUrl',
      label: 'Product page address',
      placeholder: 'https://shop.example/p/{slug}',
      help: 'How your shop’s product addresses look, with {slug}, {key}, {id} or {sku} where the product’s own goes.',
    },
    {
      name: 'locale',
      label: 'Language',
      placeholder: 'en-US',
      help: 'The language to read names, descriptions and slugs in, as your project writes it.',
    },
    {
      name: 'currency',
      label: 'Currency',
      placeholder: 'EUR',
      help: 'Prices are read in this currency only.',
    },
    {
      name: 'country',
      label: 'Country (optional)',
      placeholder: 'DE',
      help: 'Reads this country’s prices, then the ones set for no country. Leave it empty to read only the ones set for no country.',
    },
  ],

  async connect(input, { request }) {
    const { origin, credentials } = settingsOf(input);
    try {
      const token = await signIn(request, credentials);
      await readPage(request, credentials, token, { limit: 1 });
    } catch (err) {
      if (err instanceof FeedFormatError) throw new ConnectError(err.message);
      // A scope the client lacks, or a project it isn't for, answers 400.
      if (err instanceof ConnectorHttpError && (err.code === 'auth' || err.status === 400)) {
        throw new ConnectError(
          'commercetools refused the sign-in. Check the region, the project key, the client ID and the secret, and that the API client has the view_products scope.',
        );
      }
      if (err instanceof ConnectorHttpError && err.status === 404) {
        throw new ConnectError(
          'commercetools has no project with that key in that region. Check both and try again.',
        );
      }
      throw err;
    }
    return { account: credentials.projectKey, url: origin, credentials };
  },

  async readCatalog(source, { request, credentials }) {
    const token = await signIn(request, credentials);
    const items = [];
    const errors = [];
    for await (const product of products(request, credentials, token)) {
      for (const attributes of variantsOf(product, credentials)) {
        const { item, error } = toItem(attributes, items.length + errors.length + 1, 'Item');
        if (item) items.push(item);
        else errors.push(error);
      }
    }
    return { items, errors, format: 'commercetools' };
  },
};
