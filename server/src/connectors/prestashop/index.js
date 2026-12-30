import { load } from 'cheerio';
import { FeedFormatError, toItem } from '../../lib/feeds/item.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';

/**
 * The PrestaShop connector (#3494).
 *
 * Read over the store's own webservice with a key the merchant makes for it,
 * sent as Basic auth (the key is the name, the password stays empty), and
 * with GET calls only:
 *   - GET {store}/api/: the store's name and what the key may read, in XML
 *     (asked for this one in JSON, PrestaShop 9 answers 500);
 *   - GET {store}/api/{resource}?output_format=JSON&limit=0,100: the
 *     RESOURCES below, as `{ "products": [...] }`, or `[]` when there's none.
 * Nothing about customers or orders is read.
 *
 * The webservice gives neither a product's address nor whether the store
 * sells what it has none left of. Both are store settings, and the permission
 * that opens those opens the mail and payment passwords kept among them. So
 * the public pages of a few products are read instead (`readStorefront`).
 *
 * A product with combinations becomes one item per combination, under the
 * product's id and name.
 */

/** Pages read of one list at most, so a store that pages forever can't hold the run. */
export const MAX_PAGES = 1000;
export const PRODUCTS_PER_PAGE = 100;
/** The other lists' rows are small, and quick for the store to make. */
export const PER_PAGE = 500;

/** What the key must be able to read, as PrestaShop's admin names it. */
export const RESOURCES = [
  'products',
  'combinations',
  'categories',
  'product_options',
  'product_option_values',
  'stock_availables',
  'currencies',
  'languages',
  // Only for how visitors see prices: with tax or without, and what they get off.
  'groups',
];

/** PrestaShop's own "Visitor" group: the prices of a shopper who isn't signed in. */
const VISITORS = 1;
/** A stock row's `out_of_stock`: orders are taken for what there's none left of. */
const TAKES_ORDERS = 1;
/** A stock row's `out_of_stock`: whatever the store's settings say. */
const STORE_DECIDES = 2;

/** The rules most stores write product addresses by, in PrestaShop's own notation. */
const ADDRESS_RULES = [
  // What PrestaShop 9 starts with.
  '{id}{-:id_product_attribute}-{rewrite}.html',
  // What the versions before it start with, and the same without the EAN.
  '{category:/}{id}{-:id_product_attribute}-{rewrite}{-:ean13}.html',
  '{category:/}{id}{-:id_product_attribute}-{rewrite}.html',
];

/**
 * The option names that fill a catalog field, without accents, in the
 * languages PrestaShop stores mostly use. A color option is also marked so.
 */
const OPTION_FIELDS = {
  color: 'color colour couleur colore cor farbe kleur kolor barva',
  size: 'size taille talla taglia misura tamano tamanho grosse maat rozmiar velikost dimension',
  material: 'material matiere materiale materiaal fabric stoff tissu tela',
};

const KEY_PAGE = 'Advanced Parameters › Webservice';
const CATALOG_ERROR =
  "PrestaShop answered with a product list that couldn't be read. Try syncing again.";

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
/** A flag, which some versions answer as a number and others as text. */
const isOn = (value) => Number(value) === 1;

/** HTML descriptions are stored as text in the shared catalog. */
function plainText(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  // Two paragraphs, or two lines of a list, are apart without a space between them.
  const spaced = value.replace(/<\/?(?:p|div|br|li|h\d|t[dhr])\b/gi, ' $&');
  return load(spaced).text().replace(/\s+/g, ' ').trim().slice(0, 20000) || undefined;
}

/**
 * Where a store's webservice may be, from the address the person typed, or a
 * ConnectError. A store in several languages opens at
 * "https://shop.example/fr": that ending is the language to read, unless it's
 * the folder the store lives in, so the address is tried as typed first.
 */
function storesAt(value) {
  let url;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    throw new ConnectError(
      "That isn't a PrestaShop store's address. Paste its HTTPS address, like https://shop.example.",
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
    .replace(/\/(index\.php|api)$/i, '')
    .replace(/\/+$/, '');
  const stores = [{ account: `${url.host}${path}`, url: `${url.origin}${path}` }];
  const [, above, ending] = /^(.*)\/([a-z]{2})$/i.exec(path) ?? [];
  if (ending) {
    const language = ending.toLowerCase();
    stores.push({
      account: `${url.host}${above}/${language}`,
      url: `${url.origin}${above}`,
      language,
    });
  }
  return stores;
}

/** The calls to one store. The key goes in a header, never in the address. */
function webservice(request, storeUrl, apiKey) {
  const headers = { authorization: `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}` };
  const shop = {
    /** PrestaShop's version, as 1.6 or 9.2: each page of a list says it. */
    version: null,

    /** The store's name, and what its key may read. */
    async entry() {
      // One more try, not three: a webservice that's off answers 503, and the person waits.
      const { data } = await request(`${storeUrl}/api/`, { headers, text: true, retries: 1 });
      const api = load(data, { xml: true })('prestashop > api');
      if (!api.length) throw new FeedFormatError(CATALOG_ERROR);
      const readable = api.children('[get="true"]').toArray();
      return {
        name: text(api.attr('shopName')) ?? null,
        readable: readable.map((element) => element.tagName),
      };
    },

    /** A list, page by page. It has no total: a page that isn't full is the last one. */
    async *pages(resource, query, perPage = PER_PAGE) {
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const limit = `${page * perPage},${perPage}`;
        const { data, headers: answered } = await request(`${storeUrl}/api/${resource}`, {
          headers,
          query: { output_format: 'JSON', sort: '[id_ASC]', limit, ...query },
        });
        shop.version ??= Number.parseFloat(answered['psws-version']);
        const rows = Array.isArray(data) ? data : data?.[resource];
        if (!Array.isArray(rows)) throw new FeedFormatError(CATALOG_ERROR);
        yield rows.filter((row) => Number(row?.id) > 0);
        if (rows.length < perPage) return;
      }
      throw new FeedFormatError('This PrestaShop catalog has more pages than one sync reads.');
    },

    /** A whole list. */
    async all(resource, query) {
      const rows = [];
      for await (const page of shop.pages(resource, query)) rows.push(...page);
      return rows;
    },
  };
  return shop;
}

/** The languages the store is open in, its first one first. */
async function readLanguages(shop) {
  const languages = await shop.all('languages', { display: '[id,iso_code,active]' });
  return languages
    .filter((language) => isOn(language.active) && text(language.iso_code))
    .map((language) => ({ id: language.id, code: language.iso_code.toLowerCase() }));
}

/**
 * What a visitor pays, in the store's own currency:
 *   - `prices`: what to ask for to have each product and combination say it,
 *     as `regular` before discounts and `current` after them. Their own `price`
 *     never has tax, and a combination's is only the difference with its
 *     product's;
 *   - `priceText(amount)`: one of those, as the catalog takes it.
 */
async function readPricing(shop) {
  const currencies = (await shop.all('currencies', { display: 'full' })).filter(
    (c) => isOn(c.active) && !isOn(c.deleted) && /^[A-Za-z]{3}$/.test(c.iso_code ?? ''),
  );
  // None is marked as the store's own: it's the one the others are converted from.
  const own = currencies.find((c) => Number(c.conversion_rate) === 1) ?? currencies[0];
  if (!own) throw new FeedFormatError(CATALOG_ERROR);
  const groups = await shop.all('groups', { display: '[id,reduction,price_display_method]' });
  const visitors = groups.find(({ id }) => Number(id) === VISITORS);
  // A store that sells to businesses may show its prices without tax.
  const withoutTax = isOn(visitors?.price_display_method);
  // The percentage visitors get off everything isn't in the prices the webservice gives.
  const share = 1 - (Number(visitors?.reduction) || 0) / 100;

  // The catalog keeps two at most. PrestaShop 1.6 only says whether there are any.
  const decimals = Math.min(Number(own.precision ?? (Number(own.decimals) === 0 ? 0 : 2)), 2);

  const prices = {};
  for (const [name, discounted] of Object.entries({ regular: 0, current: 1 })) {
    prices[`price[${name}][use_reduction]`] = discounted;
    prices[`price[${name}][use_tax]`] = withoutTax ? 0 : 1;
    prices[`price[${name}][group]`] = VISITORS;
    prices[`price[${name}][currency]`] = own.id;
    // The store rounds them its own way, unless there's still something to take off.
    prices[`price[${name}][decimals]`] = share === 1 ? decimals : 6;
  }

  // The shared feed parser also accepts thousands separators. Give it an
  // unambiguous decimal.
  const money = new Intl.NumberFormat('en-US', {
    useGrouping: false,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const priceText = (amount) => {
    if (amount == null || amount === '' || !(Number(amount) >= 0)) return undefined;
    return `${money.format(Number(amount) * share)} ${own.iso_code.toUpperCase()}`;
  };
  return { prices, priceText };
}

/** Every category's part of an address, and its path ("Clothes > Men") when shoppers see it. */
async function readCategories(shop, language) {
  const rows = await shop.all('categories', {
    display: '[id,id_parent,active,is_root_category,name,link_rewrite]',
    language: language.id,
  });
  const byId = new Map(rows.map((row) => [String(row.id), row]));
  const pathOf = (row, below = []) => {
    // The store's home and the root above it aren't categories of their own.
    if (isOn(row.is_root_category) || !Number(row.id_parent)) return below.join(' > ');
    const parent = byId.get(String(row.id_parent));
    // One that's off hides those under it too.
    if (!parent || !isOn(row.active) || !text(row.name) || below.length > 50) return undefined;
    return pathOf(parent, [text(row.name), ...below]);
  };
  return new Map(
    rows.map((row) => [String(row.id), { rewrite: text(row.link_rewrite), path: pathOf(row) }]),
  );
}

/** "Größe" → "grosse". */
const plainName = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '');

/** The option values that fill a catalog field, by id: `{ field: 'size', name: 'M' }`. */
async function readOptionValues(shop, language) {
  const fields = new Map();
  const options = await shop.all('product_options', {
    display: '[id,is_color_group,public_name]',
    language: language.id,
  });
  for (const option of options) {
    const name = plainName(option.public_name);
    const field = isOn(option.is_color_group)
      ? 'color'
      : Object.keys(OPTION_FIELDS).find((key) => OPTION_FIELDS[key].split(' ').includes(name));
    if (field) fields.set(String(option.id), field);
  }
  const values = await shop.all('product_option_values', {
    display: '[id,id_attribute_group,name]',
    language: language.id,
  });
  return new Map(
    values
      .map(({ id, id_attribute_group: option, name }) => [
        String(id),
        { field: fields.get(String(option)), name: text(name) },
      ])
      .filter(([, { field, name }]) => field && name),
  );
}

/** Every stock row, by its id: how many are left, and what the store does when none are. */
async function readStock(shop) {
  const stock = new Map();
  const pages = shop.pages('stock_availables', { display: '[id,quantity,out_of_stock]' });
  for await (const rows of pages) {
    for (const { id, quantity, out_of_stock: whenSoldOut } of rows) {
      stock.set(String(id), { left: Number(quantity) || 0, whenSoldOut: Number(whenSoldOut) });
    }
  }
  return stock;
}

/** What a row links to, such as its images: `[{ id: "24" }]`. */
function linksOf(row, name) {
  const links = row.associations?.[name];
  return (Array.isArray(links) ? links : []).filter((link) => Number(link?.id) > 0);
}
const idsOf = (row, name) => linksOf(row, name).map(({ id }) => String(id));

/** An EAN, UPC or ISBN. PrestaShop 1.6 answers "0" for one left empty. */
const codeOf = (value) => (text(value) === '0' ? undefined : text(value));

/** What a product's row and a combination's row both say. */
const soldAs = (row) => ({
  id: row.id,
  gtin: codeOf(row.ean13) ?? codeOf(row.upc) ?? codeOf(row.isbn),
  sku: text(row.reference),
  mpn: text(row.mpn),
  regular: row.regular,
  current: row.current,
  images: idsOf(row, 'images'),
});

/** Every product's combinations, the one its page opens on first. */
async function readCombinations(shop, prices) {
  const byProduct = new Map();
  // In full: on PHP 8, a list asked for some fields only leaves out the links.
  for await (const rows of shop.pages('combinations', { display: 'full', ...prices })) {
    for (const row of rows) {
      const combination = { ...soldAs(row), options: idsOf(row, 'product_option_values') };
      const key = String(row.id_product);
      if (!byProduct.has(key)) byProduct.set(key, []);
      if (isOn(row.default_on)) byProduct.get(key).unshift(combination);
      else byProduct.get(key).push(combination);
    }
  }
  return byProduct;
}

/** A product, with its variants and how many are left of each. */
function productOf(row, { categories, combinations, stock }) {
  const own = soldAs(row);
  const cover = Number(row.id_default_image) > 0 ? [String(row.id_default_image)] : [];
  own.images = [...new Set([...cover, ...own.images])];
  // The stock rows it links to, by variant (0: its own). Any other may be another store's.
  const stockOf = new Map(
    linksOf(row, 'stock_availables').map((link) => [
      Number(link.id_product_attribute),
      stock.get(String(link.id)),
    ]),
  );
  // One without combinations is its own only variant.
  const variants = (combinations.get(String(row.id)) ?? [{ ...own, id: 0 }]).map((variant) => ({
    ...variant,
    left: stockOf.get(Number(variant.id))?.left ?? 0,
  }));
  return {
    ...own,
    variants,
    // Its own row says it for its variants too, whatever theirs say.
    whenSoldOut: stockOf.get(0)?.whenSoldOut ?? STORE_DECIDES,
    showsPrice: isOn(row.show_price),
    // What its address is made of.
    rewrite: text(row.link_rewrite),
    category: categories.get(String(row.id_category_default))?.rewrite,
    ean13: codeOf(row.ean13),
    // What its items share.
    attributes: {
      item_group_id: String(row.id),
      // The product's own name: the catalog names a product after its items' title.
      title: text(row.name),
      description: plainText(row.description) ?? plainText(row.description_short),
      brand: text(row.manufacturer_name),
      condition: text(row.condition),
      product_types: idsOf(row, 'categories').map((id) => categories.get(id)?.path),
    },
  };
}

/** Every product shoppers can find in the store. */
async function readProducts(shop, { language, prices, ...known }) {
  const products = [];
  // All of them, on or off: asked for those that are on, the webservice goes
  // by another store's switch when several stores share the install.
  const query = { display: 'full', language: language.id, ...prices };
  for await (const rows of shop.pages('products', query, PRODUCTS_PER_PAGE)) {
    for (const row of rows) {
      if (isOn(row.active) && row.visibility !== 'none') products.push(productOf(row, known));
    }
  }
  return products;
}

/**
 * A public page of the store, or null when there's none at that address, or
 * not for us. A store that's down or closed for maintenance has said neither:
 * the run ends there, and its catalog stays as it was.
 */
async function visit(request, address) {
  try {
    const { data } = await request(address, { headers: { accept: 'text/html' }, text: true });
    return data;
  } catch (err) {
    const answered = err instanceof ConnectorHttpError && err.status > 0;
    if (answered && ![429, 502, 503, 504].includes(err.status)) return null;
    throw err;
  }
}

/** Whether a page is the product's own, at the address the store itself gives it. */
function isPageOf(product, page, address) {
  const $ = load(page);
  const canonical = $('link[rel="canonical"]').attr('href');
  // Older themes name no address: the form to buy the product has its id.
  if (!canonical) return $('input[name="id_product"]').attr('value') === String(product.id);
  try {
    const [named, asked] = [canonical, address].map((a) => new URL(a, address).pathname);
    return decodeURI(named) === decodeURI(asked);
  } catch {
    return false;
  }
}

/** Whether a sold-out product can be ordered, as its page tells the theme's scripts from 1.7 on. */
function takesOrdersOn(product, page) {
  for (const { attribs } of load(page)('[data-product]').toArray()) {
    try {
      const { id_product: id, allow_oosp: takesOrders } = JSON.parse(attribs['data-product']);
      if (String(id) === String(product.id) && takesOrders !== undefined) return takesOrders;
    } catch {
      // Something else, by one of the store's modules.
    }
  }
  return undefined;
}

/**
 * What the store does with a product it has none left of, if the product's
 * page says so. It does while there still are some, too.
 */
function soldOutOn(product, page) {
  const takesOrders = takesOrdersOn(product, page);
  // `true`, where a setting is 0 or 1: the store doesn't count its stock.
  if (takesOrders === true) return 'in stock';
  if (takesOrders !== undefined) return Number(takesOrders) ? 'backorder' : 'out of stock';
  // PrestaShop 1.6 says it in the page's own script.
  const [, sells] = /\ballowBuyWhenOutOfStock\s*=\s*(true|false)/.exec(page) ?? [];
  if (sells === 'true') return /\bstock_management\s*=\s*0/.test(page) ? 'in stock' : 'backorder';
  return sells && 'out of stock';
}

/** A rule filled in: `{-:ean13}` is a dash and the EAN, or nothing when there's none. */
function fillRule(rule, parts) {
  return rule.replace(/\{(?:([^{}:]*):)?(\w+)(?::([^{}]*))?\}/g, (_, before, name, after) =>
    parts[name] ? `${before ?? ''}${parts[name]}${after ?? ''}` : '',
  );
}

/**
 * What the store's settings decide, read off the public pages of one or a few
 * of its products:
 *   - `address(product, variantId)`: how it writes product addresses. A store
 *     upgraded to PrestaShop 9 keeps the rule it had, so its version doesn't
 *     say. Only the right address has the page: the store redirects from the
 *     others, or doesn't find them. One with a rule of its own gets
 *     PrestaShop's plain addresses, which redirect to the page on any store;
 *   - `soldOut`: what it does with what it has none left of, when the product
 *     leaves that to the store.
 */
async function readStorefront(request, storeUrl, { version, products, language, languages }) {
  // Before 1.7, variants have no address of their own: they share the product's.
  const ownPage = (variantId) => (version < 1.7 ? null : variantId);
  const plainAddress = (product, variantId) => {
    const query = new URLSearchParams({ controller: 'product', id_product: product.id });
    if (ownPage(variantId)) query.set('id_product_attribute', variantId);
    if (languages.length > 1) query.set('id_lang', language.id);
    return `${storeUrl}/index.php?${query}`;
  };
  // A store in several languages puts the language first. PrestaShop 9 can
  // leave it out for the store's main one.
  const prefixes = languages.length > 1 ? [`${language.code}/`, ''] : [''];
  const ways = prefixes
    .flatMap((prefix) => ADDRESS_RULES.map((rule) => prefix + rule))
    .map((rule) => (product, variantId) => {
      if (!product.rewrite) return plainAddress(product, variantId);
      const path = fillRule(rule, { ...product, id_product_attribute: ownPage(variantId) });
      return `${storeUrl}/${encodeURI(path)}`;
    });

  const named = products.filter((product) => product.rewrite);
  // One with a setting of its own doesn't say what the store's is.
  const leavesItToStore = (product) => product.whenSoldOut === STORE_DECIDES;
  const telling = named.filter(leavesItToStore);
  const samples = [
    // One with an EAN tells the last two rules apart.
    named.find((product) => product.ean13),
    // The newest and the oldest that say it, in case a page isn't open to visitors.
    telling.at(-1),
    telling[0],
    // For the address alone, any product will do.
    named.at(-1),
  ];
  let address;
  for (const product of new Set(samples.filter(Boolean))) {
    for (const way of address ? [address] : ways) {
      // PrestaShop 1.7.1 to 1.7.5 send a product's own address on to its first variant's.
      const page = await visit(request, way(product, product.variants[0].id));
      if (!page || !isPageOf(product, page, way(product))) continue;
      address = way;
      const soldOut = soldOutOn(product, page);
      if (soldOut === 'in stock' || (soldOut && leavesItToStore(product))) {
        return { address, soldOut };
      }
      break;
    }
  }
  return { address: address ?? plainAddress, soldOut: 'out of stock' };
}

function availabilityOf(left, whenSoldOut, storeSoldOut) {
  if (left > 0 || storeSoldOut === 'in stock') return 'in stock';
  if (whenSoldOut === TAKES_ORDERS) return 'backorder';
  return whenSoldOut === STORE_DECIDES ? storeSoldOut : 'out of stock';
}

/** A picture's public file: number 214 is at /img/p/2/1/4/214.jpg. */
const imageUrl = (storeUrl, id) => `${storeUrl}/img/p/${[...id].join('/')}/${id}.jpg`;

/** A product's items, one per variant, as feed attributes. */
function itemsOf(product, { storeUrl, storefront, optionValues, priceText }) {
  return product.variants.map((variant, n) => {
    const ids = variant.images.length ? variant.images : product.images;
    const [image, ...moreImages] = ids.map((id) => imageUrl(storeUrl, id));
    const options = {};
    for (const id of variant.options ?? []) {
      const value = optionValues.get(id);
      if (value) options[value.field] ??= value.name;
    }
    const discounted = Number(variant.current) < Number(variant.regular);
    return {
      ...product.attributes,
      ...options,
      id: variant.id ? `${product.id}-${variant.id}` : String(product.id),
      // The product's own address opens on its first variant.
      link: storefront.address(product, n > 0 ? variant.id : null),
      image_link: image,
      additional_image_link: moreImages,
      gtin: variant.gtin ?? product.gtin,
      sku: variant.sku ?? product.sku,
      mpn: variant.mpn ?? product.mpn,
      // A store can hide one product's price, such as for one sold on request.
      price: product.showsPrice ? priceText(variant.regular) : undefined,
      sale_price: discounted ? priceText(variant.current) : undefined,
      availability: availabilityOf(variant.left, product.whenSoldOut, storefront.soldOut),
    };
  });
}

/** Whether an address has no webservice: another kind of page, none, or a redirect. */
const hasNoWebservice = (err) =>
  err instanceof FeedFormatError ||
  (err instanceof ConnectorHttpError && err.status >= 300 && err.status < 400) ||
  (err instanceof ConnectorHttpError && err.status === 404);

/** What the person can do about a store that didn't answer as it should, or the error itself. */
function connectError(err) {
  if (err instanceof ConnectorHttpError && err.code === 'auth') {
    return new ConnectError(
      `PrestaShop refused the key. In your PrestaShop admin, open ${KEY_PAGE}, check that the key is enabled and copy it again. If it's right, your server may be dropping it: turn on "Enable CGI mode for PHP" on the same page.`,
    );
  }
  if (err instanceof ConnectorHttpError && err.status === 503) {
    return new ConnectError(
      `This store's webservice is off. In your PrestaShop admin, open ${KEY_PAGE} and turn on "Enable PrestaShop's webservice".`,
    );
  }
  if (hasNoWebservice(err) && err.status < 400) {
    return new ConnectError(
      'That address sends shoppers on to another one. Paste the address your store opens at, with or without "www".',
    );
  }
  if (hasNoWebservice(err)) {
    return new ConnectError(
      "That address didn't answer like a PrestaShop store's webservice. Check the address, and that Friendly URL is on under Shop Parameters › Traffic & SEO, then try again.",
    );
  }
  return err;
}

export default {
  kind: 'prestashop',
  label: 'PrestaShop',
  fields: [
    {
      name: 'url',
      label: 'Store address',
      placeholder: 'https://shop.example',
      help: 'The address shoppers open. If your store has several languages, end it with the one to read, like https://shop.example/fr.',
    },
    {
      name: 'apiKey',
      label: 'Webservice key',
      secret: true,
      help: `In your PrestaShop admin, open ${KEY_PAGE}, turn on "Enable PrestaShop's webservice", and add a key with only View (GET) ticked for ${RESOURCES.slice(0, -1).join(', ')} and ${RESOURCES.at(-1)}. Ansvisor only reads with it.`,
    },
  ],

  async connect(input, { request }) {
    const stores = storesAt(input.url);
    const apiKey = String(input.apiKey ?? '').trim();
    if (!apiKey) throw new ConnectError('Paste the webservice key.');
    for (const { account, url, language } of stores) {
      const shop = webservice(request, url, apiKey);
      try {
        const { name, readable } = await shop.entry();
        const missing = RESOURCES.filter((resource) => !readable.includes(resource));
        if (missing.length) {
          throw new ConnectError(
            `The key can't read ${missing.join(', ')}. In your PrestaShop admin, open ${KEY_PAGE}, edit the key and tick View (GET) for what's missing.`,
          );
        }
        const codes = (await readLanguages(shop)).map(({ code }) => code);
        if (language && !codes.includes(language)) {
          throw new ConnectError(
            `The store isn't open in "${language}". End its address with ${codes.join(' or ')}, or leave the language out.`,
          );
        }
        // The language isn't secret: it's kept with the key, for each sync to read the same one.
        return {
          account,
          url,
          label: name,
          credentials: { apiKey, ...(language && { language }) },
        };
      } catch (err) {
        if (hasNoWebservice(err) && url !== stores.at(-1).url) continue;
        throw connectError(err);
      }
    }
  },

  async readCatalog(source, { request, credentials }) {
    const shop = webservice(request, source.url, credentials.apiKey);
    const languages = await readLanguages(shop);
    const language = credentials.language
      ? languages.find(({ code }) => code === credentials.language)
      : languages[0];
    if (!language) {
      throw new FeedFormatError(
        'This PrestaShop store no longer opens in the language it was connected with. Remove it, then connect it again with the address to read.',
      );
    }
    const { prices, priceText } = await readPricing(shop);
    const categories = await readCategories(shop, language);
    const optionValues = await readOptionValues(shop, language);
    const stock = await readStock(shop);
    const combinations = await readCombinations(shop, prices);
    const products = await readProducts(shop, {
      language,
      prices,
      categories,
      combinations,
      stock,
    });
    const storefront = await readStorefront(request, source.url, {
      version: shop.version,
      products,
      language,
      languages,
    });

    const items = [];
    const errors = [];
    const known = { storeUrl: source.url, storefront, optionValues, priceText };
    for (const attributes of products.flatMap((product) => itemsOf(product, known))) {
      const { item, error } = toItem(attributes, items.length + errors.length + 1, 'Item');
      if (item) items.push(item);
      else errors.push(error);
    }
    return { items, errors, format: 'prestashop' };
  },
};
