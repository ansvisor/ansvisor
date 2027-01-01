import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.fn();
/** Which way each request went, by the client's address. */
const sent = [];
const opened = [];
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    static APIConnectionError = class extends Error {};
    constructor(options) {
      opened.push(options);
      this.messages = {
        create: (body, how) => {
          sent.push(options.baseURL ? 'openrouter' : 'anthropic');
          return create(body, how);
        },
      };
    }
  },
}));
vi.mock('./turns.js', async (original) => ({ ...(await original()), ourTurn: (ask) => ask() }));
const { readAnswer, readingJob } = await import('./read-answer.js');
const { writeAudience } = await import('./write-audience.js');

let day = 0;
beforeEach(() => {
  // A day on each time: no way still rests from the test before.
  vi.useFakeTimers({ now: Date.UTC(2027, 0, ++day), toFake: ['Date'] });
  create.mockReset();
  sent.length = 0;
  vi.stubEnv('ANTHROPIC_API_KEY', 'direct');
  vi.stubEnv('OPENROUTER_API_KEY', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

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

describe('the way to the model', () => {
  const failed = (status) => Object.assign(new Error('no'), { status });
  beforeEach(() => vi.stubEnv('OPENROUTER_API_KEY', 'routed'));

  it('is Anthropic itself with its key', async () => {
    create.mockResolvedValue(reply());
    await read();
    expect(sent).toEqual(['anthropic']);
    expect(create.mock.calls[0][0]).not.toHaveProperty('provider');
  });

  it('is OpenRouter with only its key: the same request, nothing kept there', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    create.mockResolvedValue(reply());
    const read1 = await read();
    expect(sent).toEqual(['openrouter']);
    expect(create.mock.calls[0][0]).toMatchObject({
      model: 'anthropic/claude-haiku-5.5',
      thinking: { type: 'disabled' },
      output_config: { format: { type: 'json_schema' } },
      provider: { data_collection: 'deny', require_parameters: true },
    });
    // Anthropic's own key never goes to OpenRouter.
    expect(opened.find((o) => o.baseURL)).toMatchObject({
      apiKey: null,
      authToken: 'routed',
      baseURL: 'https://openrouter.ai/api',
    });
    expect(read1).toMatchObject({
      modelId: 'anthropic/claude-haiku-5-5',
      usage: { inputTokens: 900, outputTokens: 80 },
    });
  });

  it.each([
    [401],
    [503],
    // Out of credit, as Anthropic says it.
    [400, 'Your credit balance is too low to access the API.'],
  ])('is OpenRouter when Anthropic says %i', async (status, message) => {
    create
      .mockRejectedValueOnce(Object.assign(failed(status), message && { message }))
      .mockResolvedValue(reply());
    expect((await read()).brands).toHaveLength(1);
    await read();
    // The second isn't tried the failing way first.
    expect(sent).toEqual(['anthropic', 'openrouter', 'openrouter']);
    expect(create.mock.calls[1][0]).toHaveProperty('provider');
    vi.setSystemTime(Date.now() + 6 * 60_000);
    await read();
    expect(sent.at(-1)).toBe('anthropic');
  });

  it('is the other one too for an answer that is only an error', async () => {
    create.mockResolvedValueOnce({ error: { code: 502 } }).mockResolvedValue(reply());
    await read();
    expect(sent).toEqual(['anthropic', 'openrouter']);
  });

  it('stays the same for a request both would turn down, or that has to wait', async () => {
    for (const status of [400, 429, 529]) {
      create.mockRejectedValueOnce(failed(status));
      await expect(read()).rejects.toMatchObject({ status });
    }
    expect(sent).toEqual(['anthropic', 'anthropic', 'anthropic']);
  });

  it('has no other without a second key', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    create.mockRejectedValue(failed(402));
    await expect(read()).rejects.toMatchObject({ status: 402 });
    await expect(read()).rejects.toMatchObject({ status: 402 });
    expect(sent).toEqual(['openrouter', 'openrouter']);
  });

  it('is the first one again when the spare’s key is no good', async () => {
    create
      .mockRejectedValueOnce(failed(503))
      .mockRejectedValueOnce(failed(401))
      .mockResolvedValue(reply());
    expect((await read()).brands).toHaveLength(1);
    expect(sent).toEqual(['anthropic', 'openrouter', 'anthropic']);
  });

  it('is the same for writing the personas, which may think', async () => {
    create.mockResolvedValue(reply({ content: [{ type: 'text', text: '{}' }] }));
    const { audience } = await writeAudience(
      { brand: { name: 'Acme' }, questions: ['Which one?'] },
      { modelId: 'anthropic/claude-haiku-5-5' },
    );
    expect(audience).toBeNull();
    expect(sent).toEqual(['anthropic']);
    expect(create.mock.calls[0][0]).toMatchObject({ max_tokens: 12_000 });
    expect(create.mock.calls[0][0]).not.toHaveProperty('thinking');
  });
});
