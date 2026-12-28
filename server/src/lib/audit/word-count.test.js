import { describe, expect, it } from 'vitest';
import { auditContextOf } from './html-context.js';
import { runSignals } from './engine.js';
import { pageWordCount } from './word-count.js';
import { pageContext } from '../action-center/page-features.js';

/**
 * A page's words in the languages written without spaces between them
 * (Japanese, Chinese, Thai), where splitting at spaces reads a paragraph as
 * one word, and unchanged everywhere else.
 */

const EN =
  'We are a small roastery in Tokyo and roast fresh beans every morning before we send them to your home.';
const JA =
  '当社は東京の小さな焙煎所で、毎朝新鮮な豆を焼いてお届けしています。産地ごとに味が違うため、初めての方には中煎りの豆をおすすめします。';
const ZH =
  '我们是一家位于上海的小型烘焙坊，每天早晨新鲜烘焙咖啡豆并送到您家。不同产地的味道各不相同，因此我们建议初次尝试的客人选择中度烘焙的豆子。';
const TH =
  'เราเป็นโรงคั่วกาแฟเล็กๆในกรุงเทพฯและคั่วเมล็ดกาแฟสดใหม่ทุกเช้าแล้วส่งถึงบ้านคุณรสชาติของแต่ละแหล่งปลูกไม่เหมือนกัน';
const KO = '우리는 서울의 작은 로스터리이며 매일 아침 신선한 원두를 볶아 집으로 보내 드립니다.';

const bySpaces = (text) => text.split(/\s+/).length;

describe('pageWordCount', () => {
  it('counts the words of Japanese, Chinese and Thai, which have no spaces between them', () => {
    for (const text of [JA, ZH, TH]) {
      expect(bySpaces(text)).toBe(1);
      expect(pageWordCount(text)).toBeGreaterThanOrEqual(15);
      // About a word for every one to three characters, never one for each.
      expect(pageWordCount(text)).toBeLessThan(text.length / 1.2);
    }
  });

  it('leaves every language written with spaces as it was', () => {
    for (const text of [EN, KO, `${EN} Price: 12.50 € (was 15) — don't miss a well-known one! ★ ★`])
      expect(pageWordCount(text)).toBe(bySpaces(text));
  });

  it('counts a page in two languages as each is written', () => {
    expect(pageWordCount(`${EN} ${JA} ${EN}`)).toBe(2 * bySpaces(EN) + pageWordCount(JA));
    expect(pageWordCount(`${JA} ${TH}`)).toBe(pageWordCount(JA) + pageWordCount(TH));
    // A Japanese name on an English page is its own two or three words, the rest as before.
    const named = pageWordCount(`${EN} Our best seller is 抹茶ラテ.`) - bySpaces(EN) - 4;
    expect(named).toBeGreaterThanOrEqual(2);
    expect(named).toBeLessThanOrEqual(3);
  });

  it('counts a run with no letters as the one word it was, and no text as 0', () => {
    expect(pageWordCount('')).toBe(0);
    expect(pageWordCount('12 34 56 78')).toBe(4);
    expect(pageWordCount('★ ★ ★')).toBe(3);
    expect(pageWordCount(`${JA} — 12`)).toBe(pageWordCount(JA) + 2);
  });
});

describe('a page in Japanese, Chinese or Thai', () => {
  const links = ['https://www.nature.com/a', 'https://www.who.int/b', 'https://www.oecd.org/c']
    .map((href) => `<a href="${href}">出典</a>`)
    .join('');
  const article = (lang, text, times) =>
    `<html lang="${lang}"><head><title>t</title></head><body><main><h1>t</h1>${`<p>${text}</p>`.repeat(times)}${links}</main></body></html>`;
  const context = (html) =>
    auditContextOf({
      url: 'https://shop.example/blog/beans',
      statusCode: 200,
      html,
      robotsTxt: null,
      llmsTxt: null,
    });
  const signal = async (ctx, key) => (await runSignals(ctx)).find((r) => r.key === key);

  it('is as long as it reads, not one word a paragraph', async () => {
    // 40 paragraphs: a long article, where the count by spaces found some 40 words.
    for (const [lang, text] of [
      ['ja', JA],
      ['zh', ZH],
      ['th', TH],
    ]) {
      const ctx = context(article(lang, text, 40));
      expect(bySpaces(ctx.text)).toBeLessThan(60);
      expect(ctx.wordCount).toBeGreaterThanOrEqual(800);
      const length = await signal(ctx, 'length');
      expect(length.status).toBe('pass');
      expect(length.evidence.words).toBe(ctx.wordCount);
    }
  });

  it('has its outside links counted against its real words', async () => {
    // Three links in a very long article: under one a 1,000 words, where 120 "words" made it 25.
    const density = await signal(context(article('ja', JA, 120)), 'citation-density');
    expect(density.status).toBe('fail');
    expect(density.evidence.per1000Words).toBeLessThan(1);
    // The same three links in an English article about as long.
    const english = await signal(context(article('en', EN, 300)), 'citation-density');
    expect(english.status).toBe(density.status);
  });

  it("counts the same whatever the page's lang says: a Japanese page marked as English is Japanese", () => {
    const words = context(article('ja', JA, 40)).wordCount;
    expect(context(article('en', JA, 40)).wordCount).toBe(words);
    expect(context(article('ja', JA, 40).replace(' lang="ja"', '')).wordCount).toBe(words);
    // And an English page marked as Japanese is counted at its spaces.
    const english = context(article('ja', EN, 40).replaceAll('出典', 'source'));
    expect(english.wordCount).toBe(bySpaces(english.text));
  });

  it("counts the same on a competitor's page read for the Action Center", () => {
    const html = article('ja', JA, 40);
    expect(pageContext('https://rival.example/beans', html).wordCount).toBe(
      context(html).wordCount,
    );
  });
});
