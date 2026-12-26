import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { PlanProvider } from '@/components/providers/plan-provider';
import { loadMessages } from '@/i18n/messages';
import type { PlanId } from '@/config/plans';
import type { BotConnections, NewBotConnection } from '@/lib/actions/ai-bots';

/**
 * The AI bots card and its dialog (AT-010, spec §6.1, §6.4): Upgrade on a
 * plan without the report, Connect, then Manage; the customer's own cost
 * said before connecting, and the settings with the secret shown once.
 */

const getBotConnections = vi.fn();
const createBotConnection = vi.fn();
const revokeBotConnection = vi.fn();
vi.mock('@/lib/actions/ai-bots', () => ({
  createBotConnection: (...a: unknown[]) => createBotConnection(...a),
  revokeBotConnection: (...a: unknown[]) => revokeBotConnection(...a),
}));
vi.mock('@/lib/traffic-reads', () => ({
  getBotConnections: (...a: unknown[]) => getBotConnections(...a),
}));
const uploadBotLog = vi.fn();
vi.mock('@/lib/bot-log-upload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/bot-log-upload')>()),
  uploadBotLog: (...a: unknown[]) => uploadBotLog(...a),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { BotsSource } = await import('./_bots-connect');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const info = (over: Partial<BotConnections> = {}): BotConnections => ({
  connections: [],
  usage: {
    month: '2026-10-01',
    stored: 0,
    counted: 0,
    cappedAt: null,
    cap: 2_000_000,
    raw: 0,
    rawCappedAt: null,
    rawCap: 20_000_000,
  },
  ...over,
});
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  getBotConnections.mockReset().mockResolvedValue(info());
  createBotConnection.mockReset();
  revokeBotConnection.mockReset().mockResolvedValue({ ok: true });
  uploadBotLog.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.unstubAllEnvs();
});

const openUpgrade = vi.fn();
/** `planId`: on Ansvisor Cloud, the plan the workspace is (or was) on. */
async function render(canConnect = true, isLocked = false, planId?: PlanId) {
  const source = <BotsSource brandId="b1" canConnect={canConnect} />;
  if (planId) vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          {planId ? (
            <PlanProvider planId={planId} subscriptionActive={!isLocked}>
              {source}
            </PlanProvider>
          ) : (
            source
          )}
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const card = () => container.textContent ?? '';
const page = () => document.body.textContent ?? '';
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label));

describe('BotsSource', () => {
  it('offers Upgrade on a plan without the bot report', async () => {
    getBotConnections.mockResolvedValue(info({ usage: { ...info().usage, cap: 0 } }));
    await render();
    expect(card()).toContain('Cloudflare / Vercel / Fastly · Growth+');
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/settings?tab=billing',
    );
  });

  it("says what each way costs on the customer's bill, then shows the settings once", async () => {
    await render();
    expect(card()).toContain('see which AI bots read your pages');
    await act(async () => button('Connect')!.click());
    expect(page()).toContain('free up to 100,000 requests a day');
    expect(page()).toContain('$0.50 per GB of drained data');
    expect(page()).toContain('avoids the per-request Worker cost');

    const created: NewBotConnection = {
      connection: { id: 'c1', kind: 'vercel_drain', createdAt: 't', lastEventAt: null },
      secret: 'abot_s3cret',
      endpoint: 'https://api.example/bots/ingest',
      workerScript: null,
      workerSecretName: null,
      logpushJob: null,
      vercelDrain: {
        endpoint: 'https://api.example/bots/ingest',
        format: 'json',
        headers: ['Authorization: Bearer abot_s3cret'],
        sources: ['static', 'lambda'],
      },
      fastlyLogFormat: null,
      netlifyDrain: null,
      akamaiStream: null,
      cloudFrontFirehose: null,
    };
    createBotConnection.mockResolvedValue(created);
    const vercel = [...document.querySelectorAll('[role="radio"]')].find((r) =>
      r.textContent?.includes('Vercel Drain'),
    ) as HTMLElement;
    await act(async () => vercel.click());
    await act(async () => button('Create connection')!.click());
    expect(createBotConnection).toHaveBeenCalledWith('b1', 'vercel_drain');
    expect(page()).toContain("the secret in them isn't shown again");
    expect(page()).toContain('Authorization: Bearer abot_s3cret');
    // Left out of session replays (SEC-10a).
    const secret = [...document.querySelectorAll('pre')].find((pre) =>
      pre.textContent?.includes('abot_s3cret'),
    );
    expect(secret?.closest('.ph-no-capture')).not.toBeNull();
    expect(page()).toContain('Format: JSON. Log sources: static, lambda.');
    expect(getBotConnections).toHaveBeenCalledTimes(2);
  });

  it('shows the Firehose endpoint, access key, log fields and stream settings for AWS CloudFront (#2166)', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    expect(page()).toContain('AWS bills CloudFront log delivery and Firehose by volume');
    createBotConnection.mockResolvedValue({
      connection: { id: 'c9', kind: 'cloudfront_firehose', createdAt: 't', lastEventAt: null },
      secret: 'abot_cf',
      endpoint: 'https://api.example/bots/ingest',
      workerScript: null,
      workerSecretName: null,
      logpushJob: null,
      vercelDrain: null,
      fastlyLogFormat: null,
      netlifyDrain: null,
      akamaiStream: null,
      cloudFrontFirehose: {
        endpoint: 'https://api.example/bots/ingest',
        accessKey: 'abot_cf',
        region: 'us-east-1',
        contentEncoding: 'GZIP',
        bufferSizeMiB: 1,
        bufferIntervalSeconds: 60,
        outputFormat: 'JSON',
        fields: ['timestamp(ms)', 'c-ip', 'cs(User-Agent)'],
      },
    } satisfies NewBotConnection);
    const cloudFront = [...document.querySelectorAll('[role="radio"]')].find((r) =>
      r.textContent?.includes('AWS CloudFront'),
    ) as HTMLElement;
    await act(async () => cloudFront.click());
    await act(async () => button('Create connection')!.click());
    expect(createBotConnection).toHaveBeenCalledWith('b1', 'cloudfront_firehose');
    expect(page()).toContain('Amazon Data Firehose stream with Direct PUT');
    expect(page()).toContain('timestamp(ms), c-ip, cs(User-Agent)');
    expect(page()).toContain(
      'Firehose stream in us-east-1. Content encoding: GZIP. Buffer hints: 1 MiB, 60 seconds.',
    );
    const key = [...document.querySelectorAll('pre')].find((pre) => pre.textContent === 'abot_cf');
    expect(key?.closest('.ph-no-capture')).not.toBeNull();
  });

  // The server reads caps of 0 without an active plan (noPlan): the plan it was on decides.
  it('shows a workspace whose Growth plan ended its own connections and use, not Upgrade', async () => {
    openUpgrade.mockReset();
    getBotConnections.mockResolvedValue(
      info({
        connections: [
          { id: 'c1', kind: 'cloudflare_worker', createdAt: 't', lastEventAt: hoursAgo(1) },
        ],
        usage: { ...info().usage, stored: 1_200, cap: 0, rawCap: 0, noPlan: true },
      }),
    );
    await render(true, true, 'growth');
    expect(card()).toContain('Cloudflare / Vercel / Fastly · last event 1h ago');
    expect(card()).not.toContain('Growth+');
    expect(container.querySelector('a[href="/dashboard/settings?tab=billing"]')).toBeNull();
    await act(async () => button('Manage')!.click());
    expect(page()).toContain('This month: 1,200 detailed rows. · No active plan');
    expect(page()).not.toContain('of 0');
    await act(async () => button('Create connection')!.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Connecting bot logs needs a plan');
    expect(createBotConnection).not.toHaveBeenCalled();
  });

  it('keeps Upgrade for a workspace whose Starter plan ended', async () => {
    getBotConnections.mockResolvedValue(
      info({ usage: { ...info().usage, cap: 0, rawCap: 0, noPlan: true } }),
    );
    await render(true, true, 'starter');
    expect(card()).toContain('Cloudflare / Vercel / Fastly · Growth+');
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/settings?tab=billing',
    );
  });

  it('makes no connection on a read-only workspace: Create connection opens the upgrade dialog', async () => {
    openUpgrade.mockReset();
    await render(true, true);
    await act(async () => button('Connect')!.click());
    await act(async () => button('Create connection')!.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Connecting bot logs needs a plan');
    expect(createBotConnection).not.toHaveBeenCalled();
  });

  // gkhngyk on #1225: a failed read after the create took the dialog down.
  it('keeps the settings with the secret when the read after a create fails', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    createBotConnection.mockResolvedValue({
      connection: { id: 'c1', kind: 'cloudflare_worker', createdAt: 't', lastEventAt: null },
      secret: 'abot_s3cret',
      endpoint: 'https://api.example/bots/ingest',
      workerScript:
        'const ENDPOINT = "https://api.example/bots/ingest"; // env.ANSVISOR_BOT_SECRET',
      workerSecretName: 'ANSVISOR_BOT_SECRET',
      logpushJob: null,
      vercelDrain: null,
      fastlyLogFormat: null,
      netlifyDrain: null,
      akamaiStream: null,
      cloudFrontFirehose: null,
    } satisfies NewBotConnection);
    getBotConnections.mockResolvedValue({ error: 'Server error: 502' });
    await act(async () => button('Create connection')!.click());

    expect(getBotConnections).toHaveBeenCalledTimes(2);
    expect(card()).toContain("Cloudflare / Vercel / Fastly · couldn't be read");
    expect(page()).toContain("the secret in them isn't shown again");
    expect(page()).toContain('abot_s3cret');
  });

  // gkhngyk on #1179: the secret sat in the Worker's code.
  it('gives a Worker its code without the secret, and the secret to add as a Worker Secret', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    createBotConnection.mockResolvedValue({
      connection: { id: 'c1', kind: 'cloudflare_worker', createdAt: 't', lastEventAt: null },
      secret: 'abot_s3cret',
      endpoint: 'https://api.example/bots/ingest',
      workerScript:
        'const ENDPOINT = "https://api.example/bots/ingest"; // env.ANSVISOR_BOT_SECRET',
      workerSecretName: 'ANSVISOR_BOT_SECRET',
      logpushJob: null,
      vercelDrain: null,
      fastlyLogFormat: null,
      netlifyDrain: null,
      akamaiStream: null,
      cloudFrontFirehose: null,
    } satisfies NewBotConnection);
    await act(async () => button('Create connection')!.click());
    expect(createBotConnection).toHaveBeenCalledWith('b1', 'cloudflare_worker');
    expect(page()).toContain('add a variable of type Secret with the name and value below');
    expect(page()).toContain('Secret value (name: ANSVISOR_BOT_SECRET)');
    expect(page()).toContain('abot_s3cret');
  });

  it('shows a Logpush job to copy: the destination and the settings', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    createBotConnection.mockResolvedValue({
      connection: { id: 'c3', kind: 'cloudflare_logpush', createdAt: 't', lastEventAt: null },
      secret: 'abot_s3cret',
      endpoint: 'https://api.example/bots/ingest',
      workerScript: null,
      workerSecretName: null,
      logpushJob: {
        dataset: 'http_requests',
        destination_conf:
          'https://api.example/bots/ingest?header_Authorization=Bearer%20abot_s3cret',
      },
      vercelDrain: null,
      fastlyLogFormat: null,
      netlifyDrain: null,
      akamaiStream: null,
      cloudFrontFirehose: null,
    } satisfies NewBotConnection);
    const logpush = [...document.querySelectorAll('[role="radio"]')].find((r) =>
      r.textContent?.includes('Cloudflare Logpush'),
    ) as HTMLElement;
    await act(async () => logpush.click());
    await act(async () => button('Create connection')!.click());
    expect(page()).toContain('Job settings (Cloudflare API: POST /zones/ZONE_ID/logpush/jobs)');
    expect(page()).toContain('header_Authorization=Bearer%20abot_s3cret');
    expect(page()).toContain('"dataset": "http_requests"');
    expect(page()).not.toContain('traffic.bots.');
  });

  it('manages connected senders: last request, use this month, revoke', async () => {
    getBotConnections.mockResolvedValue(
      info({
        connections: [
          { id: 'c1', kind: 'cloudflare_worker', createdAt: 't', lastEventAt: hoursAgo(1) },
        ],
        usage: {
          month: '2026-10-01',
          stored: 2_000_000,
          counted: 2_400_000,
          cappedAt: '2026-10-25T00:00:00Z',
          cap: 2_000_000,
          raw: 0,
          rawCappedAt: null,
          rawCap: 20_000_000,
        },
      }),
    );
    await render();
    expect(card()).toContain('Cloudflare / Vercel / Fastly · last event 1h ago');
    await act(async () => button('Manage')!.click());
    expect(page()).toContain('This month: 2,000,000 of 2,000,000 detailed rows.');
    expect(page()).toContain('Detailed rows paused until Nov 1, totals still counted.');
    // A Worker's batches don't count against the log records cap.
    expect(page()).not.toContain('Log records this month');

    await act(async () => button('Revoke')!.click());
    await act(async () => button('Revoke: stop reading it')!.click());
    expect(revokeBotConnection).toHaveBeenCalledWith('b1', 'c1');
    expect(toast.success).toHaveBeenCalled();
  });

  it("shows a log sender's records against the raw cap, and when its files are read again", async () => {
    getBotConnections.mockResolvedValue(
      info({
        connections: [
          { id: 'c1', kind: 'vercel_drain', createdAt: 't', lastEventAt: hoursAgo(30) },
        ],
        usage: {
          month: '2026-10-01',
          stored: 1_000,
          counted: 1_000,
          cappedAt: null,
          cap: 2_000_000,
          raw: 20_000_400,
          rawCappedAt: '2026-10-18T09:00:00Z',
          rawCap: 20_000_000,
        },
      }),
    );
    await render();
    await act(async () => button('Manage')!.click());
    expect(page()).toContain('Log records this month: 20,000,400 of 20,000,000.');
    expect(page()).toContain(
      "Log files paused until Nov 1: this month's log records are used up, so requests from Fastly, Logpush, the Vercel drain, the webhook or an upload aren't read until then.",
    );
  });

  it('waits for the first request, and keeps members from connecting', async () => {
    getBotConnections.mockResolvedValue(
      info({
        connections: [{ id: 'c1', kind: 'cloudflare_logpush', createdAt: 't', lastEventAt: null }],
      }),
    );
    await render();
    expect(card()).toContain('Connected · waiting for the first AI-bot request');

    act(() => root.unmount());
    root = createRoot(container);
    getBotConnections.mockResolvedValue(info());
    await render(false);
    expect(button('Connect')!.disabled).toBe(true);
  });
});

/** Picks a file in the dialog's hidden file input, as the browser's picker does. */
async function pick(name = 'access.log') {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(
    ['20.171.207.12 - - [04/Nov/2026:09:15:02 +0000] "GET / HTTP/1.1" 200 1'],
    name,
  );
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  return { input, file };
}

describe('BotsDialog: any server, by webhook or a log file (#2170)', () => {
  it('makes a generic webhook: the endpoint, the header with the secret, and an example line', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    expect(page()).toContain('Any server (webhook)');
    expect(page()).toContain('your log shipper posts your access log as JSON lines');
    createBotConnection.mockResolvedValue({
      connection: { id: 'c4', kind: 'log_webhook', createdAt: 't', lastEventAt: null },
      secret: 'abot_s3cret',
      endpoint: 'https://api.example/bots/ingest',
      workerScript: null,
      workerSecretName: null,
      logpushJob: null,
      vercelDrain: null,
      fastlyLogFormat: null,
      netlifyDrain: null,
      akamaiStream: null,
      cloudFrontFirehose: null,
    } satisfies NewBotConnection);
    const webhook = [...document.querySelectorAll('[role="radio"]')].find((r) =>
      r.textContent?.includes('Any server (webhook)'),
    ) as HTMLElement;
    await act(async () => webhook.click());
    await act(async () => button('Create connection')!.click());
    expect(createBotConnection).toHaveBeenCalledWith('b1', 'log_webhook');
    expect(page()).toContain('add an HTTP output that POSTs to the endpoint below');
    expect(page()).toContain('https://api.example/bots/ingest');
    const header = [...document.querySelectorAll('pre')].find(
      (pre) => pre.textContent === 'Authorization: Bearer abot_s3cret',
    );
    // Left out of session replays (SEC-10a), as every other secret.
    expect(header?.closest('.ph-no-capture')).not.toBeNull();
    const example = [...document.querySelectorAll('pre')].find((pre) =>
      pre.textContent?.includes('"user_agent"'),
    );
    expect(JSON.parse(example!.textContent!)).toMatchObject({ ip: '20.171.207.12', status: 200 });
    expect(page()).not.toContain('traffic.bots.');
  });

  it("lists a connection's setup steps in the screen's language (Turkish), not English", async () => {
    // The messages as the app loads them: tr.json laid over English.
    const tr = (await loadMessages('tr')) as unknown as typeof messages;
    createBotConnection.mockResolvedValue({
      connection: { id: 'c5', kind: 'netlify_log_drain', createdAt: 't', lastEventAt: null },
      secret: 'abot_s3cret',
      endpoint: 'https://api.example/bots/ingest',
      workerScript: null,
      workerSecretName: null,
      logpushJob: null,
      vercelDrain: null,
      fastlyLogFormat: null,
      netlifyDrain: {
        endpoint: 'https://api.example/bots/ingest',
        format: 'json',
        headers: ['Authorization: Bearer abot_s3cret'],
      },
      akamaiStream: null,
      cloudFrontFirehose: null,
    } satisfies NewBotConnection);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="tr" messages={tr} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
          >
            <BotsSource brandId="b1" canConnect />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    await act(async () => button(tr.traffic.sources.connect)!.click());
    const netlify = [...document.querySelectorAll('[role="radio"]')].find((r) =>
      r.textContent?.includes(tr.traffic.bots.kinds.netlify_log_drain.name),
    ) as HTMLElement;
    await act(async () => netlify.click());
    await act(async () => button(tr.traffic.bots.create)!.click());
    expect(createBotConnection).toHaveBeenCalledWith('b1', 'netlify_log_drain');
    const steps = [...document.querySelectorAll('ol > li')].map((li) => li.textContent);
    expect(steps).toEqual(tr.traffic.bots.steps.netlify_log_drain);
    expect(steps[0]).toContain("Netlify'da");
    expect(steps).not.toEqual(messages.traffic.bots.steps.netlify_log_drain);
  });

  it('uploads a log file and says what it held, then reads the report again', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    expect(page()).toContain('Up to 4 MB a file (gzip a larger one) and 20,000 lines.');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toContain('.gz');

    let finish: (value: unknown) => void = () => {};
    uploadBotLog.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { file } = await pick('access.log');
    expect(uploadBotLog).toHaveBeenCalledWith('b1', file);
    expect(page()).toContain('Reading access.log…');
    expect(button('Upload a log file')!.disabled).toBe(true);

    await act(async () =>
      finish({ ok: true, records: 4, bots: 1, leftOut: 2, duplicate: false, rawCapped: false }),
    );
    const status = document.querySelector('[role="status"]')!.textContent;
    expect(status).toContain('Read 4 lines of access.log: 1 AI bot request.');
    expect(status).toContain(
      '2 lines were left out: older than 7 days, for another site, or without a user agent.',
    );
    expect(button('Upload a log file')!.disabled).toBe(false);
    // The connections, and the month's use, read again.
    expect(getBotConnections).toHaveBeenCalledTimes(2);
    expect(page()).not.toContain('traffic.bots.');
  });

  it('says when a file was read already, or the month’s log records are used up', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    uploadBotLog.mockResolvedValue({
      ok: true,
      records: 0,
      bots: 0,
      leftOut: 0,
      duplicate: true,
      rawCapped: false,
    });
    await pick('access.log');
    expect(page()).toContain('access.log was read already: a file is read once.');
    // Nothing was read: nothing to read again.
    expect(getBotConnections).toHaveBeenCalledTimes(1);

    uploadBotLog.mockResolvedValue({
      ok: true,
      records: 4,
      bots: 0,
      leftOut: 0,
      duplicate: false,
      rawCapped: true,
    });
    await pick('today.log');
    expect(page()).toContain(
      "This month's log records are used up, so today.log was counted but not read.",
    );
  });

  it('says why a file was not read, with the limits', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    uploadBotLog.mockResolvedValue({ ok: false, code: 'too_large' });
    await pick('huge.log');
    expect(page()).toContain(
      'That file is too large. Upload up to 4 MB and 20,000 lines at a time, or gzip it.',
    );
    uploadBotLog.mockResolvedValue({ ok: false, code: 'unreadable' });
    await pick('photo.jpg');
    expect(page()).toContain("That file isn't an access log or JSON lines, so nothing was read.");
    expect(page()).not.toContain('huge.log');
    for (const code of ['empty', 'plan', 'forbidden', 'workspace', 'busy', 'session', 'failed']) {
      uploadBotLog.mockResolvedValue({ ok: false, code });
      await pick();
      expect(document.querySelector('[role="status"]')!.textContent).not.toContain('traffic.bots.');
    }
    // The same file can be picked again after a failure.
    expect(document.querySelector<HTMLInputElement>('input[type="file"]')!.value).toBe('');
  });

  it('opens the upgrade dialog on a read-only workspace, or when the API says so', async () => {
    openUpgrade.mockReset();
    getBotConnections.mockResolvedValue(
      info({
        connections: [
          { id: 'c1', kind: 'cloudflare_worker', createdAt: 't', lastEventAt: hoursAgo(1) },
        ],
      }),
    );
    await render(true, true);
    await act(async () => button('Manage')!.click());
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, 'click');
    await act(async () => button('Upload a log file')!.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Uploading bot logs needs a plan');
    expect(click).not.toHaveBeenCalled();

    // The demo brand, or a plan that ended a moment ago: the server's 402.
    openUpgrade.mockReset();
    uploadBotLog.mockResolvedValue({ ok: false, code: 'subscription' });
    await pick();
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Uploading bot logs needs a plan');
    expect(document.querySelector('[role="status"]')!.textContent).toBe('');
  });

  it('opens the file picker for an admin or a manager, and keeps it from other members', async () => {
    await render();
    await act(async () => button('Connect')!.click());
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    await act(async () => button('Upload a log file')!.click());
    expect(click).toHaveBeenCalledOnce();

    act(() => root.unmount());
    document.body.innerHTML = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    getBotConnections.mockResolvedValue(
      info({
        connections: [{ id: 'c1', kind: 'log_webhook', createdAt: 't', lastEventAt: null }],
      }),
    );
    await render(false);
    await act(async () => button('Manage')!.click());
    expect(page()).toContain('Any server (webhook)');
    expect(button('Upload a log file')!.disabled).toBe(true);
  });
});
