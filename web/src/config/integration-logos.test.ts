import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { INTEGRATION_LOGO_FILES, integrationLogo } from './integration-logos';
import { SOON_INTEGRATIONS } from './integrations-soon';

/** Owner (30 Nov 2026): every Integrations card shows its own logo. */
describe('integration logos', () => {
  it('points only at files that ship in /public', () => {
    for (const src of INTEGRATION_LOGO_FILES) {
      expect(existsSync(path.join(__dirname, '../../public', src)), src).toBe(true);
    }
  });

  it('has a logo for every Coming soon integration but Merchant Center', () => {
    const missing = SOON_INTEGRATIONS.map((i) => i.key).filter((k) => !integrationLogo(k).logo);
    expect(missing).toEqual(['google-merchant-center']);
  });

  it('shows near-black logos white in the dark theme, and nothing for an unknown key', () => {
    expect(integrationLogo('notion')).toEqual({
      logo: '/integrations/notion.svg',
      invertInDark: true,
    });
    expect(integrationLogo('webflow')).toEqual({
      logo: '/integrations/webflow.svg',
      invertInDark: false,
    });
    expect(integrationLogo('nope')).toEqual({});
  });
});
