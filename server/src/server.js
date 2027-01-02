import 'dotenv/config';
import express from 'express';
import { z } from 'zod';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import cron from 'node-cron';

import logger from './lib/logger.js';
import {
  createHttpMetricsMiddleware,
  createMetricsHandler,
  isMetricsEnabled,
  metricsHost,
  metricsPort,
  startInternalMetricsServer,
} from './lib/metrics.js';
import { requireCronSecret } from './middleware/cron-secret.js';
import { handleProcessErrors } from './lib/process-errors.js';
import { registerGracefulShutdown } from './lib/graceful-shutdown.js';
import { selfHostedCronMode, registerSelfHostedCron } from './lib/self-hosted-cron.js';
import { clearOldActivityAddresses, pruneWorkspaceActivity } from './lib/activity-log.js';
import { clearOldAnswerText } from './lib/answer-retention.js';
import Middleware from './middleware/index.js';
import { apiLimiter } from './middleware/rate-limiter.js';
import requestIdMiddleware from './middleware/request-id.js';
import {
  readFormBody,
  readJsonBody,
  readLargeApiBody,
  readLargeInternalBody,
  refuseLargeBody,
} from './middleware/body-limits.js';
import { requireActiveSubscription } from './middleware/subscription.js';
import { refuseCustomRoleWrites } from './middleware/custom-role.js';
import { requestScope } from './lib/request-scope.js';
import {
  DEMO_BRAND,
  isDemoBrand,
  isDemoBrandRow,
  refuseDemoBrandWrites,
} from './middleware/demo-brand.js';
import routes from './routes/index.js';
import trafficRoutes from './routes/traffic.js';
import publicReportCardRoutes from './routes/public-report-card.js';
import shopifyAdminRoutes from './routes/shopify-admin.js';
import botIngestRoutes from './routes/bot-ingest.js';
import anakinCallbackRoutes from './routes/anakin-callback.js';
import cloroCallbackRoutes from './routes/cloro-callback.js';
import internalTriggerTrackingRoutes from './routes/internal-trigger-tracking.js';
import internalNewPromptVolumesRoutes from './routes/internal-new-prompt-volumes.js';
import internalAgentReadinessRoutes from './routes/internal-agent-readiness.js';
import internalAccessOpenedRoutes from './routes/internal-access-opened.js';
import internalInviteEmailRoutes from './routes/internal-invite-email.js';
import internalTrialEmailRoutes from './routes/internal-trial-email.js';
import accountExportsRoutes from './routes/account-exports.js';
import answerExportsRoutes from './routes/answer-exports.js';
import internalChatBudgetRoutes from './routes/internal-chat-budget.js';
import internalChatNoticesRoutes from './routes/internal-chat-notices.js';
import internalChatSchedulesRoutes from './routes/internal-chat-schedules.js';
import internalChatPagesRoutes from './routes/internal-chat-pages.js';
import internalChatModelsRoutes from './routes/internal-chat-models.js';
import internalChatGoLiveRoutes from './routes/internal-chat-go-live.js';
import internalChatQualityRoutes from './routes/internal-chat-quality.js';
import internalActionCenterRoutes from './routes/internal-action-center.js';
import internalPromptDataSetRoutes from './routes/internal-prompt-data-sets.js';
import internalSentimentRepairRoutes from './routes/internal-sentiment-repair.js';
import internalTrackingHealthRoutes from './routes/internal-tracking-health.js';
import internalWarehouseExportsRoutes from './routes/internal-warehouse-exports.js';
import internalLogStreamsRoutes from './routes/internal-log-streams.js';
import internalSimulationsRoutes, {
  internalSimulationAgents,
} from './routes/internal-simulations.js';
import { pruneBotEvents } from './lib/bot-ingest.js';
import { pruneContentVersions } from './lib/content-history.js';
import { purgeTrash } from './lib/trash.js';
import { pruneLlmVerdicts } from './lib/audit/llm-verdicts.js';
import {
  createJob,
  cleanupStaleJobs,
  cleanupOldJobs,
  cleanupStalePendingTasks,
} from './lib/job-manager.js';
import { runTrackingJob, recoverWaitingJobs, trackingSlotCounts } from './lib/job-runner.js';
import { joinPersonRoom } from './lib/socket-rooms.js';
import { dailyRunEligible, listDailyTrackingBrands } from './lib/tracking-brands.js';
import { runLocalTracking, startLocalTracking } from './lib/local-tracking.js';
import {
  CATCH_UP_SCHEDULE,
  RETRY_SCHEDULE,
  catchUpEnabled,
  cleanupOldMisses,
  runCatchUpPass,
  runRetryPass,
} from './lib/tracking-catch-up.js';
import { runExtraRuns } from './lib/extra-runs.js';
import { trackingZoneOf } from './lib/tracking-schedule.js';
import { rebuildQueuedInsightsRollups, sweepInsightsRollups } from './lib/insights-rollups.js';
import { fillInsightsRollupsOnStart } from './lib/insights-backfill.js';
import { recountOldMentionsOnStart } from './lib/mention-recount-fill.js';
import { fillOpportunityImpactOnStart } from './lib/opportunity-impact-fill.js';
import { rebuildQueuedCitationRollups, REBUILD_QUEUE_SCHEDULE } from './lib/citations-rollups.js';
import { sweepActionValidation } from './lib/action-center/validate.js';
import { sweepImproveOutcomes } from './lib/action-center/improve-outcome.js';
import { sweepBrandFacts } from './lib/brand-facts-sweep.js';
import { sweepPromptVolumes } from './lib/volume-sweep.js';
import { sweepNewPromptVolumes } from './lib/new-prompt-volumes.js';
import { expireAccountExports, runAccountExports } from './lib/account-export-worker.js';
import { sweepLivePages } from './lib/faqs/live.js';
import { wakeFaqWorker } from './lib/faqs/worker.js';
import { wakeDraftQueue } from './lib/content-queue.js';
import { runWarehouseExports } from './lib/warehouse-export-worker.js';
import { purgeLogStreamDeliveries, runLogStreams } from './lib/log-stream-worker.js';
import { expireAnswerExports, runAnswerExports } from './lib/answer-export-worker.js';
import { purgeRemovedCatalogProducts } from './lib/catalog/purge.js';
import { sweepExpiredChatUploads } from './lib/chat-uploads-sweep.js';
import { sweepAiImageOptions } from './lib/ai-image-options-sweep.js';
import { sweepIdleDemoBrands } from './lib/demo/idle-sweep.js';
import { sweepPitchProjects } from './lib/pitch-sweep.js';
import { sweepCatalogSources, sweepRequestedSources } from './lib/catalog/sources.js';
import { sweepFlowDrops } from './lib/shopify/flow.js';
import { sweepShoppingCardMatches } from './lib/catalog/card-match.js';
import { sweepFramerPublished } from './lib/cms/framer-status.js';
import { sweepWebflowPublished } from './lib/cms/webflow-status.js';
import { sweepWordPressPublished } from './lib/cms/wordpress-status.js';
import { sweepGitHubPublished } from './lib/cms/github-status.js';
import { sweepGhostPublished } from './lib/cms/ghost-status.js';
import { sweepContentfulPublished } from './lib/cms/contentful-status.js';
import { sweepStrapiPublished } from './lib/cms/strapi-status.js';
import { sweepDirectusPublished } from './lib/cms/directus-status.js';
import { sweepPayloadCmsPublished } from './lib/cms/payload-cms-status.js';
import { sweepSanityPublished } from './lib/cms/sanity-status.js';
import { sweepWixPublished } from './lib/cms/wix-status.js';
import { sweepHubspotPublished } from './lib/cms/hubspot-status.js';
import { generateBriefForOpportunity } from './routes/content.js';
import webhookContentCallbackRoutes from './routes/webhook-content-callback.js';
import webhookContentDraftCallbackRoutes from './routes/webhook-content-draft-callback.js';
import slackInteractivityRoutes from './routes/slack-interactivity.js';
import shopifyRoutes from './routes/shopify.js';
import { sendImproveActionForKeyUser } from './routes/prompts.js';
import { liveAddress, publishDraftForKeyUser } from './lib/content-published.js';
import {
  readOpportunityInbox,
  recentAuditBody,
  startAutoAudits,
  startSiteAuditForBrand,
} from './routes/audits.js';
import { sweepAutoAudits } from './lib/audit/auto-audit-sweep.js';
import { PlanLimitError, getAiUsage, getSiteAuditQuotaStatus } from './lib/plan-guard.js';
import { recountBrandCitations } from './lib/citation-recount.js';
import { startShoppingCardRematch } from './lib/shopping-card-rematch.js';
import { isCloud } from './config/plans.js';
import { runGscFreshSync, runGscSync } from './lib/gsc-sync.js';
import { resumeSimulations } from './lib/simulation/resume.js';
import { scheduleDemandCollect, sweepPromptDemand } from './lib/prompt-demand.js';
import { runGaSync } from './lib/ga-sync.js';
import { runHubspotPipelineSync } from './lib/hubspot/pipeline-sync.js';
import { sendTrafficDigests } from './lib/traffic-digest/engine.js';
import {
  sendCriticalActionAlerts,
  sendCriticalActionSummaries,
} from './lib/notifications/critical-action.js';
import { endDueHandOvers } from './lib/hand-over-end.js';
import { sendDraftsReview } from './lib/notifications/drafts-review.js';
import { sendDueActions } from './lib/notifications/actions-digest.js';
import { sendWeeklySummaries } from './lib/notifications/weekly-summary.js';
import { sendMonthlySummaries } from './lib/notifications/monthly-summary-send.js';
import { sendAuditAlerts, sendAuditSummaries } from './lib/notifications/audits.js';
import { sendVisibilityThresholdAlerts } from './lib/notifications/visibility-threshold.js';
import { runChangeAlerts } from './lib/notifications/change-alerts-send.js';
import {
  sendRunAlerts,
  sendRunSummaries,
  sendUsageAlerts,
} from './lib/notifications/runs-usage.js';
import { sendLifecycleEmails } from './lib/lifecycle-emails/index.js';
import { runPageOpportunityDetection } from './lib/page-opportunities.js';
import { runPulseCatchUp } from './lib/pulse/engine.js';
import { runSignalCatchUp } from './lib/signals/pass.js';
import { integrationsConfig } from './routes/integrations.js';
import { sweepTaskExecution } from './lib/action-center/execution/run.js';
import { sweepCompetitorTimeline } from './lib/action-center/competitor-timeline.js';
import { sweepActionTasks } from './lib/action-center/task-writer/index.js';
import { sweepTaskChecks } from './lib/action-center/task-checks.js';
import { sendHealthReport } from './lib/health/report.js';
import { alertCreditRefusal, sendTrackingAlerts } from './lib/health/tracking-health.js';
import { onCreditRefusal, startProviderUsageFlush } from './lib/provider-usage.js';
import { checkPromptUsageCounters } from './lib/prompt-usage-counters.js';
import { refreshCloroCountries } from './lib/cloro-countries.js';
import { chatAgenticDeployed } from './lib/chat-flag.js';
import { startChatAgentTicks } from './lib/chat-agents.js';
import { startModelPriceSync } from './lib/model-prices.js';
import { startDailySuggestions } from './lib/chat-suggestions/job.js';
import { startImpactLedger } from './lib/impact-ledger/job.js';
import { startFollowUpChecks } from './lib/impact-ledger/follow-up.js';
import { startReportCardQueue } from './lib/report-card/queue.js';
import { readinessStore } from './lib/public-readiness/store.js';
import { startAdsSync } from './lib/ads/sync.js';
import { refuseOutsideIpAllowlist } from './middleware/ip-allowlist.js';
import { rememberClientAddress } from './lib/client-address.js';
import { adsSyncers } from './lib/ads/syncers.js';

// Before anything starts: a stray rejection is logged, not a crash.
handleProcessErrors();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// --- Body parsing (before all routes) ---
// /cloro/callback gets the raw body bytes: HMAC signature verification needs the
// payload exactly as sent, and express.json()'s parse/re-serialize would break it.
// Mounted first so the global JSON parser skips this path (body already consumed).
app.use('/cloro/callback', express.raw({ type: 'application/json', limit: '50mb' }));
// /anakin/callback likewise: Anakin signs the raw body (anakin-webhook-verify.js).
app.use('/anakin/callback', express.raw({ type: 'application/json', limit: '50mb' }));
// Slack's clicks (/webhooks/slack/interactivity) are signed over the raw form body too.
app.use('/webhooks/slack', express.raw({ type: () => true, limit: '256kb' }));
// Shopify's webhooks (#1266): signed over the raw body too (X-Shopify-Hmac-Sha256).
app.use('/shopify/webhooks', express.raw({ type: () => true, limit: '1mb' }));
// AI-bot requests from brands' Cloudflare / Vercel / Fastly (AT-010): authenticated by
// each connection's secret, server to server. Mounted before the JSON and form
// parsers: the route checks the secret first, then reads the Worker's JSON,
// the gzipped Logpush file or the Vercel drain's logs raw itself.
app.use('/', botIngestRoutes);

// --- Public traffic tracking (before helmet/cors — needs its own CORS for any origin) ---
// Mounted before the JSON and form parsers too: anyone can post to /track, so
// its own limiter runs first and its body is read only up to its own 64 KB,
// whatever its content type, never by the parsers below.
app.use('/', trafficRoutes);

// --- The free report card's form on www.ansvisor.com (routes/public-report-card.js) ---
// Public like /track: its own CORS (REPORT_CARD_ORIGINS), limiter and 16 KB
// body, before the dashboard's CORS and the parsers below.
app.use('/public/report-card', publicReportCardRoutes);

// --- The free agent readiness page's checks (routes/internal-agent-readiness.js, #3833) ---
// Asked by the web app with the internal secret; outside /api, whose
// per-address limit would count every visitor as the web app's own address.
app.use('/internal/agent-readiness', internalAgentReadinessRoutes);

// --- The Shopify app's admin extensions (routes/shopify-admin.js, #3812) ---
// Shopify's admin calls with its session token from its own origin: its own
// CORS, before the dashboard's, which would refuse that origin.
app.use('/shopify/admin', shopifyAdminRoutes);

// 2 MB for every route below, but the few named in middleware/body-limits.js
// with a larger limit: theirs is read once the caller is known (#4041).
app.use(readJsonBody);
app.use(readFormBody);

// --- Request logger (before everything to catch all requests) ---
app.use(requestIdMiddleware);
if (isMetricsEnabled()) {
  app.use(createHttpMetricsMiddleware());
}
app.use((req, res, next) => {
  req.log.debug(
    { method: req.method, path: req.path, origin: req.headers.origin, ip: req.ip },
    'incoming request',
  );
  next();
});

// --- CORS (for dashboard API only — after traffic routes) ---
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim());

logger.info({ allowedOrigins }, 'CORS configured');

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);

// --- Security ---
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);

// --- Rate limiting ---
app.use('/api', apiLimiter);

// --- The internal routes' large bodies (middleware/body-limits.js) ---
// For a caller with CRON_SECRET only, before the routes that read them.
app.use(readLargeInternalBody);

// --- Socket.IO ---
const io = new SocketIOServer(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

io.use((socket, next) => Middleware.checkRequestIsComingFromDomainForSocket(socket, next));
io.use((socket, next) => Middleware.decodeTokenForSocket(socket, next));

io.on('connection', (socket) => {
  logger.debug({ socketId: socket.id, userId: socket.user?.id }, 'socket connected');
  // Its person's room only: job events go to the people who may reach the
  // brand (lib/socket-rooms.js), never to every client.
  joinPersonRoom(socket);

  socket.on('disconnect', () => {
    logger.debug({ socketId: socket.id }, 'socket disconnected');
  });
});

// Make io accessible to routes
app.set('io', io);

// --- Daily tracking logic (shared by internal endpoint and self-hosted cron) ---

/** The brand's daily (scheduled, not on-demand) tracking job, created and started. */
async function queueDailyRun(brandId) {
  const job = await createJob({
    type: 'tracking',
    brandId,
    data: { brandId, immediate: false },
    maxAttempts: 3,
  });
  runTrackingJob(job.id, io);
}

/**
 * A run of a brand's prompts on more than one run a day whose run hour this
 * is (extra-runs.js). Not a full run: it stamps no tracking_runs row.
 */
async function queueExtraRun(brandId, promptIds) {
  const job = await createJob({
    type: 'tracking',
    brandId,
    data: { brandId, promptIds, immediate: false },
    maxAttempts: 3,
  });
  runTrackingJob(job.id, io);
}

/**
 * A same-day catch-up of a brand's empty cells (lib/tracking-catch-up.js):
 * a retry of failed jobs (`promptIds` their prompts), or the day's run once
 * more. Not a full run: it stamps no tracking_runs row.
 */
async function queueCatchUpRun(brandId, catchUp, promptIds) {
  const job = await createJob({
    type: 'tracking',
    brandId,
    data: { brandId, ...(promptIds ? { promptIds } : {}), catchUp, immediate: false },
    maxAttempts: 2,
  });
  runTrackingJob(job.id, io);
}

async function runDailyTracking() {
  const isCloudMode = isCloud();

  // Sweep orphaned Cloro pending tasks daily (runs in both cloud and
  // self-hosted, since both paths funnel through here).
  await cleanupStalePendingTasks();
  // And the empty answer cells kept past their days (00692).
  await cleanupOldMisses();

  // Read the countries each engine answers from (PROMPT-015e) before
  // tracking, so today's runs skip what an engine doesn't support and the
  // location picker offers what it does. A failed read keeps yesterday's.
  await refreshCloroCountries().catch((err) => {
    logger.error({ err }, '[cloro-countries] refresh crashed');
  });

  // Recover pulses whose fire-and-forget trigger died with the process
  // (OOM, deploy, crash) after the run had already stamped. Non-blocking —
  // today's runs and their own pulses are independent of this sweep.
  runPulseCatchUp().catch((err) => {
    logger.error({ err }, '[pulse] catch-up sweep crashed');
  });

  // The same recovery for signals and actions (#818). A pass that threw last
  // night — a statement timeout on a large brand, a deploy, an OOM — left no
  // row in signal_runs, and this re-runs it. Without it a lost night was lost
  // for good: the Action Center simply showed nothing new and said nothing
  // about why.
  runSignalCatchUp().catch((err) => {
    logger.error({ err }, '[signals] catch-up sweep crashed');
  });

  // Check the Tracked Prompts usage counters against the prompts themselves
  // and rebuild any that drifted (PROMPT-012). Non-blocking, like the above.
  checkPromptUsageCounters().catch((err) => {
    logger.error({ err }, '[prompt-usage] counter check crashed');
  });

  // Carry out the tasks the engine can carry out itself (#818 phase 7). Runs
  // after the catch-up above so tonight's actions exist before anything tries
  // to work on them. Bounded by a nightly ceiling; every attempt is recorded
  // in action_task_runs and, where the user needs to know, in the action's own
  // trail. Fire-and-forget like the rest — an unexecuted task is a step
  // somebody does by hand, not a reason to hold up tracking.
  sweepTaskExecution()
    .catch((err) => {
      logger.error({ err }, '[task-run] sweep crashed');
    })
    // Then a competitor's pages over time (learning C3): their first
    // citations, and the weekly re-read of those cited most, within what is
    // left of each brand's page reads after the tasks'.
    .then(() => sweepCompetitorTimeline())
    .catch((err) => {
      logger.error({ err }, '[competitor-timeline] sweep crashed');
    });

  // Write the tasks of recent actions whose writing a pass missed (AC-004):
  // the budget was spent, the model failed, or the process restarted.
  // Bounded per sweep; a no-op unless ACTION_TASKS_AI is on.
  //
  // Then check the open tasks checked `auto` on their pages (AC-010): a page
  // fetched again with the free reader, one at a time, bounded per night. A
  // task that passes is completed. Once the writer's sweep settles, as it
  // can delete a task a check just completed. Fire-and-forget like the rest.
  sweepActionTasks()
    .catch((err) => {
      logger.error({ err }, '[task-writer] daily sweep crashed');
    })
    .then(() => sweepTaskChecks())
    .catch((err) => {
      logger.error({ err }, '[task-checks] daily sweep crashed');
    });

  // Insights rollup backstop (00066). Re-refreshes the trailing days for
  // every brand, so days whose run never stamped (partial, crashed) and
  // out-of-run writes (a prompt analyzed right after being added) appear the
  // next morning. Fire-and-forget: idempotent against the per-run refresh
  // that today's runs will do when they stamp, and never blocks tracking.
  sweepInsightsRollups().catch((err) => {
    logger.error({ err }, '[insights-rollups] daily sweep crashed');
  });

  // Measure what closed actions actually moved (#818 phase 2). Runs after the
  // rollups above are refreshed, since it reads them — but fire-and-forget
  // like the rest: an unmeasured action is a gap in History, not a reason to
  // hold up tonight's tracking.
  sweepActionValidation().catch((err) => {
    logger.error({ err }, '[action-validation] daily sweep crashed');
  });

  // Today's 7-day positions for every Improve action still being tracked
  // (PROMPT-008): the Outcome card, the Positions panel and History read them.
  sweepImproveOutcomes().catch((err) => {
    logger.error({ err }, '[improve-outcome] daily sweep crashed');
  });

  // A brand's facts read again each week (CE-047): the brands whose site was
  // read over a week ago, a bounded number a night; a no-op before Quality's
  // phase 2. Fire-and-forget: an unread week is a stale fact the person can
  // read again by hand, not a reason to hold up tracking.
  sweepBrandFacts().catch((err) => {
    logger.error({ err }, '[brand-facts] weekly sweep crashed');
  });

  // Each tracked prompt's keyword analysis (2026-12-14): the prompts added
  // since last night get theirs, and a brand's Google volumes are read again
  // once they are half a year old, with no one pressing Analyze. Bounded per
  // night; fire-and-forget: a prompt without one shows "Not enough data"
  // until the next run, not a reason to hold up tracking.
  sweepPromptVolumes().catch((err) => {
    logger.error({ err }, '[volumes] nightly sweep crashed');
  });

  // Skip paused brands (the user's own stop) and demo brands (sample data).
  const { data: brands, error } = await listDailyTrackingBrands();

  if (error || !brands || brands.length === 0) {
    return { triggered: 0, total: 0 };
  }

  const orgPlanCache = {};
  let triggered = 0;

  for (const brand of brands) {
    // On the cloud a brand with a tracking time zone (00627) runs at about
    // 03:00 there, from the hourly scheduler (lib/local-tracking.js), not in
    // this batch. Self-hosted installs run every brand here, as before.
    if (isCloudMode && trackingZoneOf(brand)) continue;
    if (!(await dailyRunEligible(brand, orgPlanCache))) continue;

    await queueDailyRun(brand.id);
    triggered++;
  }

  logger.info({ triggered, total: brands.length }, 'daily tracking triggered');

  // Search Console sync (#644) — independent follow-up step; never blocks or
  // fails the tracking run. No-ops when Composio isn't configured.
  //
  // Each prompt's real demand (PROMPT-014) follows it, so tonight's queries
  // are the ones matched: Search Console every night, and the weekly Google
  // Trends, People Also Ask and YouTube tasks when DEMAND_SIGNALS is on, read
  // an hour later or the next night. It runs whether or not the sync did.
  runGscSync()
    .catch((err) => {
      logger.error({ err }, '[gsc-sync] daily run failed');
    })
    .then(() => sweepPromptDemand())
    .then(() => scheduleDemandCollect())
    .catch((err) => {
      logger.error({ err }, '[prompt-demand] daily sweep crashed');
    });

  // AI-bot rows past their retention (AT-010): 90 days, counters 400.
  pruneBotEvents().catch((err) => {
    logger.error({ err }, '[ai-bots] daily prune failed');
  });

  // Content Editor versions past their 90 days (CE-018).
  pruneContentVersions().catch((err) => {
    logger.error({ err }, '[content-history] daily prune failed');
  });

  // Trash past its 30 days (#4240).
  purgeTrash().catch((err) => {
    logger.error({ err }, '[trash] daily purge failed');
  });

  // Site Audit's kept AI verdicts no audit has read for 180 days (00430).
  pruneLlmVerdicts().catch((err) => {
    logger.error({ err }, '[audit] daily AI verdicts prune failed');
  });

  // The workspace activity log's rows past their 18 months (00602).
  pruneWorkspaceActivity().catch((err) => {
    logger.error({ err }, '[activity-log] daily prune failed');
  });

  // Its IP addresses past their 90 days (00842); the rows stay.
  clearOldActivityAddresses().catch((err) => {
    logger.error({ err }, '[activity-log] daily address clearing failed');
  });

  // AI answers' full text past its 13 months (00641), on Cloud only: the
  // rows, scores and citations stay.
  if (isCloud()) {
    clearOldAnswerText().catch((err) => {
      logger.error({ err }, '[answer-retention] daily run failed');
    });
  }

  // Chat's attachments past their 90 days (00409): each file, then its row.
  sweepExpiredChatUploads().catch((err) => {
    logger.error({ err }, '[chat-uploads] daily sweep failed');
  });

  // The Content Editor's AI image options nobody kept (W4-09): a day after
  // they were made, what is left in each organization's ai-options/ goes.
  sweepAiImageOptions().catch((err) => {
    logger.error({ err }, '[content-images] daily AI image options sweep failed');
  });

  // Demo brands nobody opened for two weeks (00380): their sample rows go,
  // the brand row stays, and the next visit builds them again.
  sweepIdleDemoBrands().catch((err) => {
    logger.error({ err }, '[demo] idle sweep failed');
  });

  // Catalog feed URLs (#1263): read again once a day, never blocking tracking.
  // Then the products removed from their source over 90 days ago are
  // deleted: after the sweep, so it isn't deleting while a sync brings one back.
  // Then the brands' AI shopping cards are matched to their catalogs as they
  // are now (product visibility, 00360).
  sweepCatalogSources()
    .catch((err) => {
      logger.error({ err }, '[catalog] daily sweep failed');
    })
    .then(() => purgeRemovedCatalogProducts())
    .catch((err) => {
      logger.error({ err }, '[catalog] daily purge failed');
    })
    .then(() => sweepShoppingCardMatches())
    .catch((err) => {
      logger.error(
        { err: { name: err?.name, message: err?.message } },
        '[card-match] daily sweep failed',
      );
    });

  // Pages sent to Webflow, published there since (#1331): read once a day.
  sweepWebflowPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[webflow-status] daily sweep failed');
  });
  // And to WordPress (00294), once a day too.
  sweepWordPressPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[wordpress-status] daily sweep failed');
  });
  // And to Framer (00295), once a day too.
  sweepFramerPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[framer-status] daily sweep failed');
  });
  // And to HubSpot's blog (#2140, 00522), once a day too.
  sweepHubspotPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[hubspot-status] daily sweep failed');
  });
  // And to Wix (00372), once a day too.
  sweepWixPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[wix-status] daily sweep failed');
  });
  // And to GitHub (00695): pull requests merged since, once a day too.
  sweepGitHubPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[github-status] daily sweep failed');
  });
  // And to Ghost (00698): draft posts published since, once a day too.
  sweepGhostPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[ghost-status] daily sweep failed');
  });

  // And to Contentful (00699): draft entries published since, once a day too.
  sweepContentfulPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[contentful-status] daily sweep failed');
  });

  // And to Strapi (00730): draft entries published since, once a day too.
  sweepStrapiPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[strapi-status] daily sweep failed');
  });

  // And to Directus (00736): draft items published since, once a day too.
  sweepDirectusPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[directus-status] daily sweep failed');
  });

  // And to Payload (00737): draft documents published since, once a day too.
  sweepPayloadCmsPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[payload-cms-status] daily sweep failed');
  });

  // And to Sanity (00738): draft documents published since, once a day too.
  sweepSanityPublished().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[sanity-status] daily sweep failed');
  });

  // The AI-sourced pipeline from HubSpot (#2140, 00520): each brand's
  // AI-sourced contacts and deals, read once a day. No-ops without HubSpot's
  // Composio auth config; never blocks or fails the tracking run.
  runHubspotPipelineSync().catch((err) => {
    logger.error({ err: { name: err?.name } }, '[hubspot] daily pipeline sync failed');
  });

  // Google Analytics sync (#704) — same contract as the Search Console sync
  // above: independent, never blocks or fails the tracking run, no-ops when
  // Composio or the Analytics auth config isn't set.
  //
  // Page opportunity detection (#719) is chained onto it rather than fired
  // alongside: it reads the tables the sync writes, so running the two
  // concurrently would score yesterday's window. A sync failure skips
  // detection instead of letting it publish findings from stale data.
  //
  // The auto-audit runs (SA-006) come after both, so a run audits the pages
  // this week's data ranks highest; they run whether or not the sync did.
  runGaSync()
    .then(() =>
      runPageOpportunityDetection().catch((err) => {
        logger.error({ err }, '[page-opportunities] daily run failed');
      }),
    )
    .catch((err) => {
      logger.error({ err }, '[ga-sync] daily run failed');
    })
    .finally(() => {
      // The AI Traffic weekly digest (AT-013): Mondays, after the sync, so
      // last Sunday's Analytics numbers are in. Cloud only, like the pulse.
      sendTrafficDigests().catch((err) => {
        logger.error({ err }, '[traffic-digest] weekly sweep crashed');
      });
      // The notification e-mails people chose (Settings › Notifications):
      // the day's Critical actions, and drafts waiting for review (Daily
      // summary). Each goes once (notification_sends, 00556).
      sendCriticalActionSummaries().catch((err) => {
        logger.error({ err }, '[notifications] critical summaries crashed');
      });
      sendDraftsReview().catch((err) => {
        logger.error({ err }, '[notifications] drafts review crashed');
      });
      // Actions due or late for their assignee (Daily summary).
      sendDueActions().catch((err) => {
        logger.error({ err }, '[notifications] due actions crashed');
      });
      // Mondays: each person's one weekly summary, every choice set to
      // Weekly for any of their brands.
      sendWeeklySummaries().catch((err) => {
        logger.error({ err }, '[notifications] weekly summaries crashed');
      });
      // The day's finished audits and dropped scores, for Daily summary.
      sendAuditSummaries().catch((err) => {
        logger.error({ err }, '[notifications] audit summaries crashed');
      });
      // The day's ended agent runs, for Daily summary.
      sendRunSummaries().catch((err) => {
        logger.error({ err }, '[notifications] run summaries crashed');
      });
      // Brands whose Visibility score fell below the line an Admin or a
      // Manager set (00607): one e-mail per fall, re-armed once it's back.
      sendVisibilityThresholdAlerts().catch((err) => {
        logger.error({ err }, '[notifications] Visibility score alerts crashed');
      });
      return sweepAutoAudits({
        readInbox: readOpportunityInbox,
        startAudits: startAutoAudits,
      }).catch((err) => {
        logger.error({ err }, '[auto-audit] daily sweep crashed');
      });
    });

  return { triggered, total: brands.length };
}

// --- Daily health report (CRON_SECRET auth, Vercel Cron) ---
// Answers at once and reports in the background: timing the page reads can
// take longer than a cron request may stay open.
app.post('/api/internal/health-report', requireCronSecret, (req, res) => {
  sendHealthReport().catch((err) => logger.error({ err }, '[health] daily report failed'));
  return res.status(202).json({ success: true });
});

// --- Internal cron endpoint (CRON_SECRET auth, used by Vercel Cron in cloud mode) ---
app.post('/api/internal/daily-tracking', requireCronSecret, async (req, res) => {
  try {
    const result = await runDailyTracking();
    return res.json({ success: true, ...result });
  } catch (err) {
    req.log.error({ err }, 'daily tracking error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal content-brief endpoint (CRON_SECRET auth, called by web MCP layer) ---
// The web layer's MCP route does the org-ownership check *before* hitting
// this endpoint — it can't reach here unless the authenticated `ans_` API
// key belongs to the same org as the opportunity. So this endpoint just
// trusts the secret and runs the LLM. Always passes force=true to bypass
// the cached-brief early-return (MCP callers want a fresh brief; for
// cached reads they should use get_content_opportunity instead). Never on
// a demo brand (00380): 402 demo_brand, as the API answers.
app.post('/api/internal/content/:id/brief', requireCronSecret, async (req, res) => {
  try {
    const { id } = req.params;
    if (await isDemoBrandRow('content_opportunities', id)) {
      return res.status(402).json(DEMO_BRAND);
    }
    // The server's default model, never one from the request (routes/content.js).
    const { force } = req.body || {};
    const result = await generateBriefForOpportunity(id, { force: Boolean(force) });
    return res.json({
      success: true,
      brief: result.brief,
      generated_at: result.generated_at,
      regenerated: result.regenerated,
    });
  } catch (err) {
    if (err.status === 404) {
      return res.status(404).json({ success: false, message: err.message });
    }
    // PlanLimitError (brief quota exhausted / inactive subscription) carries
    // a statusCode — surface it so the MCP layer can relay a clear message.
    if (err instanceof PlanLimitError) {
      return res
        .status(err.statusCode)
        .json({ success: false, error: 'quota_exceeded', message: err.message });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    req.log.error({ err }, 'internal content brief error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal site-audit endpoint (CRON_SECRET auth, called by web MCP layer) ---
// The web MCP layer verifies the caller's `ans_` API key org owns `brandId`
// before reaching here, so this endpoint just trusts the secret, resolves the
// brand's org, enforces the monthly Site Audit quota, and starts the detached
// audit job — returning the new `running` audit, or the page's audit already
// running (the MCP caller then polls get_site_audit for the result). A page
// audited in the last minutes answers 409 recently_audited unless `force`.
// Never on a demo brand (00380).
app.post('/api/internal/site-audits', requireCronSecret, async (req, res) => {
  try {
    const { brandId, url, force } = req.body || {};
    if (!brandId || !url) {
      return res.status(400).json({ success: false, message: 'brandId and url are required' });
    }
    if (await isDemoBrand(brandId)) return res.status(402).json(DEMO_BRAND);
    const started = await startSiteAuditForBrand(brandId, url, { force: force === true });
    if (started.recent) return res.status(409).json(recentAuditBody(started.recent));
    return res.status(202).json({
      success: true,
      audit: started.audit,
      alreadyRunning: started.alreadyRunning === true,
    });
  } catch (err) {
    // 404: no such brand; 400: not a page address.
    if (err.status === 404 || err.status === 400) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    // PlanLimitError (audit quota exhausted / inactive subscription) carries a
    // statusCode — surface it so the MCP layer can relay a clear message.
    if (err.statusCode) {
      return res
        .status(err.statusCode)
        .json({ success: false, error: 'quota_exceeded', message: err.message });
    }
    req.log.error({ err }, 'internal site audit error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal site-audit quota endpoint (CRON_SECRET auth, called by web MCP layer) ---
// Read-only: returns the org's monthly Site Audit allowance via the same
// getSiteAuditQuotaStatus the dashboard uses, so the MCP `get_site_audit_quota`
// tool shares one source of truth for plan limits + usage counting. The web
// MCP layer passes its authenticated org id.
app.get('/api/internal/site-audit-quota', requireCronSecret, async (req, res) => {
  try {
    // Express gives an array when a query param is repeated; take the first so
    // a single string always reaches getSiteAuditQuotaStatus.
    const raw = req.query.orgId;
    const orgId = Array.isArray(raw) ? raw[0] : raw;
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'orgId is required' });
    }
    // A read, as the dashboard's: a plan that ended reads as a limit of 0.
    const quota = await getSiteAuditQuotaStatus(orgId, { readOnly: true });
    return res.json({ success: true, quota });
  } catch (err) {
    if (err.statusCode) {
      return res
        .status(err.statusCode)
        .json({ success: false, error: 'quota_exceeded', message: err.message });
    }
    req.log.error({ err }, 'internal site audit quota error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal AI usage endpoint (CRON_SECRET auth, called by web MCP layer) ---
// Read-only: this period's AI usage for the org, as GET /api/billing/ai-usage
// answers a member (getAiUsage), so the MCP `get_ai_usage` tool reads the
// Billing meter's own numbers. The web MCP layer passes its authenticated org
// id. Without an active plan there is no allowance to meter: 402 plan_limit.
app.get('/api/internal/ai-usage', requireCronSecret, async (req, res) => {
  try {
    const raw = req.query.orgId;
    const orgId = z.guid().safeParse(Array.isArray(raw) ? raw[0] : raw);
    if (!orgId.success) {
      return res.status(400).json({ success: false, message: 'orgId must be a UUID' });
    }
    return res.json({ success: true, usage: await getAiUsage(orgId.data) });
  } catch (err) {
    if (err instanceof PlanLimitError) {
      return res
        .status(err.statusCode)
        .json({ success: false, error: 'plan_limit', message: err.message });
    }
    req.log.error({ err }, 'internal AI usage error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal integrations config (CRON_SECRET auth, called by web MCP layer) ---
// Which integrations this deployment has credentials for, as GET
// /api/integrations/config answers a member: the MCP tools have no member
// session to ask with (Product Visibility's readiness checks Merchant Center
// only where it is offered). Booleans only.
app.get('/api/internal/integrations-config', requireCronSecret, (req, res) => {
  return res.json({ success: true, config: integrationsConfig() });
});

// --- Internal Chat budget endpoints (CRON_SECRET auth, called by the web's Chat engine) ---
// Each model step of a Chat run is held on the workspace's AI budget before it
// starts, then charged at its real cost or let go (routes/internal-chat-budget.js).
// With the secret, the /api limiter above doesn't count them (rate-limiter.js).
app.use('/api/internal/chat/budget', internalChatBudgetRoutes);

// --- Internal Chat notices (CRON_SECRET auth, called by the web's Chat engine and sweep) ---
// The workspace's own AI key failed: each Admin's Inbox notice and e-mail, once
// per failure episode and one reminder (routes/internal-chat-notices.js, 00441).
app.use('/api/internal/chat/notices', internalChatNoticesRoutes);

// --- Internal Chat scheduled jobs (CRON_SECRET auth, called by the web's scheduled-job worker) ---
// A job's result by e-mail, and its "didn't run" and "paused" notes, to its creator and
// the workspace's people it names (routes/internal-chat-schedules.js, CHAT-12).
app.use('/api/internal/chat/schedules', internalChatSchedulesRoutes);

// --- Internal Chat page reads (CRON_SECRET auth, called by the web's Chat engine) ---
// fetch_page (CHAT-10 §B): a public page opened through safe-fetch's rules and
// read on the server; only what Chat reads of it goes back (routes/internal-chat-pages.js).
app.use('/api/internal/chat/pages', internalChatPagesRoutes);

// --- Internal Chat model menu (CRON_SECRET auth, called by the web's Chat) ---
// Each offered model's multiplier against Auto and whether the catalog still
// lists it, from the daily price sync; never a price (routes/internal-chat-models.js).
app.use('/api/internal/chat/models', internalChatModelsRoutes);

// --- Internal Chat go-live (CRON_SECRET auth, called by the web's Chat engine) ---
// An agent's going-live step on its own (AUTONOMOUS-GO-LIVE §5.4): every
// condition checked again here, then the page sent as the run's person
// (routes/internal-chat-go-live.js).
app.use('/api/internal/chat/go-live', internalChatGoLiveRoutes);

// --- Internal Chat page Quality (CRON_SECRET auth, called by the web's Chat engine) ---
// Content Quality's reads of a page Chat made or changed, for its version card
// and check_draft_rules, as the run's own steps (routes/internal-chat-quality.js).
app.use('/api/internal/chat/quality', internalChatQualityRoutes);

// --- Internal Action Center reads (CRON_SECRET auth, called by the web's agents) ---
// A person's Today ranking on a brand, ids and categories only, for the AEO
// Operator's plan, which runs with no session (routes/internal-action-center.js).
app.use('/api/internal/action-center', internalActionCenterRoutes);

// --- Internal sentiment repair (CRON_SECRET auth, called by the web's staff Sentiment page) ---
// Why the sentiment analysis fails on this server, and the repair of the
// answers it saved as neutral, as a job here (routes/internal-sentiment-repair.js).
app.use('/api/internal/sentiment-repair', internalSentimentRepairRoutes);

// Ansvisor staff's Prompt data sets page: a keyword list written into an
// industry's set, here in the background (routes/internal-prompt-data-sets.js).
app.use('/api/internal/prompt-data-sets', internalPromptDataSetRoutes);
// Staff's Tracking health page: runs, provider credits, database size
// (routes/internal-tracking-health.js).
app.use('/api/internal/tracking-health', internalTrackingHealthRoutes);
// Settings › Integrations › Data warehouse export: who customers give write
// access to, the test file and a pass now (routes/internal-warehouse-exports.js).
app.use('/api/internal/warehouse-exports', internalWarehouseExportsRoutes);
// Settings › Activity log › Stream to your SIEM: save, test event and a pass
// now (routes/internal-log-streams.js).
app.use('/api/internal/log-streams', internalLogStreamsRoutes);
// Customer simulation over MCP: its reads and its start, and its AI agents', as the key's member
// (routes/internal-simulations.js).
app.use('/api/internal/simulations', internalSimulationsRoutes);
app.use('/api/internal/simulation-agents', internalSimulationAgents);

// --- Internal Improve send endpoint (CRON_SECRET auth, called by web MCP layer) ---
// The web MCP layer verifies the caller's `ans_` API key org owns the prompt
// before reaching here and passes the key's user, so this endpoint trusts the
// secret, checks the user's plan includes prompt_improve and creates the
// Action Center action exactly as the Improve tab's "Send Actions" does.
// Never on a demo brand's prompt (00380).
app.post('/api/internal/prompts/:promptId/improve/action', requireCronSecret, async (req, res) => {
  try {
    const { userId, ...body } = req.body || {};
    if (!userId) {
      return res.status(400).json({ success: false, message: 'userId is required' });
    }
    if (await isDemoBrandRow('prompts', req.params.promptId)) {
      return res.status(402).json(DEMO_BRAND);
    }
    const result = await sendImproveActionForKeyUser({
      promptId: req.params.promptId,
      userId,
      body,
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    // PlanLimitError (plan without prompt_improve / inactive subscription)
    // carries a statusCode — surface it so the MCP layer can relay it.
    if (err.statusCode) {
      return res
        .status(err.statusCode)
        .json({ success: false, error: 'plan_limit', message: err.message });
    }
    if (err.status) {
      return res
        .status(err.status)
        .json({ success: false, message: err.message, details: err.details });
    }
    req.log.error({ err }, 'internal improve send error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal publish endpoint (CRON_SECRET auth, called by web MCP layer) ---
// A page marked Published at its live address for an MCP API key
// (`mark_content_draft_published`), as the editor's Mark published does
// (POST /api/content-drafts/:draftId/publish). The web MCP layer passes the
// key's organization and user; the draft must be that organization's. Never
// on a demo brand's draft (00380).
const internalPublishBody = z.object({
  url: z.string().max(8192),
  userId: z.guid(),
  orgId: z.guid(),
});

app.post('/api/internal/content-drafts/:draftId/publish', requireCronSecret, async (req, res) => {
  const draftId = z.guid().safeParse(req.params.draftId);
  const body = internalPublishBody.safeParse(req.body ?? {});
  if (!draftId.success || !body.success) {
    return res.status(400).json({ success: false, code: 'invalid', message: 'Invalid request' });
  }
  const url = liveAddress(body.data.url);
  if (!url) {
    return res.status(400).json({
      success: false,
      code: 'invalid_url',
      message: 'Give the http(s) address the page is live at, with no sign-in details.',
    });
  }
  try {
    if (await isDemoBrandRow('content_drafts', draftId.data)) {
      return res.status(402).json(DEMO_BRAND);
    }
    const result = await publishDraftForKeyUser({
      draftId: draftId.data,
      url,
      userId: body.data.userId,
      orgId: body.data.orgId,
    });
    if (!result) {
      return res
        .status(404)
        .json({ success: false, code: 'not_found', message: 'Draft not found' });
    }
    return res.json({ success: true, ...result });
  } catch (err) {
    req.log.error({ err: { name: err?.name } }, 'internal content draft publish error');
    return res
      .status(500)
      .json({ success: false, message: 'The page could not be marked published' });
  }
});

// --- Internal citation-recount endpoint (CRON_SECRET auth, called by the web
// layer whenever a brand's domain list changes) ---
// Recomputes prompt_results.citation_count for the brand against its current
// domain list so the stored tally never diverges from the Citations page's
// live classification. See lib/citation-recount.js.
app.post('/api/internal/recount-citations', requireCronSecret, async (req, res) => {
  const { brandId } = req.body || {};
  if (!brandId) {
    return res.status(400).json({ success: false, message: 'brandId is required' });
  }

  // A shopping card on the brand's shop is its own (00577): its cards are
  // matched again with the domains as they are now, in the background.
  startShoppingCardRematch(brandId);
  try {
    const result = await recountBrandCitations(brandId);
    return res.json({ success: true, ...result });
  } catch (err) {
    req.log.error({ err, brandId }, 'internal recount-citations error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

// --- Internal shopping-card rematch endpoint (CRON_SECRET auth, called by the
// web layer after a brand's settings are saved or its competitors change) ---
// Matches the brand's stored shopping cards again to the brand, a competitor
// or neither, in the background (lib/shopping-card-rematch.js, 00577): a card
// stored under an old name or before a competitor was added keeps its match
// otherwise. Answers 202 at once.
app.post('/api/internal/rematch-shopping-cards', requireCronSecret, (req, res) => {
  const { brandId } = req.body || {};
  if (typeof brandId !== 'string' || !/^[0-9a-f-]{36}$/i.test(brandId)) {
    return res.status(400).json({ success: false, message: 'brandId is required' });
  }
  const { started } = startShoppingCardRematch(brandId);
  return res.status(202).json({ success: true, started, queued: !started });
});

// --- Internal trigger-tracking endpoint (routes/internal-trigger-tracking.js) ---
// The first run after a payment, and the brand's volume analysis with it.
app.use('/api/internal/trigger-tracking', internalTriggerTrackingRoutes);

// --- Internal new-prompt-volumes endpoint (routes/internal-new-prompt-volumes.js) ---
// Prompts the web app saved: their keyword analysis (funnel stage, Demand)
// within minutes, not at the nightly sweep.
app.use('/api/internal/new-prompt-volumes', internalNewPromptVolumesRoutes);

// --- Internal invite-email endpoint (routes/internal-invite-email.js) ---
// An invited address that already has an account: Supabase sends it no
// invite mail, so the web app asks for ours.
app.use('/api/internal/invite-email', internalInviteEmailRoutes);

// --- Internal access-opened endpoint (routes/internal-access-opened.js) ---
// Staff opened the simulation for a workspace that asked: tell who asked.
app.use('/api/internal/access-opened', internalAccessOpenedRoutes);

// --- Internal trial-email endpoint (routes/internal-trial-email.js) ---
// The hybrid trial's billing e-mails: the web app asks when a card extends
// the trial and 3 days before its charge.
app.use('/api/internal/trial-email', internalTrialEmailRoutes);

// --- Answer exports' download (routes/answer-exports.js, 00633) ---
// A ready export as one .gz file, for a link the app signed (CRON_SECRET)
// after checking the person reaches its brand. No session header: the
// browser opens the link itself.
app.use('/api/answer-exports', answerExportsRoutes);

// --- Account exports' download (routes/account-exports.js, 00642) ---
// A ready package as one .zip, for a link the app signed (CRON_SECRET) for
// one of the workspace's Admins. No session header: the browser opens it.
app.use('/api/account-exports', accountExportsRoutes);

// --- Answer providers' webhook callbacks (routes/cloro-callback.js,
// routes/anakin-callback.js) ---
// After the raw body parsers mounted for these paths at the top.
app.use('/cloro/callback', cloroCallbackRoutes);
app.use('/anakin/callback', anakinCallbackRoutes);

// Public, webhook-secret-authenticated status callback for external workflows.
// It is mounted outside /api so no dashboard JWT is required; the router has its own stricter limiter.
app.use('/webhooks/content', webhookContentCallbackRoutes);
app.use('/webhooks/content-drafts', webhookContentDraftCallbackRoutes);
// The Slack app's Interactivity Request URL: Approve and Reject on an agent's card (#2139),
// each request checked against SLACK_SIGNING_SECRET, its body raw from the top.
app.use('/webhooks/slack', slackInteractivityRoutes);
// The Shopify app (#1266): the person back from approving it on Shopify, and
// Shopify's webhooks. Each request checked with Shopify's signature.
app.use('/shopify', shopifyRoutes);

// --- Authenticated API routes ---
// A workspace's IP allowlist (middleware/ip-allowlist.js, 00684) is checked
// first, once the person is known. The demo brand is read-only
// (middleware/demo-brand.js), and so is a
// workspace whose plan has ended (middleware/subscription.js): both checked
// once the person is known, before any route, the demo brand first so its
// answer is the same with a plan or without one. A large route's body
// (middleware/body-limits.js) is read just before them: they find the brand
// in it, and a stranger's is never read. Then a custom role's
// permissions (middleware/custom-role.js, 00670). The webhooks, callbacks and
// internal endpoints above never reach them. Each request keeps its own
// store (lib/request-scope.js): the caller's brand access is read once,
// until the response ends.
app.use(
  '/api',
  requestScope,
  Middleware.decodeToken.bind(Middleware),
  refuseOutsideIpAllowlist,
  rememberClientAddress,
  readLargeApiBody,
  refuseDemoBrandWrites,
  requireActiveSubscription,
  refuseCustomRoleWrites,
  routes,
);

// Opt-in Prometheus metrics endpoint (disabled by default; see docs/self-host/observability.mdx)
app.get('/metrics', createMetricsHandler({ slotCounts: trackingSlotCounts }));

// Health check
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'aeo-server',
    mode: process.env.IS_CLOUD === 'true' ? 'cloud' : 'self-hosted',
    timestamp: new Date().toISOString(),
  });
});

// --- A body over its limit: 413 too_large ---
app.use(refuseLargeBody);

// --- Global error handler ---
app.use((err, req, res, next) => {
  // Module logger, not req.log: an error thrown before requestIdMiddleware
  // (e.g. in the public traffic routes or body parser) has no req.log.
  logger.error({ err }, 'unhandled error');
  if (res.headersSent) {
    return next(err);
  }
  const status = err.status || 500;
  res.status(status).json({
    success: false,
    // Stable for the web to say in the person's language (LOC-008).
    ...(status >= 500 ? { code: 'server_error' } : {}),
    message: process.env.NODE_ENV === 'development' ? err.message : 'Internal Server Error',
  });
});

// --- Start ---
const PORT = process.env.PORT || 80;
let recoveryInterval = null;

registerGracefulShutdown({
  server,
  io,
  log: logger,
  onShutdown: [
    () => {
      if (recoveryInterval) clearInterval(recoveryInterval);
    },
  ],
});

server.listen(PORT, async () => {
  logger.info({ port: PORT, env: process.env.NODE_ENV }, 'server running');

  const internalMetricsPort = isMetricsEnabled() ? metricsPort() : null;
  if (internalMetricsPort) {
    startInternalMetricsServer({
      port: internalMetricsPort,
      host: metricsHost(),
      handler: createMetricsHandler({
        slotCounts: trackingSlotCounts,
        requireTokenWhenUnbound: false,
      }),
      log: logger,
    });
  }

  // Startup job maintenance acts on every job in the database: it fails all
  // 'active' jobs as interrupted, deletes old Cloro tasks and takes over
  // 'waiting' jobs. Only the deployed server owns those. A development
  // server pointed at the production database (nodemon restarting on every
  // save) was failing the live nightly runs in the middle of their work.
  // Keyed on 'development' rather than on 'production', so a deployment
  // whose env file leaves NODE_ENV unset still runs it.
  if (process.env.NODE_ENV === 'development') {
    logger.info('development: skipping job cleanup, recovery and the daily cron');
    return;
  }

  await cleanupStaleJobs();
  await cleanupStalePendingTasks();

  // The job queue lives in memory: restart waiting jobs whose run chain was
  // lost (a restart, an error before they got a slot), now and every minute.
  const recover = () =>
    recoverWaitingJobs(io).catch((err) => logger.error({ err }, 'waiting-job recovery failed'));
  await recover();
  recoveryInterval = setInterval(recover, 60_000);

  // Fill the Insights rollups' history where a migration's new columns left
  // it empty (00587: Overview's Named first and Citation share cards), in the
  // background and brand by brand, so no one has to run the backfill script.
  // Once every brand is filled it only reads; never blocks the start.
  fillInsightsRollupsOnStart();

  // Content opportunities written before 00605 get the impact their score
  // gives, the same way: in the background, brand by brand, one read once
  // every row is in step.
  fillOpportunityImpactOnStart();

  // Stored answers counted again after the way mentions are counted changed
  // (00757), brand by brand in the background, so trends show no step.
  recountOldMentionsOnStart();

  // Rebuild the citation rollups of brands whose prompts changed topic
  // (00118), and the Insights days of deleted prompts (00192), within
  // minutes, not at the nightly sweep. An empty queue costs one select, and
  // each function refuses to overlap with a run of its own still in progress.
  // A new Critical action, Right away (Settings › Notifications): every ten
  // minutes, each to the people who chose it, once (notification_sends).
  cron.schedule('*/10 * * * *', () => {
    sendCriticalActionAlerts().catch((err) =>
      logger.error({ err }, '[notifications] critical alerts crashed'),
    );
    // A handed-over account's trial past its last day.
    endDueHandOvers().catch((err) => logger.error({ err }, '[hand-over] sweep crashed'));
    // Finished audits and dropped scores, Right away, the same way.
    sendAuditAlerts().catch((err) => logger.error({ err }, '[notifications] audit alerts crashed'));
    // Ended agent runs, Right away.
    sendRunAlerts().catch((err) => logger.error({ err }, '[notifications] run alerts crashed'));
    // Prompts added lately with no keyword analysis (their funnel stage and
    // Demand), for any way in that didn't ask for one (lib/new-prompt-volumes.js).
    sweepNewPromptVolumes().catch((err) =>
      logger.error({ err }, '[volumes] new prompts sweep crashed'),
    );
  });

  // Answer exports (00633, scale plan PR 9): the next queued export, every
  // minute, one at a time in this process; an hour's sweep removes the files
  // past their days.
  cron.schedule('* * * * *', () => {
    runAnswerExports().catch((err) => logger.error({ err }, '[answer-export] tick crashed'));
  });
  cron.schedule('20 * * * *', () => {
    expireAnswerExports().catch((err) => logger.error({ err }, '[answer-export] sweep crashed'));
  });
  // Account exports (00642, scale plan PR 20): a workspace's whole package,
  // the same way: the next queued one every minute, one at a time in this
  // process; the hour's sweep removes the files past their days.
  cron.schedule('* * * * *', () => {
    runAccountExports().catch((err) => logger.error({ err }, '[account-export] tick crashed'));
  });
  cron.schedule('25 * * * *', () => {
    expireAccountExports().catch((err) => logger.error({ err }, '[account-export] sweep crashed'));
  });
  // FAQs for many pages (00709, #3867): what someone asked for runs at once;
  // every minute takes up what a stopped server left.
  cron.schedule('* * * * *', wakeFaqWorker);
  // The Content plan's drafts asked for together (00763), one at a time per
  // workspace: every minute takes up what a stopped server left.
  cron.schedule('* * * * *', wakeDraftQueue);
  // Customer simulations under way when a server stopped (00841): every minute
  // takes them up where they were. Nothing while SIMULATION_ENABLED is off.
  cron.schedule('* * * * *', () => {
    resumeSimulations().catch((err) => logger.error({ err }, '[simulation] resume crashed'));
  });
  // The live pages of FAQs sent or downloaded, each read once a day until
  // its FAQ is seen there: that day its results start (00711).
  cron.schedule('50 * * * *', () => {
    sweepLivePages().catch((err) =>
      logger.error({ err: { name: err?.name, message: err?.message } }, '[faqs] sweep crashed'),
    );
  });
  // Warehouse exports (00645, scale plan PR 18, Enterprise): every five
  // minutes, each brand's days that are due go to the workspace's own bucket.
  cron.schedule('*/5 * * * *', () => {
    runWarehouseExports().catch((err) => logger.error({ err }, '[warehouse-export] pass crashed'));
  });
  // Stores that asked to be read again (Shopify's product webhooks, #1266):
  // every five minutes, each read at most once in that time.
  cron.schedule('*/5 * * * *', () => {
    sweepRequestedSources().catch((err) =>
      logger.error({ err: { name: err?.name } }, '[catalog] requested reads crashed'),
    );
  });
  // Shopify Flow's "Product dropped from AI shopping cards" (#3812): hourly,
  // each connected store's products that left every AI shopping shelf they
  // were on in the last 7 days, each drop sent once (lib/shopify/flow.js).
  cron.schedule('50 * * * *', () => {
    sweepFlowDrops().catch((err) =>
      logger.error({ err: { name: err?.name } }, '[shopify] flow drops crashed'),
    );
  });
  // Stream to your SIEM (00681, #3488, Enterprise): every minute, the new
  // activity and SCIM log rows go to each workspace's SIEM in batches; the
  // panel's delivery list is trimmed to 7 days once an hour.
  cron.schedule('* * * * *', () => {
    runLogStreams().catch((err) => logger.error({ err }, '[log-stream] pass crashed'));
  });
  cron.schedule('35 * * * *', () => {
    purgeLogStreamDeliveries().catch((err) => logger.error({ err }, '[log-stream] purge crashed'));
  });
  // What the scraping provider used and refused, written once a minute; a
  // refusal for credits e-mails staff at once, and every hour the runs,
  // credits and database are checked (lib/health/tracking-health.js). Each
  // kind of alert goes out at most once an hour.
  startProviderUsageFlush();
  onCreditRefusal(({ now }) => alertCreditRefusal(now));
  cron.schedule('20 * * * *', () => {
    sendTrackingAlerts().catch((err) => logger.error({ err }, '[tracking-health] alerts crashed'));
  });

  // Change alerts (00691): every hour, each brand's newest day once it is in
  // (after its last run), compared with the 28 days before; sharp moves are
  // kept and sent to the brand's change_alert.detected webhooks.
  cron.schedule('40 * * * *', () => {
    runChangeAlerts().catch((err) => logger.error({ err }, '[change-alerts] pass crashed'));
  });

  // AI usage at 80% and 100% of the month's limit, for Admins: hourly.
  cron.schedule('5 * * * *', () => {
    sendUsageAlerts().catch((err) => logger.error({ err }, '[notifications] usage alerts crashed'));
    // The free trial's e-mails (Trial tips), each person in their own
    // daytime: hourly, cloud only (lifecycle-emails).
    sendLifecycleEmails().catch((err) => logger.error({ err }, '[lifecycle] sweep crashed'));
    // The monthly summary: on the 1st, each brand's last month, from 09:00 in its time zone.
    sendMonthlySummaries().catch((err) =>
      logger.error({ err }, '[notifications] monthly summaries crashed'),
    );
  });

  // Search Console's fresh clicks (00685): every three hours, each brand's
  // last week by day and last days by hour, two requests a brand, so the
  // Google clicks card's short ranges follow Search Console's own report.
  cron.schedule('40 */3 * * *', () => {
    runGscFreshSync().catch((err) => logger.error({ err }, '[gsc-sync] fresh clicks crashed'));
  });

  // Pitch projects (00677, Cloud): hourly, the ended ones stop, their three
  // e-mails go once each, and the unconverted ones go 14 days after their end.
  if (isCloud()) {
    cron.schedule('35 * * * *', () => {
      sweepPitchProjects().catch((err) => logger.error({ err }, '[pitch] sweep crashed'));
    });
  }

  cron.schedule(REBUILD_QUEUE_SCHEDULE, () => {
    rebuildQueuedCitationRollups().catch((err) =>
      logger.error({ err }, '[citations-rollups] scheduled rebuild crashed'),
    );
    rebuildQueuedInsightsRollups().catch((err) =>
      logger.error({ err }, '[insights-rollups] scheduled rebuild crashed'),
    );
  });

  // Chat's model prices, from OpenRouter's public catalog, daily (CHAT-16 §A):
  // only with the new Chat on. Off, nothing is fetched and every cost is
  // read from improve-cost.js's own table, as before.
  if (chatAgenticDeployed()) {
    startModelPriceSync().catch((err) => logger.error({ err }, '[model-prices] start failed'));
    // Daily suggestions in Chat's Inbox (CHAT-26): every hour, one open
    // Action Center action for each person whose morning it is, by rules
    // and with no AI call.
    startDailySuggestions();
    // Chat's agents (W2-16): every minute the web fires due schedules and sweeps.
    startChatAgentTicks();
    // Follow-up checks (CHAT-20 §13): hourly, from scheduled tracking data and the
    // impact ledger only (no engine query, no model call).
    startFollowUpChecks();
  }

  // The impact ledger (CHAT-22 §2): each shipped change measured at 7, 14,
  // 30 and 90 days against a control set, nightly, from the Insights rollups
  // only (no engine query, no model call). Every workspace, Chat on or not.
  startImpactLedger();

  // The free report cards from www.ansvisor.com's form (lib/report-card):
  // Ansvisor's own marketing, so the cloud server's only. Every minute the
  // due cards start within the day's cap and the month's budget.
  if (isCloud()) startReportCardQueue();

  // The free agent readiness page's answers past their day, and its hourly
  // counts past their hour (00707), removed every hour with or without visitors.
  if (isCloud()) {
    cron.schedule('35 * * * *', () => {
      readinessStore()
        .purge()
        .catch((err) => logger.error({ err }, '[agent-readiness] sweep crashed'));
    });
  }

  // Ads' connected ad accounts (Ads Phase 1, lib/ads/sync.js): daily, with
  // ADS_ENABLED on, each account's campaign days from its platform.
  startAdsSync({ syncers: adsSyncers() });

  // Missing answers caught up the same day (00692, lib/tracking-catch-up.js):
  // a failed provider job is asked again about 20 minutes later, at most
  // twice, and a day's run once more a couple of hours after it finished.
  // Cloud and self-hosted alike; TRACKING_CATCH_UP=off turns it off.
  if (catchUpEnabled()) {
    let retrying = false;
    cron.schedule(RETRY_SCHEDULE, async () => {
      if (retrying) return;
      retrying = true;
      try {
        const stats = await runRetryPass({ queue: queueCatchUpRun });
        if (stats.brands > 0) logger.info(stats, '[catch-up] retry pass done');
      } catch (err) {
        logger.error({ err }, '[catch-up] retry pass crashed');
      } finally {
        retrying = false;
      }
    });
    let catchingUp = false;
    cron.schedule(CATCH_UP_SCHEDULE, async () => {
      if (catchingUp) return;
      catchingUp = true;
      try {
        const stats = await runCatchUpPass({ queue: queueCatchUpRun });
        if (stats.runs > 0) logger.info(stats, '[catch-up] day pass done');
      } catch (err) {
        logger.error({ err }, '[catch-up] day pass crashed');
      } finally {
        catchingUp = false;
      }
    });
  }

  // Each brand with a tracking time zone (00627): its daily run at about
  // 03:00 there, checked every hour. And in the same pass, prompts on more
  // than one run a day whose run hour this is (00638). Cloud only: a
  // self-hosted install runs every brand in its one daily cron below.
  if (isCloud()) {
    startLocalTracking({
      run: async () => {
        const daily = await runLocalTracking({ eligible: dailyRunEligible, queue: queueDailyRun });
        const extra = await runExtraRuns({ queue: queueExtraRun }).catch((err) => {
          logger.error({ err }, '[extra-runs] hourly pass crashed');
          return null;
        });
        return { ...daily, extra };
      },
    });
  }

  registerSelfHostedCron({
    cronLib: cron,
    schedule: process.env.DAILY_CRON_SCHEDULE || '0 6 * * *',
    runTracking: runDailyTracking,
    cleanup: cleanupOldJobs,
    log: logger,
  });
});

export { app, server, io, selfHostedCronMode };
