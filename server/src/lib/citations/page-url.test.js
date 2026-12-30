import { describe, expect, it } from 'vitest';
import { citedPageKey, citedPageUrl } from './page-url.js';

/** The cases 00780's SQL functions were tried with, so the two agree. */
const CASES = [
  ['https://www.a.example/p/#:~:text=Hi%20x,-y', 'https://www.a.example/p/', 'a.example/p'],
  ['http://a.example/p?utm_source=chatgpt.com', 'http://a.example/p', 'a.example/p'],
  [
    'https://a.example/p?a=1&utm_source=x&b=2#top',
    'https://a.example/p?a=1&b=2#top',
    'a.example/p?a=1&b=2#top',
  ],
  ['https://a.example/', 'https://a.example/', 'a.example'],
  ['https://a.example/?utm_source=openai', 'https://a.example/', 'a.example'],
  [
    'https://youtube.com/watch?v=abc&utm_medium=z',
    'https://youtube.com/watch?v=abc',
    'youtube.com/watch?v=abc',
  ],
  ['https://a.example/P#sec', 'https://a.example/P#sec', 'a.example/P#sec'],
];

describe('a cited address and the page it names', () => {
  it.each(CASES)('%s', (address, shown, key) => {
    expect(citedPageUrl(address)).toBe(shown);
    expect(citedPageKey(address)).toBe(key);
  });
});
