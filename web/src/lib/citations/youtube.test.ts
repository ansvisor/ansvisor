import { describe, expect, it } from 'vitest';
import {
  groupYoutubeUrls,
  isOwnYoutubePage,
  isYoutubeUrl,
  markOwnYoutube,
  normalizeYoutubeHandle,
  youtubeAddressChannel,
  youtubeChannel,
  youtubeSide,
  youtubeSideTotals,
  youtubeVideoOwnReason,
  youtubeVideoId,
  youtubeWatchUrl,
  type YoutubeUrlInput,
} from './youtube';

const ID = 'dQw4w9WgXcQ';

describe('youtubeVideoId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc&t=10`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://youtube.com/shorts/${ID}/`,
    `https://www.youtube.com/embed/${ID}?start=5`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/v/${ID}`,
    `  https://YouTube.com/watch?v=${ID}  `,
  ])('reads the id from %s', (url) => {
    expect(youtubeVideoId(url)).toBe(ID);
  });

  it.each([
    'https://www.youtube.com/@acme',
    'https://www.youtube.com/channel/UC1234567890',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/results?search_query=shoes',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=short',
    'https://youtu.be/',
    `https://example.com/watch?v=${ID}`,
    `https://notyoutube.com/shorts/${ID}`,
    'not a url',
  ])('finds no video in %s', (url) => {
    expect(youtubeVideoId(url)).toBeNull();
  });
});

describe('youtubeChannel', () => {
  it('reads a handle, lowercased', () => {
    expect(youtubeChannel('https://www.youtube.com/@AcmeShoes/videos')).toBe('@acmeshoes');
    expect(youtubeChannel('https://www.youtube.com/%40Acme')).toBe('@acme');
  });

  it('reads channel, c and user paths as written', () => {
    expect(youtubeChannel('https://www.youtube.com/channel/UCabc/about')).toBe('channel/UCabc');
    expect(youtubeChannel('https://youtube.com/c/AcmeShoes')).toBe('c/AcmeShoes');
    expect(youtubeChannel('https://youtube.com/user/acme')).toBe('user/acme');
  });

  it('names none for a video, a playlist or another site', () => {
    expect(youtubeChannel(`https://www.youtube.com/watch?v=${ID}`)).toBeNull();
    expect(youtubeChannel(`https://youtu.be/${ID}`)).toBeNull();
    expect(youtubeChannel('https://www.youtube.com/playlist?list=PL1')).toBeNull();
    expect(youtubeChannel('https://www.youtube.com/@')).toBeNull();
    expect(youtubeChannel('https://example.com/@acme')).toBeNull();
  });
});

describe('isYoutubeUrl', () => {
  it('knows the YouTube hosts only', () => {
    expect(isYoutubeUrl('https://www.youtube.com/')).toBe(true);
    expect(isYoutubeUrl(`https://youtu.be/${ID}`)).toBe(true);
    expect(isYoutubeUrl('https://youtube.example.com/')).toBe(false);
    expect(isYoutubeUrl('')).toBe(false);
  });
});

const row = (url: string, extra: Partial<YoutubeUrlInput> = {}): YoutubeUrlInput => ({
  url,
  title: null,
  totalCitations: 1,
  resultsCiting: 1,
  models: [],
  ...extra,
});

describe('groupYoutubeUrls', () => {
  it('folds every address of a video into one row', () => {
    const { videos, pages } = groupYoutubeUrls([
      row(`https://www.youtube.com/watch?v=${ID}`, {
        title: 'Watch title',
        totalCitations: 5,
        resultsCiting: 4,
        models: ['gpt-5'],
      }),
      row(`https://youtu.be/${ID}`, {
        title: 'Short link title',
        totalCitations: 2,
        resultsCiting: 2,
        models: ['gemini', 'gpt-5'],
      }),
      row(`https://www.youtube.com/embed/${ID}`, { totalCitations: 1, resultsCiting: 1 }),
    ]);
    expect(pages).toEqual([]);
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({
      videoId: ID,
      url: youtubeWatchUrl(ID),
      title: 'Watch title',
      citations: 8,
      answers: 7,
      models: ['gemini', 'gpt-5'],
      isShort: false,
    });
    expect(videos[0].urls).toHaveLength(3);
  });

  it('keeps the title of the most-cited address that has one', () => {
    const { videos } = groupYoutubeUrls([
      row(`https://youtu.be/${ID}`, { totalCitations: 9 }),
      row(`https://www.youtube.com/watch?v=${ID}`, { title: 'Low', totalCitations: 1 }),
      row(`https://m.youtube.com/watch?v=${ID}`, { title: 'High', totalCitations: 3 }),
    ]);
    expect(videos[0].title).toBe('High');
  });

  it('marks a video cited as a Short', () => {
    const { videos } = groupYoutubeUrls([row(`https://www.youtube.com/shorts/${ID}`)]);
    expect(videos[0].isShort).toBe(true);
  });

  it('lists YouTube pages without a video apart, with their channel', () => {
    const { videos, pages } = groupYoutubeUrls([
      row('https://www.youtube.com/@Acme', { totalCitations: 2 }),
      row('https://www.youtube.com/playlist?list=PL1', { totalCitations: 3 }),
    ]);
    expect(videos).toEqual([]);
    expect(pages.map((p) => [p.url, p.channel])).toEqual([
      ['https://www.youtube.com/playlist?list=PL1', null],
      ['https://www.youtube.com/@Acme', '@acme'],
    ]);
  });

  it('leaves out addresses off YouTube and sorts by citations, then answers, then id', () => {
    const { videos } = groupYoutubeUrls([
      row('https://example.com/video'),
      row('https://youtu.be/bbbbbbbbbbb', { totalCitations: 2, resultsCiting: 1 }),
      row('https://youtu.be/aaaaaaaaaaa', { totalCitations: 2, resultsCiting: 1 }),
      row('https://youtu.be/ccccccccccc', { totalCitations: 2, resultsCiting: 2 }),
      row('https://youtu.be/ddddddddddd', { totalCitations: 5 }),
    ]);
    expect(videos.map((v) => v.videoId)).toEqual([
      'ddddddddddd',
      'ccccccccccc',
      'aaaaaaaaaaa',
      'bbbbbbbbbbb',
    ]);
  });
});

describe('the brand own videos (#3535)', () => {
  it('normalises a typed handle, a bare name or a channel address to @name', () => {
    expect(normalizeYoutubeHandle('@AcmeStudio')).toBe('@acmestudio');
    expect(normalizeYoutubeHandle('  AcmeStudio ')).toBe('@acmestudio');
    expect(normalizeYoutubeHandle('https://www.youtube.com/@AcmeStudio/videos')).toBe(
      '@acmestudio',
    );
    expect(normalizeYoutubeHandle('youtube.com/@acme.tv')).toBe('@acme.tv');
    expect(normalizeYoutubeHandle('m.youtube.com/@acme')).toBe('@acme');
  });

  it('refuses what is not a handle', () => {
    expect(normalizeYoutubeHandle('')).toBeNull();
    expect(normalizeYoutubeHandle('@ab')).toBeNull();
    expect(normalizeYoutubeHandle('acme studio')).toBeNull();
    expect(normalizeYoutubeHandle('https://www.youtube.com/channel/UC1234567890')).toBeNull();
    expect(normalizeYoutubeHandle('@' + 'a'.repeat(31))).toBeNull();
  });

  it("reads a watch address's ab_channel name", () => {
    expect(
      youtubeAddressChannel('https://www.youtube.com/watch?v=dQw4w9WgXcQ&ab_channel=Acme%20Studio'),
    ).toBe('Acme Studio');
    expect(youtubeAddressChannel('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(youtubeAddressChannel('https://example.com/?ab_channel=Acme')).toBeNull();
  });

  const video = (videoId: string, urls: string[]) => ({ videoId, urls });

  it('tells a marked video as ours by its mark', () => {
    const marks = { handles: [], videoIds: ['dQw4w9WgXcQ'] };
    expect(
      youtubeVideoOwnReason(video('dQw4w9WgXcQ', ['https://youtu.be/dQw4w9WgXcQ']), marks),
    ).toBe('marked');
    expect(
      youtubeVideoOwnReason(video('aaaaaaaaaaa', ['https://youtu.be/aaaaaaaaaaa']), marks),
    ).toBeNull();
  });

  it('tells a video as ours when an address names our channel, on letters and digits', () => {
    const marks = { handles: ['@other', '@acmestudio'], videoIds: [] };
    const named = video('aaaaaaaaaaa', [
      'https://youtu.be/aaaaaaaaaaa',
      'https://www.youtube.com/watch?v=aaaaaaaaaaa&ab_channel=Acme-Studio',
    ]);
    expect(youtubeVideoOwnReason(named, marks)).toBe('channel');
    const other = video('bbbbbbbbbbb', [
      'https://www.youtube.com/watch?v=bbbbbbbbbbb&ab_channel=RivalCo',
    ]);
    expect(youtubeVideoOwnReason(other, marks)).toBeNull();
    // A watch address without the parameter can't tell its channel.
    expect(
      youtubeVideoOwnReason(video('ccccccccccc', ['https://youtu.be/ccccccccccc']), marks),
    ).toBeNull();
  });

  it('a mark wins over the channel', () => {
    const marks = { handles: ['@acme'], videoIds: ['aaaaaaaaaaa'] };
    const v = video('aaaaaaaaaaa', ['https://www.youtube.com/watch?v=aaaaaaaaaaa&ab_channel=Acme']);
    expect(youtubeVideoOwnReason(v, marks)).toBe('marked');
  });

  it("tells a page as ours when it is on one of our channels' handles", () => {
    expect(isOwnYoutubePage({ channel: '@acme' }, ['@acme'])).toBe(true);
    expect(isOwnYoutubePage({ channel: '@acmetr' }, ['@acme', '@acmetr'])).toBe(true);
    expect(isOwnYoutubePage({ channel: '@rival' }, ['@acme'])).toBe(false);
    expect(isOwnYoutubePage({ channel: null }, ['@acme'])).toBe(false);
    expect(isOwnYoutubePage({ channel: '@acme' }, [])).toBe(false);
  });

  it('splits videos and pages into ours and others, with totals', () => {
    const groups = groupYoutubeUrls([
      row('https://youtu.be/aaaaaaaaaaa', { totalCitations: 5 }),
      row('https://www.youtube.com/watch?v=bbbbbbbbbbb&ab_channel=Acme', { totalCitations: 3 }),
      row('https://youtu.be/ccccccccccc', { totalCitations: 2 }),
      row('https://www.youtube.com/@Acme/videos', { totalCitations: 4 }),
      row('https://www.youtube.com/@Rival', { totalCitations: 1 }),
      row('https://www.youtube.com/@AcmeTR', { totalCitations: 1 }),
    ]);
    const owned = markOwnYoutube(groups, {
      handles: ['@acme', '@acmetr'],
      videoIds: ['ccccccccccc'],
    });
    expect(owned.videos.map((v) => [v.videoId, v.own])).toEqual([
      ['aaaaaaaaaaa', null],
      ['bbbbbbbbbbb', 'channel'],
      ['ccccccccccc', 'marked'],
    ]);
    expect(owned.pages.map((p) => [p.channel, p.own])).toEqual([
      ['@acme', true],
      ['@acmetr', true],
      ['@rival', false],
    ]);
    expect(youtubeSide(owned.videos, 'ours').map((v) => v.videoId)).toEqual([
      'bbbbbbbbbbb',
      'ccccccccccc',
    ]);
    expect(youtubeSide(owned.videos, 'others').map((v) => v.videoId)).toEqual(['aaaaaaaaaaa']);
    expect(youtubeSide(owned.videos, 'all')).toHaveLength(3);
    expect(youtubeSideTotals(owned.videos)).toEqual({
      ours: { videos: 2, citations: 5 },
      others: { videos: 1, citations: 5 },
    });
  });

  it('without marks no video or page is ours', () => {
    const groups = groupYoutubeUrls([
      row('https://youtu.be/aaaaaaaaaaa'),
      row('https://www.youtube.com/@Acme'),
    ]);
    const owned = markOwnYoutube(groups, null);
    expect(owned.videos.every((v) => v.own === null)).toBe(true);
    expect(owned.pages.every((p) => !p.own)).toBe(true);
  });
});
