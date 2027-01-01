import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { CONTACT_SALES_URL } from '@/config/plans';
import type { ActivityLogEntry, ActivityLogRead } from '@/lib/actions/activity-log';

/**
 * Settings › Activity log (00602): locked with the way to sales on a plan
 * without it, the Admins' only, each change in words with what it kept,
 * pages of 50, and a CSV of what the filters pick.
 */

const actions = vi.hoisted(() => ({ getActivityLog: vi.fn(), exportActivityLog: vi.fn() }));
vi.mock('@/lib/actions/activity-log', () => actions);
const saveBlob = vi.hoisted(() => vi.fn());
vi.mock('@/lib/download', () => ({ saveBlob, downloadsClosed: () => false }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
// Stream to your SIEM (00681) has its own test: here it only shows above the log.
vi.mock('./log-stream-card', () => ({ LogStreamCard: () => <div data-mock="LogStreamCard" /> }));

const { ActivityLogSection, dayStart, filtersOf } = await import('./activity-log-section');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ADMIN = '22222222-2222-4222-8222-222222222222';
const ADA = '33333333-3333-4333-8333-333333333333';

const entry = (over: Partial<ActivityLogEntry> = {}): ActivityLogEntry => ({
  id: 'r1',
  createdAt: '2026-12-10T09:00:00Z',
  action: 'team.role_changed',
  actorId: ADMIN,
  actorName: 'Ada Admin',
  ipAddress: null,
  brandId: null,
  brandName: null,
  targetType: 'member',
  targetId: ADA,
  targetName: 'Sam Analyst',
  details: { role: 'manager', previousRole: 'analyst' },
  ...over,
});

const read = (over: Partial<Extract<ActivityLogRead, { ok: true }>> = {}): ActivityLogRead => ({
  ok: true,
  entries: [
    entry(),
    entry({
      id: 'r2',
      action: 'cms.draft_sent',
      actorId: null,
      actorName: null,
      brandName: 'Example Brand',
      targetType: 'draft',
      targetName: null,
      details: {
        provider: 'webflow',
        mode: 'draft',
        title: 'How to choose a desk',
        agentRunId: 'x',
      },
    }),
    entry({
      id: 'r3',
      action: 'prompt.bulk_deleted',
      brandName: 'Example Brand',
      targetType: 'prompt',
      targetName: null,
      details: { count: 3, texts: ['a', 'b', 'c'] },
    }),
  ],
  total: 3,
  page: 0,
  pageSize: 50,
  people: [{ id: ADMIN, name: 'Ada Admin' }],
  ...over,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  actions.getActivityLog.mockResolvedValue(read());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ActivityLogSection />
      </NextIntlClientProvider>,
    );
  });
}

const button = (text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const rows = () =>
  [...container.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].filter((_, i) => i !== 0 && i !== 2).map((td) => td.textContent),
  );
const addresses = () =>
  [...container.querySelectorAll('tbody tr')].map((tr) => tr.children[2].textContent);

describe('ActivityLogSection', () => {
  it('lists each change in words, with what it kept, who and the brand', async () => {
    await render();
    expect(actions.getActivityLog).toHaveBeenCalledWith(
      { actorId: null, type: null, from: null, to: null },
      0,
    );
    expect(rows()).toEqual([
      ['Ada Admin', 'Changed Sam Analyst’s role to ManagerWas Analyst', '—'],
      [
        'Former member',
        'Sent a page to Webflow as a draftHow to choose a desk · By an agent',
        'Example Brand',
      ],
      ['Ada Admin', 'Deleted 3 promptsa · b · c', 'Example Brand'],
    ]);
    // One page only: no paging.
    expect(button('Older')).toBeUndefined();
  });

  it('has where the person was in a column of its own, and under the name when narrow', async () => {
    actions.getActivityLog.mockResolvedValue(
      read({ entries: [entry({ ipAddress: '203.0.113.9' }), entry({ id: 'r2' })] }),
    );
    await render();
    expect(addresses()).toEqual(['203.0.113.9', '—']);
    expect(container.querySelectorAll('th')[2].textContent).toContain('IP address');
    expect(container.querySelectorAll('th')[2].textContent).toContain('deleted after 90 days');
    expect(container.querySelectorAll('tbody tr')[0].children[1].textContent).toBe(
      'Ada Admin203.0.113.9',
    );
  });

  it('says which prompts were paused, and how often they run now', async () => {
    const change = (id: string, action: ActivityLogEntry['action'], details: object) =>
      entry({
        id,
        action,
        brandName: null,
        targetType: 'prompt',
        targetName: null,
        details: { ...details },
      });
    actions.getActivityLog.mockResolvedValue(
      read({
        entries: [
          change('p1', 'prompt.bulk_paused', { count: 2, texts: ['a', 'b'] }),
          change('p2', 'prompt.resumed', { text: 'a' }),
          change('p3', 'prompt.bulk_frequency_changed', {
            frequency: 'weekly',
            day: 3,
            count: 2,
            texts: ['a', 'b'],
          }),
          change('p4', 'prompt.frequency_changed', { frequency: 'daily', runs: 1, text: 'a' }),
        ],
      }),
    );
    await render();
    expect(rows().map((row) => row[1])).toEqual([
      'Paused 2 promptsa · b',
      'Resumed a prompta',
      'Changed the frequency of 2 prompts: Weekly · Weda · b',
      'Changed a prompt’s frequency: Dailya',
    ]);
  });

  it('gives the date, the time to the second and the time zone', async () => {
    await render();
    const time = container.querySelector('tbody time')!;
    expect(time.getAttribute('datetime')).toBe('2026-12-10T09:00:00Z');
    expect(time.textContent).toMatch(/Dec \d+, 2026\d+:\d{2}:00/);
    expect(container.querySelector('th')?.textContent).toMatch(/^When \((GMT|UTC)/);
  });

  it('says how someone signed in, and names keys, apps and webhooks', async () => {
    const row = (id: string, action: ActivityLogEntry['action'], details = {}) =>
      entry({ id, action, details, targetType: null, targetName: null });
    actions.getActivityLog.mockResolvedValue(
      read({
        entries: [
          row('a', 'sign_in.signed_in', { method: 'password', twoFactor: true }),
          row('b', 'sign_in.signed_in'),
          row('c', 'api_key.created', { name: 'Reporting script' }),
          row('d', 'connection.mcp_connected', { app: 'Claude', canChange: true }),
          row('e', 'connection.mcp_disconnected', { app: 'Claude', ended: 'person' }),
          row('f', 'connection.webhook_changed', {
            host: 'hooks.example',
            events: 2,
            active: false,
          }),
          row('g', 'connection.webhook_resent', { event: 'opportunity.sent' }),
        ],
      }),
    );
    await render();
    expect(rows().map((cells) => cells[1])).toEqual([
      'Signed in with a passwordWith two-factor authentication',
      'Signed in',
      'Created an API keyReporting script',
      'Connected Claude through MCPCan read and make changes',
      'Disconnected Claude from MCP',
      'Changed the webhookhooks.example · 2 events · Paused',
      'Sent a webhook delivery againopportunity.sent',
    ]);
  });

  it('names integrations, share links, company sign-in and e-mail choices', async () => {
    const row = (id: string, action: ActivityLogEntry['action'], details = {}) =>
      entry({ id, action, details, targetType: null, targetName: null });
    actions.getActivityLog.mockResolvedValue(
      read({
        entries: [
          row('a', 'integration.connected', { provider: 'google-search-console' }),
          row('b', 'integration.changed', { provider: 'slack', name: '#growth' }),
          row('c', 'integration.disconnected', { provider: 'feed_url', name: 'shop.example' }),
          row('d', 'integration.paused', { provider: 's3' }),
          row('e', 'share.link_created', {
            kind: 'dashboard',
            title: 'Board',
            days: 30,
            csv: true,
          }),
          row('f', 'share.link_revoked', { kind: 'content', title: 'Guide' }),
          row('g', 'security.sso_settings_changed', { enforce: true, role: 'analyst', brands: 2 }),
          {
            ...row('h', 'security.sso_connected', { domains: 'acme.example', byAnsvisor: true }),
            actorId: null,
            actorName: null,
          },
          row('i', 'notification.choices_changed', { on: ['change_alerts'], off: [], changed: [] }),
          row('j', 'notification.choices_changed', {
            on: ['change_alerts'],
            off: ['daily_pulse'],
            changed: [],
          }),
        ],
      }),
    );
    await render();
    expect(rows().map((cells) => cells[1])).toEqual([
      'Connected Google Search Console',
      'Changed the Slack connection#growth',
      'Disconnected a product feedshop.example',
      'Paused the export to Amazon S3',
      'Made a share link to a dashboardBoard · Works for 30 days · CSV download allowed',
      'Turned off a share link to a draftGuide',
      'Changed the company sign-in (SSO) settingsOnly company sign-in · New people: Analyst, 2 brands',
      'Connected company sign-in (SSO)acme.example',
      'Turned on e-mail notificationsChange alerts',
      'Changed their e-mail notificationsOn: Change alerts · Off: Daily Pulse',
    ]);
    // Ansvisor connects it: not someone who left the workspace.
    expect(rows()[7][0]).toBe('Ansvisor team');
  });

  it('names agent runs and the skills used', async () => {
    const row = (id: string, action: ActivityLogEntry['action'], details = {}) =>
      entry({ id, action, details, targetType: null, targetName: null });
    actions.getActivityLog.mockResolvedValue(
      read({
        entries: [
          row('a', 'agent.run_ended', {
            name: 'Weekly refresh',
            trigger: 'manual',
            status: 'done',
            skills: ['Refresh for this year', 'FAQ from fan-outs'],
          }),
          row('b', 'agent.run_ended', { name: 'Watch', trigger: 'signal', status: 'failed' }),
          row('c', 'agent.run_ended', { trigger: 'schedule', status: 'stopped', skills: ['FAQ'] }),
          row('d', 'agent.skill_used', { name: 'Team brief' }),
          row('e', 'agent.skill_used', { name: 'Team brief', pickedByChat: true, scheduled: true }),
        ],
      }),
    );
    await render();
    expect(rows().map((cells) => cells[1])).toEqual([
      'Ran the agent Weekly refreshSkills: Refresh for this year, FAQ from fan-outs',
      'Ran the agent WatchFailed · After a change in your data',
      'Ran an agent since deletedStopped before the end · On a schedule · Skill: FAQ',
      'Used the skill Team brief',
      'Used the skill Team briefPicked by Chat · On a schedule',
    ]);
  });

  it('names Site Audits, exports and imports by kind, format and rows', async () => {
    const row = (id: string, action: ActivityLogEntry['action'], details = {}) =>
      entry({ id, action, details, targetType: null, targetName: null });
    actions.getActivityLog.mockResolvedValue(
      read({
        entries: [
          row('a', 'site_audit.started', { count: 12 }),
          row('b', 'site_audit.started', { count: 1, via: 'mcp' }),
          row('c', 'export.downloaded', { kind: 'prompts', format: 'csv', rows: 1200 }),
          row('d', 'export.downloaded', { kind: 'reports', format: 'pdf' }),
          row('e', 'export.downloaded', { redacted: true }),
          row('f', 'export.sent', { app: 'google-sheets', rows: 1 }),
          row('g', 'export.sent', { app: 'notion' }),
          row('h', 'import.added', { kind: 'keywords', rows: 300 }),
          row('i', 'content.written', { kind: 'page', count: 1, via: 'chat' }),
          row('j', 'content.written', { kind: 'faqs', count: 3 }),
          row('k', 'content.written', { redacted: true }),
          row('l', 'suggestion.accepted', { kind: 'prompt', count: 40 }),
          row('m', 'suggestion.dismissed', { kind: 'opportunity', count: 1, via: 'agent' }),
          row('n', 'suggestion.dismissed', { redacted: true }),
        ],
      }),
    );
    await render();
    expect(rows().map((cells) => cells[1])).toEqual([
      'Started a Site Audit of 12 pages',
      'Started a Site Audit of 1 pageThrough MCP',
      'Exported data to a filePrompts · CSV · 1,200 rows',
      'Exported data to a fileReports · PDF',
      'Exported data to a file',
      'Exported data to Google Sheets1 row',
      'Exported data to Notion',
      'Imported dataKeywords · 300 rows',
      'Had content writtenNew page · Through Chat',
      'Had content writtenFAQs for 3 pages',
      'Had content written',
      'Accepted 40 prompt suggestions',
      'Dismissed 1 content opportunityThrough an agent',
      'Dismissed suggestions',
    ]);
  });

  it('pages 50 at a time', async () => {
    actions.getActivityLog.mockResolvedValue(read({ total: 120 }));
    await render();
    expect(container.textContent).toContain('1–3 of 120');
    expect(button('Newer')!.disabled).toBe(true);
    await act(async () => button('Older')!.click());
    expect(actions.getActivityLog).toHaveBeenLastCalledWith(expect.anything(), 1);
  });

  it('downloads what the filters pick as a CSV', async () => {
    actions.exportActivityLog.mockResolvedValue({
      ok: true,
      entries: [entry(), entry({ id: 'r9', actorName: null, details: { redacted: true } })],
      truncated: false,
    });
    await render();
    await act(async () => button('Download CSV')!.click());
    expect(actions.exportActivityLog).toHaveBeenCalledWith({
      actorId: null,
      type: null,
      from: null,
      to: null,
    });
    const [blob, name] = saveBlob.mock.calls[0] as [Blob, string];
    expect(name).toMatch(/^activity-log_\d{4}-\d{2}-\d{2}\.csv$/);
    // jsdom's Blob has no text(): read it as the browser would.
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blob);
    });
    const lines = text.split('\n');
    expect(lines[0]).toBe(
      'created_at,person,ip_address,action,description,brand,target_type,target_id,details',
    );
    expect(lines[1]).toBe(
      `2026-12-10T09:00:00Z,Ada Admin,,team.role_changed,Changed Sam Analyst’s role to Manager: Was Analyst,,member,${ADA},"{""role"":""manager"",""previousRole"":""analyst""}"`,
    );
    expect(lines[2]).toContain('Former member,,team.role_changed');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says so when the CSV could not be made', async () => {
    actions.exportActivityLog.mockResolvedValue({ ok: false, failure: 'failed' });
    await render();
    await act(async () => button('Download CSV')!.click());
    expect(saveBlob).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('The CSV couldn’t be made. Try again.');
  });

  it('is locked on a plan without it, with the way to sales', async () => {
    actions.getActivityLog.mockResolvedValue({
      ok: false,
      failure: 'locked',
      requiredPlan: 'enterprise',
    });
    await render();
    expect(container.querySelector('[data-slot="activity-log-locked"]')).not.toBeNull();
    expect(container.textContent).toContain(
      'The activity log comes with Enterprise and agency plans',
    );
    const sales = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Contact sales',
    );
    expect(sales?.getAttribute('href')).toBe(CONTACT_SALES_URL);
    expect(container.querySelector('table')).toBeNull();
    expect(button('Download CSV')).toBeUndefined();
  });

  it('tells anyone but an Admin it is theirs', async () => {
    actions.getActivityLog.mockResolvedValue({ ok: false, failure: 'forbidden' });
    await render();
    expect(container.textContent).toContain(
      'Only Admins of your workspace can see the activity log.',
    );
    expect(container.querySelector('table')).toBeNull();
  });

  it('says when nothing is logged yet, and when the log could not be read', async () => {
    actions.getActivityLog.mockResolvedValue(read({ entries: [], total: 0 }));
    await render();
    expect(container.querySelector('[data-slot="activity-log-empty"]')?.textContent).toMatch(
      /^Nothing logged yet\./,
    );
    expect(button('Download CSV')!.disabled).toBe(true);

    actions.getActivityLog.mockResolvedValue({ ok: false, failure: 'failed' });
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).toContain('The activity log couldn’t be loaded.');
    actions.getActivityLog.mockResolvedValue(read());
    await act(async () => button('Try again')!.click());
    expect(rows()).toHaveLength(3);
  });
});

describe('the filters', () => {
  it('ask for whole days in the person’s own time, the last one included', () => {
    expect(dayStart('2026-12-01')).toBe(new Date(2026, 11, 1).toISOString());
    expect(filtersOf('all', 'all', null, null)).toEqual({
      actorId: null,
      type: null,
      from: null,
      to: null,
    });
    expect(filtersOf(ADA, 'cms', '2026-12-01', '2026-12-07')).toEqual({
      actorId: ADA,
      type: 'cms',
      from: new Date(2026, 11, 1).toISOString(),
      to: new Date(2026, 11, 8).toISOString(),
    });
  });
});
