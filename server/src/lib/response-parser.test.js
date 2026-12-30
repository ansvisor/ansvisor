import { describe, it, expect } from 'vitest';
import {
  brandMentionRanges,
  computeMentionPosition,
  countBrandMentions,
  parseResponse,
  mentionExcerpt,
  ownCitationPosition,
  rescoreForSentiment,
  sentimentBonus,
  unanalysedSentiment,
} from './response-parser.js';

describe('response-parser', () => {
  describe('countBrandMentions', () => {
    it('should count occurrences of brand name and its domains case-insensitively', () => {
      const brand = {
        brandName: 'Acme',
        domains: ['acme.com', 'acme-corp.com'],
      };
      const text =
        'Acme is great. You can visit acme.com or email contact@acme-corp.com. ACME is case-insensitive.';
      // Acme, acme.com, acme-corp.com and ACME: a domain is one mention, not
      // one more for the "acme" in it.
      expect(countBrandMentions(text, brand)).toBe(4);
    });

    it('should strip URLs to prevent double-counting domains in markdown link URLs or bare URLs', () => {
      const brand = {
        brandName: 'Acme',
        domains: ['acme.com'],
      };
      // Markdown link: [Acme](https://acme.com/about)
      // If stripped, it becomes: Acme (which has 1 mention of brandName). The domain acme.com in the URL is stripped and NOT counted.
      const text =
        'Check [Acme](https://acme.com/about) or go to bare URL https://acme.com/home directly.';
      // Stripped text should be: "Check Acme or go to bare URL  directly."
      // Mentions: "Acme" (1 mention). "acme.com" should not appear in the stripped text.
      expect(countBrandMentions(text, brand)).toBe(1);
    });

    it('counts a name glued to a markdown link before or after it', () => {
      const brand = { brandName: 'Acme University', aliases: [], domains: [] };
      expect(
        countBrandMentions('Acme University[example.com](https://example.com/x) is good', brand),
      ).toBe(1);
      expect(
        countBrandMentions('See [example.com](https://example.com/x)Acme University today', brand),
      ).toBe(1);
    });

    it('should return 0 if there are no brand mentions or domains in the text', () => {
      const brand = {
        brandName: 'Acme',
        domains: ['acme.com'],
      };
      const text = 'Some other text about Globex and globex.com.';
      expect(countBrandMentions(text, brand)).toBe(0);
    });
  });

  describe('unanalysedSentiment', () => {
    const brand = { brandName: 'Acme', domains: [] };

    it('is neutral when the answer doesn’t name the brand', () => {
      expect(unanalysedSentiment(0, brand)).toEqual({
        sentiment: 'neutral',
        confidence: 0,
        reason: 'Brand not mentioned',
      });
    });

    it('is neutral when staff turned the brand’s sentiment off (00622)', () => {
      expect(unanalysedSentiment(3, { ...brand, sentimentEnabled: false })).toEqual({
        sentiment: 'neutral',
        confidence: 0,
        reason: 'Sentiment is off for this brand',
      });
    });

    it('asks for a model when the brand is named and its sentiment is on, or not said', () => {
      expect(unanalysedSentiment(1, { ...brand, sentimentEnabled: true })).toBeNull();
      expect(unanalysedSentiment(1, brand)).toBeNull();
    });
  });

  describe('parseResponse', () => {
    const brand = {
      brandName: 'Acme',
      domains: ['acme.com', 'acme-corp.com'],
    };

    describe('brand mention count', () => {
      it('should count brand mentions in response object, stripping URLs first', () => {
        const response = {
          text: 'We recommend [Acme](https://acme.com). Acme rules!',
          citations: [{ url: 'https://acme.com', title: 'Acme Inc' }],
        };
        const result = parseResponse(response, brand, 'neutral');
        // Stripped: "We recommend Acme. Acme rules!"
        // Mentions: "Acme" (2)
        expect(result.mentionCount).toBe(2);
      });
    });

    describe('citation count', () => {
      it('should count case-insensitive hostname matches against citations[].url', () => {
        const response = {
          text: 'Acme is featured in these links.',
          citations: [
            { url: 'https://ACME.com/page1', title: 'Page 1' },
            { url: 'https://www.acme-corp.com/info', title: 'Page 2' },
          ],
        };
        const result = parseResponse(response, brand, 'neutral');
        // acme.com matches ACME.com/page1; acme-corp.com matches the www variant.
        expect(result.citationCount).toBe(2);
      });

      it('should count subdomains of a brand domain', () => {
        const response = {
          text: 'Acme docs.',
          citations: [{ url: 'https://docs.acme.com/setup', title: 'Docs' }],
        };
        const result = parseResponse(response, brand, 'neutral');
        expect(result.citationCount).toBe(1);
      });

      it('should NOT count a brand domain appearing in another site path or query', () => {
        const response = {
          text: 'Acme is referenced.',
          citations: [
            { url: 'https://other.com/acme-corp.com/info', title: 'Path lookalike' },
            { url: 'https://other.com/?ref=acme.com', title: 'Query lookalike' },
          ],
        };
        const result = parseResponse(response, brand, 'neutral');
        // The hostname is other.com in both — matches the Citations page's
        // classification, which the stored count must agree with.
        expect(result.citationCount).toBe(0);
      });

      it('should count a citation once even if multiple brand domains match it', () => {
        const response = {
          text: 'Acme link.',
          citations: [{ url: 'https://acme.com/acme-corp.com', title: 'Double match' }],
        };
        const result = parseResponse(response, brand, 'neutral');
        // Only one citation exists, so citationCount should be at most 1
        expect(result.citationCount).toBe(1);
      });
    });

    describe('visibility score calculation', () => {
      // Visibility Score rules:
      // Mention component: Math.min(mentionCount * 10, 40)
      // Citation component: Math.min(citationCount * 15, 30)
      // Citation ratio bonus: Math.round((citationCount / totalCitations) * 15)
      // Sentiment bonus:
      //   positive -> +15
      //   neutral and mentionCount > 0 -> +7
      //   else -> 0
      // Max score = 100

      it('should compute score with positive sentiment and mention/citation counts', () => {
        const response = {
          text: 'Acme Acme Acme Acme', // 4 mentions -> 40 points
          citations: [
            { url: 'https://acme.com', title: 'Link 1' }, // 1 citation -> 15 points
            { url: 'https://other.com', title: 'Link 2' },
          ],
        };
        // totalCitations = 2, citationCount = 1
        // citation ratio = 1/2 * 15 = 7.5 -> Math.round(7.5) = 8 points
        // sentiment = positive -> 15 points
        // Expected score = 40 + 15 + 8 + 15 = 78
        const result = parseResponse(response, brand, 'positive');
        expect(result.visibilityScore).toBe(78);
      });

      it('should compute score with neutral sentiment and mentionCount > 0', () => {
        const response = {
          text: 'Acme Acme', // 2 mentions -> 20 points
          citations: [
            { url: 'https://acme.com', title: 'Link 1' }, // 1 citation -> 15 points
          ],
        };
        // totalCitations = 1, citationCount = 1
        // citation ratio = 1/1 * 15 = 15 points
        // sentiment = neutral, mentionCount > 0 -> 7 points
        // Expected score = 20 + 15 + 15 + 7 = 57
        const result = parseResponse(response, brand, 'neutral');
        expect(result.visibilityScore).toBe(57);
      });

      it('should compute score with negative sentiment', () => {
        const response = {
          text: 'Acme Acme', // 2 mentions -> 20 points
          citations: [
            { url: 'https://acme.com', title: 'Link 1' }, // 1 citation -> 15 points
          ],
        };
        // totalCitations = 1, citationCount = 1
        // citation ratio = 1/1 * 15 = 15 points
        // sentiment = negative -> 0 points
        // Expected score = 20 + 15 + 15 + 0 = 50
        const result = parseResponse(response, brand, 'negative');
        expect(result.visibilityScore).toBe(50);
      });

      it('should cap the visibility score at 100', () => {
        const response = {
          text: 'Acme Acme Acme Acme Acme Acme', // 6 mentions -> capped at 40
          citations: [
            { url: 'https://acme.com', title: 'Link 1' }, // 2 citations -> capped at 30
            { url: 'https://acme-corp.com', title: 'Link 2' },
          ],
        };
        // totalCitations = 2, citationCount = 2
        // citation ratio = 2/2 * 15 = 15 points
        // sentiment = positive -> 15 points
        // Total before cap: 40 + 30 + 15 + 15 = 100
        const result = parseResponse(response, brand, 'positive');
        expect(result.visibilityScore).toBe(100);
      });
    });

    describe('competitor mentions', () => {
      const competitors = [
        { id: '1', name: 'Globex', domain: 'globex.com' },
        { id: '2', name: 'Initech', domain: '' }, // missing domain
      ];

      it('should compute metrics for each competitor', () => {
        const response = {
          text: 'Globex is alright, but Initech is better. Check globex.com or initech.org.',
          citations: [
            { url: 'https://globex.com/about', title: 'Globex Inc' },
            { url: 'https://initech.org/info', title: 'Initech Inc' },
          ],
        };
        const result = parseResponse(response, brand, 'neutral', competitors);

        // Globex: its name and its domain (one mention each) = 2 mentions,
        // 20 points; 1 citation 15, half of the sources 8, neutral 7.
        const globexResult = result.competitorMentions.find((c) => c.competitor_id === '1');
        expect(globexResult).toBeDefined();
        expect(globexResult.name).toBe('Globex');
        expect(globexResult.domain).toBe('globex.com');
        expect(globexResult.mention_count).toBe(2);
        expect(globexResult.citation_count).toBe(1);
        expect(globexResult.visibility_score).toBe(50);

        // Competitor 2 (Initech):
        // Name: Initech (1 mention + 1 matching inside initech.org due to word boundaries = 2 mentions)
        // Domain: "" (ignored)
        // Citations: domain is empty -> total 0 citations
        // score logic for competitor:
        //   mention component: Math.min(2 * 10, 40) = 20
        //   citation component: Math.min(0 * 15, 30) = 0
        //   citation ratio bonus: 0
        //   sentiment is always neutral, mentions = 2 > 0 -> 7
        //   expected score = 20 + 0 + 0 + 7 = 27
        const initechResult = result.competitorMentions.find((c) => c.competitor_id === '2');
        expect(initechResult).toBeDefined();
        expect(initechResult.name).toBe('Initech');
        expect(initechResult.domain).toBe('');
        expect(initechResult.mention_count).toBe(2);
        expect(initechResult.citation_count).toBe(0);
        expect(initechResult.visibility_score).toBe(27);
      });

      it('counts competitor citations by hostname, not substring', () => {
        const comps = [{ id: '1', name: 'Globex', domain: 'globex.com' }];
        const response = {
          text: 'Globex compared.',
          citations: [
            // exact host, subdomain and www all count, like the brand rule
            { url: 'https://globex.com/about', title: 'a' },
            { url: 'https://blog.globex.com/post', title: 'b' },
            { url: 'https://www.globex.com/pricing', title: 'c' },
            // domain inside another site's host, path or query does not
            { url: 'https://notglobex.com/', title: 'd' },
            { url: 'https://news.com/story?src=globex.com', title: 'e' },
            { url: 'https://news.com/globex.com-review', title: 'f' },
          ],
        };
        const result = parseResponse(response, brand, 'neutral', comps);
        expect(result.competitorMentions[0].citation_count).toBe(3);
      });
    });

    describe('edge cases', () => {
      it('should handle empty text and citations gracefully', () => {
        const response = {
          text: '',
          citations: [],
        };
        const result = parseResponse(response, brand, 'neutral');
        expect(result.mentionCount).toBe(0);
        expect(result.citationCount).toBe(0);
        expect(result.visibilityScore).toBe(0);
        expect(result.competitorMentions).toEqual([]);
      });

      it('should handle zero mentions and zero citations with non-zero total citations', () => {
        const response = {
          text: 'Completely unrelated text about other things.',
          citations: [{ url: 'https://unrelated.com', title: 'Unrelated' }],
        };
        const result = parseResponse(response, brand, 'neutral');
        expect(result.mentionCount).toBe(0);
        expect(result.citationCount).toBe(0);
        expect(result.visibilityScore).toBe(0);
      });
    });
  });

  describe('computeMentionPosition', () => {
    const brand = { brandName: 'Acme', domains: ['acme.com'] };
    const competitors = [
      { id: 'c1', name: 'Globex', domain: 'globex.com' },
      { id: 'c2', name: 'Initech', domain: 'initech.com' },
      { id: 'c3', name: 'Umbrella', domain: 'umbrella.com' },
    ];

    it('ranks the brand first when it is named before every competitor', () => {
      const text = 'Acme leads the market, ahead of Globex and Initech.';
      expect(computeMentionPosition(text, brand, competitors)).toMatchObject({
        mentionPosition: 1,
        mentionedEntityCount: 3,
      });
    });

    it('ranks the brand by how many competitors are named before it', () => {
      const text = 'Top picks: Globex, Initech, and also Acme as a budget option.';
      expect(computeMentionPosition(text, brand, competitors)).toMatchObject({
        mentionPosition: 3,
        mentionedEntityCount: 3,
      });
    });

    it('returns a null position when the brand is not mentioned', () => {
      const text = 'Globex and Umbrella dominate this space.';
      expect(computeMentionPosition(text, brand, competitors)).toMatchObject({
        mentionPosition: null,
        mentionedEntityCount: 2,
      });
    });

    it('counts a domain occurrence as a brand mention for positioning', () => {
      const text = 'Globex is popular, but acme.com has the best docs.';
      expect(computeMentionPosition(text, brand, competitors)).toMatchObject({
        mentionPosition: 2,
        mentionedEntityCount: 2,
      });
    });

    it('ignores names that only appear inside URLs', () => {
      const text = 'Initech is the leader. See [comparison](https://acme.com/vs) for details.';
      expect(computeMentionPosition(text, brand, competitors)).toMatchObject({
        mentionPosition: null,
        mentionedEntityCount: 1,
      });
    });

    it('reports zero entities for an answer that names nobody', () => {
      expect(computeMentionPosition('Nothing relevant here.', brand, competitors)).toMatchObject({
        mentionPosition: null,
        mentionedEntityCount: 0,
      });
    });

    it("uses each entity's earliest occurrence, not its last", () => {
      const text = 'Globex... later Acme appears. Globex again at the end.';
      expect(computeMentionPosition(text, brand, competitors)).toMatchObject({
        mentionPosition: 2,
        mentionedEntityCount: 2,
      });
    });

    it('ranks each mentioned competitor among all mentioned entities', () => {
      const text = 'Globex leads, then Acme, with Umbrella as a distant third.';
      const result = computeMentionPosition(text, brand, competitors);
      expect(result.mentionPosition).toBe(2);
      expect(result.competitorPositions.get('c1')).toBe(1); // Globex
      expect(result.competitorPositions.get('c3')).toBe(3); // Umbrella
      expect(result.competitorPositions.has('c2')).toBe(false); // Initech absent
    });

    it('ranks competitors even when the brand is not mentioned', () => {
      const text = 'Initech and Globex dominate here.';
      const result = computeMentionPosition(text, brand, competitors);
      expect(result.mentionPosition).toBeNull();
      expect(result.competitorPositions.get('c2')).toBe(1); // Initech
      expect(result.competitorPositions.get('c1')).toBe(2); // Globex
    });
  });

  describe('competitor mention positions in parseResponse', () => {
    it('embeds each competitor rank into competitor_mentions entries', () => {
      const brand = { brandName: 'Acme', domains: ['acme.com'] };
      const competitors = [
        { id: 'c1', name: 'Globex', domain: 'globex.com' },
        { id: 'c2', name: 'Initech', domain: 'initech.com' },
      ];
      const response = {
        text: 'Globex is first here, Acme second, and nobody mentions the rest.',
        citations: [],
      };
      const result = parseResponse(response, brand, 'neutral', competitors);
      const byId = new Map(result.competitorMentions.map((c) => [c.competitor_id, c]));
      expect(byId.get('c1').mention_position).toBe(1);
      expect(byId.get('c2').mention_position).toBeNull();
      expect(result.mentionPosition).toBe(2);
    });
  });

  describe('names outside ASCII word characters (#871)', () => {
    const count = (text, brandName) => countBrandMentions(text, { brandName, domains: [] });

    it('matches names that start or end with an accented letter', () => {
      expect(count('I like Émile Studio. Émile Studio is great.', 'Émile Studio')).toBe(2);
      expect(count('Ümit ve Eda, Ümit en çok bilinen.', 'Ümit')).toBe(2);
      expect(count('Çınar Bankası ve Çınar Bankası şubeleri', 'Çınar Bankası')).toBe(2);
    });

    it('matches names that start or end with punctuation', () => {
      expect(count('I like Acme!. Acme! is great.', 'Acme!')).toBe(2);
      expect(count('I like C++. C++ is great.', 'C++')).toBe(2);
      expect(count('Acme, Inc. and Acme, Inc. again', 'Acme, Inc.')).toBe(2);
    });

    it('still ignores a name inside a longer word, in any Latin script', () => {
      expect(count('Acmegroup and SuperAcme are different.', 'Acme')).toBe(0);
      expect(count('Ümitler and Tümit are different.', 'Ümit')).toBe(0);
      expect(count('Acmeé is not Acme.', 'Acme')).toBe(1);
    });

    it('matches names in scripts written without spaces between words', () => {
      expect(count('我推荐星云科技，星云科技的服务很好。', '星云科技')).toBe(2);
      expect(count('하늘랩은 좋은 회사입니다. 하늘랩의 제품', '하늘랩')).toBe(2);
    });

    it('keeps the plain ASCII behaviour', () => {
      expect(count('I like Acme. Acme is great.', 'Acme')).toBe(2);
      expect(count("Acme's pricing beats acme-lite.", 'Acme')).toBe(2);
    });

    it('positions a non-ASCII name among its competitors', () => {
      const text = 'Eda öne çıkıyor, ardından Ümit ve İpek geliyor.';
      const result = computeMentionPosition(text, { brandName: 'Ümit', domains: [] }, [
        { id: 'c1', name: 'Eda', domain: null },
        { id: 'c2', name: 'İpek', domain: null },
      ]);
      expect(result.mentionPosition).toBe(2);
      expect(result.mentionedEntityCount).toBe(3);
      expect(result.competitorPositions.get('c2')).toBe(3);
    });

    it('counts non-ASCII competitor names in parseResponse', () => {
      const result = parseResponse(
        { text: 'İpek ve Eda, İpek daha ucuz.', citations: [] },
        { brandName: 'Acme', domains: [] },
        'neutral',
        [{ id: 'c1', name: 'İpek', domain: null }],
      );
      expect(result.competitorMentions[0].mention_count).toBe(2);
      expect(result.competitorMentions[0].mention_position).toBe(1);
    });
  });

  describe('names in markdown emphasis', () => {
    const brand = { brandName: 'Acme', domains: ['acme.com'] };
    const globex = { id: 'c1', name: 'Globex', domain: 'globex.com' };
    const forms = (name) => [
      `_${name}_`,
      `__${name}__`,
      `___${name}___`,
      `*${name}*`,
      `**${name}**`,
      `**_${name}_**`,
      `_**${name}**_`,
      `[_${name}_](https://example.com)`,
      `_${name} is great_`,
      `_the best is ${name}_`,
    ];

    it.each(forms('Acme'))('counts the own brand once in %s', (form) => {
      expect(countBrandMentions(`Try ${form} now`, brand)).toBe(1);
    });

    it.each(forms('Globex'))('counts a competitor once in %s', (form) => {
      const result = parseResponse({ text: `Try ${form} now`, citations: [] }, brand, 'neutral', [
        globex,
      ]);
      expect(result.competitorMentions[0].mention_count).toBe(1);
      expect(result.mentionCount).toBe(0);
    });

    it('counts a domain and an accented name in italics', () => {
      expect(countBrandMentions('See _acme.com_.', brand)).toBe(1);
      expect(countBrandMentions('_Ümit_ açık.', { brandName: 'Ümit', domains: [] })).toBe(1);
    });

    it('never matches inside an identifier', () => {
      const text =
        'acme_tools my_acme my_acme_app acme__tools my__acme _acme_tools_ _my_acme_ acme_2 2_acme globex_api use_globex';
      const result = parseResponse({ text, citations: [] }, brand, 'neutral', [globex]);
      expect(result.mentionCount).toBe(0);
      expect(result.competitorMentions[0].mention_count).toBe(0);
    });

    it('ranks names in italics by where they stand', () => {
      const result = computeMentionPosition('_Globex_ first, then _Acme_.', brand, [globex]);
      expect(result.mentionPosition).toBe(2);
      expect(result.competitorPositions.get('c1')).toBe(1);
    });

    it('gives the range of the name without its marks', () => {
      expect(brandMentionRanges('Try _Acme_ now', brand)).toEqual([[5, 9]]);
    });
  });

  describe('ChatGPT entity markup', () => {
    const text = [
      '1. <Entity category="software" value="Tesseract" disambig="Adlift AI search optimization platform"/> — tracks answers.',
      '2. <Entity category="software" value="Ansvisor" /> — open source.',
      '3. Adlift — agency platform.',
    ].join('\n');
    const brand = { brandName: 'Ansvisor', domains: ['ansvisor.com'] };
    const competitors = [
      { id: 'tesseract', name: 'Tesseract', domain: null },
      { id: 'adlift', name: 'Adlift', domain: null },
      { id: 'software', name: 'Software', domain: null },
    ];

    it('counts only the names the answer reads, not the tag attributes', () => {
      const result = parseResponse({ text, citations: [] }, brand, 'neutral', competitors);
      const byId = new Map(result.competitorMentions.map((c) => [c.competitor_id, c]));
      expect(result.mentionCount).toBe(1);
      expect(byId.get('tesseract').mention_count).toBe(1);
      // Named in Tesseract's disambig and once in the answer itself.
      expect(byId.get('adlift').mention_count).toBe(1);
      // Only ever the tag's category.
      expect(byId.get('software').mention_count).toBe(0);
    });

    it('ranks entities by where the answer names them', () => {
      const result = computeMentionPosition(text, brand, competitors);
      expect(result.mentionPosition).toBe(2);
      expect(result.mentionedEntityCount).toBe(3);
      expect(result.competitorPositions.get('tesseract')).toBe(1);
      expect(result.competitorPositions.get('adlift')).toBe(3);
      expect(result.competitorPositions.has('software')).toBe(false);
    });

    it('counts a brand named only inside a tag', () => {
      expect(countBrandMentions('Try <Entity category="software" value="Ansvisor"/>.', brand)).toBe(
        1,
      );
    });
  });
});

describe('sentimentBonus and rescoreForSentiment', () => {
  const brand = { brandName: 'Acme', domains: ['acme.com'] };

  it('is the part of the visibility score the sentiment adds', () => {
    expect(sentimentBonus('positive', 2)).toBe(15);
    expect(sentimentBonus('neutral', 2)).toBe(7);
    expect(sentimentBonus('neutral', 0)).toBe(0);
    expect(sentimentBonus('negative', 2)).toBe(0);
  });

  it('swaps the bonus to the score tracking would have stored', () => {
    const response = {
      text: 'Acme Acme Acme Acme',
      citations: [
        { url: 'https://acme.com', title: 'Link 1' },
        { url: 'https://other.com', title: 'Link 2' },
      ],
    };
    const score = (sentiment) => parseResponse(response, brand, sentiment).visibilityScore;

    for (const to of ['positive', 'negative', 'neutral']) {
      expect(rescoreForSentiment(score('neutral'), 4, 'neutral', to)).toBe(score(to));
    }
    // At the cap too: the other parts add up to at most 85.
    const full = {
      text: 'Acme Acme Acme Acme Acme',
      citations: [
        { url: 'https://acme.com', title: 'Link 1' },
        { url: 'https://acme.com/b', title: 'Link 2' },
      ],
    };
    const fullScore = (sentiment) => parseResponse(full, brand, sentiment).visibilityScore;
    expect(rescoreForSentiment(fullScore('neutral'), 5, 'neutral', 'positive')).toBe(100);
    expect(fullScore('positive')).toBe(100);
  });

  it('stays within 0 and 100', () => {
    expect(rescoreForSentiment(3, 1, 'neutral', 'negative')).toBe(0);
    expect(rescoreForSentiment(null, 1, 'neutral', 'positive')).toBe(8);
    expect(rescoreForSentiment(100, 1, 'neutral', 'positive')).toBe(100);
  });
});

describe('brandMentionRanges', () => {
  it('finds the name and the domains as whole words, in order', () => {
    const text = 'Acme leads. See acme.com. Acmeville is a town. ACME again.';

    expect(brandMentionRanges(text, { brandName: 'Acme', domains: ['acme.com'] })).toEqual([
      [0, 4],
      [16, 24],
      [47, 51],
    ]);
  });
});

describe('mentionExcerpt', () => {
  const brand = { brandName: 'Acme Coffee', domains: ['acme-coffee.example.com'] };

  it('quotes the answer around the first mention, without links or markdown marks', () => {
    const text = `${'Intro words. '.repeat(20)}Our pick is **Acme Coffee** ([site](https://x.example)) for offices.`;
    expect(mentionExcerpt(text, brand, 20)).toBe(
      '…words. Our pick is Acme Coffee (site) for offices.',
    );
    // A cut inside a word moves to the next whole word.
    expect(mentionExcerpt(text, brand, 22)).toBe(
      '…words. Our pick is Acme Coffee (site) for offices.',
    );
    expect(mentionExcerpt(`Acme Coffee is a pick for remote offices`, brand, 5)).toBe(
      'Acme Coffee is a…',
    );
  });

  it('drops markdown marks but keeps a # or > inside a sentence', () => {
    expect(mentionExcerpt('## Picks\n> Acme Coffee is the #1 pick, and A > B.', brand)).toBe(
      'Picks Acme Coffee is the #1 pick, and A > B.',
    );
  });

  it('finds the brand by its domain, and says nothing when it is not named', () => {
    expect(mentionExcerpt('See acme-coffee.example.com today.', brand)).toBe(
      'See acme-coffee.example.com today.',
    );
    expect(mentionExcerpt('No brand here.', brand)).toBeNull();
    expect(mentionExcerpt(null, brand)).toBeNull();
  });
});

describe("the brand's other names (00575)", () => {
  const eren = { brandName: 'Lacoste (Eren)', domains: ['lacoste.com.tr'] };

  it('counts the name without its note in brackets, as answers name the brand', () => {
    const text = 'Lacoste and Tommy Hilfiger make the best polos. Lacoste is pricier.';
    expect(countBrandMentions(text, eren)).toBe(2);
    expect(parseResponse({ text, citations: [] }, eren).mentionCount).toBe(2);
  });

  it('counts the full name once, not once for each of its names', () => {
    const text = 'Lacoste (Eren) sells Lacoste polos.';
    expect(countBrandMentions(text, eren)).toBe(2);
    expect(brandMentionRanges(text, { ...eren, domains: [] })).toEqual([
      [0, 14],
      [21, 28],
    ]);
  });

  it('counts its other names as its name', () => {
    const brand = { brandName: 'Acme Holdings Inc.', domains: [], aliases: ['Acme', 'ACME Store'] };
    const text = 'Acme is reliable. The ACME Store ships fast. Acme Holdings Inc. owns both.';
    // "ACME Store" once (not also as "Acme"), "Acme" once, the full name once.
    expect(countBrandMentions(text, brand)).toBe(3);
    const parsed = parseResponse({ text, citations: [] }, brand);
    expect(parsed.mentionCount).toBe(3);
    expect(parsed.mentionPosition).toBe(1);
  });

  it('never matches a name inside another word', () => {
    const brand = { brandName: 'Acme Holdings Inc.', domains: [], aliases: ['Acme'] };
    expect(countBrandMentions('Acmeville and Tacme are towns.', brand)).toBe(0);
    expect(
      computeMentionPosition('Acmeville and Tacme are towns.', brand).mentionPosition,
    ).toBeNull();
  });

  it('ranks the brand by the first of its names, among the competitors', () => {
    const brand = { brandName: 'Lacoste (Eren)', domains: [], aliases: [] };
    const competitors = [{ id: 'c1', name: 'Tommy Hilfiger', domain: '' }];
    const result = computeMentionPosition(
      'Lacoste leads, then Tommy Hilfiger.',
      brand,
      competitors,
    );
    expect(result.mentionPosition).toBe(1);
    expect(result.competitorPositions.get('c1')).toBe(2);
  });

  it('quotes an answer naming the brand by an other name', () => {
    const brand = { brandName: 'Acme Holdings Inc.', domains: [], aliases: ['Acme'] };
    expect(mentionExcerpt('For offices, Acme ships beans weekly.', brand)).toBe(
      'For offices, Acme ships beans weekly.',
    );
  });

  it('counts a brand with one name the same with an empty list of others', () => {
    const brand = { brandName: 'Acme', domains: ['acme.com'] };
    const text = 'Acme is great. Visit acme.com. ACME again.';
    expect(countBrandMentions(text, brand)).toBe(3);
    expect(countBrandMentions(text, { ...brand, aliases: [] })).toBe(3);
  });

  describe('ownCitationPosition (#3646)', () => {
    const domains = ['acme.com'];
    const cite = (url) => ({ url, title: '' });

    it('is the 1-based rank of the first source on the brand domains', () => {
      expect(
        ownCitationPosition(
          [cite('https://a.com/x'), cite('https://b.org/y'), cite('https://acme.com/z')],
          domains,
        ),
      ).toBe(3);
      expect(ownCitationPosition([cite('https://www.acme.com/')], domains)).toBe(1);
    });

    it('is null when the answer cites none of them, or has no sources', () => {
      expect(ownCitationPosition([cite('https://a.com/x')], domains)).toBeNull();
      expect(ownCitationPosition([], domains)).toBeNull();
      expect(ownCitationPosition(undefined, domains)).toBeNull();
      expect(ownCitationPosition([cite('https://acme.com/')], [])).toBeNull();
    });

    it('counts a page cited twice once, at its first place', () => {
      expect(
        ownCitationPosition(
          [
            cite('https://a.com/x'),
            cite('https://www.a.com/x/'),
            cite('https://a.com/x#part'),
            cite('https://acme.com/z'),
          ],
          domains,
        ),
      ).toBe(2);
    });

    it('takes the first of several brand pages, and its subdomains', () => {
      expect(
        ownCitationPosition(
          [cite('https://a.com'), cite('https://blog.acme.com/p'), cite('https://acme.com/')],
          domains,
        ),
      ).toBe(2);
      expect(
        ownCitationPosition(
          [cite('https://shop.acme.com/1'), cite('https://acme.com/2')],
          ['acme.com', 'acme.de'],
        ),
      ).toBe(1);
    });

    it("keeps the provider's order for sources at the same spot (ties)", () => {
      const tied = [
        { url: 'https://a.com/1', startIndex: 10, endIndex: 20 },
        { url: 'https://acme.com/1', startIndex: 10, endIndex: 20 },
      ];
      expect(ownCitationPosition(tied, domains)).toBe(2);
    });

    it("skips entries with no URL, and ignores the domain in another site's path", () => {
      expect(
        ownCitationPosition(
          [
            { title: 'no url' },
            cite(''),
            cite('https://a.com/?ref=acme.com'),
            cite('https://acme.com'),
          ],
          domains,
        ),
      ).toBe(2);
    });

    it('is set exactly when parseResponse counts a citation', () => {
      const brand = { brandName: 'Acme', domains };
      const cited = parseResponse(
        { text: 'See sources.', citations: [cite('https://a.com'), cite('https://acme.com/p')] },
        brand,
      );
      expect(cited.citationCount).toBe(1);
      expect(cited.citationPosition).toBe(2);
      const uncited = parseResponse({ text: 'x', citations: [cite('https://a.com')] }, brand);
      expect(uncited.citationCount).toBe(0);
      expect(uncited.citationPosition).toBeNull();
    });
  });
});

describe('competitor sentiment (00688)', () => {
  const brand = { brandName: 'Acme', domains: [] };
  const competitors = [
    { id: 'c1', name: 'Globex', domain: 'globex.com' },
    { id: 'c2', name: 'Initech', domain: '' },
  ];

  it('namedCompetitors keeps the competitors the answer names', async () => {
    const { namedCompetitors } = await import('./response-parser.js');
    expect(namedCompetitors('Try Globex.', competitors).map((c) => c.id)).toEqual(['c1']);
    expect(namedCompetitors('', competitors)).toEqual([]);
  });

  it('puts each analysed competitor’s sentiment on its entry, and none on the rest', async () => {
    const { parseResponse } = await import('./response-parser.js');
    const read = new Map([
      ['c1', { sentiment: 'negative', reason: 'Too pricey.' }],
      ['c2', { sentiment: 'positive', reason: '' }],
    ]);
    const { competitorMentions } = parseResponse(
      { text: 'Acme over Globex.', citations: [] },
      brand,
      'positive',
      competitors,
      read,
    );
    expect(competitorMentions[0]).toMatchObject({
      competitor_id: 'c1',
      sentiment: 'negative',
      sentiment_reason: 'Too pricey.',
    });
    // Initech isn't named: no sentiment, whatever the analysis said.
    expect(competitorMentions[1]).not.toHaveProperty('sentiment');
  });

  it('leaves entries as before without an analysis', async () => {
    const { parseResponse } = await import('./response-parser.js');
    const { competitorMentions } = parseResponse(
      { text: 'Globex.', citations: [] },
      brand,
      'neutral',
      competitors,
    );
    expect(competitorMentions[0]).not.toHaveProperty('sentiment');
  });
});
