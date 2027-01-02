import { GUIDE_TOPICS, topicsOf } from '@/lib/guide-topics';

/**
 * Where "Do it together" stops in each Guide topic: the step it belongs to,
 * and what is lit there. `name` is the screen's own word for it, from
 * GUIDE_NAMES, so it is found in every language; `at` a selector, for what has
 * no name of its own. Every stop has one of the two: the words alone show only
 * while what they are about isn't on the page. What is lit is pressed to go on,
 * unless it is only there to `look` at.
 */
export interface WalkStop {
  step: number;
  name?: string;
  at?: string;
  look?: true;
}

const TICK = 'tbody [role="checkbox"], tbody input[type="checkbox"]';
const ROW_MENU = 'tbody [aria-haspopup="menu"]';
const ROW = 'tbody tr';
const FIELD = 'input[type="text"], input:not([type]), textarea';
const CHAT_BOX = '[data-action="composer.input"]';
const CHAT_SEND = '[data-action="composer.send"]';

/** Check again, or the folded row's Show steps that opens it. */
const SNIPPET_CHECK = '[data-guide="snippet-check"]';

const press = (step: number, name: string): WalkStop => ({ step, name });
const see = (step: number, name: string): WalkStop => ({ step, name, look: true });
const at = (step: number, selector: string): WalkStop => ({ step, at: selector });
const seeAt = (step: number, selector: string): WalkStop => ({ step, at: selector, look: true });

export const GUIDE_WALKS: Readonly<Record<string, readonly WalkStop[]>> = {
  // Prompts
  own: [
    press(1, 'addPrompt'),
    press(1, 'bulkImport'),
    seeAt(2, 'textarea'),
    seeAt(3, '[data-guide="import-statuses"]'),
    see(4, 'trackOn'),
    press(4, 'importIt'),
  ],
  pause: [
    at(2, TICK),
    press(2, 'pause'),
    seeAt(
      4,
      '[data-guide="resume-prompts"], main:not(:has([data-guide="resume-prompts"])) [data-filter-key="status"]',
    ),
  ],
  weekly: [
    at(1, TICK),
    press(1, 'frequency'),
    press(2, 'weekly'),
    seeAt(
      3,
      '[data-slot="frequency-usage"], [data-slot="frequency-dialog"]:not(:has([data-slot="frequency-usage"])) [data-slot="dialog-footer"]',
    ),
  ],
  answer: [
    at(1, ROW_MENU),
    press(1, 'seeAnswers'),
    at(2, '[aria-expanded="false"]'),
    at(3, '[data-guide="answer-eye"][aria-expanded="false"]'),
    press(4, 'fullPage'),
  ],
  perf: [
    press(1, 'performance'),
    press(2, 'missing'),
    seeAt(3, '[data-filter-key="performance"]'),
    seeAt(
      4,
      '[data-filter-key="stage"], main:not(:has([data-filter-key="stage"])) [data-more-filters]',
    ),
  ],
  loc: [
    at(1, TICK),
    press(1, 'locations'),
    press(1, 'addLocations'),
    seeAt(2, '[role="dialog"] [data-slot="combobox-trigger"]'),
    see(3, 'planUsage'),
    at(4, '[data-guide="locations-view"]'),
  ],
  tags: [
    at(1, TICK),
    press(1, 'tags'),
    press(1, 'addTags'),
    seeAt(2, FIELD),
    seeAt(
      3,
      '[data-filter-key="tags"], main:not(:has([data-filter-key="tags"])) [data-more-filters]',
    ),
  ],
  board: [
    press(1, 'board'),
    at(2, '[data-action^="prompts.board.move."]'),
    seeAt(3, '[data-filter-line]'),
  ],
  search: [
    at(1, '[data-slot="collapsed-search"]'),
    seeAt(2, FIELD),
    at(3, 'div[data-slot="collapsed-search"] button'),
  ],
  cols: [
    press(1, 'columns'),
    seeAt(2, 'li[draggable="true"]'),
    seeAt(3, '[data-guide="columns-share"]'),
  ],
  demand: [see(1, 'demand'), at(2, '[data-demand-bars]'), see(3, 'competition')],
  csv: [see(1, 'performance'), press(2, 'exportCsv')],
  all: [
    press(1, 'exportMenu'),
    press(2, 'exportAll'),
    press(3, 'startExport'),
    seeAt(4, '[data-guide="export-row"]'),
  ],
  focus: [
    press(1, 'focusMode'),
    seeAt(2, '[data-table-focus] thead'),
    seeAt(3, '[data-action="prompts.focusMode"]'),
  ],
  auto: [
    press(1, 'addPrompt'),
    seeAt(
      2,
      '[data-guide="prompt-platforms"], tbody [data-frequency], tbody [data-guide="positions"]',
    ),
    see(3, 'tracked'),
  ],
  data: [see(1, 'aiModel'), see(2, 'seeKpiAnswers'), press(3, 'formulas')],
  find: [
    press(1, 'findNew'),
    seeAt(2, '[data-slot="find-prompts-start"]'),
    at(3, '[data-guide="pick"]'),
  ],
  newTopic: [
    press(1, 'newTopics'),
    at(2, '[data-guide="topic-idea"]'),
    seeAt(3, '[data-discover-open]'),
  ],
  topicRead: [see(1, 'bestPerformer'), press(2, 'visibility'), see(3, 'topCompetitor'), at(4, ROW)],
  topicManage: [press(1, 'manageTopics'), seeAt(2, FIELD), seeAt(3, '[data-guide="topic-delete"]')],
  fanoutRead: [
    press(1, 'byPrompt'),
    at(1, 'tbody button[aria-expanded="false"]'),
    press(2, 'highFrequency'),
  ],
  fanoutUse: [
    at(1, '[data-slot="fanout-words-toggle"]'),
    see(2, 'onSite'),
    seeAt(
      3,
      '[data-guide="track-search"], main:not(:has([data-guide="track-search"])) [data-guide="fanout-row"]',
    ),
  ],

  // Visibility
  why: [
    at(1, '[data-preset="30d"]'),
    seeAt(2, '[data-slot="card"]:has([data-slot="why-changed-name"])'),
    press(3, 'askWhy'),
  ],
  score: [
    seeAt(1, '[data-tour="visibility"]'),
    seeAt(2, '[data-slot="kpi-see-answers"]'),
    press(3, 'formulas'),
  ],
  compare: [
    seeAt(1, '[data-slot="card"]:has(.brand-shine)'),
    at(2, '[data-metric="shareOfVoice"]'),
    at(2, '[data-metric="chosenFirst"]'),
    seeAt(3, '[data-slot="chosen-first-prompts"]'),
  ],
  platform: [seeAt(1, '[data-slot="sov-card"] ~ div table'), see(2, 'change'), press(3, 'aiModel')],
  next: [press(1, 'showSuggestions'), see(2, 'firstMoves'), press(3, 'buildPlan')],
  skip: [
    press(1, 'summary'),
    seeAt(1, '[data-slot="answer-reach"]'),
    seeAt(2, '[data-slot="reach-rival"]'),
    seeAt(3, '[data-guide="mentions-filters"]'),
  ],
  say: [
    press(1, 'summary'),
    seeAt(1, '[data-slot="what-ai-says"]'),
    at(2, '[data-tone="negative"]'),
    press(3, 'answers'),
  ],
  fix: [
    at(1, '[data-tone="negative"]'),
    at(2, '[data-slot="says-fix"]'),
    at(3, 'a[href$="/dashboard/action-center"], a[href$="/dashboard/action-center/today"]'),
  ],
  share: [press(1, 'copySummary'), press(2, 'exportCsv')],
  pages: [
    press(1, 'sources'),
    press(1, 'urls'),
    press(2, 'you'),
    at(3, 'tbody a[href*="/dashboard/citations/"]'),
  ],
  decay: [
    press(1, 'citeChange'),
    press(1, 'falling'),
    press(2, 'yours'),
    at(3, '[data-decay-page]'),
  ],
  gaps: [press(1, 'gaps'), seeAt(2, ROW), press(3, 'outreach')],
  google: [
    see(1, 'googleVsAi'),
    press(2, 'googleVsAi'),
    seeAt(3, '[data-guide="google-only"], [data-guide="google-connect"]'),
  ],
  productShelf: [press(1, 'shelf'), press(2, 'whyNotYou'), press(3, 'readiness')],

  // Chat
  chatAsk: [
    seeAt(1, CHAT_BOX),
    at(1, CHAT_SEND),
    seeAt(2, '[data-slot="run-text"]'),
    seeAt(
      3,
      '[data-slot="agent-card"][data-tone="needsYou"], [data-slot="agent-card"][data-tone="click"], [data-action="composer.openMode"]',
    ),
  ],
  chatMode: [
    at(1, '[data-action="composer.openMode"]'),
    see(1, 'askFirst'),
    see(2, 'auto'),
    see(3, 'fullAuto'),
  ],
  chatPage: [
    press(1, 'addPage'),
    at(2, '[data-action="composer.pickWorkspacePage"]'),
    seeAt(3, CHAT_BOX),
  ],
  panelAsk: [
    press(1, 'askAnsvisor'),
    seeAt(2, '[data-slot="composer-context"]'),
    seeAt(3, CHAT_BOX),
  ],
  inboxOk: [
    at(1, '[data-action="inbox.openItem"]'),
    seeAt(
      2,
      '[data-slot="agent-card"][data-tone="needsYou"], [data-slot="agent-card"][data-tone="click"], [data-slot="suggestion"] section',
    ),
  ],
  skillRun: [seeAt(1, CHAT_BOX), at(2, '[data-action="slashMenu.pickSkill"]'), at(3, CHAT_SEND)],
  filesFind: [press(1, 'fromAgents'), at(2, '[data-action="files.select"]')],
  chatPrefs: [see(1, 'answerLanguage'), press(2, 'askFirst')],
  jobMake: [
    seeAt(1, CHAT_BOX),
    at(1, CHAT_SEND),
    seeAt(2, '[data-slot="agent-card"][data-kind="form"]'),
    press(3, 'createSchedule'),
  ],

  // Competitors, traffic, dashboards, reports, portfolio
  passRival: [seeAt(1, '[data-slot="next-goal"]'), see(2, 'fastest'), press(3, 'planToPass')],
  headCompare: [
    at(1, '[data-slot="competitor-grid"] [role="button"]'),
    seeAt(2, '[data-slot="head-to-head"]'),
    at(3, '[data-guide="h2h-prompt"]'),
  ],
  rivalAdd: [
    press(1, 'suggestCompetitors'),
    seeAt(2, '[role="dialog"] label:has([role="checkbox"])'),
  ],
  trafficConnect: [
    see(1, 'dataSources'),
    press(1, 'install'),
    at(2, SNIPPET_CHECK),
    press(3, 'connect'),
  ],
  trafficPages: [
    press(1, 'noAiTraffic'),
    press(2, 'citedNotClicked'),
    seeAt(3, '[data-guide="page-lists"] tbody td:last-child button'),
  ],
  ledgerOn: [
    press(1, 'ledger'),
    press(2, 'turnOnConversions'),
    seeAt(
      3,
      '#conversions-on[aria-checked="false"], [data-guide="conversion-code"] > :first-child',
    ),
  ],
  googleSee: [see(1, 'googleConsole'), see(2, 'nextStep'), press(3, 'addPrompts')],
  botsStuck: [
    seeAt(1, '[data-slot="bots-site-picker"], [data-slot="bots-waiting"]'),
    see(2, 'botsStuckAt'),
    at(3, '[data-slot="stuck-row"] [aria-expanded]'),
  ],
  visitsCheck: [press(1, 'searchPage'), press(2, 'allPlatforms')],
  dashMake: [
    press(1, 'newDashboard'),
    press(2, 'editDashboard'),
    press(2, 'addWidget'),
    at(3, '[data-action="dashboards.save"]'),
    at(3, '[data-slot="dashboards-toolbar"] [aria-haspopup="menu"]'),
    press(3, 'shareWithTeam'),
  ],
  reportMake: [
    press(1, 'generateReport'),
    see(2, 'dateRange'),
    see(2, 'sections'),
    press(3, 'generateReport'),
  ],
  reportShare: [
    at(1, 'tbody button:not([aria-haspopup="menu"])'),
    press(1, 'share'),
    press(2, 'createLink'),
    at(3, '[data-action="reports.share.copy"]'),
  ],
  reportRepeat: [
    see(1, 'nextRun'),
    at(
      2,
      '[data-action="reports.setUpScheduled"], a[href$="/dashboard/agents"], div:has(> button[aria-expanded="false"]) > a[href$="/dashboard/action-center"]',
    ),
  ],
  portfolioRead: [press(1, 'dropsFirst'), see(2, 'lostPrompts'), at(3, ROW)],

  // Action Center, content, audit
  routePick: [seeAt(1, '[data-option]'), press(2, 'startRoute'), seeAt(3, '[data-step]')],
  todayStart: [
    see(1, 'waitingForYou'),
    see(2, 'todaysFocus'),
    at(3, '[data-focus-id] a[data-action^="today.focus."]:not([data-action="today.focus.agent"])'),
  ],
  actionDo: [
    at(1, '[data-slot="action-table"] tbody p'),
    see(1, 'whyAction'),
    press(2, 'tasks'),
    at(3, '#action-drawer-status'),
    press(3, 'completed'),
    press(4, 'startMeasuring'),
  ],
  signalRead: [
    at(1, '[data-slot="signal-table"] tbody td:first-child:not(:has([aria-expanded])) p'),
    see(2, 'whatChanged'),
    see(3, 'evidence'),
  ],
  agentOn: [see(1, 'readyToUse'), press(2, 'useAgent'), press(3, 'turnOn')],
  draftStart: [
    at(1, 'tbody td:nth-child(2) button'),
    press(2, 'sendToEditor'),
    press(3, 'agent'),
    press(4, 'startAgent'),
  ],
  planTop: [seeAt(1, '[data-guide="plan-period"]'), seeAt(2, ROW), press(3, 'createIt')],
  calDay: [
    see(1, 'unscheduled'),
    seeAt(2, '[role="gridcell"][data-day]:has([aria-current="date"])'),
  ],
  editorSend: [
    see(1, 'rules'),
    see(1, 'quality'),
    press(2, 'sendToCms'),
    seeAt(
      3,
      '[data-guide="cms-sent"], [data-guide="draft-status"]:not(:has(~ [data-guide="cms-sent"]))',
    ),
  ],
  faqMake: [
    at(1, 'li[data-url] [role="checkbox"]'),
    press(1, 'suggestQuestions'),
    press(2, 'approveQuestions'),
    seeAt(3, '[data-guide="faq-answers"]'),
    press(4, 'sendFaq'),
  ],
  libraryFind: [press(1, 'inReview'), at(2, 'tbody a[href]')],
  auditRun: [
    seeAt(1, 'input[type="url"]'),
    press(1, 'runAudit'),
    seeAt(2, '[data-guide="audit-score"]'),
    see(3, 'recommendations'),
    see(4, 'rerun'),
  ],
  auditRead: [at(1, 'tbody a[href]'), press(2, 'onlyIssues'), at(3, 'details.bg-card > summary')],
  issuesBatch: [at(1, TICK), press(2, 'auditSelected'), at(3, '[data-tab="pages"]')],

  // Settings
  brandBasics: [
    press(1, 'openIt'),
    see(2, 'region'),
    see(2, 'contentLanguage'),
    press(3, 'saveBrand'),
  ],
  googleConnect: [
    press(1, 'googleConsole'),
    seeAt(2, '[data-integration-panel="google-search-console"]'),
  ],
  teamInvite: [
    press(1, 'inviteMember'),
    seeAt(2, '[data-guide="invite-form"]'),
    at(3, '[role="dialog"] [data-slot="dialog-footer"] button:last-child'),
  ],
  rolesRead: [press(1, 'rolesTab'), seeAt(2, '[data-capability]')],
  menuHide: [press(1, 'useSet'), press(2, 'people')],
  alertsPick: [see(1, 'dailyPulse'), press(2, 'saveEmails')],
  planSee: [seeAt(1, '[data-slot="plan-summary"]'), press(2, 'addOns')],
  apiKeyMake: [press(1, 'newKey'), seeAt(2, '#apiKeyName'), at(3, '[data-guide="copy-key"]')],
  adsSplit: [
    seeAt(1, '[data-guide="ads-gets"], [data-slot="ads-earn-or-pay"]'),
    press(2, 'adsContact'),
  ],
  vRange: [
    at(1, '[data-preset="30d"]'),
    at(2, '[data-preset="custom"]'),
    seeAt(3, '[data-tour="visibility"]'),
  ],
  vCards: [
    at(1, '[data-slot="kpi-rail-next"]'),
    at(2, '[data-slot="kpi-pin"][aria-pressed="false"]'),
    seeAt(3, '[data-slot="kpi-rail-item"]'),
  ],
  vFilter: [
    seeAt(1, '[data-slot="stage-filter"]'),
    press(2, 'aiModel'),
    seeAt(3, '[data-guide="insights-filters"]'),
  ],
  vTrend: [press(1, 'rolling'), press(2, 'trendDaily'), seeAt(3, '[data-guide="trend-chart"]')],
  vTopics: [
    seeAt(1, '[data-slot="card"]:has([data-slot="heatmap-topic"])'),
    see(2, 'gapToLeader'),
    at(3, '[data-slot="heatmap-topic"]'),
  ],
  vLost: [
    at(1, '[data-preset="7d"]'),
    seeAt(2, 'a[data-move="lost"]'),
    at(3, '[data-action="insights.moves.details"]'),
  ],
  vTrack: [
    seeAt(1, '[data-guide="opportunities"]'),
    press(2, 'reviewTrack'),
    seeAt(3, '[data-guide="opportunity-prompts"]'),
  ],
  vPicture: [at(1, '[data-action="card.saveImage"]'), press(2, 'downloadPng')],
  vHealth: [
    seeAt(1, '[data-testid="data-health-card"]'),
    see(2, 'missingAnswers'),
    seeAt(3, '[data-testid="data-health-card"] tbody'),
  ],
  vTone: [
    press(1, 'answers'),
    press(1, 'sentiment'),
    press(2, 'sortBy'),
    at(3, '[data-preset="30d"]'),
  ],
  vRead: [
    press(1, 'answers'),
    at(1, 'tbody tr'),
    see(2, 'fullResponse'),
    see(3, 'answerCitations'),
  ],
  vSend: [
    press(1, 'answers'),
    at(1, TICK),
    press(2, 'sendToActionCenter'),
    at(3, 'a[href$="/dashboard/action-center"], a[href$="/dashboard/action-center/today"]'),
  ],
  vMentionsCsv: [
    at(1, '[data-preset="90d"]'),
    press(2, 'answers'),
    press(3, 'exportCsv'),
    at(4, TICK),
  ],
  vWords: [
    press(1, 'perception'),
    seeAt(2, '[data-guide="attribute-map"]'),
    seeAt(3, '[data-guide="attribute-gap"]'),
  ],
  vBeside: [
    press(1, 'summary'),
    see(2, 'alsoNamesYou'),
    press(3, 'answers'),
    press(3, 'coMentioned'),
  ],
  vMentionTrend: [at(1, '[data-preset="30d"]'), press(2, 'mentionRate'), press(3, 'trendNet')],
  vCorrect: [
    press(1, 'answers'),
    at(1, 'tbody tr'),
    press(2, 'sentimentWrong'),
    see(3, 'saveCorrection'),
  ],
  vCiteRange: [at(1, '[data-preset="90d"]'), at(2, '[data-preset="custom"]'), see(3, 'citeChange')],
  vTopUrls: [
    at(1, '[data-preset="30d"]'),
    press(1, 'sources'),
    press(1, 'urls'),
    see(2, 'usage'),
    at(3, 'tbody a[href*="/dashboard/citations/"]'),
  ],
  vOwnBest: [
    press(1, 'urls'),
    press(1, 'you'),
    at(2, '[data-preset="90d"]'),
    at(3, 'tbody a[href*="/dashboard/citations/"]'),
    seeAt(4, '[data-guide="prompts-breakdown"]'),
  ],
  vPlaces: [
    press(1, 'domains'),
    press(1, 'thirdParty'),
    at(2, '[data-preset="30d"]'),
    press(3, 'urls'),
  ],
  vOutreach: [press(1, 'outreach'), see(2, 'pagesCited'), press(3, 'exportCsv')],
  vRivalSources: [
    press(1, 'gaps'),
    press(1, 'byCompetitor'),
    seeAt(2, '[data-guide="gap-competitor"]'),
    see(3, 'alsoCitesUs'),
  ],
  vClasses: [
    press(1, 'citationSummary'),
    seeAt(2, '[data-slot="source-classes"]'),
    seeAt(3, '[data-slot="source-classes-trend"]'),
  ],
  vYoutube: [press(1, 'youtube'), press(2, 'others'), see(3, 'markOurs')],
  vSocial: [press(1, 'social'), press(2, 'posts'), press(3, 'communities')],
  vCiteCsv: [press(1, 'urls'), at(2, '[data-preset="30d"]'), press(3, 'exportCsv')],
  vShelfRead: [
    press(1, 'shelf'),
    press(2, 'allChannels'),
    seeAt(
      3,
      '[data-guide="not-your-site"], main:not(:has([data-guide="not-your-site"])) [data-guide="shelf-own"], main:not(:has([data-guide="not-your-site"], [data-guide="shelf-own"])) [data-guide="shelf-other"]',
    ),
  ],
  vProductViews: [
    press(1, 'shopProducts'),
    at(1, '[data-preset="30d"]'),
    press(2, 'neverShown'),
    press(3, 'notBought'),
    at(4, 'tbody a[href*="/dashboard/shopping/products/"]'),
  ],
  vCategoryPlan: [
    press(1, 'categories'),
    press(2, 'planActions'),
    seeAt(3, '[data-guide="action-plan"]'),
  ],
  vFeed: [
    press(1, 'readiness'),
    seeAt(
      2,
      '[data-guide="readiness-missing"], main:not(:has([data-guide="readiness-missing"])) [data-guide="readiness-done"]',
    ),
    press(3, 'readyConnect'),
  ],
  vProductRivals: [press(1, 'shopCompetitors'), at(2, ROW), press(3, 'exportCsv')],
  acOpen: [
    at(1, '[data-slot="action-table"] tbody p'),
    see(2, 'whatHappened'),
    see(3, 'doneWhen'),
    press(3, 'tasks'),
  ],
  acBasis: [
    at(1, '[data-slot="action-table"] tbody p'),
    press(2, 'affectedTab'),
    press(3, 'signalsTab'),
  ],
  acWhere: [
    seeAt(1, '[data-guide="action-why"]'),
    seeAt(2, 'nav a[href*="/action-center/signals"]'),
    see(3, 'acSource'),
  ],
  acRisks: [
    press(1, 'recover'),
    press(2, 'protect'),
    press(2, 'fixCategory'),
    see(3, 'priorityScore'),
  ],
  acGrow: [press(1, 'growth'), press(2, 'compete'), at(3, '[data-slot="action-table"] tbody p')],
  acAssign: [
    at(1, '[data-slot="action-table"] tbody p'),
    at(1, '#action-drawer-assignee'),
    at(2, '[role="listbox"]'),
    seeAt(3, '[data-slot="sheet-close"], [data-guide="assignee-filter"]'),
  ],
  acStatus: [
    at(1, '[data-slot="action-table"] tbody p'),
    at(2, '#action-drawer-status'),
    press(2, 'acInProgress'),
    at(3, '#action-drawer-due-date'),
    seeAt(4, '[data-guide="dismiss-status"], #action-drawer-status'),
  ],
  acBoard: [
    at(1, '[data-action="actions.view.board"]'),
    seeAt(2, '#board-suggested'),
    seeAt(3, '[data-action^="actions.board.move"]'),
  ],
  acMonth: [
    at(1, '[data-action="actions.view.summary"]'),
    seeAt(2, '[data-summary-card="atRisk"]'),
    see(3, 'thisMonth'),
    at(4, '[data-action="actions.summary.copy"]'),
    at(4, '[data-action="actions.summary.kpis"]'),
  ],
  acExport: [
    see(1, 'acSource'),
    at(2, '[data-action="actions.exportCsv"]'),
    at(3, '[data-slot="action-table"] tbody p'),
    at(3, '[data-action-more]'),
    at(4, '[data-action="actionCenter.copyTicket"]'),
  ],
  acNew: [
    at(1, '[data-action="actions.newAction"]'),
    seeAt(2, '[data-action="newAction.title"]'),
    seeAt(3, '[data-action="newAction.promptSearch"]'),
    at(4, '[data-action="newAction.create"]'),
  ],
  acAgent: [
    at(1, '[data-slot="action-table"] tbody p'),
    seeAt(2, '[data-action="actionCenter.doItForMe"]'),
    at(3, '[data-action-more]'),
    at(3, '[data-action="actionCenter.runAgent"]'),
    seeAt(4, '[data-run-agent-item], [data-slot="action-run"], [data-slot="run-text"]'),
  ],
  acSetup: [
    see(1, 'setupPhase'),
    seeAt(
      2,
      '[data-today-part="phase-setup"] [data-step] [data-action]:not([data-action="assign"])',
    ),
    seeAt(3, '[data-today-part="phase-setup"] [data-step] [data-slot="info-tip"]'),
  ],
  acSteps: [
    seeAt(1, '[data-step] [data-action="assign"]'),
    see(2, 'skipStep'),
    at(3, '[data-action="playbook.view.board"]'),
  ],
  acRoute: [
    at(1, '[data-see-all-goals]'),
    see(2, 'switchRoute'),
    at(2, '[data-playbook-back]'),
    seeAt(3, '[data-action="playbook.targetEdit"]'),
  ],
  acSigFind: [
    press(1, 'sigImpact'),
    press(1, 'sigHigh'),
    see(2, 'sigPlatform'),
    at(3, '[data-action="signals.exportCsv"]'),
  ],
  acSigDays: [
    at(1, '[data-slot="action-center-actions"] [aria-pressed="false"]'),
    seeAt(2, '[data-tone]:nth-child(2)'),
    seeAt(3, '[data-tone]:nth-child(4)'),
  ],
  acSigAction: [
    at(1, '[data-slot="signal-table"] tbody td:first-child:not(:has([aria-expanded])) p'),
    see(2, 'usedBy'),
    at(3, 'a[href*="action-center/actions?action="]'),
  ],
  acSigClose: [
    at(1, '[data-slot="signal-table"] tbody td:first-child:not(:has([aria-expanded])) p'),
    see(2, 'acknowledge'),
    see(3, 'markResolved'),
  ],
  acSigWatch: [
    see(1, 'beingWatched'),
    seeAt(2, '[data-watched]'),
    seeAt(3, '[data-data-status-group="watching"], [data-slot="card"][data-tone]'),
  ],
  cPick: [see(1, 'ideaScore'), at(2, 'tbody td:nth-child(2) button'), see(3, 'sourceData')],
  cWriteThis: [
    at(1, ROW_MENU),
    press(1, 'writeThis'),
    seeAt(2, '[data-guide="write-this-usage"], [role="dialog"] [data-slot="dialog-footer"]'),
    seeAt(3, '[data-guide="draft-title"]'),
  ],
  cStage: [
    at(1, '[data-slot="opportunity-stages"] [data-stage="choose"]'),
    press(2, 'hideOnSite'),
    seeAt(3, '[data-guide="idea-filters"]'),
  ],
  cIdeaDates: [
    at(1, '[data-action="content.suggestedDates"]'),
    press(1, 'last30'),
    at(2, '[data-action="content.suggestedDates"]'),
    press(2, 'highestScore'),
  ],
  cNewIdeas: [press(1, 'newIdeas'), see(2, 'ideaFocus'), see(3, 'howManyIdeas')],
  cIdeaBrief: [
    at(1, 'tbody td:nth-child(2) button'),
    press(2, 'buildBrief'),
    press(3, 'exportIdea'),
    press(3, 'exportIdeaWord'),
  ],
  cIdeaTeam: [
    at(1, 'tbody td:nth-child(2) button'),
    press(2, 'sendIdea'),
    at(3, '[data-slot="opportunity-actions"] a[href*="/action-center/actions?action="]'),
  ],
  cIdeaBoard: [
    at(1, '[data-action="content.view.board"]'),
    seeAt(2, '[data-slot="status-board-row"]'),
    at(3, '[data-action="content.board.open"]'),
  ],
  cIdeaSkip: [
    at(1, ROW_MENU),
    press(1, 'dismissIdea'),
    see(2, 'notRelevant'),
    see(3, 'wrongAngle'),
  ],
  cIdeaCsv: [seeAt(1, '[data-guide="idea-filters"]'), press(2, 'exportCsv')],
  cIdeaHook: [
    press(1, 'ideaWebhook'),
    see(2, 'webhookUrl'),
    see(3, 'testWebhook'),
    press(4, 'deliveries'),
  ],
  cPlanFilter: [
    at(1, '[data-action="plan.card.create"]'),
    at(2, '[data-action="plan.card.optimize"]'),
    at(3, '[data-action="plan.card.protect"]'),
  ],
  cPlanAssign: [
    at(1, ROW_MENU),
    press(1, 'assignTo'),
    seeAt(2, '#plan-assign-member, #start-assignee'),
    seeAt(3, 'tbody tr td:nth-child(6), tbody tr td:nth-child(7)'),
  ],
  cPlanFirst: [
    at(1, ROW_MENU),
    press(1, 'markPriority'),
    seeAt(2, 'tbody tr'),
    seeAt(3, 'tbody [aria-haspopup="menu"]'),
  ],
  cPlanBoard: [
    at(1, '[data-action="plan.view.board"]'),
    seeAt(2, '[data-slot="plan-board"] [data-slot="status-board-row"]'),
    seeAt(3, '[data-slot="plan-card"]'),
  ],
  cPlanMix: [
    press(1, 'citedMix'),
    seeAt(2, '[aria-labelledby="plan-mix-title"] ul'),
    seeAt(3, '[aria-labelledby="plan-mix-title"] li button'),
  ],
  cCalDate: [
    at(1, '[data-slot="calendar-item"] [aria-haspopup="menu"]'),
    press(1, 'setDate'),
    seeAt(2, '[role="dialog"] [data-slot="date-picker"]'),
    seeAt(3, '[role="gridcell"] [data-slot="calendar-item"]'),
  ],
  cCalView: [press(1, 'oneWeek'), press(2, 'allAuthors'), see(3, 'allStatuses')],
  cCalFile: [press(1, 'calendarFile'), see(2, 'calendarFile')],
  cNewPage: [
    press(1, 'newPage'),
    press(2, 'fromScratch'),
    seeAt(3, '[aria-labelledby="start-who"]'),
    at(
      4,
      '[role="dialog"]:has([aria-labelledby="start-who"]) [data-slot="dialog-footer"] button:last-child',
    ),
  ],
  cOldPage: [press(1, 'newPage'), press(2, 'improvePage'), see(3, 'pageUrl')],
  cBrief: [press(1, 'brief'), see(1, 'briefRun'), see(2, 'briefEdit'), see(3, 'briefRewrite')],
  cFixRules: [
    press(1, 'rules'),
    see(2, 'fixRules'),
    seeAt(3, '[data-suggestion], [data-guide="agent-changes"]'),
  ],
  cInputs: [
    press(1, 'nextInput'),
    seeAt(2, '[data-placeholder-mark]'),
    seeAt(3, '[data-guide="your-input-nav"]'),
  ],
  cQuality: [press(1, 'quality'), see(2, 'eeat'), see(3, 'yourTodos')],
  cSources: [press(1, 'usedSources'), see(2, 'addSource'), see(3, 'rebuildSources')],
  cImage: [
    press(1, 'addImage'),
    press(2, 'generateImage'),
    at(3, '[data-action="ai-image.generate"]'),
    at(4, '[data-action="ai-image.use"]'),
  ],
  cApproval: [
    press(1, 'shareApproval'),
    see(2, 'approvalLink'),
    seeAt(
      3,
      '[data-testid="client-approval-badge"], [data-guide="draft-status"]:not(:has(~ [data-testid="client-approval-badge"]))',
    ),
  ],
  cExportPage: [press(1, 'exportPage'), see(2, 'copyHtml')],
  cHistory: [press(1, 'history'), seeAt(2, '[role="menu"] [role="menuitem"]')],
  cLivePage: [
    press(1, 'livePage'),
    seeAt(2, '[data-guide="live-page-period"]'),
    seeAt(3, '[data-guide="live-page-prompts"]'),
  ],
  cOwnRules: [press(1, 'rules'), see(2, 'writeRule'), see(3, 'saveRules')],
  cLibFilter: [press(1, 'madeIn'), press(2, 'createdWhen')],
  cLibLive: [at(1, ROW_MENU), press(1, 'draftStatus'), press(2, 'publishedDraft')],
  cLibSend: [at(1, TICK), press(2, 'sendMany'), seeAt(3, '[data-guide="bulk-send-pages"]')],
  cLibExport: [
    seeAt(1, '[data-guide="library-filters"]'),
    press(2, 'libraryExport'),
    see(2, 'libraryExcel'),
  ],
  cLibArchive: [at(1, ROW_MENU), press(1, 'archiveIt'), press(2, 'archivedTab')],
  cFaqPages: [press(1, 'noFaq'), seeAt(2, 'li[data-url]')],
  cFaqAdd: [press(1, 'faqAdd'), seeAt(2, 'textarea')],
  cFaqFile: [press(1, 'faqAnswers'), see(2, 'faqDownload'), seeAt(3, '[data-guide="faq-check"]')],
  cFaqResults: [press(1, 'faqResults'), seeAt(2, '[data-guide="faq-results"]'), see(3, 'faqAgain')],
  cSiteScore: [see(1, 'siteScore'), see(2, 'eeatCard'), see(3, 'auditCategories')],
  cScoreTime: [
    at(1, '[data-action="audit.range"][data-preset="30d"]'),
    see(2, 'scoreOverTime'),
    seeAt(3, '[data-action="audit.open_run"], [data-action="audit.run"]'),
  ],
  cAutoAudit: [at(1, '[data-action="audit.settings"]'), see(2, 'autoAudit'), see(3, 'autoEmail')],
  cAuditsLeft: [see(1, 'auditsLeft'), press(2, 'howItWorks')],
  cWeakPages: [see(1, 'firstScore'), seeAt(2, 'tbody tr td:nth-child(5)'), at(3, 'tbody a[href]')],
  cAuditFix: [at(1, 'tbody a[href]'), see(2, 'recommendations'), press(3, 'sendToAction')],
  cAimPage: [at(1, 'tbody a[href]'), see(2, 'targetPrompts'), see(3, 'aimHere')],
  cGoogleReady: [
    at(1, 'tbody a[href]'),
    see(2, 'googleReady'),
    seeAt(3, '[aria-controls^="google-check-"]'),
  ],
  cPagesAgain: [at(1, TICK), press(2, 'reauditPages'), seeAt(3, 'tbody tr td:nth-child(5)')],
  cTemplates: [
    press(1, 'byTemplate'),
    seeAt(2, '[data-guide="audit-template"]'),
    seeAt(3, '[data-guide="audit-template"]'),
  ],
  cPageWork: [
    at(1, '[data-slot="page-work-status"] button'),
    at(2, '[data-action="audit.view.board"]'),
    at(3, '[data-action="audit.board.open"]'),
  ],
  cPagePast: [at(1, 'tbody [aria-expanded="false"]'), seeAt(2, '[data-guide="audit-history"]')],
  cAuditPdf: [at(1, 'tbody a[href]'), press(2, 'savePdf')],
  cPagesFile: [seeAt(1, 'tbody [role="checkbox"]'), press(2, 'exportPages')],
  cRivalPage: [
    seeAt(1, 'input[type="url"]'),
    press(2, 'runAudit'),
    seeAt(3, '[data-guide="audit-score"]'),
  ],
  cIssueWhy: [see(1, 'auditPriority'), press(2, 'rivalCited'), press(3, 'noAiVisits')],
  cPinPages: [at(1, TICK), press(2, 'pinPages')],
  cSkipPages: [at(1, TICK), press(2, 'excludePages'), seeAt(3, '[data-guide="excluded-pages"]')],
  cRoad: [
    seeAt(1, '[data-slot="road-to-top"]'),
    seeAt(2, '[data-slot="road-to-top"] ol'),
    seeAt(3, '[data-slot="road-rung"]'),
  ],
  cGoalDates: [
    at(1, '[data-slot="competitors-filters"] [data-preset="30d"]'),
    press(2, 'seeOnVisibility'),
  ],
  cStanding: [
    at(1, '[data-slot="competitors-filters"] [data-preset="30d"]'),
    see(2, 'trackedCompetitors'),
    seeAt(3, '[data-slot="you-card"]'),
  ],
  cHeadPlatform: [
    at(1, '[data-slot="competitor-grid"] [role="button"]'),
    see(2, 'platformBreakdown'),
    seeAt(3, '[data-guide="platform-gaps"]'),
  ],
  cHeadGap: [
    at(1, '[data-slot="competitor-grid"] [role="button"]'),
    seeAt(2, '[data-guide="h2h-gaps"]'),
    at(3, '[data-action="competitors.gapCreateAction"]'),
  ],
  cHeadPrompts: [
    at(1, '[data-slot="competitor-grid"] [role="button"]'),
    see(1, 'byPromptList'),
    seeAt(2, '[data-action="competitors.searchPrompts"]'),
    at(3, '[data-guide="h2h-prompt"]'),
  ],
  cHeadWins: [
    at(1, '[data-slot="competitor-grid"] [role="button"]'),
    see(2, 'youWin'),
    seeAt(3, '[data-guide="h2h-wins"] > :first-child'),
  ],
  cRivalPages: [
    at(1, '[data-slot="competitor-grid"] [role="button"]'),
    see(2, 'rivalPages'),
    seeAt(3, '[data-guide="rival-page-events"]'),
  ],
  cRivalTone: [
    seeAt(1, '[data-slot="sentiment-key"]'),
    seeAt(2, '[data-slot="card-sentiment"]'),
    seeAt(3, '[data-slot="you-card"]'),
  ],
  cRivalTypes: [
    at(1, '[data-slot="card-actions"] button'),
    see(2, 'rivalType'),
    press(3, 'groupByType'),
  ],
  cRivalMerge: [
    see(1, 'trackedCompetitors'),
    seeAt(2, '[data-guide="merge-pick"]'),
    seeAt(3, '[role="dialog"] [data-slot="dialog-footer"] button:last-child'),
  ],
  cRivalRemove: [press(1, 'removeRival'), see(2, 'confirmRemove')],
  cRivalCsv: [
    at(1, '[data-slot="competitors-filters"] [data-preset="30d"]'),
    press(2, 'exportCsv'),
  ],
  cAdWhy: [
    press(1, 'adIdeas'),
    seeAt(2, '[data-slot="ads-opportunities"] tbody td:nth-child(2)'),
    at(3, '[data-action="ads.openOpportunity"]'),
  ],
  cAdDraft: [
    press(1, 'adIdeas'),
    at(1, '[data-action="ads.openOpportunity"]'),
    at(2, '[data-action="ads.createDrafts"]'),
    see(3, 'adBrief'),
  ],
  cAdAccount: [
    press(1, 'adAccounts'),
    see(1, 'connectAds'),
    seeAt(2, '#chatgpt-ads-key'),
    press(3, 'adCampaigns'),
  ],
  mSugFilter: [
    press(1, 'mAllSources'),
    at(2, '[data-slot="suggestion-stage-filter"]'),
    seeAt(3, '[data-slot="suggestions-search"]'),
  ],
  mSugData: [
    press(1, 'findNew'),
    at(1, '[data-action="suggestions.startData"]'),
    seeAt(2, '[data-slot="find-prompts-source"]'),
    at(3, '[data-action="suggestions.startFind"]'),
  ],
  mSugTopic: [
    press(1, 'findNew'),
    at(1, '[data-action="suggestions.openByTopic"]'),
    see(2, 'mHowMany'),
    press(3, 'mGenerate'),
  ],
  mSugKeywords: [
    press(1, 'findNew'),
    at(1, '[data-action="suggestions.openKeywords"]'),
    at(2, '[data-action="suggestions.groupKeywords"]'),
    at(3, '[data-action="suggestions.writeKeywordGroups"]'),
    press(4, 'mReviewKeywords'),
  ],
  mSugEdit: [
    at(1, '[data-guide="edit-idea"]'),
    seeAt(2, '[data-guide="idea-text"]'),
    at(3, '[data-guide="pick"]'),
  ],
  mSugAll: [at(1, '[data-slot="suggestions-toolbar"]'), press(2, 'mTrackAll'), see(3, 'mTrackOn')],
  mSugClean: [seeAt(1, '[data-guide="dismiss-idea"]'), press(2, 'mClearAll'), press(3, 'findNew')],
  mSugLanguage: [
    press(1, 'mIdeaLanguage'),
    seeAt(2, '[data-slot="combobox-list"], [data-slot="suggestions-language"]'),
    press(3, 'findNew'),
  ],
  mSugCsv: [at(1, '[data-slot="suggestions-toolbar"]'), at(2, '[data-action="export-csv"]')],
  mTopicMover: [at(1, '[data-preset="30d"]'), see(2, 'mTopMover'), see(3, 'mTrendColumn')],
  mTopicPage: [
    at(1, 'tbody a[href*="/prompts/topics/"]'),
    see(2, 'mTopicTrend'),
    see(3, 'mTopicRivals'),
    see(4, 'mWeak'),
  ],
  mTopicMap: [press(1, 'mMap'), seeAt(2, '[data-slot="topic-map"]'), press(3, 'mMapClear')],
  mTopicSort: [
    press(1, 'mTopicCitations'),
    at(2, 'th[aria-sort="ascending"] button, th[aria-sort="descending"] button'),
  ],
  mTopicIdeas: [
    see(1, 'mTopicIdeas'),
    at(2, '[data-action="topics.openTopicIdeas"]'),
    seeAt(
      3,
      '[data-discover-open], main:not(:has([data-discover-open])) [data-guide="topic-idea"]',
    ),
  ],
  mTopicCsv: [at(1, '[data-preset="30d"]'), at(2, '[data-action="export-csv"]')],
  mFanRepeat: [
    at(1, '[data-preset="30d"]'),
    press(2, 'highFrequency'),
    seeAt(3, '[data-guide="fanout-row"]'),
  ],
  mFanWords: [
    at(1, '[data-slot="fanout-words-toggle"]'),
    seeAt(2, '[data-slot="fanout-word"]'),
    at(3, '[data-slot="fanout-words"] [data-kind="dropped"]'),
  ],
  mFanEngine: [
    press(1, 'mAllEngines'),
    seeAt(2, '[data-guide="fanout-row"]'),
    see(3, 'mNotShared'),
  ],
  mFanCsv: [at(1, '[data-preset="30d"]'), press(2, 'exportCsv')],
  mTrafRead: [at(1, '[data-preset="30d"]'), see(2, 'mVisits'), see(3, 'mTopPlatform')],
  mTrafValue: [
    seeAt(1, '[data-slot="ai-value-section"]'),
    press(2, 'mByAssistant'),
    press(3, 'mByPage'),
  ],
  mTrafTrend: [
    press(1, 'mByPlatformTab'),
    seeAt(2, '[data-guide="traffic-trend"]'),
    press(3, 'mVsGoogle'),
  ],
  mTrafGoogle: [seeAt(1, '[data-guide="traffic-sources"] > :nth-child(3)'), press(2, 'mVsGoogle')],
  mTrafQuality: [
    see(1, 'mEngaged'),
    see(2, 'mPlatformsTable'),
    seeAt(3, '[data-tab-panel="overview"] thead th:nth-child(3)'),
  ],
  mTrafDeveloper: [press(1, 'install'), press(2, 'mEmailDev'), at(3, SNIPPET_CHECK)],
  mTrafExport: [at(1, '[data-preset="30d"]'), press(2, 'mExport'), press(3, 'mExcel')],
  mPagesTop: [at(1, '[data-preset="30d"]'), press(2, 'mAllPages'), see(3, 'mAiVisibility')],
  mPagesBroken: [
    press(1, 'mBrokenLinks'),
    see(2, 'mRedirectTo'),
    at(3, '[data-guide="page-lists"] [data-guide="table-export"]'),
  ],
  mPagesPrompts: [
    press(1, 'mTrafficNoPrompt'),
    press(2, 'mPageAddPrompts'),
    seeAt(3, '[role="dialog"] ul'),
  ],
  mPagesAudit: [press(1, 'noAiTraffic'), press(2, 'mAuditPage'), see(3, 'recommendations')],
  mPagesSend: [at(1, ROW_MENU), press(2, 'mSendAc'), at(3, 'a[href$="/dashboard/action-center"]')],
  mLedgerRead: [
    at(1, '[data-preset="30d"]'),
    seeAt(2, '[data-slot="ledger-flow"]'),
    // A store's strip has orders and no leads; a brand without orders, the other way round.
    seeAt(
      3,
      '[data-slot="ledger-flow"] [data-step="leads"], [data-slot="ledger-flow"] [data-step="orders"]',
    ),
  ],
  mLedgerFind: [press(1, 'mLedgerOrders'), press(2, 'mLedgerSources'), press(3, 'mLedgerSearch')],
  mLedgerThank: [
    press(1, 'mAddThankPage'),
    seeAt(2, '[data-slot="thank-you-add"] input'),
    press(3, 'mTestIt'),
  ],
  mLedgerPages: [
    see(1, 'mConvert'),
    seeAt(2, '[data-guide="converting-pages"]'),
    seeAt(3, '[data-guide="converting-pages"] tbody tr'),
  ],
  mLedgerProof: [
    see(1, 'mLedgerChanges'),
    seeAt(2, '[data-slot="change-revenue"] thead th:nth-child(3)'),
    at(3, '[data-slot="change-revenue"] [data-action="traffic.ledger.openAction"]'),
  ],
  mLedgerDeals: [
    seeAt(1, '[aria-labelledby="ai-pipeline-title"]'),
    see(2, 'mPipeline'),
    seeAt(3, '[data-guide="pipeline-engines"]'),
  ],
  mBotsConnect: [see(1, 'mWhichBots'), press(2, 'mBotNotSure'), press(3, 'mCreateConnection')],
  mBotsUpload: [
    seeAt(1, '[data-slot="bots-site-picker"], [data-slot="bots-waiting"]'),
    press(2, 'mUploadLog'),
  ],
  mBotsTypes: [at(1, '[data-preset="30d"]'), see(2, 'mBotTypes'), see(3, 'mBotSearch')],
  mBotsPages: [
    see(1, 'mBotPages'),
    seeAt(2, '[data-guide="bot-pages"] tbody tr'),
    seeAt(3, '[data-guide="bot-pages"]'),
  ],
  mBotsSend: [
    press(1, 'mServerError'),
    at(2, '[data-slot="stuck-row"] [aria-expanded]'),
    press(3, 'mStuckAdd'),
  ],
  mGoogleTaking: [at(1, '[data-preset="30d"]'), see(2, 'mTaking'), see(3, 'nextStep')],
  mGoogleUntracked: [see(1, 'mUntracked'), press(2, 'mTrackSearch')],
  mGoogleAnswers: [
    seeAt(1, '[data-guide="google-ai-answers"]'),
    press(2, 'mUploadReport'),
    seeAt(3, '[data-guide="gen-ai-figures"]'),
  ],
  mVisitsRead: [
    at(1, '[data-preset="30d"]'),
    seeAt(2, ROW),
    seeAt(3, '[data-tab-panel="visits"] thead th:nth-child(3)'),
  ],
  mVisitsCsv: [press(1, 'allPlatforms'), press(2, 'mExport'), press(3, 'mExcel')],
  mDashTemplate: [press(1, 'newDashboard'), press(2, 'mBoardTemplate'), press(3, 'editDashboard')],
  mDashFilter: [press(1, 'mDash30'), press(2, 'mDashTopics'), press(3, 'mDashPlatforms')],
  mDashArrange: [
    press(1, 'editDashboard'),
    seeAt(2, '[data-slot="widget-drag-handle"]'),
    seeAt(3, '[data-guide="widget-settings"], [data-guide="widget-dates"]'),
    at(4, '[data-action="dashboards.save"]'),
  ],
  simAsk: [press(1, 'simResults'), press(1, 'simMap'), at(2, '[data-action="earlyAccess.ask"]')],
  simStart: [
    press(1, 'simSetup'),
    press(1, 'simStart'),
    seeAt(2, '[data-slot="allowance"]'),
    press(3, 'simStart'),
  ],
  simPick: [
    press(1, 'simSetup'),
    press(1, 'simMissed'),
    at(2, 'main [role="checkbox"]'),
    press(3, 'simNext'),
  ],
  simQuestions: [
    press(1, 'simSetup'),
    press(1, 'simAddQ'),
    seeAt(2, 'main textarea'),
    see(3, 'simTrackNow'),
  ],
  simPersona: [
    press(1, 'simSetup'),
    press(1, 'simPersonas'),
    press(2, 'simEdit'),
    press(3, 'simSave'),
  ],
  simPage: [
    press(1, 'simSetup'),
    press(1, 'simFromPage'),
    seeAt(2, 'main input[type="url"]'),
    press(2, 'simRead'),
    press(3, 'simFind'),
  ],
  simReadIt: [press(1, 'simResults'), see(2, 'simWhy'), see(3, 'simFirst')],
  simWeak: [press(1, 'simResults'), press(2, 'simShow'), press(3, 'simOpen')],
  simTodo: [
    press(1, 'simResults'),
    press(1, 'simIdeas'),
    seeAt(2, '[data-slot="simulation-suggestion"]'),
    press(3, 'simOpen'),
  ],
  simWhatIf: [
    press(1, 'simResults'),
    press(1, 'simIf'),
    at(2, 'main [role="checkbox"]'),
    see(3, 'simNow'),
  ],
  simAgain: [
    press(1, 'simResults'),
    press(1, 'simHistory'),
    at(2, 'main [role="checkbox"]'),
    press(3, 'simRunAgain'),
  ],
  simCompare: [
    press(1, 'simResults'),
    press(1, 'simCompareBtn'),
    seeAt(2, '[data-slot="simulation-compared"]'),
  ],
  simFile: [press(1, 'simResults'), press(1, 'simDownload'), see(2, 'simShort')],
  simMapRead: [
    press(1, 'simMap'),
    press(2, 'simBehind'),
    at(3, 'main li button[aria-haspopup="dialog"]'),
  ],
  simMapTrack: [
    press(1, 'simMap'),
    press(1, 'simUntracked'),
    at(2, 'main [role="checkbox"]'),
    press(3, 'simTrack'),
  ],
  simMapRun: [
    press(1, 'simMap'),
    at(1, 'main [role="checkbox"]'),
    press(2, 'simSimulate'),
    press(3, 'simStart'),
  ],
  infPlatform: [
    at(1, '[data-creator-channel]:not([data-creator-channel="all"]):not([disabled])'),
    press(2, 'infOther'),
  ],
  infCites: [
    press(1, 'infOpen'),
    seeAt(2, '[data-creator-item]'),
    seeAt(3, '[data-creator-prompt]'),
  ],
  infRise: [press(1, 'infRising'), at(2, '[data-creator-follow]')],
  infJoin: [press(1, 'infOpen'), press(2, 'infJoinThem'), at(3, '[data-creator-other]')],
  infNews: [press(1, 'infFollowing'), press(2, 'infOpen')],
  infMonday: [
    press(1, 'infFollowing'),
    press(1, 'infTurnOn'),
    seeAt(2, '[data-slot="creators-monday"]'),
  ],
  infNote: [press(1, 'infFollowing'), press(1, 'infOpen'), seeAt(2, '[data-creator-note]')],
  infMove: [press(1, 'infContact'), at(1, '[data-creator-next]'), seeAt(2, '[data-creator-card]')],
  infCommunity: [
    press(1, 'infFollowing'),
    seeAt(2, '[data-creator]'),
    press(3, 'infContact'),
    press(3, 'infWrote'),
  ],
  infLive: [
    press(1, 'infContact'),
    press(1, 'infIsLive'),
    at(2, '[data-creator-column="live"] [data-creator-card] button'),
    press(3, 'infResults'),
  ],
  infChange: [
    press(1, 'infResults'),
    seeAt(2, '[data-creator-result]'),
    seeAt(3, '[data-creator-result] h2'),
  ],
  adNumbers: [
    press(1, 'adOverview'),
    seeAt(1, '[data-slot="ads-kpi"]'),
    seeAt(2, '[data-slot="ads-earn-or-pay"]'),
  ],
  adEarnIt: [
    press(1, 'adIdeas'),
    at(1, 'tr:has([data-decision="earn"]) [data-action="ads.openOpportunity"]'),
    press(2, 'adSend'),
  ],
  adChange: [
    press(1, 'adIdeas'),
    at(1, '[data-action="ads.overrideDecision"]'),
    at(2, '[data-action="ads.setDecision"]'),
  ],
  adSpend: [press(1, 'adCampaigns'), see(2, 'adPerConversion')],
  infFind: [press(1, 'infGap'), press(2, 'infOpen'), press(3, 'infFollow')],
  infWrite: [
    press(1, 'infFollowing'),
    press(1, 'infOpen'),
    seeAt(2, '[data-creator-page]'),
    press(3, 'infContact'),
    press(3, 'infWrote'),
  ],
  mDashNote: [
    press(1, 'editDashboard'),
    press(1, 'addWidget'),
    press(2, 'mTextNote'),
    at(3, '[data-action="dashboards.save"]'),
  ],
  mDashPublic: [
    at(1, '[data-slot="dashboards-toolbar"] [aria-haspopup="menu"]'),
    press(1, 'mPublicLink'),
    see(2, 'mAllowCsv'),
    at(3, '[data-action="dashboards.share.create"]'),
  ],
  mDashLinkOff: [
    at(1, '[data-slot="dashboards-toolbar"] [aria-haspopup="menu"]'),
    press(1, 'mPublicLink'),
    at(2, '[data-action="dashboards.share.revoke"]'),
  ],
  mDashDownload: [at(1, '[data-action="dashboards.csv"]'), at(2, '[data-action="card.saveImage"]')],
  mRepTemplate: [
    seeAt(1, '[data-slot="report-template-card"]'),
    at(2, '[data-action="reports.generateTemplate"]'),
    at(3, 'tbody button:not([aria-haspopup="menu"])'),
  ],
  mRepDates: [press(1, 'generateReport'), see(2, 'dateRange'), see(3, 'sections')],
  mRepPdf: [at(1, ROW_MENU), at(2, '[data-action="reports.downloadPdf"]')],
  mRepOff: [
    at(1, 'tbody button:not([aria-haspopup="menu"])'),
    press(1, 'share'),
    press(2, 'mTurnOffLink'),
  ],
  mRepName: [
    at(1, ROW_MENU),
    at(2, '[data-action="reports.rename"]'),
    at(3, '[data-action="reports.saveTitle"]'),
  ],
  mRepImpact: [at(1, '[data-action="reports.openImpact"]'), press(2, 'mImproved'), see(3, 'mLift')],
  mRepProof: [at(1, '[data-action="reports.openImpact"]'), press(2, 'mImpactExport')],
  mRepBrand: [
    press(1, 'mUploadLogo'),
    see(2, 'mCompanyName'),
    see(2, 'mMainColor'),
    at(3, '[data-guide="save-white-label"]'),
  ],
  mSchedLast: [see(1, 'mLastReport'), at(2, '[data-action="reports.openLastScheduled"]')],
  mSchedChange: [
    see(1, 'mReportSchedule'),
    at(2, '[data-action="reports.manageScheduled"]'),
    seeAt(3, '[data-action="agent.edit"], [data-action="schedule.when"]'),
  ],
  mChatReady: [see(1, 'mForYou'), at(2, '[data-action="home.runShortcut"]'), at(3, CHAT_BOX)],
  mChatRange: [
    at(1, '[data-action="composer.changeRange"]'),
    at(2, '[data-slot="range-choices"]'),
    at(3, CHAT_BOX),
  ],
  mChatRef: [at(1, '[data-action="composer.openRef"]'), see(2, 'mRef'), at(3, CHAT_BOX)],
  mChatFile: [
    at(1, '[data-action="composer.openPlus"]'),
    at(2, '[data-action="plusMenu.attachFiles"]'),
    at(3, CHAT_BOX),
  ],
  mChatImage: [
    at(1, '[data-action="composer.openPlus"]'),
    at(1, '[data-action="plusMenu.createImage"]'),
    at(2, CHAT_BOX),
    seeAt(3, '[data-slot="image-set"], [data-action="composer.send"]'),
  ],
  mChatTask: [
    at(1, CHAT_BOX),
    press(2, 'mSendToAc'),
    at(3, '[data-action="actionCenter.openInActions"]'),
  ],
  mChatMemory: [
    at(1, CHAT_BOX),
    seeAt(2, '[data-slot="agent-card"][data-kind="form"], [data-action="composer.send"]'),
    seeAt(3, '[data-action="memory.open"], [data-action="header.more"]'),
  ],
  mChatFind: [
    at(1, '[data-action="chatMenu.openAllChats"]'),
    at(2, '[data-action="allChats.search"]'),
    press(3, 'mArchived'),
  ],
  mChatTidy: [
    at(1, '[data-action="chatMenu.rowMore"]'),
    at(2, '[data-action="chat.pin"]'),
    at(3, '[data-action="chat.archive"]'),
  ],
  mChatShare: [
    at(1, '[data-action="chatMenu.rowMore"]'),
    at(2, '[data-action="chat.share"]'),
    seeAt(3, '[data-action="chat.share"], [data-action="chatMenu.rowMore"]'),
  ],
  mChatExport: [at(1, '[data-action="chatMenu.rowMore"]'), at(2, '[data-action="chat.export"]')],
  mPanelChart: [
    at(1, '[data-action="page.askAboutThis"]'),
    seeAt(2, '[data-slot="composer-context"]'),
    at(3, CHAT_BOX),
  ],
  mPanelSize: [
    press(1, 'askAnsvisor'),
    at(1, '[data-action="panel.size"]'),
    press(2, 'mWide'),
    at(3, '[data-action="panel.openFullPage"]'),
  ],
  mPanelBack: [
    press(1, 'askAnsvisor'),
    at(1, '[data-action="panel.history"]'),
    at(2, '[data-action="panel.openChat"]'),
    at(3, '[data-action="panel.newChat"]'),
  ],
  mInboxDaily: [
    press(1, 'mDaily'),
    at(2, '[data-action="inbox.openItem"][data-suggestion]'),
    press(3, 'mNotNow'),
  ],
  mInboxRuns: [
    press(1, 'mRuns'),
    seeAt(
      2,
      '[data-guide="inbox-dot-failed"], [role="tabpanel"]:not(:has([data-guide="inbox-dot-failed"])) [data-guide="inbox-dot"]',
    ),
    at(3, '[data-action="inbox.openItem"]'),
  ],
  mInboxOutside: [
    press(1, 'mNeedsYou'),
    seeAt(2, '[data-slot="inbox-outside-email"]'),
    at(3, '[data-action="inbox.sendOutsideEmail"]'),
  ],
  mSkillFind: [
    at(1, '[data-action="skills.search"]'),
    press(2, 'mSkillContent'),
    at(3, '[data-action="skills.details"]'),
  ],
  mSkillRepeat: [
    at(1, '[data-action="skills.schedule"]'),
    seeAt(2, '[data-slot="agent-card"][data-kind="form"], [data-action="composer.send"]'),
    at(3, '[data-action="formCard.submit"]'),
  ],
  mSkillToAgent: [
    at(1, '[data-action="skills.createAgent"]'),
    seeAt(
      2,
      '[data-slot="agent-form-triggers"], [role="radiogroup"]:has([data-action="agentNew.mode"]), [data-action="agentNew.next"]',
    ),
    at(3, '[data-action="agentNew.turnOn"]'),
  ],
  mSkillOwn: [
    at(1, '[data-action="skills.newSkill"]'),
    at(1, '[data-action="skills.create"]'),
    seeAt(2, '[data-action="composer.input"]'),
    seeAt(
      3,
      '[data-slot="agent-card"][data-tone="needsYou"], [data-slot="agent-card"][data-tone="click"], [data-action="composer.send"]',
    ),
  ],
  mSkillLibrary: [
    press(1, 'mLibrary'),
    at(2, '[data-action="skills.library.search"]'),
    at(3, '[data-action="skills.library.add"]'),
  ],
  mAgentStart: [
    see(1, 'mStartHere'),
    seeAt(2, '[data-slot="preset-card"]'),
    at(3, '[data-action="agents.startHereUse"]'),
  ],
  mAgentFind: [
    press(1, 'readyToUse'),
    at(2, '[data-action="agents.readyFilter"]'),
    at(3, '[data-action="agents.usePreset"]'),
  ],
  mAgentAsk: [
    at(1, '[data-action="agents.askChat"]'),
    seeAt(2, '[data-action="composer.input"]'),
    seeAt(
      3,
      '[data-slot="agent-card"][data-tone="needsYou"], [data-slot="agent-card"][data-tone="click"], [data-action="composer.send"]',
    ),
  ],
  mAgentOwn: [
    at(1, '[data-action="agents.new"]'),
    at(1, '[data-action="agentNew.pickSkill"]'),
    press(2, 'mNextForm'),
    press(3, 'askFirst'),
    press(4, 'turnOn'),
  ],
  mAgentSignal: [
    press(1, 'mYourAgents'),
    at(1, '[data-action="agents.open"]'),
    seeAt(
      2,
      '[data-action="agentNew.addTrigger"], [data-action="agentNew.next"], [data-action="agent.edit"]',
    ),
    at(3, '[role="radiogroup"]:has([data-action="agentNew.trigger"])'),
  ],
  mAgentRuns: [
    press(1, 'mYourAgents'),
    at(1, '[data-action="agents.open"]'),
    see(2, 'mHistory'),
    at(3, '[data-action="agent.openRunRow"]'),
  ],
  mAgentPause: [
    press(1, 'mYourAgents'),
    at(2, '[data-action="agents.run"]'),
    at(3, '[data-action="agents.pauseResume"]'),
  ],
  mJobLast: [seeAt(1, '[data-slot="scheduled-row"]'), press(2, 'mJobLast'), press(3, 'mJobRun')],
  mJobEdit: [
    at(1, '[data-action="schedule.open"]'),
    at(2, '[data-action="schedule.prompt"]'),
    at(3, '[data-action="schedule.save"]'),
  ],
  mJobChanged: [
    at(1, '[data-action="schedule.open"]'),
    press(2, 'mOnlyChanged'),
    at(3, '[data-action="schedule.save"]'),
  ],
  mJobOutside: [
    at(1, '[data-action="schedule.open"]'),
    at(2, '[data-action="schedule.outside"]'),
    at(3, '[data-action="schedule.save"]'),
  ],
  mFileOpen: [at(1, '[data-action="files.search"]'), at(2, '[data-action="files.open"]')],
  mFileFormat: [at(1, '[data-action="files.download"]'), at(2, '[role="menu"]')],
  mFileSource: [see(1, 'mFromChat'), at(2, '[data-action="files.openSourceChat"]')],
  mSetMode: [
    seeAt(1, '[role="radiogroup"]:has([data-action="chatSettings.defaultMode"])'),
    seeAt(2, '[role="radiogroup"]:has([data-action="chatSettings.defaultMode"])'),
  ],
  mSetNotify: [see(1, 'mNotifyMe'), at(2, '[data-action="chatSettings.notifyChannel"]')],
  mSetPages: [see(1, 'mEveryPage'), at(2, '[data-action="chatSettings.toggleAskChatEverywhere"]')],
  mSetActivity: [
    see(1, 'mActivity'),
    seeAt(2, '[data-guide="activity-filters"]'),
    press(3, 'mActExport'),
  ],
  mSetCan: [
    see(1, 'mWhatChatCan'),
    seeAt(2, '[data-guide="capability-search"]'),
    seeAt(3, 'thead tr'),
  ],
  mSetPolicy: [
    see(1, 'mPolicy'),
    seeAt(2, '[data-guide="tool-policy"]'),
    seeAt(3, '[data-guide="send-policy"]'),
  ],
  mMcpRights: [see(1, 'mConnectedApps'), seeAt(2, '[data-guide="app-marks"] > :last-child')],
  mMcpOff: [see(1, 'mConnectedApps'), press(2, 'mDisconnect')],
  mPortWork: [press(1, 'mWork'), see(2, 'mDecision'), press(3, 'mStuckFirst')],
  mPortGroup: [
    at(1, '[data-action="portfolio.details"]'),
    see(2, 'mClient'),
    see(2, 'mOwner'),
    at(3, '[data-action="portfolio.details.save"]'),
  ],
  mPortFilter: [
    seeAt(1, '[data-action="portfolio.details"]'),
    press(2, 'mAllClients'),
    press(3, 'mAnyone'),
  ],
  mPortReport: [
    at(1, '[data-action="portfolio.select"]'),
    at(2, '[data-action="portfolio.bulk.report"]'),
    seeAt(3, '[role="dialog"] ul:has([data-brand])'),
  ],
  mPortPause: [
    at(1, '[data-action="portfolio.select"]'),
    at(2, '[data-action="portfolio.bulk.pause"]'),
  ],
  mBrandNames: [press(1, 'openIt'), see(2, 'mOtherNames'), press(3, 'saveBrand')],
  mBrandDomains: [
    press(1, 'openIt'),
    press(1, 'mDomains'),
    seeAt(2, '[data-guide="add-domain"]'),
    seeAt(3, '[data-guide="brand-domains"]'),
  ],
  mBrandRivals: [
    press(1, 'openIt'),
    press(1, 'mRivalsTab'),
    see(2, 'mAddRival'),
    seeAt(3, '[data-guide="brand-rivals"]'),
  ],
  mBrandFacts: [
    press(1, 'openIt'),
    press(1, 'mFacts'),
    seeAt(2, '[data-guide="brand-fact"]'),
    press(3, 'mApproveFact'),
  ],
  mBrandRules: [
    press(1, 'openIt'),
    see(1, 'mRules'),
    seeAt(2, '[data-guide="content-rules"]'),
    press(3, 'mSaveRules'),
  ],
  mBrandTime: [press(1, 'openIt'), see(2, 'mTrackTime')],
  mBrandLogo: [press(1, 'openIt'), see(2, 'mBrandLogo')],
  mBrandPeople: [press(1, 'openIt'), press(2, 'mPeopleTab')],
  mBrandAdd: [
    press(1, 'mAddBrand'),
    seeAt(2, '[data-guide="new-brand"]'),
    seeAt(3, '[data-guide="new-brand-topics"]'),
  ],
  mBrandPause: [press(1, 'openIt'), press(2, 'mPauseTracking'), see(3, 'mResumeTracking')],
  mIntFind: [
    at(1, 'main input[type="search"]'),
    press(2, 'mCmsTab'),
    at(3, '[data-integration-tile]'),
  ],
  mIntStatus: [
    press(1, 'mConnected'),
    seeAt(2, '[data-integration-tile] [data-slot="integration-status"]'),
    seeAt(3, '[data-filter="all"]'),
  ],
  mIntAnalytics: [
    at(1, '[data-integration-tile="google-analytics"]'),
    press(2, 'connect'),
    see(3, 'mPropMap'),
  ],
  mIntProperty: [
    press(1, 'googleConsole'),
    see(2, 'mPropMap'),
    seeAt(3, '[data-guide="property-rows"]'),
  ],
  mIntOwnGoogle: [
    press(1, 'googleConsole'),
    see(1, 'mGooglePer'),
    press(2, 'mGoogleChange'),
    seeAt(3, '[data-guide="brand-google"]'),
  ],
  mIntCms: [
    press(1, 'mCmsTab'),
    at(1, '[data-integration-tile="wordpress"]'),
    press(2, 'connect'),
    seeAt(3, 'a[href$="/dashboard/content"]'),
  ],
  mIntWebflow: [
    press(1, 'mCmsTab'),
    at(1, '[data-integration-tile="webflow"]'),
    seeAt(2, '[data-integration-panel="webflow"] form'),
    see(3, 'mCollection'),
  ],
  mIntSlack: [
    at(1, '[data-integration-tile="slack"]'),
    press(1, 'mConnectSlack'),
    see(2, 'mChannel'),
    see(3, 'mDrops'),
    press(4, 'mSlackTest'),
  ],
  mIntCatalog: [
    press(1, 'mCatalog'),
    press(1, 'mAddFeed'),
    press(2, 'mUploadCatalog'),
    see(3, 'mTopicCats'),
  ],
  mIntStore: [
    press(1, 'mStoresTab'),
    seeAt(2, '[data-integration-panel="product-catalog"], [data-integration-tile]'),
    see(3, 'mSyncNow'),
  ],
  mIntHubspot: [
    at(1, '[data-integration-tile="hubspot"]'),
    press(1, 'mConnectHubspot'),
    see(2, 'mMarkContacts'),
    see(3, 'mHubPages'),
  ],
  mIntSheets: [
    at(1, '[data-integration-tile="google-sheets"]'),
    seeAt(2, 'a[href$="/dashboard/prompts"]'),
    seeAt(3, '[data-integration-panel="google-sheets"]'),
  ],
  mIntDocs: [
    at(1, '[data-integration-tile="google-docs"]'),
    seeAt(2, '[data-integration-panel="google-docs"]'),
    seeAt(3, 'a[href$="/dashboard/content"]'),
  ],
  mIntWebhook: [
    press(1, 'mWebhook'),
    seeAt(2, '#webhook-url'),
    press(3, 'mWebhookTest'),
    press(4, 'mWebhookLog'),
  ],
  mIntIndex: [
    press(1, 'mCmsTab'),
    at(1, '[data-integration-tile="indexnow"]'),
    press(2, 'mIndexSetUp'),
    press(3, 'mIndexCheck'),
  ],
  mIntReporting: [
    press(1, 'mReportingTab'),
    at(2, '[data-built-in] a'),
    seeAt(3, '[data-built-in]'),
  ],
  mIntBuilder: [
    press(1, 'mBuildersTab'),
    at(2, 'button[data-built-in]'),
    seeAt(3, '[data-ai-builder] ol'),
  ],
  mIntWarehouse: [
    at(1, '[data-integration-tile="warehouse-export"]'),
    seeAt(
      2,
      '[data-slot="warehouse-dialog"] section:nth-of-type(2), [data-slot="warehouse-not-connected"] button, [data-slot="warehouse-locked"]',
    ),
    press(3, 'mWarehouseTest'),
  ],
  mTeamBrands: [
    at(1, '[data-guide="edit-brands"]'),
    at(2, '[role="dialog"] [role="radio"]:nth-child(2)'),
    seeAt(3, '[role="dialog"] fieldset ul'),
  ],
  mTeamRole: [
    seeAt(1, '[data-slot="team-members"] tbody'),
    at(2, 'tbody td:nth-child(2) [role="combobox"]'),
  ],
  mTeamRequests: [
    press(1, 'mRequests'),
    seeAt(
      2,
      '[aria-labelledby="chat-access-requests"] > ul > li, [aria-labelledby="chat-access-requests"] > p',
    ),
    press(3, 'mApproveReq'),
  ],
  mTeamGroups: [
    press(1, 'mTeams'),
    press(1, 'mNewTeam'),
    seeAt(2, '[data-guide="team-form"]'),
    at(3, '[role="dialog"] [data-slot="dialog-footer"] button:last-child'),
  ],
  mRolesSwitch: [see(1, 'mSwitchPublish'), see(2, 'mSwitchFull')],
  mRolesCustom: [press(1, 'mNewRole'), see(2, 'mBasedOn'), press(3, 'mCreateRole')],
  mMenuPreview: [
    seeAt(
      1,
      '[data-slot="menu-roles"] tr[data-section] td:nth-child(3) [role="checkbox"]:not([data-disabled])',
    ),
    see(2, 'mPreview'),
  ],
  mMenuPerson: [press(1, 'people'), press(2, 'mCustomize')],
  mMenuWho: [press(1, 'mWhoCan'), seeAt(2, 'main [role="switch"]')],
  mNotBrand: [see(1, 'mForBrand'), see(2, 'mMonthly'), press(3, 'saveEmails')],
  mNotScore: [
    see(1, 'mScoreAlert'),
    see(2, 'mAlertBelow'),
    at(3, '[data-guide="save-score-alert"]'),
  ],
  mNotChange: [see(1, 'mChangeAlerts'), see(2, 'mWatchRivals')],
  mNotClient: [
    see(1, 'mOutsideMail'),
    see(2, 'mRecipients'),
    seeAt(3, '[data-guide="outside-options"]'),
  ],
  mNotOff: [press(1, 'mAllOff'), press(2, 'saveEmails')],
  mBillUsage: [see(1, 'mAiUsage'), press(2, 'mWhatUsed')],
  mBillPlans: [press(1, 'mPlans'), seeAt(2, '[data-guide="plan-cards"]')],
  mBillInvoice: [press(1, 'mInvoices'), press(2, 'mManageBilling')],
  mApiClient: [
    press(1, 'newKey'),
    see(2, 'mClientTitle'),
    press(2, 'mCopySetup'),
    seeAt(3, '[data-slot="mcp-connect-where"]'),
  ],
  mApiEndpoint: [see(1, 'mEndpoint'), at(2, '[data-guide="copy-endpoint"]')],
  mApiRevoke: [seeAt(1, '[data-guide="api-keys-list"]'), press(2, 'mRevoke')],
};

/** The topics done somewhere else than where the Guide says they are found. */
const STARTS: Readonly<Record<string, string>> = {
  own: '/dashboard/prompts/tracked',
  skillRun: '/dashboard/chat',
  jobMake: '/dashboard/chat',
};

const TOPICS = new Map(
  topicsOf(Object.keys(GUIDE_TOPICS)).map(({ rowId, topic }) => [topic.id, { rowId, topic }]),
);

/** The page a topic is done on; none when it can't be done together. */
export const walkStart = (id: string): string | undefined =>
  GUIDE_WALKS[id] && (STARTS[id] ?? TOPICS.get(id)?.topic.href);

/** The topic after one in its tab, to offer at its end. */
export function topicAfter(id: string): string | undefined {
  const row = GUIDE_TOPICS[TOPICS.get(id)?.rowId ?? ''] ?? [];
  const next = row[row.findIndex((topic) => topic.id === id) + 1]?.id;
  return next && walkStart(next) ? next : undefined;
}
