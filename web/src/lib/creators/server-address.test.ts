import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { youtubeVideoId } from '@/lib/citations/youtube';
import { CREATOR_CHANNELS, creatorOf } from './address';

/**
 * The server tells whose a cited address is with a file of its own
 * (server/src/lib/creators/address.js, for the Monday summary). The two must
 * agree, or a followed person's new piece goes unnoticed.
 */
const source = readFileSync(
  join(__dirname, '../../../../server/src/lib/creators/address.js'),
  'utf8',
);
const server = (await import(
  /* @vite-ignore */ `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`
)) as {
  creatorKey: (url: string) => string | null;
  creatorDomains: (keys: string[]) => string[];
  youtubeVideoId: (url: string) => string | null;
};

const ADDRESSES = [
  'https://www.youtube.com/@Coffee.Daily/videos',
  'https://www.youtube.com/channel/UCabc_DEF',
  'https://www.youtube.com/c/CoffeeDaily',
  'https://www.youtube.com/user/Coffee',
  'https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=3',
  'https://youtu.be/dQw4w9WgXcQ',
  'https://www.youtube.com/shorts/dQw4w9WgXcQ',
  'https://www.youtube.com/playlist?list=PL1',
  'https://www.reddit.com/r/Coffee/comments/abc/best_grinder/',
  'https://old.reddit.com/r/espresso',
  'https://www.reddit.com/user/Jane_D/',
  'https://www.reddit.com/u/Jane_D/',
  'https://redd.it/abc',
  'https://www.instagram.com/Coffee.Daily/',
  'https://www.instagram.com/reel/AbC123/',
  'https://www.instagram.com/explore/tags/coffee/',
  'https://www.linkedin.com/in/Jane-Doe/',
  'https://tr.linkedin.com/company/acme',
  'https://www.linkedin.com/posts/jane-doe_coffee-activity-123-abc',
  'https://www.linkedin.com/pulse/how-to-brew-jane-doe',
  'https://www.tiktok.com/@Jane/video/123',
  'https://vm.tiktok.com/ZM123/',
  'https://www.facebook.com/CoffeeClub/posts/1',
  'https://www.facebook.com/groups/CoffeeLovers/permalink/1/',
  'https://www.facebook.com/profile.php?id=1000',
  'https://www.facebook.com/people/Jane-Doe/1000123/',
  'https://www.facebook.com/p/Coffee-Club-1000123/',
  'https://www.facebook.com/watch/?v=123',
  'https://fb.watch/abc/',
  'https://x.com/Jane/status/1',
  'https://twitter.com/i/web/status/1',
  'https://medium.com/@Jane/brewing-123',
  'https://jane.medium.com/brewing-123',
  'https://medium.com/Better-Coffee/brewing-123',
  'https://medium.com/tag/coffee',
  'https://coffee.substack.com/p/brewing',
  'https://open.substack.com/pub/Coffee/p/brewing',
  'https://substack.com/@Jane',
  'https://www.quora.com/profile/Jane-Doe',
  'https://www.quora.com/What-is-the-best-grinder',
  'https://www.pinterest.com/Jane/boards/',
  'https://www.pinterest.com/pin/123/',
  'https://www.threads.net/@Jane/post/1',
  'https://bsky.app/profile/Jane.bsky.social/post/1',
  'https://www.twitch.tv/Jane',
  'https://www.twitch.tv/directory',
  'https://t.me/s/CoffeeNews',
  'https://t.me/+abc',
  'https://discord.gg/AbC',
  'https://discord.com/invite/AbC',
  'https://open.spotify.com/show/1',
  'https://github.com/Jane/repo',
  'https://github.com/topics/coffee',
  'https://gist.github.com/Jane/1',
  'https://dev.to/Jane/post',
  'https://www.producthunt.com/@Jane',
  'https://www.producthunt.com/posts/acme',
  'https://eksisozluk.com/biri/Jane',
  'https://eksisozluk.com/kahve--123',
  'https://www.tiktok.com/',
  'https://example.com/@jane',
  'https://notmedium.com/@jane/x',
  'ftp://x.com/jane',
  'not an address',
];

describe('the server’s reading of an address', () => {
  it.each(ADDRESSES)('agrees with the web’s: %s', (url) => {
    const web = creatorOf(url);
    const named = web && (web.kind === 'person' || web.kind === 'community') ? web.key : null;
    expect(server.creatorKey(url)).toBe(named);
    expect(server.youtubeVideoId(url)).toBe(youtubeVideoId(url));
  });

  it('knows every platform that names people, with the same sites', () => {
    const named = new Set<string>();
    for (const url of ADDRESSES) {
      const web = creatorOf(url);
      if (web && web.kind !== 'post' && web.kind !== 'question') named.add(web.channel);
    }
    for (const { id, domains } of CREATOR_CHANNELS) {
      // Spotify's addresses only ever name a show.
      expect(named.has(id), id).toBe(id !== 'spotify');
      if (id !== 'spotify') expect(server.creatorDomains([`${id}:x`])).toEqual([...domains]);
    }
  });
});
