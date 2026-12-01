import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * A new brand on a read-only workspace (plan not active), also when the page
 * is opened directly: the second step's Continue, which creates the brand,
 * opens the upgrade dialog and creates nothing. On an active plan it creates
 * the brand.
 */

const brandActions = vi.hoisted(() => ({
  createBrand: vi.fn(),
  markBrandAsEcommerce: vi.fn(),
  updateBrand: vi.fn(),
}));
vi.mock('@/lib/actions/brand', () => brandActions);
vi.mock('@/lib/actions/brand-domain', () => ({ syncDomains: vi.fn() }));
vi.mock('@/lib/actions/topic', () => ({ createTopics: vi.fn() }));
const promptActions = vi.hoisted(() => ({ getPromptCapacity: vi.fn(), savePromptSet: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => promptActions);
vi.mock('@/lib/actions/competitor', () => ({ addCompetitor: vi.fn() }));
const catalog = vi.hoisted(() => ({ addFeedSource: vi.fn(), syncCatalogSource: vi.fn() }));
vi.mock('@/lib/actions/catalog', () => ({ addFeedSource: catalog.addFeedSource }));
vi.mock('@/lib/catalog-client', () => ({ syncCatalogSource: catalog.syncCatalogSource }));
const tracking = vi.hoisted(() => ({ triggerTrackingCheck: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => tracking);
vi.mock('@/lib/actions/volumes', () => ({ bootstrapBrandVolumes: vi.fn() }));
const suggestTopics = vi.hoisted(() => vi.fn());
const detectSiteType = vi.hoisted(() => vi.fn());
const generatePromptsFromTopics = vi.hoisted(() => vi.fn());
const suggestCompetitors = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai-brand-setup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai-brand-setup')>()),
  suggestTopics,
  detectSiteType,
  generatePromptsFromTopics,
  suggestCompetitors,
}));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
// The org's row: no plan read here, the user and their organization only.
const single = async () => ({ data: { organization_id: 'org-1' } });
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
  }),
}));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ allowedModelIds: null }),
}));
const store = vi.hoisted(() => ({
  addBrand: vi.fn(),
  setActiveBrand: vi.fn(),
  updateBrand: vi.fn(),
}));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => store }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { default: NewBrandPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  brandActions.createBrand.mockResolvedValue({
    brand: { id: 'b1', name: 'Acme', domains: [{ domain: 'acme.com', isPrimary: true }] },
  });
  suggestTopics.mockResolvedValue({ topics: [] });
  detectSiteType.mockResolvedValue({ siteType: null, industry: null });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(isLocked: boolean) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <NewBrandPage />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

async function type(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const clickButton = (label: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label)!.click(),
  );
const clickContinue = () => clickButton('Continue');

/** Fills the first step and goes on to the second, which creates the brand. */
async function reachCreate() {
  await type('brandName', 'Acme');
  await type('website', 'acme.com');
  await clickContinue();
}

describe('the new brand page', () => {
  it('creates no brand on a read-only workspace: Continue opens the upgrade dialog', async () => {
    await render(true);
    await reachCreate();
    await clickContinue();
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Adding brands needs a plan');
    expect(brandActions.createBrand).not.toHaveBeenCalled();
    expect(suggestTopics).not.toHaveBeenCalled();
    expect(detectSiteType).not.toHaveBeenCalled();
  });

  it('creates the brand on an active plan', async () => {
    await render(false);
    await reachCreate();
    await clickContinue();
    expect(brandActions.createBrand).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', name: 'Acme' }),
    );
    expect(openUpgrade).not.toHaveBeenCalled();
    // Its kind of site is read from its home page (Step 0), in the background.
    expect(detectSiteType).toHaveBeenCalledExactlyOnceWith('b1');
  });

  it('takes the detected site type into the brand', async () => {
    detectSiteType.mockResolvedValue({ siteType: 'ecommerce', industry: 'E-commerce & Retail' });
    await render(false);
    await reachCreate();
    await clickContinue();
    expect(store.updateBrand).toHaveBeenCalledWith('b1', {
      siteType: 'ecommerce',
      siteTypeSource: 'auto',
      industry: 'E-commerce & Retail',
    });
  });

  it('goes on to the topics when the detection fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    detectSiteType.mockRejectedValue(new Error('down'));
    await render(false);
    await reachCreate();
    await clickContinue();
    expect(suggestTopics).toHaveBeenCalled();
    expect(store.updateBrand).not.toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ siteType: expect.anything() }),
    );
  });
});

describe("the new brand page's prompts step", () => {
  async function reachPrompts() {
    suggestTopics.mockResolvedValue({ topics: ['Coffee'] });
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [
        { topic: 'Coffee', prompts: ['best coffee beans', 'cheapest coffee grinder'] },
      ],
    });
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 50, used: 0 });
    promptActions.savePromptSet.mockResolvedValue({ promptSet: { id: 'ps1' } });
    suggestCompetitors.mockResolvedValue({ competitors: [], isEcommerce: false });
    await render(false);
    await reachCreate();
    await clickContinue();
    await clickButton('Looks good');
  }
  const boxes = () => container.querySelectorAll<HTMLButtonElement>('[role="checkbox"]');

  it('offers the prompts as a checklist, all ticked within the plan', async () => {
    await reachPrompts();
    expect(container.textContent).toContain('2 of 2 prompts ticked');
    expect([...boxes()].map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true']);
  });

  it('saves only the ticked prompts', async () => {
    await reachPrompts();
    await act(async () => boxes()[1].click());
    expect(container.textContent).toContain('1 of 2 prompts ticked');
    await clickContinue();
    const { prompts } = promptActions.savePromptSet.mock.calls[0][0];
    expect(prompts.map((p: { text: string }) => p.text)).toEqual(['best coffee beans']);
  });

  it('cannot continue with nothing ticked', async () => {
    await reachPrompts();
    await act(async () => boxes()[0].click());
    await act(async () => boxes()[1].click());
    const next = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Continue',
    );
    expect(next!.disabled).toBe(true);
  });
});

describe("the new brand page's brand_add flow", () => {
  const flows = () =>
    analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));

  it('starts as the page opens and completes at Finish, never sending the brand', async () => {
    suggestTopics.mockResolvedValue({ topics: ['Coffee'] });
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Coffee', prompts: ['best coffee beans'] }],
    });
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 50, used: 0 });
    promptActions.savePromptSet.mockResolvedValue({ promptSet: { id: 'ps1' } });
    suggestCompetitors.mockResolvedValue({ competitors: [], isEcommerce: false });
    await render(false);
    expect(flows()).toEqual([['flow_started', { flow: 'brand_add' }]]);
    await reachCreate();
    await clickContinue();
    await clickButton('Looks good');
    await clickContinue();
    await clickButton('Skip & start tracking');
    expect(flows()).toEqual([
      ['flow_started', { flow: 'brand_add' }],
      ['flow_completed', { flow: 'brand_add' }],
    ]);
    expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(/Acme|acme\.com|coffee/i);
  });

  it('fails with the plan limit’s code when the brand isn’t created', async () => {
    brandActions.createBrand.mockResolvedValue({
      error: 'Your plan allows 1 brand.',
      code: 'plan_limit',
    });
    await render(false);
    await reachCreate();
    await clickContinue();
    expect(flows()).toEqual([
      ['flow_started', { flow: 'brand_add' }],
      ['flow_failed', { flow: 'brand_add', error_code: 'plan_limit' }],
    ]);
  });

  it('fails with no code when saving the brand broke', async () => {
    brandActions.createBrand.mockRejectedValue(new Error('Server error: 500'));
    await render(false);
    await reachCreate();
    await clickContinue();
    expect(flows()).toEqual([
      ['flow_started', { flow: 'brand_add' }],
      ['flow_failed', { flow: 'brand_add', error_code: null }],
    ]);
  });
});

describe("an online store's product feed step", () => {
  async function reachCompetitors(isEcommerce: boolean) {
    suggestTopics.mockResolvedValue({ topics: ['Polo'] });
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Polo', prompts: ['best polo shirt brands'] }],
    });
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 50, used: 0 });
    promptActions.savePromptSet.mockResolvedValue({ promptSet: { id: 'ps1' } });
    suggestCompetitors.mockResolvedValue({ competitors: [], isEcommerce });
    brandActions.markBrandAsEcommerce.mockResolvedValue({ industry: null, siteType: 'ecommerce' });
    catalog.addFeedSource.mockResolvedValue({ ok: true, id: 'src1' });
    catalog.syncCatalogSource.mockResolvedValue({ ok: true, status: 'ok' });
    tracking.triggerTrackingCheck.mockResolvedValue({ jobId: 'j1' });
    await render(false);
    await reachCreate();
    await clickContinue();
    await clickButton('Looks good');
    await clickContinue();
  }
  const feedUrl = 'https://www.lacoste.com.tr/feed.xml';

  it('is not offered to a site that is not a store', async () => {
    await reachCompetitors(false);
    await clickButton('Skip & start tracking');
    expect(container.textContent).not.toContain('Your product feed');
    expect(tracking.triggerTrackingCheck).toHaveBeenCalledWith('b1');
  });

  it('comes after the competitors and adds the feed to the new brand', async () => {
    await reachCompetitors(true);
    await clickContinue();
    expect(container.textContent).toContain('Your product feed');
    expect(container.textContent).toContain(
      'Prices, stock and your products in AI shopping answers from day one.',
    );
    expect(tracking.triggerTrackingCheck).not.toHaveBeenCalled();
    await type('feedUrl', feedUrl);
    await clickButton('Add feed & start tracking');
    expect(catalog.addFeedSource).toHaveBeenCalledExactlyOnceWith('b1', feedUrl);
    // Read now, so its products are in the first run.
    expect(catalog.syncCatalogSource).toHaveBeenCalledExactlyOnceWith('src1');
    expect(tracking.triggerTrackingCheck).toHaveBeenCalledWith('b1');
  });

  it('can be skipped', async () => {
    await reachCompetitors(true);
    await clickContinue();
    await clickButton('Skip & start tracking');
    expect(catalog.addFeedSource).not.toHaveBeenCalled();
    expect(tracking.triggerTrackingCheck).toHaveBeenCalledWith('b1');
  });

  it('says why a feed is refused and stays on the step', async () => {
    await reachCompetitors(true);
    catalog.addFeedSource.mockResolvedValue({ ok: false, code: 'invalid' });
    await clickContinue();
    await type('feedUrl', 'ftp://www.lacoste.com.tr/feed.xml');
    await clickButton('Add feed & start tracking');
    expect(container.textContent).toContain(
      'Enter a feed address starting with http:// or https://.',
    );
    expect(catalog.syncCatalogSource).not.toHaveBeenCalled();
    expect(tracking.triggerTrackingCheck).not.toHaveBeenCalled();
  });
});
