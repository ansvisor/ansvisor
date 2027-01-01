import { Router } from 'express';
import promptRoutes from './prompts.js';
import trackingRoutes from './tracking.js';
import volumeRoutes from './volumes.js';
import contentRoutes from './content.js';
import contentPageRoutes from './content-pages.js';
import aiTextRoutes from './ai-text.js';
import contentDraftRoutes from './content-drafts.js';
import contentDraftQueueRoutes from './content-draft-queue.js';
import competitorRoutes from './competitors.js';
import topicRoutes from './topics.js';
import auditRoutes from './audits.js';
import reportRoutes from './reports.js';
import integrationRoutes from './integrations.js';
import mentionRoutes from './mentions.js';
import brandRoutes from './brands.js';
import accountRoutes from './account.js';
import actionCenterRoutes from './action-center.js';
import botRoutes from './bots.js';
import billingRoutes from './billing.js';
import brandFactRoutes from './brand-facts.js';
import businessHubRoutes from './business-hub.js';
import catalogRoutes from './catalog.js';
import shopifyFaqRoutes from './shopify-faq.js';
import contentFaqRoutes from './content-faqs.js';
import keywordImportRoutes from './keyword-imports.js';
import simulationRoutes from './simulations.js';
import simulationAgentRoutes from './simulation-agents.js';
import purchaseRequestRoutes from './purchase-requests.js';
import promptFillRoutes from './prompt-fills.js';
import cmsRoutes from './cms.js';
import cmsWordPressRoutes from './cms-wordpress.js';
import cmsFramerRoutes from './cms-framer.js';
import cmsWixRoutes from './cms-wix.js';
import cmsGitHubRoutes from './cms-github.js';
import cmsGhostRoutes from './cms-ghost.js';
import cmsContentfulRoutes from './cms-contentful.js';
import cmsStrapiRoutes from './cms-strapi.js';
import cmsDirectusRoutes from './cms-directus.js';
import cmsPayloadCmsRoutes from './cms-payload-cms.js';
import cmsSanityRoutes from './cms-sanity.js';
import cmsIndexNowRoutes from './cms-indexnow.js';
import cmsBingWebmasterRoutes from './cms-bing-webmaster.js';
import hubspotRoutes from './hubspot.js';
import demoRoutes from './demo.js';
import chatOutboundRoutes from './chat-outbound.js';
import slackRoutes from './slack.js';
import adsRoutes from './ads.js';
import adsAccountsRoutes from './ads-accounts.js';
import adsEarlyAccessRoutes from './ads-early-access.js';

const router = Router();

router.use('/prompts', promptRoutes);
router.use('/tracking', trackingRoutes);
router.use('/volumes', volumeRoutes);
router.use('/content', contentRoutes);
router.use('/content-pages', contentPageRoutes);
router.use('/ai-text', aiTextRoutes);
router.use('/content-drafts/queue', contentDraftQueueRoutes);
router.use('/content-drafts', contentDraftRoutes);
router.use('/competitors', competitorRoutes);
router.use('/topics', topicRoutes);
router.use('/audits', auditRoutes);
router.use('/reports', reportRoutes);
router.use('/integrations', integrationRoutes);
router.use('/mentions', mentionRoutes);
router.use('/brands', brandRoutes);
router.use('/account', accountRoutes);
router.use('/action-center', actionCenterRoutes);
router.use('/bots', botRoutes);
router.use('/billing', billingRoutes);
router.use('/brand-facts', brandFactRoutes);
// ChatGPT Business Hub numbers: not found unless the server's BUSINESS_HUB_ENABLED is on.
router.use('/business-hub', businessHubRoutes);
router.use('/content-faqs', contentFaqRoutes);
router.use('/catalog/shopify/faq', shopifyFaqRoutes);
router.use('/catalog', catalogRoutes);
router.use('/keyword-imports', keywordImportRoutes);
router.use('/prompt-fills', promptFillRoutes);
// Customer simulation, in development: not found unless SIMULATION_ENABLED is on.
router.use('/simulations', simulationRoutes);
// Its AI agents side: SIMULATION_AGENTS_ENABLED as well.
router.use('/simulation-agents', simulationAgentRoutes);
// A customer asks to buy more than the plan holds: Ansvisor's own cloud only.
router.use('/purchase-requests', purchaseRequestRoutes);
router.use('/cms', cmsRoutes);
router.use('/cms', cmsWordPressRoutes);
router.use('/cms', cmsFramerRoutes);
router.use('/cms', cmsWixRoutes);
router.use('/cms', cmsGitHubRoutes);
router.use('/cms', cmsGhostRoutes);
router.use('/cms', cmsContentfulRoutes);
router.use('/cms', cmsStrapiRoutes);
router.use('/cms', cmsDirectusRoutes);
router.use('/cms', cmsPayloadCmsRoutes);
router.use('/cms', cmsSanityRoutes);
router.use('/cms', cmsIndexNowRoutes);
router.use('/cms', cmsBingWebmasterRoutes);
router.use('/hubspot', hubspotRoutes);
router.use('/demo', demoRoutes);
router.use('/chat-outbound', chatOutboundRoutes);
router.use('/slack', slackRoutes);
// Ads (ADS-01), in development: not found unless the server's ADS_ENABLED is on.
// A brand's ad accounts (Ads Phase 1), hidden with Ads (ADS_ENABLED) like /ads.
router.use('/ads/accounts', adsAccountsRoutes);
// Contact us on the cloud's Ads page, only while Ads is off: before /ads, which is then not found.
router.use('/ads/early-access', adsEarlyAccessRoutes);
router.use('/ads', adsRoutes);

router.get('/health', (req, res) => {
  res.json({ status: 'ok', user: req.user?.id });
});

export default router;
