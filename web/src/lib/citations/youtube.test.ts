import { describe, expect, it } from 'vitest';
import {
  groupYoutubeUrls,
  isYoutubeUrl,
  youtubeChannel,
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
