import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProductImage, productInitial } from './_product-image';

/** A product's photo from any host, whole, or a placeholder in its place. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (node: React.ReactNode) => act(() => root.render(node));
const placeholder = () =>
  container
    .querySelector('[data-testid="product-image-placeholder"] [data-initial]')
    ?.getAttribute('data-initial') ?? null;

describe('productInitial', () => {
  it('is the first letter or digit, upper case', () => {
    expect(productInitial('lacoste polo')).toBe('L');
    expect(productInitial('“ılık” şort')).toBe('I');
    expect(productInitial('—')).toBe('');
    expect(productInitial(null)).toBe('');
    expect(productInitial('3 pack socks')).toBe('3');
  });
});

describe('ProductImage', () => {
  it('fits the whole photo into its box, from its host without a referrer', () => {
    render(<ProductImage src="https://img.example/shoe.jpg" title="White sneaker" />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://img.example/shoe.jpg');
    expect(img.className).toContain('object-contain');
    expect(img.className).not.toContain('object-cover');
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(placeholder()).toBeNull();
  });

  it('shows the placeholder for a missing photo, one that fails, or one that loads empty', () => {
    render(<ProductImage src={null} title="White sneaker" />);
    expect(container.querySelector('img')).toBeNull();
    expect(placeholder()).toBe('W');

    render(<ProductImage src="https://img.example/broken.jpg" title="Kids polo" />);
    act(() => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(placeholder()).toBe('K');

    render(<ProductImage src="https://img.example/pixel.gif" title="Tote" />);
    const img = container.querySelector('img')!;
    Object.defineProperty(img, 'naturalWidth', { value: 1 });
    act(() => {
      img.dispatchEvent(new Event('load'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(placeholder()).toBe('T');
  });

  it('tries a new photo again after one failed', () => {
    render(<ProductImage src="https://img.example/a.jpg" title="A" />);
    act(() => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    render(<ProductImage src="https://img.example/b.jpg" title="A" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://img.example/b.jpg');
  });
});
