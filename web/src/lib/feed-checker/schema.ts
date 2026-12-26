/**
 * What OpenAI's product feed asks of every product, as its schema says it
 * (SCHEMA_URL, read on SCHEMA_READ_ON). When the schema changes, change this
 * file and that date together: the free feed checker (#3857) shows both.
 */
export const SCHEMA_URL = 'https://developers.openai.com/commerce/specs/file-upload/products';
export const SCHEMA_READ_ON = '2026-12-25';

/** The required fields, in the order they are worth fixing in. */
export const REQUIRED_FIELDS = [
  'item_id',
  'title',
  'url',
  'price',
  'availability',
  'image_url',
  'description',
  'brand',
  'seller_name',
  'target_countries',
] as const;
export type RequiredField = (typeof REQUIRED_FIELDS)[number];

/** Other names the schema takes for a field as they are. */
export const ACCEPTED_NAMES: Partial<Record<RequiredField, readonly string[]>> = {
  item_id: ['id', 'sku'],
};

/**
 * Names other feeds use for the same thing, most of them Google's. The schema
 * doesn't list them: they are read, and shown as names to change.
 */
export const OTHER_NAMES: Partial<Record<RequiredField, readonly string[]>> = {
  title: ['name', 'product_name'],
  url: ['link', 'product_url'],
  image_url: ['image_link'],
};

export const AVAILABILITY = [
  'in_stock',
  'out_of_stock',
  'pre_order',
  'backorder',
  'unknown',
] as const;
