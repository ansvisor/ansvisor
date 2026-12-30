import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * A new brand on a read-only workspace (plan not active), also when the page
 * is opened directly: the first step's Continue, which creates the brand,
 * opens the upgrade dialog and creates nothing. On an active plan it creates
 * the brand.
 */

const brandActions = vi.hoisted(() => ({
  createBrand: vi.fn(),
  markBrandAsEcommerce: vi.fn(),
  updateBrand: vi.fn(),
}));
vi.mock('@/lib/actions/brand', () => brandActions);
// Pitch projects (00677): none offered unless a test says so.
const pitchRoom = vi.hoisted(() => ({ get: vi.fn(async () => null as unknown) }));
vi.mock('@/lib/actions/pitch-projects', () => ({ getPitchRoom: pitchRoom.get }));
// The page's address: ?pitch=1 is New pitch project.
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => search.params }));
vi.mock('@/lib/actions/brand-domain', () => ({ syncDomains: vi.fn() }));
vi.mock('@/lib/actions/topic', () => ({ createTopics: vi.fn() }));
const promptActions = vi.hoisted(() => ({ getPromptCapacity: vi.fn(), savePromptSet: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => promptActions);
vi.mock('@/lib/actions/competitor', () => ({ addCompetitor: vi.fn() }));
const setupCopy = vi.hoisted(() => ({ getBrandSetup: vi.fn(), applyBrandSetup: vi.fn() }));
vi.mock('@/lib/actions/brand-setup-copy', () => setupCopy);
const catalog = vi.hoisted(() => ({ addFeedSource: vi.fn(), syncCatalogSource: vi.fn() }));
vi.mock('@/lib/actions/catalog', () => ({ addFeedSource: catalog.addFeedSource }));
vi.mock('@/lib/catalog-client', () => ({ syncCatalogSource: catalog.syncCatalogSource }));
const tracking = vi.hoisted(() => ({ triggerTrackingCheck: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => tracking);
const triggerTrackingCheck = tracking.triggerTrackingCheck;
vi.mock('@/lib/actions/volumes', () => ({ bootstrapBrandVolumes: vi.fn() }));
const suggestTopics = vi.hoisted(() => vi.fn());
const detectSiteType = vi.hoisted(() => vi.fn());
const generatePromptsFromTopics = vi.hoisted(() => vi.fn());
const suggestCompetitors = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai-brand-setup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai-brand-setup')>()),
  readSiteLanguage: async () => null,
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
  brands: [] as { id: string; name: string; isDemo?: boolean }[],
  addBrand: vi.fn(),
  setActiveBrand: vi.fn(),
  updateBrand: vi.fn(),
}));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => store }));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { default: NewBrandPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  // The topics step reads the plan's room too, for its tips.
  promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 50, used: 0 });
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

/** Fills the first step, whose Continue creates the brand. */
async function reachCreate() {
  await type('brandName', 'Acme');
  await type('website', 'acme.com');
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

  it("asks an online store's prompts with its detected kind of site", async () => {
    detectSiteType.mockResolvedValue({ siteType: 'ecommerce', industry: null });
    suggestTopics.mockResolvedValue({ topics: ['Polo'] });
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Polo', prompts: ['best polo shirt brands'] }],
    });
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 50, used: 0 });
    await render(false);
    await reachCreate();
    await clickContinue();
    // Asked as the brand is made, before its home page is read: the research looks.
    expect(suggestTopics.mock.calls[0][0].siteType).toBeUndefined();
    await clickButton('Looks good');
    expect(generatePromptsFromTopics.mock.calls[0][0]).toMatchObject({ siteType: 'ecommerce' });
    // Mixed, as on sign-up: a third of each funnel stage (owner, 11 Dec 2026).
    expect(generatePromptsFromTopics.mock.calls[0][2]).toEqual({ stage: 'balanced' });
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

describe("the new brand page's market, on its first step", () => {
  async function fill(website: string) {
    await type('brandName', 'Acme');
    await type('website', website);
  }
  const tabs = () => [...container.querySelectorAll('[data-slot="setup-steps"] > li')];
  const currentTab = () => tabs().findIndex((li) => li.getAttribute('aria-current') === 'step');

  it('asks for it between the website and the description, one step of four', async () => {
    await render(false);
    const fields = [...container.querySelectorAll('label[for]')].map((l) => l.getAttribute('for'));
    expect(fields).toEqual(['brandName', 'website', 'region', 'language', 'description']);
    // The named steps, as on the first brand's setup.
    expect(tabs().map((li) => li.textContent)).toEqual([
      'Brand',
      'Topics',
      'Prompts',
      'Competitors',
    ]);
    // Continue waits for the name and the website.
    const cont = () =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Continue')!;
    expect(cont().disabled).toBe(true);
    await fill('acme.com');
    expect(cont().disabled).toBe(false);
  });

  it("starts on the region and language of the website's country ending", async () => {
    await render(false);
    await fill('www.lacoste.com.tr');
    expect(container.textContent).toContain('Türkiye');
    expect(container.textContent).toContain('Turkish (tr)');
    await clickContinue();
    expect(brandActions.createBrand).toHaveBeenCalledWith(
      expect.objectContaining({ region: 'TR', language: 'tr', state: undefined }),
    );
  });

  it('keeps the United States and English for a generic ending', async () => {
    await render(false);
    await fill('acme.com');
    expect(container.textContent).toContain('United States');
    expect(container.textContent).toContain('English (en)');
    // Under Language: the prompts' language, not the app's (owner, 12 Dec 2026).
    expect(container.textContent).toContain(
      'The language your customers ask AI in, not the language of your Ansvisor screens.',
    );
    await clickContinue();
    expect(brandActions.createBrand).toHaveBeenCalledWith(
      expect.objectContaining({ region: 'US', language: 'en' }),
    );
  });

  it('follows the website as it changes', async () => {
    await render(false);
    await fill('www.lacoste.com.tr');
    await type('website', 'acme.de');
    expect(container.textContent).toContain('Germany');
    expect(container.textContent).toContain('German (de)');
  });

  it('comes back to it from the topics, the tabs following', async () => {
    suggestTopics.mockResolvedValue({ topics: ['Coffee'] });
    await render(false);
    await fill('acme.com');
    await clickContinue();
    expect(container.textContent).toContain('Looks good');
    expect(currentTab()).toBe(1);
    await clickButton('Back');
    expect(container.querySelector('#region')).not.toBeNull();
    expect(currentTab()).toBe(0);
  });
});

describe("the new brand page's prompts step", () => {
  async function reachPrompts(capacity = { maxPrompts: 50, used: 0 }) {
    suggestTopics.mockResolvedValue({ topics: ['Coffee'] });
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [
        { topic: 'Coffee', prompts: ['best coffee beans', 'cheapest coffee grinder'] },
      ],
    });
    promptActions.getPromptCapacity.mockResolvedValue(capacity);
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

  it('clears and selects every prompt at once', async () => {
    await reachPrompts();
    await clickButton('Clear');
    expect(container.textContent).toContain('0 of 2 prompts ticked');
    expect([...boxes()].map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    await clickButton('Select all');
    expect(container.textContent).toContain('2 of 2 prompts ticked');
  });

  it("selects all within the plan's room", async () => {
    await reachPrompts({ maxPrompts: 10, used: 9 });
    expect(container.textContent).toContain('1 of 2 prompts ticked');
    expect(container.textContent).toContain('Select all ticks up to 1 prompt, the room left');
    await clickButton('Clear');
    await clickButton('Select all');
    expect(container.textContent).toContain('1 of 2 prompts ticked');
    expect(container.textContent).not.toContain('saved as waiting');
  });

  it("selects and clears one topic's prompts from its header", async () => {
    await reachPrompts();
    const byLabel = (label: string) =>
      container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    await act(async () => byLabel('Clear the prompts in Coffee').click());
    expect(container.textContent).toContain('0 of 2 prompts ticked');
    await act(async () => byLabel('Select all prompts in Coffee').click());
    expect(container.textContent).toContain('2 of 2 prompts ticked');
  });

  it('saves only the ticked prompts', async () => {
    await reachPrompts();
    await act(async () => boxes()[1].click());
    expect(container.textContent).toContain('1 of 2 prompts ticked');
    await clickContinue();
    const { prompts } = promptActions.savePromptSet.mock.calls[0][0];
    expect(prompts.map((p: { text: string }) => p.text)).toEqual(['best coffee beans']);
  });

  it('keeps the prompts on Back → Looks good with the same topics, writing none again (owner, 12 Dec 2026)', async () => {
    const { createTopics } = await import('@/lib/actions/topic');
    await reachPrompts();
    await act(async () => boxes()[1].click());
    await clickButton('Back');
    await clickButton('Looks good');
    expect(generatePromptsFromTopics).toHaveBeenCalledOnce();
    expect(createTopics).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('1 of 2 prompts ticked');
    expect([...boxes()].map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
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
    // The feed is a fifth named step, the current one.
    const tabs = [...container.querySelectorAll('[data-slot="setup-steps"] > li')];
    expect(tabs.map((li) => li.textContent)).toEqual([
      'Brand',
      'Topics',
      'Prompts',
      'Competitors',
      'Product feed',
    ]);
    expect(tabs[4].getAttribute('aria-current')).toBe('step');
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

/**
 * Finish lands on the new brand's Tracked Prompts: with the first run's job,
 * which /dashboard opens there whatever the workspace's other brands have,
 * and without one on the home, which reads the brand on screen.
 */
describe("the new brand page's landing", () => {
  async function finish() {
    suggestTopics.mockResolvedValue({ topics: ['Coffee'] });
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Coffee', prompts: ['best coffee beans'] }],
    });
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 50, used: 0 });
    promptActions.savePromptSet.mockResolvedValue({ promptSet: { id: 'ps1' } });
    suggestCompetitors.mockResolvedValue({ competitors: [], isEcommerce: false });
    await render(false);
    await reachCreate();
    await clickContinue();
    await clickButton('Looks good');
    await clickContinue();
    await clickButton('Skip & start tracking');
  }

  it('opens the dashboard with the first run’s job', async () => {
    triggerTrackingCheck.mockResolvedValue({ jobId: 'job-1' });
    await finish();
    expect(triggerTrackingCheck).toHaveBeenCalledWith('b1');
    expect(push).toHaveBeenCalledWith('/dashboard?jobId=job-1');
  });

  it('opens the dashboard without a job when the run didn’t start', async () => {
    triggerTrackingCheck.mockRejectedValue(new Error('queue down'));
    await finish();
    expect(push).toHaveBeenCalledWith('/dashboard');
  });
});

describe('the new brand page as a pitch project (00677)', () => {
  beforeEach(() => {
    search.params = new URLSearchParams('pitch=1');
    pitchRoom.get.mockReset().mockResolvedValue({
      limits: { atOnce: 3, perMonth: 10 },
      usage: { running: 2, startedThisMonth: 7 },
      refusal: null,
    });
  });
  afterEach(() => {
    search.params = new URLSearchParams();
  });

  it('says what a pitch is and what is left, and creates it as one', async () => {
    await render(false);
    expect(container.querySelector('h1')?.textContent).toBe('New pitch project');
    expect(container.querySelector('[data-slot="pitch-info"]')?.textContent).toContain(
      "Runs for 7 days and doesn't use your plan's brands or prompts.",
    );
    expect(container.querySelector('[data-slot="pitch-room"]')?.textContent).toBe(
      '2 of 3 pitch projects running · 7 of 10 started this month',
    );
    await reachCreate();
    await clickContinue();
    expect(brandActions.createBrand).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Acme', pitch: true }),
    );
  });

  it('says a website pitched in the last 90 days under the field, and keeps Continue off', async () => {
    brandActions.createBrand.mockResolvedValueOnce({
      error: 'refused',
      code: 'pitch_refused',
      reason: 'pitched_recently',
    });
    await render(false);
    await reachCreate();
    await clickContinue();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'acme.com had a pitch project in the last 90 days. Convert that one, or add it as a brand.',
    );
    const next = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Continue',
    );
    expect(next?.disabled).toBe(true);
  });

  it('keeps Continue off when all pitches are running', async () => {
    pitchRoom.get.mockResolvedValue({
      limits: { atOnce: 3, perMonth: 10 },
      usage: { running: 3, startedThisMonth: 7 },
      refusal: 'running_full',
    });
    await render(false);
    await reachCreate();
    const next = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Continue',
    );
    expect(next?.disabled).toBe(true);
  });
});

describe("another brand's setup (#4239)", () => {
  const setup = {
    brandId: 'old',
    name: 'Globex',
    aliases: [],
    domain: 'globex.com',
    region: 'US',
    language: 'en',
    topics: ['Globex shoes', 'Bags'],
    competitors: [
      { name: 'Acme', domain: 'acme.com' },
      { name: 'Initech', domain: 'initech.com' },
    ],
    prompts: [
      ['are Globex shoes good', 'Globex shoes'],
      ['best running shoes', 'Globex shoes'],
      ['best leather bags', 'Bags'],
    ].map(([text, topic]) => ({
      text,
      topic,
      stage: null,
      tags: [],
      platforms: ['chatgpt-web'],
      models: [],
      regions: ['US', 'DE'],
    })),
    promptTotal: 3,
    platforms: ['chatgpt-web'],
    models: [],
    regions: ['US', 'DE'],
    rules: 2,
    alerts: true,
    columns: false,
  };
  const box = () => container.querySelector('[data-slot="setup-copy"]');
  const text = () => container.textContent;

  beforeEach(() => {
    store.brands = [
      { id: 'old', name: 'Globex' },
      { id: 'demo', name: 'Demo brand', isDemo: true },
    ];
    setupCopy.getBrandSetup.mockResolvedValue(setup);
    setupCopy.applyBrandSetup.mockResolvedValue({ failed: [] });
    suggestCompetitors.mockResolvedValue({ competitors: [], isEcommerce: false });
    promptActions.savePromptSet.mockResolvedValue({ promptSet: {} });
    tracking.triggerTrackingCheck.mockResolvedValue({ jobId: 'job' });
  });
  afterEach(() => {
    store.brands = [];
    search.params = new URLSearchParams();
  });

  /** Picks Globex in the box, and ticks Prompts too when asked. */
  async function pickGlobex({ prompts = false } = {}) {
    await act(async () =>
      box()!
        .querySelector('button[role="combobox"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual(['Start from scratch', 'Globex']);
    await act(async () => (options[1] as HTMLElement).click());
    if (prompts) {
      const ticks = [...box()!.querySelectorAll<HTMLElement>('[role="checkbox"]')];
      expect(ticks.map((tick) => tick.getAttribute('aria-checked'))).toEqual([
        'true',
        'true',
        'true',
        'true',
        'true',
        'false',
        'false',
      ]);
      await act(async () => ticks.at(-1)!.click());
    }
  }

  it('is offered only with another brand to copy from', async () => {
    store.brands = [{ id: 'demo', name: 'Demo brand', isDemo: true }];
    await render(false);
    expect(box()).toBeNull();
  });

  it("fills the steps with the new brand's name, to look over before anything is saved", async () => {
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 5, used: 0 });
    await render(false);
    await pickGlobex({ prompts: true });
    await reachCreate();
    await clickContinue();

    // Its topics, with what the changed one was; no topic is suggested.
    expect(suggestTopics).not.toHaveBeenCalled();
    expect(text()).toContain('Acme shoesWas: Globex shoes');
    await clickButton('Looks good');

    // Two countries a prompt: five places take two of the three.
    expect(generatePromptsFromTopics).not.toHaveBeenCalled();
    expect(text()).toContain('Your plan has room for 2 of these 3 prompts');
    expect(text()).toContain('are Acme shoes good');
    await clickContinue();
    const { prompts } = promptActions.savePromptSet.mock.calls[0][0];
    expect(prompts).toEqual([
      expect.objectContaining({
        text: 'are Acme shoes good',
        category: 'Acme shoes',
        platforms: ['chatgpt-web'],
        regions: ['US', 'DE'],
      }),
      expect.objectContaining({ text: 'best leather bags', category: 'Bags' }),
    ]);

    // The new brand isn't its own competitor; the rest is written at the end.
    expect(text()).toContain("Acme is left out, as it's this brand.");
    expect(text()).toContain('Initech');
    expect(setupCopy.applyBrandSetup).not.toHaveBeenCalled();
    setupCopy.applyBrandSetup.mockResolvedValue({ failed: ['alerts'] });
    await clickButton('Start tracking with 1 competitor');
    expect(setupCopy.applyBrandSetup).toHaveBeenCalledExactlyOnceWith({
      sourceId: 'old',
      brandId: 'b1',
      rules: true,
      alerts: true,
      columns: false,
    });
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('Alerts'));
    expect(push).toHaveBeenCalled();
  });

  it('puts a pitch project’s copied prompts in its own country only (00677)', async () => {
    search.params = new URLSearchParams('pitch=1');
    pitchRoom.get.mockReset().mockResolvedValue(null);
    promptActions.getPromptCapacity.mockResolvedValue({ maxPrompts: 2, used: 0 });
    setupCopy.getBrandSetup.mockResolvedValue({
      ...setup,
      prompts: setup.prompts.map((prompt, i) =>
        i === 0 ? { ...prompt, regions: ['DE'] } : prompt,
      ),
    });
    await render(false);
    await pickGlobex({ prompts: true });
    await reachCreate();
    await clickContinue();
    await clickButton('Looks good');
    // One place a prompt: two places take two.
    expect(text()).toContain('Your plan has room for 2 of these 3 prompts');
    await clickContinue();
    const { prompts } = promptActions.savePromptSet.mock.calls[0][0];
    expect(prompts.map((p: { regions: string[] }) => p.regions)).toEqual([['US'], ['US']]);
  });

  it('writes prompts for the copied topics when prompts are not copied', async () => {
    generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Bags', prompts: ['which bag lasts longest'] }],
    });
    await render(false);
    await pickGlobex();
    await reachCreate();
    await clickContinue();
    await clickButton('Looks good');
    expect(generatePromptsFromTopics.mock.calls[0][1]).toEqual(['Acme shoes', 'Bags']);
  });

  it('says so when the setup cannot be read, and goes on from scratch', async () => {
    setupCopy.getBrandSetup.mockResolvedValue(null);
    await render(false);
    await pickGlobex();
    expect(box()!.querySelector('[role="alert"]')).not.toBeNull();
    await reachCreate();
    await clickContinue();
    expect(suggestTopics).toHaveBeenCalled();
  });
});
