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
  side,
  text,
  tiles,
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
        keys('!insights.answerExport.format.csv', 'insights.answerExport.format.ndjson'),
        keys('*!startExport'),
      ),
    ),
    beat(4, card(done('@emailed'), rows(['=answers.csv']))),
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
    beat(1, keys('sources', '*!citeChange')),
    beat(1, keys('*!falling')),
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
      title('actionCenter.views.playbook'),
      rows(
        ['playbooks.options.rival.name', '~contentEditor.editor.image.ai.recommended'],
        ['playbooks.options.category.name'],
        ['playbooks.options.shelf.name'],
      ),
    ),
    beat(2, card(title('playbooks.options.rival.name'), keys('*!startRoute'))),
    beat(3, rows(['[x]', 'suggestCompetitors'], ['[x]', 'runAudit'], ['[ ]', '*@actionTask1'])),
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
  vRange: [
    beat(
      1,
      title('visibility'),
      keys('=24h', '=7d', '*!=30d', '=90d', 'allTime', 'custom'),
      card(score(58, 3)),
    ),
    beat(
      2,
      keys('=24h', '=7d', '=30d', '=90d', 'allTime', '*!custom'),
      field('=1 March', 'dateFrom'),
      field('=31 March', 'dateTo'),
    ),
    beat(
      3,
      title('nav.mentions'),
      keys('=24h', '=7d', '=30d', '=90d', '!custom'),
      rows([YOU, '#58'], [RIVAL, '#64']),
    ),
  ],
  vCards: [
    beat(1, tiles('*=→', ['visibility', '58'], ['nav.mentions', '124'], ['nav.citations', '86'])),
    beat(
      1,
      tiles(
        '=→',
        ['insights.kpi.avgPosition', '2.4'],
        ['insights.kpi.citationRate', '22%'],
        ['shareOfVoice', '31%'],
      ),
    ),
    beat(
      2,
      tiles(
        '=→',
        ['insights.kpi.avgPosition', '2.4'],
        ['insights.kpi.citationRate', '22%'],
        ['*shareOfVoice', '31%'],
      ),
    ),
    beat(3, tiles('=→', ['!shareOfVoice', '31%'], ['visibility', '58'], ['nav.mentions', '124'])),
  ],
  vFilter: [
    beat(
      1,
      title('funnelStage'),
      keys(
        'common.all',
        'insights.funnel.stage.learn.name',
        'insights.funnel.stage.compare.name',
        '*!choose',
      ),
      card(score(41)),
    ),
    beat(2, keys('topic', 'filterRegion', '*!aiModel'), menu('=ChatGPT', '*=Gemini')),
    beat(3, field('=…/dashboard/insights?platform=gemini'), card(score(33))),
  ],
  vTrend: [
    beat(1, title('visibility'), keys('*!rolling', 'trendDaily'), trend()),
    beat(2, keys('rolling', '*!trendDaily'), trend(true)),
    beat(3, keys('!rolling', 'trendDaily'), trend(), done('@actionTitle')),
  ],
  vTopics: [
    beat(
      1,
      title('topicMap'),
      rows(['@topic1', '#62', '#40'], ['@topic2', '#35', '#58'], ['@topic3', '#20', '#51']),
    ),
    beat(
      2,
      title('gapToLeader'),
      rows(['@topic3', '=31'], ['@topic2', '=23'], ['@topic1', '~insights.topicMap.lead']),
    ),
    beat(3, rows(['*@topic3', '=31'], ['@topic2', '=23'])),
    beat(3, title('@topic3'), rows(['@q5', '#20'])),
  ],
  vLost: [
    beat(
      1,
      keys('=24h', '*!=7d', '=30d', '=90d', 'allTime', 'custom'),
      card(title('lostWon'), rows(['lostPromptsHalf', '-3'], ['insights.moves.won', '+5'])),
    ),
    beat(2, title('lostWon'), rows(['*lostPromptsHalf', '-3'], ['insights.moves.won', '+5'])),
    beat(3, keys('*lostDetail')),
    beat(3, title('lostPromptsHalf'), rows(['@q3', RIVAL], ['@q1', RIVAL_2])),
  ],
  vTrack: [
    beat(1, title('opportunitiesCard'), rows(['@topic3', RIVAL], ['@topic2', RIVAL_2])),
    beat(2, rows(['@topic3', '*reviewTrack'], ['@topic2', 'reviewTrack'])),
    beat(
      3,
      title('@topic3'),
      rows(['[x]', '@q5'], ['*[ ]', '@q4']),
      keys('insights.opportunities.track'),
    ),
    beat(3, done('@tracked1')),
  ],
  vPicture: [
    beat(1, title('leaderboard'), rows([RIVAL, '#64'], [YOU, '#58']), keys('*savePicture')),
    beat(2, title('leaderboard'), menu('*downloadPng', 'copyImage')),
    beat(2, done('=leaderboard.png')),
  ],
  vHealth: [
    beat(1, title('dataHealth'), rows(['=ChatGPT', '=210 / 210'], ['=Gemini', '=198 / 210'])),
    beat(2, title('missingAnswers'), rows(['=ChatGPT', '=0'], ['=Gemini', '=12'])),
    beat(3, rows(['=ChatGPT', '~insights.dataHealth.received'], ['=Gemini', '_missingAnswers'])),
  ],
  vTone: [
    beat(
      1,
      keys('summary', '*!answers'),
      rows(['@q1', '~praise'], ['@q2', '_neutral'], ['@q3', '_criticism']),
    ),
    beat(1, keys('*!sentiment', 'sortBy'), menu('mentions.table.allSentiments', '*criticism')),
    beat(2, keys('!sentiment', '*!sortBy'), menu('mentions.table.sortNewest', '*mostNegative')),
    beat(
      3,
      keys('=24h', '=7d', '*!=30d', '=90d', 'custom'),
      rows(['@q3', '_criticism'], ['@q5', '_criticism']),
    ),
  ],
  vRead: [
    beat(1, keys('summary', '!answers'), rows(['*@q3', '=ChatGPT'], ['@q1', '=Gemini'])),
    beat(2, side(title('@q3'), quote('@critic'), title('fullResponse'))),
    beat(3, side(title('answerCitations'), rows(['=beanreview.example/top'], [PAGE]))),
  ],
  vSend: [
    beat(
      1,
      keys('summary', '!answers'),
      rows(['*[x]', '@q3', '_criticism'], ['[x]', '@q5', '_criticism'], ['[ ]', '@q1', '~praise']),
    ),
    beat(2, note('@selected'), keys('*sendToActionCenter', 'exportTicked')),
    beat(3, title('actionCenter'), rows(['@q3', '~toDo'])),
  ],
  vMentionsCsv: [
    beat(1, title('nav.mentions'), keys('=24h', '=7d', '=30d', '*!=90d', 'custom')),
    beat(2, keys('summary', '*!answers'), rows(['@q1', '~praise'], ['@q3', '_criticism'])),
    beat(3, keys('copySummary', '*exportCsv')),
    beat(3, done('=mentions.csv')),
    beat(
      4,
      rows(['*[x]', '@q1', '~praise'], ['[x]', '@q3', '_criticism']),
      keys('sendToActionCenter', '*exportTicked'),
    ),
  ],
  vWords: [
    beat(1, keys('summary', 'answers', '*!perception'), rows(['@word1', '#48'], ['@word2', '#22'])),
    beat(2, title('attributeMap'), rows(['@word1', '#48', '#30'], ['@word2', '#22', '#51'])),
    beat(3, title('attributeGap'), rows(['@word2', RIVAL, '#51'])),
  ],
  vBeside: [
    beat(
      1,
      keys('!summary', 'answers'),
      title('competitorFraming'),
      rows([RIVAL, '~praise'], [RIVAL_2, '_neutral']),
    ),
    beat(2, title('alsoNamesYou'), rows([RIVAL, '#44'], [RIVAL_2, '#18'])),
    beat(3, keys('summary', '*!answers'), menu(`*${RIVAL}`, RIVAL_2)),
    beat(3, rows(['@q1', RIVAL], ['@q3', RIVAL])),
  ],
  vMentionTrend: [
    beat(1, title('nav.mentions'), keys('=24h', '=7d', '*!=30d', '=90d', 'custom'), trend()),
    beat(
      2,
      title('mentionTrend'),
      keys('mentions.overview.trend.mentions', '*!mentionRate', 'trendNet'),
      trend(),
    ),
    beat(
      3,
      title('mentionTrend'),
      keys('mentions.overview.trend.mentions', 'mentionRate', '*!trendNet'),
      trend(true),
    ),
  ],
  vCorrect: [
    beat(1, keys('summary', '!answers'), rows(['*@q1', '_criticism'], ['@q2', '_neutral'])),
    beat(2, side(title('@q1'), quote('@praise'), keys('*sentimentWrong'))),
    beat(3, side(keys('*!praise', 'neutral', 'criticism'), keys('*saveCorrection'))),
    beat(3, rows(['@q1', '~praise'], ['@q2', '_neutral'])),
  ],
  vCiteRange: [
    beat(
      1,
      title('nav.citations'),
      keys('=24h', '=7d', '=30d', '*!=90d', 'allTime', 'custom'),
      rows(['=coffeeforum.example/beans', '=142'], [PAGE, '=61']),
    ),
    beat(
      2,
      keys('=24h', '=7d', '=30d', '=90d', 'allTime', '*!custom'),
      field('=1 October', 'dateFrom'),
      field('=31 December', 'dateTo'),
    ),
    beat(
      3,
      keys('sources', '!urls', 'citeChange'),
      rows(['=beanreview.example/top', '=88'], [PAGE, '=49']),
    ),
  ],
  vTopUrls: [
    beat(1, keys('=24h', '=7d', '*!=30d', '=90d', 'allTime', 'custom'), keys('domains', '*!urls')),
    beat(
      2,
      title('citationsCount'),
      rows(
        ['=coffeeforum.example/beans', '=142'],
        ['=beanreview.example/top', '=88'],
        [PAGE, '=61'],
      ),
    ),
    beat(3, rows(['*=coffeeforum.example/beans', '=142'], ['=beanreview.example/top', '=88'])),
    beat(3, title('=coffeeforum.example/beans'), rows(['@q3', '=ChatGPT'], ['@q1', '=Gemini'])),
  ],
  vOwnBest: [
    beat(
      1,
      title('urls'),
      keys('*!you', 'competitors', 'thirdParty'),
      rows([PAGE, '=17'], [PAGE_2, '=9']),
    ),
    beat(
      2,
      keys('=24h', '=7d', '=30d', '*!=90d', 'allTime', 'custom'),
      rows([PAGE, '=61'], [PAGE_3, '=34'], [PAGE_2, '=20']),
    ),
    beat(3, rows([`*${PAGE}`, '=61'], [PAGE_3, '=34'])),
    beat(4, title(PAGE), card(title('promptsBreakdown'), rows(['@q3', '=28'], ['@q1', '=19']))),
  ],
  vPlaces: [
    beat(1, keys('*!domains', 'urls'), keys('you', 'competitors', '*!thirdParty')),
    beat(
      2,
      keys('=24h', '=7d', '*!=30d', '=90d', 'allTime', 'custom'),
      rows(['=coffeeforum.example', '#42'], ['=beanreview.example', '#31']),
    ),
    beat(
      3,
      keys('domains', '*!urls'),
      rows(['=beanreview.example/top', '=88'], ['=coffeeforum.example/beans', '=42']),
    ),
  ],
  vOutreach: [
    beat(
      1,
      keys('gaps', '*!outreach'),
      rows(['=coffeeforum.example', '=42'], ['=beanreview.example', '=31']),
    ),
    beat(
      2,
      title('competitorsNamed'),
      rows(['=beanreview.example/top', RIVAL], ['=coffeeforum.example/beans', RIVAL_2]),
    ),
    beat(3, keys('*exportCsv')),
    beat(3, done('=outreach.csv')),
  ],
  vRivalSources: [
    beat(1, keys('!gaps', 'outreach'), keys('*!byCompetitor', 'citations.page.gapList')),
    beat(2, menu(`*${RIVAL}`, RIVAL_2)),
    beat(
      3,
      title('alsoCitesUs'),
      rows(['=beanreview.example', '=18'], ['=coffeeforum.example', '=0']),
    ),
  ],
  vClasses: [
    beat(
      1,
      keys('sources', '*!citationSummary'),
      title('sourceClasses'),
      rows(
        ['citations.classes.names.yours', '#18'],
        ['citations.classes.names.earned', '#46'],
        ['citations.classes.names.social', '#21'],
      ),
    ),
    beat(
      2,
      rows(['*citations.classes.names.social', '#21'], ['citations.classes.names.gap', '#9']),
    ),
    beat(2, keys('!sources', 'citationSummary'), rows(['=coffeeforum.example', '=42'])),
    beat(3, title('citesOverTime'), trend()),
  ],
  vYoutube: [
    beat(
      1,
      keys('*!youtube', 'social'),
      rows(['=How to pull espresso', '=24'], ['=Espresso at home', '=11']),
    ),
    beat(
      2,
      keys('common.all', 'ours', '*!others'),
      rows(['=How to pull espresso', '=24'], ['=Espresso at home', '=11']),
    ),
    beat(3, rows(['=How to pull espresso', '=24'], ['=Espresso at home', '*markOurs'])),
    beat(3, keys('common.all', '!ours', 'others'), rows(['=Espresso at home', '~ours'])),
  ],
  vSocial: [
    beat(
      1,
      keys('youtube', '*!social'),
      keys('!channels', 'posts'),
      rows(['=Reddit', '=64'], ['=LinkedIn', '=18']),
    ),
    beat(
      2,
      keys('channels', '*!posts'),
      rows(['=Which beans for espresso?', '=12'], ['=My coffee box review', '=7']),
    ),
    beat(
      3,
      keys('citations.page.social.columns.post', '*!communities'),
      rows(['=r/examplecoffee', '=38'], ['=r/examplebeans', '=14']),
    ),
  ],
  vCiteCsv: [
    beat(1, keys('domains', '*!urls'), rows(['=beanreview.example/top', '=88'], [PAGE, '=61'])),
    beat(
      2,
      keys('=24h', '=7d', '*!=30d', '=90d', 'allTime', 'custom'),
      keys('topic', 'filterRegion'),
    ),
    beat(3, keys('*exportCsv')),
    beat(3, done('=citations.csv')),
  ],
  vShelfRead: [
    beat(
      1,
      keys('*!shelf', 'categories', 'shopProducts'),
      title('@q3'),
      rows(['@product', YOU], ['=House espresso, 1 kg', RIVAL]),
    ),
    beat(2, keys('allChannels', '*!=ChatGPT'), rows(['@product', YOU])),
    beat(3, title('@q3'), rows(['@product', '_notYourSite'])),
  ],
  vProductViews: [
    beat(1, keys('shelf', 'categories', '*!shopProducts'), keys('=7d', '!=30d', '=90d')),
    beat(
      2,
      keys('common.all', '*!neverShown', 'notBought'),
      rows(['=Decaf blend, 500 g', '=0'], ['=Gift box, 3 bags', '=0']),
    ),
    beat(3, keys('common.all', 'neverShown', '*!notBought'), rows(['@product', '=38'])),
    beat(4, rows(['*@product', '=38'])),
    beat(4, title('@product'), card(title('whyNotYou'), rows([YOU, RIVAL]))),
  ],
  vCategoryPlan: [
    beat(1, keys('shelf', '*!categories'), rows(['@topic1', '#44'], ['@topic3', '#9'])),
    beat(2, rows(['@topic1', '#44', 'planActions'], ['@topic3', '#9', '*planActions'])),
    beat(
      3,
      title('@topic3'),
      rows(
        ['[x]', 'shopping.plan.types.create_content'],
        ['[x]', 'shopping.plan.types.get_listed'],
      ),
      keys('!me', 'agent'),
    ),
    beat(
      3,
      title('actionCenter'),
      rows(
        ['shopping.plan.types.create_content', '~toDo'],
        ['shopping.plan.types.get_listed', '~toDo'],
      ),
    ),
  ],
  vFeed: [
    beat(1, title('nav.products'), keys('shelf', '*!readiness')),
    beat(
      2,
      title('shopping.readiness.title'),
      rows(
        ['[ ]', 'shopping.readiness.checks.catalog.title'],
        ['[ ]', 'shopping.readiness.checks.merchantCenter.title'],
      ),
    ),
    beat(3, rows(['shopping.readiness.checks.catalog.title', '*readyConnect']), keys('addFeed')),
    beat(
      3,
      rows(
        ['[x]', 'shopping.readiness.checks.catalog.title'],
        ['[ ]', 'shopping.readiness.checks.merchantCenter.title'],
      ),
    ),
  ],
  vProductRivals: [
    beat(1, keys('shelf', '*!shopCompetitors'), rows([RIVAL, '=52'], [RIVAL_2, '=17'])),
    beat(2, rows(['*=House espresso, 1 kg', '=31'], ['=Morning blend, 500 g', '=12'])),
    beat(2, side(title('=House espresso, 1 kg'), rows(['@q3', '=ChatGPT'], ['@q1', '=Gemini']))),
    beat(3, keys('*exportCsv')),
    beat(3, done('=competitor-products.csv')),
  ],
  acOpen: [
    beat(1, title('allView'), rows(['*@actionTitle', '=92'], ['@auditFix1', '=74'])),
    beat(2, side(title('@actionTitle'), title('whatHappened'), text('@actionReason'))),
    beat(3, side(title('@actionTitle'), title('doneWhen'), text('@goalLine'), keys('*!tasks'))),
    beat(3, side(title('tasks'), rows(['[ ]', '@actionTask1'], ['[ ]', '@actionTask2']))),
  ],
  acBasis: [
    beat(1, title('allView'), rows(['*@actionTitle', '=92'], ['@auditFix1', '=74'])),
    beat(
      2,
      side(
        title('@actionTitle'),
        keys('*!affectedTab', 'signalsTab'),
        rows(['@q3', '=ChatGPT'], [PAGE, '=Gemini']),
      ),
    ),
    beat(
      3,
      side(
        title('@actionTitle'),
        keys('affectedTab', '*!signalsTab'),
        rows(['@signalLost', '-8'], ['@moveDrop', '-4']),
      ),
    ),
  ],
  acWhere: [
    beat(1, title('nav.signals'), keys('!sheets.periods.7d', 'sheets.periods.30d'), trend(true)),
    beat(2, rows(['@signalLost', '-8']), note('@watchRuns')),
    beat(2, rows(['@signalLost', '-8']), done('@actionTitle')),
    beat(
      3,
      keys('*!acSource'),
      menu(
        '!actionCenter.actionsPage.sources.signals',
        'nav.audit',
        'nav.chat',
        'actionCenter.actionsPage.sources.manual',
      ),
    ),
  ],
  acRisks: [
    beat(1, keys('*!recover', 'protect', 'fixCategory'), rows(['@actionTitle', '=92'])),
    beat(2, keys('recover', '*!protect', 'fixCategory'), rows([PAGE_2, '=71'])),
    beat(
      2,
      keys('recover', 'protect', '*!fixCategory'),
      rows(['@auditFix1', '=74'], ['@auditFix2', '=58']),
    ),
    beat(
      3,
      title('priorityScore'),
      rows(['*@actionTitle', '=92', '~critical'], ['@auditFix1', '=74']),
    ),
  ],
  acGrow: [
    beat(1, keys('*!growth', 'compete'), rows(['@draftIdea', '=81'], ['@topic3', '=63'])),
    beat(2, keys('growth', '*!compete'), rows([RIVAL, '=77'], [RIVAL_2, '=52'])),
    beat(
      3,
      title('priorityScore'),
      rows(['*@draftIdea', '=81'], [RIVAL, '=77'], ['@topic3', '=63']),
    ),
    beat(3, side(title('@draftIdea'), text('@draftWhy'))),
  ],
  acAssign: [
    beat(1, side(title('@actionTitle'), keys('acInProgress', '*assignee', 'dueDate'))),
    beat(2, side(title('@actionTitle'), menu('everyone', '*=Maya', '=Leo'))),
    beat(3, keys('*!assignee', '!=Maya'), rows(['@actionTitle', '=Maya'], ['@auditFix2', '=Maya'])),
  ],
  acStatus: [
    beat(1, title('allView'), rows(['*@actionTitle', '=92'], ['@auditFix1', '=74'])),
    beat(
      2,
      side(title('@actionTitle'), field('*acInProgress', 'acStatusField'), field('=', 'dueDate')),
    ),
    beat(
      3,
      side(
        title('@actionTitle'),
        field('acInProgress', 'acStatusField'),
        field('*=15 January', 'dueDate'),
      ),
    ),
    beat(
      4,
      side(title('@auditFix2'), field('*acDismissed', 'acStatusField')),
      menu(
        'actionCenter.dismissReason.already_done.label',
        '!actionCenter.dismissReason.not_now.label',
      ),
    ),
  ],
  acBoard: [
    beat(1, title('allView'), keys('acList', '*!acBoardView', 'acSummaryView')),
    beat(
      2,
      title('suggested'),
      card(title('@actionTitle'), keys('*!accept', 'acAssignButton', 'acDismiss')),
    ),
    beat(3, columns(['acToDo', '*@actionTitle'], ['acInProgress', '@auditFix1'], ['completed'])),
    beat(3, columns(['acToDo'], ['acInProgress', '@actionTitle'], ['completed', '@auditFix1'])),
  ],
  acMonth: [
    beat(1, title('allView'), keys('acList', 'acBoardView', '*!acSummaryView')),
    beat(2, rows(['startHere', '=5'], ['*atRisk', '=7'], ['acOpportunities', '=12'])),
    beat(
      3,
      title('thisMonth'),
      rows(
        ['actionCenter.actionsPage.monthSummary.tiles.came.label', '=18'],
        ['actionCenter.actionsPage.monthSummary.tiles.completed.label', '=9'],
        ['actionCenter.actionsPage.monthSummary.tiles.stuck.label', '=2'],
      ),
    ),
    beat(4, title('thisMonth'), keys('*acCopySummary', 'kpis')),
    beat(4, title('kpis'), rows(['visibility', '#58', '+3'], ['shareOfVoice', '#29', '+2'])),
  ],
  acExport: [
    beat(1, keys('!acSource', '*!assignee'), rows(['@actionTitle', '=92'], ['@auditFix1', '=74'])),
    beat(2, keys('*exportCsv'), rows(['@actionTitle', '=92'], ['@auditFix1', '=74'])),
    beat(2, side(done('=actions.csv'), rows(['@actionTitle', '=92'], ['@auditFix1', '=74']))),
    beat(3, side(title('@actionTitle'), menu('exportCsv', '*exportExcel'))),
    beat(4, side(title('@actionTitle'), menu('exportExcel', '*copyTicket'))),
    beat(4, side(title('copyTicket'), keys('!=Jira', '=Linear', '=Notion'), text('@actionTitle'))),
  ],
  acNew: [
    beat(1, title('allView'), keys('*newAction')),
    beat(2, side(title('newAction'), field('*@ownAction'))),
    beat(3, side(title('newAction'), field('@ownAction'), field('*@q5', 'aboutField'))),
    beat(
      4,
      side(
        title('newAction'),
        field('@ownAction'),
        field('@q5', 'aboutField'),
        keys('*!createAction'),
      ),
    ),
    beat(4, rows(['@ownAction', '~isNew'], ['@actionTitle', '=92'])),
  ],
  acAgent: [
    beat(1, title('allView'), rows(['*@actionTitle', '=92'], ['@auditFix1', '=74'])),
    beat(2, side(title('@actionTitle'), keys('*!doItForMe'))),
    beat(3, side(title('@auditFix1'), menu('*runAgent', 'exportCsv'))),
    beat(4, done('@agentReady'), side(title('@draftIdea'), text('@draftText'))),
    beat(4, title('tasks'), rows(['*[x]', '@actionTask1'], ['[ ]', '@actionTask2'])),
  ],
  acSetup: [
    beat(
      1,
      title('setupPhase'),
      rows(
        ['playbooks.steps.google.title', 'connect'],
        ['playbooks.steps.competitors.title', 'playbooks.actionsShort.add_competitors'],
      ),
    ),
    beat(
      2,
      title('setupPhase'),
      rows(
        ['playbooks.steps.google.title', 'connect'],
        ['playbooks.steps.competitors.title', '*!playbooks.actionsShort.add_competitors'],
      ),
    ),
    beat(
      2,
      card(title('playbooks.steps.competitors.title'), rows(['[x]', RIVAL], ['*[ ]', RIVAL_2])),
    ),
    beat(
      3,
      title('setupPhase'),
      rows(
        ['playbooks.steps.google.title', 'connect'],
        ['playbooks.steps.competitors.title', '~=✓'],
      ),
    ),
  ],
  acSteps: [
    beat(
      1,
      rows(['@actionTask1', '*assignStep'], ['@actionTask2', 'assignStep']),
      menu('=Maya', '!=Leo'),
    ),
    beat(2, rows(['@actionTask1', '~=Leo'], ['@actionTask2', '*skipStep'])),
    beat(
      3,
      keys('acList', '*!acBoardView'),
      columns(['toDo', '@actionTask1'], ['inProgress', '@draftIdea'], ['done', '@auditFix1']),
    ),
  ],
  acRoute: [
    beat(
      1,
      title('playbookView'),
      card(title('playbooks.options.rival.name'), keys('*changeRoute')),
    ),
    beat(
      2,
      card(title('playbooks.options.compare.name'), keys('*switchRoute')),
      card(title('playbooks.options.lists.name'), keys('switchRoute')),
    ),
    beat(
      3,
      card(
        title('playbooks.options.compare.name'),
        rows([YOU, '#24'], ['target', '#31']),
        keys('*editTarget'),
      ),
    ),
    beat(3, card(field('*=35%', 'playbooks.target.yourTarget'), keys('!playbooks.target.save'))),
  ],
  acSigFind: [
    beat(
      1,
      title('nav.signals'),
      keys('*sigImpact'),
      menu(
        '*!sigHigh',
        'actionCenter.signalsPage.impact.medium',
        'actionCenter.signalsPage.impact.low',
      ),
    ),
    beat(
      2,
      keys('!sigHigh', 'sigSource', '*!sigPlatform'),
      rows(['@signalLost', '-8'], ['@moveDrop', '-4']),
    ),
    beat(3, keys('*exportCsv'), rows(['@signalLost', '-8'], ['@moveDrop', '-4'])),
    beat(3, card(done('=signals.csv'))),
  ],
  acSigDays: [
    beat(
      1,
      title('nav.signals'),
      keys('sheets.periods.7d', '*!sheets.periods.30d', 'sheets.periods.90d'),
    ),
    beat(
      2,
      card(title('importantSignals'), rows(['sheets.periods.30d', '=14', '-6'])),
      trend(true),
    ),
    beat(3, rows(['newSignals', '=21'], ['resolvedSignals', '=26'])),
  ],
  acSigAction: [
    beat(1, title('nav.signals'), rows(['*@signalLost', '-8'], ['@moveDrop', '-4'])),
    beat(2, side(title('@signalLost'), title('usedBy'), rows(['*@actionTitle', '=92']))),
    beat(3, card(title('@actionTitle'), rows(['[ ]', '@actionTask1'], ['[ ]', '@actionTask2']))),
  ],
  acSigClose: [
    beat(1, title('nav.signals'), rows(['*@signalLost', '_isNew'], ['@moveDrop', '_isNew'])),
    beat(2, side(title('@signalLost'), keys('*acknowledge', 'sigDismiss', '!markResolved'))),
    beat(3, side(title('@signalLost'), keys('sigDismiss', '*!markResolved'))),
    beat(
      3,
      rows(['@signalLost', '~actionCenter.signalsPage.status.resolved'], ['@moveDrop', '_isNew']),
    ),
  ],
  acSigWatch: [
    beat(1, title('nav.signals'), card(title('beingWatched'), rows(['@signalLost']))),
    beat(2, card(title('beingWatched'), rows(['@signalLost']), note('@watchRuns'))),
    beat(3, title('nav.signals'), rows(['@moveDrop', '-4'], ['@actionReason', '-9'])),
  ],
  cPick: [
    beat(1, title('nav.contentOpportunities'), rows(['@draftIdea', '#84'], ['@q4', '#61'])),
    beat(2, rows(['*@draftIdea', '#84'], ['@q4', '#61'])),
    beat(
      3,
      rows(['@draftIdea', '#84'], ['@q4', '#61']),
      side(
        title('@draftIdea'),
        note('@draftWhy'),
        title('sourceData'),
        rows([YOU, '#35'], [RIVAL, '#57']),
      ),
    ),
  ],
  cWriteThis: [
    beat(1, rows(['@draftIdea', '#84'], ['@q4', '#61']), menu('*writeThis', 'sendToEditor')),
    beat(2, card(title('writeThis'), text('@draftIdea'))),
    beat(3, title('@draftIdea'), text('@draftText'), rows(['@draftIdea', '_inReview'])),
  ],
  cStage: [
    beat(
      1,
      title('nav.contentOpportunities'),
      keys('insights.funnel.stage.learn.name', 'insights.funnel.stage.compare.name', '*!choose'),
    ),
    beat(2, keys('!choose', '*!hideOnSite'), rows(['@q3', '#84'], ['@q5', '#61'])),
    beat(
      3,
      keys('content.filters.allTopics', '*content.filters.allTypes', 'content.filters.allImpacts'),
      rows(['@q3', '#84']),
    ),
  ],
  cIdeaDates: [
    beat(
      1,
      title('nav.contentOpportunities'),
      menu('content.suggestedRange.all', 'content.suggestedRange.month', '*last30'),
    ),
    beat(2, menu('*highestScore', 'content.sort.newest')),
    beat(2, rows(['@draftIdea', '#84'], ['@q4', '#61'])),
  ],
  cNewIdeas: [
    beat(1, title('nav.contentOpportunities'), keys('*!newIdeas')),
    beat(2, card(title('newIdeas'), field('*@topic1', 'ideaFocus'))),
    beat(3, card(title('newIdeas'), field('@topic1', 'ideaFocus'), field('=3', 'howManyIdeas'))),
    beat(3, rows(['@draftIdea', '~isNew'], ['@q3', '~isNew'])),
  ],
  cIdeaBrief: [
    beat(1, rows(['*@draftIdea', '#84'], ['@q4', '#61'])),
    beat(2, side(title('@draftIdea'), keys('sendToEditor', '*!buildBrief'))),
    beat(2, side(title('@draftIdea'), rows(['@word1'], ['@word2']))),
    beat(3, keys('!exportIdea'), menu('content.exportOne.csv', '*exportIdeaWord')),
  ],
  cIdeaTeam: [
    beat(1, rows(['*@draftIdea', '#84'], ['@q4', '#61'])),
    beat(2, side(title('@draftIdea'), keys('*!sendIdea', 'sendToEditor'))),
    beat(3, title('actionCenter'), rows(['@draftIdea', '_toDo'], ['@actionTitle', '_inProgress'])),
  ],
  cIdeaBoard: [
    beat(1, title('nav.contentOpportunities'), keys('content.board.view.list', '*!ideaBoard')),
    beat(
      2,
      columns(['content.status.new', '@q3', '@q5'], ['inProgress', '@draftIdea'], ['done', '@q4']),
    ),
    beat(
      3,
      columns(['content.status.new', '@q3', '@q5'], ['inProgress', '*@draftIdea'], ['done', '@q4']),
    ),
  ],
  cIdeaSkip: [
    beat(1, rows(['@q5', '#38'], ['@draftIdea', '#84']), menu('sendToEditor', '*dismissIdea')),
    beat(2, card(title('dismissIdea'), menu('*notRelevant', 'wrongAngle'))),
    beat(3, card(title('dismissIdea'), menu('notRelevant', '*wrongAngle'))),
  ],
  cIdeaCsv: [
    beat(
      1,
      keys('*!choose', 'content.filters.allTopics'),
      rows(['@draftIdea', '#84'], ['@q5', '#61']),
    ),
    beat(2, title('nav.contentOpportunities'), keys('*!exportCsv')),
    beat(2, done('exportCsv'), rows(['@draftIdea', '#84'], ['@q5', '#61'])),
  ],
  cIdeaHook: [
    beat(1, title('nav.contentOpportunities'), keys('exportCsv', '*!ideaWebhook')),
    beat(
      2,
      card(title('ideaWebhook'), field('*=https://hooks.brewline.example/ideas', 'webhookUrl')),
    ),
    beat(
      3,
      card(
        title('ideaWebhook'),
        keys('*!testWebhook', 'content.webhook.save'),
        done('content.webhook.testSuccess'),
      ),
    ),
    beat(4, keys('*!deliveries'), rows(['content.webhook.eventOpportunitySent', '~=200'])),
  ],
  cPlanFilter: [
    beat(
      1,
      title('nav.contentPlan'),
      keys('*!planCreate', 'planOptimize', 'planProtect'),
      rows(['@draftIdea', '#84']),
    ),
    beat(2, keys('planCreate', '*!planOptimize', 'planProtect'), rows([PAGE, '#71'])),
    beat(3, keys('planCreate', 'planOptimize', '*!planProtect'), rows([PAGE_2, '#48'])),
  ],
  cPlanAssign: [
    beat(1, rows(['@draftIdea', '#84']), menu('*assignTo', 'markPriority')),
    beat(2, card(title('assignTo'), rows(['=Maya'], ['=Leo'])), keys('*!assignIt')),
    beat(3, title('actionCenter'), rows(['@draftIdea', '=Maya', '_toDo'])),
  ],
  cPlanFirst: [
    beat(1, rows(['@draftIdea', '#84'], [PAGE, '#71']), menu('assignTo', '*markPriority')),
    beat(
      2,
      title('contentEditor.plan.listTitle'),
      rows([PAGE, '~contentEditor.plan.cards.priority.title', '#71'], ['@draftIdea', '#84']),
    ),
    beat(3, rows(['@draftIdea', '#84']), menu('markPriority', '*hideRow')),
  ],
  cPlanBoard: [
    beat(1, title('nav.contentPlan'), keys('contentEditor.plan.board.view.list', '*!planBoard')),
    beat(2, columns(['toDo', '@q4', '@draftIdea'], ['inReview', PAGE])),
    beat(3, columns(['toDo', '@q4'], ['inReview', PAGE, '@draftIdea'])),
  ],
  cPlanMix: [
    beat(1, title('nav.contentPlan'), open('*citedMix')),
    beat(2, open('!citedMix'), rows(['@topic1', '#46'], ['@topic2', '#31'])),
    beat(3, title('@draftIdea'), text('@draftText')),
  ],
  cCalDate: [
    beat(1, columns(['unscheduled', '@draftIdea'], ['=28']), menu('*setDate')),
    beat(2, card(title('setDate'), field('*=28'))),
    beat(3, columns(['unscheduled'], ['=28', '@draftIdea']), menu('setDate', '*clearDate')),
  ],
  cCalView: [
    beat(1, title('nav.contentCalendar'), keys('fourWeeks', '*!oneWeek')),
    beat(
      2,
      keys('*!allAuthors', 'allStatuses'),
      menu('=Maya', 'contentEditor.calendar.author.agent'),
    ),
    beat(
      3,
      keys('allAuthors', '*!allStatuses'),
      columns(['=28', '@draftIdea'], ['=29'], ['=30', '@q4']),
    ),
  ],
  cCalFile: [
    beat(1, title('nav.contentCalendar'), keys('*!calendarFile')),
    beat(2, columns(['=28', '@draftIdea'], ['=29'], ['=30', '@q4'])),
  ],
  cNewPage: [
    beat(1, title('nav.contentEditor'), keys('*!newPage')),
    beat(2, card(title('newPage'), rows(['*fromScratch'], ['improvePage']))),
    beat(3, card(title('whoDoesIt'), rows(['*me'], ['agent']))),
    beat(4, keys('*!openEditor')),
    beat(4, title('@draftIdea'), text('@draftText')),
  ],
  cOldPage: [
    beat(1, title('nav.contentEditor'), keys('*!newPage')),
    beat(2, card(title('newPage'), rows(['fromScratch'], ['*improvePage']))),
    beat(3, card(field(PAGE, 'pageUrl'), keys('*!importPage'))),
    beat(3, title(PAGE), text('@draftText')),
  ],
  cBrief: [
    beat(1, side(title('@draftIdea'), keys('*!brief', 'rules'))),
    beat(1, side(title('brief'), keys('*!briefRun'))),
    beat(2, side(title('brief'), rows(['@q3'], ['@faqQ']), keys('*briefEdit'))),
    beat(3, side(title('brief'), rows(['@q3'], ['@faqQ']), keys('*!briefRewrite'))),
    beat(3, title('@draftIdea'), text('@draftText')),
  ],
  cFixRules: [
    beat(
      1,
      side(
        title('@draftIdea'),
        keys('brief', '*!rules'),
        rows(['[ ]', '@auditFix1'], ['[ ]', '@auditFix2']),
      ),
    ),
    beat(2, side(keys('*!fixRules'), rows(['[ ]', '@auditFix1'], ['[ ]', '@auditFix2']))),
    beat(3, quote('@draftText'), keys('*!acceptIt', 'rejectIt')),
    beat(3, side(rows(['[x]', '@auditFix1'], ['[x]', '@auditFix2']))),
  ],
  cInputs: [
    beat(
      1,
      title('@draftIdea'),
      keys('*nextInput'),
      quote('contentEditor.editor.placeholders.label'),
    ),
    beat(2, title('@draftIdea'), field('*@inputFact', 'contentEditor.editor.placeholders.label')),
    beat(3, title('@draftIdea'), done('@inputFact')),
  ],
  cQuality: [
    beat(1, side(title('@draftIdea'), keys('rules', '*!quality'))),
    beat(2, side(rows(['eeat', '#58'], ['trust', '#64'], ['readability', '#81']))),
    beat(
      3,
      side(
        title('yourTodos'),
        rows(
          ['[ ]', 'contentEditor.editor.quality.todos.byline.title.addAuthor'],
          ['[ ]', 'contentEditor.editor.quality.todos.originalData.title'],
        ),
      ),
    ),
  ],
  cSources: [
    beat(
      1,
      side(
        title('@draftIdea'),
        keys('contentEditor.editor.panel.tabs.instructions', '*!usedSources'),
      ),
    ),
    beat(2, side(title('usedSources'), rows(['[x]', '@q3'], ['*[ ]', RIVAL]), keys('addSource'))),
    beat(
      3,
      side(title('usedSources'), rows(['[x]', '@q3'], ['[ ]', RIVAL]), keys('*!rebuildSources')),
    ),
  ],
  cImage: [
    beat(1, title('@draftIdea'), keys('*addImage')),
    beat(
      2,
      card(
        title('addImage'),
        keys('contentEditor.editor.image.tabs.address', '*!generateImage'),
        field('@topic1', 'contentEditor.editor.image.ai.prompt'),
      ),
    ),
    beat(
      3,
      card(
        title('contentEditor.editor.image.ai.style'),
        keys(
          '*!contentEditor.editor.image.ai.styles.brand',
          'contentEditor.editor.image.ai.styles.illustration',
        ),
      ),
    ),
    beat(4, card(rows(['[x]', '=1'], ['[ ]', '=2']), keys('*!useImage'))),
    beat(
      4,
      title('@draftIdea'),
      note('contentEditor.editor.image.ai.aiGenerated'),
      text('@draftText'),
    ),
  ],
  cApproval: [
    beat(1, title('@draftIdea'), keys('*!shareApproval', 'exportPage')),
    beat(
      2,
      card(
        title('linkLasts'),
        keys('sheets.periods.7d', '!sheets.periods.30d'),
        keys('*!approvalLink'),
      ),
    ),
    beat(3, rows(['@draftIdea', '~saysYes'])),
    beat(3, rows(['@draftIdea', '_wantsChanges']), quote('@clientNote')),
  ],
  cExportPage: [
    beat(1, title('@draftIdea'), keys('*!exportPage', 'copyHtml')),
    beat(
      1,
      menu(
        '*contentEditor.editor.export.docx',
        'contentEditor.editor.export.html',
        'contentEditor.editor.export.md',
      ),
    ),
    beat(2, title('@draftIdea'), keys('exportPage', '*!copyHtml')),
  ],
  cHistory: [
    beat(1, title('@draftIdea'), keys('*!history', 'exportPage')),
    beat(
      2,
      card(
        title('contentEditor.editor.history.title'),
        rows(['contentEditor.editor.history.now'], ['contentEditor.status.ready', '*restoreIt']),
      ),
    ),
  ],
  cLivePage: [
    beat(1, title(PAGE), keys('usedSources', '*!livePage')),
    beat(
      2,
      keys('sheets.periods.7d', '*!sheets.periods.30d'),
      rows(
        ['contentEditor.editor.impact.metrics.citations', '=48', '-9'],
        ['contentEditor.editor.impact.metrics.aiVisits', '=112', '+14'],
      ),
    ),
    beat(3, rows(['@q3', '_lostHere'], ['@q1', '~contentEditor.editor.impact.metrics.citations'])),
  ],
  cOwnRules: [
    beat(1, side(title('@draftIdea'), keys('brief', '*!rules'))),
    beat(2, side(title('contentEditor.editor.rules.text.title'), field('*@ownRule', 'writeRule'))),
    beat(3, side(rows(['[x]', '@ownRule']), keys('*!saveRules'))),
  ],
  cLibFilter: [
    beat(
      1,
      title('nav.contentLibrary'),
      keys('!madeIn'),
      menu(
        'contentEditor.library.madeIn.editor',
        'contentEditor.library.madeIn.chat',
        '*contentEditor.library.madeIn.agent',
      ),
    ),
    beat(
      2,
      keys('!createdWhen'),
      menu('contentEditor.library.created.7d', '*contentEditor.library.created.30d'),
    ),
    beat(2, rows(['@draftIdea', '_inReview'], ['@q4', '_inReview'])),
  ],
  cLibLive: [
    beat(
      1,
      rows(['@draftIdea', '_contentEditor.status.ready']),
      menu('*draftStatus', 'exportWord'),
    ),
    beat(2, menu('inReview', '*publishedDraft')),
    beat(2, card(title('publishedDraft'), field(PAGE))),
    beat(2, rows(['@draftIdea', '~publishedDraft'])),
  ],
  cLibSend: [
    beat(1, title('nav.contentLibrary'), rows(['[x]', '@draftIdea'], ['*[ ]', '@q4'])),
    beat(2, keys('*!sendMany'), rows(['[x]', '@draftIdea'], ['[x]', '@q4'])),
    beat(3, done('@sentDraft')),
  ],
  cLibExport: [
    beat(
      1,
      title('nav.contentLibrary'),
      keys('*!inReview', 'publishedDraft'),
      rows(['@draftIdea', '_inReview']),
    ),
    beat(
      2,
      keys('!libraryExport'),
      menu('contentEditor.library.export.csv', '*libraryExcel', 'exportWord'),
    ),
  ],
  cLibArchive: [
    beat(1, rows(['@q5'], ['@draftIdea', '_inReview']), menu('draftStatus', '*archiveIt')),
    beat(2, keys('publishedDraft', '*!archivedTab'), rows(['@q5', '_archivedTab'])),
    beat(2, rows(['@q5', '_archivedTab']), menu('*restoreDraft')),
  ],
  cFaqPages: [
    beat(1, title('nav.contentFaqs'), keys('content.faqs.types.all', '*!noFaq')),
    beat(2, rows(['[ ]', PAGE], ['[ ]', PAGE_2], ['[ ]', PAGE_3])),
  ],
  cFaqAdd: [
    beat(1, title('nav.contentFaqs'), keys('*faqAdd')),
    beat(2, card(title('faqAdd'), field(PAGE_3), keys('*!content.faqs.add'))),
    beat(2, rows(['[ ]', PAGE_3, '~isNew'], ['[ ]', PAGE])),
  ],
  cFaqFile: [
    beat(1, keys('content.faqs.steps.questions', '*!faqAnswers'), rows([PAGE])),
    beat(2, card(title('@faqQ'), text('@faqA')), keys('*!faqDownload')),
    beat(3, rows([PAGE, '*faqCheck'])),
    beat(3, rows([PAGE, '~content.faqs.states.published'])),
  ],
  cFaqResults: [
    beat(1, title('nav.contentFaqs'), rows([PAGE, '*faqResults'])),
    beat(
      2,
      card(
        title('content.faqs.result.title'),
        rows(
          ['nav.citations', '=41', '+6'],
          ['contentEditor.editor.impact.metrics.aiVisits', '=88', '+12'],
        ),
      ),
    ),
    beat(3, card(title('@faqQ')), keys('content.faqs.result.keep', '*!faqAgain')),
  ],
  cSiteScore: [
    beat(1, card(title('siteScore'), score(64, 3))),
    beat(2, card(title('eeatCard'), rows(['eeat', '#52'], ['trust', '#61']))),
    beat(3, card(title('auditCategories'), rows(['@auditFix1', '#38'], ['@auditFix2', '#72']))),
  ],
  cScoreTime: [
    beat(1, title('nav.audit'), keys('sheets.periods.7d', '*!sheets.periods.30d')),
    beat(2, card(title('scoreOverTime'), trend())),
    beat(3, rows([PAGE, '#54', '*rerun'])),
    beat(3, rows([PAGE, '#71', '+17'])),
  ],
  cAutoAudit: [
    beat(1, title('nav.audit'), keys('*auditSettings')),
    beat(2, card(title('auditSettings'), rows(['*[x]', 'autoAudit'], ['[ ]', 'autoEmail']))),
    beat(
      3,
      card(
        title('auditSettings'),
        rows(['[x]', 'autoAudit'], ['[x]', 'autoEmail']),
        keys('*!saveAudit'),
      ),
    ),
  ],
  cAuditsLeft: [
    beat(1, card(title('auditsLeft'), rows(['nav.auditPages', '=62']))),
    beat(
      2,
      card(title('auditsLeft'), keys('*howItWorks'), rows(['audit.settings.autoAudit', '=25'])),
    ),
  ],
  cWeakPages: [
    beat(
      1,
      title('nav.auditPages'),
      rows(
        ['audit.opportunities.page', 'firstScore', 'currentScore'],
        [PAGE, '=41', '=78'],
        [PAGE_2, '=39', '=39'],
      ),
    ),
    beat(2, rows([PAGE, '#78', '+37'], [PAGE_2, '#39', '+0'])),
    beat(3, rows([PAGE, '#78'], [`*${PAGE_2}`, '#39'])),
  ],
  cAuditFix: [
    beat(1, title('nav.auditPages'), rows([`*${PAGE}`, '#54'], [PAGE_2, '#81'])),
    beat(2, title('recommendations'), rows(['@auditFix1'], ['@auditFix2'])),
    beat(3, rows(['@auditFix1'], ['@auditFix2']), keys('*!sendToAction')),
    beat(3, title('actionCenter'), rows([PAGE, '_toDo'])),
  ],
  cAimPage: [
    beat(1, rows([`*${PAGE}`, '#54'], [PAGE_2, '#81'])),
    beat(2, card(title('targetPrompts'), rows(['@q3', '_missing']))),
    beat(3, card(title('targetPrompts'), rows(['@q3', '*!aimHere'], ['@q1', 'aimHere']))),
  ],
  cGoogleReady: [
    beat(1, rows([`*${PAGE}`, '#54'], [PAGE_2, '#81'])),
    beat(2, title('googleReady'), note('auditGoogle.notScored')),
    beat(3, card(title('auditGoogle.fix'), text('@auditFix2'))),
  ],
  cPagesAgain: [
    beat(1, title('nav.auditPages'), rows(['*[ ]', PAGE, '#54'], ['[x]', PAGE_2, '#39'])),
    beat(2, rows(['[x]', PAGE, '#54'], ['[x]', PAGE_2, '#39']), keys('*!reauditPages')),
    beat(3, rows([PAGE, '#71', '+17'], [PAGE_2, '#58', '+19'])),
  ],
  cTemplates: [
    beat(1, title('nav.auditPages'), keys('*!byTemplate')),
    beat(2, open('!=/blog'), rows([PAGE, '#41'], [PAGE_2, '#39'])),
    beat(3, open('!=/blog'), rows([PAGE, '#70', '+29'], [PAGE_2, '#68', '+29'])),
  ],
  cPageWork: [
    beat(1, rows([PAGE, '#54']), menu('toDo', '*inProgress', 'done')),
    beat(2, keys('audit.board.view.list', '*!auditBoard')),
    beat(2, columns(['toDo', PAGE_2], ['inProgress', PAGE], ['done', PAGE_3])),
    beat(3, columns(['toDo', PAGE_2], ['inProgress', `*${PAGE}`], ['done', PAGE_3])),
  ],
  cPagePast: [
    beat(1, title('nav.auditPages'), open(`*${PAGE}`)),
    beat(2, open(`!${PAGE}`), rows(['=Dec 14', '#54'], ['=Nov 28', '#61'], ['=Nov 7', '#61'])),
  ],
  cAuditPdf: [
    beat(1, title('nav.auditPages'), rows([`*${PAGE}`, '#54'], [PAGE_2, '#81'])),
    beat(2, title(PAGE), keys('sendToAction', '*!savePdf')),
    beat(2, card(title(PAGE), score(54), rows(['@auditFix1'], ['@auditFix2']))),
  ],
  cPagesFile: [
    beat(1, rows(['*[ ]', PAGE, '#54'], ['[ ]', PAGE_2, '#81'])),
    beat(2, keys('!exportPages'), menu('audit.export.csv', '*audit.export.excel')),
  ],
  cRivalPage: [
    beat(1, title('nav.audit'), field('*=northbound.example/espresso')),
    beat(2, field('=northbound.example/espresso'), keys('*!runAudit')),
    beat(3, rows(['=northbound.example/espresso', '#82'], [PAGE, '#54'])),
  ],
  cIssueWhy: [
    beat(
      1,
      title('nav.auditIssues'),
      rows(['audit.opportunities.page', 'auditPriority'], [PAGE, '#88'], [PAGE_2, '#52']),
    ),
    beat(2, keys('notAudited', 'noAiVisits', '*!rivalCited'), rows([PAGE, '#88'])),
    beat(3, keys('notAudited', '*!noAiVisits', 'rivalCited'), rows([PAGE_2, '#52'])),
  ],
  cPinPages: [
    beat(1, title('nav.auditIssues'), rows(['*[ ]', PAGE, '#88'], ['[ ]', PAGE_2, '#52'])),
    beat(2, rows(['[x]', PAGE, '#88']), keys('auditSelected', '*!pinPages')),
    beat(2, rows([PAGE, '~audit.opportunities.reasons.pinned'], [PAGE_2, '#52'])),
  ],
  cSkipPages: [
    beat(1, title('nav.auditIssues'), rows(['*[ ]', '=brewline.example/login'], ['[ ]', PAGE])),
    beat(
      2,
      rows(['[x]', '=brewline.example/login'], ['[ ]', PAGE]),
      keys('pinPages', '*!excludePages'),
    ),
    beat(3, rows(['=brewline.example/login', '*restorePages'])),
  ],
  cRoad: [
    beat(1, title('roadToTop'), rows([YOU, '#58'], [RIVAL_2, '#61'], [RIVAL, '#72'])),
    beat(2, title('roadToTop'), rows([YOU, '#58'], [RIVAL_2, '+3'], [RIVAL, '+14'])),
    beat(3, title('nextGoal'), rows([RIVAL_2, '+3'])),
  ],
  cGoalDates: [
    beat(1, title('common.dateRange'), keys('sheets.periods.7d', '*!sheets.periods.30d')),
    beat(1, card(title('nextGoal'), rows([RIVAL_2, '+3']))),
    beat(2, keys('*seeOnVisibility')),
    beat(2, title('visibility'), trend()),
  ],
  cStanding: [
    beat(1, title('nav.competitors'), keys('sheets.periods.7d', '*!sheets.periods.30d')),
    beat(2, title('trackedCompetitors'), rows([RIVAL, '#72'], [YOU, '#58'], [RIVAL_2, '#37'])),
    beat(3, rows([YOU, '#58', '+4'])),
  ],
  cHeadPlatform: [
    beat(1, title('trackedCompetitors'), rows([`*${RIVAL}`, '#72'], [RIVAL_2, '#37'])),
    beat(
      2,
      title('platformBreakdown'),
      rows(['=ChatGPT', '#64', '#58'], ['=Gemini', '#41', '#66']),
    ),
    beat(3, title('platformBreakdown'), rows(['=Gemini', '-25'])),
  ],
  cHeadGap: [
    beat(1, title('trackedCompetitors'), rows([`*${RIVAL}`, '#72'], [RIVAL_2, '#37'])),
    beat(2, title(RIVAL), rows(['@q3', '-22'], ['@q5', '-14'])),
    beat(3, rows(['@q3', '-22', '*!gapToAction'])),
    beat(3, side(title('nav.chat'), chat('*@actionTitle'))),
    beat(3, title('actionCenter'), rows(['@actionTitle', '_toDo'])),
  ],
  cHeadPrompts: [
    beat(1, rows([`*${RIVAL}`, '#72'], [RIVAL_2, '#37'])),
    beat(2, title('byPromptList'), menu('competitors.h2h.list.sortRecent', '*widestGap')),
    beat(3, open('*@q3')),
    beat(3, open('!@q3'), rows(['=ChatGPT', '-22', '*viewAnswer'])),
    beat(3, quote('@moveAnswer')),
  ],
  cHeadWins: [
    beat(1, rows([`*${RIVAL}`, '#72'], [RIVAL_2, '#37'])),
    beat(2, title('youWin'), rows(['@q1', '+18'], ['@q2', '+11'])),
    beat(3, rows([PAGE_2, '~done'])),
  ],
  cRivalPages: [
    beat(1, rows([`*${RIVAL}`, '#72'], [RIVAL_2, '#37'])),
    beat(
      2,
      title('rivalPages'),
      rows(
        ['=northbound.example/espresso', '_competitors.timeline.changed'],
        ['=northbound.example/gifts', '_competitors.timeline.firstCited'],
      ),
    ),
    beat(
      3,
      title(RIVAL),
      trend(),
      rows(['=northbound.example/espresso', '_competitors.timeline.changed']),
    ),
  ],
  cRivalTone: [
    beat(1, title('rivalTone'), rows([RIVAL, '#72'], [YOU, '#58'])),
    beat(
      2,
      rows(
        ['competitors.sentiment.positive', '=58%'],
        ['competitors.sentiment.neutral', '=34%'],
        ['competitors.sentiment.negative', '=8%'],
      ),
    ),
    beat(3, rows([RIVAL, '~=58%'], [YOU, '~=71%'])),
  ],
  cRivalTypes: [
    beat(1, rows([RIVAL, '*rivalType'], [RIVAL_2, '#37'])),
    beat(2, card(field('*@rivalKind', 'rivalType'), keys('!saveType'))),
    beat(
      3,
      keys('*!groupByType'),
      columns(['@rivalKind', RIVAL], ['competitors.type.none', RIVAL_2]),
    ),
  ],
  cRivalMerge: [
    beat(
      1,
      title('trackedCompetitors'),
      rows([RIVAL, '#72'], ['=Northbound UK', '#19']),
      keys('*competitors.merge.title'),
    ),
    beat(2, card(rows(['[x]', RIVAL, '*!keepThis'], ['[x]', '=Northbound UK', 'keepThis']))),
    beat(3, keys('*!mergeIt')),
    beat(3, rows([RIVAL, '#72'], [RIVAL_2, '#37'])),
  ],
  cRivalRemove: [
    beat(1, rows([RIVAL, '#72'], [RIVAL_2, '*removeRival'])),
    beat(2, card(title('removeRival'), keys('competitors.cancel', '*!confirmRemove'))),
    beat(2, rows([RIVAL, '#72'], [YOU, '#58'])),
  ],
  cRivalCsv: [
    beat(1, title('common.dateRange'), keys('sheets.periods.7d', '*!sheets.periods.30d')),
    beat(2, title('trackedCompetitors'), keys('*!exportCsv'), rows([RIVAL, '#72'], [YOU, '#58'])),
  ],
  cAdWhy: [
    beat(1, title('nav.ads'), keys('ads.tabs.ov', '*!adIdeas', 'adCampaigns')),
    beat(2, rows(['@q1', '~adEarn'], ['@q3', '_adBoth'])),
    beat(3, rows(['@q1', '~adEarn'], ['@q3', '*openAdIdea'])),
    beat(3, side(title('adWhy'), rows([RIVAL, '=#1'], [YOU, '=#4']))),
  ],
  cAdDraft: [
    beat(1, title('adIdeas'), rows(['@q3', '_adBoth', '*openAdIdea'])),
    beat(2, title('@q3'), keys('*!adDrafts')),
    beat(2, card(title('=ChatGPT'), text('@adText'), note('ads.drawer.pay.checked'))),
    beat(3, keys('*!adBrief')),
    beat(3, done('ads.drawer.brief.copied')),
  ],
  cAdAccount: [
    beat(1, title('adAccounts'), rows(['=ChatGPT Ads', '*!connectAds'])),
    beat(
      2,
      card(
        title('ads.connections.chatgpt.dialogTitle'),
        field('*=••••••••', 'ads.connections.chatgpt.keyLabel'),
      ),
    ),
    beat(3, keys('adAccounts', '*!adCampaigns'), rows(['@tag', '=€240', '=96'])),
  ],
  mSugFilter: [
    beat(
      1,
      keys('*!mAllSources', 'mAllStages'),
      menu('prompts.suggestions.from.gap', '*prompts.suggestions.filters.gsc'),
    ),
    beat(2, keys('mAllSources', '*!mAllStages'), menu('*choose')),
    beat(3, field('*=decaf'), rows(['@q4', '=+'])),
  ],
  mSugData: [
    beat(1, keys('*!findNew'), menu('*mStartData', 'mStartTopics', 'mStartKeywords')),
    beat(
      2,
      card(
        title('mSource'),
        rows(['*prompts.suggestions.from.gsc'], ['prompts.suggestions.from.gap']),
      ),
    ),
    beat(3, card(title('mHowMany'), keys('=25', '!=50', '=100'), keys('*!mFindPrompts'))),
    beat(3, rows(['@q1', '~isNew'], ['@q4', '~isNew'])),
  ],
  mSugTopic: [
    beat(1, keys('*!findNew'), menu('mStartData', '*mStartTopics')),
    beat(
      2,
      card(
        title('prompts.suggestions.byTopic.title'),
        rows(['[x]', '@topic1'], ['*[ ]', '@topic3']),
        field('=50', 'mHowMany'),
      ),
    ),
    beat(3, card(rows(['[x]', '@topic1'], ['[x]', '@topic3']), keys('*!mGenerate'))),
    beat(3, rows(['[x]', '@q3'], ['[x]', '@q5'])),
  ],
  mSugKeywords: [
    beat(1, keys('*!findNew'), menu('mStartTopics', '*mStartKeywords')),
    beat(
      2,
      card(
        title('prompts.suggestions.keywordImport.title'),
        rows(['@mKeyword1'], ['@mKeyword2']),
        keys('*!mGroupKeywords'),
      ),
    ),
    beat(3, rows(['[x]', '@topic1', '=24'], ['[x]', '@topic2', '=11'])),
    beat(4, keys('*!mReviewKeywords'), rows(['@q3', '~isNew'], ['@q4', '~isNew'])),
  ],
  mSugEdit: [
    beat(1, rows(['@q1', '*=✎', '=+'], ['@q2', '=✎', '=+'])),
    beat(2, field('*@mEdited')),
    beat(3, rows(['@mEdited', '=✎', '*=+'])),
    beat(3, done('prompts.suggestions.addOneDone')),
  ],
  mSugAll: [
    beat(1, keys('!mAllSources', '!choose'), rows(['@q1'], ['@q3'])),
    beat(2, keys('*!mTrackAll', 'mClearAll'), rows(['@q1'], ['@q3'])),
    beat(
      3,
      card(title('mTrackOn'), rows(['*[x]', '=ChatGPT'], ['[x]', '=Gemini']), keys('!mTrackAll')),
    ),
    beat(3, done('@tracked2')),
  ],
  mSugClean: [
    beat(1, rows(['@q5', '*=×', '=+'], ['@q2', '=×', '=+'])),
    beat(2, keys('mTrackAll', '*!mClearAll'), rows(['@q2'])),
    beat(3, keys('*!findNew')),
  ],
  mSugLanguage: [
    beat(1, keys('*mIdeaLanguage', 'findNew')),
    beat(2, menu('=English', '*=Deutsch', '=Français')),
    beat(3, keys('!=Deutsch', '*!findNew')),
  ],
  mSugCsv: [
    beat(1, keys('!mAllSources', '!choose'), rows(['@q1'], ['@q3'])),
    beat(2, keys('*!exportCsv'), rows(['@q1'], ['@q3'])),
    beat(2, done('=suggestions.csv')),
  ],
  mTopicMover: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, rows(['mTopMover', '~@topic3'], ['@topic3', '+9'])),
    beat(
      3,
      title('mTrendColumn'),
      trend(),
      rows(['@topic3', '#52', '+9'], ['@topic1', '#24', '-6']),
    ),
  ],
  mTopicPage: [
    beat(1, rows(['*@topic1', '#24'], ['@topic2', '#71'])),
    beat(2, title('mTopicTrend'), trend(true)),
    beat(3, title('mTopicRivals'), rows([RIVAL, '#58'], [YOU, '#24'])),
    beat(4, title('mWeak'), rows(['@q3', '#12'], ['@q1', '#19'])),
  ],
  mTopicMap: [
    beat(1, keys('topics.map.views.table', '*!mMap')),
    beat(
      2,
      columns(
        ['topics.map.columns.prompts', '@q3'],
        ['topics.map.columns.topics', '*@topic1'],
        ['topics.map.columns.sites', '=coffeegeeks.example'],
      ),
    ),
    beat(
      3,
      keys('*mMapClear'),
      columns(
        ['topics.map.columns.topics', '@topic1', '@topic2'],
        ['topics.map.columns.sites', '=coffeegeeks.example', '=brewline.example'],
      ),
    ),
  ],
  mTopicSort: [
    beat(
      1,
      rows(
        ['topic', '*mTopicCitations'],
        ['@topic2', '=41'],
        ['@topic3', '=18'],
        ['@topic1', '=6'],
      ),
    ),
    beat(
      2,
      rows(
        ['topic', '*mTopicCitations'],
        ['@topic1', '=6'],
        ['@topic3', '=18'],
        ['@topic2', '=41'],
      ),
    ),
  ],
  mTopicIdeas: [
    beat(1, title('mTopicIdeas'), rows(['@topic3'], ['@word2'])),
    beat(2, title('newTopics'), rows(['*@topic3', '~isNew'])),
    beat(3, rows(['*[x]', '@q5'], ['[x]', '@q1'])),
  ],
  mTopicCsv: [
    beat(1, keys('=7d', '*!=30d'), rows(['@topic2', '#71'], ['@topic1', '#24'])),
    beat(2, keys('*!exportCsv')),
    beat(2, done('=topics.csv')),
  ],
  mFanRepeat: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, keys('byPrompt', '*!highFrequency')),
    beat(3, rows(['@fan1', '=18×'], ['@fan2', '=11×'])),
  ],
  mFanWords: [
    beat(1, open('*words')),
    beat(2, open('!words'), rows(['@word1', '~mAdded'], ['@word2', '~mAdded'])),
    beat(3, open('!words'), rows(['@word1', '~mAdded'], ['=beginners', '_mDropped'])),
  ],
  mFanEngine: [
    beat(1, keys('mAllEngines', '*!=ChatGPT')),
    beat(2, keys('!=ChatGPT'), rows(['@fan1', '=18×'], ['@fan2', '=11×'])),
    beat(3, rows(['=ChatGPT', '=29'], ['=Claude', '_mNotShared'])),
  ],
  mFanCsv: [
    beat(1, keys('=7d', '*!=30d'), rows(['@fan1', '=18×'])),
    beat(2, keys('*!exportCsv'), rows(['@fan1', '=18×'])),
    beat(2, done('=fan-outs.csv')),
  ],
  mTrafRead: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, card(title('mVisits'), rows(['=406', '+58'])), trend()),
    beat(3, rows(['mTopPlatform', '=ChatGPT'], ['=Gemini', '=94'])),
  ],
  mTrafValue: [
    beat(1, rows(['traffic.sources.ga', '~connectAiApps.pillConnected'])),
    beat(2, keys('*!mByAssistant', 'mByPage'), rows(['=ChatGPT', '=1,280'], ['=Gemini', '=310'])),
    beat(3, keys('mByAssistant', '*!mByPage'), rows([PAGE, '=940'], [PAGE_3, '=420'])),
  ],
  mTrafTrend: [
    beat(1, keys('*!mByPlatformTab', 'mVsGoogle'), trend()),
    beat(2, trend(), menu('=ChatGPT  21', '=Gemini  6')),
    beat(3, keys('mByPlatformTab', '*!mVsGoogle'), trend(), note('@auditFix1')),
  ],
  mTrafGoogle: [
    beat(1, rows(['googleConsole', '~connectAiApps.pillConnected'])),
    beat(2, keys('mByPlatformTab', '*!mVsGoogle'), trend()),
    beat(
      2,
      rows(['traffic.trend.google.aiLine', '+14'], ['traffic.trend.google.googleLine', '-3']),
    ),
  ],
  mTrafQuality: [
    beat(1, rows(['mEngaged', '=71%'], ['mKeyEvents', '=38'])),
    beat(2, title('mPlatformsTable'), rows(['=ChatGPT', '=312'], ['=Gemini', '=94'])),
    beat(3, rows(['=ChatGPT', '=312'], ['=Copilot', '_traffic.change.lowSample'])),
  ],
  mTrafDeveloper: [
    beat(1, title('dataSources'), rows(['traffic.sources.snippet', '*install'])),
    beat(2, card(title('install'), keys('*!mEmailDev', 'traffic.snippetMessage.copy'))),
    beat(3, rows(['traffic.sources.snippet', '*checkAgain'])),
    beat(3, rows(['traffic.sources.snippet', '~=✓'])),
  ],
  mTrafExport: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, keys('*!mExport')),
    beat(3, menu('*mExcel', 'mCsvZip')),
    beat(3, done('=ai-traffic.xlsx')),
  ],
  mPagesTop: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, keys('noAiTraffic', '*!mAllPages')),
    beat(3, rows(['traffic.export.columns.page', 'mAiVisibility'], [PAGE, '#62'], [PAGE_3, '#41'])),
  ],
  mPagesBroken: [
    beat(1, keys('noAiTraffic', '*!mBrokenLinks'), rows(['=/old-espresso', '_notFound'])),
    beat(2, rows(['=/old-espresso', 'mRedirectTo'], ['=/old-espresso', '=/espresso'])),
    beat(3, keys('*mTableCsv')),
    beat(3, done('=redirects.csv')),
  ],
  mPagesPrompts: [
    beat(1, keys('noAiTraffic', '*!mTrafficNoPrompt'), rows([PAGE_2, '=23'])),
    beat(2, rows([PAGE_2, '*mPageAddPrompts'])),
    beat(3, rows(['[x]', '@q4'], ['[ ]', '@q2'])),
    beat(3, done('@tracked2')),
  ],
  mPagesAudit: [
    beat(1, keys('*!noAiTraffic', 'citedNotClicked')),
    beat(2, rows([PAGE_3, '*mAuditPage'], [PAGE_2, 'mAuditPage'])),
    beat(3, title(PAGE_3), card(score(54)), rows(['@auditFix1'], ['@auditFix2'])),
  ],
  mPagesSend: [
    beat(1, rows([PAGE, '=17', '*=⋯'], [PAGE_2, '=9', '=⋯'])),
    beat(2, menu('mAuditPage', '*mSendAc')),
    beat(3, title('actionCenter'), rows([PAGE, '~toDo'])),
  ],
  mLedgerRead: [
    beat(1, title('ledger'), keys('=7d', '*!=30d')),
    beat(
      2,
      title('mLedgerFlow'),
      rows(
        ['visibility', '#58'],
        ['traffic.ledger.flow.visits', '=406'],
        ['traffic.ledger.table.kinds.order', '=19'],
      ),
    ),
    beat(
      3,
      rows(['traffic.ledger.flow.visits', '=406'], ['*traffic.ledger.table.kinds.order', '=19']),
    ),
  ],
  mLedgerFind: [
    beat(
      1,
      keys('*!mLedgerOrders', 'traffic.ledger.table.kinds.form', 'traffic.ledger.table.kinds.deal'),
    ),
    beat(2, keys('!mLedgerOrders', '*!mLedgerSources'), menu('*=ChatGPT', '=Gemini')),
    beat(3, field('*=/espresso'), rows([PAGE, '=ChatGPT', '=48.00'])),
  ],
  mLedgerThank: [
    beat(1, card(title('mThankYou'), keys('*!mAddThankPage'))),
    beat(2, field('*=/thank-you', 'brands.settings.conversions.thankYou.columns.address')),
    beat(
      3,
      card(
        title('mThankYou'),
        rows(['=/thank-you', '~traffic.ledger.table.record.order']),
        keys('*!mTestIt'),
      ),
    ),
  ],
  mLedgerPages: [
    beat(1, title('mConvert'), rows([PAGE, '=11'], [PAGE_3, '=2'])),
    beat(2, rows([PAGE, '=11'], [PAGE_2, '=5'], [PAGE_3, '=2'])),
    beat(3, rows([`*${PAGE_3}`, 'optimize'])),
  ],
  mLedgerProof: [
    beat(1, title('mLedgerChanges'), rows(['@auditFix1', PAGE])),
    beat(
      2,
      rows(
        ['traffic.ledger.changes.columns.before', '=210'],
        ['traffic.ledger.changes.columns.after', '=480'],
      ),
    ),
    beat(3, rows(['*@auditFix1', '=480'])),
    beat(3, title('@auditFix1'), rows(['proof', '~completed'])),
  ],
  mLedgerDeals: [
    beat(1, card(title('=HubSpot'), keys('*!mConnectHubspot'))),
    beat(
      2,
      title('mPipeline'),
      rows(['traffic.aiPipeline.kpis.contacts', '=14'], ['traffic.aiPipeline.kpis.deals', '=4']),
    ),
    beat(3, title('traffic.aiPipeline.byEngine'), rows(['=ChatGPT', '=9'], ['=Gemini', '=5'])),
  ],
  mBotsConnect: [
    beat(1, title('mWhichBots'), keys('*=Cloudflare', '=Vercel', '=WordPress')),
    beat(2, keys('=Cloudflare', '*mBotNotSure')),
    beat(3, card(title('=Cloudflare'), keys('*!mCreateConnection'))),
    beat(3, done('connectAiApps.pillConnected')),
  ],
  mBotsUpload: [
    beat(1, rows(['=access.log', '=12 MB'])),
    beat(2, keys('*!mUploadLog')),
    beat(2, rows(['=GPTBot', '=184'], ['=ClaudeBot', '=96'])),
  ],
  mBotsTypes: [
    beat(1, keys('=7d', '*!=30d')),
    beat(
      2,
      title('mBotTypes'),
      rows(['*mBotTraining', '=184'], ['mBotSearch', '=96'], ['mBotUser', '=41']),
    ),
    beat(
      3,
      title('mBotTypes'),
      rows(['mBotTraining', '=184'], ['*mBotSearch', '=96'], ['*mBotUser', '=41']),
    ),
  ],
  mBotsPages: [
    beat(1, title('mBotPages'), rows([PAGE, '=62'], [PAGE_2, '=18'])),
    beat(2, rows([PAGE, '~=✓'], [PAGE_3, '_=0'])),
    beat(3, rows(['=brewline.example', 'nav.auditPages'], [`*${PAGE_3}`, '~isNew'])),
  ],
  mBotsSend: [
    beat(1, title('botsStuckAt'), keys('blocked', '*!mServerError')),
    beat(2, open('*=/espresso')),
    beat(
      2,
      open('!=/espresso'),
      card(title('mFixTitle'), text('traffic.botReport.stuck.fix.server')),
    ),
    beat(3, rows(['=/espresso', '*mStuckAdd'])),
    beat(3, title('actionCenter'), rows(['=/espresso', '~toDo'])),
  ],
  mGoogleTaking: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, title('mTaking'), rows([PAGE, '+340', '-2.1'], [PAGE_3, '+120', '-1.4'])),
    beat(
      3,
      rows(
        ['traffic.google.taking.columns.page', 'nextStep'],
        [PAGE, '*optimize'],
        [PAGE_3, 'addPrompts'],
      ),
    ),
  ],
  mGoogleUntracked: [
    beat(1, title('mUntracked'), rows(['=espresso beans', '=1,240'], ['=decaf coffee', '=880'])),
    beat(2, rows(['=espresso beans', '*mTrackSearch'], ['=decaf coffee', 'mTrackSearch'])),
    beat(2, rows(['=espresso beans', '~tracked'], ['=decaf coffee', 'mTrackSearch'])),
  ],
  mGoogleAnswers: [
    beat(1, rows(['googleConsole', '=CSV'])),
    beat(2, card(title('mGoogleAnswers'), keys('*!mUploadReport'))),
    beat(
      3,
      title('mGoogleAnswers'),
      rows(
        ['traffic.google.genAi.stats.impressions', '+12%'],
        ['traffic.google.genAi.stats.clicks', '+4%'],
      ),
    ),
  ],
  mVisitsRead: [
    beat(1, keys('=7d', '*!=30d')),
    beat(2, rows(['=14:02', '=ChatGPT', '=/espresso'], ['=13:47', '=Gemini', '=/decaf'])),
    beat(3, rows(['=14:02', '=ChatGPT', '=/espresso'], ['*=11:20', '=Copilot', '=/old-espresso'])),
  ],
  mVisitsCsv: [
    beat(1, keys('!=30d', '*allPlatforms')),
    beat(2, keys('*!mExport')),
    beat(3, menu('*mExcel', 'mCsvZip')),
    beat(3, done('=ai-traffic.xlsx')),
  ],
  mDashTemplate: [
    beat(1, title('nav.dashboards'), keys('*!newDashboard')),
    beat(2, menu('mBlank', '*mBoardTemplate', 'mRivalTemplate')),
    beat(3, title('mBoardTemplate'), card(score(58, 3), trend()), keys('*editDashboard')),
  ],
  mDashFilter: [
    beat(1, keys('dashboards.ranges.7d', '*!mDash30', 'dashboards.ranges.90d')),
    beat(2, keys('*!mDashTopics'), menu('*@topic1', '@topic2')),
    beat(3, keys('!@topic1', '*!mDashPlatforms'), menu('*=ChatGPT', '=Gemini')),
  ],
  mDashArrange: [
    beat(1, title('mBoardTemplate'), keys('*!editDashboard')),
    beat(2, rows(['*dashboards.widgets.kpi', '=⠿'], ['dashboards.widgets.visibility-trend', '=⠿'])),
    beat(2, menu('dashboards.sizes.half', '*dashboards.sizes.full')),
    beat(3, card(field('*mFollow', 'dashboards.settings.range'))),
    beat(4, keys('*!mSaveDashboard')),
    beat(4, done('dashboards.saved')),
  ],
  simAsk: [
    beat(1, keys('simSetup', '*!simResults', 'simMap'), rows(['@q3', '=34%'])),
    beat(1, keys('simSetup', 'simResults', '*!simMap'), columns(['@q1'], ['@q3'], ['@q4'])),
    beat(2, title('nav.simulation'), keys('*!adsContact')),
    beat(2, done('earlyAccess.asked.title')),
  ],
  simStart: [
    beat(1, keys('simulation.steps.prompts', 'simulation.steps.personas', '*!simStart')),
    beat(2, rows(['simulation.results.views.prompts', '=10'], ['simPersonas', '=3'])),
    beat(3, keys('*!simStart')),
    beat(3, note('simulation.run.leave')),
  ],
  simPick: [
    beat(1, keys('simulation.prompts.topic', '*!simMissed', 'simulation.prompts.suggested')),
    beat(2, rows(['[x]', '@q3'], ['*[ ]', '@q2'], ['[ ]', '@q4'])),
    beat(3, rows(['[x]', '@q3'], ['[x]', '@q2'], ['[ ]', '@q4']), keys('*!simNext')),
  ],
  simQuestions: [
    beat(1, title('simulation.questions.title'), keys('*simAddQ')),
    beat(2, field('@q2', 'simulation.questions.placeholder')),
    beat(3, field('@q2', 'simulation.questions.placeholder'), keys('*!simTrackNow')),
    beat(3, rows(['@q2', '_simulation.questions.waiting'])),
  ],
  simPersona: [
    beat(1, keys('simulation.tabs.new', '*!simPersonas')),
    beat(2, rows(['@topic3', '=35%', '*simEdit'], ['@topic1', '=65%', 'simEdit'])),
    beat(3, field('@topic3', 'simulation.people.name'), keys('*!simSave')),
  ],
  simPage: [
    beat(1, title('simulation.prompts.title'), keys('*simFromPage')),
    beat(
      2,
      field('=brewline.com/espresso', 'simulation.targetPage.page.address'),
      keys('*!simRead'),
    ),
    beat(3, card(title('@product')), keys('*!simFind')),
    beat(3, rows(['[x]', '@q3'], ['[x]', '@q1'])),
  ],
  simReadIt: [
    beat(1, keys('*!simResults', 'simMap')),
    beat(1, card(rows([RIVAL, '=51'], [YOU, '=34']))),
    beat(2, card(title('simWhy'), rows(['simulation.sample.needs.price', '=24%']))),
    beat(
      3,
      card(
        title('simFirst'),
        rows(['~simulation.jobs.verbs.add', 'simulation.sample.needs.price']),
      ),
    ),
  ],
  simWeak: [
    beat(1, rows(['@q4', '=8%'], ['@q3', '=34%'])),
    beat(
      2,
      menu('simulation.results.views.prompts', '*simulation.results.views.topics', 'simPersonas'),
    ),
    beat(3, rows(['@topic3', '=8%', '*simOpen'], ['@topic1', '=34%', 'simOpen'])),
  ],
  simTodo: [
    beat(1, keys('simulation.tabs.summary', '*!simIdeas', 'simIf')),
    beat(
      2,
      rows(
        ['~simulation.jobs.verbs.add', 'simulation.sample.needs.price', 'simOpen'],
        ['~simulation.jobs.verbs.write', '@draftIdea', 'simOpen'],
      ),
    ),
    beat(3, rows(['~simulation.jobs.verbs.add', 'simulation.sample.needs.price', '*simOpen'])),
    beat(3, side(title('@q3'), rows([RIVAL, '=51'], [YOU, '=34']))),
  ],
  simWhatIf: [
    beat(1, keys('simulation.tabs.summary', 'simIdeas', '*!simIf')),
    beat(2, rows(['*[ ]', 'simulation.whatIf.options.name'])),
    beat(
      3,
      rows(['[x]', 'simulation.whatIf.options.name']),
      card(rows(['simNow', '=34%'], ['simThen', '~=52%'])),
    ),
  ],
  simAgain: [
    beat(1, keys('simulation.tabs.summary', 'simIf', '*!simHistory')),
    beat(2, rows(['*[ ]', '@q3', '=34%'], ['[ ]', '@q1', '=61%'])),
    beat(3, rows(['[x]', '@q3', '=34%'], ['[ ]', '@q1', '=61%']), keys('*!simRunAgain')),
  ],
  simCompare: [
    beat(1, keys('*simCompareBtn', 'simDownload')),
    beat(2, rows(['@q3', '=52%', '+18'], ['@q4', '=9%', 'simulation.compare.unclear'])),
  ],
  simFile: [
    beat(1, keys('simCompareBtn', '*simDownload')),
    beat(2, menu('*simShort', 'simNumbers')),
    beat(2, done('simShort')),
  ],
  simMapRead: [
    beat(1, title('@q3'), columns(['@q1'], ['@q3'], ['@q4'])),
    beat(2, keys('simulation.journey.filters.all', '*!simBehind', 'simUntracked')),
    beat(3, rows(['*@q4', '_simulation.journey.state.absent'])),
    beat(3, side(title('@q4'), rows([RIVAL, '=14 / 21'], [YOU, '=0 / 21']))),
  ],
  simMapTrack: [
    beat(1, keys('simulation.journey.filters.all', 'simBehind', '*!simUntracked')),
    beat(2, rows(['*[ ]', '@q2'], ['[ ]', '@q5'])),
    beat(3, rows(['[x]', '@q2'], ['[ ]', '@q5']), keys('*simTrack', '!simSimulate')),
    beat(3, done('@tracked1')),
  ],
  simMapRun: [
    beat(1, rows(['[x]', '@q1'], ['*[ ]', '@q3'], ['[ ]', '@q4'])),
    beat(2, keys('simTrack', '*!simSimulate')),
    beat(3, card(title('simulation.journey.title'), keys('*!simStart'))),
  ],
  infPlatform: [
    beat(1, keys('creators.channels.all', '*!=YouTube', '=Reddit', 'infOther')),
    beat(2, keys('creators.channels.all', '=YouTube', '=Reddit', '*infOther')),
    beat(2, menu('=Substack', '=Quora', '=Pinterest')),
  ],
  infCites: [
    beat(1, rows(['=Coffee Daily', '=YouTube', '*infOpen'])),
    beat(2, card(title('=Coffee Daily'), open('@draftIdea'))),
    beat(3, card(title('=Coffee Daily'), rows(['@q3', '=12'], ['@q1', '=5']))),
  ],
  infRise: [
    beat(1, keys('creators.filters.all', 'infGap', '*!infRising')),
    beat(2, rows(['*=☆', '=Coffee Daily', '+40'])),
    beat(2, rows(['=★', '=Coffee Daily', '+40']), done('creators.followed')),
  ],
  infJoin: [
    beat(1, rows(['=Coffee Daily', '=YouTube', '*infOpen'])),
    beat(2, card(title('creators.person.other'), keys('*infJoinThem'))),
    beat(3, keys('*=Coffee Daily · Medium')),
    beat(3, done('creators.person.joined')),
  ],
  infNews: [
    beat(1, keys('creators.views.discover', '*!infFollowing', 'infContact')),
    beat(1, rows(['=Coffee Daily', '=9', '+5'], ['=r/coffee', '=3', '-1'])),
    beat(2, rows(['=Coffee Daily', '=9', '*infOpen'])),
    beat(2, card(title('=Coffee Daily'), open('@draftIdea'))),
  ],
  infMonday: [
    beat(1, card(text('creators.monday.off'), keys('*infTurnOn'))),
    beat(2, card(text('creators.monday.on'))),
  ],
  infNote: [
    beat(1, rows(['=Coffee Daily', '=YouTube', '*infOpen'])),
    beat(2, card(title('=Coffee Daily'), field('*@mNote', 'creators.person.note'))),
  ],
  infMove: [
    beat(1, card(title('=Coffee Daily'), keys('*infReplied'))),
    beat(
      2,
      columns(
        ['creators.stages.contacted', '=r/coffee'],
        ['creators.stages.replied', '=Coffee Daily'],
      ),
    ),
  ],
  infCommunity: [
    beat(1, rows(['=r/coffee', '=Reddit', '*infOpen'])),
    beat(2, card(title('=r/coffee'), note('creators.person.join'))),
    beat(3, card(title('=r/coffee'), keys('*infWrote'))),
  ],
  infLive: [
    beat(1, card(title('=Coffee Daily'), keys('*infIsLive'))),
    beat(2, card(title('=Coffee Daily'), field('*=04.01.2027', 'creators.person.liveOn'))),
    beat(3, keys('infFollowing', 'infContact', '*!infResults')),
  ],
  infChange: [
    beat(1, keys('infFollowing', 'infContact', '*!infResults')),
    beat(
      2,
      card(title('=Coffee Daily'), rows(['creators.results.before', '=20%'], ['simThen', '~=45%'])),
    ),
    beat(3, card(title('=r/coffee'), note('creators.results.early'))),
  ],
  adNumbers: [
    beat(1, keys('*!adOverview', 'adIdeas'), card(title('ads.overview.prompts'), score(42))),
    beat(2, card(rows(['ads.overview.earned', '=42%'], ['ads.overview.neither', '=58%']))),
  ],
  adEarnIt: [
    beat(1, rows(['@q1', '~adEarn', '*openAdIdea'], ['@q3', '_adBoth', 'openAdIdea'])),
    beat(2, side(title('@q1'), keys('*adSend'))),
    beat(2, done('@chatDone')),
  ],
  adChange: [
    beat(1, rows(['@q1', '*adEarn'], ['@q3', '_adBoth'])),
    beat(2, menu('adEarn', 'adPay', '*adBoth')),
    beat(2, rows(['@q1', '_adBoth'], ['@q3', '_adBoth'])),
  ],
  adSpend: [
    beat(1, keys('adIdeas', '*!adCampaigns', 'adAccounts')),
    beat(
      2,
      rows(
        ['ads.campaigns.columns.campaign', 'adPerConversion'],
        ['@tag', '=€4'],
        ['@topic3', '=€9'],
      ),
    ),
  ],
  infFind: [
    beat(1, keys('!creators.filters.all', 'creators.filters.rising', '*infGap')),
    beat(2, rows(['=Coffee Daily', '=YouTube', '*infOpen'], ['=r/coffee', '=Reddit', 'infOpen'])),
    beat(3, card(title('=Coffee Daily'), keys('*infFollow'))),
    beat(3, card(title('=Coffee Daily'), keys('!creators.followed'))),
  ],
  infWrite: [
    beat(1, keys('creators.views.discover', '*!infFollowing', 'infContact')),
    beat(1, rows(['=Coffee Daily', '=YouTube', '*infOpen'])),
    beat(2, card(title('=Coffee Daily'), keys('*=YouTube'))),
    beat(3, keys('infFollowing', '*!infContact')),
    beat(3, card(title('=Coffee Daily'), keys('*infWrote'))),
  ],
  mDashNote: [
    beat(1, keys('*!addWidget')),
    beat(2, menu('dashboards.widgets.kpi', '*mTextNote')),
    beat(2, field('@mNote', 'dashboards.settings.text')),
    beat(3, card(score(58, 3), note('@mNote')), keys('*!mSaveDashboard')),
  ],
  mDashPublic: [
    beat(1, keys('editDashboard', '*=⋯'), menu('shareWithTeam', '*mPublicLink')),
    beat(
      2,
      card(
        title('dashboards.share.title'),
        keys('!dashboards.ranges.30d', '!dashboards.ranges.90d'),
        rows(['*[x]', 'mAllowCsv']),
      ),
    ),
    beat(3, card(keys('*!createLink'))),
    beat(3, done('reportShare.copied')),
  ],
  mDashLinkOff: [
    beat(1, keys('editDashboard', '*=⋯'), menu('shareWithTeam', '*mPublicLink')),
    beat(2, title('dashboards.share.links'), rows(['mDash30', '*mTurnOffLink'])),
    beat(2, rows(['mDash30', '_reportShare.off'])),
  ],
  mDashDownload: [
    beat(1, card(title('dashboards.widgets.visibility-trend'), trend(), keys('*=↓ CSV', '=▣'))),
    beat(1, done('=visibility.csv')),
    beat(2, card(title('dashboards.widgets.visibility-trend'), trend(), keys('=↓ CSV', '*=▣'))),
    beat(2, done('=visibility.png')),
  ],
  mRepTemplate: [
    beat(
      1,
      rows(
        ['reports.templates.weekly_visibility.name'],
        ['reports.templates.executive_summary.name'],
        ['reports.templates.board_report.name'],
      ),
    ),
    beat(2, card(title('reports.templates.board_report.name'), keys('*!mUseTemplate'))),
    beat(3, rows(['reports.templates.board_report.name', '*mView'])),
  ],
  mRepDates: [
    beat(1, keys('*!generateReport')),
    beat(2, card(title('dateRange'), keys('reports.presets.30d', '*!mPresetCustom'))),
    beat(2, field('=1 Oct – 30 Nov', 'dateRange')),
    beat(3, card(title('sections'), rows(['[x]', 'visibility'], ['*[ ]', 'topic']))),
  ],
  mRepPdf: [
    beat(1, rows(['@mFileName', 'mView', '*=⋯'])),
    beat(2, menu('mRename', 'mCopyLink', '*mPdf')),
    beat(2, done('=april-report.pdf')),
  ],
  mRepOff: [
    beat(1, title('@mFileName'), keys('*!share')),
    beat(2, title('reportShare.links'), rows(['@mFileName', '*mTurnOffLink'])),
    beat(2, rows(['@mFileName', '_reportShare.off'])),
  ],
  mRepName: [
    beat(1, rows(['reports.templates.executive_summary.name', '*=⋯'])),
    beat(2, menu('*mRename', 'mPdf')),
    beat(2, field('*@mFileName', 'reports.rename.label')),
    beat(3, rows(['@mFileName', 'mView'])),
  ],
  mRepImpact: [
    beat(1, keys('*!mImpact')),
    beat(2, keys('reports.impact.filters.all', '*!mImproved')),
    beat(
      3,
      rows(['reports.impact.columns.action', 'mLift'], ['@auditFix1', '+6'], ['@auditFix2', '+4']),
    ),
    beat(3, note('@actionProof')),
  ],
  mRepProof: [
    beat(1, keys('*!mImpact')),
    beat(2, title('mImpact'), keys('*!mImpactExport')),
    beat(2, menu('*reports.impact.exportCsv')),
    beat(2, done('=results.csv')),
  ],
  mRepBrand: [
    beat(1, card(title('settings.whiteLabel.title'), keys('*!mUploadLogo'))),
    beat(2, field('*=Teahouse Studio', 'mCompanyName'), field('=#1d4ed8', 'mMainColor')),
    beat(3, done('settings.whiteLabel.saved')),
    beat(3, card(title('=Teahouse Studio'), note('@mFileName'))),
  ],
  mSchedLast: [
    beat(1, rows(['reports.scheduled.columns.name', 'mLastReport'], ['@agentName', '=7 Dec'])),
    beat(2, rows(['@agentName', '*=7 Dec'])),
    beat(2, title('reports.templates.weekly_visibility.name'), card(score(58, 3))),
  ],
  mSchedChange: [
    beat(1, rows(['@agentName', '=Mon 9:00', '~chatAgents.status.active'])),
    beat(2, rows(['@agentName', '*mManageAgent'])),
    beat(3, card(title('@agentName'), field('@monday', 'when'), keys('*chatAgents.actions.pause'))),
    beat(3, rows(['@agentName', '_chatAgents.status.paused'])),
  ],
  mChatReady: [
    beat(1, title('mForYou'), rows(['@q1'], ['@weeklyAsk'])),
    beat(2, rows(['*@weeklyAsk'], ['@skill'])),
    beat(3, chat('@weeklyAsk')),
    beat(3, say('@weeklyAsk'), done('@chatDone')),
  ],
  mChatRange: [
    beat(1, chat('@chatQ'), keys('*=30d')),
    beat(2, menu('chatNavigation.ranges.7d', '*chatNavigation.ranges.30d')),
    beat(3, chat('@chatQ')),
    beat(3, say('@chatQ'), done('@chatDone')),
  ],
  mChatRef: [
    beat(1, chat('=@')),
    beat(2, title('mRef'), menu('*@topic1', '@topic2', '=/espresso')),
    beat(3, chat('@chatQ'), keys('_@topic1')),
    beat(3, say('@chatQ'), done('@chatDone')),
  ],
  mChatFile: [
    beat(1, chat(), keys('*=+')),
    beat(2, menu('*mAttach', 'mImage')),
    beat(2, rows(['=brief.pdf', '~=✓'])),
    beat(3, chat('@chatQ')),
  ],
  mChatImage: [
    beat(1, keys('*=+'), menu('mAttach', '*mImage')),
    beat(2, chat('@mImageAsk')),
    beat(3, say('@mImageAsk'), rows(['=espresso-guide.png', '~chatFiles.download'])),
  ],
  mChatTask: [
    beat(1, chat('@chatQ')),
    beat(1, say('@chatQ'), card(title('@actionTitle'))),
    beat(2, card(title('@actionTitle'), keys('*!mSendToAc'))),
    beat(3, title('actionCenter'), rows(['@actionTitle', '~toDo'])),
  ],
  mChatMemory: [
    beat(1, chat('@mRemember')),
    beat(
      2,
      say('@mRemember'),
      card(
        title('mRemember'),
        keys('!chatMemory.page.tabs.user', 'chatMemory.page.tabs.workspace'),
      ),
    ),
    beat(3, keys('*=⋯'), menu('mShareChat', '*mMemory')),
    beat(3, title('chatMemory.page.title'), rows(['@mRemember', '=✎'])),
  ],
  mChatFind: [
    beat(1, keys('mNewChat', '*mAllChats')),
    beat(2, title('mAllChats'), field('*=espresso'), rows(['@chatQ', '=12 Dec'])),
    beat(3, keys('*!mArchived'), rows(['@weeklyAsk', '=3 Nov'])),
  ],
  mChatTidy: [
    beat(1, rows(['@chatQ', '*=⋯'], ['@weeklyAsk', '=⋯'])),
    beat(2, menu('*mPin', 'mRenameChat', 'mArchive')),
    beat(2, title('chatShell.menu.groups.pinned'), rows(['@chatQ'])),
    beat(3, menu('mPin', 'mRenameChat', '*mArchive')),
  ],
  mChatShare: [
    beat(1, rows(['@chatQ', '*=⋯'])),
    beat(2, menu('mRenameChat', '*mShareChat')),
    beat(2, done('@mTeamShared')),
    beat(3, menu('mRenameChat', '*mUnshare')),
  ],
  mChatExport: [
    beat(1, rows(['@chatQ', '*=⋯'])),
    beat(2, menu('mShareChat', '*mExportChat')),
    beat(2, menu('*mDocx', 'mChatPdf')),
    beat(2, done('=chat.docx')),
  ],
  mPanelChart: [
    beat(1, card(title('topCompetitor'), rows([RIVAL, '#61'], [YOU, '#58']), keys('*=💬'))),
    beat(2, side(title('askAnsvisor'), keys('topCompetitor'), chat())),
    beat(3, side(title('askAnsvisor'), say('@chatQ'), done('@chatDone'))),
  ],
  mPanelSize: [
    beat(1, side(title('askAnsvisor'), keys('mNewChat', '*=⤢'))),
    beat(
      2,
      side(title('askAnsvisor'), menu('chatPanel.size.compact', '*mWide', 'chatPanel.size.full')),
    ),
    beat(3, side(title('askAnsvisor'), say('@chatQ'), keys('*mFullPage'))),
  ],
  mPanelBack: [
    beat(1, title('askAnsvisor'), keys('*mChatHistory', 'mNewChat')),
    beat(2, menu('*@chatQ', '@weeklyAsk')),
    beat(3, keys('mChatHistory', '*!mNewChat'), chat()),
  ],
  mInboxDaily: [
    beat(1, keys('mNeedsYou', '*!mDaily', 'mRuns')),
    beat(2, rows(['*@actionTitle']), note('@actionReason')),
    beat(3, card(title('@draftIdea'), note('@draftWhy'), keys('*mNotNow'))),
  ],
  mInboxRuns: [
    beat(1, keys('mNeedsYou', 'mDaily', '*!mRuns')),
    beat(2, rows(['@agentName', '=🟢'], ['@weeklyAsk', '=🔴'])),
    beat(3, rows(['*@agentName'])),
    beat(3, title('@agentName'), done('@chatDone')),
  ],
  mInboxOutside: [
    beat(1, keys('*!mNeedsYou', 'mDaily')),
    beat(2, card(title('@mSkillName'), rows(['=client@teahouse.example']), note('@mOffClient'))),
    beat(3, card(title('@mSkillName'), keys('*!mSendOutside'))),
    beat(3, done('@emailed')),
  ],
  mSkillFind: [
    beat(1, field('*=audit'), rows(['@skill'])),
    beat(2, keys('chatSkills.page.filters.all', '*!mSkillContent', 'mSkillTechnical')),
    beat(3, rows(['*@skill', 'run'])),
    beat(3, title('@skill'), text('@chatStep'), keys('run')),
  ],
  mSkillRepeat: [
    beat(1, rows(['@skill', 'run', '*mSkillSchedule'])),
    beat(2, card(title('@skill'), field('*@monday', 'when'), field('=Chat', 'deliverTo'))),
    beat(3, card(title('@skill'), keys('*!createSchedule'))),
  ],
  mSkillToAgent: [
    beat(1, rows(['@skill', 'run', '*mSkillAgent'])),
    beat(
      2,
      card(
        title('@agentName'),
        field('@startsItself', 'chatAgents.form.steps.trigger'),
        keys('!askFirst', 'auto'),
      ),
    ),
    beat(3, card(title('@agentName'), keys('*!turnOn'))),
  ],
  mSkillOwn: [
    beat(1, keys('*!mNewSkill'), menu('*mCreateInChat', 'mUploadSkill')),
    beat(2, chat('@weeklyAsk')),
    beat(3, keys('mLibrary', '*!mMine'), rows(['@mSkillName', 'run'])),
  ],
  mSkillLibrary: [
    beat(1, keys('chatSkills.page.tabs.ansvisor', '*!mLibrary', 'mMine')),
    beat(2, field('*=email'), rows(['@mSkillName', '=+'])),
    beat(3, rows(['@mSkillName', '*=+'])),
    beat(3, rows(['@mSkillName', '~chatSkills.page.enabled'])),
  ],
  mAgentStart: [
    beat(1, title('mStartHere'), rows(['@agentName'], ['@mSkillName'])),
    beat(2, card(title('@agentName'), text('@monday'))),
    beat(3, card(title('@agentName'), keys('*!useAgent'))),
  ],
  mAgentFind: [
    beat(1, keys('*!readyToUse', 'mYourAgents')),
    beat(
      2,
      keys(
        '*chatAgents.ready.filters.goal',
        'chatAgents.ready.filters.industry',
        'chatAgents.ready.filters.role',
      ),
    ),
    beat(3, rows(['*@agentName', '@monday']), keys('useAgent')),
  ],
  mAgentAsk: [
    beat(1, keys('mNewAgent', '*!mAskAgent')),
    beat(2, chat('@mAgentAsk')),
    beat(
      3,
      say('@mAgentAsk'),
      card(title('@agentName'), field('@monday', 'when'), keys('*!approve')),
    ),
  ],
  mAgentOwn: [
    beat(1, keys('*!mNewAgent')),
    beat(1, card(title('chatAgents.form.steps.skill'), rows(['*@skill']))),
    beat(2, card(title('chatAgents.form.steps.trigger'), field('@monday'), keys('*!mNextForm'))),
    beat(3, card(title('chatAgents.form.steps.mode'), keys('*!askFirst', 'auto', 'fullAuto'))),
    beat(4, keys('mDraftAgent', '*!turnOn')),
  ],
  mAgentSignal: [
    beat(1, title('@agentName'), keys('*mEditAgent')),
    beat(2, card(title('chatAgents.form.steps.trigger'), rows(['@monday']), keys('*mAddTrigger'))),
    beat(
      3,
      menu(
        'chatAgents.form.trigger.options.schedule',
        'chatAgents.form.trigger.options.signal',
        '*chatAgents.form.trigger.options.kpi',
      ),
    ),
  ],
  mAgentRuns: [
    beat(
      1,
      keys('readyToUse', '*!mYourAgents'),
      rows(['*@agentName', '~chatAgents.status.active']),
    ),
    beat(2, title('mHistory'), rows(['=14 Dec', '~done'], ['=7 Dec', '~done'])),
    beat(3, rows(['*=14 Dec', '~done'])),
    beat(3, title('@agentName'), done('@chatStep'), done('@chatDone')),
  ],
  mAgentPause: [
    beat(1, keys('readyToUse', '*!mYourAgents'), rows(['@agentName', '~chatAgents.status.active'])),
    beat(2, rows(['@agentName', '*mRunNow', 'mPauseAgent'])),
    beat(3, rows(['@agentName', 'mRunNow', '*mPauseAgent'])),
    beat(3, rows(['@agentName', '_chatAgents.status.paused', 'mResumeAgent'])),
  ],
  mJobLast: [
    beat(1, rows(['@weeklyAsk', '@monday'])),
    beat(2, rows(['@weeklyAsk', '*mJobLast', 'mJobRun'])),
    beat(2, title('@weeklyAsk'), done('@chatDone')),
    beat(3, rows(['@weeklyAsk', 'mJobLast', '*mJobRun'])),
  ],
  mJobEdit: [
    beat(1, rows(['*@weeklyAsk', '@monday'])),
    beat(2, card(field('*@weeklyAsk'), field('@monday', 'chatSchedules.page.detail.when'))),
    beat(
      3,
      card(
        field('@weeklyAsk'),
        field('=Friday 15:00', 'chatSchedules.page.detail.when'),
        keys('*!mJobSave'),
      ),
    ),
  ],
  mJobChanged: [
    beat(1, rows(['*@weeklyAsk', '@monday'])),
    beat(2, card(title('@weeklyAsk'), rows(['*[x]', 'mOnlyChanged']))),
    beat(3, card(title('@weeklyAsk'), rows(['[x]', 'mOnlyChanged']), keys('*!mJobSave'))),
  ],
  mJobOutside: [
    beat(1, rows(['*@weeklyAsk', '@monday'])),
    beat(2, card(title('mOutside'), field('*=client@teahouse.example'))),
    beat(3, card(title('mOutside'), rows(['=client@teahouse.example']), keys('*!mJobSave'))),
    beat(3, note('@mOffClient')),
  ],
  mFileOpen: [
    beat(1, field('*=espresso'), rows(['=espresso-guide.docx'], ['=espresso-guide.png'])),
    beat(2, rows(['=espresso-guide.docx', '*mFileOpen'])),
    beat(2, title('=espresso-guide.docx'), text('@draftText')),
  ],
  mFileFormat: [
    beat(1, rows(['=espresso-guide', 'mFileDownload', '*=▾'])),
    beat(2, menu('*=Word', '=PDF')),
    beat(2, done('=espresso-guide.docx')),
  ],
  mFileSource: [
    beat(1, rows(['=espresso-guide.docx', 'mFromChat'])),
    beat(2, rows(['=espresso-guide.docx', '*@chatQ'])),
    beat(2, title('@chatQ'), chat('@mImageAsk')),
  ],
  mSetMode: [
    beat(1, rows(['mDefaultMode', '*askFirst'])),
    beat(2, menu('*askFirst', 'auto', 'fullAuto')),
    beat(2, rows(['mDefaultMode', '~askFirst'])),
  ],
  mSetNotify: [
    beat(1, rows(['mNotifyMe', '*chatShell.settings.notify.inbox'])),
    beat(2, menu('chatShell.settings.notify.inbox', '*chatShell.settings.notify.inbox_email')),
    beat(2, rows(['mNotifyMe', '~chatShell.settings.notify.inbox_email'])),
  ],
  mSetPages: [
    beat(1, rows(['mEveryPage', '~chatAccess.roles.switches.on'])),
    beat(2, rows(['*mEveryPage', '_chatAccess.roles.switches.off'])),
  ],
  mSetActivity: [
    beat(1, title('mActivity'), rows(['@draftIdea', '=14:02'], ['@topic1', '=11:20'])),
    beat(2, keys('*chatAccess.activity.filters.person', 'chatAccess.activity.filters.area')),
    beat(3, rows(['@draftIdea', '*mUndo'])),
    beat(3, keys('*mActExport')),
  ],
  mSetCan: [
    beat(1, title('chatAccess.capabilities.title')),
    beat(2, field('*=reports')),
    beat(
      3,
      rows([
        'chatAccess.capabilities.areaNames.reports',
        '~chatAccess.capabilities.legend.none',
        '_chatAccess.capabilities.legend.click',
      ]),
    ),
  ],
  mSetPolicy: [
    beat(1, title('chatAccess.settings.policy.title')),
    beat(2, rows(['chatAgents.form.mode.rows.draft', '*chatAccess.settings.policy.choices.ask'])),
    beat(
      2,
      menu(
        'chatAccess.settings.policy.choices.always',
        '*chatAccess.settings.policy.choices.ask',
        'chatAccess.settings.policy.choices.never',
      ),
    ),
    beat(
      3,
      rows(['chatAgents.form.mode.rows.publish', '~chatAccess.settings.policy.choices.click']),
    ),
  ],
  mMcpAsk: [
    beat(1, title('mTryAsking'), rows(['@moveAsk', '*=⧉'])),
    beat(2, title('=Claude'), chat('@moveAsk')),
    beat(3, say('@moveAsk'), rows([YOU, '#58', '+4'], [RIVAL, '#61', '+1'])),
  ],
  mMcpRights: [
    beat(1, title('mConnectedApps'), rows(['=Claude'], ['=ChatGPT'])),
    beat(2, rows(['=Claude', '~settings.connectedApps.readWrite'], ['=ChatGPT', '_mReadOnly'])),
  ],
  mMcpOff: [
    beat(1, title('mConnectedApps'), rows(['=Claude', 'mDisconnect'], ['=Cursor', 'mDisconnect'])),
    beat(2, rows(['=Claude', 'mDisconnect'], ['=Cursor', '*mDisconnect'])),
    beat(2, rows(['=Claude', 'mDisconnect'])),
  ],
  mPortWork: [
    beat(1, keys('visibility', '*!mWork')),
    beat(2, rows(['mDecision', '=7'], ['brands.portfolio.work.cards.review', '=3'])),
    beat(3, keys('*!mStuckFirst'), rows(['=Teahouse', '=4'], [YOU, '=1'])),
  ],
  mPortGroup: [
    beat(1, rows([YOU, '*=✎'], ['=Teahouse', '=✎'])),
    beat(2, card(title(YOU), field('*=Brewline Group', 'mClient'), field('=Maya', 'mOwner'))),
    beat(3, card(title(YOU), keys('*!mSaveDetails'))),
    beat(3, rows([YOU, '=Brewline Group', '=Maya'])),
  ],
  mPortFilter: [
    beat(1, rows([YOU, '=Brewline Group', '=Maya'], ['=Teahouse', '=Leaf & Co', '=Leo'])),
    beat(2, keys('*!mAllClients', 'mAnyone'), menu('*=Brewline Group', '=Leaf & Co')),
    beat(3, keys('mAllClients', '*!mAnyone'), menu('*=Maya', '=Leo')),
  ],
  mPortReport: [
    beat(1, rows(['*[x]', YOU], ['[x]', '=Teahouse'])),
    beat(2, keys('*!mBulkReport', 'mBulkPause')),
    beat(
      2,
      card(
        title('brands.portfolio.bulk.template'),
        menu('*reports.templates.executive_summary.name'),
      ),
    ),
    beat(
      3,
      rows(
        [YOU, '~brands.portfolio.bulk.status.reported'],
        ['=Teahouse', '_brands.portfolio.bulk.status.working'],
      ),
    ),
  ],
  mPortPause: [
    beat(1, rows(['[ ]', YOU], ['*[x]', '=Teahouse'])),
    beat(2, keys('mBulkReport', '*!mBulkPause')),
    beat(2, rows(['=Teahouse', '_brands.portfolio.bulk.status.paused'])),
  ],
  mBrandNames: [
    beat(1, title('settings.brandsSection.title'), rows([YOU, '*openIt'], ['=Teahouse', 'openIt'])),
    beat(2, title(YOU), field('*=Brewline Coffee, Brew Line', 'mOtherNames')),
    beat(3, field('=Brewline Coffee, Brew Line', 'mOtherNames'), keys('*!saveBrand')),
  ],
  mBrandDomains: [
    beat(1, title(YOU), keys('mGeneral', '*!mDomains', 'mTracking')),
    beat(2, field('*=shop.brewline.example')),
    beat(3, rows(['*=brewline.example', '~=★'], ['=shop.brewline.example', '=☆'])),
  ],
  mBrandRivals: [
    beat(1, title(YOU), keys('mGeneral', '*!mRivalsTab')),
    beat(2, field('*=Coastline Coffee', 'mAddRival'), keys('!brands.settings.competitors.add')),
    beat(3, rows([RIVAL, '=×'], [RIVAL_2, '=×'], ['=Old Mill Tea', '*=×'])),
  ],
  mBrandFacts: [
    beat(1, title(YOU), keys('mGeneral', '*!mFacts')),
    beat(
      2,
      rows(
        ['brands.settings.facts.kinds.founded', '=2014'],
        ['brands.settings.facts.kinds.trial', '=14'],
      ),
    ),
    beat(3, rows(['brands.settings.facts.kinds.founded', '=2014', '*mApproveFact'])),
    beat(
      3,
      rows(['brands.settings.facts.kinds.founded', '=2014', '~brands.settings.facts.approved']),
      keys('mReadAgain'),
    ),
  ],
  mBrandRules: [
    beat(1, title(YOU), card(title('mRules'))),
    beat(2, field('*@mVoice', 'brands.settings.contentRules.voice.label')),
    beat(3, card(title('mRules'), keys('*!mSaveRules'))),
  ],
  mBrandTime: [
    beat(1, title('settings.brandsSection.title'), rows([YOU, '*openIt'], ['=Teahouse', 'openIt'])),
    beat(2, card(title('mTrackTime'), field('*=Europe/Berlin', 'mTimeZone'))),
    beat(2, done('brands.settings.trackingTime.saved')),
  ],
  mBrandLogo: [
    beat(1, title('settings.brandsSection.title'), rows([YOU, '*openIt'], ['=Teahouse', 'openIt'])),
    beat(
      2,
      card(
        title('mBrandLogo'),
        field('*=brewline.example/logo.png', 'brands.settings.clientLogo.urlLabel'),
      ),
    ),
    beat(2, done('brands.settings.clientLogo.saved')),
  ],
  mBrandPeople: [
    beat(1, title('settings.brandsSection.title'), rows([YOU, '*openIt'], ['=Teahouse', 'openIt'])),
    beat(2, title(YOU), keys('mGeneral', '*!mPeopleTab')),
    beat(
      2,
      rows(
        ['=Maya', 'brands.settings.people.access.all'],
        ['=Leo', 'brands.settings.people.access.shared'],
      ),
    ),
  ],
  mBrandAdd: [
    beat(1, title('settings.brandsSection.title'), keys('*!mAddBrand')),
    beat(
      2,
      field('*=Teahouse', 'brands.new.step1.brandName'),
      field('=teahouse.example', 'brands.new.step1.website'),
    ),
    beat(3, rows(['[x]', '@topic2'], ['*[x]', '@topic3'])),
    beat(3, keys('*!brands.new.continue')),
  ],
  mBrandPause: [
    beat(1, title('settings.brandsSection.title'), rows([YOU, '*openIt'], ['=Teahouse', 'openIt'])),
    beat(2, card(title('brands.settings.pause.title'), keys('*mPauseTracking'))),
    beat(
      3,
      card(
        title('brands.settings.pause.title'),
        rows(['=Brewline', '_brands.settings.pause.paused']),
        keys('*!mResumeTracking'),
      ),
    ),
  ],
  mIntFind: [
    beat(
      1,
      title('settings.integrations'),
      field('*=slack', 'mIntSearch'),
      rows(['=Slack', 'connect']),
    ),
    beat(2, keys('*!mCmsTab', 'mStoresTab', 'mAlertsTab'), rows(['=WordPress'], ['=Webflow'])),
    beat(3, rows(['*=WordPress'], ['=Webflow'])),
    beat(3, side(title('=WordPress'), keys('!connect'))),
  ],
  mIntStatus: [
    beat(1, keys('*!mConnected', 'mDataTab')),
    beat(2, rows(['googleConsole', '~connectAiApps.pillConnected'], ['*=Slack', '_mAttention'])),
    beat(3, rows(['=HubSpot', '_mLocked'])),
  ],
  mIntAnalytics: [
    beat(1, keys('!mDataTab'), rows(['googleConsole'], ['*mAnalytics'])),
    beat(2, side(title('mAnalytics'), keys('*!connect'))),
    beat(3, card(title('mPropMap'), rows([YOU, '=brewline.example']))),
    beat(3, rows(['mAnalytics', '~connectAiApps.pillConnected'])),
  ],
  mIntProperty: [
    beat(1, rows(['*googleConsole'], ['mAnalytics'])),
    beat(
      2,
      side(
        title('mPropMap'),
        rows([YOU, '=brewline.example'], ['*=Teahouse', '_settings.integrations_notMapped']),
      ),
    ),
    beat(3, menu('=brewline.example', '*=teahouse.example')),
    beat(3, rows([YOU, '=brewline.example'], ['=Teahouse', '=teahouse.example'])),
  ],
  mIntOwnGoogle: [
    beat(1, title('mGooglePer'), rows([YOU, 'mGoogleChange'], ['=Teahouse', 'mGoogleChange'])),
    beat(2, rows([YOU, 'mGoogleChange'], ['=Teahouse', '*mGoogleChange'])),
    beat(3, title('=Teahouse'), keys('*!brands.settings.integrations.connect')),
  ],
  mIntCms: [
    beat(1, keys('*!mCmsTab', 'mStoresTab'), rows(['*=WordPress'], ['=Webflow'], ['=Ghost'])),
    beat(
      2,
      side(
        title('=WordPress'),
        field('=https://brewline.example', 'settings.wordpress.siteLabel'),
        keys('*!connect'),
      ),
    ),
    beat(3, title('@draftIdea'), keys('*!sendToCms')),
    beat(3, done('@sentDraft')),
  ],
  mIntWebflow: [
    beat(1, keys('*!mCmsTab', 'mStoresTab'), rows(['=WordPress'], ['*=Webflow'])),
    beat(2, side(title('=Webflow'), field('*=••••••••'), keys('!connect'))),
    beat(3, side(title('=Webflow'), field('*=Blog posts', 'mCollection'), keys('!common.save'))),
  ],
  mIntSlack: [
    beat(1, side(title('=Slack'), keys('*!mConnectSlack'))),
    beat(2, side(title('=Slack'), field('*=#marketing', 'mChannel'))),
    beat(3, side(rows(['[x]', 'dailyPulse'], ['*[x]', 'mDrops']))),
    beat(4, keys('*mSlackTest')),
    beat(4, done('@mTestOk')),
  ],
  mIntCatalog: [
    beat(1, side(title('mCatalog'), field('=brewline.example/feed.xml'), keys('*!mAddFeed'))),
    beat(1, done('@mFeedRead')),
    beat(2, card(title('mCatalog'), keys('mAddFeed', '*mUploadCatalog'))),
    beat(3, card(title('mTopicCats'), rows(['@topic1', '~@product'], ['*@topic3', '=+']))),
  ],
  mIntStore: [
    beat(1, keys('mCmsTab', '*!mStoresTab'), rows(['*=WooCommerce'], ['=BigCommerce'])),
    beat(
      2,
      side(title('=WooCommerce'), field('=https://shop.brewline.example'), keys('*!mStoreConnect')),
    ),
    beat(2, done('@mFeedRead')),
    beat(3, side(title('=WooCommerce'), keys('*mSyncNow'))),
  ],
  mIntHubspot: [
    beat(1, side(title('=HubSpot'), keys('*!mConnectHubspot'))),
    beat(2, card(rows(['*[x]', 'mMarkContacts'], ['[ ]', 'mHubPages']))),
    beat(3, card(rows(['[x]', 'mMarkContacts'], ['*[x]', 'mHubPages']))),
  ],
  mIntSheets: [
    beat(1, side(title('mSheets'), keys('*!connect'))),
    beat(2, title('tracked'), keys('exportCsv', '*!mSheetsExport')),
    beat(
      3,
      card(
        title('mSheetsExport'),
        field('*=docs.google.com/…', 'sheets.destination'),
        keys('!sheets.send'),
      ),
    ),
    beat(3, done('sheets.open')),
  ],
  mIntDocs: [
    beat(1, field('*=docs', 'mIntSearch'), rows(['*mGoogleDocs'], ['mNotion'])),
    beat(2, side(title('mGoogleDocs'), keys('*!connect'))),
    beat(3, title('@draftIdea'), keys('*mEditorExport')),
    beat(3, menu('*mGoogleDocs', 'mNotion', '=Word')),
  ],
  mIntWebhook: [
    beat(1, title('nav.content'), keys('exportCsv', '*mWebhook')),
    beat(
      2,
      card(
        title('mWebhook'),
        field('*=https://flows.example/hook', 'content.webhook.url'),
        rows(
          ['[x]', 'content.webhook.eventTrackingRunCompleted'],
          ['[x]', 'content.webhook.eventChangeAlertDetected'],
        ),
      ),
    ),
    beat(3, card(keys('*mWebhookTest', '!mWebhookSave'), done('content.webhook.testSuccess'))),
    beat(
      4,
      title('mWebhookLog'),
      rows(['content.webhook.eventTrackingRunCompleted', '~content.webhook.history.succeeded']),
    ),
  ],
  mIntIndex: [
    beat(1, keys('*!mCmsTab'), rows(['*=IndexNow'], ['=Bing Webmaster Tools'])),
    beat(2, side(title('=IndexNow'), keys('*!mIndexSetUp'))),
    beat(2, rows(['=brewline.example/3f9a.txt', '=⧉'])),
    beat(3, card(title('=IndexNow'), keys('*!mIndexCheck'), done('settings.indexnow.checked'))),
  ],
  mIntReporting: [
    beat(1, keys('mDataTab', '*!mReportingTab')),
    beat(2, rows(['*=Looker Studio'], ['=Power BI'], ['=Tableau'])),
    beat(3, title('=Looker Studio'), field('*=ans_••••••••'), done('connectAiApps.pillConnected')),
  ],
  mIntBuilder: [
    beat(1, keys('mCmsTab', '*!mBuildersTab')),
    beat(2, rows(['*=Lovable'], ['=Bolt'], ['=Replit'])),
    beat(3, title('=Lovable'), chat('@moveAsk')),
    beat(3, say('@moveAsk'), text('@moveAnswer')),
  ],
  mIntWarehouse: [
    beat(
      1,
      side(
        title('mWarehouse'),
        menu(
          '*settings.warehouseExport.dialog.s3',
          'settings.warehouseExport.dialog.gcs',
          'settings.warehouseExport.dialog.bigquery',
        ),
      ),
    ),
    beat(2, card(field('*=brewline-data', 'settings.warehouseExport.dialog.bucketName'))),
    beat(3, keys('*mWarehouseTest', '!mWarehouseStart')),
    beat(3, rows(['=2026-12-14.ndjson.gz', '~=✓'])),
  ],
  mTeamBrands: [
    beat(1, rows(['=Maya', 'mAllBrands'], ['=Leo', '*mAllBrands'])),
    beat(2, card(title('mEditBrands'), keys('mAllBrands', '*!mSelBrands'))),
    beat(
      3,
      card(
        title('mEditBrands'),
        rows(['*[x]', YOU], ['[ ]', '=Teahouse']),
        keys('!settings.teamBrands.save'),
      ),
    ),
  ],
  mTeamRole: [
    beat(
      1,
      rows(['=Maya', '_chatAccess.roleNames.admin'], ['=Leo', '_chatAccess.roleNames.analyst']),
    ),
    beat(
      2,
      menu(
        'chatAccess.roleNames.admin',
        '*settings.team_role_manager',
        'chatAccess.roleNames.analyst',
      ),
    ),
    beat(2, rows(['=Leo', '~settings.team_role_manager'])),
  ],
  mTeamRequests: [
    beat(1, keys('settings.teamViews.members', '*!mRequests')),
    beat(2, rows(['=Leo', 'settings.team_role_manager', '_chatAccess.requests.status.pending'])),
    beat(3, rows(['=Leo', '*mApproveReq', 'mDismissReq'])),
    beat(3, rows(['=Leo', '~chatAccess.requests.status.approved'])),
  ],
  mTeamGroups: [
    beat(1, keys('settings.teamViews.members', '!mTeams')),
    beat(1, keys('*!mNewTeam')),
    beat(2, card(field('=Coffee team'), rows(['[x]', YOU], ['*[x]', '=Maya'], ['[x]', '=Leo']))),
    beat(3, rows(['=Coffee team', '=Maya, Leo', YOU])),
  ],
  mRolesSwitch: [
    beat(
      1,
      title('chatAccess.roles.switches.title'),
      rows(
        ['*mSwitchPublish', '~chatAccess.roles.switches.on'],
        ['mSwitchFull', '~chatAccess.roles.switches.on'],
      ),
    ),
    beat(
      2,
      rows(
        ['mSwitchPublish', '~chatAccess.roles.switches.on'],
        ['*mSwitchFull', '_chatAccess.roles.switches.off'],
      ),
    ),
  ],
  mRolesCustom: [
    beat(1, title('settings.customRoles.title'), keys('*!mNewRole')),
    beat(
      2,
      card(
        field('=Content editor', 'settings.customRoles.editor.name'),
        field('*settings.team_role_manager', 'mBasedOn'),
      ),
    ),
    beat(3, card(rows(['[x]', 'nav.content'], ['*[ ]', 'nav.traffic']), keys('!mCreateRole'))),
  ],
  mMenuPreview: [
    beat(1, rows(['[x]', 'nav.prompts'], ['*[ ]', 'nav.traffic'], ['[x]', 'nav.content'])),
    beat(2, card(title('mPreview'), rows(['nav.prompts'], ['nav.content']))),
  ],
  mMenuPerson: [
    beat(1, keys('settings.menuAccess.views.roles', '*!people')),
    beat(2, rows(['=Leo', '*mCustomize'])),
    beat(2, card(title('=Leo'), rows(['[x]', 'nav.prompts'], ['*[x]', 'nav.traffic']))),
  ],
  mMenuWho: [
    beat(1, keys('people', '*!mWhoCan')),
    beat(2, title('settings.menuAccess.managersTitle'), rows(['*[x]', '=Maya'], ['[ ]', '=Leo'])),
  ],
  mNotBrand: [
    beat(1, field('*=Brewline', 'mForBrand')),
    beat(2, rows(['[x]', 'dailyPulse'], ['*[x]', 'mMonthly'])),
    beat(3, keys('*!saveEmails')),
  ],
  mNotScore: [
    beat(1, card(title('mScoreAlert'))),
    beat(2, card(title('mScoreAlert'), field('*=50', 'mAlertBelow'))),
    beat(
      3,
      card(
        title('mScoreAlert'),
        field('=50', 'mAlertBelow'),
        keys('*!settings.visibilityAlerts.save'),
      ),
    ),
  ],
  mNotChange: [
    beat(1, card(title('mChangeAlerts'))),
    beat(2, card(title('mChangeAlerts'), rows(['*[x]', 'mWatchRivals']))),
    beat(
      2,
      card(
        title('mChangeAlerts'),
        rows(['[x]', 'mWatchRivals']),
        keys('*!settings.changeAlerts.save'),
      ),
    ),
  ],
  mNotClient: [
    beat(1, card(title('mOutsideMail'))),
    beat(2, card(title('mOutsideMail'), field('*=client@teahouse.example', 'mRecipients'))),
    beat(
      3,
      card(
        rows(['[x]', 'dailyPulse'], ['*[x]', 'settings.outsideEmails.monthly']),
        keys('!common.save'),
      ),
    ),
  ],
  mNotOff: [
    beat(1, rows(['[x]', 'dailyPulse'], ['[x]', 'mMonthly']), keys('*mAllOff')),
    beat(1, rows(['[ ]', 'dailyPulse'], ['[ ]', 'mMonthly'])),
    beat(2, rows(['[ ]', 'dailyPulse'], ['*[x]', 'mMonthly']), keys('!saveEmails')),
  ],
  mBillUsage: [
    beat(1, title('mAiUsage'), rows(['=42%', '#42'])),
    beat(2, open('*mWhatUsed')),
    beat(
      2,
      open('!mWhatUsed'),
      rows(['nav.content', '#24'], ['agents', '#12'], ['nav.audit', '#6']),
    ),
  ],
  mBillPlans: [
    beat(1, keys('*!mPlans', 'addOns', 'mInvoices')),
    beat(2, columns(['=Starter', 'nav.prompts'], ['=Growth', 'agents', 'nav.traffic'])),
  ],
  mBillInvoice: [
    beat(
      1,
      keys('mPlans', 'addOns', '*!mInvoices'),
      rows(['=Dec 2026', '=PDF'], ['=Nov 2026', '=PDF']),
    ),
    beat(2, keys('*mManageBilling')),
  ],
  mApiClient: [
    beat(1, title('settings.apiKeys'), keys('*!newKey')),
    beat(2, card(title('mClientTitle'), keys('!=Claude', '=Cursor'), keys('*mCopySetup'))),
    beat(3, title('=Claude'), field('*=ans_••••••••')),
    beat(3, done('connectAiApps.pillConnected')),
  ],
  mApiEndpoint: [
    beat(1, card(title('mEndpoint'), field('=https://…/mcp'))),
    beat(2, card(title('mEndpoint'), field('=https://…/mcp'), keys('*chatFiles.copy'))),
  ],
  mApiRevoke: [
    beat(1, rows(['@keyName', '=14 Dec'], ['=old laptop', '=2 Mar'])),
    beat(2, rows(['=old laptop', '*mRevoke'])),
    beat(2, rows(['=old laptop', '_settings.apiKeys_revoked'])),
  ],
};
