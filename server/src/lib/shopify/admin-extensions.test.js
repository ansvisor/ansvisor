import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { DROP_TRIGGER_HANDLE, dropPayload } = await import('./flow.js');
const { READINESS_POINTS } = await import('./readiness.js');

/**
 * The Shopify app's admin extensions (#3812, integrations/shopify-app/extensions)
 * against the server: the Flow trigger's handle and fields are what flow.js
 * sends, and the readiness block has words for every check and state the
 * server answers.
 */

const EXTENSIONS = new URL('../../../../integrations/shopify-app/extensions/', import.meta.url);
const read = (path) => readFileSync(new URL(path, EXTENSIONS), 'utf8');

describe('Flow trigger extension', () => {
  const toml = read('dropped-from-ai-cards/shopify.extension.toml');

  it('has the handle the server sends', () => {
    expect(toml).toContain(`handle = "${DROP_TRIGGER_HANDLE}"`);
    expect(toml).toContain('type = "flow_trigger"');
  });

  it('has a description Shopify takes: at most 140 characters', () => {
    const description = /^description = "([^"]+)"/m.exec(toml)?.[1];
    expect(description).toBeTruthy();
    expect(description.length).toBeLessThanOrEqual(140);
  });

  it('lists every field of the payload, and the product as a reference', () => {
    const keys = [...toml.matchAll(/^\s*key = "([^"]+)"/gm)].map((m) => m[1]);
    const payload = dropPayload(
      { lastSeenAt: '2026-12-22T03:00:00Z', platforms: ['chatgpt-shopping'] },
      { id: 'p1', external_id: '1', title: 'T' },
      { appUrl: 'https://app.example.com' },
    );
    expect(toml).toContain('type = "product_reference"');
    expect(
      Object.keys(payload)
        .filter((key) => key !== 'product_id')
        .sort(),
    ).toEqual(keys.sort());
  });
});

describe('Readiness block extension', () => {
  const locale = JSON.parse(read('product-readiness/locales/en.default.json'));

  it('targets the product page’s block', () => {
    expect(read('product-readiness/shopify.extension.toml')).toContain(
      'target = "admin.product-details.block.render"',
    );
  });

  it('declares what its source is built with', () => {
    const { dependencies } = JSON.parse(read('product-readiness/package.json'));
    expect(Object.keys(dependencies).sort()).toEqual([
      '@preact/signals',
      '@shopify/ui-extensions',
      'preact',
    ]);
    const { compilerOptions } = JSON.parse(read('product-readiness/tsconfig.json'));
    expect(compilerOptions).toMatchObject({ jsx: 'react-jsx', jsxImportSource: 'preact' });
  });

  it('has every word the block asks for', () => {
    const source = read('product-readiness/src/BlockExtension.jsx');
    const keys = [...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(5);
    for (const key of keys) {
      expect(
        key.split('.').reduce((words, part) => words?.[part], locale),
        key,
      ).toBeTruthy();
    }
  });

  it('has a title and a fix for every check', () => {
    for (const key of Object.keys(READINESS_POINTS)) {
      expect(locale.checks[key]?.title, key).toBeTruthy();
      expect(locale.checks[key]?.missing, key).toBeTruthy();
    }
    for (const key of ['typeFirst', 'structuredData', 'aiCards']) {
      expect(locale.checks[key].unknown, key).toBeTruthy();
    }
    expect(locale.checks.aiCards.pass.other).toContain('{{count}}');
    expect(locale.checks.structuredData.noSchema).toBeTruthy();
  });

  it('has words for every answer the server gives', () => {
    for (const status of ['not_connected', 'no_plan', 'not_found', 'failed']) {
      expect(locale.status[status], status).toBeTruthy();
    }
  });
});
