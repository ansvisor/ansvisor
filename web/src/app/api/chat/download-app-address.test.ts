// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The five downloads that carry links to app pages (an answer, a chat, a
 * run's file, a Files file, Download selected) make those links whole with
 * the app's address, NEXT_PUBLIC_APP_URL. In Docker the request's own URL
 * names the container (`http://3f2a9c1b7d4e:3000`), which opens nowhere.
 */

const ACTOR = { userId: 'user-1', email: null, organizationId: 'org-1' };
const ID = '44444444-4444-4444-8444-444444444444';
const CONTAINER = 'http://3f2a9c1b7d4e:3000';
const APP = 'https://ansvisor.example.com';

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/chat/run-api', async (original) => ({
  ...(await original<typeof import('@/lib/chat/run-api')>()),
  chatActor: async () => ACTOR,
}));
vi.mock('@/lib/account-trial-room', () => ({
  TRIAL_CLOSED_CODE: 'trial_closed',
  trialFilesClosed: async () => false,
}));
const files = vi.hoisted(() => ({
  readRunAnswer: vi.fn(),
  readChatExport: vi.fn(),
  readRunFile: vi.fn(),
  readChatFile: vi.fn(),
  zipChatFiles: vi.fn(),
}));
vi.mock('@/lib/chat/file-store', () => files);

const answerRoute = await import('./runs/[id]/export/route');
const chatRoute = await import('./conversations/[id]/export/route');
const runFileRoute = await import('./runs/[id]/files/[n]/route');
const fileRoute = await import('./files/[id]/route');
const zipRoute = await import('./files/zip/route');

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_URL', APP);
  // Each route stops at "not found" here: what it asked the store with is the test.
  for (const read of Object.values(files)) read.mockReset().mockResolvedValue(null);
  files.zipChatFiles.mockResolvedValue({ ok: false, failure: 'not_found' });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('downloads with links to app pages', () => {
  it("link to the app's address, not the container the server runs in", async () => {
    await answerRoute.GET(new Request(`${CONTAINER}/api/chat/runs/${ID}/export?format=md`), {
      params: Promise.resolve({ id: ID }),
    });
    expect(files.readRunAnswer).toHaveBeenCalledWith(ACTOR, ID, APP);

    await chatRoute.GET(new Request(`${CONTAINER}/api/chat/conversations/${ID}/export?format=md`), {
      params: Promise.resolve({ id: ID }),
    });
    expect(files.readChatExport).toHaveBeenCalledWith(ACTOR, ID, APP);

    await runFileRoute.GET(new Request(`${CONTAINER}/api/chat/runs/${ID}/files/1?format=md`), {
      params: Promise.resolve({ id: ID, n: '1' }),
    });
    expect(files.readRunFile).toHaveBeenCalledWith(ACTOR, ID, 1, APP);

    await fileRoute.GET(new Request(`${CONTAINER}/api/chat/files/${ID}`), {
      params: Promise.resolve({ id: ID }),
    });
    expect(files.readChatFile).toHaveBeenCalledWith(ACTOR, ID, APP);

    await zipRoute.POST(
      new Request(`${CONTAINER}/api/chat/files/zip`, {
        method: 'POST',
        body: JSON.stringify({ ids: [ID] }),
      }),
    );
    expect(files.zipChatFiles).toHaveBeenCalledWith(ACTOR, [ID], APP);
  });
});
