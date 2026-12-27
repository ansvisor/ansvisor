import { GUIDE_TOPICS, topicsOf } from '@/lib/guide-topics';

/**
 * Where "Do it together" stops in each Guide topic: the step it belongs to,
 * and what is lit there. `name` is the screen's own word for it, from
 * GUIDE_NAMES, so it is found in every language; `at` a selector, for what has
 * no name of its own. With neither, the step's words show on their own. What
 * is lit is pressed to go on, unless it is only there to `look` at.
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
const ROW_LINK = 'tbody a[href], tbody button';
const FIELD = 'input[type="text"], input:not([type]), textarea';
const CHAT_BOX = '[data-action="composer.input"]';
const CHAT_SEND = '[data-action="composer.send"]';

const press = (step: number, name: string): WalkStop => ({ step, name });
const see = (step: number, name: string): WalkStop => ({ step, name, look: true });
const at = (step: number, selector: string): WalkStop => ({ step, at: selector });
const seeAt = (step: number, selector: string): WalkStop => ({ step, at: selector, look: true });
const read = (step: number): WalkStop => ({ step });

export const GUIDE_WALKS: Readonly<Record<string, readonly WalkStop[]>> = {
  // Prompts
  own: [
    press(1, 'addPrompt'),
    press(1, 'bulkImport'),
    seeAt(2, 'textarea'),
    read(3),
    see(4, 'trackOn'),
    press(4, 'importIt'),
  ],
  pause: [at(2, TICK), press(2, 'pause'), read(4)],
  weekly: [at(1, TICK), press(1, 'frequency'), press(2, 'weekly'), read(3)],
  answer: [
    at(1, ROW_MENU),
    press(1, 'seeAnswers'),
    at(2, '[aria-expanded="false"]'),
    read(3),
    press(4, 'fullPage'),
  ],
  perf: [press(1, 'performance'), press(2, 'missing'), read(3), read(4)],
  loc: [
    at(1, TICK),
    press(1, 'locations'),
    press(1, 'addLocations'),
    read(2),
    see(3, 'planUsage'),
    read(4),
  ],
  tags: [at(1, TICK), press(1, 'tags'), press(1, 'addTags'), seeAt(2, FIELD), read(3)],
  board: [press(1, 'board'), read(2), read(3)],
  search: [at(1, '[data-slot="collapsed-search"]'), seeAt(2, FIELD), read(3)],
  cols: [press(1, 'columns'), read(2), read(3)],
  demand: [see(1, 'demand'), at(2, '[data-demand-bars]'), see(3, 'competition')],
  csv: [see(1, 'performance'), press(2, 'exportCsv')],
  all: [press(1, 'exportMenu'), press(2, 'exportAll'), press(3, 'startExport'), read(4)],
  focus: [press(1, 'focusMode'), read(2), read(3)],
  auto: [press(1, 'addPrompt'), read(2), see(3, 'tracked')],
  data: [see(1, 'aiModel'), see(2, 'seeKpiAnswers'), press(3, 'formulas')],
  find: [press(1, 'findNew'), read(2), at(3, '[data-guide="pick"]')],
  newTopic: [press(1, 'newTopics'), read(2), read(3)],
  topicRead: [see(1, 'bestPerformer'), press(2, 'visibility'), see(3, 'topCompetitor'), at(4, ROW)],
  topicManage: [press(1, 'manageTopics'), seeAt(2, FIELD), read(3)],
  fanoutRead: [press(1, 'byPrompt'), press(2, 'highFrequency')],
  fanoutUse: [see(1, 'words'), see(2, 'onSite'), read(3)],

  // Visibility
  why: [at(1, '[data-action="range.pick"]'), see(2, 'moved'), press(3, 'askWhy')],
  score: [seeAt(1, '[data-tour="visibility"]'), see(2, 'seeKpiAnswers'), press(3, 'formulas')],
  compare: [
    see(1, 'leaderboard'),
    press(2, 'shareOfVoice'),
    press(2, 'chosenFirst'),
    see(3, 'rivalFirst'),
  ],
  platform: [see(1, 'byPlatform'), see(2, 'change'), press(3, 'aiModel')],
  next: [press(1, 'showSuggestions'), see(2, 'firstMoves'), press(3, 'buildPlan')],
  skip: [press(1, 'summary'), read(2), read(3)],
  say: [see(1, 'saysAboutYou'), press(2, 'criticism'), press(3, 'answers')],
  fix: [press(1, 'criticism'), press(2, 'fix'), read(3)],
  share: [press(1, 'copySummary'), press(2, 'exportCsv')],
  pages: [press(1, 'sources'), press(1, 'urls'), press(2, 'you'), at(3, ROW)],
  decay: [press(1, 'decay'), press(2, 'yours'), at(3, ROW)],
  gaps: [press(1, 'gaps'), seeAt(2, ROW), press(3, 'outreach')],
  google: [read(1), press(2, 'googleVsAi'), read(3)],
  productShelf: [press(1, 'shelf'), press(2, 'whyNotYou'), press(3, 'readiness')],

  // Chat
  chatAsk: [seeAt(1, CHAT_BOX), at(1, CHAT_SEND), read(2), read(3)],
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
  panelAsk: [press(1, 'askAnsvisor'), read(2), seeAt(3, CHAT_BOX)],
  inboxOk: [at(1, '[data-action="inbox.openItem"]'), read(2)],
  skillRun: [seeAt(1, CHAT_BOX), at(2, '[data-action="slashMenu.pickSkill"]'), at(3, CHAT_SEND)],
  filesFind: [press(1, 'fromAgents'), at(2, '[data-action="files.select"]')],
  chatPrefs: [see(1, 'answerLanguage'), press(2, 'askFirst')],
  jobMake: [seeAt(1, CHAT_BOX), at(1, CHAT_SEND), read(2), press(3, 'createSchedule')],

  // Competitors, traffic, dashboards, reports, portfolio
  passRival: [read(1), see(2, 'fastest'), press(3, 'planToPass')],
  headCompare: [see(1, 'trackedCompetitors'), read(2), read(3)],
  rivalAdd: [press(1, 'suggestCompetitors'), read(2)],
  trafficConnect: [
    see(1, 'dataSources'),
    press(1, 'install'),
    press(2, 'checkAgain'),
    press(3, 'connect'),
  ],
  trafficPages: [press(1, 'noAiTraffic'), press(2, 'citedNotClicked'), read(3)],
  ledgerOn: [press(1, 'ledger'), press(2, 'turnOnConversions'), read(3)],
  googleSee: [see(1, 'googleConsole'), see(2, 'nextStep'), press(3, 'addPrompts')],
  botsStuck: [read(1), see(2, 'botsStuckAt'), read(3)],
  visitsCheck: [press(1, 'searchPage'), press(2, 'allPlatforms')],
  dashMake: [
    press(1, 'newDashboard'),
    press(2, 'editDashboard'),
    press(2, 'addWidget'),
    press(3, 'shareWithTeam'),
  ],
  reportMake: [
    press(1, 'generateReport'),
    see(2, 'dateRange'),
    see(2, 'sections'),
    press(3, 'generateReport'),
  ],
  reportShare: [at(1, ROW_LINK), press(1, 'share'), press(2, 'createLink'), read(3)],
  reportRepeat: [see(1, 'nextRun'), read(2)],
  portfolioRead: [press(1, 'dropsFirst'), see(2, 'lostPrompts'), at(3, ROW)],

  // Action Center, content, audit
  routePick: [read(1), press(2, 'startRoute'), press(3, 'goToNext')],
  todayStart: [see(1, 'waitingForYou'), see(2, 'todaysFocus'), press(3, 'startFirst')],
  actionDo: [
    at(1, ROW_LINK),
    see(1, 'whyAction'),
    press(2, 'tasks'),
    read(3),
    press(4, 'startMeasuring'),
  ],
  signalRead: [at(1, ROW_LINK), see(2, 'whatChanged'), see(3, 'evidence')],
  agentOn: [see(1, 'readyToUse'), press(2, 'useAgent'), press(3, 'turnOn')],
  draftStart: [
    at(1, ROW_LINK),
    press(2, 'sendToEditor'),
    press(3, 'agent'),
    press(4, 'startAgent'),
  ],
  planTop: [read(1), seeAt(2, ROW), press(3, 'createIt')],
  calDay: [see(1, 'unscheduled'), read(2)],
  editorSend: [see(1, 'rules'), see(1, 'quality'), press(2, 'sendToCms'), read(3)],
  faqMake: [
    at(1, TICK),
    press(1, 'suggestQuestions'),
    press(2, 'approveQuestions'),
    read(3),
    press(4, 'sendFaq'),
  ],
  libraryFind: [press(1, 'inReview'), at(2, 'tbody a[href]')],
  auditRun: [seeAt(1, FIELD), press(1, 'runAudit'), read(2), see(3, 'recommendations'), read(4)],
  auditRead: [at(1, 'tbody a[href]'), press(2, 'onlyIssues'), press(3, 'comparePrevious')],
  issuesBatch: [at(1, TICK), press(2, 'auditSelected'), read(3)],

  // Settings
  brandBasics: [
    press(1, 'openIt'),
    see(2, 'region'),
    see(2, 'contentLanguage'),
    press(3, 'saveBrand'),
  ],
  googleConnect: [press(1, 'googleConsole'), read(2)],
  teamInvite: [press(1, 'inviteMember'), read(2), read(3)],
  rolesRead: [press(1, 'rolesTab'), read(2)],
  menuHide: [press(1, 'useSet'), press(2, 'people')],
  alertsPick: [see(1, 'dailyPulse'), press(2, 'saveEmails')],
  planSee: [read(1), press(2, 'addOns')],
  apiKeyMake: [press(1, 'newKey'), read(2), read(3)],
  adsSplit: [read(1), press(2, 'adsContact')],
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
