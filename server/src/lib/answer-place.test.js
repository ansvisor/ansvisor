import { describe, expect, it } from 'vitest';
import { placeReader, withoutClosingLinks, wordCount } from './answer-place.js';
import { parseResponse } from './response-parser.js';

const brand = { brandName: 'Acme', domains: ['acme.example'], aliases: ['Akme'] };
const rivals = [{ id: 'c1', name: 'Rival', domain: 'rival.example' }];
const place = (text, info = brand) =>
  parseResponse({ text, citations: [] }, info, 'neutral', rivals).mentionPlace;
const filler = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('mention place', () => {
  it('reads the third of the text the first mention falls in', () => {
    expect(place(`Acme leads. ${filler(90)}`)).toBe('beginning');
    expect(place(`${filler(45)} Acme ${filler(45)}`)).toBe('middle');
    expect(place(`${filler(90)} and Acme.`)).toBe('end');
    // The first mention, not the last.
    expect(place(`Acme ${filler(90)} Acme`)).toBe('beginning');
  });

  it('is null without a mention and short under 60 words', () => {
    expect(place(filler(90))).toBeNull();
    expect(place(`${filler(20)} Acme`)).toBe('short');
  });

  it('finds other names, and gives each competitor its own place', () => {
    expect(place(`${filler(90)} Akme`)).toBe('end');
    const { competitorMentions, mentionPlace } = parseResponse(
      { text: `Rival ${filler(90)} Acme`, citations: [] },
      brand,
      'neutral',
      rivals,
    );
    expect(mentionPlace).toBe('end');
    expect(competitorMentions[0].mention_place).toBe('beginning');
    const none = parseResponse({ text: filler(90), citations: [] }, brand, 'neutral', rivals);
    expect(none.competitorMentions[0]).not.toHaveProperty('mention_place');
  });

  it('leaves out link addresses, formatting marks and a closing list of links', () => {
    const long = `https://x.example/${'a'.repeat(3000)}`;
    expect(place(`${filler(80)} Acme [here](${long}) ok`)).toBe('end');
    expect(place(`| a | b |\n|${'-'.repeat(900)}|---|\n| Acme | ${filler(80)} |`)).toBe(
      'beginning',
    );
    const links = Array.from(
      { length: 30 },
      (_, i) => `- [A long source title number ${i}](https://s.example/${i})`,
    ).join('\n');
    expect(place(`${filler(80)} Acme.\n\n## Sources\n${links}`)).toBe('end');
    // Named only among the sources: at the very end.
    expect(place(`${filler(80)}.\n\nSources:\n${links}\n- [Acme](https://acme.example)`)).toBe(
      'end',
    );
  });

  it('works in scripts without spaces, and right to left', () => {
    const ja = { brandName: '星雲', domains: [] };
    expect(place(`星雲は人気です。${'多くの人が毎日使う製品です。'.repeat(20)}`, ja)).toBe(
      'beginning',
    );
    expect(place(`${'多くの人が毎日使う製品です。'.repeat(20)}星雲`, ja)).toBe('end');
    const ar = { brandName: 'نجمة', domains: [] };
    expect(place(`${'هذا منتج جيد جدا '.repeat(25)} نجمة`, ar)).toBe('end');
    const tr = { brandName: 'İpek', domains: [] };
    expect(place(`İpek iyi bir seçim. ${'bu ürün çok beğeniliyor '.repeat(25)}`, tr)).toBe(
      'beginning',
    );
  });

  it('never changes the score', () => {
    const at = (text) =>
      parseResponse({ text, citations: [] }, brand, 'neutral', []).visibilityScore;
    expect(at(`Acme ${filler(90)}`)).toBe(at(`${filler(90)} Acme`));
  });
});

describe('the pieces', () => {
  it('drops only a closing list of links', () => {
    expect(withoutClosingLinks('Text\n\nSources:\n- https://a.co\n- https://b.co')).toBe('Text\n');
    expect(withoutClosingLinks('See\nhttps://a.co')).toBe('See\nhttps://a.co');
    expect(withoutClosingLinks('https://a.co\nhttps://b.co')).toBe('https://a.co\nhttps://b.co');
  });

  it('counts words in any script', () => {
    expect(wordCount('one two-three don’t 4.5')).toBe(4);
    expect(wordCount('多くの人が')).toBe(3);
    expect(wordCount('이 제품은 좋다')).toBe(3);
  });

  it('answers null for no index', () => {
    expect(placeReader(filler(90))(null)).toBeNull();
  });
});
