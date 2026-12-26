import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import type { Brand } from '@/types';

// An in-memory localStorage for the brand store to persist to: the test environment may have none.
const memory = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, String(value)),
    removeItem: (key: string) => memory.delete(key),
    clear: () => memory.clear(),
  },
});
const { useBrandStore } = await import('@/stores/use-brand-store');
const { AuditPrintHeader, printDocumentPage, usePrintSetup } = await import('./audit-print');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * A Site Audit report printed or saved as a PDF (#3628): its header on
 * paper, and the page set up for print (light theme, every <details> open,
 * the PDF named by the page), put back after.
 */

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
  document.documentElement.classList.remove('dark');
  document.documentElement.style.colorScheme = '';
  useBrandStore.setState({ brands: [] });
});

const render = (node: React.ReactNode) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    ),
  );

const printing = (event: 'beforeprint' | 'afterprint') =>
  act(() => void window.dispatchEvent(new Event(event)));

describe('printDocumentPage', () => {
  it('drops the scheme and a closing slash', () => {
    expect(printDocumentPage('https://northwind.example/pricing/')).toBe(
      'northwind.example/pricing',
    );
    expect(printDocumentPage('http://northwind.example')).toBe('northwind.example');
  });
});

describe('usePrintSetup', () => {
  function Report({ title }: { title: string | null }) {
    usePrintSetup(title);
    return (
      <div data-audit-print="">
        <details>
          <summary>Compare with previous</summary>
        </details>
      </div>
    );
  }
  const details = () => container.querySelector('details')!;

  it('prints in the light theme with every section open, then puts the page back', () => {
    document.title = 'Ansvisor';
    document.documentElement.classList.add('dark');
    render(<Report title="Site Audit report - northwind.example" />);

    printing('beforeprint');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(details().open).toBe(true);
    expect(document.title).toBe('Site Audit report - northwind.example');

    printing('afterprint');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(details().open).toBe(false);
    expect(document.title).toBe('Ansvisor');
  });

  it('leaves a light page light', () => {
    render(<Report title="Site Audit report - northwind.example" />);
    printing('beforeprint');
    printing('afterprint');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('does nothing without a report to print', () => {
    document.title = 'Ansvisor';
    document.documentElement.classList.add('dark');
    render(<Report title={null} />);
    printing('beforeprint');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.title).toBe('Ansvisor');
    expect(details().open).toBe(false);
  });
});

describe('AuditPrintHeader', () => {
  it('names the brand and when the page was audited and printed', () => {
    useBrandStore.setState({
      brands: [{ id: 'b1', name: 'Northwind', domains: [] } as unknown as Brand],
    });
    render(<AuditPrintHeader brandId="b1" auditedAt="2026-10-17T09:00:00.000Z" />);
    const header = container.querySelector('[data-slot="audit-print-header"]')!;
    expect(header.textContent).toContain('Northwind');
    expect(header.textContent).toContain('Site Audit report');
    expect(header.textContent).toContain('Audited Oct 17, 2026');
    expect(header.textContent).toContain('Printed');
    // On paper only.
    expect(header.className).toContain('hidden');
    expect(header.className).toContain('print:flex');
  });

  it('still titles the report when the brand isn’t loaded', () => {
    render(<AuditPrintHeader brandId="b-missing" auditedAt="2026-10-17T09:00:00.000Z" />);
    expect(container.textContent).toContain('Site Audit report');
  });
});
