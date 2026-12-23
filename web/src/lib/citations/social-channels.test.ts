import { describe, expect, it } from 'vitest';
import {
  channelOfDomain,
  groupRedditCommunities,
  groupSocialUrls,
  redditCommunity,
  socialChannelSummaries,
  trendChange,
  socialAddress,
  SOCIAL_CHANNEL_IDS,
  titleNamesBrand,
  type SocialChannelId,
  type SocialUrlInput,
} from './social-channels';

describe('channelOfDomain', () => {
  it.each([
    ['reddit.com', 'reddit'],
    ['old.reddit.com', 'reddit'],
    ['np.reddit.com', 'reddit'],
    ['www.reddit.com', 'reddit'],
    ['redd.it', 'reddit'],
    ['linkedin.com', 'linkedin'],
    ['tr.linkedin.com', 'linkedin'],
    ['lnkd.in', 'linkedin'],
    ['tiktok.com', 'tiktok'],
    ['vm.tiktok.com', 'tiktok'],
    ['instagram.com', 'instagram'],
    ['instagr.am', 'instagram'],
    ['quora.com', 'quora'],
    ['tr.quora.com', 'quora'],
    ['qr.ae', 'quora'],
    ['medium.com', 'medium'],
    ['towardsdatascience.medium.com', 'medium'],
    ['x.com', 'x'],
    ['twitter.com', 'x'],
    ['mobile.twitter.com', 'x'],
    ['t.co', 'x'],
    ['facebook.com', 'facebook'],
    ['m.facebook.com', 'facebook'],
    ['fb.com', 'facebook'],
    ['fb.watch', 'facebook'],
    ['youtube.com', 'youtube'],
    ['m.youtube.com', 'youtube'],
    ['youtu.be', 'youtube'],
  ])('puts %s on %s', (domain, channel) => {
    expect(channelOfDomain(domain)).toBe(channel);
  });

  it.each(['notreddit.com', 'reddit.com.example.org', 'example.com', 'xx.com', 'ex.com', ''])(
    'puts %s on no channel',
    (domain) => {
      expect(channelOfDomain(domain)).toBeNull();
    },
  );

  it('lists every channel once, with Other communities last', () => {
    expect(new Set(SOCIAL_CHANNEL_IDS).size).toBe(SOCIAL_CHANNEL_IDS.length);
    expect(SOCIAL_CHANNEL_IDS.at(-1)).toBe('other');
  });
});

const key = (url: string, channel: SocialChannelId) => {
  const address = socialAddress(url, channel);
  return address?.kind === 'post' ? address.key : address?.kind;
};

describe('socialAddress', () => {
  it.each([
    // Reddit: every address of a thread is its id, with or without the community.
    ['https://www.reddit.com/r/hiking/comments/1h8x2kq/best_boots/', 'reddit', '1h8x2kq'],
    ['https://old.reddit.com/r/Hiking/comments/1H8X2KQ/', 'reddit', '1h8x2kq'],
    [
      'https://m.reddit.com/r/hiking/comments/1h8x2kq/best_boots/?utm_source=share',
      'reddit',
      '1h8x2kq',
    ],
    ['https://www.reddit.com/comments/1h8x2kq', 'reddit', '1h8x2kq'],
    ['https://redd.it/1h8x2kq', 'reddit', '1h8x2kq'],
    ['https://www.reddit.com/gallery/1h8x2kq', 'reddit', '1h8x2kq'],
    // LinkedIn: a post's slug and its feed address name the same activity.
    [
      'https://www.linkedin.com/posts/jane-doe_hiking-boots-activity-7123456789012345678-AbCd',
      'linkedin',
      'activity:7123456789012345678',
    ],
    [
      'https://www.linkedin.com/feed/update/urn:li:activity:7123456789012345678/',
      'linkedin',
      'activity:7123456789012345678',
    ],
    ['https://tr.linkedin.com/pulse/best-boots-jane-doe', 'linkedin', 'pulse:best-boots-jane-doe'],
    // TikTok, Instagram (codes keep their case), Quora, Medium.
    [
      'https://www.tiktok.com/@trailco/video/7301234567890123456?lang=en',
      'tiktok',
      '7301234567890123456',
    ],
    ['https://m.tiktok.com/@trailco/video/7301234567890123456', 'tiktok', '7301234567890123456'],
    ['https://www.instagram.com/p/CxYz123AbC/?igshid=abc', 'instagram', 'CxYz123AbC'],
    ['https://www.instagram.com/reel/CxYz123AbC/', 'instagram', 'CxYz123AbC'],
    ['https://instagr.am/p/CxYz123AbC', 'instagram', 'CxYz123AbC'],
    ['https://www.quora.com/Which-hiking-boots-are-best', 'quora', 'which-hiking-boots-are-best'],
    [
      'https://www.quora.com/Which-hiking-boots-are-best/answer/Jane-Doe',
      'quora',
      'which-hiking-boots-are-best',
    ],
    ['https://medium.com/@jane/best-hiking-boots-3f2a9c1b7d4e', 'medium', '3f2a9c1b7d4e'],
    [
      'https://outdoors.medium.com/best-hiking-boots-3f2a9c1b7d4e?source=rss',
      'medium',
      '3f2a9c1b7d4e',
    ],
    ['https://medium.com/p/3f2a9c1b7d4e', 'medium', '3f2a9c1b7d4e'],
    // X: x.com and twitter.com are the same post.
    ['https://x.com/acme/status/1734567890123456789', 'x', '1734567890123456789'],
    ['https://twitter.com/acme/status/1734567890123456789?s=20', 'x', '1734567890123456789'],
    ['https://mobile.twitter.com/acme/status/1734567890123456789', 'x', '1734567890123456789'],
    // Facebook.
    ['https://www.facebook.com/acme/posts/1234567890', 'facebook', '1234567890'],
    ['https://m.facebook.com/story.php?story_fbid=1234567890&id=99', 'facebook', '1234567890'],
    [
      'https://www.facebook.com/permalink.php?story_fbid=1234567890&id=99',
      'facebook',
      '1234567890',
    ],
    ['https://www.facebook.com/watch/?v=555666777', 'facebook', '555666777'],
    ['https://www.facebook.com/groups/hikers/posts/24680/', 'facebook', '24680'],
    // YouTube, with the YouTube tab's own folding.
    ['https://youtu.be/dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
  ] as const)('reads %s as a post on %s', (url, channel, expected) => {
    expect(key(url, channel)).toBe(expected);
  });

  it.each([
    ['https://vm.tiktok.com/ZMabc123/', 'tiktok'],
    ['https://vt.tiktok.com/ZSabc123/', 'tiktok'],
    ['https://www.tiktok.com/t/ZTabc123/', 'tiktok'],
    ['https://lnkd.in/eAbC123', 'linkedin'],
    ['https://t.co/AbCdE12345', 'x'],
    ['https://qr.ae/pGabc1', 'quora'],
    ['https://link.medium.com/AbC123', 'medium'],
    ['https://fb.watch/abc123/', 'facebook'],
    ['https://www.facebook.com/share/p/AbC123/', 'facebook'],
    ['https://www.reddit.com/r/hiking/s/AbC123', 'reddit'],
  ] as const)('reads %s as a short link on %s', (url, channel) => {
    expect(key(url, channel)).toBe('short');
  });

  it.each([
    ['https://www.reddit.com/r/hiking/', 'reddit', 'r/hiking'],
    ['https://www.reddit.com/user/janedoe', 'reddit', 'u/janedoe'],
    ['https://www.linkedin.com/company/acme-outdoor/', 'linkedin', 'company/acme-outdoor'],
    ['https://www.linkedin.com/in/jane-doe', 'linkedin', 'in/jane-doe'],
    ['https://www.tiktok.com/@TrailCo', 'tiktok', '@trailco'],
    ['https://www.instagram.com/acmeoutdoor/', 'instagram', 'acmeoutdoor'],
    ['https://www.quora.com/profile/Jane-Doe', 'quora', 'profile/Jane-Doe'],
    ['https://x.com/Acme', 'x', '@acme'],
    ['https://www.facebook.com/acmeoutdoor', 'facebook', 'acmeoutdoor'],
    ['https://www.youtube.com/@Acme', 'youtube', '@acme'],
  ] as const)('reads %s as a page on %s', (url, channel, label) => {
    const address = socialAddress(url, channel);
    expect(address).toEqual(expect.objectContaining({ kind: 'page', label }));
  });

  it('reads nothing off the channel or from an address that is not one', () => {
    expect(socialAddress('https://example.com/r/hiking/comments/abc', 'reddit')).toBeNull();
    expect(socialAddress('not a url', 'reddit')).toBeNull();
  });

  it('keeps every address on Other communities as its own post, without the slash', () => {
    expect(key('https://www.pinterest.com/pin/123/', 'other')).toBe('pinterest.com/pin/123');
  });
});

describe('redditCommunity', () => {
  it('reads the community an address names, lowercased', () => {
    expect(redditCommunity('https://old.reddit.com/r/CampingGear/comments/1fq0a7c/')).toBe(
      'campinggear',
    );
    expect(redditCommunity('https://www.reddit.com/r/hiking')).toBe('hiking');
    expect(redditCommunity('https://redd.it/1fq0a7c')).toBeNull();
    expect(redditCommunity('https://www.reddit.com/user/jane')).toBeNull();
    expect(redditCommunity('https://example.com/r/hiking')).toBeNull();
  });
});

const row = (url: string, citations: number, extra: Partial<SocialUrlInput> = {}) => {
  const domain = new URL(url).hostname.replace(/^www\./, '');
  return {
    url,
    domain,
    title: null,
    totalCitations: citations,
    resultsCiting: citations - 1,
    models: ['gpt-5'],
    ...extra,
  };
};
const channelOf = (domain: string): SocialChannelId | null =>
  channelOfDomain(domain) ?? (domain === 'pinterest.com' ? 'other' : null);

describe('groupSocialUrls', () => {
  it('folds every address of a post into one row, most cited first', () => {
    const { posts, pages } = groupSocialUrls(
      [
        row('https://www.reddit.com/r/hiking/comments/1h8x2kq/best_boots/', 10, {
          title: 'Best boots?',
          models: ['gpt-5', 'gemini'],
        }),
        row('https://old.reddit.com/r/hiking/comments/1h8x2kq/', 4, { title: 'old title' }),
        row('https://redd.it/1h8x2kq', 2, { models: ['perplexity'] }),
        row('https://www.reddit.com/r/hiking/', 3),
        row('https://x.com/acme/status/17', 30),
        row('https://twitter.com/acme/status/17', 1),
        row('https://t.co/abc', 5),
        row('https://www.pinterest.com/pin/1/', 6),
        row('https://example.com/a', 99),
      ],
      channelOf,
    );
    expect(posts.map((p) => [p.channel, p.key, p.citations])).toEqual([
      ['x', '17', 31],
      ['reddit', '1h8x2kq', 16],
      ['other', 'pinterest.com/pin/1', 6],
      ['x', 'https://t.co/abc', 5],
    ]);
    const thread = posts[1];
    expect(thread).toMatchObject({
      url: 'https://www.reddit.com/r/hiking/comments/1h8x2kq/best_boots/',
      title: 'Best boots?',
      community: 'hiking',
      answers: 13,
      models: ['gemini', 'gpt-5', 'perplexity'],
      isShort: false,
    });
    expect(thread.urls).toHaveLength(3);
    expect(posts[3].isShort).toBe(true);
    expect(pages).toEqual([expect.objectContaining({ channel: 'reddit', label: 'r/hiking' })]);
  });
});

describe('groupRedditCommunities', () => {
  it('groups Reddit by community, with short-link threads apart', () => {
    const { posts, pages } = groupSocialUrls(
      [
        row('https://www.reddit.com/r/hiking/comments/a1/', 10),
        row('https://www.reddit.com/r/Hiking/comments/a2/', 5),
        row('https://www.reddit.com/r/camping/comments/b1/', 8),
        row('https://www.reddit.com/r/camping/', 9),
        row('https://redd.it/c1', 2),
        row('https://x.com/a/status/1', 50),
      ],
      channelOf,
    );
    const { communities, unknown } = groupRedditCommunities(posts, pages);
    expect(communities.map((c) => [c.name, c.citations, c.posts.length])).toEqual([
      ['camping', 17, 1],
      ['hiking', 15, 2],
    ]);
    expect(unknown).toMatchObject({ citations: 2 });
  });
});

describe('titleNamesBrand', () => {
  it('finds the brand or an alias as whole words, in any case', () => {
    expect(titleNamesBrand('Acme Outdoor Ridge 2 tent review', ['Acme Outdoor'])).toBe(true);
    expect(titleNamesBrand('Why I love ACME-outdoor gear', ['Acme Outdoor'])).toBe(true);
    expect(titleNamesBrand('Ridge tent by acme', ['Acme Outdoor', 'Acme'])).toBe(true);
    expect(titleNamesBrand('Acmeville trail guide', ['Acme'])).toBe(false);
    expect(titleNamesBrand('Anything', ['a'])).toBe(false);
  });
});

describe('socialChannelSummaries', () => {
  it('adds up each channel from the cited domains, Other communities last', () => {
    const d = (domain: string, category: string, citations: number, models = ['gpt-5']) => ({
      domain,
      category,
      totalCitations: citations,
      resultsCiting: citations - 1,
      models,
    });
    const rows = socialChannelSummaries([
      d('reddit.com', 'forum', 10),
      d('old.reddit.com', 'forum', 5, ['gemini']),
      d('pinterest.com', 'social', 50),
      d('x.com', 'social', 20),
      d('stackexchange.com', 'forum', 1),
      d('example.com', 'editorial', 99),
      d('linkedin.com', 'social', 0),
    ]);
    expect(rows.map((r) => [r.id, r.citations, r.answers])).toEqual([
      ['x', 20, 19],
      ['reddit', 15, 13],
      ['other', 51, 49],
    ]);
    expect(rows[1]).toMatchObject({
      domains: ['reddit.com', 'old.reddit.com'],
      models: ['gemini', 'gpt-5'],
    });
  });
});

describe('trendChange', () => {
  it('says the change in percent, or nothing without days before', () => {
    expect(trendChange(12, 10)).toBe(20);
    expect(trendChange(5, 10)).toBe(-50);
    expect(trendChange(3, 0)).toBeNull();
  });
});
