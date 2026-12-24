import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { CONTACT_SALES_URL } from '@/config/plans';
import type { WarehouseExportView } from '@/lib/warehouse-export';

/**
 * Settings › Integrations › Data warehouse export (00645, approved mockup):
 * locked with Contact sales, the way to connect, the connected panel with
 * its last file, where it goes and its files, a failure with what to check,
 * and the state it reports to its card.
 */

const actions = vi.hoisted(() => ({
  getWarehouseExport: vi.fn(),
  testWarehouseExport: vi.fn(),
  saveWarehouseExport: vi.fn(),
  setWarehouseExportPaused: vi.fn(),
  disconnectWarehouseExport: vi.fn(),
  retryWarehouseExport: vi.fn(),
  writeWarehouseExportDay: vi.fn(),
}));
vi.mock('@/lib/actions/warehouse-export', () => actions);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { WarehouseExportCard } = await import('./warehouse-export-card');
const { IntegrationReportContext } = await import('./integration-status');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

const view = (over: Partial<WarehouseExportView> = {}): WarehouseExportView => ({
  organizationId: 'org1',
  externalId: 'ansvisor-org1',
  awsAccountId: '123456789012',
  gcsServiceAccount: 'ansvisor-exports@ansvisor.iam.gserviceaccount.com',
  bigqueryServiceAccount: 'ansvisor-exports@ansvisor.iam.gserviceaccount.com',
  brands: [
    { id: 'b1', name: 'Acme Outdoor', slug: 'acme-outdoor' },
    { id: 'b2', name: 'Acme Home', slug: 'acme-home' },
  ],
  connection: null,
  files: [],
  ...over,
});

const connection = {
  provider: 's3' as const,
  bucket: 'acme-analytics',
  prefix: 'ansvisor',
  region: 'eu-west-1',
  roleArn: 'arn:aws:iam::555000111222:role/ansvisor-export',
  project: null,
  dataset: null,
  format: 'ndjson' as const,
  brandIds: null,
  status: 'active' as const,
  lastError: null,
  failingSince: null,
  lastWrittenAt: `${today}T06:12:00Z`,
  startDay: yesterday,
};

let container: HTMLDivElement;
let root: Root;
const reports: Record<string, unknown> = {};

async function render() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <IntegrationReportContext.Provider
          value={{ report: (key, r) => (reports[key] = r), meta: () => {} }}
        >
          <WarehouseExportCard />
        </IntegrationReportContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockReset();
  for (const k of Object.keys(reports)) delete reports[k];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const text = () => container.textContent ?? '';
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(label));

describe('WarehouseExportCard', () => {
  it('is locked with Contact sales on a plan without it', async () => {
    actions.getWarehouseExport.mockResolvedValue({
      ok: false,
      failure: 'locked',
      requiredPlan: 'enterprise',
    });
    await render();
    expect(text()).toContain('Daily exports to your warehouse come with the Enterprise plan');
    const sales = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Contact sales',
    );
    expect(sales?.getAttribute('href')).toBe(CONTACT_SALES_URL);
    expect(text()).toContain("What's in each day's files");
    expect(reports['warehouse-export']).toMatchObject({
      state: 'locked',
      label: 'Enterprise plan',
    });
  });

  it('offers to connect a bucket when nothing is connected', async () => {
    actions.getWarehouseExport.mockResolvedValue({ ok: true, view: view() });
    await render();
    expect(text()).toContain('Your AI visibility data in your own warehouse, every morning');
    expect(button('Connect')).toBeTruthy();
    expect(reports['warehouse-export']).toMatchObject({ state: 'not_connected' });
  });

  it('shows the last file, where it goes and the files', async () => {
    actions.getWarehouseExport.mockResolvedValue({
      ok: true,
      view: view({
        connection,
        files: [
          {
            brandId: 'b1',
            day: today,
            status: 'written',
            rowCount: 4812,
            byteSize: 2_200_000,
            error: null,
            writtenAt: `${today}T06:12:00Z`,
          },
          {
            brandId: 'b2',
            day: yesterday,
            status: 'empty',
            rowCount: 0,
            byteSize: 0,
            error: null,
            writtenAt: `${today}T06:12:00Z`,
          },
        ],
      }),
    });
    await render();
    const t = text();
    expect(t).toContain('Today, 06:12');
    expect(t).toContain('1 brand · 4,812 answers · 2.1 MB');
    expect(t).toContain('s3://acme-analytics/ansvisor/');
    expect(t).toContain(connection.roleArn);
    expect(t).toContain('All 2 brands');
    expect(t).toContain('No tracking');
    expect(button('Send test file')).toBeTruthy();
    expect(button('Write a past day…')).toBeTruthy();
    expect(reports['warehouse-export']).toMatchObject({
      state: 'connected',
      meta: 's3://acme-analytics/ansvisor/ · Today, 06:12 AM',
    });
  });

  it('says why it fails, what to check, and tries again', async () => {
    actions.getWarehouseExport.mockResolvedValue({
      ok: true,
      view: view({
        connection: { ...connection, status: 'failed', lastError: 'role_denied' },
        files: [
          {
            brandId: 'b1',
            day: today,
            status: 'failed',
            rowCount: 0,
            byteSize: 0,
            error: 'role_denied',
            writtenAt: null,
          },
        ],
      }),
    });
    actions.retryWarehouseExport.mockResolvedValue({ ok: true });
    await render();
    expect(text()).toContain("The last day couldn't be written");
    expect(text()).toContain('AWS refused');
    expect(text()).toContain('names account 123456789012');
    expect(reports['warehouse-export']).toMatchObject({ state: 'attention' });
    await act(async () => button('Try again now')!.click());
    expect(actions.retryWarehouseExport).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Trying again now');
  });

  it('on GCS, shows the workspace’s folder and asks for the IAM condition', async () => {
    actions.getWarehouseExport.mockResolvedValue({
      ok: true,
      view: view({
        connection: {
          ...connection,
          provider: 'gcs',
          region: null,
          roleArn: null,
          status: 'failed',
          lastError: 'bucket_not_verified',
        },
      }),
    });
    await render();
    expect(text()).toContain('gs://acme-analytics/ansvisor/ansvisor-org1/');
    expect(text()).toContain('outside your workspace');
    expect(text()).toContain('IAM condition still names your workspace');
  });

  it('gives the GCS IAM condition to copy and says when the bucket isn’t verified', async () => {
    actions.getWarehouseExport.mockResolvedValue({ ok: true, view: view() });
    actions.testWarehouseExport.mockResolvedValue({ ok: false, error: 'bucket_not_verified' });
    await render();
    await act(async () => button('Connect')!.click());
    const radio = document.body.querySelector<HTMLInputElement>(
      'input[name="warehouse-provider"][value="gcs"]',
    );
    await act(async () => radio!.click());
    const bucket = document.body.querySelector<HTMLInputElement>('#warehouse-bucket')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(bucket, 'acme-analytics');
      bucket.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const body = () => document.body.textContent ?? '';
    expect(body()).toContain('Add IAM condition');
    expect(body()).toContain(
      'resource.name.startsWith("projects/_/buckets/acme-analytics/objects/ansvisor-org1/")',
    );
    const send = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Send test file',
    );
    await act(async () => send!.click());
    expect(actions.testWarehouseExport).toHaveBeenCalledWith({
      provider: 'gcs',
      bucket: 'acme-analytics',
      prefix: '',
    });
    expect(body()).toContain('outside your workspace');
  });

  it('on BigQuery, shows the dataset, its tables, ownership and loads', async () => {
    actions.getWarehouseExport.mockResolvedValue({
      ok: true,
      view: view({
        connection: {
          ...connection,
          provider: 'bigquery',
          bucket: '',
          prefix: '',
          region: null,
          roleArn: null,
          project: 'acme-data',
          dataset: 'ansvisor',
        },
        files: [
          {
            brandId: 'b1',
            day: today,
            status: 'written',
            rowCount: 4812,
            byteSize: 2_200_000,
            error: null,
            writtenAt: `${today}T06:12:00Z`,
          },
        ],
      }),
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await render();
    const t = text();
    expect(t).toContain('Last load');
    expect(t).toContain('1 brand · 4,812 rows');
    expect(t).not.toContain('MB');
    expect(t).toContain('acme-data.ansvisor');
    expect(t).toContain('Partitioned by day, clustered by brand');
    expect(t).toContain('Verified');
    expect(t).toContain('Loads');
    expect(t).toContain('loaded 06:12');
    expect(t).toContain('Disconnecting stops new loads');
    expect(button('Check dataset')).toBeTruthy();
    const open = [...container.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Open in BigQuery'),
    );
    expect(open?.getAttribute('href')).toBe(
      'https://console.cloud.google.com/bigquery?project=acme-data&ws=!1m4!1m3!3m2!1sacme-data!2sansvisor',
    );
    const copy = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy a query for this day"]',
    );
    await act(async () => copy!.click());
    expect(writeText).toHaveBeenCalledWith(
      `SELECT * FROM \`acme-data.ansvisor.answers\` WHERE day = '${today}' AND brand_id = 'b1'`,
    );
    expect(reports['warehouse-export']).toMatchObject({
      state: 'connected',
      meta: 'acme-data.ansvisor · Today, 06:12 AM',
    });
  });

  it('on BigQuery, says when the dataset isn’t the workspace’s and what to check', async () => {
    actions.getWarehouseExport.mockResolvedValue({
      ok: true,
      view: view({
        connection: {
          ...connection,
          provider: 'bigquery',
          bucket: '',
          prefix: '',
          region: null,
          roleArn: null,
          project: 'acme-data',
          dataset: 'ansvisor',
          status: 'failed',
          lastError: 'dataset_not_verified',
        },
      }),
    });
    await render();
    expect(text()).toContain("The last day couldn't be loaded");
    expect(text()).toContain('Dataset not verified');
    expect(text()).toContain('still has BigQuery Data Editor on the dataset');
    expect(text()).toContain('label ansvisor_workspace');
    expect(text()).toContain('Not verified');
  });

  it('connects a BigQuery dataset: three steps, the label to copy, then Check dataset', async () => {
    actions.getWarehouseExport.mockResolvedValue({ ok: true, view: view() });
    actions.testWarehouseExport.mockResolvedValue({
      ok: true,
      url: 'https://console.cloud.google.com/bigquery?project=acme-data',
    });
    await render();
    await act(async () => button('Connect')!.click());
    const radio = document.body.querySelector<HTMLInputElement>(
      'input[name="warehouse-provider"][value="bigquery"]',
    );
    await act(async () => radio!.click());
    const type = async (id: string, value: string) => {
      const input = document.body.querySelector<HTMLInputElement>(id)!;
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await type('#warehouse-bq-project', 'acme-data');
    await type('#warehouse-bq-dataset', 'ansvisor');
    const body = () => document.body.textContent ?? '';
    expect(body()).toContain('Send your data to BigQuery');
    expect(body()).toContain('acme-data.ansvisor.answers');
    expect(body()).toContain('BigQuery Data Editor');
    expect(body()).toContain('bq update --set_label ansvisor_workspace:org1 acme-data:ansvisor');
    expect(document.body.querySelector('#warehouse-bucket')).toBeNull();
    expect(document.body.querySelector('input[name="warehouse-format"]')).toBeNull();
    const check = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Check dataset',
    );
    await act(async () => check!.click());
    expect(actions.testWarehouseExport).toHaveBeenCalledWith({
      provider: 'bigquery',
      bucket: '',
      prefix: '',
      project: 'acme-data',
      dataset: 'ansvisor',
    });
    expect(body()).toContain('Dataset ready');
    const start = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Start daily export',
    );
    expect(start?.disabled).toBe(false);
  });

  it('tells a non-Admin only Admins set it up', async () => {
    actions.getWarehouseExport.mockResolvedValue({ ok: false, failure: 'forbidden' });
    await render();
    expect(text()).toContain("Only your workspace's Admins");
  });
});
