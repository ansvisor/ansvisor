import {
  card,
  chat,
  columns,
  done,
  field,
  keys,
  menu,
  note,
  open,
  quote,
  rows,
  say,
  score,
  text,
  title,
  trend,
  type Block,
} from '@/components/guide/guide-clip-kit';

/** A beat of a clip: the topic's step it shows, from 1, and what is on the screen. */
export type DrawnBeat = { step: number; blocks: Block[] };

const beat = (step: number, ...blocks: Block[]): DrawnBeat => ({ step, blocks });

const PROMPT = 'common.prompt';
const RIVAL = '=Northbound Roasters';
const RIVAL_2 = '=Coastline Coffee';
const YOU = '=Brewline';
const PAGE = '=brewline.example/espresso';
const PAGE_2 = '=brewline.example/decaf';
const PAGE_3 = '=brewline.example/gifts';
const LISTED = [
  ['[ ]', '@q1', '#62'],
  ['[ ]', '@q2', '#41'],
  ['[ ]', '@q3', '#35'],
];
const TICKED = [
  ['[x]', '@q1', '#62'],
  ['[x]', '@q2', '#41'],
  ['[ ]', '@q3', '#35'],
];
/** Ticking two prompts, which most work on many starts with. */
const tick = beat(1, title('tracked'), rows(['*[ ]', '@q1', '#62'], LISTED[1], LISTED[2]));

/**
 * The clips drawn from blocks, by topic: every one that has no scene of its own
 * in guide-clip.tsx.
 */
export const DRAWN_CLIPS: Readonly<Record<string, readonly DrawnBeat[]>> = {
  // Prompts › Tracked
  weekly: [
    tick,
    beat(1, keys('*frequency', 'tags', 'pause'), rows(...TICKED)),
    beat(2, card(title('frequency'), keys('daily', '*!weekly'))),
    beat(3, card(title('frequency'), keys('daily', '!weekly'), done('@fifth'))),
  ],
  perf: [
    beat(1, keys('*performance', 'tags'), rows(...LISTED)),
    beat(2, keys('!performance', 'tags'), menu('best', 'good', 'late', '*missing')),
    beat(3, keys('!performance', 'tags'), menu('*lost', 'won')),
    beat(4, keys('!missing', '!choose'), rows(['@q3', '_missing'], ['@q5', '_missing'])),
  ],
  loc: [
    tick,
    beat(1, keys('!locations', 'tags', 'pause'), menu('*addLocations')),
    beat(2, card(title('addLocations'), rows(['[x]', '=US'], ['*[ ]', '=DE'], ['[ ]', '=TR']))),
    beat(3, card(title('planUsage'), rows(['@q1', '=2'], ['@q2', '=2']))),
    beat(
      4,
      keys('!locations'),
      rows([PROMPT, '=US', '=DE'], ['@q1', '#62', '#48'], ['@q2', '#41', '#55']),
    ),
  ],
  tags: [
    tick,
    beat(1, keys('!tags', 'locations', 'pause'), menu('*addTags')),
    beat(2, card(title('addTags'), field('*@tag'))),
    beat(3, keys('!tags'), rows(['@q1', '~@tag'], ['@q2', '~@tag'])),
  ],
  board: [
    beat(1, keys('*board'), rows(...LISTED)),
    beat(2, columns(['toDo', '*@q3', '@q2'], ['inProgress', '@q1'], ['done'])),
    beat(2, columns(['toDo', '@q2'], ['inProgress', '@q3', '@q1'], ['done'])),
    beat(
      3,
      keys('!common.allPlatforms', 'tags'),
      columns(['toDo'], ['inProgress', '@q3'], ['done', '@q1']),
    ),
  ],
  search: [
    beat(1, keys('*common.search', 'exportCsv'), rows(...LISTED)),
    beat(2, field('@topic1'), rows(LISTED[2])),
    beat(3, keys('common.search', 'exportCsv'), rows(...LISTED)),
  ],
  cols: [
    beat(1, keys('*columns', 'exportCsv'), rows(...LISTED)),
    beat(
      2,
      card(
        title('columns'),
        rows(['[x]', 'visibility'], ['[x]', 'demand'], ['*[ ]', 'competition']),
      ),
    ),
    beat(
      3,
      rows([PROMPT, 'visibility', 'competition'], ['@q1', '#62', '#40'], ['@q2', '#41', '#22']),
    ),
  ],
  demand: [
    beat(1, rows([PROMPT, 'demand'], ['@q1', '*=▮▮▮▮▯'], ['@q2', '=▮▮▯▯▯'], ['@q3', '=▮▮▮▯▯'])),
    beat(
      2,
      rows(['@q1', '=▮▮▮▮▯']),
      menu('=coffee subscription · 14,800', '=best coffee box · 2,900'),
    ),
    beat(3, rows([PROMPT, 'competition'], ['@q1', '#40'], ['@q2', '#22'], ['@q3', '#71'])),
  ],
  csv: [
    beat(1, keys('*!performance', 'tags'), rows(LISTED[1], LISTED[2])),
    beat(2, keys('*exportCsv'), rows(LISTED[1], LISTED[2])),
    beat(2, card(done('=prompts.csv'), rows(['@q2', '=41'], ['@q3', '=35']))),
  ],
  all: [
    beat(1, title('visibility'), keys('*exportMenu'), card(score(58))),
    beat(2, title('visibility'), menu('*exportAll')),
    beat(
      3,
      card(
        title('exportAll'),
        keys('!chatFiles.formatNames.xlsx', 'chatFiles.formatNames.csv'),
        keys('*!startExport'),
      ),
    ),
    beat(4, card(done('@emailed'), rows(['=answers.xlsx']))),
  ],
  focus: [
    beat(1, title('tracked'), keys('common.search', '*focusMode'), rows(LISTED[0], LISTED[1])),
    beat(2, rows(...LISTED, ['[ ]', '@q4', '#29'], ['[ ]', '@q5', '#18'])),
    beat(3, keys('*=Esc'), title('tracked'), rows(LISTED[0], LISTED[1])),
  ],
  auto: [
    beat(1, keys('*!addPrompt'), field('@q4')),
    beat(1, rows(['@q4', '~isNew']), note('@startsItself')),
    beat(2, title('@q4'), trend(), keys('!daily', 'weekly')),
    beat(3, title('tracked'), rows(['@q4', '#54'], ['@q1', '#62'], ['@q2', '#41'])),
  ],
  data: [
    beat(1, title('@q1'), rows(['=ChatGPT'], ['=Gemini'], ['=Google AI Overviews'])),
    beat(2, title('=ChatGPT'), quote('@praise'), note(PAGE)),
    beat(3, title('visibility'), card(score(58, 3)), rows([YOU, '#58'], [RIVAL, '#64'])),
  ],
  // Prompts › Suggestions, Topics, Fan-outs
  find: [
    beat(1, title('prompts.header.view.suggestions'), keys('*!findNew')),
    beat(
      2,
      card(
        title('findNew'),
        rows(
          ['*prompts.suggestions.start.data'],
          ['nav.topics'],
          ['nav.auditPages'],
          ['prompts.suggestions.start.keywords'],
        ),
      ),
    ),
    beat(3, rows(['@q4', '#48', '*=+'], ['@q5', '#39', '=+'], ['@q2', '#22', '=+'])),
    beat(3, done('@tracked2'), rows(['@q4', '~=✓'], ['@q5', '~=✓'], ['@q2', '#22', '=+'])),
  ],
  newTopic: [
    beat(1, keys('findNew', '*newTopics')),
    beat(2, title('newTopics'), rows(['*@topic3', '=8'], ['@topic2', '=6'], ['@topic1', '=5'])),
    beat(3, title('@topic3'), rows(['[x]', '@q5'], ['*[ ]', '@q4']), keys('!addPrompts')),
  ],
  topicRead: [
    beat(1, rows(['bestPerformer', '~@topic2'], ['biggestGap', '_@topic1'])),
    beat(
      2,
      rows(['topic', '*visibility'], ['@topic2', '#71'], ['@topic3', '#52'], ['@topic1', '#24']),
    ),
    beat(3, rows(['topic', 'topCompetitor'], ['@topic2', YOU], ['@topic1', RIVAL])),
    beat(4, title('@topic1'), trend(true), rows(['@q3', '#35'])),
  ],
  topicManage: [
    beat(1, title('nav.topics'), keys('*manageTopics'), rows(['@topic1'], ['@topic2'])),
    beat(
      2,
      card(title('manageTopics'), field('*@topic3'), rows(['@topic1', '=✎'], ['@topic2', '=✎'])),
    ),
    beat(
      3,
      card(
        title('manageTopics'),
        rows(['@topic3', '~isNew'], ['@topic1', '=✎'], ['@topic2', '=✎']),
      ),
    ),
  ],
  fanoutRead: [
    beat(1, keys('!byPrompt', 'highFrequency'), open('*@q3')),
    beat(
      1,
      keys('!byPrompt', 'highFrequency'),
      open('!@q3'),
      rows(['@fan1', '=ChatGPT'], ['@fan2', '=ChatGPT']),
    ),
    beat(2, keys('byPrompt', '*!highFrequency'), rows(['@fan1', '=18×'], ['@fan2', '=11×'])),
  ],
  fanoutUse: [
    beat(1, open('*words')),
    beat(2, open('!words'), rows(['@word1', '~onSite'], ['@word2', '*create'])),
    beat(3, rows(['@fan1', '=18×', '*=+'], ['@fan2', '=11×', '=+'])),
  ],
  // Visibility
  score: [
    beat(1, title('visibility'), card(score(58, 3)), rows([RIVAL, '#64'], [YOU, '#58'])),
    beat(2, card(score(58, 3), keys('*seeKpiAnswers'))),
    beat(2, title('answers'), quote('@praise'), note('=ChatGPT')),
    beat(
      3,
      keys('*formulas'),
      rows(['nav.mentions', '#70'], ['nav.citations', '#46'], ['position', '#58']),
    ),
  ],
  compare: [
    beat(1, title('leaderboard'), rows([RIVAL, '#64'], [YOU, '#58'], [RIVAL_2, '#37'])),
    beat(
      2,
      title('rivals'),
      keys('visibility', '*!shareOfVoice', 'chosenFirst'),
      rows([RIVAL, '#34'], [YOU, '#29']),
    ),
    beat(
      3,
      title('rivals'),
      keys('visibility', 'shareOfVoice', '*!chosenFirst'),
      rows([YOU, '#41'], [RIVAL, '#38']),
    ),
    beat(3, title('rivalFirst'), rows(['@q3', RIVAL], ['@q5', RIVAL_2])),
  ],
  platform: [
    beat(
      1,
      title('byPlatform'),
      rows(['=ChatGPT', '#64'], ['=Gemini', '#51'], ['=Google AI Overviews', '#28']),
    ),
    beat(
      2,
      title('byPlatform'),
      rows(
        ['=ChatGPT', '#64', '+3'],
        ['=Gemini', '#51', '+1'],
        ['=Google AI Overviews', '#28', '-6'],
      ),
    ),
    beat(3, keys('*aiModel'), menu('=ChatGPT', '=Gemini', '!=Google AI Overviews')),
    beat(3, keys('!=Google AI Overviews'), card(score(28, -6)), rows(['@q3', '-9'])),
  ],
  next: [
    beat(1, card(score(58, 3), keys('*!showSuggestions'))),
    beat(2, title('nextGoal'), rows([RIVAL, '#64'], [YOU, '#58'])),
    beat(
      3,
      title('firstMoves'),
      rows(['@actionTitle'], ['@draftIdea']),
      keys('*!buildPlan', 'createContent', 'reviewTrack'),
    ),
  ],
  skip: [
    beat(
      1,
      title('nav.mentions'),
      keys('*!summary', 'answers'),
      rows([YOU, '#58'], [RIVAL, '#64']),
    ),
    beat(2, rows(['@q3', RIVAL], ['@q5', RIVAL_2], ['@q2', RIVAL])),
    beat(3, keys('*!=Gemini', 'topic'), rows(['@q3', RIVAL])),
  ],
  say: [
    beat(1, title('saysAboutYou'), quote('@praise'), note('=ChatGPT')),
    beat(
      2,
      title('saysAboutYou'),
      keys('praise', 'neutral', '*!criticism'),
      quote('@critic'),
      note('=Gemini'),
    ),
    beat(
      3,
      keys('summary', '*!answers'),
      rows(['@q1', '~praise'], ['@q2', '_neutral'], ['@q3', '_criticism']),
    ),
  ],
  fix: [
    beat(1, title('saysAboutYou'), keys('praise', '*!criticism'), quote('@critic')),
    beat(2, card(quote('@critic'), note('=Gemini'), keys('*!fix'))),
    beat(3, title('actionCenter'), rows(['[ ]', '@actionTask1'], ['[ ]', '@actionTask2'])),
  ],
  share: [
    beat(1, title('nav.mentions'), keys('*copySummary', 'exportCsv')),
    beat(1, done('chatFiles.copied'), card(text('@praise'))),
    beat(2, keys('copySummary', '*exportCsv')),
    beat(2, done('=answers.csv'), rows(['@q1', '~praise'], ['@q3', '_criticism'])),
  ],
  pages: [
    beat(
      1,
      title('sources'),
      keys('*!urls'),
      rows(['=coffeeforum.example/beans', '=42'], [PAGE, '=17']),
    ),
    beat(2, keys('*!you', 'competitors', 'thirdParty'), rows([PAGE, '=17'], [PAGE_2, '=9'])),
    beat(3, keys('!you', 'competitors', 'thirdParty'), rows([`*${PAGE}`, '=17'], [PAGE_2, '=9'])),
    beat(3, title(PAGE), rows(['@q3', '=ChatGPT'], ['@q1', '=Gemini'])),
  ],
  decay: [
    beat(1, keys('sources', '*!decay')),
    beat(2, keys('*!yours'), rows([PAGE, '-8'], [PAGE_3, '-3'])),
    beat(3, rows([`*${PAGE}`, '-8'], [PAGE_3, '-3'])),
    beat(3, title(PAGE), trend(true), rows(['=northbound.example/espresso', '~isNew'])),
  ],
  gaps: [
    beat(1, keys('sources', '*!gaps')),
    beat(2, title('gaps'), rows(['*=coffeeforum.example', '=42'], ['=beanreview.example', '=31'])),
    beat(
      3,
      keys('*!outreach'),
      rows(['=coffeeforum.example/beans', '@q3'], ['=beanreview.example/top', '@q1']),
    ),
  ],
  google: [
    beat(1, card(title('googleConsole'), keys('*!connect'))),
    beat(2, keys('sources', '*!googleVsAi')),
    beat(
      3,
      rows(['nav.auditPages', '=Google', '=AI'], [PAGE, '=#2', '_=0'], [PAGE_2, '=#4', '~=9']),
    ),
  ],
  productShelf: [
    beat(1, keys('*!shelf', 'readiness'), rows([RIVAL, '#44'], [YOU, '#21'])),
    beat(2, title('@q3'), rows(['@product', '*whyNotYou'])),
    beat(
      3,
      keys('shelf', '*!readiness'),
      rows(['[x]', 'shopping.colImpressions'], ['[ ]', '@auditFix2']),
    ),
  ],
  // Chat
  chatMode: [
    beat(1, chat('@chatQ'), menu('*!askFirst', 'auto', 'fullAuto')),
    beat(2, chat('@chatQ'), menu('askFirst', '*!auto', 'fullAuto')),
    beat(3, chat('@chatQ'), menu('askFirst', 'auto', '*!fullAuto')),
  ],
  chatPage: [
    beat(1, keys('*addPage'), chat()),
    beat(2, menu('*visibility', 'nav.prompts', 'nav.competitors'), chat()),
    beat(3, keys('!visibility'), chat('*@moveAsk')),
    beat(3, say('@moveAsk'), text('@moveAnswer')),
  ],
  panelAsk: [
    beat(1, title('visibility'), keys('*askAnsvisor'), card(score(58, -4))),
    beat(2, title('askAnsvisor'), keys('!visibility', '!sheets.periods.7d'), chat()),
    beat(3, keys('!visibility', '!sheets.periods.7d'), chat('*@moveAsk')),
    beat(3, say('@moveAsk'), text('@moveAnswer')),
  ],
  inboxOk: [
    beat(1, title('chatShell.menu.inbox'), rows(['*@draftIdea', '~isNew'], ['@chatStep'])),
    beat(2, title('@draftIdea'), text('@draftText'), keys('*!approve', 'editStep', 'skip')),
    beat(2, done('prompts.workStatus.done'), rows(['@chatStep'])),
  ],
  skillRun: [
    beat(1, chat('=/')),
    beat(2, menu('*@skill', 'chatComposer.slash.shortcuts.newReport.name'), chat('=/')),
    beat(3, keys('!@skill'), chat('*@topic1')),
    beat(3, title('@skill'), card(score(58, 3)), rows(['@q3', '-9'], ['@q4', '+6'])),
  ],
  filesFind: [
    beat(
      1,
      title('chatFiles.title'),
      keys('chatFiles.filters.reports', '*!fromAgents'),
      rows(['=weekly.pdf'], ['=answers.xlsx']),
    ),
    beat(2, rows(['[x]', '=weekly.pdf'], ['*[ ]', '=answers.xlsx'])),
    beat(2, keys('*!downloadSelected'), rows(['[x]', '=weekly.pdf'], ['[x]', '=answers.xlsx'])),
  ],
  chatPrefs: [
    beat(1, card(title('answerLanguage'), field('*chatShell.settings.language.same'))),
    beat(
      1,
      card(
        title('answerLanguage'),
        menu('!chatShell.settings.language.same', '=English', '=Türkçe', '=Deutsch'),
      ),
    ),
    beat(
      2,
      card(title('chatShell.settings.defaultMode.label'), keys('*!askFirst', 'auto', 'fullAuto')),
    ),
  ],
  jobMake: [
    beat(1, chat('*@weeklyAsk')),
    beat(2, say('@weeklyAsk'), card(field('@monday', 'when'), field('=Slack', 'deliverTo'))),
    beat(3, card(field('@monday', 'when'), field('=Slack', 'deliverTo'), keys('*!createSchedule'))),
    beat(3, done('@monday'), rows(['=weekly.pdf', '=Slack'])),
  ],
  agentOn: [
    beat(1, title('readyToUse'), rows(['*@agentName'], ['@skill'])),
    beat(2, card(title('@agentName'), note('@weeklyAsk'), keys('*!useAgent'))),
    beat(3, card(title('@agentName'), field('@monday', 'when'), keys('*!turnOn'))),
    beat(3, rows(['@agentName', '~chatAgents.status.active']), note('@monday')),
  ],
  // Competitors, traffic, dashboards, reports, portfolio
  passRival: [
    beat(1, title('nextGoal'), rows([RIVAL, '#64'], [YOU, '#58'])),
    beat(2, title('fastest'), rows(['=Google AI Overviews', '-12'], ['@topic1', '-9'])),
    beat(3, title('nextGoal'), rows([RIVAL, '#64'], [YOU, '#58']), keys('*!planToPass')),
    beat(3, chat('*planToPass')),
  ],
  headCompare: [
    beat(1, title('trackedCompetitors'), rows([`*${RIVAL}`, '#64'], [RIVAL_2, '#37'])),
    beat(
      2,
      rows([PROMPT, YOU, '=Northbound'], ['=ChatGPT', '#64', '#58'], ['=Gemini', '#51', '#66']),
    ),
    beat(3, title(RIVAL), rows(['@q3', '-22'], ['@q5', '-14'])),
  ],
  rivalAdd: [
    beat(1, title('nav.competitors'), keys('addCompetitor', '*suggestCompetitors')),
    beat(2, card(title('suggestCompetitors'), rows(['*[ ]', RIVAL_2], ['[x]', RIVAL]))),
    beat(2, title('trackedCompetitors'), rows([RIVAL, '#64'], [RIVAL_2, '~isNew'])),
  ],
  trafficConnect: [
    beat(
      1,
      title('dataSources'),
      rows(['traffic.sources.snippet', '*install'], ['traffic.sources.ga', 'connect']),
    ),
    beat(2, rows(['traffic.sources.snippet', '*checkAgain'], ['traffic.sources.ga', 'connect'])),
    beat(3, rows(['traffic.sources.snippet', '~=✓'], ['traffic.sources.ga', '*!connect'])),
    beat(3, title('nav.traffic'), trend(), rows(['=ChatGPT', '=312'], ['=Gemini', '=94'])),
  ],
  trafficPages: [
    beat(
      1,
      keys('*!noAiTraffic', 'citedNotClicked'),
      rows([PAGE_3, '=0'], ['=brewline.example/pricing', '=0']),
    ),
    beat(2, keys('noAiTraffic', '*!citedNotClicked'), rows([PAGE, '=17'], [PAGE_2, '=9'])),
    beat(3, rows([PAGE, '*optimize'], [PAGE_2, 'addPrompts'])),
  ],
  ledgerOn: [
    beat(1, title('nav.traffic'), keys('*!ledger')),
    beat(2, card(title('ledger'), keys('*!turnOnConversions'))),
    beat(
      3,
      card(title('traffic.sources.code'), field('=<script src="…">'), keys('*chatFiles.copy')),
    ),
    beat(3, title('ledger'), rows(['=ChatGPT', '=$148'], ['=Gemini', '=$62'])),
  ],
  googleSee: [
    beat(1, title('googleConsole'), trend(), rows(['=espresso beans', '=1,240'])),
    beat(2, rows(['=espresso beans', 'nextStep'], ['=decaf coffee', '~addPrompts'])),
    beat(3, rows(['=espresso beans', '*addPrompts'], ['=decaf coffee', 'addPrompts'])),
    beat(3, done('@tracked2'), rows(['@q3', '~isNew'], ['@q4', '~isNew'])),
  ],
  botsStuck: [
    beat(1, card(title('traffic.sources.bots'), keys('*!connect'))),
    beat(2, title('botsStuckAt'), rows([PAGE, '_blocked'], [PAGE_3, '_notFound'])),
    beat(3, title('botsStuckAt'), rows([`*${PAGE}`, '_blocked'], [PAGE_3, '_notFound'])),
    beat(3, title(PAGE), rows(['=GPTBot', '_=403'], ['=ClaudeBot', '_=403'])),
  ],
  visitsCheck: [
    beat(1, title('traffic.tabs.visits'), field('*=/espresso')),
    beat(1, field('=/espresso'), rows([PAGE, '=ChatGPT'], [PAGE, '=Gemini'])),
    beat(2, keys('*!=ChatGPT'), rows([PAGE, '=ChatGPT'], [PAGE_2, '=ChatGPT'])),
  ],
  dashMake: [
    beat(1, title('nav.dashboards'), keys('*!newDashboard')),
    beat(2, title('dashboards.templates.board.name'), keys('*!addWidget')),
    beat(2, title('dashboards.templates.board.name'), card(score(58, 3), trend())),
    beat(3, keys('*!shareWithTeam'), card(score(58, 3), trend())),
  ],
  reportMake: [
    beat(1, title('nav.reports'), keys('*!generateReport')),
    beat(
      1,
      rows(
        ['*reports.templates.weekly_visibility.name'],
        ['reports.templates.executive_summary.name'],
      ),
    ),
    beat(
      2,
      card(
        field('actionCenter.signalsPage.drawer.change.periods.last_30_days', 'dateRange'),
        rows(['[x]', 'shareOfVoice'], ['[x]', 'nav.citations']),
      ),
    ),
    beat(3, card(title('reports.templates.weekly_visibility.name'), score(58, 3), trend())),
  ],
  reportShare: [
    beat(1, title('reports.templates.executive_summary.name'), keys('*share'), card(score(58, 3))),
    beat(2, card(title('share'), keys('*!createLink'))),
    beat(3, card(field('=app.ansvisor.com/r/…'), keys('*!chatFiles.copy'))),
    beat(3, done('chatFiles.copied')),
  ],
  reportRepeat: [
    beat(
      1,
      title('reports.scheduled.label'),
      rows(['reports.scheduled.columns.name', 'nextRun'], ['*@agentName', '@monday']),
    ),
    beat(2, title('agents'), rows(['*@agentName', '~chatAgents.status.active'], ['@skill'])),
    beat(2, card(title('@agentName'), field('@monday', 'when'), field('=Slack', 'deliverTo'))),
  ],
  portfolioRead: [
    beat(
      1,
      title('brands.portfolio.title'),
      keys('*!dropsFirst'),
      rows([YOU, '-4'], ['=Teahouse', '+2']),
    ),
    beat(
      2,
      rows(['brands.portfolio.columns.brand', 'lostPrompts'], [YOU, '=3'], ['=Teahouse', '=0']),
    ),
    beat(3, rows([`*${YOU}`, '-4'], ['=Teahouse', '+2'])),
    beat(3, title(YOU), card(score(58, -4)), rows(['@q3', '-9'])),
  ],
  // Action Center
  routePick: [
    beat(
      1,
      title('nav.playbook'),
      rows(
        ['playbooks.options.rival.name', '~contentEditor.editor.image.ai.recommended'],
        ['playbooks.options.category.name'],
        ['playbooks.options.shelf.name'],
      ),
    ),
    beat(2, card(title('playbooks.options.rival.name'), keys('*!startRoute'))),
    beat(
      3,
      rows(['[x]', 'suggestCompetitors'], ['[x]', 'runAudit'], ['[ ]', '@actionTask1']),
      keys('*!goToNext'),
    ),
  ],
  todayStart: [
    beat(1, title('waitingForYou'), rows(['@draftIdea', '*approve'])),
    beat(
      2,
      title('todaysFocus'),
      rows(['@actionTitle', '=92'], ['@auditFix1', '=74'], ['@auditFix2', '=58']),
    ),
    beat(3, title('todaysFocus'), rows(['@actionTitle', '=92']), keys('*!startFirst')),
    beat(3, title('@actionTitle'), rows(['[ ]', '@actionTask1'], ['[ ]', '@actionTask2'])),
  ],
  signalRead: [
    beat(1, title('nav.signals'), rows(['*@moveDrop', '-4'], ['@actionReason', '-9'])),
    beat(2, title('whatChanged'), rows([YOU, '=62 → 58'], ['=ChatGPT', '-3'])),
    beat(
      3,
      title('evidence'),
      rows(['@q3', '=ChatGPT'], ['=northbound.example/espresso', '~isNew']),
    ),
  ],
  // Content
  planTop: [
    beat(1, title('nav.contentPlan'), keys('sheets.periods.7d', '*!sheets.periods.30d')),
    beat(2, rows(['@draftIdea', '=84'], [PAGE, '=71']), note('@draftWhy')),
    beat(3, rows(['@draftIdea', '*!createIt'], [PAGE, 'optimize'])),
    beat(3, title('@draftIdea'), text('@draftText')),
  ],
  calDay: [
    beat(1, columns(['unscheduled', '*@draftIdea'], ['=28'], ['=29', '@q4'])),
    beat(2, columns(['unscheduled'], ['=28', '*@draftIdea'], ['=29', '@q4'])),
  ],
  editorSend: [
    beat(
      1,
      title('@draftIdea'),
      keys('*!rules', 'quality'),
      rows(['[x]', '@auditFix1'], ['[ ]', '@auditFix2']),
    ),
    beat(2, title('@draftIdea'), keys('*!sendToCms')),
    beat(2, title('sendToCms'), rows(['*=WordPress'], ['=Webflow'])),
    beat(3, done('@sentDraft'), rows(['@draftIdea', '_contentEditor.plan.shopping.badges.draft'])),
  ],
  faqMake: [
    beat(1, rows(['[x]', PAGE], ['[ ]', PAGE_2]), keys('*!suggestQuestions')),
    beat(2, title(PAGE), rows(['[x]', '@faqQ'], ['[x]', '@q3']), keys('*!approveQuestions')),
    beat(3, card(title('@faqQ'), text('@faqA'))),
    beat(4, card(title('@faqQ'), text('@faqA')), keys('*!sendFaq')),
    beat(4, done('@sentDraft')),
  ],
  libraryFind: [
    beat(
      1,
      title('nav.contentLibrary'),
      keys('*!inReview', 'contentEditor.library.tabs.published'),
      rows(['@draftIdea', '_inReview']),
    ),
    beat(2, rows(['*@draftIdea', '_inReview'], ['@q4', '_inReview'])),
    beat(2, title('@draftIdea'), text('@draftText')),
  ],
  // Audit
  auditRead: [
    beat(1, title('nav.auditPages'), rows([`*${PAGE}`, '#54'], [PAGE_2, '#81'])),
    beat(2, title(PAGE), keys('*!onlyIssues'), rows(['@auditFix1'], ['@auditFix2'])),
    beat(3, keys('*!comparePrevious'), card(score(71, 17)), rows(['@auditFix1', '~=✓'])),
  ],
  issuesBatch: [
    beat(1, title('nav.auditIssues'), rows(['[x]', PAGE], ['*[ ]', PAGE_2])),
    beat(2, rows(['[x]', PAGE], ['[x]', PAGE_2]), keys('*!auditSelected')),
    beat(3, rows([PAGE, '#54'], [PAGE_2, '#81']), keys('*sendToAction')),
  ],
  mcpConnect: [
    beat(1, title('connectAiApps.title'), rows(['*=Claude'], ['=ChatGPT'], ['=Cursor'])),
    beat(2, card(title('=Claude'), keys('*!connect'))),
    beat(3, title('=Claude'), chat('*@moveAsk')),
    beat(3, say('@moveAsk'), text('@moveAnswer')),
  ],
  // Settings
  brandBasics: [
    beat(1, title('settings.brandsSection.title'), rows([YOU, '*openIt'], ['=Teahouse', 'openIt'])),
    beat(2, title(YOU), field('*=DE', 'region'), field('=Deutsch', 'contentLanguage')),
    beat(3, field('=DE', 'region'), field('=Deutsch', 'contentLanguage'), keys('*!saveBrand')),
  ],
  googleConnect: [
    beat(1, title('settings.integrations'), rows(['*googleConsole'], ['traffic.sources.ga'])),
    beat(2, card(title('googleConsole'), keys('*!connect'))),
    beat(
      2,
      rows(['googleConsole', '~connectAiApps.pillConnected'], ['traffic.sources.ga', 'connect']),
    ),
  ],
  teamInvite: [
    beat(
      1,
      title('settings.team'),
      keys('*!inviteMember'),
      rows(['=Maya', '_chatAccess.roleNames.admin']),
    ),
    beat(
      2,
      card(
        field('=leo@brewline.example', 'settings.email'),
        keys('chatAccess.roleNames.manager', '*!chatAccess.roleNames.analyst'),
      ),
    ),
    beat(
      3,
      rows(['=Maya', '_chatAccess.roleNames.admin'], ['=Leo', '~chatAccess.roleNames.analyst']),
    ),
  ],
  rolesRead: [
    beat(1, title('settings.team'), keys('*!rolesTab')),
    beat(2, rows(['nav.prompts', '=✓', '=✓'], ['settings.nav.billing', '=✓', '=–'])),
    beat(2, rows(['chatAccess.roleNames.admin', '~=✓'], ['chatAccess.roleNames.analyst', '_=–'])),
  ],
  menuHide: [
    beat(1, title('settings.menuAccess.title'), keys('*useSet')),
    beat(1, rows(['[x]', 'nav.prompts'], ['[x]', 'nav.content'], ['*[x]', 'nav.traffic'])),
    beat(2, keys('*!people'), rows(['=Maya', '=9'], ['=Leo', '=6'])),
  ],
  alertsPick: [
    beat(
      1,
      title('settings.notifications'),
      rows(['*[x]', 'dailyPulse'], ['[x]', 'settings.yourEmails.kinds.traffic_digest.name']),
    ),
    beat(1, rows(['[ ]', 'dailyPulse'], ['[x]', 'settings.yourEmails.kinds.traffic_digest.name'])),
    beat(
      2,
      rows(['[ ]', 'dailyPulse'], ['[x]', 'settings.yourEmails.kinds.traffic_digest.name']),
      keys('*!saveEmails'),
    ),
  ],
  planSee: [
    beat(1, title('settings.nav.billing'), rows(['nav.prompts', '#80'], ['nav.audit', '#35'])),
    beat(2, title('settings.nav.billing'), keys('*!addOns')),
    beat(2, title('addOns'), rows(['nav.prompts', '=+'], ['nav.audit', '=+'])),
  ],
  apiKeyMake: [
    beat(1, title('settings.apiKeys'), keys('*!newKey')),
    beat(2, card(title('newKey'), field('*@keyName'))),
    beat(3, card(title('@keyName'), field('=ans_••••••••'), keys('*!chatFiles.copy'))),
    beat(3, rows(['@keyName', '~chatAgents.status.active'])),
  ],
  adsSplit: [
    beat(
      1,
      title('nav.ads'),
      rows(['@q1', '~nav.content'], ['@q3', '_nav.ads'], ['@q5', '~nav.content']),
    ),
    beat(2, title('nav.ads'), keys('*!adsContact')),
    beat(2, done('prompts.workStatus.done')),
  ],
};
