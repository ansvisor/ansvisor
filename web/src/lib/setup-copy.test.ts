import { describe, expect, it } from 'vitest';
import {
  brandRenamer,
  copiedCompetitors,
  copiedPromptGroups,
  copiedRegions,
  copiedTopics,
  pickFitting,
  promptsFitting,
  type CopiedPrompt,
} from './setup-copy';

/** Add Brand from another brand's setup (#4239). */

const from = { name: 'Acme', aliases: ['Acme Coffee', 'AC'], domain: 'acme.com' };
const rename = brandRenamer(from, { name: 'Northwind', domain: 'https://www.northwind.example/' });

const prompt = (text: string, rest: Partial<CopiedPrompt> = {}): CopiedPrompt => ({
  text,
  topic: null,
  stage: null,
  tags: [],
  platforms: ['chatgpt'],
  models: [],
  regions: ['US'],
  ...rest,
});

describe('brandRenamer', () => {
  it('puts the new name for the old one, its other names and its website, in any case', () => {
    expect(rename('Is ACME any good? acme’s beans, Acme Coffee vs acme.com')).toBe(
      'Is Northwind any good? Northwind’s beans, Northwind vs northwind.example',
    );
  });

  it('leaves longer words and two-letter aliases alone', () => {
    expect(rename('Acmeland AC units')).toBe('Acmeland AC units');
  });

  it('takes a name with special characters, and a replacement with $&, as written', () => {
    const odd = brandRenamer({ name: 'A+B (Co)', domain: '' }, { name: 'C$&D', domain: '' });
    expect(odd('best A+B (Co) bag')).toBe('best C$&D bag');
  });

  it('knows letters outside English as letters', () => {
    const tr = brandRenamer({ name: 'Çınar', domain: '' }, { name: 'Defne', domain: '' });
    expect(tr("Çınar'ın çayı, Çınarlı")).toBe("Defne'ın çayı, Çınarlı");
  });
});

describe('copiedTopics', () => {
  it('says what a changed name was, and keeps each topic once', () => {
    expect(copiedTopics({ topics: ['Acme beans', 'northwind beans', 'Mugs'] }, rename)).toEqual([
      { text: 'Northwind beans', was: 'Acme beans' },
      { text: 'Mugs' },
    ]);
  });
});

describe('copiedCompetitors', () => {
  const competitors = [
    { name: 'Fabrikam', domain: 'fabrikam.example' },
    { name: 'NW', domain: 'www.northwind.example' },
  ];
  it('leaves out the competitor that is the new brand, by its website or its name', () => {
    const self = { name: 'Northwind', domain: 'northwind.example' };
    expect(copiedCompetitors({ competitors }, self)).toEqual({
      list: [competitors[0]],
      self: 'NW',
    });
    expect(copiedCompetitors({ competitors }, { name: 'fabrikam', domain: '' }).self).toBe(
      'Fabrikam',
    );
  });
});

describe('copiedRegions', () => {
  it("swaps the old brand's main country for the new one's, each once", () => {
    expect(copiedRegions(['US', 'DE', 'TR'], 'US', 'TR')).toEqual(['TR', 'DE']);
    expect(copiedRegions([], 'US', 'TR')).toEqual(['TR']);
  });
});

describe('copiedPromptGroups', () => {
  const setup = {
    region: 'US',
    prompts: [
      prompt('best Acme beans', { topic: 'Acme beans', tags: ['a'], regions: ['US', 'DE'] }),
      prompt('best northwind beans', { topic: 'Mugs' }),
      prompt('no topic'),
      prompt('left out', { topic: 'Gone' }),
    ],
  };

  it('groups them by topic, those without one last, and each text once', () => {
    const groups = copiedPromptGroups(setup, ['Northwind beans', 'Mugs'], rename, { region: 'TR' });
    expect(groups.map((g) => [g.topic, g.prompts.map((p) => p.text)])).toEqual([
      ['Northwind beans', ['best Northwind beans']],
      ['', ['no topic']],
    ]);
    expect(groups[0].prompts[0]).toEqual({
      text: 'best Northwind beans',
      was: 'best Acme beans',
      picked: false,
      copied: true,
      tags: ['a'],
      platforms: ['chatgpt'],
      models: [],
      regions: ['TR', 'DE'],
    });
  });

  it('puts every prompt under no topic when topics are not copied, with no places of its own', () => {
    const [group, ...rest] = copiedPromptGroups(setup, null, rename, null);
    expect(rest).toEqual([]);
    expect(group.topic).toBe('');
    expect(group.prompts).toHaveLength(3);
    expect(group.prompts[0]).not.toHaveProperty('regions');
  });
});

describe("the plan's room", () => {
  it('counts a prompt once per country, and stops at the first that does not fit', () => {
    expect(promptsFitting([1, 2, 3, 1], 5)).toBe(2);
    expect(promptsFitting([1, 2], null)).toBe(2);
    expect(promptsFitting([1], 0)).toBe(0);
  });

  it('ticks a topic at a time within it, and only the topic asked', () => {
    const groups = [
      { topic: 'a', prompts: [1, 2].map((n) => ({ text: `a${n}`, picked: false })) },
      { topic: 'b', prompts: [1, 2].map((n) => ({ text: `b${n}`, picked: false })) },
    ];
    const ticks = (g: typeof groups) => g.map((x) => x.prompts.map((p) => p.picked));
    expect(ticks(pickFitting(groups, 6, () => 2))).toEqual([
      [true, true],
      [true, false],
    ]);
    expect(
      ticks(
        pickFitting(
          groups,
          null,
          () => 2,
          (_, i) => i === 1,
        ),
      ),
    ).toEqual([
      [false, false],
      [true, true],
    ]);
  });
});
