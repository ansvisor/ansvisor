import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

/**
 * The Shopify theme extension (#3811, integrations/shopify-app): its blocks'
 * schema, and the Product JSON-LD's shape. Liquid isn't run here, so the
 * template is read as text: every value it prints into the JSON goes
 * through Liquid's `json` filter (stand-in: a string), and its optional
 * fields are written so the JSON is valid with all of them and with none.
 */

const blocks = new URL(
  '../../../../integrations/shopify-app/extensions/ansvisor-theme/',
  import.meta.url,
);
const read = (path) => readFile(new URL(path, blocks), 'utf8');

function schemaOf(liquid) {
  const match = /{% schema %}([\s\S]*?){% endschema %}/.exec(liquid);
  return JSON.parse(match[1]);
}

/** The template's JSON-LD script, as written. */
function jsonLdOf(liquid) {
  return /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(liquid)[1];
}

/**
 * The script as Liquid would print it: each output a string; each `if` its
 * first branch (`all`) or its `else`, else nothing (`none`).
 */
function render(script, mode) {
  let out = script.replace(/{{[\s\S]*?}}/g, '"x"');
  const ifBlock = /{%-?\s*if [^%]*-?%}((?:(?!{%-?\s*if )[\s\S])*?){%-?\s*endif\s*-?%}/;
  while (ifBlock.test(out)) {
    out = out.replace(ifBlock, (_, body) => {
      const [first, otherwise = ''] = body.split(/{%-?\s*else\s*-?%}/);
      return mode === 'all' ? first : otherwise;
    });
  }
  return out;
}

describe('product data embed', () => {
  it('is an app embed in the head, on by its setting', async () => {
    const liquid = await read('blocks/product-data.liquid');
    const schema = schemaOf(liquid);
    expect(schema.target).toBe('head');
    expect(schema.settings).toContainEqual(
      expect.objectContaining({ id: 'product_data', type: 'checkbox', default: true }),
    );
    expect(liquid).toMatch(
      /request\.page_type == 'product' and product and block\.settings\.product_data/,
    );
  });

  it('prints every value through the json filter', async () => {
    const script = jsonLdOf(await read('blocks/product-data.liquid'));
    const outputs = script.match(/{{[\s\S]*?}}/g);
    expect(outputs.length).toBeGreaterThan(8);
    for (const output of outputs) expect(output, output).toMatch(/\|\s*json\s*}}$/);
  });

  it('is a valid Product with an Offer, with every optional field and with none', async () => {
    const script = jsonLdOf(await read('blocks/product-data.liquid'));
    const full = JSON.parse(render(script, 'all'));
    expect(full).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'x',
      url: 'x',
      image: 'x',
      description: 'x',
      sku: 'x',
      gtin: 'x',
      brand: { '@type': 'Brand', name: 'x' },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: 'x',
        bestRating: 'x',
        ratingCount: 'x',
      },
      offers: {
        '@type': 'Offer',
        url: 'x',
        price: 'x',
        priceCurrency: 'x',
        availability: 'https://schema.org/InStock',
      },
    });
    const bare = JSON.parse(render(script, 'none'));
    expect(Object.keys(bare).sort()).toEqual(
      ['@context', '@type', '@id', 'name', 'url', 'offers'].sort(),
    );
    expect(bare.offers.availability).toBe('https://schema.org/OutOfStock');
  });
});

describe('product FAQ block', () => {
  it('is an app block for the product template', async () => {
    const schema = schemaOf(await read('blocks/product-faq.liquid'));
    expect(schema.target).toBe('section');
    expect(schema.enabled_on).toEqual({ templates: ['product'] });
  });

  it('reads the app’s own metafield and escapes what it shows', async () => {
    const liquid = await read('blocks/product-faq.liquid');
    expect(liquid).toContain("assign faq_key = 'faq_' | append: product.id");
    expect(liquid).toContain('app.metafields.ansvisor[faq_key].value');
    expect(liquid).toContain('{{ item.q | escape }}');
    expect(liquid).toMatch(/{{ item\.a \| escape/);
    expect(liquid).toContain('{{ faq.jsonld | json }}');
  });

  it('names every setting in the schema locale', async () => {
    const locale = JSON.parse(await read('locales/en.default.schema.json'));
    for (const file of ['blocks/product-data.liquid', 'blocks/product-faq.liquid']) {
      const keys = JSON.stringify(schemaOf(await read(file))).match(/"t:[^"]+"/g);
      for (const key of keys) {
        const path = key.slice(3, -1).split('.');
        expect(
          path.reduce((node, part) => node?.[part], locale),
          key,
        ).toEqual(expect.any(String));
      }
    }
  });
});
