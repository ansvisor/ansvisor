/**
 * Colors and models as separate feed items (#1280): a product's variants,
 * regrouped as one feed item per color or model, all under the product's
 * `item_group_id`, each keeping its sizes. Google's product data spec asks
 * for every variant as its own item under one group; AI shopping results
 * merge sizes but can list each color or model on its own.
 *
 * Pure: nothing here reads or writes the catalog. The split is applied only
 * once a store can take it back (Push to Shopify, #1265), after the person
 * approves, with each change logged.
 *
 * Options are matched by name, in the languages our brands sell in. An
 * option whose name means size is never split on, nor is any option that
 * isn't a color or a model (material, for one).
 *
 * The Readiness check that counts the products to split reads the catalog
 * in web (lib/shopping/readiness.ts); its `listedColors` is this file's.
 */

/** Option names, normalized (normalizeOptionName), by what they mean. */
export const OPTION_NAMES = {
  color: new Set([
    'color',
    'colors',
    'colour',
    'colours',
    'farbe',
    'couleur',
    'kleur',
    'cor',
    'colore',
    'kolor',
    'farg',
    'renk',
  ]),
  model: new Set(['model', 'models', 'modell', 'modele', 'modelo', 'modello', 'style']),
  size: new Set([
    'size',
    'sizes',
    'maat',
    'groesse',
    'grosse',
    'taille',
    'talla',
    'taglia',
    'tamanho',
    'rozmiar',
    'storlek',
    'beden',
    'numara',
  ]),
};

/** The options split on, in the order an item's id and title name them. */
export const SPLIT_ON = ['color', 'model'];

/** "Größe", "pa_colour", "Modèle" → "grosse", "colour", "modele". */
export function normalizeOptionName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/^pa[_-]?/, '')
    .replace(/[^a-z0-9]/g, '');
}

/** What an option name means: color, model, size, or null for any other. */
export function optionKind(name) {
  const key = normalizeOptionName(name);
  for (const [kind, names] of Object.entries(OPTION_NAMES)) {
    if (names.has(key)) return kind;
  }
  return null;
}

/**
 * The colors one item's color field lists as choices: "Red, Blue; Green" →
 * three. A slash joins the colors of one multicolored product, as Google's
 * spec writes it ("Black/White"), so it doesn't split; nor does a single
 * value. Repeats, ignoring case, count once.
 *
 * @param {string | null | undefined} value
 * @returns {string[]}
 */
export function listedColors(value) {
  const seen = new Set();
  const colors = [];
  for (const part of String(value ?? '').split(/\s*[,;|]\s*/)) {
    const color = part.trim();
    if (!color || seen.has(color.toLowerCase())) continue;
    seen.add(color.toLowerCase());
    colors.push(color);
  }
  return colors;
}

const slug = (value) =>
  String(value)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * @typedef {{ id: string, options?: Record<string, string | null | undefined> }} SplitVariant
 * @typedef {{ id: string, itemGroupId?: string | null, title?: string | null, variants: SplitVariant[] }} SplitProduct
 * @typedef {{
 *   id: string,
 *   itemGroupId: string,
 *   title: string | null,
 *   values: Record<string, string>,
 *   variants: SplitVariant[],
 * }} SplitItem
 */

/**
 * A product's feed items, one per color and model it comes in, all under
 * its group: each item names the values it stands for and keeps the
 * variants (sizes and all) that have them. A variant whose color field
 * lists several colors goes into each of them. A product with no color or
 * model option, or only one value of each, stays one item.
 *
 * @param {SplitProduct} product
 * @returns {SplitItem[]}
 */
export function splitFeedItems(product) {
  const itemGroupId = String(product.itemGroupId ?? product.id);
  const title = product.title ?? null;
  const items = new Map();
  for (const variant of product.variants ?? []) {
    // Each value the variant has of each option split on.
    const choices = SPLIT_ON.map((kind) => {
      const values = [];
      for (const [name, raw] of Object.entries(variant.options ?? {})) {
        if (optionKind(name) !== kind) continue;
        const listed = kind === 'color' ? listedColors(raw) : listedColors(raw).slice(0, 1);
        values.push(...listed.filter((v) => !values.includes(v)));
      }
      return { kind, values };
    }).filter((choice) => choice.values.length);
    // Every combination of them: color × model.
    let combos = [{}];
    for (const { kind, values } of choices) {
      combos = combos.flatMap((combo) => values.map((value) => ({ ...combo, [kind]: value })));
    }
    for (const values of combos) {
      const key = SPLIT_ON.filter((kind) => values[kind])
        .map((kind) => `${kind}:${values[kind].toLowerCase()}`)
        .join('|');
      const item = items.get(key) ?? { values, variants: [] };
      item.variants.push(variant);
      items.set(key, item);
    }
  }
  if (items.size <= 1) {
    return [
      {
        id: String(product.id),
        itemGroupId,
        title,
        values: [...items.values()][0]?.values ?? {},
        variants: product.variants ?? [],
      },
    ];
  }
  return [...items.values()].map(({ values, variants }) => {
    const named = SPLIT_ON.filter((kind) => values[kind]).map((kind) => values[kind]);
    return {
      id: [product.id, ...named.map(slug)].filter(Boolean).join('-'),
      itemGroupId,
      title: title ? `${title} - ${named.join(' / ')}` : null,
      values,
      variants,
    };
  });
}

/**
 * Whether one of a product's items lists several colors: what the
 * Readiness check counts. In the catalog each variant is already its own
 * item (sync.js), so the only product listed as fewer items than its
 * colors is one whose variant stands for several of them.
 *
 * @param {SplitProduct} product
 */
export function needsSplit(product) {
  const seen = new Set();
  for (const item of splitFeedItems(product)) {
    for (const variant of item.variants) {
      if (seen.has(variant.id)) return true;
    }
    for (const variant of item.variants) seen.add(variant.id);
  }
  return false;
}
