import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { quotable, readCreatorsWeek } = await import('./creators-week.js');

const WEEK = { firstDay: '2026-12-21', lastDay: '2026-12-27' };
const state = { stored: [], urls: [], videos: [], storedError: null, asked: null, kept: [] };
const db = {
  from: (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      in: async (_column, ids) => ({
        data: state.videos.filter((v) => ids.includes(v.video_id)),
        error: null,
      }),
      limit: async () => ({ data: state.stored, error: state.storedError }),
      upsert: async (rows) => (state.kept.push([table, rows]), { error: null }),
    };
    return chain;
  },
  rpc: async (name, args) => ((state.asked = [name, args]), { data: state.urls, error: null }),
};
const follow = (creator_key, label, more = {}) => ({
  creator_key,
  label,
  followed: true,
  joined_to: null,
  ...more,
});
const cited = (url, answers, previous = 0, title = null) => ({ url, answers, previous, title });
const OLD = cited('https://medium.com/@bo/old-piece-1', 3, 9);

beforeEach(() => {
  Object.assign(state, {
    stored: [follow('medium:@bo', 'Bo')],
    urls: [OLD],
    videos: [],
    storedError: null,
    asked: null,
    kept: [],
  });
  vi.stubGlobal('fetch', vi.fn());
});

describe('the followed whose new piece AI cited last week', () => {
  it('names who, with the piece, and leaves out what was cited before and who nobody follows', async () => {
    state.urls = [
      OLD,
      cited('https://medium.com/@bo/new-piece-2?source=x', 2, 0, 'How to brew at home | Medium'),
      cited('https://medium.com/@cem/other-3', 8, 0, 'Somebody nobody follows'),
    ];
    expect(await readCreatorsWeek('b1', WEEK, db)).toEqual([
      { name: 'Bo', title: 'How to brew at home', answers: 2 },
    ]);
    expect(state.asked).toEqual([
      'citation_creator_urls',
      {
        p_brand_id: 'b1',
        p_day_from: '2026-12-21',
        p_day_to: '2026-12-27',
        p_previous_from: '2026-11-21',
        p_rank_to: '2026-12-27',
        p_domains: ['medium.com'],
      },
    ]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('counts a piece once under its addresses: cited before under one, it isn’t new', async () => {
    state.urls = [
      cited('https://medium.com/@bo/piece-1?a=1', 2),
      cited('https://medium.com/@bo/piece-1', 0, 4),
    ];
    expect(await readCreatorsWeek('b1', WEEK, db)).toBeNull();
  });

  it('finds a video’s channel, kept or asked, and a joined account’s main one', async () => {
    state.stored = [
      follow('youtube:@daily', 'Coffee Daily'),
      follow('x:@daily', 'daily', { followed: false, joined_to: 'youtube:@daily' }),
      follow('youtube:@bo', 'Bo'),
    ];
    state.videos = [
      {
        video_id: 'aaaaaaaaaaa',
        channel_url: 'https://www.youtube.com/@Daily',
        checked_at: '2026-12-01T00:00:00Z',
      },
    ];
    state.urls = [
      OLD,
      cited(
        'https://www.youtube.com/watch?v=aaaaaaaaaaa',
        5,
        0,
        'Five machines compared - YouTube',
      ),
      cited('https://x.com/daily/status/1', 1),
      cited('https://youtu.be/bbbbbbbbbbb', 4, 0, 'YouTube'),
    ];
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ author_name: 'Bo', author_url: 'https://www.youtube.com/@bo' }),
    });
    expect(await readCreatorsWeek('b1', WEEK, db)).toEqual([
      { name: 'Coffee Daily', title: 'Five machines compared', answers: 6 },
      { name: 'Bo', title: null, answers: 4 },
    ]);
    // Only the video nobody asked about, by its public id, and kept for next time.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toContain('bbbbbbbbbbb');
    expect(state.kept[0][1][0]).toMatchObject({ video_id: 'bbbbbbbbbbb', channel_name: 'Bo' });
  });

  it('says nothing for a brand with nothing cited before the week: all would look new', async () => {
    state.urls = [cited('https://medium.com/@bo/new', 2)];
    expect(await readCreatorsWeek('b1', WEEK, db)).toBeNull();
  });

  it('reads no citations with nobody followed, and survives an older database', async () => {
    state.stored = [follow('medium:@bo', 'Bo', { followed: false })];
    expect(await readCreatorsWeek('b1', WEEK, db)).toBeNull();
    state.storedError = { code: '42P01', message: 'missing' };
    expect(await readCreatorsWeek('b1', WEEK, db)).toBeNull();
    expect(state.asked).toBeNull();
  });
});

describe('quotable', () => {
  it('quotes a real title only, and cuts a long one at a word', () => {
    expect(quotable('YouTube')).toBeNull();
    expect(quotable('https://x.com/a b')).toBeNull();
    expect(quotable(null)).toBeNull();
    expect(quotable(`${'word '.repeat(40)}`).length).toBeLessThanOrEqual(91);
    expect(quotable(`${'word '.repeat(40)}`)).toMatch(/word…$/);
  });
});
