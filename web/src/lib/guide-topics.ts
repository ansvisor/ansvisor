/**
 * The Guide's how-to topics (the owner, 27 Dec 2026): under a tab of an
 * area, the things people do there, each in a few short steps with
 * what it is good for. The words are `guide.topics.{id}` in the messages:
 * `title`, `s1` to `s{steps}` and `why`. A step names a button as `{addPrompt}`,
 * which is read from the button's own message (GUIDE_NAMES), so the Guide always
 * calls it what the screen does, in every language.
 */

export type GuideClipId = 'answer' | 'pause' | 'own' | 'why' | 'ask' | 'action' | 'draft' | 'audit';

export interface GuideTopic {
  id: string;
  /** How many steps its words have. */
  steps: number;
  /** Where "Try it" goes; none for what opens from the area's own button. */
  href?: string;
  /** Only admins and managers can do it. */
  manage?: boolean;
  /** The short clip that shows it. */
  clip?: GuideClipId;
}

export interface GuideTopicGroup {
  /** Its name: `guide.topicGroups.{id}`. */
  id: string;
  topics: GuideTopic[];
}

const TRACKED = '/dashboard/prompts/tracked';
const SUGGESTIONS = '/dashboard/prompts/suggestions';
const TOPICS = '/dashboard/prompts/topics';
const FANOUTS = '/dashboard/prompts/fan-outs';
const OVERVIEW = '/dashboard/insights';
const MENTIONS = '/dashboard/mentions';
const CITATIONS = '/dashboard/citations';
const CHAT = '/dashboard/chat';
const COMPETITORS = '/dashboard/competitors';
const TRAFFIC = '/dashboard/traffic';
const ACTIONS = '/dashboard/action-center';
const CONTENT = '/dashboard/content';
const AUDIT = '/dashboard/audit';
const REPORTS = '/dashboard/reports';

/** Opens Add Prompt on Bulk import, on Tracked. */
export const ADD_LIST_HREF = `${TRACKED}?add=bulk`;

/** By the id of the tab's own row in the Guide (lib/guide.ts). */
export const GUIDE_TOPICS: Readonly<Record<string, GuideTopicGroup[]>> = {
  tracked: [
    {
      id: 'start',
      topics: [
        { id: 'auto', steps: 3, href: TRACKED },
        { id: 'own', steps: 4, href: ADD_LIST_HREF, manage: true, clip: 'own' },
        { id: 'data', steps: 3, href: OVERVIEW },
      ],
    },
    {
      id: 'control',
      topics: [
        { id: 'pause', steps: 4, href: TRACKED, manage: true, clip: 'pause' },
        { id: 'weekly', steps: 3, href: TRACKED, manage: true },
        { id: 'loc', steps: 4, href: TRACKED, manage: true },
      ],
    },
    {
      id: 'organize',
      topics: [
        { id: 'search', steps: 3, href: TRACKED },
        { id: 'perf', steps: 4, href: TRACKED },
        { id: 'tags', steps: 3, href: TRACKED, manage: true },
        { id: 'board', steps: 3, href: TRACKED, manage: true },
        { id: 'cols', steps: 3, href: TRACKED },
        { id: 'focus', steps: 3, href: TRACKED },
      ],
    },
    {
      id: 'results',
      topics: [
        { id: 'answer', steps: 4, href: TRACKED, clip: 'answer' },
        { id: 'demand', steps: 3, href: TRACKED },
      ],
    },
    {
      id: 'download',
      topics: [
        { id: 'csv', steps: 2, href: TRACKED },
        { id: 'all', steps: 4, href: OVERVIEW },
      ],
    },
  ],
  suggestions: [
    {
      id: 'howTo',
      topics: [
        { id: 'find', steps: 3, href: SUGGESTIONS, manage: true },
        { id: 'newTopic', steps: 3, href: SUGGESTIONS, manage: true },
      ],
    },
  ],
  topics: [
    {
      id: 'howTo',
      topics: [
        { id: 'topicRead', steps: 4, href: TOPICS },
        { id: 'topicManage', steps: 3, href: TOPICS, manage: true },
      ],
    },
  ],
  fanouts: [
    {
      id: 'howTo',
      topics: [
        { id: 'fanoutRead', steps: 2, href: FANOUTS },
        { id: 'fanoutUse', steps: 3, href: FANOUTS, manage: true },
      ],
    },
  ],
  overview: [
    {
      id: 'place',
      topics: [
        { id: 'score', steps: 3, href: OVERVIEW },
        { id: 'compare', steps: 3, href: OVERVIEW },
        { id: 'platform', steps: 3, href: OVERVIEW },
      ],
    },
    {
      id: 'act',
      topics: [
        { id: 'why', steps: 3, href: OVERVIEW, clip: 'why' },
        { id: 'next', steps: 3, href: OVERVIEW },
      ],
    },
  ],
  mentions: [
    {
      id: 'read',
      topics: [
        { id: 'skip', steps: 3, href: MENTIONS },
        { id: 'say', steps: 3, href: MENTIONS },
      ],
    },
    {
      id: 'act',
      topics: [
        { id: 'fix', steps: 3, href: MENTIONS, manage: true },
        { id: 'share', steps: 2, href: MENTIONS },
      ],
    },
  ],
  citations: [
    {
      id: 'read',
      topics: [
        { id: 'pages', steps: 3, href: CITATIONS },
        { id: 'decay', steps: 3, href: CITATIONS },
      ],
    },
    {
      id: 'act',
      topics: [
        { id: 'gaps', steps: 3, href: CITATIONS },
        { id: 'google', steps: 3, href: CITATIONS },
      ],
    },
  ],
  products: [
    {
      id: 'howTo',
      topics: [{ id: 'productShelf', steps: 3, href: '/dashboard/shopping' }],
    },
  ],
  home: [
    {
      id: 'howTo',
      topics: [
        { id: 'chatAsk', steps: 3, href: CHAT, clip: 'ask' },
        { id: 'chatMode', steps: 3, href: CHAT },
        { id: 'chatPage', steps: 3, href: CHAT },
      ],
    },
  ],
  panel: [
    {
      id: 'howTo',
      topics: [{ id: 'panelAsk', steps: 3, href: OVERVIEW }],
    },
  ],
  inbox: [
    {
      id: 'howTo',
      topics: [{ id: 'inboxOk', steps: 2, href: `${CHAT}/inbox` }],
    },
  ],
  skills: [
    {
      id: 'howTo',
      topics: [{ id: 'skillRun', steps: 3, href: `${CHAT}/skills` }],
    },
  ],
  agents: [
    {
      id: 'howTo',
      topics: [{ id: 'agentOn', steps: 3, href: '/dashboard/agents', manage: true }],
    },
  ],
  jobs: [
    {
      id: 'howTo',
      topics: [{ id: 'jobMake', steps: 3, href: `${CHAT}/scheduled` }],
    },
  ],
  nextGoal: [
    {
      id: 'howTo',
      topics: [{ id: 'passRival', steps: 3, href: COMPETITORS }],
    },
  ],
  headToHead: [
    {
      id: 'howTo',
      topics: [
        { id: 'headCompare', steps: 3, href: COMPETITORS },
        { id: 'rivalAdd', steps: 2, href: COMPETITORS, manage: true },
      ],
    },
  ],
  tOverview: [
    {
      id: 'howTo',
      topics: [{ id: 'trafficConnect', steps: 3, href: TRAFFIC, manage: true }],
    },
  ],
  tPages: [
    {
      id: 'howTo',
      topics: [{ id: 'trafficPages', steps: 3, href: `${TRAFFIC}?tab=pages` }],
    },
  ],
  tLedger: [
    {
      id: 'howTo',
      topics: [{ id: 'ledgerOn', steps: 3, href: `${TRAFFIC}?tab=conversions`, manage: true }],
    },
  ],
  tBots: [
    {
      id: 'howTo',
      topics: [{ id: 'botsStuck', steps: 3, href: `${TRAFFIC}?tab=bots` }],
    },
  ],
  dashboards: [
    {
      id: 'howTo',
      topics: [{ id: 'dashMake', steps: 3, href: '/dashboard/dashboards' }],
    },
  ],
  generated: [
    {
      id: 'howTo',
      topics: [
        { id: 'reportMake', steps: 3, href: REPORTS },
        { id: 'reportShare', steps: 3, href: REPORTS, manage: true },
      ],
    },
  ],
  playbook: [
    {
      id: 'howTo',
      topics: [{ id: 'routePick', steps: 3, href: `${ACTIONS}/playbook`, manage: true }],
    },
  ],
  today: [
    {
      id: 'howTo',
      topics: [{ id: 'todayStart', steps: 3, href: `${ACTIONS}/today` }],
    },
  ],
  actions: [
    {
      id: 'howTo',
      topics: [{ id: 'actionDo', steps: 4, href: `${ACTIONS}/actions`, clip: 'action' }],
    },
  ],
  signals: [
    {
      id: 'howTo',
      topics: [{ id: 'signalRead', steps: 3, href: `${ACTIONS}/signals` }],
    },
  ],
  opportunities: [
    {
      id: 'howTo',
      topics: [{ id: 'draftStart', steps: 4, href: CONTENT, clip: 'draft' }],
    },
  ],
  plan: [
    {
      id: 'howTo',
      topics: [{ id: 'planTop', steps: 3, href: `${CONTENT}/plan` }],
    },
  ],
  calendar: [
    {
      id: 'howTo',
      topics: [{ id: 'calDay', steps: 2, href: `${CONTENT}/calendar` }],
    },
  ],
  editor: [
    {
      id: 'howTo',
      topics: [{ id: 'editorSend', steps: 3, href: `${CONTENT}/editor`, manage: true }],
    },
  ],
  faqs: [
    {
      id: 'howTo',
      topics: [{ id: 'faqMake', steps: 4, href: `${CONTENT}/faqs`, manage: true }],
    },
  ],
  aOverview: [
    {
      id: 'howTo',
      topics: [{ id: 'auditRun', steps: 4, href: `${AUDIT}?tab=pages`, clip: 'audit' }],
    },
  ],
  aPages: [
    {
      id: 'howTo',
      topics: [{ id: 'auditRead', steps: 3, href: `${AUDIT}?tab=pages` }],
    },
  ],
  aIssues: [
    {
      id: 'howTo',
      topics: [{ id: 'issuesBatch', steps: 3, href: `${AUDIT}?tab=issues` }],
    },
  ],
  mcp: [
    {
      id: 'howTo',
      topics: [{ id: 'mcpConnect', steps: 3 }],
    },
  ],
};

/** Every topic of the tabs given, in order. */
export const topicsOf = (rowIds: readonly string[]): { rowId: string; topic: GuideTopic }[] =>
  rowIds.flatMap((rowId) =>
    (GUIDE_TOPICS[rowId] ?? []).flatMap((group) => group.topics.map((topic) => ({ rowId, topic }))),
  );

/** What a step calls each thing on the screen: the message the screen itself shows. */
export const GUIDE_NAMES: Readonly<Record<string, string>> = {
  addPrompt: 'prompts.header.addPrompt',
  bulkImport: 'prompts.addDialog.bulk',
  topic: 'prompts.bulkImport.topic',
  tags: 'prompts.bulkTags.bulkButton',
  isNew: 'prompts.bulkImport.status.valid',
  duplicate: 'prompts.bulkImport.status.duplicate',
  overLimit: 'prompts.bulkImport.status.over_limit',
  trackOn: 'prompts.bulkImport.platforms',
  importIt: 'prompts.bulkImport.import',
  pauseTracking: 'prompts.rowMenu.pause',
  pause: 'prompts.bulkBar.pause',
  resume: 'prompts.bulkBar.resume',
  frequency: 'prompts.frequency.bulkButton',
  daily: 'prompts.frequency.daily',
  weekly: 'prompts.frequency.weekly',
  locations: 'prompts.locations.locations',
  addLocations: 'prompts.addLocations.bulkAdd',
  planUsage: 'prompts.addLocations.usage',
  performance: 'prompts.performance.label',
  best: 'prompts.performance.best',
  good: 'prompts.performance.good',
  late: 'prompts.performance.late',
  missing: 'prompts.performance.missing',
  lost: 'prompts.performance.lost',
  won: 'prompts.performance.won',
  choose: 'insights.funnel.stage.choose.name',
  addTags: 'prompts.bulkTags.bulkAdd',
  board: 'prompts.board.layout',
  toDo: 'prompts.workStatus.todo',
  inProgress: 'prompts.workStatus.in_progress',
  done: 'prompts.workStatus.done',
  columns: 'prompts.columns.picker.title',
  focusMode: 'prompts.focusMode.enter',
  seeAnswers: 'prompts.positionsSheet.seeAnswers',
  fullPage: 'prompts.detail.group.openFullPage',
  demand: 'prompts.columns.labels.volume',
  competition: 'prompts.columns.labels.competition',
  exportCsv: 'common.exportCsv',
  visibility: 'nav.insights',
  exportMenu: 'insights.answerExport.menu.button',
  exportAll: 'insights.answerExport.menu.all',
  startExport: 'insights.answerExport.start',
  findNew: 'prompts.suggestions.newSuggestions',
  newTopics: 'prompts.suggestions.views.topics',
  bestPerformer: 'topics.kpi.bestPerformer',
  biggestGap: 'topics.kpi.biggestGap',
  topCompetitor: 'topics.columns.topCompetitor',
  manageTopics: 'topics.manageTopics',
  byPrompt: 'prompts.fanout.byPrompt',
  highFrequency: 'prompts.fanout.highFrequency',
  words: 'prompts.fanout.words.title',
  onSite: 'prompts.fanout.words.col.onSite',
  create: 'prompts.fanout.words.create',
  seeKpiAnswers: 'insights.kpi.seeAnswers',
  formulas: 'insights.formulas.button',
  leaderboard: 'insights.leaderboard.title',
  rivals: 'insights.rivals.title',
  shareOfVoice: 'insights.rivals.metric.shareOfVoice',
  position: 'insights.rivals.metric.position',
  chosenFirst: 'insights.rivals.metric.chosenFirst',
  rivalFirst: 'insights.chosenFirst.behind',
  byPlatform: 'insights.platforms.title',
  change: 'insights.platforms.change',
  aiModel: 'common.aiModel',
  moved: 'insights.whyChanged.title',
  askWhy: 'brandVisibility.askWhy',
  showSuggestions: 'insights.firstMoves.show',
  nextGoal: 'guide.nextGoal',
  firstMoves: 'insights.firstMoves.title',
  buildPlan: 'insights.firstMoves.buildPlan',
  createContent: 'insights.firstMoves.createContent',
  reviewTrack: 'insights.opportunities.reviewTrack',
  summary: 'mentions.tabs.overview',
  saysAboutYou: 'mentions.overview.says.title',
  praise: 'mentions.overview.says.group.positive',
  neutral: 'mentions.overview.says.group.neutral',
  criticism: 'mentions.overview.says.group.negative',
  answers: 'mentions.tabs.mentions',
  fix: 'mentions.overview.says.fix',
  actionCenter: 'nav.actionCenter',
  copySummary: 'mentions.export.copySummary',
  sources: 'citations.tabs.sources',
  urls: 'citations.tabUrls',
  you: 'common.sourceBrand',
  competitors: 'common.sourceCompetitors',
  thirdParty: 'common.sourceThirdParty',
  decay: 'citations.decay.tab',
  yours: 'citations.decay.filter.you',
  gaps: 'citations.page.tabGaps',
  outreach: 'citations.page.tabOutreach',
  googleVsAi: 'citations.googleVsAi.tab',
  tracked: 'prompts.header.view.tracked',
  askFirst: 'chatComposer.mode.ask_first',
  auto: 'chatComposer.mode.auto',
  fullAuto: 'chatComposer.mode.full_auto',
  addPage: 'chatPagePicker.add',
  approve: 'agentic.approvalCard.approve',
  skip: 'agentic.approvalCard.skip',
  editStep: 'agentic.approvalCard.edit',
  askAnsvisor: 'chatPanel.askChat',
  run: 'chatSkills.page.run',
  readyToUse: 'chatAgents.center.tabs.ready',
  useAgent: 'chatAgents.ready.use',
  turnOn: 'chatAgents.form.turnOn',
  createSchedule: 'chatSchedules.card.submit',
  when: 'chatSchedules.card.when',
  deliverTo: 'chatSchedules.card.deliver',
  fastest: 'competitors.goal.fastest',
  planToPass: 'competitors.goal.plan',
  trackedCompetitors: 'competitors.trackedCompetitors',
  addCompetitor: 'competitors.addCompetitor',
  suggestCompetitors: 'competitors.suggestCompetitors',
  dataSources: 'traffic.sources.label',
  install: 'traffic.sources.install',
  checkAgain: 'traffic.snippetCheck.checkAgain',
  connect: 'traffic.sources.connect',
  noAiTraffic: 'traffic.pageList.tabs.noAiTraffic.label',
  citedNotClicked: 'traffic.pageList.tabs.citedNotClicked.label',
  ledger: 'traffic.tabs.conversions',
  turnOnConversions: 'traffic.ledger.empty.ways.thank_you_page.turnOn',
  botsStuckAt: 'traffic.botReport.stuck.title',
  blocked: 'traffic.botReport.stuck.kinds.blocked',
  notFound: 'traffic.botReport.stuck.kinds.missing',
  newDashboard: 'dashboards.new',
  editDashboard: 'dashboards.edit.start',
  addWidget: 'dashboards.edit.add',
  shareWithTeam: 'dashboards.team.share',
  generateReport: 'reports.generateReport',
  dateRange: 'reports.dateRange',
  sections: 'reports.sectionsLabel',
  share: 'reports.share',
  createLink: 'reportShare.create',
  startRoute: 'playbooks.page.startWith',
  goToNext: 'playbooks.page.goToNext',
  waitingForYou: 'actionCenter.today.waiting.title',
  todaysFocus: 'actionCenter.today.focus.title',
  startFirst: 'actionCenter.today.strip.start',
  whyAction: 'actionCenter.actionsPage.drawer.why',
  tasks: 'actionCenter.actionsPage.drawer.tabs.tasks',
  completed: 'actionCenter.actionsPage.status.completed',
  startMeasuring: 'actionCenter.wentLive.start',
  proof: 'actionCenter.proof.title',
  whatChanged: 'actionCenter.signalsPage.drawer.whatChanged',
  evidence: 'actionCenter.signalsPage.drawer.evidence',
  sendToEditor: 'content.sendToEditor',
  whoDoesIt: 'contentEditor.newContent.who.label',
  me: 'contentEditor.newContent.who.me.title',
  agent: 'contentEditor.newContent.who.agent.title',
  startAgent: 'contentEditor.newContent.start.startAgent',
  createIt: 'contentEditor.plan.actions.create',
  optimize: 'contentEditor.plan.actions.optimize',
  unscheduled: 'contentEditor.calendar.unscheduled.title',
  rules: 'contentEditor.editor.panel.segments.rules',
  quality: 'contentEditor.editor.panel.segments.quality',
  sendToCms: 'contentEditor.editor.send.button',
  suggestQuestions: 'content.faqs.pages.suggest',
  approveQuestions: 'content.faqs.questions.approve',
  sendFaq: 'content.faqs.answers.send',
  runAudit: 'audit.runAudit',
  recommendations: 'audit.aiRecommendations',
  rerun: 'audit.reaudit',
  onlyIssues: 'audit.onlyIssues',
  comparePrevious: 'audit.comparison.title',
  auditSelected: 'audit.opportunities.auditSelected',
  sendToAction: 'audit.sendToAction.button',
  shelf: 'shopping.tabShelf',
  whyNotYou: 'shopping.shelf.whyNot.link',
  readiness: 'shopping.tabReadiness',
};
