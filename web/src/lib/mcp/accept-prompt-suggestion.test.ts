// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';

/**
 * accept_prompt_suggestion on a brand with no topic yet: prompts are grouped
 * under topics, so the tool says to add one first (a topic suggestion it can
 * accept itself) and adds nothing. With a topic it adds the prompt as before.
 */

/** The brand's topic, or none. */
let topic: { id: string; name?: string } | null = null;
/** Another suggestion's topic name than a Business Hub one, or none. */
let topicName: string | null = null;
/** Suggestions put under a topic made or found for them. */
let links: string[] = [];
/** Rows inserted, by table. */
let inserts: string[] = [];
/** The prompts rows inserted. */
let promptRows: Record<string, unknown>[] = [];
/** The suggestion's catalog source (AC plan P-8), or none. */
let catalogData: Record<string, unknown> | null = null;
/** A ChatGPT Business Hub suggestion's discovery topic (00527), or none. */
let hubTopic: string | null = null;
/** Topics deleted. */
let deletes: string[] = [];
/** Active prompt locations per brand of the organization, as org_prompt_location_usage counts them. */
let usage: { brand_id: string; locations: number }[] = [{ brand_id: 'b1', locations: 0 }];

vi.mock('@/lib/guards/plan-guard', () => ({
  ORG_PLAN_COLUMNS: 'plan',
  planFromOrgRow: () => PLANS.growth,
  usagePlanFromOrgRow: () => PLANS.growth,
}));
const FULL = PLANS.growth.limits.maxPrompts;

const askNewPromptVolumes = vi.hoisted(() =>
  vi.fn<(brandId: string) => Promise<void>>(async () => {}),
);
vi.mock('@/lib/new-prompt-volumes', () => ({ askNewPromptVolumes }));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    rpc: async () => ({ data: usage, error: null }),
    from: (table: string) => {
      let inserting: Record<string, unknown> | null = null;
      let deleting = false;
      let updating: Record<string, unknown> | null = null;
      const row = () => {
        if (inserting) {
          if (table === 'topics') return { id: 'made-topic', name: inserting.name };
          return table === 'prompts' ? { id: 'p1', text: 'Best GEO tools?' } : null;
        }
        switch (table) {
          case 'prompt_suggestions':
            return {
              id: 's1',
              brand_id: 'b1',
              suggested_text: 'Best GEO tools?',
              topic_id: null,
              topic_name: hubTopic ?? topicName,
              source: hubTopic ? 'business_hub' : catalogData ? 'catalog' : 'llm',
              source_data: hubTopic
                ? { topic: hubTopic, periodEnd: null, enteredAt: '2026-11-09T08:00:00Z' }
                : catalogData,
              generated_at: '2026-11-09T08:00:00+00:00',
            };
          case 'brands':
            return { id: 'b1', organization_id: 'org-1', region: 'US', state: null };
          case 'topics':
            return topic;
          case 'prompt_sets':
            return { id: 'ps1' };
          case 'organizations':
            return { plan: 'growth' };
          default:
            return null;
        }
      };
      const chain = {
        select: () => chain,
        eq: (_column: string, value: string) => {
          if (deleting) deletes.push(value);
          return chain;
        },
        in: () => chain,
        is: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (r: Record<string, unknown>) => {
          updating = r;
          return chain;
        },
        delete: () => {
          deleting = true;
          return chain;
        },
        insert: (row: Record<string, unknown>) => {
          inserting = row;
          inserts.push(table);
          if (table === 'prompts') promptRows.push(row);
          return chain;
        },
        maybeSingle: async () => ({ data: row(), error: null }),
        single: async () => ({ data: row(), error: null }),
        // A list: the brand's topics, or its suggestions not under a topic yet.
        then: (resolve: (r: unknown) => void) => {
          if (updating && table === 'prompt_suggestions' && 'topic_id' in updating) {
            links.push(String(updating.topic_id));
            return resolve({ error: null });
          }
          const one = row();
          const list =
            table === 'topics'
              ? topic
                ? [{ id: topic.id, name: topic.name ?? 'GEO tools' }]
                : []
              : one
                ? [one]
                : [];
          resolve({ data: list, error: null });
        },
      };
      return chain;
    },
  },
}));

const { acceptPromptSuggestionFor, MCP_NO_TOPICS_MESSAGE } = await import('./data');

afterEach(() => vi.unstubAllEnvs());

const auth = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  role: 'admin' as const,
  apiKeyId: 'key-1',
  brandAccess: 'all' as const,
};

beforeEach(() => {
  vi.unstubAllEnvs();
  usage = [{ brand_id: 'b1', locations: 0 }];
  topic = null;
  inserts = [];
  promptRows = [];
  catalogData = null;
  hubTopic = null;
  topicName = null;
  links = [];
  deletes = [];
});

describe('acceptPromptSuggestionFor', () => {
  it('asks for a topic first on a brand without one, and adds nothing', async () => {
    expect(await acceptPromptSuggestionFor(auth, 's1')).toEqual({
      error: MCP_NO_TOPICS_MESSAGE,
      code: 'no_topics',
    });
    expect(MCP_NO_TOPICS_MESSAGE).toMatch(/accept_topic_suggestion/);
    expect(inserts).toEqual([]);
  });

  it('adds the prompt once the brand has a topic', async () => {
    topic = { id: 't1' };
    askNewPromptVolumes.mockClear();
    expect(await acceptPromptSuggestionFor(auth, 's1')).toMatchObject({
      prompt_id: 'p1',
      status: 'added',
    });
    expect(inserts).toEqual(['prompts']);
    // Its keyword analysis (funnel stage, Demand) at once, not tonight.
    expect(askNewPromptVolumes).toHaveBeenCalledTimes(1);
  });

  it('keeps the category a catalog suggestion came from with its prompt (00525)', async () => {
    topic = { id: 't1' };
    catalogData = {
      category: 'Bags > Hiking backpacks',
      categoryId: '7a1c2b9e-2222-4c3d-8e9f-000000000002',
      products: 18,
      priceLow: null,
      priceHigh: null,
      priceUnder: null,
      currency: null,
    };
    await acceptPromptSuggestionFor(auth, 's1');
    expect(promptRows[0]).toMatchObject({
      source_data: {
        kind: 'catalog_category',
        category_id: '7a1c2b9e-2222-4c3d-8e9f-000000000002',
        category: 'Bags > Hiking backpacks',
        suggested_at: '2026-11-09T08:00:00+00:00',
      },
    });
  });

  it('makes the topic a ChatGPT Business Hub suggestion names, and files the prompt under it', async () => {
    topic = { id: 't1' };
    hubTopic = 'Decaf beans';
    expect(await acceptPromptSuggestionFor(auth, 's1')).toMatchObject({ status: 'added' });
    expect(inserts).toEqual(['topics', 'prompts']);
    expect(promptRows[0]).toMatchObject({ category: 'Decaf beans', topic_id: 'made-topic' });
    expect('source_data' in promptRows[0]).toBe(false);
    expect(deletes).toEqual([]);
  });

  it('makes the topic any suggestion names the brand lacks, only now that its prompt is added', async () => {
    topic = { id: 't1', name: 'Coffee subscriptions' };
    topicName = 'GEO software';
    expect(await acceptPromptSuggestionFor(auth, 's1')).toMatchObject({ status: 'added' });
    expect(inserts).toEqual(['topics', 'prompts']);
    expect(promptRows[0]).toMatchObject({ category: 'GEO software', topic_id: 'made-topic' });
    expect(links).toEqual(['made-topic']);
  });

  it("files it under the brand's topic of its name, in the brand's spelling", async () => {
    topic = { id: 't1', name: 'GEO Software' };
    topicName = 'geo  software';
    await acceptPromptSuggestionFor(auth, 's1');
    expect(inserts).toEqual(['prompts']);
    expect(promptRows[0]).toMatchObject({ category: 'GEO Software', topic_id: 't1' });
  });

  it('keeps where the suggestion came from, for the Source column (00751)', async () => {
    topic = { id: 't1' };
    await acceptPromptSuggestionFor(auth, 's1');
    expect(promptRows[0].added_from).toEqual({ source: expect.any(String) });
  });

  it('names no source_data for any other suggestion', async () => {
    topic = { id: 't1' };
    await acceptPromptSuggestionFor(auth, 's1');
    expect('source_data' in promptRows[0]).toBe(false);
  });
});

describe('acceptPromptSuggestionFor with the plan full (Simplify PR 15)', () => {
  beforeEach(() => {
    topic = { id: 't1' };
    // The organization's other brand holds every location: the limit is the organization's.
    usage = [
      { brand_id: 'b1', locations: 0 },
      { brand_id: 'b2', locations: FULL },
    ];
  });

  it('saves the prompt waiting (plan full) and says so', async () => {
    expect(await acceptPromptSuggestionFor(auth, 's1')).toMatchObject({
      prompt_id: 'p1',
      status: 'added',
      waiting_for_spot: true,
    });
    expect(promptRows[0]).toMatchObject({ is_active: false, waiting_since: expect.any(String) });
  });

  it('tracks it as before while there is room', async () => {
    usage = [{ brand_id: 'b2', locations: FULL - 1 }];
    const result = await acceptPromptSuggestionFor(auth, 's1');
    expect(result).not.toHaveProperty('waiting_for_spot');
    expect(promptRows[0]).toMatchObject({ is_active: true });
  });
});
