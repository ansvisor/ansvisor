import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "By topic" at a topic's scale (lib/topic-prompts-scale.js): the count a
 * call takes, the repeat key and filter, and the tracked prompts read for
 * the model, held to the caller's organization.
 */

const supabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../config/supabase.js', () => ({ default: supabase }));

const {
  EXISTING_PROMPTS_CONTEXT,
  dropRepeats,
  promptRepeatKey,
  readTrackedPrompts,
  topicPromptSchema,
  topicPromptsBodySchema,
  trackedPromptsPart,
} = await import('./topic-prompts-scale.js');

const BRAND = '6f1c2b8e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';

/** A query answering `pages`, one for each range() asked (the first without one), its calls kept. */
function query(pages) {
  const calls = [];
  const builder = new Proxy(
    {},
    {
      get(_target, method) {
        if (method === 'then') {
          const ranges = calls.filter(([name]) => name === 'range').length;
          const answer = pages[Math.min(Math.max(0, ranges - 1), pages.length - 1)];
          return (resolve) => resolve(answer);
        }
        return (...args) => {
          calls.push([method, ...args]);
          return builder;
        };
      },
    },
  );
  return { builder, calls };
}

describe('the body /prompts/from-topics takes', () => {
  const body = (extra) => ({ brandName: 'Acme', topics: ['Coffee'], ...extra });

  it('takes setup’s body as it is: no count, no brand', () => {
    const parsed = topicPromptsBodySchema.safeParse(body());
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty('count');
    expect(parsed.data).not.toHaveProperty('brandId');
  });

  it('takes a count of 5, 10 or 25 and refuses any other', () => {
    for (const count of [5, 10, 25]) {
      expect(topicPromptsBodySchema.safeParse(body({ count })).success).toBe(true);
    }
    for (const count of [0, 1, 6, 15, 50, -5, 5.5, '10', null]) {
      expect(topicPromptsBodySchema.safeParse(body({ count })).success).toBe(false);
    }
  });

  it('holds a call to 100 prompts: fewer topics for a larger count', () => {
    const topics = (n) => Array.from({ length: n }, (_, i) => `Topic ${i + 1}`);
    expect(topicPromptsBodySchema.safeParse(body({ topics: topics(20) })).success).toBe(true);
    expect(topicPromptsBodySchema.safeParse(body({ topics: topics(10), count: 10 })).success).toBe(
      true,
    );
    expect(topicPromptsBodySchema.safeParse(body({ topics: topics(11), count: 10 })).success).toBe(
      false,
    );
    expect(topicPromptsBodySchema.safeParse(body({ topics: topics(4), count: 25 })).success).toBe(
      true,
    );
    expect(topicPromptsBodySchema.safeParse(body({ topics: topics(5), count: 25 })).success).toBe(
      false,
    );
  });

  it('takes a brand’s id only when it is one', () => {
    expect(topicPromptsBodySchema.safeParse(body({ brandId: BRAND })).success).toBe(true);
    expect(topicPromptsBodySchema.safeParse(body({ brandId: 'b1' })).success).toBe(false);
  });
});

describe('the model’s answer', () => {
  const prompts = (n) => Array.from({ length: n }, (_, i) => `best coffee subscription idea ${i}`);

  it('is 5 prompts a topic by default, and `count` when asked', () => {
    expect(
      topicPromptSchema().safeParse({ topicPrompts: [{ topic: 'Coffee', prompts: prompts(5) }] })
        .success,
    ).toBe(true);
    expect(
      topicPromptSchema().safeParse({ topicPrompts: [{ topic: 'Coffee', prompts: prompts(6) }] })
        .success,
    ).toBe(false);
    expect(
      topicPromptSchema(25).safeParse({ topicPrompts: [{ topic: 'Coffee', prompts: prompts(25) }] })
        .success,
    ).toBe(true);
    expect(
      topicPromptSchema(25).safeParse({ topicPrompts: [{ topic: 'Coffee', prompts: prompts(5) }] })
        .success,
    ).toBe(false);
  });
});

describe('promptRepeatKey', () => {
  it('ignores case, punctuation and spacing', () => {
    expect(promptRepeatKey('  Best CRM, for small   businesses?! ')).toBe(
      'best crm for small businesses',
    );
    expect(promptRepeatKey('best-crm for small businesses')).toBe(
      promptRepeatKey('Best CRM for small businesses.'),
    );
  });

  it('reads Turkish letters alike, with or without their marks', () => {
    expect(promptRepeatKey("İSTANBUL'DA EN İYİ ÇOCUK GİYİM MAĞAZASI")).toBe(
      'istanbul da en iyi cocuk giyim magazasi',
    );
    expect(promptRepeatKey('ıstanbul’da en iyi çocuk giyim mağazası')).toBe(
      promptRepeatKey('Istanbul da en iyi cocuk giyim magazasi'),
    );
    expect(promptRepeatKey('Şık ve uygun öğrenci çantası')).toBe('sik ve uygun ogrenci cantasi');
  });

  it('is empty for no text', () => {
    expect(promptRepeatKey(undefined)).toBe('');
    expect(promptRepeatKey(' ?! ')).toBe('');
  });
});

describe('dropRepeats', () => {
  it('drops a prompt the brand tracks, written another way, and a repeat within the answer', () => {
    const { topicPrompts, dropped } = dropRepeats(
      [
        {
          topic: 'Çocuk giyim',
          prompts: [
            'En iyi çocuk giyim markaları hangileri?',
            'Okul için dayanıklı çocuk pantolonu önerileri',
            'okul için dayanıklı çocuk pantolonu önerileri!',
          ],
        },
        {
          topic: 'Bebek giyim',
          prompts: [
            'OKUL İÇİN DAYANIKLI ÇOCUK PANTOLONU ÖNERİLERİ',
            'Organik pamuk bebek tulumu nereden alınır',
          ],
        },
      ],
      ['en iyi cocuk giyim markalari hangileri', 'Something else entirely'],
    );
    expect(topicPrompts).toEqual([
      { topic: 'Çocuk giyim', prompts: ['Okul için dayanıklı çocuk pantolonu önerileri'] },
      { topic: 'Bebek giyim', prompts: ['Organik pamuk bebek tulumu nereden alınır'] },
    ]);
    expect(dropped).toBe(3);
  });

  it('keeps every prompt when none repeats', () => {
    const groups = [{ topic: 'Coffee', prompts: ['best coffee beans for espresso at home'] }];
    expect(dropRepeats(groups, [])).toEqual({ topicPrompts: groups, dropped: 0 });
  });
});

describe('readTrackedPrompts', () => {
  beforeEach(() => supabase.from.mockReset());

  it('reads the topics’ prompts within the caller’s organization, newest first, each topic’s own for the model', async () => {
    const topics = query([
      {
        data: [
          { id: 't1', name: 'coffee ' },
          { id: 't2', name: 'Tea' },
          { id: 't3', name: 'Mugs' },
        ],
        error: null,
      },
    ]);
    const prompts = query([
      {
        data: [
          { text: 'newest coffee prompt', topic_id: 't1' },
          { text: 'a mug prompt', topic_id: 't3' },
          { text: 'a tea prompt', topic_id: 't2' },
          { text: 'an unfiled prompt', topic_id: null },
          { text: 'older coffee prompt', topic_id: 't1' },
        ],
        error: null,
      },
    ]);
    supabase.from.mockImplementation((table) => (table === 'topics' ? topics : prompts).builder);

    const tracked = await readTrackedPrompts({
      brandId: BRAND,
      orgId: 'o1',
      topics: ['Coffee', 'Tea'],
    });

    // Every text, to drop a repeat; only the topics asked, for the model.
    expect(tracked.texts).toEqual([
      'newest coffee prompt',
      'a mug prompt',
      'a tea prompt',
      'an unfiled prompt',
      'older coffee prompt',
    ]);
    expect([...tracked.byTopic.entries()]).toEqual([
      ['Coffee', ['newest coffee prompt', 'older coffee prompt']],
      ['Tea', ['a tea prompt']],
    ]);
    // Both reads are held to the brand and the caller's organization.
    expect(topics.calls).toContainEqual(['eq', 'brand_id', BRAND]);
    expect(topics.calls).toContainEqual(['eq', 'brands.organization_id', 'o1']);
    expect(prompts.calls).toContainEqual(['eq', 'prompt_sets.brand_id', BRAND]);
    expect(prompts.calls).toContainEqual(['eq', 'prompt_sets.brands.organization_id', 'o1']);
    expect(prompts.calls).toContainEqual(['order', 'created_at', { ascending: false }]);
  });

  it('shows the model at most EXISTING_PROMPTS_CONTEXT prompts, shared by the topics, and pages the read', async () => {
    const topics = query([
      {
        data: [
          { id: 't1', name: 'Coffee' },
          { id: 't2', name: 'Tea' },
        ],
        error: null,
      },
    ]);
    const row = (i) => ({ text: `prompt ${i}`, topic_id: i % 2 ? 't2' : 't1' });
    const prompts = query([
      { data: Array.from({ length: 1000 }, (_, i) => row(i)), error: null },
      { data: Array.from({ length: 10 }, (_, i) => row(1000 + i)), error: null },
    ]);
    supabase.from.mockImplementation((table) => (table === 'topics' ? topics : prompts).builder);

    const tracked = await readTrackedPrompts({
      brandId: BRAND,
      orgId: 'o1',
      topics: ['Coffee', 'Tea'],
    });
    expect(tracked.texts).toHaveLength(1010);
    expect(tracked.byTopic.get('Coffee')).toHaveLength(EXISTING_PROMPTS_CONTEXT / 2);
    expect(tracked.byTopic.get('Tea')).toHaveLength(EXISTING_PROMPTS_CONTEXT / 2);
    expect(tracked.byTopic.get('Coffee')[0]).toBe('prompt 0');
    expect(prompts.calls.filter(([method]) => method === 'range')).toEqual([
      ['range', 0, 999],
      ['range', 1000, 1999],
    ]);
  });

  it('fails when the prompts can’t be read', async () => {
    const topics = query([{ data: [], error: null }]);
    const prompts = query([{ data: null, error: { message: 'boom' } }]);
    supabase.from.mockImplementation((table) => (table === 'topics' ? topics : prompts).builder);
    await expect(
      readTrackedPrompts({ brandId: BRAND, orgId: 'o1', topics: ['Coffee'] }),
    ).rejects.toThrow('prompts: boom');
  });
});

describe('trackedPromptsPart', () => {
  it('lists each topic’s tracked prompts under it, and is empty with none', () => {
    expect(
      trackedPromptsPart(
        new Map([
          ['Coffee', ['best coffee beans', 'coffee vs tea']],
          ['Tea', []],
        ]),
      ),
    ).toBe(
      '\n\nPrompts these topics already track (write different ones):\nCoffee:\n- best coffee beans\n- coffee vs tea',
    );
    expect(trackedPromptsPart(new Map([['Tea', []]]))).toBe('');
    expect(trackedPromptsPart(new Map())).toBe('');
  });
});
