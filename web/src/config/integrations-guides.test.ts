// @vitest-environment node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aiBuilder } from './ai-builders';
import { integrationLogo } from './integration-logos';
import { GUIDE_INTEGRATIONS } from './integrations-guides';
import { SOON_INTEGRATIONS } from './integrations-soon';

describe('GUIDE_INTEGRATIONS', () => {
  it('opens a guide that is in the docs or the repository, or a page of the app', () => {
    for (const { key, guide, href, panel, repo, conversions } of GUIDE_INTEGRATIONS) {
      expect([guide, href, panel, repo, conversions].filter(Boolean), key).toHaveLength(1);
      if (panel) expect(aiBuilder(key), key).toBeDefined();
      if (repo) {
        const readme = join(__dirname, '../../../integrations', repo, 'README.md');
        expect(existsSync(readme), repo).toBe(true);
      }
      if (guide) {
        const page = join(__dirname, '../../../docs', `${guide.split('#')[0]}.mdx`);
        expect(existsSync(page), guide).toBe(true);
      }
    }
  });

  it('lists each once, never also as Coming soon, with its logo', () => {
    const keys = GUIDE_INTEGRATIONS.map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    const soon = SOON_INTEGRATIONS.map((item) => item.key);
    expect(keys.filter((key) => soon.includes(key))).toEqual([]);
    // Any server's own logs: no one product to show. The rest wait for theirs.
    expect(keys.filter((key) => !integrationLogo(key).logo)).toEqual([
      'fastly',
      'netlify',
      'webhook-logs',
      'microsoft-teams',
      'discord',
      'n8n',
      'ansvisor-cli',
      'chrome-extension',
      'vs-code',
    ]);
  });
});
