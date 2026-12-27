import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import { dashboardNav } from '@/config/dashboard';
import { GUIDE_PLACES, guideAreas, type GuideGates } from '@/lib/guide';
import { GUIDE_TOPICS, topicsOf } from '@/lib/guide-topics';
import { walkStart } from '@/lib/guide-walks';

const all: GuideGates = {
  brandPrefs: { ecommerce: true },
  hiddenSections: new Set(),
  chatAgentic: true,
  canUse: () => true,
  ads: true,
  portfolio: true,
  mcp: true,
  settings: new Set([
    'brands',
    'integrations',
    'roles-access',
    'menu-access',
    'notifications',
    'billing',
    'api-keys',
    'organization',
  ]),
};
const ids = (gates: Partial<GuideGates> = {}) =>
  guideAreas(dashboardNav, { ...all, ...gates }).map((area) => area.id);
const rows = (id: string, gates: Partial<GuideGates> = {}) =>
  guideAreas(dashboardNav, { ...all, ...gates })
    .find((area) => area.id === id)
    ?.rows.map((row) => row.id);

const text = (key: string) =>
  key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], en);

describe('the Guide', () => {
  it('lists the menu in its order, then Chat above MCP, and Settings last', () => {
    expect(ids()).toEqual([
      'portfolio',
      'insights',
      'prompts',
      'competitors',
      'traffic',
      'ads',
      'dashboards',
      'reports',
      'action-center',
      'content',
      'audit',
      'chat',
      'mcp',
      'settings',
    ]);
  });

  it('has words for every area and every page of the menu', () => {
    const areas = guideAreas(dashboardNav, all);
    for (const item of dashboardNav.flatMap((group) => group.items)) {
      const area = areas.find((a) => a.icon === item.icon && a.group !== undefined);
      expect(area, item.title).toBeDefined();
      for (const child of item.children ?? []) {
        expect(
          area!.rows.some((row) => row.href === child.href),
          `${item.title} › ${child.title}`,
        ).toBe(true);
      }
    }
    for (const area of areas) {
      expect(text(area.label), area.label).toEqual(expect.any(String));
      expect(text(`guide.questions.${area.id}`), area.id).toEqual(expect.any(String));
      expect(area.rows.length, area.id).toBeGreaterThan(0);
      for (const row of area.rows) {
        expect(text(row.label), row.label).toEqual(expect.any(String));
        expect(text(`guide.rows.${row.id}.see`), row.id).toEqual(expect.any(String));
      }
    }
  });

  it('links only to guides the documentation has', () => {
    for (const { docs } of guideAreas(dashboardNav, all)) {
      if (docs) expect(existsSync(join(process.cwd(), '../docs/guides', `${docs}.mdx`))).toBe(true);
    }
  });

  it('leaves out what the person’s menu leaves out', () => {
    expect(ids({ hiddenSections: new Set(['content']) })).not.toContain('content');
    expect(ids({ ads: false, portfolio: false, mcp: false })).toEqual(
      ids().filter((id) => !['ads', 'portfolio', 'mcp'].includes(id)),
    );
    expect(rows('insights', { brandPrefs: { ecommerce: false } })).not.toContain('products');
    expect(rows('insights', { hiddenSections: new Set(['mentions']) })).not.toContain('mentions');
  });

  it('keeps Settings to the sections the person has, roles with the team', () => {
    expect(rows('settings')).toEqual([
      'sBrands',
      'sIntegrations',
      'sTeam',
      'sRoles',
      'sMenu',
      'sNotifications',
      'sBilling',
      'sApi',
    ]);
    expect(rows('settings', { settings: new Set(['notifications']) })).toEqual(['sNotifications']);
    expect(ids({ settings: new Set() })).not.toContain('settings');
  });
});

it('knows the place of every tab that has topics', () => {
  for (const id of Object.keys(GUIDE_TOPICS)) expect(GUIDE_PLACES[id], id).toBeDefined();
  expect(GUIDE_PLACES.citations.area).toBe('insights');
  expect(GUIDE_PLACES.aPages.area).toBe('audit');
  expect(GUIDE_PLACES.agents.area).toBe('chat');
});

it('knows the page every topic is done on, so none lacks its Do it together', () => {
  const rows = guideAreas(dashboardNav, all).flatMap((area) => area.rows);
  const pages = new Set(
    rows.flatMap((row) => [...(row.href ? [row.href.split('?')[0]] : []), ...(row.pages ?? [])]),
  );
  const lost = topicsOf(rows.map((row) => row.id)).filter(({ topic }) => {
    const start = walkStart(topic.id);
    return start && !pages.has(start.split('?')[0]);
  });
  // A white-label report starts in a part of Settings the Guide has no line for.
  expect(lost.map(({ topic }) => topic.id)).toEqual(['mRepBrand']);
});
