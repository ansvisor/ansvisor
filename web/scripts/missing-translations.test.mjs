import { describe, expect, it } from 'vitest';
import { findGaps } from './missing-translations.mjs';

describe('findGaps', () => {
  const english = {
    nav: { home: 'Home', settings: 'Settings' },
    settings: { github: { title: 'GitHub', save: 'Save', steps: ['One', 'Two'] } },
  };

  it('finds nothing when every key is translated', () => {
    const turkish = {
      nav: { home: 'Ana sayfa', settings: 'Ayarlar' },
      settings: { github: { title: 'GitHub', save: 'Kaydet', steps: ['Bir', 'İki'] } },
    };
    expect(findGaps(english, turkish)).toEqual({ missing: [], stale: [], areas: [] });
  });

  it('counts absent and empty keys, array items included, by area', () => {
    const turkish = { nav: { home: 'Ana sayfa', settings: '  ' }, settings: { github: {} } };
    const { missing, areas } = findGaps(english, turkish);
    expect(missing).toEqual([
      'nav.settings',
      'settings.github.title',
      'settings.github.save',
      'settings.github.steps.0',
      'settings.github.steps.1',
    ]);
    expect(areas).toEqual([
      ['settings.github', 4],
      ['nav.settings', 1],
    ]);
  });

  it('lists keys English no longer has', () => {
    const turkish = {
      nav: { home: 'Ana sayfa', settings: 'Ayarlar', old: 'Eski' },
      settings: { github: { title: 'GitHub', save: 'Kaydet', steps: ['Bir', 'İki'] } },
    };
    expect(findGaps(english, turkish).stale).toEqual(['nav.old']);
  });
});
