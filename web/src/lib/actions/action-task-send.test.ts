import { afterEach, describe, expect, it, vi } from 'vitest';

let configs: { webhook_url?: string; events?: string[] }[] = [];
let filters: [string, unknown][] = [];
let selected = '';
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
    from: () => {
      const chain = {
        select: (columns: string) => ((selected = columns), chain),
        eq: (column: string, value: unknown) => (filters.push([column, value]), chain),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: configs, error: null }).then(resolve, reject),
      };
      return chain;
    },
  }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'https://api.example' }));

const { getTaskWebhook, sendActionTask } = await import('./action-task-send');

afterEach(() => {
  vi.unstubAllGlobals();
  configs = [];
  filters = [];
});

describe('getTaskWebhook', () => {
  it('says whether an active one takes tasks, and only its host, never its secret', async () => {
    configs = [
      { webhook_url: 'https://unrelated.example/hook', events: ['daily_pulse.created'] },
      {
        webhook_url: 'https://hooks.zapier.com/hooks/catch/123/abc?token=x',
        events: ['action_task.sent'],
      },
    ];
    expect(await getTaskWebhook('b1')).toEqual({ ready: true, host: 'hooks.zapier.com' });
    expect(selected).toBe('webhook_url, events');
    expect(filters).toEqual([
      ['brand_id', 'b1'],
      ['is_active', true],
    ]);
    configs = [{ webhook_url: 'https://hooks.zapier.com/x', events: ['opportunity.sent'] }];
    expect(await getTaskWebhook('b1')).toEqual({ ready: false, host: null });
    configs = [];
    expect(await getTaskWebhook('b1')).toEqual({ ready: false, host: null });
  });

  it('does not show just one host when tasks are sent to multiple destinations', async () => {
    configs = [
      { webhook_url: 'https://hooks.example/task', events: ['action_task.sent'] },
      { webhook_url: 'https://hooks.zapier.com/task', events: ['action_task.sent'] },
    ];
    expect(await getTaskWebhook('b1')).toEqual({ ready: true, host: null });
  });

  it('is ready without a host when the address is unreadable', async () => {
    configs = [{ webhook_url: 'not a url', events: ['action_task.sent'] }];
    expect(await getTaskWebhook('b1')).toEqual({ ready: true, host: null });
  });
});

describe('sendActionTask', () => {
  it('posts where to send it and the text the drawer shows', async () => {
    const fetch = vi.fn(
      async () => new Response(JSON.stringify({ opportunityId: 'o1', created: true })),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await sendActionTask('t1', 'content', 'Add a table to /pricing')).toEqual({
      to: 'content',
      opportunityId: 'o1',
      created: true,
      merged: false,
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example/api/action-center/tasks/t1/send');
    expect(JSON.parse(String(init.body))).toEqual({
      to: 'content',
      title: 'Add a table to /pricing',
    });
  });

  it('says when the task joined the open opportunity on its question', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ opportunityId: 'o9', created: false, merged: true })),
      ),
    );
    expect(await sendActionTask('t1', 'content', 'x')).toEqual({
      to: 'content',
      opportunityId: 'o9',
      created: false,
      merged: true,
    });
  });

  it("returns the server's reason as a code", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'No webhook', code: 'no_webhook' }), {
            status: 409,
          }),
      ),
    );
    expect(await sendActionTask('t1', 'webhook', 'x')).toEqual({
      error: 'server',
      code: 'no_webhook',
      message: 'No webhook',
    });
  });
});
