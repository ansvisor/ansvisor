import { describe, expect, it, vi } from 'vitest';

import {
  businessHubSourceData,
  catalogProductSourceData,
  catalogSourceData,
  chatGptFanoutSourceData,
  chatGptFollowUpSourceData,
  fromBusinessHub,
  fromChatGptFanouts,
  fromChatGptFollowUps,
  columnRefused,
  fromCatalog,
  fromKeywordImport,
  fromYourData,
  gaSourceData,
  keywordImportSourceData,
  gscSourceData,
  promptSourceData,
  writeWithoutRefused,
  validPromptSourceData,
  type CatalogProductSuggestionSourceData,
  type CatalogSuggestionSourceData,
  type GaSuggestionSourceData,
  type GscSuggestionSourceData,
} from './prompt-suggestion-source';

const gscData: GscSuggestionSourceData = {
  query: 'brand monitoring software',
  impressions: 1200,
  clicks: 84,
  avgPosition: 7.2,
  badge: 'capture_demand',
  competitionIndex: 31,
};

const gaData: GaSuggestionSourceData = {
  landingPage: '/guides/brand-monitoring',
  kind: 'ai_momentum',
  rank: 2,
  sessions: 480,
  keyEvents: 37,
  transactions: 9,
  revenue: 1250,
  aiSessions: 64,
  aiPlatforms: ['ChatGPT', 'Perplexity'],
  pageTitle: 'Brand Monitoring Guide',
};

describe('gscSourceData', () => {
  it('returns the payload when the source and shape agree', () => {
    expect(gscSourceData({ source: 'gsc', sourceData: gscData })).toBe(gscData);
  });

  it('returns null when sourceData is null', () => {
    expect(gscSourceData({ source: 'gsc', sourceData: null })).toBeNull();
  });

  it('returns null when the payload has the GA shape', () => {
    expect(gscSourceData({ source: 'gsc', sourceData: gaData })).toBeNull();
  });

  it('returns null when another source carries a GSC-shaped payload', () => {
    expect(gscSourceData({ source: 'llm', sourceData: gscData })).toBeNull();
  });
});

describe('gaSourceData', () => {
  it('returns the payload when the source and shape agree', () => {
    expect(gaSourceData({ source: 'ga', sourceData: gaData })).toBe(gaData);
  });

  it('returns null when sourceData is null', () => {
    expect(gaSourceData({ source: 'ga', sourceData: null })).toBeNull();
  });

  it('returns null when the payload has the GSC shape', () => {
    expect(gaSourceData({ source: 'ga', sourceData: gscData })).toBeNull();
  });

  it('returns null when another source carries a GA-shaped payload', () => {
    expect(gaSourceData({ source: 'heuristic', sourceData: gaData })).toBeNull();
  });
});

describe('fromYourData', () => {
  it('takes a suggestion built from Search Console or Analytics data', () => {
    expect(fromYourData({ source: 'gsc', sourceData: gscData })).toBe(true);
    expect(fromYourData({ source: 'ga', sourceData: gaData })).toBe(true);
  });

  it("leaves out the agents' suggestions and a source without its data", () => {
    expect(fromYourData({ source: 'llm', sourceData: null })).toBe(false);
    expect(fromYourData({ source: 'gsc', sourceData: null })).toBe(false);
    expect(fromYourData({ source: 'ga', sourceData: gscData })).toBe(false);
  });
});

// ─── The catalog (ECOM-003, AC plan P-8) ────────────────────────────────────

const CATEGORY_ID = '7a1c2b9e-2222-4c3d-8e9f-000000000002';
const PRODUCT_ID = '7a1c2b9e-1111-4c3d-8e9f-000000000001';
const SUGGESTED_AT = '2026-11-09T08:00:00.123456+00:00';

const categoryData: CatalogSuggestionSourceData = {
  category: 'Bags > Hiking backpacks',
  categoryId: CATEGORY_ID,
  products: 18,
  priceLow: 60,
  priceHigh: 180,
  priceUnder: 150,
  currency: 'USD',
};

const productData: CatalogProductSuggestionSourceData = {
  product: 'Atmos AG 65',
  productId: PRODUCT_ID,
  productType: 'Backpack',
  category: 'Bags > Hiking backpacks',
  categoryId: CATEGORY_ID,
  cardPrompts: 4,
  orders: 12,
};

describe('catalogSourceData and catalogProductSourceData', () => {
  it('tells a category from a product, though both name a category', () => {
    expect(catalogSourceData({ source: 'catalog', sourceData: categoryData })).toBe(categoryData);
    expect(catalogSourceData({ source: 'catalog', sourceData: productData })).toBeNull();
    expect(catalogProductSourceData({ source: 'catalog', sourceData: productData })).toBe(
      productData,
    );
    expect(catalogProductSourceData({ source: 'catalog', sourceData: categoryData })).toBeNull();
  });

  it('counts both as Shopping, and nothing from another source', () => {
    expect(fromCatalog({ source: 'catalog', sourceData: categoryData })).toBe(true);
    expect(fromCatalog({ source: 'catalog', sourceData: productData })).toBe(true);
    expect(fromCatalog({ source: 'llm', sourceData: productData })).toBe(false);
    expect(fromCatalog({ source: 'catalog', sourceData: null })).toBe(false);
  });
});

describe('businessHubSourceData and fromBusinessHub (Business Hub plan, PR 6)', () => {
  const hubData = {
    topic: 'office coffee subscriptions',
    periodEnd: '2026-11-09',
    enteredAt: '2026-11-11T09:00:00.000Z',
  };

  it('reads the discovery topic when the source and shape agree', () => {
    expect(businessHubSourceData({ source: 'business_hub', sourceData: hubData })).toBe(hubData);
    expect(businessHubSourceData({ source: 'llm', sourceData: hubData })).toBeNull();
    expect(businessHubSourceData({ source: 'business_hub', sourceData: categoryData })).toBeNull();
    expect(businessHubSourceData({ source: 'business_hub', sourceData: null })).toBeNull();
  });

  it('takes every Business Hub row for its filter, its topic read or not', () => {
    expect(fromBusinessHub({ source: 'business_hub', sourceData: hubData })).toBe(true);
    expect(fromBusinessHub({ source: 'business_hub', sourceData: null })).toBe(true);
    expect(fromBusinessHub({ source: 'catalog', sourceData: categoryData })).toBe(false);
  });

  it('keeps nothing on the prompt it becomes, and is neither Shopping nor your data', () => {
    const s = { source: 'business_hub' as const, sourceData: hubData };
    expect(promptSourceData({ ...s, generatedAt: SUGGESTED_AT })).toBeNull();
    expect(fromCatalog(s)).toBe(false);
    expect(fromYourData(s)).toBe(false);
  });
});

describe('keywordImportSourceData and fromKeywordImport (#3645)', () => {
  const groupData = {
    group: 'term:tent',
    groupLabel: 'Tent',
    keywords: ['2 person tent', 'tent for camping'],
    coversMore: 3,
  };

  it('reads the keyword group when the source and shape agree', () => {
    expect(keywordImportSourceData({ source: 'keyword_import', sourceData: groupData })).toBe(
      groupData,
    );
    expect(keywordImportSourceData({ source: 'llm', sourceData: groupData })).toBeNull();
    expect(
      keywordImportSourceData({ source: 'keyword_import', sourceData: categoryData }),
    ).toBeNull();
    expect(keywordImportSourceData({ source: 'keyword_import', sourceData: null })).toBeNull();
  });

  it('takes every keyword import row for its filter, and none other', () => {
    expect(fromKeywordImport({ source: 'keyword_import', sourceData: null })).toBe(true);
    expect(fromKeywordImport({ source: 'business_hub', sourceData: null })).toBe(false);
  });

  it('keeps nothing on the prompt it becomes, and is neither Shopping nor Google data', () => {
    const s = { source: 'keyword_import' as const, sourceData: groupData };
    expect(promptSourceData({ ...s, generatedAt: SUGGESTED_AT })).toBeNull();
    expect(fromCatalog(s)).toBe(false);
    expect(fromYourData(s)).toBe(false);
  });
});

describe('promptSourceData', () => {
  it('keeps the product and its category for a prompt accepted from a product', () => {
    expect(
      promptSourceData({ source: 'catalog', sourceData: productData, generatedAt: SUGGESTED_AT }),
    ).toEqual({
      kind: 'catalog_product',
      product_ids: [PRODUCT_ID],
      category_id: CATEGORY_ID,
      category: 'Bags > Hiking backpacks',
      suggested_at: SUGGESTED_AT,
    });
  });

  it('keeps both products for a prompt accepted from a comparison (scale PR 23)', () => {
    const OTHER_ID = '7a1c2b9e-3333-4c3d-8e9f-000000000003';
    const pair: CatalogProductSuggestionSourceData = {
      ...productData,
      pairWith: { product: 'Exos 48', productId: OTHER_ID, cardPrompts: 0, orders: 8 },
      basis: 'orders',
    };
    const s = { source: 'catalog' as const, sourceData: pair };
    expect(catalogProductSourceData(s)).toBe(pair);
    expect(fromCatalog(s)).toBe(true);
    const kept = promptSourceData({ ...s, generatedAt: SUGGESTED_AT });
    expect(kept).toEqual({
      kind: 'catalog_product',
      product_ids: [PRODUCT_ID, OTHER_ID],
      category_id: CATEGORY_ID,
      category: 'Bags > Hiking backpacks',
      suggested_at: SUGGESTED_AT,
    });
    expect(validPromptSourceData(kept)).toEqual(kept);
  });

  it('keeps the category, by name too, for one accepted from a category', () => {
    expect(
      promptSourceData({ source: 'catalog', sourceData: categoryData, generatedAt: SUGGESTED_AT }),
    ).toEqual({
      kind: 'catalog_category',
      category_id: CATEGORY_ID,
      category: 'Bags > Hiking backpacks',
      suggested_at: SUGGESTED_AT,
    });
    // Made before the id was kept: the name alone.
    const older = { ...categoryData };
    delete older.categoryId;
    expect(
      promptSourceData({ source: 'catalog', sourceData: older, generatedAt: SUGGESTED_AT }),
    ).toMatchObject({ kind: 'catalog_category', category_id: null });
  });

  it('keeps nothing for any other suggestion', () => {
    expect(
      promptSourceData({ source: 'gsc', sourceData: gscData, generatedAt: SUGGESTED_AT }),
    ).toBe(null);
    expect(promptSourceData({ source: 'llm', sourceData: null, generatedAt: SUGGESTED_AT })).toBe(
      null,
    );
  });

  it('cuts a long category name so the column stays small', () => {
    const long = { ...categoryData, category: 'x'.repeat(750) };
    const kept = promptSourceData({
      source: 'catalog',
      sourceData: long,
      generatedAt: SUGGESTED_AT,
    });
    expect(kept?.category).toHaveLength(300);
    expect(validPromptSourceData(kept)).toEqual(kept);
  });
});

describe('validPromptSourceData', () => {
  const product = promptSourceData({
    source: 'catalog',
    sourceData: productData,
    generatedAt: SUGGESTED_AT,
  });

  it('takes the two kinds as promptSourceData makes them', () => {
    expect(validPromptSourceData(product)).toEqual(product);
  });

  it('takes nothing else: another kind, a stray key, an id that is no id, or no products', () => {
    expect(validPromptSourceData({ ...product, kind: 'gsc' })).toBeNull();
    expect(validPromptSourceData({ ...product, note: 'anything' })).toBeNull();
    expect(validPromptSourceData({ ...product, product_ids: ['not-an-id'] })).toBeNull();
    expect(validPromptSourceData({ ...product, product_ids: [] })).toBeNull();
    expect(validPromptSourceData({ ...product, suggested_at: 'yesterday' })).toBeNull();
    expect(validPromptSourceData(null)).toBeNull();
    expect(validPromptSourceData('catalog')).toBeNull();
  });
});

describe('columnRefused, source_data', () => {
  it('reads a missing column or the check turning it down as refused, nothing else', () => {
    expect(
      columnRefused(
        {
          code: 'PGRST204',
          message: "Could not find the 'source_data' column of 'prompts' in the schema cache",
        },
        'source_data',
      ),
    ).toBe(true);
    expect(
      columnRefused(
        {
          code: '23514',
          message:
            'new row for relation "prompts" violates check constraint "prompts_source_data_check"',
        },
        'source_data',
      ),
    ).toBe(true);
    expect(columnRefused({ code: '23505', message: 'duplicate key' }, 'source_data')).toBe(false);
    expect(columnRefused(null, 'source_data')).toBe(false);
  });
});

describe('columnRefused', () => {
  it('reads only the column named as refused', () => {
    const missing = {
      code: 'PGRST204',
      message: "Could not find the 'funnel_stage' column of 'prompts' in the schema cache",
    };
    expect(columnRefused(missing, 'funnel_stage')).toBe(true);
    expect(columnRefused(missing, 'source_data')).toBe(false);
    expect(columnRefused({ code: '23505', message: 'funnel_stage' }, 'funnel_stage')).toBe(false);
  });
});

describe('ChatGPT follow-up suggestions (#3530)', () => {
  const followUp = { question: 'Would you like me to compare these tools?', answers: 9 };

  it('reads the question when the source and shape agree', () => {
    expect(chatGptFollowUpSourceData({ source: 'chatgpt', sourceData: followUp })).toBe(followUp);
    expect(chatGptFollowUpSourceData({ source: 'llm', sourceData: followUp })).toBeNull();
    expect(chatGptFollowUpSourceData({ source: 'chatgpt', sourceData: gscData })).toBeNull();
    expect(chatGptFollowUpSourceData({ source: 'chatgpt', sourceData: null })).toBeNull();
  });

  it('takes every follow-up row for its filter, and is neither Shopping nor your data', () => {
    const s = { source: 'chatgpt' as const, sourceData: followUp };
    expect(fromChatGptFollowUps(s)).toBe(true);
    expect(fromChatGptFollowUps({ source: 'chatgpt', sourceData: null })).toBe(true);
    expect(fromChatGptFollowUps({ source: 'gsc', sourceData: gscData })).toBe(false);
    expect(fromCatalog(s)).toBe(false);
    expect(fromYourData(s)).toBe(false);
    expect(promptSourceData({ ...s, generatedAt: '2026-12-22T00:00:00.000Z' })).toBeNull();
  });
});

describe('ChatGPT fan-out suggestions', () => {
  const data = {
    query: 'best ultralight tent',
    answers: 9,
    prompts: 3,
    examplePrompt: 'solo tent',
  };
  it('reads the search a fan-out suggestion came in as', () => {
    const s = { source: 'fanout' as const, sourceData: data };
    expect(chatGptFanoutSourceData(s)).toEqual(data);
    expect(fromChatGptFanouts(s)).toBe(true);
    expect(fromChatGptFollowUps(s)).toBe(false);
    expect(fromYourData(s)).toBe(false);
  });
  it('reads none from another source or a row without its search', () => {
    expect(chatGptFanoutSourceData({ source: 'chatgpt', sourceData: data })).toBeNull();
    expect(chatGptFanoutSourceData({ source: 'fanout', sourceData: null })).toBeNull();
    expect(fromChatGptFanouts({ source: 'fanout', sourceData: null })).toBe(true);
  });
});

describe('a prompt tracked from a keyword group matched to the catalog (00734)', () => {
  const groupData = { group: 'g', groupLabel: 'Packs', keywords: ['packs'], coversMore: 0 };
  const sourceOf = (catalog?: object) =>
    promptSourceData({
      source: 'keyword_import',
      sourceData: { ...groupData, ...(catalog && { catalog }) } as never,
      generatedAt: SUGGESTED_AT,
    });

  it('keeps the category, as a catalog suggestion does', () => {
    const kept = sourceOf({ category: 'Bags > Packs', categoryId: CATEGORY_ID });
    expect(kept).toEqual({
      kind: 'catalog_category',
      category_id: CATEGORY_ID,
      category: 'Bags > Packs',
      suggested_at: SUGGESTED_AT,
    });
    expect(validPromptSourceData(kept)).toEqual(kept);
  });

  it('keeps the product, with or without a category', () => {
    const kept = sourceOf({
      category: null,
      categoryId: null,
      product: 'Atmos AG 65',
      productId: PRODUCT_ID,
    });
    expect(kept).toEqual({
      kind: 'catalog_product',
      product_ids: [PRODUCT_ID],
      category_id: null,
      category: null,
      suggested_at: SUGGESTED_AT,
    });
    expect(validPromptSourceData(kept)).toEqual(kept);
  });

  it('keeps nothing without a match', () => {
    expect(sourceOf()).toBeNull();
  });
});

describe('writeWithoutRefused', () => {
  const missing = (column: string) => ({
    error: { code: 'PGRST204', message: `Could not find the '${column}' column of 'prompts'` },
  });

  it('writes again without each column the database refuses, whichever comes first', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tried: string[][] = [];
    const result = await writeWithoutRefused(
      ['source_data', 'funnel_stage', 'added_from'],
      async (kept) => {
        tried.push([...kept]);
        if (kept.has('added_from')) return missing('added_from');
        return kept.has('source_data') ? missing('source_data') : { error: null };
      },
    );
    expect(result.error).toBeNull();
    expect(tried).toEqual([
      ['source_data', 'funnel_stage', 'added_from'],
      ['source_data', 'funnel_stage'],
      ['funnel_stage'],
    ]);
  });

  it('gives back any other error at once', async () => {
    const write = vi.fn(async () => ({ error: { code: '23505', message: 'added_from twice' } }));
    expect((await writeWithoutRefused(['added_from'], write)).error?.code).toBe('23505');
    expect(write).toHaveBeenCalledOnce();
  });
});
