import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// The demo's modules read the database client on import; any use of it fails here.
vi.mock('../../config/supabase.js', () => ({
  default: new Proxy(
    {},
    {
      get(_, name) {
        throw new Error(`the public demo touched the database (${String(name)})`);
      },
    },
  ),
}));

const { buildPublicSnapshot, publicSnapshotJson, SNAPSHOT_PERIODS } =
  await import('./public-snapshot.js');

const FILE = new URL(
  '../../../../web/src/lib/public-demo/snapshots/brewline.json',
  import.meta.url,
);

/** Public demo (#3839): the file the web app ships, built without a database. */
describe('the public demo snapshot', () => {
  it('is the file the web app ships (run src/scripts/build-public-demo.js when this fails)', async () => {
    expect(readFileSync(FILE, 'utf8')).toBe(publicSnapshotJson(await buildPublicSnapshot()));
  });

  it('holds only made-up sites, and no row id, date, e-mail or key', async () => {
    const text = publicSnapshotJson(await buildPublicSnapshot());
    const hosts = [...text.matchAll(/https?:\/\/([^/"\s]+)/g)].map((m) => m[1]);
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.filter((h) => !h.endsWith('.example'))).toEqual([]);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(text).not.toMatch(/@|sk-|service_role|eyJ/);
  });

  it('has figures for every period, prompt, platform and competitor', async () => {
    const s = await buildPublicSnapshot();
    expect(Object.keys(s.periods).map(Number)).toEqual(SNAPSHOT_PERIODS);
    for (const period of Object.values(s.periods)) {
      expect(period.brand.answers).toBeGreaterThan(0);
      expect(period.prompts.map((p) => p.key)).toEqual(s.prompts.map((p) => p.key));
      expect(period.platforms.map((p) => p.id)).toEqual(s.platforms);
      expect(period.competitors.map((c) => c.key)).toEqual(s.competitors.map((c) => c.key));
      for (const d of period.citations.domains) expect(s.sites).toHaveProperty([d.domain]);
    }
    // The demo has one month of data: nothing to compare the month with.
    expect(s.periods[30].before).toBeNull();
    expect(s.periods[7].before).not.toBeNull();
    expect(s.trend).toHaveLength(30);
    expect(s.trend.at(-1).daysAgo).toBe(0);
    expect(s.actions.length).toBeGreaterThan(5);
  });
});
