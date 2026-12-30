import { describe, expect, it } from 'vitest';
import { parseResponse } from './response-parser.js';

const brand = { brandName: 'Acme', domains: ['acme.example'], aliases: [] };
const rivals = [{ id: 'c1', name: 'Rival', domain: 'rival.example' }];
const read = (text) => parseResponse({ text, citations: [] }, brand, 'neutral', rivals);
const forms = (text) => read(text).mentionForms;

describe('mention forms', () => {
  it('reads lists: bullets, numbers and an item’s own second paragraph', () => {
    for (const item of ['- Acme: good', '* **Acme**', '+ Acme', '• Acme', '1. Acme', '2) Acme']) {
      expect(forms(`Our picks:\n\n${item}\n`)).toEqual(['list']);
    }
    expect(forms('**1. Acme** is fast')).toEqual(['list']);
    expect(forms('1️⃣ Acme')).toEqual(['list']);
    expect(forms('> - Acme')).toEqual(['list']);
    expect(forms('- Best pick\n\n  Acme ships fast.\n')).toEqual(['list']);
    expect(forms('- Best pick\n\nAcme ships fast.\n')).toEqual(['text']);
  });

  it('reads tables, their header row too, with or without outer marks', () => {
    expect(forms('| Brand | Price |\n|---|---|\n| Acme | 10 |')).toEqual(['table']);
    expect(forms('Brand | Price\n--- | ---\nAcme | 10')).toEqual(['table']);
    expect(forms('| Feature | Acme |\n|:--|--:|\n| Speed | fast |')).toEqual(['table']);
  });

  it('reads sentences, headings with them', () => {
    expect(forms('Acme is a good pick.')).toEqual(['text']);
    expect(forms('## Acme\n\nFast and cheap.')).toEqual(['text']);
    expect(forms('**Acme** is a good pick.\n\nIt ships fast.')).toEqual(['text']);
    // Not a list: a price, a year and a dash inside a sentence.
    expect(forms('**Prices**\n\n4.5 stars for Acme')).toEqual(['text']);
    expect(forms('**Note**\n\n-Acme is not an item')).toEqual(['text']);
  });

  it('counts every form an answer uses', () => {
    expect(forms('Acme leads.\n\n- Acme\n- Rival\n\n| Brand | |\n|---|---|\n| Acme | 1 |')).toEqual(
      ['list', 'text', 'table'],
    );
  });

  it('is unknown, never a sentence, when an answer has lines but no formatting', () => {
    expect(forms('Best brands\nAcme\nRival\nOther')).toEqual(['unknown']);
    expect(forms('Best brands\r\nAcme\r\nRival')).toEqual(['unknown']);
    // One plain paragraph is a sentence whatever the platform sends.
    expect(forms('Acme and Rival are both good.')).toEqual(['text']);
  });

  it('gives each competitor its own forms, and nothing to a brand not named', () => {
    const { mentionForms, competitorMentions } = read('Acme is known.\n\n1. Rival\n2. Other');
    expect(mentionForms).toEqual(['text']);
    expect(competitorMentions[0].mention_forms).toEqual(['list']);
    const none = read('- Other');
    expect(none.mentionForms).toBeNull();
    expect(none.competitorMentions[0]).not.toHaveProperty('mention_forms');
  });

  it('works in other scripts', () => {
    const ja = parseResponse(
      { text: 'おすすめ：\n\n1、星雲は人気\n2、他社', citations: [] },
      { brandName: '星雲', domains: [] },
      'neutral',
      [],
    );
    expect(ja.mentionForms).toEqual(['list']);
  });
});
