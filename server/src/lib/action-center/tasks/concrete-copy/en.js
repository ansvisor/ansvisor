/**
 * Concrete tasks' words in English (concrete.js): every other locale falls
 * back to these, string by string. `{name}` is a value filled in; a value
 * that is an object has one form per plural category (Intl.PluralRules).
 *
 *  - q: the prompt (or topic) quoted; subject: q and how many more prompts
 *  - on: the platforms the answers are on (" on ChatGPT and Gemini"), or ""
 *  - answers: the AI answers to q on those platforms
 *  - page: a page's path; url: its full address; work: a piece's title, quoted
 */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' and ',
  'subject.more': {
    one: '{q} and {n} related prompt',
    other: '{q} and {n} related prompts',
  },
  'engines.any': 'AI engines',
  on: ' on {platforms}',
  answers: 'AI answers to {q}{on}',

  'analyze_competitor_visibility.title':
    'See where {competitor} is named ahead of you on {subject}',
  'analyze_competitor_visibility.how.open': 'Open the AI answers to {q}{on}',
  'analyze_competitor_visibility.how.mark': 'Mark each answer that names {competitor} and not you',
  'analyze_competitor_visibility.how.pages': 'Note the pages cited next to {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'You can list the answers to {q} that name {competitor} and not you.',

  'analyze_ai_responses.title': 'Read how {engines} answer {subject}',
  'analyze_ai_responses.how.open': 'Open each answer to {q}{on}',
  'analyze_ai_responses.how.brands': 'Note the brands each answer names, in order',
  'analyze_ai_responses.how.pages': 'Note the pages each answer cites',
  'analyze_ai_responses.doneWhen':
    'You know who each answer to {q} names and which pages it cites.',

  'analyze_competitor_content.title.rivalPage':
    'Compare {competitor}’s cited page {rivalPage} with yours on {q}',
  'analyze_competitor_content.title': 'Compare what {competitor} publishes on {q} with your page',
  'analyze_competitor_content.how.openRivalPage': 'Open {url}',
  'analyze_competitor_content.how.openCited': 'Open the pages AI cites for {competitor} on {q}',
  'analyze_competitor_content.how.list':
    'List what it answers that your page does not: facts, comparisons, prices, FAQs',
  'analyze_competitor_content.how.keep': 'Keep the three points worth adding to your own page',
  'analyze_competitor_content.doneWhen':
    'You have three points {competitor} covers that your page does not.',

  'analyze_citations.title': 'List the pages AI cites for {subject}{cited}',
  'analyze_citations.how.open': 'Open the citations on the answers to {subject}',
  'analyze_citations.how.whose':
    'Note which cited pages are yours, a competitor’s or a third party’s',
  'analyze_citations.how.top': 'Note what the most cited page covers',
  'analyze_citations.doneWhen':
    'You know which pages are cited, whose they are, and whether yours is among them.',

  'identify_content_gaps.title.page': 'Find what {page} is missing to answer {subject}',
  'identify_content_gaps.title': 'Find what your site is missing to answer {subject}',
  'identify_content_gaps.how.ask':
    'Ask {q} the way a buyer would, and note the questions inside it',
  'identify_content_gaps.how.check.page': 'Check which of them {page} answers',
  'identify_content_gaps.how.check': 'Check which your pages answer',
  'identify_content_gaps.how.list': 'List the ones nobody on your site answers yet',
  'identify_content_gaps.doneWhen':
    'You have a short list of the questions in {q} your site does not answer.',
  // AC queue 1b: a page action with no prompt mapped to its pages. checks:
  // the failing checks, as Site Audit names them.
  'identify_content_gaps.pages.title': 'Find the questions {pages} leave unanswered',
  'identify_content_gaps.pages.how.checks':
    'In the Site Audit results for {first}, read what these found: {checks}',
  'identify_content_gaps.pages.how.audit':
    'In the Site Audit results for {first}, read what the content checks found',
  'identify_content_gaps.pages.how.list':
    'List the questions each page should answer and doesn’t, then do the same for the others',
  'identify_content_gaps.pages.doneWhen': 'You have the questions to answer on each of {pages}.',

  'optimize_content.pageOnly.title': 'Update {page} so AI can quote it',
  'optimize_content.pageOnly.how.open': 'Open {url}',
  'optimize_content.pageOnly.how.answer':
    'Put a direct, two-sentence answer to the page’s main question at the top',
  'optimize_content.pageOnly.how.faq': 'Add a short FAQ with the questions buyers ask about it',
  'optimize_content.pageOnly.how.publish': 'Publish the change',
  'optimize_content.pageOnly.doneWhen': '{page} opens with a direct answer and its FAQ is live.',
  // AC queue 2: several pages and no prompt. pages, first: as for the
  // technical tasks.
  'optimize_content.pages.title': 'Update {pages} so AI can quote them',
  'optimize_content.pages.how.first':
    'Open {first} and answer the question it is about in its first two sentences',
  'optimize_content.pages.how.others': 'Do the same on the other pages, then publish the changes',
  'optimize_content.pages.doneWhen': 'Each of {pages} opens with a direct answer and has an FAQ.',
  'optimize_content.title.page': 'Update {page} to answer {subject}',
  'optimize_content.title': 'Update the page that should answer {subject}',
  'optimize_content.how.answer': 'Add a direct answer to {q} in the page’s first paragraph',
  'optimize_content.how.faq': 'Add the facts the cited pages give and yours lacks, as a short FAQ',
  'optimize_content.how.compare': 'Say plainly how you compare with {competitor}',
  'optimize_content.how.publish': 'Publish the change',
  'optimize_content.doneWhen.page':
    '{page} answers {q} in its first paragraph, and the change is live.',
  'optimize_content.doneWhen':
    'The page answers {q} in its first paragraph, and the change is live.',

  'refresh_content.title.subject': 'Refresh {page} for {subject}',
  'refresh_content.title': 'Refresh {page}',
  'refresh_content.how.open': 'Open {url}',
  'refresh_content.how.facts': 'Update facts, prices and dates that are out of date',
  'refresh_content.how.answer': 'Add a direct answer to {q}',
  'refresh_content.how.changes': 'Add what changed since it was written',
  'refresh_content.how.publish': 'Publish it with a new “updated” date',
  'refresh_content.doneWhen': '{page} shows this year’s facts and a new “updated” date.',

  'create_content_brief.title.work': 'Brief {work}',
  'create_content_brief.title': 'Brief a new page answering {subject}',
  'create_content_brief.how.prompt': 'Name the prompt it answers first: {q}',
  'create_content_brief.how.questions':
    'List the questions it must answer, from the AI answers and the pages they cite',
  'create_content_brief.how.competitor': 'Note what {competitor}’s pages cover, to cover it better',
  'create_content_brief.how.beat': 'Note the pages it has to beat',
  'create_content_brief.doneWhen':
    'The brief names the prompt, the questions to answer and the pages to beat.',

  'create_content_draft.title.work': 'Draft {work}',
  'create_content_draft.title': 'Draft a new page answering {subject}',
  'create_content_draft.how.brief': 'Write from the brief',
  'create_content_draft.how.answer': 'Answer {q} in the first paragraph',
  'create_content_draft.how.faq': 'Add a short FAQ for the related questions',
  'create_content_draft.doneWhen':
    'A draft answers {q} in its first paragraph and is ready to publish.',

  'strengthen_entity_content.title': 'Make your pages say what you offer for {subject}',
  'strengthen_entity_content.where': 'Your About and product pages',
  'strengthen_entity_content.how.check':
    'Check how your About and product pages describe what you offer for {q}',
  'strengthen_entity_content.how.same':
    'Use the same brand name, category and claims on every page',
  'strengthen_entity_content.how.facts':
    'Add the facts AI answers repeat about others and leave out about you',
  'strengthen_entity_content.doneWhen':
    'Your About and product pages name what you offer for {q}, in the same words.',

  'add_internal_links.title': 'Link to {page} from related pages',
  'add_internal_links.how.find.subject': 'Find two or three of your pages about {subject}',
  'add_internal_links.how.find': 'Find two or three of your pages about the same subject',
  'add_internal_links.how.link':
    'Add a link to {page} on each, with words that say what it answers',
  'add_internal_links.doneWhen': 'At least two related pages link to {page}.',
  // AC queue 1b. from: your pages on the same subject, by path; first: the
  // first page's path; pages: the pages, the first few and how many more.
  'add_internal_links.how.from': 'Start with your pages on the same subject: {from}',
  'add_internal_links.pages.title': 'Link to {pages} from related pages',
  'add_internal_links.pages.how.find':
    'Find two or three of your pages on the same subject as {first}',
  'add_internal_links.pages.how.each': 'Do the same for each of the other pages',
  'add_internal_links.pages.doneWhen': 'At least two related pages link to each of {pages}.',

  'publish_content.title.page': 'Publish the update to {page}',
  'publish_content.title.work': 'Publish {work}',
  'publish_content.title': 'Publish the page answering {subject}',
  'publish_content.how.publish': 'Publish the change',
  'publish_content.how.check': 'Open the live page and check the new text is there',
  'publish_content.doneWhen.page': '{page} shows the new text live.',
  'publish_content.doneWhen': 'The new page is live.',

  'validate_ai_visibility.title': 'Check that {engines} name you on {subject}',
  'validate_ai_visibility.how.open': 'After the next runs, open the answers to {q}',
  'validate_ai_visibility.how.note': 'Note on which platforms you are named now',
  'validate_ai_visibility.doneWhen': 'More answers to {q} name you than when the action opened.',

  'validate_competitive_gap.title': 'Check the gap with {competitor} on {subject}',
  'validate_competitive_gap.how.open': 'After the next runs, open the answers to {q}',
  'validate_competitive_gap.how.count':
    'Count the answers that name {competitor}, and those that name you',
  'validate_competitive_gap.doneWhen': 'You are named in as many answers to {q} as {competitor}.',

  'validate_platform_visibility.title.subject': 'Check that {platform} names you on {subject}',
  'validate_platform_visibility.title': 'Check that {platform} names you again',
  'validate_platform_visibility.where.subject': '{platform}’s answers to {q}',
  'validate_platform_visibility.how.open': 'After the next runs, open {platform}’s answers',
  'validate_platform_visibility.how.note': 'Note whether you are named',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} names you on {q} as often as before the drop.',
  'validate_platform_visibility.doneWhen': '{platform} names you as often as before the drop.',

  'validate_citations.title': 'Check that AI cites {page} for {subject}',
  'validate_citations.how.open':
    'After the next runs, open the citations on the answers to {subject}',
  'validate_citations.how.look': 'Look for {page}',
  'validate_citations.doneWhen': 'At least one answer to {q} cites {page}.',

  'validate_mentions.title': 'Check that answers to {subject} mention you again',
  'validate_mentions.how.open': 'After the next runs, open the answers to {q}',
  'validate_mentions.how.note': 'Note whether you are named',
  'validate_mentions.doneWhen': 'Answers to {q} name you again.',

  'measure_action_outcome.title': 'Measure the result on {subject}',
  'measure_action_outcome.how.wait': 'Wait for two weeks of runs after the change',
  'measure_action_outcome.how.compare':
    'Compare your visibility on these prompts with when the action opened',
  'measure_action_outcome.doneWhen':
    'Your visibility on these prompts is higher than when the action opened.',

  'analyze_prompt_gap.title': 'See why you are missing from answers to {subject}',
  'analyze_prompt_gap.how.open': 'Open the answers to {q}{on}',
  'analyze_prompt_gap.how.note': 'Note the brands and pages they name instead of you',
  'analyze_prompt_gap.doneWhen':
    'You know who answers to {q} name instead of you, and which pages they cite.',

  'map_prompts_to_content.title': 'Pick the page that should answer {subject}',
  'map_prompts_to_content.how.search': 'Search your site for pages about {q}',
  'map_prompts_to_content.how.pick': 'Pick the one closest to the question, or note that none fits',
  'map_prompts_to_content.doneWhen': 'One page is chosen to answer {q}, or a new one is needed.',

  'analyze_visibility_change.title': 'See what changed in answers to {subject}',
  'analyze_visibility_change.how.compare': 'Compare this week’s answers to {q} with last week’s',
  'analyze_visibility_change.how.note':
    'Note who was added or dropped, and which pages are now cited',
  'analyze_visibility_change.doneWhen': 'You can say what changed in the answers to {q}, and why.',

  'analyze_mention_context.title': 'Read the answers to {subject} that stopped naming you',
  'analyze_mention_context.how.open': 'Open the answers to {q}{on}',
  'analyze_mention_context.how.note': 'Note who is named in your place and which pages they cite',
  'analyze_mention_context.doneWhen': 'You know who answers to {q} name in your place.',

  'analyze_platform_gap.title.subject': 'See why {platform} stopped naming you on {subject}',
  'analyze_platform_gap.title': 'See where {platform} stopped naming you',
  'analyze_platform_gap.where.subject': '{platform}’s answers to {q}',
  'analyze_platform_gap.how.open.subject': 'Open {platform}’s answers to {q}',
  'analyze_platform_gap.how.open': 'Open {platform}’s answers',
  'analyze_platform_gap.how.compare': 'Compare them with another platform’s that still names you',
  'analyze_platform_gap.how.pages': 'Note the pages each one cites',
  'analyze_platform_gap.doneWhen': 'You know which pages {platform} cites instead of yours.',

  'identify_target_pages.title.page': 'Confirm {page} is the page winning {subject}',
  'identify_target_pages.title': 'Find your page that is winning {subject}',
  'identify_target_pages.how.open': 'Open the citations on the answers to {subject}',
  'identify_target_pages.how.find': 'Find which of your pages is cited, or closest to being cited',
  'identify_target_pages.doneWhen': 'You have the one page to build on for {q}.',

  'analyze_winning_pages.title': 'See what the pages AI cites for {subject} have in common',
  'analyze_winning_pages.how.open': 'Open the pages cited on the answers to {subject}',
  'analyze_winning_pages.how.note':
    'Note what they share: a direct answer, a list, a table, a date',
  'analyze_winning_pages.doneWhen': 'You have the two or three things the cited pages share.',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2). list: the first prompts quoted, and how many more;
  // topic: the topic quoted; path: a new page's suggested address; closest:
  // the closest page the site has, by its path (closestUrl: its address);
  // folder: the folder the site keeps such pages in.
  'prompts.more': {
    one: '{list} and {n} more',
    other: '{list} and {n} more',
  },
  'path.guides': 'guides',
  'path.compare': 'compare',
  'path.glossary': 'glossary',
  'path.help': 'help',
  'path.resources': 'resources',
  'newPage.where': 'New page · suggested address {path}',
  'newPage.why': 'None of your pages answers these prompts yet.',
  'newPage.why.closest':
    'None of your pages answers these prompts yet. The closest is {closest}: check it first.',
  'newPage.why.folder': 'Your site keeps pages like this under {folder}.',

  'analyze_topic_gap.title': 'See which prompts in {topic} leave you out',
  'analyze_topic_gap.where': 'This action’s Affected tab, under {topic}',
  'analyze_topic_gap.how.open': 'Read each prompt’s days seen on each platform',
  'analyze_topic_gap.how.cited': 'Note the sites cited in your place',
  'analyze_topic_gap.how.mark': 'Mark the prompts where you’re never seen',
  'analyze_topic_gap.doneWhen':
    'You know which prompts in {topic} leave you out, and who is cited instead.',

  'cluster_prompts.title': 'Group {subject} by the question they ask',
  'cluster_prompts.how.group': 'Put together the prompts one answer covers: {list}',
  'cluster_prompts.how.heading': 'Give each group one heading on the page',
  'cluster_prompts.doneWhen': {
    one: 'The prompt sits under a heading.',
    other: 'Each of the {n} prompts sits under one heading.',
  },

  'identify_new_content_need.title': 'Confirm no page of yours answers {subject}',
  'identify_new_content_need.how.closest':
    'Open {closestUrl}, the closest page you have, and check whether it answers {q}',
  'identify_new_content_need.how.search': 'Search your site for a page that answers {q}',
  'identify_new_content_need.how.instead': 'If one does, update it instead of writing a new page',
  'identify_new_content_need.doneWhen.path':
    'A new page at {path} is confirmed, or an existing page chosen instead.',
  'identify_new_content_need.doneWhen':
    'A new page is confirmed, or an existing page chosen instead.',

  'create_content_brief.title.newPage': 'Brief the new page {path} for {subject}',
  'create_content_brief.how.headings': 'Make each prompt a heading: {list}',
  'create_content_brief.how.structure.comparison':
    'Plan a table comparing the options these prompts ask about',
  'create_content_brief.how.structure.best_of':
    'Plan a ranked list, with a one-line reason for each pick',
  'create_content_brief.how.structure.guide': 'Plan the steps in order, one heading each',
  'create_content_brief.how.structure.definition':
    'Open with a two-sentence definition, then the details',
  'create_content_brief.how.structure.buying_guide':
    'Plan how to choose, criterion by criterion, with the products that fit each',

  'create_content_draft.how.answerEach':
    'Under each heading, answer its prompt in the first 40–60 words',
  'create_content_draft.how.proof.ecommerce':
    'Show the products that fit each prompt, with price and the feature that decides it',
  'create_content_draft.how.proof.b2b':
    'Say who each answer is for, what it costs and one customer example',
  'create_content_draft.how.proof.b2c':
    'Say what it costs, where it’s available and how to book or sign up',
  'create_content_draft.how.proof.app': 'Show each step in your app, with a screenshot',
  'create_content_draft.how.proof.none': 'Back each answer with a fact, a number or an example',
  'create_content_draft.doneWhen.newPage':
    'The draft for {path} answers {list}, each under its own heading.',
  'create_content_draft.doneWhen.list':
    'A draft answers {list}, each under its own heading, and is ready to publish.',

  'add_internal_links.newPage.title': 'Link {closest} to the new page {path}',
  'add_internal_links.newPage.how.open': 'Open {closestUrl}',
  'add_internal_links.newPage.how.link': 'Add a link to {path} on words that name {topic}',
  'add_internal_links.newPage.doneWhen': '{closest} links to {path}.',

  'publish_content.title.newPage': 'Publish {path}',
  'publish_content.how.track': {
    one: 'Keep its prompt tracked',
    other: 'Keep its {n} prompts tracked',
  },
  'publish_content.doneWhen.newPage': '{path} is live and answers {list}.',

  'optimize_content.how.answerEach':
    'Answer each of {list} under its own heading, in its first sentences',

  'validate_topic_sov.title': 'Check the prompts in {topic} again after the change',
  'validate_topic_sov.where': 'This action’s Affected tab, under {topic}',
  'validate_topic_sov.how.wait': 'Wait for two weeks of runs after the page is live',
  'validate_topic_sov.how.compare': 'Compare each prompt’s days seen on each platform with today',
  'validate_topic_sov.doneWhen':
    'You’re seen more often on the prompts in {topic} than when the action opened.',

  // The technical and Site Audit tasks (AC queue 1). pages: the first pages
  // by path, and how many more; first: the first page's path (firstUrl: its
  // address); checks: the failing checks, as Site Audit names them; bots:
  // the AI bots robots.txt blocks; firewall: those a firewall or CDN refused;
  // robots: the site's robots.txt; types: the structured data types found;
  // canonical: the address a canonical tag points to (to: where that
  // redirects); status: the HTTP status AI visitors get; redirect: the
  // working page to send them to; n: a count.
  // Pages listed by path before how many more (AC queue 1).
  'pages.more': {
    one: '{list} and {n} more',
    other: '{list} and {n} more',
  },
  'identify_target_pages.pages.title': 'Confirm the pages to work on: {pages}',
  'identify_target_pages.pages.how.open': 'Open {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'The oldest was last updated {n} day ago',
    other: 'The oldest was last updated {n} days ago',
  },
  'identify_target_pages.pages.how.drop': 'Leave out any that are gone or no longer matter',
  'identify_target_pages.pages.doneWhen': 'You have the list of pages to change.',

  'analyze_site_audit.title': 'Open the Site Audit results for {pages}',
  'analyze_site_audit.where': 'Site Audit, page by page',
  'analyze_site_audit.how.open': 'Open the latest audit of {first}, then each of the others',
  'analyze_site_audit.how.checks': 'Note where each of these fails: {checks}',
  'analyze_site_audit.how.list': 'Note each failing check and the page it fails on',
  'analyze_site_audit.doneWhen': 'You know what fails on each of {pages}.',

  'prioritize_targets.pages.title': 'Put {pages} in order, the most important first',
  'prioritize_targets.pages.how.visits': 'Start with the pages AI answers cite or send visits to',
  'prioritize_targets.pages.how.checks': 'Then the pages that fail the most checks',
  'prioritize_targets.pages.doneWhen': 'You have the order to work through {pages} in.',

  'fix_technical_issue.title': 'Fix the failing checks on {pages}',
  'fix_technical_issue.how.checks': 'Fix {checks}, starting on {first}',
  'fix_technical_issue.how.each': 'Open each page’s audit and fix what fails, starting on {first}',
  'fix_technical_issue.how.live': 'Publish the changes',
  'fix_technical_issue.doneWhen': 'The fixes are live on {pages}.',

  'fix_crawler_access.title.bots': 'Let {bots} crawl {pages}',
  'fix_crawler_access.title': 'Let AI crawlers reach {pages}',
  'fix_crawler_access.how.robots': 'In {robots}, remove the Disallow rules for {bots}',
  'fix_crawler_access.how.robotsAny': 'Check {robots} for rules that keep AI crawlers out',
  'fix_crawler_access.how.firewall': 'Ask whoever runs your firewall or CDN to let {firewall} in',
  'fix_crawler_access.how.check': 'Open {first} without logging in and check that it loads',
  'fix_crawler_access.doneWhen.bots': '{bots} can crawl {pages}.',
  'fix_crawler_access.doneWhen': 'AI crawlers can reach {pages}.',

  'fix_structured_data.title': 'Fix the structured data on {pages}',
  'fix_structured_data.how.types': 'Keep the {types} markup the pages have, and make it valid',
  'fix_structured_data.how.add':
    'Add JSON-LD that says what each page is, such as Organization, Product, Article or FAQPage',
  'fix_structured_data.how.checks': 'Fix what Site Audit flags: {checks}',
  'fix_structured_data.how.test': 'Test {first} in Google’s Rich Results Test',
  'fix_structured_data.doneWhen': 'Each of {pages} has valid structured data.',

  'fix_canonical.title': 'Fix the canonical tag on {pages}',
  'fix_canonical.how.missing': 'Add a canonical tag to {first} that points to {firstUrl}',
  'fix_canonical.how.invalid': 'The canonical tag on {first} is malformed: point it to {firstUrl}',
  'fix_canonical.how.other_host':
    'The canonical tag on {first} points to {canonical}, on another site: point it to {firstUrl}',
  'fix_canonical.how.redirect.to':
    'The canonical tag on {first} points to a redirect: point it to {to}, where it ends',
  'fix_canonical.how.redirect':
    'The canonical tag on {first} points to a redirect: point it to the page it ends on',
  'fix_canonical.how.noindex':
    'The canonical tag on {first} points to {canonical}, a noindex page: point it to {firstUrl}',
  'fix_canonical.how.not_found':
    'The canonical tag on {first} points to {canonical}, which doesn’t exist: point it to {firstUrl}',
  'fix_canonical.how.error_status':
    'The canonical tag on {first} points to {canonical}, which returns an error: point it to {firstUrl}',
  'fix_canonical.how.point': 'Point the canonical tag on {first} to {firstUrl}',
  'fix_canonical.how.others': 'Check the canonical tag on the other pages the same way',
  'fix_canonical.doneWhen':
    'Each of {pages} names itself, or the live page it belongs to, as canonical.',

  'fix_broken_target.title': 'Fix the cited pages that don’t load: {pages}',
  'fix_broken_target.how.status': 'AI visitors to {first} get a {status}',
  'fix_broken_target.how.redirect': 'Redirect {first} to {redirect}, the closest working page',
  'fix_broken_target.how.restore': 'Bring {first} back, or redirect it to the closest working page',
  'fix_broken_target.how.others': 'Do the same for the other pages',
  'fix_broken_target.doneWhen': 'Each of {pages} loads, or redirects to a working page.',

  'analyze_entity_signals.title': 'Check how {pages} describe your brand',
  'analyze_entity_signals.how.open': 'Open {first} and read what it says about your brand',
  'analyze_entity_signals.how.compare':
    'Compare its name, description and links with your About page',
  'analyze_entity_signals.how.note': 'Note what is missing or says something different',
  'analyze_entity_signals.doneWhen': 'You have a list of what to change on {pages}.',

  'analyze_internal_links.title': 'Count the links to {pages} from your other pages',
  'analyze_internal_links.how.count': {
    one: '{first} has {n} internal link',
    other: '{first} has {n} internal links',
  },
  'analyze_internal_links.how.find': 'Find related pages that don’t link to them yet',
  'analyze_internal_links.how.from':
    'Check whether your pages on the same subject link to {first}: {from}',
  'analyze_internal_links.doneWhen': 'You have the pages that should link to each of {pages}.',

  'validate_technical_fix.title': 'Run Site Audit on {pages} again',
  'validate_technical_fix.where': 'Site Audit',
  'validate_technical_fix.how.wait': 'Once the changes are live, audit each page again',
  'validate_technical_fix.how.checks': 'Check that these now pass: {checks}',
  'validate_technical_fix.doneWhen': 'What failed now passes on {pages}.',

  // The AI traffic tasks (AC queue 2). pages, first, firstUrl: as for the
  // technical tasks; now, before: the first page's AI visits in the last two
  // weeks and the two before; sources: the AI platforms sending them;
  // engaged, siteEngaged: the share of AI visits that engaged, on the page
  // and across the site (Google Analytics), as a percentage; keyRate,
  // siteKeyRate: key events per 100 AI visits, the same way; linkSource,
  // linkTarget: a suggested link's page and the page it links to; anchor:
  // its suggested link text, quoted; n: a count.
  'analyze_ai_traffic.title': 'Read the AI visits to {pages}',
  'analyze_ai_traffic.where': 'AI Referral Traffic',
  'analyze_ai_traffic.how.fell': 'AI visits to {first} fell from {before} to {now}',
  'analyze_ai_traffic.how.rose': 'AI visits to {first} rose from {before} to {now}',
  'analyze_ai_traffic.how.visits': {
    one: '{first} had {n} AI visit in the last two weeks',
    other: '{first} had {n} AI visits in the last two weeks',
  },
  'analyze_ai_traffic.how.sources': 'Most came from {sources}',
  'analyze_ai_traffic.how.others': 'Check whether the other pages moved the same way',
  'analyze_ai_traffic.doneWhen': 'You know how AI visits to {pages} changed, and from where.',

  'analyze_ga4_outcomes.title': 'See what AI visitors do on {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{engaged}% of AI visits to {first} engaged, against {siteEngaged}% across the site',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} had {n} key event from AI visits: {keyRate} per 100 visits, against {siteKeyRate} across the site',
    other:
      '{first} had {n} key events from AI visits: {keyRate} per 100 visits, against {siteKeyRate} across the site',
  },
  'analyze_ga4_outcomes.how.path': 'Note where AI visitors leave, and what they click first',
  'analyze_ga4_outcomes.doneWhen': 'You know where AI visitors to {pages} stop.',

  'improve_cta_path.title': 'Give AI visitors on {pages} a clear next step',
  'improve_cta_path.how.top':
    'Near the top of {first}, link to the next step a visitor takes, such as a product, pricing or a sign-up',
  'improve_cta_path.how.rate':
    'Aim for the site’s {siteKeyRate} key events per 100 visits: {first} has {keyRate}',
  'improve_cta_path.how.others': 'Do the same on the other pages',
  'improve_cta_path.doneWhen': 'Each of {pages} shows AI visitors where to go next.',

  'validate_ai_traffic.title': 'Check the AI visits to {pages} again',
  'validate_ai_traffic.where': 'AI Referral Traffic',
  'validate_ai_traffic.how.compare': {
    one: 'Compare with the {n} AI visit {first} has now',
    other: 'Compare with the {n} AI visits {first} has now',
  },
  'validate_ai_traffic.how.wait': 'Give it two weeks after the changes go live',
  'validate_ai_traffic.doneWhen': 'AI visits to {pages} are up on now.',

  'validate_ga4.title': 'Check the key events from AI visits to {pages} again',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Compare with the {n} key event {first} has now',
    other: 'Compare with the {n} key events {first} has now',
  },
  'validate_ga4.how.wait': 'Give it two weeks after the changes go live',
  'validate_ga4.doneWhen': 'Key events from AI visits to {pages} are up on now.',

  'review_link_plan.title': 'Review the suggested links, starting on {linkSource}',
  'review_link_plan.how.pair': 'On {linkSource}, add a link to {linkTarget}',
  'review_link_plan.how.anchor': 'Use link text such as {anchor}',
  'review_link_plan.how.reason.sells': '{linkTarget} is where your sales happen',
  'review_link_plan.how.reason.converts':
    '{linkTarget} turns visits into key events better than most of your pages',
  'review_link_plan.how.reason.sales_page': '{linkTarget} is a page that sells, such as pricing',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} is new, and AI doesn’t send visits to it yet',
  'review_link_plan.how.others': {
    one: 'Check the other suggested link the same way, and drop it if it doesn’t fit',
    other: 'Check the other {n} suggested links the same way, and drop any that don’t fit',
  },
  'review_link_plan.doneWhen': 'You have kept the suggested links that fit, and dropped the rest.',

  // The competitor tasks (AC queue 3). The shared lines (rival.*): figures
  // from the competitor's signal (them/you: its figure and the brand's;
  // before/now: its own two weeks), its lead prompt (leadQ, quoted; leadOn,
  // " on ChatGPT" or ""; them/you: where each is named, 1 first), the sources
  // cited in the answers it wins, and its pages' events (day, as "3 Dec").
  'rival.figure.mentions': {
    one: '{competitor} has {them} mention in AI answers, you have {you}',
    other: '{competitor} has {them} mentions in AI answers, you have {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} is cited in {them} answer, you in {you}',
    other: '{competitor} is cited in {them} answers, you in {you}',
  },
  'rival.figure.rose': {
    one: '{competitor}’s mentions rose from {before} to {now}',
    other: '{competitor}’s mentions rose from {before} to {now}',
  },
  'rival.figure.surge': '{competitor}’s visibility score rose from {before} to {now} in a week',
  'rival.figure.crossed': '{competitor}’s visibility score is {them}, above your {you}',
  'rival.lead':
    'In the answers to {leadQ}{leadOn}, {competitor} is named at position {them} on average, you at {you}',
  'rival.lead.absent':
    'In the answers to {leadQ}{leadOn}, {competitor} is named at position {them} on average, and you aren’t named',
  'rival.sources': {
    one: '{sources} is cited most in the answers that name {competitor} and not you',
    other: '{sources} are cited most in the answers that name {competitor} and not you',
  },
  'rival.cited': '{competitor}’s page {rivalPage} was first cited in your answers on {day}',
  'rival.changed': '{competitor} changed {rivalPage} on {day}',
  'rival.changed.checks': '{competitor} changed {rivalPage} on {day}, adding {checks}',

  'analyze_competitor_visibility.title.rival': 'See where {competitor} is named ahead of you',
  'analyze_competitor_visibility.where': 'Competitors',
  'analyze_competitor_visibility.how.prompts':
    'Open the prompts where {competitor} is named and you aren’t',
  'analyze_competitor_visibility.doneWhen.rival':
    'You can list the prompts where {competitor} is named and you aren’t.',

  'analyze_competitor_content.title.rival': 'Read the pages AI cites for {competitor}',
  'analyze_competitor_content.title.rivalPageOnly': 'Read {competitor}’s cited page {rivalPage}',
  'analyze_competitor_content.where': 'Competitors',
  'analyze_competitor_content.how.openRival': 'Open the pages AI cites for {competitor}',

  'validate_competitive_gap.title.rival': 'Check the gap with {competitor} again',
  'validate_competitive_gap.where': 'Competitors',
  'validate_competitive_gap.how.wait': 'Wait two weeks after your changes are live',
  'validate_competitive_gap.how.compare': 'Compare with when the action opened: {figure}',
  'validate_competitive_gap.doneWhen.rival': 'You are named at least as often as {competitor}.',

  'prioritize_targets.rival.title': 'Start with {leadQ}, where {competitor} leads most',
  'prioritize_targets.rival.where': 'Competitors',
  'prioritize_targets.rival.how.others': {
    one: 'Then the other prompt where it leads',
    other: 'Then the {n} other prompts where it leads, the widest lead first',
  },
  'prioritize_targets.rival.doneWhen': 'You have the prompts to work on, in order.',

  'analyze_competitor_citations.title': 'See which sources cite {competitor} and not you',
  'analyze_competitor_citations.where': 'Citations',
  'analyze_competitor_citations.how.open':
    'Open the answers to {q}{on} that name {competitor} and not you',
  'analyze_competitor_citations.how.openRival':
    'Open the answers that name {competitor} and not you',
  'analyze_competitor_citations.how.note':
    'Note whose pages they cite: a publication, a review site, a forum or {competitor}’s own',
  'analyze_competitor_citations.doneWhen': 'You know which sources cite {competitor} and not you.',

  'identify_citation_gaps.title.sources': 'Find what {sources} say about {competitor} and not you',
  'identify_citation_gaps.title': 'Find the sources that cite {competitor} and never you',
  'identify_citation_gaps.where': 'Citations',
  'identify_citation_gaps.how.each': 'On each, find the pages that name {competitor}',
  'identify_citation_gaps.how.missing':
    'Note what they say about {competitor} that they don’t say about you',
  'identify_citation_gaps.doneWhen':
    'You have, for each source, the page that names {competitor} and what it says.',

  'identify_target_sources.title': 'Pick the sources to win first, starting with {source}',
  'identify_target_sources.how.first': {
    one: '{source} is cited in {n} of the {read} answers that name {competitor} and not you',
    other: '{source} is cited in {n} of the {read} answers that name {competitor} and not you',
  },
  'identify_target_sources.how.firstAny':
    '{source} is cited most in the answers that name {competitor} and not you',
  'identify_target_sources.how.others': 'Then {others}',
  'identify_target_sources.how.kind':
    'Note what kind of site each is: a publication, a review site, a forum or a reference',
  'identify_target_sources.doneWhen': 'You have the sources to work on, in order.',

  'strengthen_reference_asset.title.page': 'Make {page} the page sources can cite on {q}',
  'strengthen_reference_asset.title': 'Make one page sources can cite on {q}',
  'strengthen_reference_asset.how.sources':
    'Add the facts and comparisons {sources} cite {competitor} for',
  'strengthen_reference_asset.how.facts': 'Add facts, figures and comparisons others can quote',
  'strengthen_reference_asset.how.public':
    'Keep it public, current and easy to quote, then publish it',
  'strengthen_reference_asset.doneWhen.page': '{page} has facts a source can quote on {q}.',
  'strengthen_reference_asset.doneWhen': 'One page of yours has facts a source can quote on {q}.',

  // The third-party source tasks (AC queue 4). The shared lines (source.*):
  // site, the site cited (a domain); n, the AI answers to your prompts that
  // cite it; withBrand, those naming you; rivalOnly, those naming a
  // competitor and not you; read, the latest answers citing it that were
  // read; sitePages, its cited pages (domain and path). Requests go through
  // the site's own pages: no step names a person or an address.
  'source.figure.absent': {
    one: '{site} is cited in {n} AI answer to your prompts, and it doesn’t name you',
    other: '{site} is cited in {n} AI answers to your prompts, and none of them names you',
  },
  'source.figure.rival': {
    one: '{site} is cited in {n} AI answer to your prompts: it names a competitor, not you',
    other:
      '{site} is cited in {n} AI answers to your prompts: none names you, and a competitor is named in {rivalOnly}',
  },
  'source.figure.rare': {
    one: '{site} is cited in {n} AI answer to your prompts, and you are named in {withBrand}',
    other:
      '{site} is cited in {n} AI answers to your prompts, and you are named in {withBrand} of them',
  },
  'source.rival': {
    one: '{competitor} is named in {n} of the {read} latest answers citing {site}',
    other: '{competitor} is named in {n} of the {read} latest answers citing {site}',
  },
  'source.pages': {
    one: 'The page AI cites there: {sitePages}',
    other: 'The pages AI cites there most: {sitePages}',
  },

  'analyze_third_party_sources.title': 'See how AI answers use {site}',
  'analyze_third_party_sources.how.prompts': 'Read the answers to {list} that cite it',
  'analyze_third_party_sources.how.read':
    'Read the answers that cite it, and what they quote from it',
  'analyze_third_party_sources.how.others': {
    one: 'Then do the same for the other site',
    other: 'Then do the same for the other {n} sites',
  },
  'analyze_third_party_sources.doneWhen':
    'You know which pages on {site} AI cites, and what they say.',

  'identify_inclusion_path.title': 'Find a legitimate way onto {site}',
  'identify_inclusion_path.how.role.publication':
    'Look for its own ways in: a contributor or guest post page, a call for expert comment, or a correction form',
  'identify_inclusion_path.how.role.community':
    'Find the threads the cited answers come from, and where a brand may answer as itself',
  'identify_inclusion_path.how.role.social':
    'Find the posts and creators AI cites there, and what you could post on the same topics',
  'identify_inclusion_path.how.role.review':
    'Check whether you have a listing on {site}: claim or create it, and ask customers for reviews the way the site allows',
  'identify_inclusion_path.how.role.reference':
    'Read how it decides what to include: you can’t add yourself, but independent sources about you help',
  'identify_inclusion_path.how.role.any':
    'Look for how a brand gets onto it: a listing, a contributor page or a page comparing options',
  'identify_inclusion_path.how.rules':
    'Read its rules on brands and self-promotion before you start',
  'identify_inclusion_path.doneWhen':
    'You know how a brand like yours gets onto {site}, and its rules.',

  'prepare_contribution.title': 'Prepare what you would add to {site}',
  'prepare_contribution.how.role.publication':
    'Draft an expert comment or a pitch, with facts only you have',
  'prepare_contribution.how.role.community':
    'Draft a helpful answer to the top thread, saying who you are',
  'prepare_contribution.how.role.social':
    'Draft a post that helps first and names your brand plainly',
  'prepare_contribution.how.role.review':
    'Prepare your listing: what you do, who it’s for, prices and screenshots',
  'prepare_contribution.how.role.reference':
    'Gather the independent articles and reviews that cover your brand',
  'prepare_contribution.how.role.any':
    'Draft what you would add, useful to its readers before it mentions you',
  'prepare_contribution.how.prompt': 'Make it answer {q}',
  'prepare_contribution.how.page': 'Back it with your page {page}',
  'prepare_contribution.doneWhen': 'You have a draft ready for {site}.',

  'prepare_outreach.title': 'Prepare your request to {site}',
  'prepare_outreach.how.what': 'Say what you would add, and how it helps its readers',
  'prepare_outreach.how.page': 'Name the page it would fit: {sitePage}',
  'prepare_outreach.how.channel':
    'Plan to send it through the site’s own submission or contact page',
  'prepare_outreach.doneWhen': 'Your request to {site} is ready to send.',

  'execute_outreach.title': 'Send your request to {site}',
  'execute_outreach.how.channel': 'Send it through the site’s own submission or contact page',
  'execute_outreach.how.note': 'Note the date and what you sent',
  'execute_outreach.doneWhen': 'Your request to {site} is sent.',

  'track_third_party_status.title': 'Follow up on your request to {site}',
  'track_third_party_status.how.wait': 'Check back after two weeks',
  'track_third_party_status.how.note': 'Note whether you were added, turned down or asked for more',
  'track_third_party_status.doneWhen': 'You know where your request to {site} stands.',

  'validate_third_party_presence.title': 'Check that answers citing {site} now name you',
  'validate_third_party_presence.where': 'Citations',
  'validate_third_party_presence.how.wait': 'Wait two weeks after you are on {site}',
  'validate_third_party_presence.how.compare': 'Compare with when the action opened: {figure}',
  'validate_third_party_presence.doneWhen': 'At least one AI answer citing {site} names you.',

  'validate_third_party_citation.title': 'Check that more answers citing {site} name you',
  'validate_third_party_citation.where': 'Citations',
  'validate_third_party_citation.how.wait': 'Wait two weeks after your changes on {site}',
  'validate_third_party_citation.how.compare': 'Compare with when the action opened: {figure}',
  'validate_third_party_citation.doneWhen': 'More AI answers citing {site} name you.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'More than {n} AI answer citing {site} names you.',
    other: 'More than {n} AI answers citing {site} name you.',
  },

  'identify_target_sources.site.title': 'Pick the site to start with: {site}',
  'analyze_competitor_content.site.title': 'See what {site} says about {competitor}',
  'analyze_competitor_content.site.how.openPage':
    'Open {sitePage} and find where it names {competitor}',
  'analyze_competitor_content.site.how.open': 'On {site}, find the pages that name {competitor}',
  'analyze_competitor_content.site.how.list':
    'List what they say about {competitor}: facts, comparisons, prices, reviews',
  'analyze_competitor_content.site.how.keep': 'Keep the three points you could match there',
  'analyze_competitor_content.site.doneWhen':
    'You have three points {site} gives {competitor} that it doesn’t give you.',
  'identify_citation_gaps.site.title': 'Find the pages on {site} that leave you out',
  'identify_citation_gaps.site.how.each':
    'On each, note which brands it names and what it says about them',
  'identify_citation_gaps.site.doneWhen':
    'You know which pages on {site} AI cites without naming you, and who they name instead.',
  'strengthen_reference_asset.how.site': 'Add facts, figures and comparisons {site} could quote',

  // The search tasks (AC queue 5). The shared lines (search.*): query, the
  // first search, quoted; queries, the others ("“b”, “c” and 4 more",
  // queries.more);
  // impressions and clicks, its Google Search figures for the last week
  // (n: clicks); position, its average position; ctr and expected, the share
  // of searchers who click it and who usually do at that position, in
  // percent; before and now, last week's and this week's clicks; prompt, the
  // tracked prompt it matches. A fan-out is a search AI ran while answering:
  // n, the prompts whose answers ran it; competitor, read, the competitor
  // named in n of the read latest answers that ran it.
  'search.figure.gsc': {
    one: '{query} had {impressions} impressions and {clicks} click in Google in the last week',
    other: '{query} had {impressions} impressions and {clicks} clicks in Google in the last week',
  },
  'search.position': 'Your result ranks {position} on average',
  'search.ctr':
    '{ctr}% of searchers click your result, where about {expected}% usually do at that position',
  'search.decline': {
    one: 'Clicks fell from {before} to {now} against the week before',
    other: 'Clicks fell from {before} to {now} against the week before',
  },
  'search.prompt': 'It matches your prompt {prompt}',
  'search.figure.fanout': {
    one: 'AI searched {query} while answering {n} of your prompts, and none of those answers names you',
    other:
      'AI searched {query} while answering {n} of your prompts, and none of those answers names you',
  },
  'search.rival': {
    one: '{competitor} is named in {n} of the {read} latest answers that searched {query}',
    other: '{competitor} is named in {n} of the {read} latest answers that searched {query}',
  },
  'search.others': 'Then {queries}',
  'queries.more': { one: '{list} and {n} more', other: '{list} and {n} more' },
  'search.others.count': {
    one: 'Then the other search',
    other: 'Then the other {n} searches',
  },

  'analyze_gsc_demand.title': 'See how people search for {query} in Google',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'You know how often people search {query}, how often they click you, and which prompt tracks it.',

  'analyze_gsc_ctr.title': 'Find why few searchers click your result for {query}',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Search {query} in Google and read your result’s title and description',
  'analyze_gsc_ctr.how.compare':
    'Compare them with the results above yours: what do they promise that yours doesn’t?',
  'analyze_gsc_ctr.doneWhen': 'You know what to change in your title and description for {query}.',

  'map_queries_to_prompts.title': 'Match each search to the prompt that tracks it',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} matches your prompt {prompt}',
  'map_queries_to_prompts.how.none': '{query} has no prompt yet: add one that asks it',
  'map_queries_to_prompts.how.rest': {
    one: 'Check the other search the same way',
    other: 'Check the other {n} searches the same way',
  },
  'map_queries_to_prompts.doneWhen': 'Each search has a prompt that tracks it in AI answers.',

  'validate_gsc.title': 'Check the Google clicks on {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Wait two weeks after your changes are live',
  'validate_gsc.how.compare': 'Compare with when the action opened: {figure}',
  'validate_gsc.doneWhen': 'Clicks on {query} hold or grow.',
  'validate_gsc.doneWhen.back': {
    one: 'Clicks on {query} are back to {clicksBefore} a week.',
    other: 'Clicks on {query} are back to {clicksBefore} a week.',
  },
  'validate_gsc.doneWhen.ctr': 'More than {ctr}% of searchers click your result for {query}.',

  'analyze_fanout_gap.title': 'See what AI finds when it searches {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'It ran the search while answering {list}',
  'analyze_fanout_gap.how.pages':
    'Open those answers and note the pages the search found, and whether one is yours',
  'analyze_fanout_gap.doneWhen':
    'You know which pages AI finds for {query}, and whether one is yours.',

  'prioritize_targets.search.title': 'Start with the search {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'You have the searches to work on, in order.',

  // The country, platform and paid overlap tasks (AC queue 6). The shared
  // lines: place.* say how often AI names you, in percent: now, in the
  // region or on the platform; before, in the best region or on the best
  // platform, or the week before; region, best, platform, by name. paid.*:
  // before and now, the Google Ads spend in the 30 days before and the last
  // 30, in its currency; n, the ads' clicks; terms, their search terms.
  'place.country': 'You’re named in {now}% of AI answers in {region}, against {before}% in {best}',
  'place.platformGap':
    '{platform} names or cites you on {now}% of your prompts, against {before}% on {best}',
  'place.platformFall':
    '{platform} named you in {before}% of its answers the week before, and in {now}% this week',
  'paid.figure':
    'Your Google Ads spend on its search terms rose from {before} to {now} in the last 30 days',
  'paid.clicks': {
    one: 'Those ads got {n} click',
    other: 'Those ads got {n} clicks',
  },
  'paid.terms': 'The search terms: {terms}',

  'analyze_country_gap.title': 'See why AI names you less in {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Start with the prompts AI answers in {region} without naming you: {list}',
  'analyze_country_gap.how.compare':
    'Compare their answers in {region} and {bestRegion}: note the sources and brands each one cites',
  'analyze_country_gap.how.cited': 'Note the sources and brands the answers in {region} cite',
  'analyze_country_gap.how.local':
    'Check that your pages speak to {region}: local prices, delivery, languages and examples',
  'analyze_country_gap.doneWhen':
    'You know what the answers in {region} cite that your pages don’t cover.',

  'validate_country_visibility.title': 'Check that AI names you more in {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'Wait two weeks after your changes are live',
  'validate_country_visibility.how.compare': 'Compare with when the action opened: {figure}',
  'validate_country_visibility.doneWhen':
    'AI answers in {region} name you more often than when the action opened.',
  'validate_country_visibility.doneWhen.more':
    'You’re named in more than {rateNow}% of AI answers in {region}.',

  'validate_platform_visibility.how.compare': 'Compare with when the action opened: {figure}',

  'review_paid_overlap.title': 'Review your Google Ads spend on {paidPrompt}',
  'review_paid_overlap.where': 'Ads',
  'review_paid_overlap.how.check':
    'AI answers already name you near the top for it: check whether the ads bring sales those answers don’t',
  'review_paid_overlap.how.decide':
    'Lower the bids or pause the terms for two weeks, and watch your sales',
  'review_paid_overlap.doneWhen':
    'You’ve decided to keep, lower or pause the spend on {paidPrompt}.',
  'check_product_prices.title': 'Check the price of {products}',
  'check_product_prices.where': 'Your store and product feed',
  'check_product_prices.how.product': '{product}: AI shows {shown}, your catalog says {price}',
  'check_product_prices.how.page':
    'Open the product page and check that the price shown and the one in its structured data are your catalog’s',
  'check_product_prices.how.feed':
    'Check the same price in your product feed or merchant account, and have it read again if it is old',
  'check_product_prices.doneWhen':
    'The product page, its structured data and your feed give the same price for {products}.',
  'link_in_stock_products.title': 'Link {products} to products in stock',
  'link_in_stock_products.where': 'The sold-out products’ pages',
  'link_in_stock_products.how.product':
    '{product} (AI answers in 7 days: {n}): add a link to a similar product you have in stock',
  'link_in_stock_products.how.link': '{product} (AI answers in 7 days: {n}): add links to {links}',
  'link_in_stock_products.how.back':
    'If a product is coming back, say when on its page, and update your feed as soon as it is in stock',
  'link_in_stock_products.doneWhen':
    'The page of {products} links to a product in stock, or the product is back in stock.',
};
