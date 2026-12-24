import { describe, expect, it } from 'vitest';
import {
  listedColors,
  needsSplit,
  normalizeOptionName,
  optionKind,
  splitFeedItems,
} from './variant-split.js';

const sizes = (color, ...list) =>
  list.map((size) => ({ id: `${color}-${size}`, options: { Color: color, Size: size } }));

describe('optionKind', () => {
  it('reads color, model and size names in the stores’ languages', () => {
    expect(optionKind('Colour')).toBe('color');
    expect(optionKind('Renk')).toBe('color');
    expect(optionKind('pa_farbe')).toBe('color');
    expect(optionKind('Modèle')).toBe('model');
    expect(optionKind('Größe')).toBe('size');
    expect(optionKind('Beden')).toBe('size');
    expect(optionKind('Material')).toBeNull();
    expect(normalizeOptionName('Größe')).toBe('grosse');
  });
});

describe('listedColors', () => {
  it('splits a list of colors, not one multicolored product', () => {
    expect(listedColors('Red, Blue; Green|red')).toEqual(['Red', 'Blue', 'Green']);
    expect(listedColors('Black/White')).toEqual(['Black/White']);
    expect(listedColors('  ')).toEqual([]);
    expect(listedColors(null)).toEqual([]);
  });
});

describe('splitFeedItems', () => {
  it('makes a product with 3 colors 3 items under one group, each with its sizes', () => {
    const product = {
      id: 'tee',
      title: 'Cotton tee',
      variants: [...sizes('Red', 'S', 'M'), ...sizes('Blue', 'S', 'M'), ...sizes('Green', 'S')],
    };
    const items = splitFeedItems(product);
    expect(items.map((i) => i.id)).toEqual(['tee-red', 'tee-blue', 'tee-green']);
    expect(new Set(items.map((i) => i.itemGroupId))).toEqual(new Set(['tee']));
    expect(items[0]).toMatchObject({ title: 'Cotton tee - Red', values: { color: 'Red' } });
    expect(items[0].variants.map((v) => v.options.Size)).toEqual(['S', 'M']);
    expect(items[2].variants).toHaveLength(1);
  });

  it('splits one item that lists several colors into one per color', () => {
    const product = {
      id: 'mug',
      itemGroupId: 'g-mug',
      variants: [{ id: 'mug', options: { color: 'White, Black, Navy' } }],
    };
    const items = splitFeedItems(product);
    expect(items.map((i) => i.values.color)).toEqual(['White', 'Black', 'Navy']);
    expect(items.every((i) => i.itemGroupId === 'g-mug')).toBe(true);
    expect(items.every((i) => i.variants[0].id === 'mug')).toBe(true);
    expect(needsSplit(product)).toBe(true);
  });

  it('splits on model', () => {
    const items = splitFeedItems({
      id: 'case',
      variants: [
        { id: 'a', options: { Model: 'iPhone 16' } },
        { id: 'b', options: { Model: 'iPhone 17' } },
      ],
    });
    expect(items.map((i) => i.id)).toEqual(['case-iphone-16', 'case-iphone-17']);
  });

  it('leaves a size-only product as one item', () => {
    const product = {
      id: 'sock',
      variants: [
        { id: 's', options: { Size: 'S' } },
        { id: 'm', options: { Beden: 'M' } },
      ],
    };
    const items = splitFeedItems(product);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'sock', itemGroupId: 'sock', values: {} });
    expect(items[0].variants).toHaveLength(2);
    expect(needsSplit(product)).toBe(false);
  });

  it('splits mixed options on color × model, keeping size and material inside', () => {
    const items = splitFeedItems({
      id: 'shoe',
      variants: [
        { id: '1', options: { Renk: 'Siyah', Model: 'Low', Beden: '40', Material: 'Leather' } },
        { id: '2', options: { Renk: 'Siyah', Model: 'Low', Beden: '41', Material: 'Leather' } },
        { id: '3', options: { Renk: 'Siyah', Model: 'High', Beden: '40' } },
        { id: '4', options: { Renk: 'Beyaz', Model: 'Low', Beden: '40' } },
      ],
    });
    expect(items.map((i) => i.id)).toEqual(['shoe-siyah-low', 'shoe-siyah-high', 'shoe-beyaz-low']);
    expect(items[0].variants.map((v) => v.id)).toEqual(['1', '2']);
  });

  it('keeps one color as one item, and counts variants already one per color as split', () => {
    expect(splitFeedItems({ id: 'x', variants: sizes('Red', 'S', 'M') })).toHaveLength(1);
    expect(needsSplit({ id: 'x', variants: [...sizes('Red', 'S'), ...sizes('Blue', 'S')] })).toBe(
      false,
    );
  });
});
