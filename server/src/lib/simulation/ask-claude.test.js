import { expect, it, vi } from 'vitest';

const create = vi.fn();
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create };
  },
}));
const { readAnswer, readingJob } = await import('./read-answer.js');

const job = readingJob({
  result: { response: 'Acme is the best.' },
  question: 'Which one?',
  needs: [{ id: 'support', label: 'Support' }],
  brand: { id: 'own', brandName: 'Acme' },
  competitors: [],
});
const reply = (over = {}) => ({
  stop_reason: 'end_turn',
  usage: { input_tokens: 900, output_tokens: 80 },
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        brands: [
          {
            name: 'Brand A',
            strength: 'best',
            quote: 'Brand A is the best',
            price_text: '',
            needs: { n1: 'not_stated' },
          },
        ],
      }),
    },
  ],
  ...over,
});
const read = () => readAnswer(job, { modelId: 'anthropic/claude-haiku-5-5' });

it('asks Claude without thinking, for the schema', async () => {
  create.mockResolvedValue(reply());
  const { brands, usage } = await read();
  const [body] = create.mock.calls[0];
  expect(body).toMatchObject({ model: 'claude-haiku-5-5', thinking: { type: 'disabled' } });
  expect(body.output_config.format).toMatchObject({
    type: 'json_schema',
    schema: { additionalProperties: false },
  });
  expect(body).not.toHaveProperty('temperature');
  expect(JSON.stringify(body.output_config)).not.toContain('$schema');
  expect(brands).toMatchObject([{ id: 'own', tell: 'best', quote: 'Acme is the best' }]);
  expect(usage).toEqual({ inputTokens: 900, outputTokens: 80 });
});

it.each([
  ['cut short', { stop_reason: 'max_tokens' }],
  ['declined', { stop_reason: 'refusal', content: [] }],
  ['not the schema', { content: [{ type: 'text', text: '{"brands":[{}]}' }] }],
])('uses no notes that are %s, and still reports their tokens', async (_, over) => {
  create.mockResolvedValue(reply(over));
  const { brands, usage } = await read();
  expect(brands).toBeNull();
  expect(usage.inputTokens).toBe(900);
});
