import { describe, expect, it } from 'vitest';
import { creatorOf } from './address';

const key = (url: string) => creatorOf(url)?.key ?? null;

describe('creatorOf', () => {
  it.each([
    ['https://www.reddit.com/r/Coffee/comments/1abc/which_machine/', 'reddit:r/coffee'],
    ['https://old.reddit.com/r/coffee/', 'reddit:r/coffee'],
    ['https://medium.com/@Jane/filter-guide-0123456789ab?source=x', 'medium:@jane'],
    ['https://jane.medium.com/filter-guide-0123456789ab', 'medium:@jane'],
    ['https://medium.com/coffee-weekly/story-0123456789ab', 'medium:coffee-weekly'],
    ['https://notes.substack.com/p/fresh', 'substack:notes'],
    ['https://open.substack.com/pub/notes/p/fresh', 'substack:notes'],
    ['https://www.linkedin.com/posts/jane-doe_office-activity-7123456-x', 'linkedin:in/jane-doe'],
    ['https://tr.linkedin.com/in/jane-doe', 'linkedin:in/jane-doe'],
    ['https://www.tiktok.com/@Jane/video/123', 'tiktok:@jane'],
    ['https://twitter.com/Jane/status/1', 'x:@jane'],
    ['https://x.com/jane', 'x:@jane'],
    ['https://www.facebook.com/CoffeeFans/posts/1', 'facebook:coffeefans'],
    ['https://www.facebook.com/groups/brewers/posts/1', 'facebook:groups/brewers'],
    ['https://www.youtube.com/@Jane/videos', 'youtube:@jane'],
    ['https://youtu.be/abcdefghijk?t=3', 'youtube:video/abcdefghijk'],
    ['https://www.instagram.com/jane/reel/AbC/', 'instagram:@jane'],
    ['https://www.instagram.com/reel/AbC/?hl=en', 'instagram:post/AbC'],
    ['https://www.quora.com/Which-one/answer/Jane', 'quora:question/which-one'],
    ['https://eksisozluk.com/espresso--31872', 'eksisozluk:question/espresso--31872'],
    ['https://t.me/s/brewers', 'telegram:brewers'],
    ['https://github.com/Owner/repo/issues/1', 'github:owner'],
  ])('%s', (url, expected) => {
    expect(key(url)).toBe(expected);
  });

  it('names nobody for a home page, a list, another site or a link that is no web page', () => {
    for (const url of [
      'https://www.reddit.com',
      'https://www.youtube.com/',
      'https://www.youtube.com/results?search_query=x',
      'https://github.com/topics/coffee',
      'https://x.com/search?q=coffee',
      'https://notreddit.com/r/coffee',
      'https://support.discord.com/hc/en-us/articles/1',
      'javascript:alert(1)',
      'not a url',
    ]) {
      expect(key(url), url).toBeNull();
    }
  });

  it('says what a place is', () => {
    expect(creatorOf('https://www.reddit.com/r/Coffee/')).toMatchObject({
      kind: 'community',
      label: 'r/Coffee',
    });
    // A reel's address doesn't say whose it is.
    expect(creatorOf('https://www.instagram.com/reel/AbC/')).toMatchObject({
      kind: 'post',
      label: null,
    });
  });
});
