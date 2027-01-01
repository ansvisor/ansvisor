import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Files saved without lib/download.ts, which a trial without downloads can't
 * refuse: only a person's own, or a public page's. Anything else goes through
 * saveBlob.
 */
const OWN = [
  'components/audit/robots-builder.tsx',
  'components/prompts/bulk-import-prompts.tsx',
  'components/settings/two-factor-card.tsx',
];

describe('saved files', () => {
  it('go through saveBlob', () => {
    const src = join(process.cwd(), 'src');
    const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) => !file.includes('/tools/') && file !== 'lib/download.ts')
      .filter((file) => {
        const text = readFileSync(join(src, file), 'utf8');
        return text.includes('createObjectURL(') && /\.download = /.test(text);
      });
    expect(found.sort()).toEqual(OWN);
  });
});
