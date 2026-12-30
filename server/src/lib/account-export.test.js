import { describe, expect, it } from 'vitest';
import {
  ENTRY_PARTS,
  brandFolders,
  formatRows,
  headerLine,
  monthsBetween,
  partName,
  partsBySection,
  planSections,
  readmeText,
  sectionEntries,
  signDownload,
  verifyDownload,
} from './account-export.js';

/** Account exports (00642): the package's plan, its files' text, the README and the link. */

const job = (over = {}) => ({
  id: 'e1',
  organization_id: 'o1',
  scope: 'workspace',
  format: 'csv',
  created_at: '2026-12-17T10:00:00Z',
  ...over,
});
const brands = [
  { id: 'b1', name: 'Acme', slug: 'acme', created_at: '2026-10-20T00:00:00Z' },
  { id: 'b2', name: 'Acme Tea', slug: 'acme', created_at: '2026-12-01T00:00:00Z' },
];

describe('planSections', () => {
  it("lists the workspace's files first, then each brand's, a month of answers a file", () => {
    const paths = planSections(job(), brands).map((s) => s.path);
    expect(paths.slice(0, 4)).toEqual([
      'workspace/organization.csv',
      'workspace/members.csv',
      'workspace/invitations.csv',
      'workspace/activity_log.csv',
    ]);
    expect(paths).toContain('brands/acme/brand.csv');
    expect(paths).toContain('brands/acme/trend_notes.csv');
    expect(paths.filter((p) => p.startsWith('brands/acme/answers/'))).toEqual([
      'brands/acme/answers/2026-10.csv',
      'brands/acme/answers/2026-11.csv',
      'brands/acme/answers/2026-12.csv',
    ]);
    // Two brands with one slug: the second's folder is told apart by its id.
    expect(paths.filter((p) => p.startsWith('brands/acme-b2/answers/'))).toEqual([
      'brands/acme-b2/answers/2026-12.csv',
    ]);
  });

  it('leaves the workspace out of a brands export, and writes NDJSON answers when asked', () => {
    const sections = planSections(job({ scope: 'brands', format: 'ndjson' }), [brands[0]]);
    expect(sections.some((s) => s.path.startsWith('workspace/'))).toBe(false);
    expect(sections.filter((s) => s.kind === 'answers').every((s) => s.format === 'ndjson')).toBe(
      true,
    );
    expect(sections.find((s) => s.path.endsWith('prompts.csv')).format).toBe('csv');
  });

  it('plans the same list again for the same job and brands', () => {
    expect(planSections(job(), brands)).toEqual(planSections(job(), brands));
  });

  it('never asks for a secret, a token, a billing id or a cost', () => {
    const columns = planSections(job(), brands).flatMap((s) => s.columns ?? []);
    const tables = planSections(job(), brands)
      .map((s) => s.table)
      .filter(Boolean);
    for (const c of columns) {
      expect(c).not.toMatch(/secret|token|key_hash|password|credential|stripe|cost|price|raw/);
    }
    expect(columns).not.toContain('webhook_url');
    for (const t of tables) {
      expect(t).not.toMatch(/api_keys|credentials|integration_accounts|ai_keys|token|prices|sso/);
    }
  });

  it('keeps every brand file within the brand: scoped on brand_id', () => {
    for (const s of planSections(job(), brands).filter((x) => x.kind === 'table')) {
      if (s.path.startsWith('brands/')) expect(s.scopeColumn).toBe('brand_id');
      else expect(s.scopeColumn).toBe('organization_id');
    }
  });
});

describe('monthsBetween and brandFolders', () => {
  it('counts months across a year', () => {
    expect(monthsBetween('2025-11-30T23:00:00Z', '2026-01-01T00:00:00Z')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
    ]);
    expect(monthsBetween('nope', '2026-01-01')).toEqual([]);
  });

  it('makes safe folder names', () => {
    const folders = brandFolders([{ id: 'x1', name: 'Café & Co!', slug: null }]);
    expect(folders.get('x1')).toBe('caf-co');
  });
});

describe('formatRows', () => {
  const section = { format: 'csv', columns: ['id', 'name', 'tags', 'payload'] };

  it('writes the section’s columns only, lists joined, objects as JSON, formulas neutralised', () => {
    const text = formatRows(
      [{ id: 1, name: '=HYPERLINK("x")', tags: ['a', 'b'], payload: { k: 1 }, secret: 's' }],
      section,
    );
    expect(text).toBe(`1,"'=HYPERLINK(""x"")","a, b","{""k"":1}"\n`);
    expect(text).not.toContain('secret');
    expect(headerLine(section)).toBe('id,name,tags,payload\n');
  });

  it('writes NDJSON with the columns only', () => {
    const text = formatRows([{ id: 1, name: 'A', other: 2 }], {
      format: 'ndjson',
      columns: ['id', 'name'],
    });
    expect(JSON.parse(text)).toEqual({ id: 1, name: 'A' });
    expect(headerLine({ format: 'ndjson', columns: ['id'] })).toBe('');
  });
});

describe('parts and entries', () => {
  it('groups parts by section, ignoring others', () => {
    const map = partsBySection([
      partName(1, 0),
      'manifest.json.gz',
      partName(0, 1),
      partName(0, 0),
    ]);
    expect([...map]).toEqual([
      [0, ['s0000-0000.gz', 's0000-0001.gz']],
      [1, ['s0001-0000.gz']],
    ]);
  });

  it('splits a long section into numbered files', () => {
    const parts = Array.from({ length: ENTRY_PARTS * 2 + 1 }, (_, i) => partName(3, i));
    const entries = sectionEntries({ path: 'brands/a/answers/2026-12.csv' }, parts);
    expect(entries.map((e) => e.name)).toEqual([
      'brands/a/answers/2026-12.csv',
      'brands/a/answers/2026-12_2.csv',
      'brands/a/answers/2026-12_3.csv',
    ]);
    expect(entries[2].parts).toHaveLength(1);
    expect(sectionEntries({ path: 'x.csv' }, undefined)).toEqual([{ name: 'x.csv', parts: [] }]);
  });
});

describe('readmeText', () => {
  it('names the brands, the files and what is left out, with the 13 months', () => {
    const text = readmeText({
      job: job(),
      orgName: 'Brewline',
      brands,
      sections: planSections(job(), brands),
    });
    expect(text).toContain('Workspace: Brewline');
    expect(text).toContain('- Acme — brands/acme/');
    expect(text).toContain('`brands/acme/answers/`');
    expect(text).toContain('13 months');
    expect(text).toContain('Left out: passwords, API keys');
    expect(text.match(/brands\/acme\/answers\//g)).toHaveLength(1);
  });
});

describe('download links', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const exp = Math.floor(now / 1000) + 300;

  it('takes a link signed for that person, while it is good', () => {
    const sig = signDownload('e1', 'u1', exp, 's');
    expect(verifyDownload('e1', 'u1', exp, sig, 's', now)).toBe(true);
    expect(verifyDownload('e1', 'u2', exp, sig, 's', now)).toBe(false);
    expect(verifyDownload('e2', 'u1', exp, sig, 's', now)).toBe(false);
    expect(verifyDownload('e1', 'u1', exp, sig, 'other', now)).toBe(false);
    expect(verifyDownload('e1', 'u1', exp, sig, 's', now + 400_000)).toBe(false);
    expect(verifyDownload('e1', 'u1', exp, sig, '', now)).toBe(false);
  });
});
