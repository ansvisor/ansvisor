/** Concrete tasks' words in Dutch (en.js has the keys). */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' en ',
  'subject.more': {
    one: '{q} en {n} gerelateerde prompt',
    other: '{q} en {n} gerelateerde prompts',
  },
  'engines.any': 'AI-engines',
  on: ' op {platforms}',
  answers: 'AI-antwoorden op {q}{on}',

  'analyze_competitor_visibility.title':
    'Bekijk waar {competitor} vóór u wordt genoemd bij {subject}',
  'analyze_competitor_visibility.how.open': 'Open de AI-antwoorden op {q}{on}',
  'analyze_competitor_visibility.how.mark': 'Markeer elk antwoord dat {competitor} noemt en u niet',
  'analyze_competitor_visibility.how.pages':
    'Noteer de pagina’s die naast {competitor} worden geciteerd',
  'analyze_competitor_visibility.doneWhen':
    'U kunt de antwoorden op {q} opsommen die {competitor} noemen en u niet.',

  'analyze_ai_responses.title': 'Lees hoe {engines} antwoorden op {subject}',
  'analyze_ai_responses.how.open': 'Open elk antwoord op {q}{on}',
  'analyze_ai_responses.how.brands': 'Noteer de merken die elk antwoord noemt, op volgorde',
  'analyze_ai_responses.how.pages': 'Noteer de pagina’s die elk antwoord citeert',
  'analyze_ai_responses.doneWhen':
    'U weet wie elk antwoord op {q} noemt en welke pagina’s het citeert.',

  'analyze_competitor_content.title.rivalPage':
    'Vergelijk de geciteerde pagina {rivalPage} van {competitor} met de uwe voor {q}',
  'analyze_competitor_content.title':
    'Vergelijk wat {competitor} publiceert over {q} met uw pagina',
  'analyze_competitor_content.how.openRivalPage': 'Open {url}',
  'analyze_competitor_content.how.openCited':
    'Open de pagina’s die AI citeert voor {competitor} bij {q}',
  'analyze_competitor_content.how.list':
    'Noteer wat die pagina beantwoordt en de uwe niet: feiten, vergelijkingen, prijzen, FAQ’s',
  'analyze_competitor_content.how.keep':
    'Houd de drie punten over die het waard zijn om aan uw eigen pagina toe te voegen',
  'analyze_competitor_content.doneWhen':
    'U hebt drie punten die {competitor} behandelt en uw pagina niet.',

  'analyze_citations.title': 'Maak een lijst van de pagina’s die AI citeert voor {subject}{cited}',
  'analyze_citations.how.open': 'Open de bronnen bij de antwoorden op {subject}',
  'analyze_citations.how.whose':
    'Noteer welke geciteerde pagina’s van u zijn, van een concurrent of van een derde partij',
  'analyze_citations.how.top': 'Noteer wat de meest geciteerde pagina behandelt',
  'analyze_citations.doneWhen':
    'U weet welke pagina’s worden geciteerd, van wie ze zijn en of de uwe erbij zit.',

  'identify_content_gaps.title.page': 'Zoek uit wat {page} mist om {subject} te beantwoorden',
  'identify_content_gaps.title': 'Zoek uit wat uw site mist om {subject} te beantwoorden',
  'identify_content_gaps.how.ask':
    'Stel {q} zoals een koper dat zou doen en noteer de vragen die erin zitten',
  'identify_content_gaps.how.check.page': 'Controleer welke daarvan {page} beantwoordt',
  'identify_content_gaps.how.check': 'Controleer welke uw pagina’s beantwoorden',
  'identify_content_gaps.how.list': 'Noteer de vragen die nog geen pagina op uw site beantwoordt',
  'identify_content_gaps.doneWhen':
    'U hebt een korte lijst van de vragen in {q} die uw site niet beantwoordt.',
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Zoek de vragen die op {pages} onbeantwoord blijven',
  'identify_content_gaps.pages.how.checks':
    'Lees in de resultaten van de Site-audit voor {first} wat deze controles vonden: {checks}',
  'identify_content_gaps.pages.how.audit':
    'Lees in de resultaten van de Site-audit voor {first} wat de inhoudscontroles vonden',
  'identify_content_gaps.pages.how.list':
    'Noteer de vragen die elke pagina zou moeten beantwoorden en niet beantwoordt, en doe daarna hetzelfde voor de andere',
  'identify_content_gaps.pages.doneWhen':
    'U hebt de vragen die op elk van de pagina’s {pages} beantwoord moeten worden.',

  'optimize_content.pageOnly.title': 'Werk {page} bij zodat AI de pagina kan citeren',
  'optimize_content.pageOnly.how.open': 'Open {url}',
  'optimize_content.pageOnly.how.answer':
    'Zet bovenaan een direct antwoord van twee zinnen op de hoofdvraag van de pagina',
  'optimize_content.pageOnly.how.faq':
    'Voeg een korte FAQ toe met de vragen die kopers erover stellen',
  'optimize_content.pageOnly.how.publish': 'Publiceer de wijziging',
  'optimize_content.pageOnly.doneWhen':
    '{page} opent met een direct antwoord en de FAQ staat live.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'Werk {pages} bij zodat AI ze kan citeren',
  'optimize_content.pages.how.first':
    'Open {first} en beantwoord in de eerste twee zinnen de vraag waar de pagina over gaat',
  'optimize_content.pages.how.others':
    'Doe hetzelfde op de andere pagina’s en publiceer daarna de wijzigingen',
  'optimize_content.pages.doneWhen':
    'Elk van de pagina’s {pages} opent met een direct antwoord en heeft een FAQ.',
  'optimize_content.title.page': 'Werk {page} bij om {subject} te beantwoorden',
  'optimize_content.title': 'Werk de pagina bij die {subject} moet beantwoorden',
  'optimize_content.how.answer':
    'Voeg in de eerste alinea van de pagina een direct antwoord op {q} toe',
  'optimize_content.how.faq':
    'Voeg de feiten die geciteerde pagina’s geven en de uwe mist toe als korte FAQ',
  'optimize_content.how.compare': 'Zeg duidelijk hoe u zich verhoudt tot {competitor}',
  'optimize_content.how.publish': 'Publiceer de wijziging',
  'optimize_content.doneWhen.page':
    '{page} beantwoordt {q} in de eerste alinea en de wijziging staat live.',
  'optimize_content.doneWhen':
    'De pagina beantwoordt {q} in de eerste alinea en de wijziging staat live.',

  'refresh_content.title.subject': 'Vernieuw {page} voor {subject}',
  'refresh_content.title': 'Vernieuw {page}',
  'refresh_content.how.open': 'Open {url}',
  'refresh_content.how.facts': 'Werk verouderde feiten, prijzen en datums bij',
  'refresh_content.how.answer': 'Voeg een direct antwoord op {q} toe',
  'refresh_content.how.changes': 'Voeg toe wat er is veranderd sinds de pagina is geschreven',
  'refresh_content.how.publish': 'Publiceer met een nieuwe “bijgewerkt”-datum',
  'refresh_content.doneWhen':
    '{page} toont de feiten van dit jaar en een nieuwe “bijgewerkt”-datum.',

  'create_content_brief.title.work': 'Stel de briefing op voor {work}',
  'create_content_brief.title':
    'Stel de briefing op voor een nieuwe pagina die {subject} beantwoordt',
  'create_content_brief.how.prompt': 'Noem eerst de prompt die de pagina beantwoordt: {q}',
  'create_content_brief.how.questions':
    'Noteer de vragen die de pagina moet beantwoorden, uit de AI-antwoorden en de pagina’s die ze citeren',
  'create_content_brief.how.competitor':
    'Noteer wat de pagina’s van {competitor} behandelen, om het beter te doen',
  'create_content_brief.how.beat': 'Noteer de pagina’s die de pagina moet verslaan',
  'create_content_brief.doneWhen':
    'De briefing noemt de prompt, de te beantwoorden vragen en de pagina’s om te verslaan.',

  'create_content_draft.title.work': 'Schrijf het concept voor {work}',
  'create_content_draft.title':
    'Schrijf het concept voor een nieuwe pagina die {subject} beantwoordt',
  'create_content_draft.how.brief': 'Schrijf op basis van de briefing',
  'create_content_draft.how.answer': 'Beantwoord {q} in de eerste alinea',
  'create_content_draft.how.faq': 'Voeg een korte FAQ toe voor de gerelateerde vragen',
  'create_content_draft.doneWhen':
    'Een concept beantwoordt {q} in de eerste alinea en is klaar om te publiceren.',

  'strengthen_entity_content.title': 'Laat uw pagina’s zeggen wat u biedt voor {subject}',
  'strengthen_entity_content.where': 'Uw Over ons- en productpagina’s',
  'strengthen_entity_content.how.check':
    'Controleer hoe uw Over ons- en productpagina’s beschrijven wat u biedt voor {q}',
  'strengthen_entity_content.how.same':
    'Gebruik op elke pagina dezelfde merknaam, categorie en claims',
  'strengthen_entity_content.how.facts':
    'Voeg de feiten toe die AI-antwoorden over anderen herhalen en over u weglaten',
  'strengthen_entity_content.doneWhen':
    'Uw Over ons- en productpagina’s noemen in dezelfde woorden wat u biedt voor {q}.',

  'add_internal_links.title': 'Link naar {page} vanaf gerelateerde pagina’s',
  'add_internal_links.how.find.subject': 'Zoek twee of drie van uw pagina’s over {subject}',
  'add_internal_links.how.find': 'Zoek twee of drie van uw pagina’s over hetzelfde onderwerp',
  'add_internal_links.how.link':
    'Voeg op elke pagina een link naar {page} toe, met woorden die zeggen wat die beantwoordt',
  'add_internal_links.doneWhen': 'Minstens twee gerelateerde pagina’s linken naar {page}.',
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Begin met uw pagina’s over hetzelfde onderwerp: {from}',
  'add_internal_links.pages.title': 'Link naar {pages} vanaf gerelateerde pagina’s',
  'add_internal_links.pages.how.find':
    'Zoek twee of drie van uw pagina’s over hetzelfde onderwerp als {first}',
  'add_internal_links.pages.how.each': 'Doe hetzelfde voor elk van de andere pagina’s',
  'add_internal_links.pages.doneWhen':
    'Minstens twee gerelateerde pagina’s linken naar elk van de pagina’s {pages}.',

  'publish_content.title.page': 'Publiceer de update van {page}',
  'publish_content.title.work': 'Publiceer {work}',
  'publish_content.title': 'Publiceer de pagina die {subject} beantwoordt',
  'publish_content.how.publish': 'Publiceer de wijziging',
  'publish_content.how.check': 'Open de live pagina en controleer of de nieuwe tekst erop staat',
  'publish_content.doneWhen.page': '{page} toont de nieuwe tekst live.',
  'publish_content.doneWhen': 'De nieuwe pagina staat live.',

  'validate_ai_visibility.title': 'Controleer of {engines} u noemen bij {subject}',
  'validate_ai_visibility.how.open': 'Open na de volgende runs de antwoorden op {q}',
  'validate_ai_visibility.how.note': 'Noteer op welke platforms u nu wordt genoemd',
  'validate_ai_visibility.doneWhen':
    'Meer antwoorden op {q} noemen u dan toen de actie werd geopend.',

  'validate_competitive_gap.title': 'Controleer de achterstand op {competitor} bij {subject}',
  'validate_competitive_gap.how.open': 'Open na de volgende runs de antwoorden op {q}',
  'validate_competitive_gap.how.count':
    'Tel de antwoorden die {competitor} noemen en de antwoorden die u noemen',
  'validate_competitive_gap.doneWhen':
    'U wordt in evenveel antwoorden op {q} genoemd als {competitor}.',

  'validate_platform_visibility.title.subject': 'Controleer of {platform} u noemt bij {subject}',
  'validate_platform_visibility.title': 'Controleer of {platform} u weer noemt',
  'validate_platform_visibility.where.subject': 'Antwoorden van {platform} op {q}',
  'validate_platform_visibility.how.open': 'Open na de volgende runs de antwoorden van {platform}',
  'validate_platform_visibility.how.note': 'Noteer of u wordt genoemd',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} noemt u bij {q} even vaak als vóór de daling.',
  'validate_platform_visibility.doneWhen': '{platform} noemt u even vaak als vóór de daling.',

  'validate_citations.title': 'Controleer of AI {page} citeert voor {subject}',
  'validate_citations.how.open':
    'Open na de volgende runs de bronnen bij de antwoorden op {subject}',
  'validate_citations.how.look': 'Zoek naar {page}',
  'validate_citations.doneWhen': 'Minstens één antwoord op {q} citeert {page}.',

  'validate_mentions.title': 'Controleer of antwoorden op {subject} u weer noemen',
  'validate_mentions.how.open': 'Open na de volgende runs de antwoorden op {q}',
  'validate_mentions.how.note': 'Noteer of u wordt genoemd',
  'validate_mentions.doneWhen': 'Antwoorden op {q} noemen u weer.',

  'measure_action_outcome.title': 'Meet het resultaat voor {subject}',
  'measure_action_outcome.how.wait': 'Wacht twee weken aan runs na de wijziging af',
  'measure_action_outcome.how.compare':
    'Vergelijk uw zichtbaarheid op deze prompts met die bij het openen van de actie',
  'measure_action_outcome.doneWhen':
    'Uw zichtbaarheid op deze prompts is hoger dan toen de actie werd geopend.',

  'analyze_prompt_gap.title': 'Bekijk waarom u ontbreekt in antwoorden op {subject}',
  'analyze_prompt_gap.how.open': 'Open de antwoorden op {q}{on}',
  'analyze_prompt_gap.how.note': 'Noteer de merken en pagina’s die in uw plaats worden genoemd',
  'analyze_prompt_gap.doneWhen':
    'U weet wie antwoorden op {q} in uw plaats noemen en welke pagina’s ze citeren.',

  'map_prompts_to_content.title': 'Kies de pagina die {subject} moet beantwoorden',
  'map_prompts_to_content.how.search': 'Zoek op uw site naar pagina’s over {q}',
  'map_prompts_to_content.how.pick':
    'Kies de pagina die het dichtst bij de vraag ligt, of noteer dat er geen past',
  'map_prompts_to_content.doneWhen':
    'Er is één pagina gekozen om {q} te beantwoorden, of er is een nieuwe nodig.',

  'analyze_visibility_change.title': 'Bekijk wat er is veranderd in antwoorden op {subject}',
  'analyze_visibility_change.how.compare':
    'Vergelijk de antwoorden op {q} van deze week met die van vorige week',
  'analyze_visibility_change.how.note':
    'Noteer wie erbij is gekomen of is verdwenen, en welke pagina’s nu worden geciteerd',
  'analyze_visibility_change.doneWhen':
    'U kunt zeggen wat er is veranderd in de antwoorden op {q}, en waarom.',

  'analyze_mention_context.title': 'Lees de antwoorden op {subject} die u niet meer noemen',
  'analyze_mention_context.how.open': 'Open de antwoorden op {q}{on}',
  'analyze_mention_context.how.note':
    'Noteer wie in uw plaats wordt genoemd en welke pagina’s worden geciteerd',
  'analyze_mention_context.doneWhen': 'U weet wie antwoorden op {q} in uw plaats noemen.',

  'analyze_platform_gap.title.subject': 'Bekijk waarom {platform} u niet meer noemt bij {subject}',
  'analyze_platform_gap.title': 'Bekijk waar {platform} u niet meer noemt',
  'analyze_platform_gap.where.subject': 'Antwoorden van {platform} op {q}',
  'analyze_platform_gap.how.open.subject': 'Open de antwoorden van {platform} op {q}',
  'analyze_platform_gap.how.open': 'Open de antwoorden van {platform}',
  'analyze_platform_gap.how.compare':
    'Vergelijk ze met die van een ander platform dat u nog wel noemt',
  'analyze_platform_gap.how.pages': 'Noteer de pagina’s die elk platform citeert',
  'analyze_platform_gap.doneWhen': 'U weet welke pagina’s {platform} citeert in plaats van de uwe.',

  'identify_target_pages.title.page': 'Bevestig dat {page} de winnende pagina is voor {subject}',
  'identify_target_pages.title': 'Vind uw winnende pagina voor {subject}',
  'identify_target_pages.how.open': 'Open de bronnen bij de antwoorden op {subject}',
  'identify_target_pages.how.find':
    'Zoek uit welke van uw pagina’s wordt geciteerd, of het dichtst bij een citaat zit',
  'identify_target_pages.doneWhen': 'U hebt de ene pagina om op voort te bouwen voor {q}.',

  'analyze_winning_pages.title':
    'Bekijk wat de pagina’s die AI citeert voor {subject} gemeen hebben',
  'analyze_winning_pages.how.open':
    'Open de pagina’s die in de antwoorden op {subject} worden geciteerd',
  'analyze_winning_pages.how.note':
    'Noteer wat ze delen: een direct antwoord, een lijst, een tabel, een datum',
  'analyze_winning_pages.doneWhen':
    'U hebt de twee of drie dingen die de geciteerde pagina’s gemeen hebben.',

  // Named prompts, a new page's address and the proof a page needs (AC maturity plan, PR 2).
  'prompts.more': {
    one: '{list} en nog {n}',
    other: '{list} en nog {n}',
  },
  'path.guides': 'gidsen',
  'path.compare': 'vergelijken',
  'path.glossary': 'woordenlijst',
  'path.help': 'help',
  'path.resources': 'bronnen',
  'newPage.where': 'Nieuwe pagina · voorgesteld adres {path}',
  'newPage.why': 'Nog geen van uw pagina’s beantwoordt deze prompts.',
  'newPage.why.closest':
    'Nog geen van uw pagina’s beantwoordt deze prompts. De dichtstbijzijnde is {closest}: controleer die eerst.',
  'newPage.why.folder': 'Uw site plaatst pagina’s zoals deze onder {folder}.',

  'analyze_topic_gap.title': 'Bekijk bij welke prompts in {topic} u ontbreekt',
  'analyze_topic_gap.where': 'Tabblad Betroffen van deze actie, onder {topic}',
  'analyze_topic_gap.how.open': 'Lees per prompt op hoeveel dagen u op elk platform wordt gezien',
  'analyze_topic_gap.how.cited': 'Noteer de sites die in uw plaats worden geciteerd',
  'analyze_topic_gap.how.mark': 'Markeer de prompts waarbij u nooit wordt gezien',
  'analyze_topic_gap.doneWhen':
    'U weet bij welke prompts in {topic} u ontbreekt en wie in uw plaats wordt geciteerd.',

  'cluster_prompts.title': 'Groepeer {subject} op de vraag die ze stellen',
  'cluster_prompts.how.group': 'Zet de prompts samen die één antwoord kan dekken: {list}',
  'cluster_prompts.how.heading': 'Geef elke groep één kop op de pagina',
  'cluster_prompts.doneWhen': {
    one: 'De prompt staat onder een kop.',
    other: 'Elk van de {n} prompts staat onder één kop.',
  },

  'identify_new_content_need.title': 'Bevestig dat geen van uw pagina’s {subject} beantwoordt',
  'identify_new_content_need.how.closest':
    'Open {closestUrl}, de dichtstbijzijnde pagina die u hebt, en controleer of die {q} beantwoordt',
  'identify_new_content_need.how.search': 'Zoek op uw site naar een pagina die {q} beantwoordt',
  'identify_new_content_need.how.instead':
    'Als er een is, werk die dan bij in plaats van een nieuwe pagina te schrijven',
  'identify_new_content_need.doneWhen.path':
    'Een nieuwe pagina op {path} is bevestigd, of er is in plaats daarvan een bestaande pagina gekozen.',
  'identify_new_content_need.doneWhen':
    'Een nieuwe pagina is bevestigd, of er is in plaats daarvan een bestaande pagina gekozen.',

  'create_content_brief.title.newPage':
    'Stel de briefing op voor de nieuwe pagina {path}, die {subject} beantwoordt',
  'create_content_brief.how.headings': 'Maak van elke prompt een kop: {list}',
  'create_content_brief.how.structure.comparison':
    'Plan een tabel die de opties vergelijkt waarnaar deze prompts vragen',
  'create_content_brief.how.structure.best_of':
    'Plan een gerangschikte lijst, met een reden van één regel per keuze',
  'create_content_brief.how.structure.guide': 'Plan de stappen op volgorde, elk met een eigen kop',
  'create_content_brief.how.structure.definition':
    'Begin met een definitie van twee zinnen, daarna de details',
  'create_content_brief.how.structure.buying_guide':
    'Plan de keuze criterium voor criterium, met de producten die bij elk criterium passen',

  'create_content_draft.how.answerEach':
    'Beantwoord onder elke kop de bijbehorende prompt in de eerste 40–60 woorden',
  'create_content_draft.how.proof.ecommerce':
    'Toon de producten die bij elke prompt passen, met de prijs en de doorslaggevende eigenschap',
  'create_content_draft.how.proof.b2b':
    'Zeg voor wie elk antwoord is en wat het kost, en geef één klantvoorbeeld',
  'create_content_draft.how.proof.b2c':
    'Zeg wat het kost, waar het beschikbaar is en hoe klanten kunnen boeken of zich aanmelden',
  'create_content_draft.how.proof.app': 'Toon elke stap in uw app, met een screenshot',
  'create_content_draft.how.proof.none':
    'Onderbouw elk antwoord met een feit, een getal of een voorbeeld',
  'create_content_draft.doneWhen.newPage':
    'Het concept voor {path} beantwoordt {list}, elk onder een eigen kop.',
  'create_content_draft.doneWhen.list':
    'Een concept beantwoordt {list}, elk onder een eigen kop, en is klaar om te publiceren.',

  'add_internal_links.newPage.title': 'Link vanaf {closest} naar de nieuwe pagina {path}',
  'add_internal_links.newPage.how.open': 'Open {closestUrl}',
  'add_internal_links.newPage.how.link':
    'Voeg een link naar {path} toe op woorden die {topic} noemen',
  'add_internal_links.newPage.doneWhen': '{closest} linkt naar {path}.',

  'publish_content.title.newPage': 'Publiceer {path}',
  'publish_content.how.track': {
    one: 'Blijf de prompt van de pagina volgen',
    other: 'Blijf de {n} prompts van de pagina volgen',
  },
  'publish_content.doneWhen.newPage': '{path} staat live en beantwoordt {list}.',

  'optimize_content.how.answerEach':
    'Beantwoord {list}, elk onder een eigen kop, in de eerste zinnen daaronder',

  'validate_topic_sov.title': 'Controleer de prompts in {topic} opnieuw na de wijziging',
  'validate_topic_sov.where': 'Tabblad Betroffen van deze actie, onder {topic}',
  'validate_topic_sov.how.wait': 'Wacht twee weken aan runs af nadat de pagina live staat',
  'validate_topic_sov.how.compare':
    'Vergelijk per prompt het aantal dagen dat u op elk platform wordt gezien met vandaag',
  'validate_topic_sov.doneWhen':
    'U wordt vaker gezien bij de prompts in {topic} dan toen de actie werd geopend.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} en nog {n}',
    other: '{list} en nog {n}',
  },
  'identify_target_pages.pages.title': 'Bevestig de pagina’s om aan te werken: {pages}',
  'identify_target_pages.pages.how.open': 'Open {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'De oudste is {n} dag geleden voor het laatst bijgewerkt',
    other: 'De oudste is {n} dagen geleden voor het laatst bijgewerkt',
  },
  'identify_target_pages.pages.how.drop':
    'Laat pagina’s weg die niet meer bestaan of er niet meer toe doen',
  'identify_target_pages.pages.doneWhen': 'U hebt de lijst van pagina’s om te wijzigen.',

  'analyze_site_audit.title': 'Open de resultaten van de Site-audit voor {pages}',
  'analyze_site_audit.where': 'Site-audit, pagina voor pagina',
  'analyze_site_audit.how.open': 'Open de laatste audit van {first} en daarna die van de andere',
  'analyze_site_audit.how.checks': 'Noteer waar elk van deze controles mislukt: {checks}',
  'analyze_site_audit.how.list': 'Noteer elke mislukte controle en de pagina waarop die mislukt',
  'analyze_site_audit.doneWhen': 'U weet wat er mislukt op elk van de pagina’s {pages}.',

  'prioritize_targets.pages.title': 'Zet {pages} op volgorde, de belangrijkste eerst',
  'prioritize_targets.pages.how.visits':
    'Begin met de pagina’s die AI-antwoorden citeren of waarnaar ze bezoekers sturen',
  'prioritize_targets.pages.how.checks':
    'Daarna de pagina’s die de meeste controles niet doorstaan',
  'prioritize_targets.pages.doneWhen': 'U hebt de volgorde waarin u {pages} aanpakt.',

  'fix_technical_issue.title': 'Herstel de mislukte controles op {pages}',
  'fix_technical_issue.how.checks': 'Herstel {checks}, te beginnen bij {first}',
  'fix_technical_issue.how.each':
    'Open de audit van elke pagina en herstel wat mislukt, te beginnen bij {first}',
  'fix_technical_issue.how.live': 'Publiceer de wijzigingen',
  'fix_technical_issue.doneWhen': 'De oplossingen staan live op {pages}.',

  'fix_crawler_access.title.bots': 'Laat {bots} {pages} crawlen',
  'fix_crawler_access.title': 'Laat AI-crawlers {pages} bereiken',
  'fix_crawler_access.how.robots': 'Verwijder in {robots} de Disallow-regels voor {bots}',
  'fix_crawler_access.how.robotsAny': 'Controleer {robots} op regels die AI-crawlers buitensluiten',
  'fix_crawler_access.how.firewall':
    'Vraag wie uw firewall of CDN beheert om {firewall} door te laten',
  'fix_crawler_access.how.check':
    'Open {first} zonder in te loggen en controleer of de pagina laadt',
  'fix_crawler_access.doneWhen.bots': 'Het crawlen van {pages} staat open voor {bots}.',
  'fix_crawler_access.doneWhen': 'AI-crawlers kunnen {pages} bereiken.',

  'fix_structured_data.title': 'Herstel de gestructureerde gegevens op {pages}',
  'fix_structured_data.how.types':
    'Behoud de markup voor {types} op de pagina’s en maak die geldig',
  'fix_structured_data.how.add':
    'Voeg JSON-LD toe die zegt wat elke pagina is, zoals Organization, Product, Article of FAQPage',
  'fix_structured_data.how.checks': 'Herstel wat de Site-audit signaleert: {checks}',
  'fix_structured_data.how.test': 'Test {first} in de Rich Results Test van Google',
  'fix_structured_data.doneWhen':
    'Elk van de pagina’s {pages} heeft geldige gestructureerde gegevens.',

  'fix_canonical.title': 'Herstel de canonical-tag op {pages}',
  'fix_canonical.how.missing':
    'Voeg aan {first} een canonical-tag toe die naar {firstUrl} verwijst',
  'fix_canonical.how.invalid':
    'De canonical-tag op {first} is ongeldig opgemaakt: laat die naar {firstUrl} verwijzen',
  'fix_canonical.how.other_host':
    'De canonical-tag op {first} verwijst naar {canonical}, op een andere site: laat die naar {firstUrl} verwijzen',
  'fix_canonical.how.redirect.to':
    'De canonical-tag op {first} verwijst naar een redirect: laat die naar {to} verwijzen, waar de redirect eindigt',
  'fix_canonical.how.redirect':
    'De canonical-tag op {first} verwijst naar een redirect: laat die verwijzen naar de pagina waar de redirect eindigt',
  'fix_canonical.how.noindex':
    'De canonical-tag op {first} verwijst naar {canonical}, een noindex-pagina: laat die naar {firstUrl} verwijzen',
  'fix_canonical.how.not_found':
    'De canonical-tag op {first} verwijst naar {canonical}, die niet bestaat: laat die naar {firstUrl} verwijzen',
  'fix_canonical.how.error_status':
    'De canonical-tag op {first} verwijst naar {canonical}, die een fout geeft: laat die naar {firstUrl} verwijzen',
  'fix_canonical.how.point': 'Laat de canonical-tag op {first} naar {firstUrl} verwijzen',
  'fix_canonical.how.others':
    'Controleer de canonical-tag op de andere pagina’s op dezelfde manier',
  'fix_canonical.doneWhen':
    'Elk van de pagina’s {pages} noemt zichzelf, of de live pagina waar die bij hoort, als canonical.',

  'fix_broken_target.title': 'Herstel de geciteerde pagina’s die niet laden: {pages}',
  'fix_broken_target.how.status': 'AI-bezoekers van {first} krijgen statuscode {status}',
  'fix_broken_target.how.redirect':
    'Stuur {first} door naar {redirect}, de dichtstbijzijnde werkende pagina',
  'fix_broken_target.how.restore':
    'Zet {first} terug, of stuur die door naar de dichtstbijzijnde werkende pagina',
  'fix_broken_target.how.others': 'Doe hetzelfde voor de andere pagina’s',
  'fix_broken_target.doneWhen':
    'Elk van de pagina’s {pages} laadt, of stuurt door naar een werkende pagina.',

  'analyze_entity_signals.title': 'Controleer hoe uw merk wordt beschreven op {pages}',
  'analyze_entity_signals.how.open': 'Open {first} en lees wat er over uw merk staat',
  'analyze_entity_signals.how.compare':
    'Vergelijk de naam, beschrijving en links met uw Over ons-pagina',
  'analyze_entity_signals.how.note': 'Noteer wat ontbreekt of iets anders zegt',
  'analyze_entity_signals.doneWhen': 'U hebt een lijst van wat u op {pages} moet wijzigen.',

  'analyze_internal_links.title': 'Tel de links naar {pages} vanaf uw andere pagina’s',
  'analyze_internal_links.how.count': {
    one: '{first} heeft {n} interne link',
    other: '{first} heeft {n} interne links',
  },
  'analyze_internal_links.how.find': 'Zoek gerelateerde pagina’s die er nog niet naar linken',
  'analyze_internal_links.how.from':
    'Controleer of uw pagina’s over hetzelfde onderwerp naar {first} linken: {from}',
  'analyze_internal_links.doneWhen':
    'U weet welke pagina’s naar elk van de pagina’s {pages} moeten linken.',

  'validate_technical_fix.title': 'Voer de Site-audit opnieuw uit op {pages}',
  'validate_technical_fix.where': 'Site-audit',
  'validate_technical_fix.how.wait': 'Audit elke pagina opnieuw zodra de wijzigingen live staan',
  'validate_technical_fix.how.checks': 'Controleer of deze nu slagen: {checks}',
  'validate_technical_fix.doneWhen': 'Wat mislukte, slaagt nu op {pages}.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Bekijk de AI-bezoeken aan {pages}',
  'analyze_ai_traffic.where': 'Verwijzend AI-verkeer',
  'analyze_ai_traffic.how.fell': 'De AI-bezoeken aan {first} daalden van {before} naar {now}',
  'analyze_ai_traffic.how.rose': 'De AI-bezoeken aan {first} stegen van {before} naar {now}',
  'analyze_ai_traffic.how.visits': {
    one: '{first} had de afgelopen twee weken {n} AI-bezoek',
    other: '{first} had de afgelopen twee weken {n} AI-bezoeken',
  },
  'analyze_ai_traffic.how.sources': 'De meeste kwamen van {sources}',
  'analyze_ai_traffic.how.others':
    'Controleer of de andere pagina’s op dezelfde manier veranderden',
  'analyze_ai_traffic.doneWhen':
    'U weet hoe de AI-bezoeken aan {pages} veranderden, en waar ze vandaan komen.',

  'analyze_ga4_outcomes.title': 'Bekijk wat AI-bezoekers doen op {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{engaged}% van de AI-bezoeken aan {first} waren sessies met betrokkenheid, tegenover {siteEngaged}% op de hele site',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} had {n} belangrijke gebeurtenis uit AI-bezoeken: {keyRate} per 100 bezoeken, tegenover {siteKeyRate} op de hele site',
    other:
      '{first} had {n} belangrijke gebeurtenissen uit AI-bezoeken: {keyRate} per 100 bezoeken, tegenover {siteKeyRate} op de hele site',
  },
  'analyze_ga4_outcomes.how.path': 'Noteer waar AI-bezoekers afhaken en waar ze eerst op klikken',
  'analyze_ga4_outcomes.doneWhen': 'U weet waar AI-bezoekers op {pages} stoppen.',

  'improve_cta_path.title': 'Geef AI-bezoekers op {pages} een duidelijke volgende stap',
  'improve_cta_path.how.top':
    'Link bovenaan {first} naar de volgende stap van een bezoeker, zoals een product, de prijzen of een aanmelding',
  'improve_cta_path.how.rate':
    'Streef naar het sitegemiddelde van {siteKeyRate} belangrijke gebeurtenissen per 100 bezoeken: {first} heeft er {keyRate}',
  'improve_cta_path.how.others': 'Doe hetzelfde op de andere pagina’s',
  'improve_cta_path.doneWhen':
    'Elk van de pagina’s {pages} laat AI-bezoekers zien waar ze heen kunnen.',

  'validate_ai_traffic.title': 'Controleer de AI-bezoeken aan {pages} opnieuw',
  'validate_ai_traffic.where': 'Verwijzend AI-verkeer',
  'validate_ai_traffic.how.compare': {
    one: 'Vergelijk met het {n} AI-bezoek dat {first} nu heeft',
    other: 'Vergelijk met de {n} AI-bezoeken die {first} nu heeft',
  },
  'validate_ai_traffic.how.wait': 'Wacht twee weken nadat de wijzigingen live staan',
  'validate_ai_traffic.doneWhen': 'De AI-bezoeken aan {pages} liggen hoger dan nu.',

  'validate_ga4.title':
    'Controleer de belangrijke gebeurtenissen uit AI-bezoeken aan {pages} opnieuw',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Vergelijk met de {n} belangrijke gebeurtenis die {first} nu heeft',
    other: 'Vergelijk met de {n} belangrijke gebeurtenissen die {first} nu heeft',
  },
  'validate_ga4.how.wait': 'Wacht twee weken nadat de wijzigingen live staan',
  'validate_ga4.doneWhen':
    'De belangrijke gebeurtenissen uit AI-bezoeken aan {pages} liggen hoger dan nu.',

  'review_link_plan.title': 'Beoordeel de voorgestelde links, te beginnen bij {linkSource}',
  'review_link_plan.how.pair': 'Voeg op {linkSource} een link naar {linkTarget} toe',
  'review_link_plan.how.anchor': 'Gebruik een linktekst zoals {anchor}',
  'review_link_plan.how.reason.sells': 'Op {linkTarget} vindt uw verkoop plaats',
  'review_link_plan.how.reason.converts':
    '{linkTarget} zet bezoeken beter om in belangrijke gebeurtenissen dan de meeste van uw pagina’s',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} is een pagina die verkoopt, zoals de prijzen',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} is nieuw en AI stuurt er nog geen bezoekers naartoe',
  'review_link_plan.how.others': {
    one: 'Controleer de andere voorgestelde link op dezelfde manier en laat die weg als hij niet past',
    other:
      'Controleer de andere {n} voorgestelde links op dezelfde manier en laat weg wat niet past',
  },
  'review_link_plan.doneWhen':
    'U hebt de voorgestelde links die passen behouden en de rest weggelaten.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: '{competitor} heeft {them} vermelding in AI-antwoorden, u {you}',
    other: '{competitor} heeft {them} vermeldingen in AI-antwoorden, u {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} wordt geciteerd in {them} antwoord, u in {you}',
    other: '{competitor} wordt geciteerd in {them} antwoorden, u in {you}',
  },
  'rival.figure.rose': {
    one: '{competitor} ging van {before} naar {now} vermelding',
    other: '{competitor} ging van {before} naar {now} vermeldingen',
  },
  'rival.figure.surge':
    '{competitor} heeft een zichtbaarheidsscore van {now}, een week eerder nog {before}',
  'rival.figure.crossed':
    '{competitor} heeft een zichtbaarheidsscore van {them}, hoger dan die van u ({you})',
  'rival.lead':
    'In de antwoorden op {leadQ}{leadOn} wordt {competitor} gemiddeld op positie {them} genoemd, u op positie {you}',
  'rival.lead.absent':
    'In de antwoorden op {leadQ}{leadOn} wordt {competitor} gemiddeld op positie {them} genoemd, en u wordt niet genoemd',
  'rival.sources': {
    one: '{sources} wordt het vaakst geciteerd in de antwoorden die {competitor} noemen en u niet',
    other:
      '{sources} worden het vaakst geciteerd in de antwoorden die {competitor} noemen en u niet',
  },
  'rival.cited':
    'De pagina {rivalPage} van {competitor} werd op {day} voor het eerst geciteerd in de antwoorden op uw prompts',
  'rival.changed': '{competitor} wijzigde {rivalPage} op {day}',
  'rival.changed.checks': '{competitor} wijzigde {rivalPage} op {day} en voegde toe: {checks}',

  'analyze_competitor_visibility.title.rival': 'Bekijk waar {competitor} vóór u wordt genoemd',
  'analyze_competitor_visibility.where': 'Concurrenten',
  'analyze_competitor_visibility.how.prompts':
    'Open de prompts waarin {competitor} wordt genoemd en u niet',
  'analyze_competitor_visibility.doneWhen.rival':
    'U kunt de prompts opsommen waarin {competitor} wordt genoemd en u niet.',

  'analyze_competitor_content.title.rival': 'Lees de pagina’s die AI citeert voor {competitor}',
  'analyze_competitor_content.title.rivalPageOnly':
    'Lees de geciteerde pagina {rivalPage} van {competitor}',
  'analyze_competitor_content.where': 'Concurrenten',
  'analyze_competitor_content.how.openRival': 'Open de pagina’s die AI citeert voor {competitor}',

  'validate_competitive_gap.title.rival': 'Controleer de achterstand op {competitor} opnieuw',
  'validate_competitive_gap.where': 'Concurrenten',
  'validate_competitive_gap.how.wait': 'Wacht twee weken nadat uw wijzigingen live staan',
  'validate_competitive_gap.how.compare':
    'Vergelijk met het moment waarop de actie werd geopend: {figure}',
  'validate_competitive_gap.doneWhen.rival': 'U wordt minstens zo vaak genoemd als {competitor}.',

  'prioritize_targets.rival.title':
    'Begin met {leadQ}, waar {competitor} de grootste voorsprong heeft',
  'prioritize_targets.rival.where': 'Concurrenten',
  'prioritize_targets.rival.how.others': {
    one: 'Daarna de andere prompt waarin deze concurrent voorligt',
    other:
      'Daarna de {n} andere prompts waarin deze concurrent voorligt, de grootste voorsprong eerst',
  },
  'prioritize_targets.rival.doneWhen': 'U hebt de volgorde waarin u de prompts aanpakt.',

  'analyze_competitor_citations.title': 'Bekijk welke bronnen {competitor} citeren en u niet',
  'analyze_competitor_citations.where': 'Citaten',
  'analyze_competitor_citations.how.open':
    'Open de antwoorden op {q}{on} die {competitor} noemen en u niet',
  'analyze_competitor_citations.how.openRival':
    'Open de antwoorden die {competitor} noemen en u niet',
  'analyze_competitor_citations.how.note':
    'Noteer van wie de pagina’s zijn die ze citeren: een publicatie, een reviewsite, een forum of {competitor} zelf',
  'analyze_competitor_citations.doneWhen': 'U weet welke bronnen {competitor} citeren en u niet.',

  'identify_citation_gaps.title.sources':
    'Zoek uit wat er op {sources} over {competitor} staat en niet over u',
  'identify_citation_gaps.title': 'Zoek de bronnen die {competitor} citeren en u nooit',
  'identify_citation_gaps.where': 'Citaten',
  'identify_citation_gaps.how.each': 'Zoek op elke bron de pagina’s die {competitor} noemen',
  'identify_citation_gaps.how.missing': 'Noteer wat ze over {competitor} zeggen en niet over u',
  'identify_citation_gaps.doneWhen':
    'U hebt per bron de pagina die {competitor} noemt en wat die zegt.',

  'identify_target_sources.title':
    'Kies de bronnen die u eerst wilt winnen, te beginnen met {source}',
  'identify_target_sources.how.first': {
    one: '{source} wordt geciteerd in {n} van de {read} antwoorden die {competitor} noemen en u niet',
    other:
      '{source} wordt geciteerd in {n} van de {read} antwoorden die {competitor} noemen en u niet',
  },
  'identify_target_sources.how.firstAny':
    '{source} wordt het vaakst geciteerd in de antwoorden die {competitor} noemen en u niet',
  'identify_target_sources.how.others': 'Daarna {others}',
  'identify_target_sources.how.kind':
    'Noteer wat voor site elke bron is: een publicatie, een reviewsite, een forum of een naslagwerk',
  'identify_target_sources.doneWhen': 'U hebt de bronnen om aan te werken, op volgorde.',

  'strengthen_reference_asset.title.page':
    'Maak van {page} de pagina die bronnen kunnen citeren over {q}',
  'strengthen_reference_asset.title': 'Maak één pagina die bronnen kunnen citeren over {q}',
  'strengthen_reference_asset.how.sources':
    'Voeg de feiten en vergelijkingen toe waarvoor {competitor} op {sources} wordt geciteerd',
  'strengthen_reference_asset.how.facts':
    'Voeg feiten, cijfers en vergelijkingen toe die anderen kunnen citeren',
  'strengthen_reference_asset.how.public':
    'Houd de pagina openbaar, actueel en makkelijk te citeren, en publiceer haar',
  'strengthen_reference_asset.doneWhen.page':
    '{page} bevat feiten die een bron over {q} kan citeren.',
  'strengthen_reference_asset.doneWhen':
    'Een van uw pagina’s bevat feiten die een bron over {q} kan citeren.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: '{site} wordt geciteerd in {n} AI-antwoord op uw prompts, en dat antwoord noemt u niet',
    other: '{site} wordt geciteerd in {n} AI-antwoorden op uw prompts, en geen ervan noemt u',
  },
  'source.figure.rival': {
    one: '{site} wordt geciteerd in {n} AI-antwoord op uw prompts: dat noemt een concurrent, niet u',
    other:
      '{site} wordt geciteerd in {n} AI-antwoorden op uw prompts: geen ervan noemt u, en {rivalOnly} noemen een concurrent',
  },
  'source.figure.rare': {
    one: '{site} wordt geciteerd in {n} AI-antwoord op uw prompts, en u wordt genoemd in {withBrand}',
    other:
      '{site} wordt geciteerd in {n} AI-antwoorden op uw prompts, en u wordt genoemd in {withBrand} ervan',
  },
  'source.rival': {
    one: '{competitor} wordt genoemd in {n} van de {read} recentste antwoorden die {site} citeren',
    other:
      '{competitor} wordt genoemd in {n} van de {read} recentste antwoorden die {site} citeren',
  },
  'source.pages': {
    one: 'De pagina die AI daar citeert: {sitePages}',
    other: 'De pagina’s die AI daar het vaakst citeert: {sitePages}',
  },

  'analyze_third_party_sources.title': 'Bekijk hoe AI-antwoorden {site} gebruiken',
  'analyze_third_party_sources.how.prompts': 'Lees de antwoorden op {list} die deze site citeren',
  'analyze_third_party_sources.how.read':
    'Lees de antwoorden die deze site citeren, en wat ze eruit overnemen',
  'analyze_third_party_sources.how.others': {
    one: 'Doe daarna hetzelfde voor de andere site',
    other: 'Doe daarna hetzelfde voor de {n} andere sites',
  },
  'analyze_third_party_sources.doneWhen':
    'U weet welke pagina’s van {site} AI citeert, en wat erop staat.',

  'identify_inclusion_path.title': 'Vind een legitieme manier om op {site} te komen',
  'identify_inclusion_path.how.role.publication':
    'Zoek naar de eigen ingangen: een pagina voor gastauteurs of gastbijdragen, een oproep voor expertcommentaar of een correctieformulier',
  'identify_inclusion_path.how.role.community':
    'Zoek de threads die de antwoorden citeren, en waar een merk onder eigen naam mag reageren',
  'identify_inclusion_path.how.role.social':
    'Zoek de posts en makers die AI daar citeert, en wat u over dezelfde onderwerpen zou kunnen posten',
  'identify_inclusion_path.how.role.review':
    'Controleer of u een profiel op {site} hebt: claim het of maak het aan, en vraag klanten om reviews op de manier die de site toestaat',
  'identify_inclusion_path.how.role.reference':
    'Lees hoe de site bepaalt wat erin komt: u kunt uzelf niet toevoegen, maar onafhankelijke bronnen over u helpen',
  'identify_inclusion_path.how.role.any':
    'Zoek uit hoe een merk erop komt: via een profiel, een pagina voor gastauteurs of een pagina die opties vergelijkt',
  'identify_inclusion_path.how.rules':
    'Lees de regels van de site over merken en zelfpromotie voordat u begint',
  'identify_inclusion_path.doneWhen':
    'U weet hoe een merk als het uwe op {site} komt, en welke regels er gelden.',

  'prepare_contribution.title': 'Bereid voor wat u aan {site} zou toevoegen',
  'prepare_contribution.how.role.publication':
    'Schrijf een concept voor een expertcommentaar of een pitch, met feiten die alleen u hebt',
  'prepare_contribution.how.role.community':
    'Schrijf een concept voor een behulpzaam antwoord op de belangrijkste thread, en zeg wie u bent',
  'prepare_contribution.how.role.social':
    'Schrijf een concept voor een post die eerst helpt en uw merk duidelijk noemt',
  'prepare_contribution.how.role.review':
    'Bereid uw profiel voor: wat u doet, voor wie het is, prijzen en screenshots',
  'prepare_contribution.how.role.reference':
    'Verzamel de onafhankelijke artikelen en reviews over uw merk',
  'prepare_contribution.how.role.any':
    'Schrijf een concept van wat u zou toevoegen, nuttig voor de lezers nog voordat het u noemt',
  'prepare_contribution.how.prompt': 'Zorg dat het {q} beantwoordt',
  'prepare_contribution.how.page': 'Onderbouw het met uw pagina {page}',
  'prepare_contribution.doneWhen': 'U hebt een concept klaar voor {site}.',

  'prepare_outreach.title': 'Bereid uw verzoek aan {site} voor',
  'prepare_outreach.how.what': 'Zeg wat u zou toevoegen en hoe het de lezers helpt',
  'prepare_outreach.how.page': 'Noem de pagina waar het zou passen: {sitePage}',
  'prepare_outreach.how.channel':
    'Plan om het te versturen via de eigen inzend- of contactpagina van de site',
  'prepare_outreach.doneWhen': 'Uw verzoek aan {site} is klaar om te versturen.',

  'execute_outreach.title': 'Verstuur uw verzoek aan {site}',
  'execute_outreach.how.channel': 'Verstuur het via de eigen inzend- of contactpagina van de site',
  'execute_outreach.how.note': 'Noteer de datum en wat u hebt verstuurd',
  'execute_outreach.doneWhen': 'Uw verzoek aan {site} is verstuurd.',

  'track_third_party_status.title': 'Volg uw verzoek aan {site} op',
  'track_third_party_status.how.wait': 'Kijk na twee weken opnieuw',
  'track_third_party_status.how.note':
    'Noteer of u bent toegevoegd of afgewezen, of dat er om meer informatie is gevraagd',
  'track_third_party_status.doneWhen': 'U weet hoe het met uw verzoek aan {site} staat.',

  'validate_third_party_presence.title': 'Controleer of antwoorden die {site} citeren u nu noemen',
  'validate_third_party_presence.where': 'Citaten',
  'validate_third_party_presence.how.wait': 'Wacht twee weken nadat u op {site} staat',
  'validate_third_party_presence.how.compare':
    'Vergelijk met het moment waarop de actie werd geopend: {figure}',
  'validate_third_party_presence.doneWhen': 'Minstens één AI-antwoord dat {site} citeert, noemt u.',

  'validate_third_party_citation.title':
    'Controleer of meer antwoorden die {site} citeren u noemen',
  'validate_third_party_citation.where': 'Citaten',
  'validate_third_party_citation.how.wait': 'Wacht twee weken na uw wijzigingen op {site}',
  'validate_third_party_citation.how.compare':
    'Vergelijk met het moment waarop de actie werd geopend: {figure}',
  'validate_third_party_citation.doneWhen': 'Meer AI-antwoorden die {site} citeren, noemen u.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Meer dan {n} AI-antwoord dat {site} citeert, noemt u.',
    other: 'Meer dan {n} AI-antwoorden die {site} citeren, noemen u.',
  },

  'identify_target_sources.site.title': 'Kies de site om mee te beginnen: {site}',
  'analyze_competitor_content.site.title': 'Bekijk wat {site} over {competitor} zegt',
  'analyze_competitor_content.site.how.openPage':
    'Open {sitePage} en zoek waar {competitor} wordt genoemd',
  'analyze_competitor_content.site.how.open': 'Zoek op {site} de pagina’s die {competitor} noemen',
  'analyze_competitor_content.site.how.list':
    'Noteer wat ze over {competitor} zeggen: feiten, vergelijkingen, prijzen, reviews',
  'analyze_competitor_content.site.how.keep':
    'Kies de drie punten waarop u daar gelijk zou kunnen trekken',
  'analyze_competitor_content.site.doneWhen':
    'U hebt drie punten die {site} over {competitor} geeft en niet over u.',
  'identify_citation_gaps.site.title': 'Zoek de pagina’s op {site} die u overslaan',
  'identify_citation_gaps.site.how.each':
    'Noteer per pagina welke merken ze noemt en wat ze over die merken zegt',
  'identify_citation_gaps.site.doneWhen':
    'U weet welke pagina’s van {site} AI citeert zonder u te noemen, en wie ze in plaats daarvan noemen.',
  'strengthen_reference_asset.how.site':
    'Voeg feiten, cijfers en vergelijkingen toe die {site} zou kunnen citeren',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: '{query} had de afgelopen week {impressions} vertoningen en {clicks} klik in Google',
    other: '{query} had de afgelopen week {impressions} vertoningen en {clicks} klikken in Google',
  },
  'search.position': 'Uw resultaat staat gemiddeld op positie {position}',
  'search.ctr':
    '{ctr}% van de zoekers klikt op uw resultaat, terwijl op die positie gewoonlijk zo’n {expected}% dat doet',
  'search.decline': {
    one: 'Het aantal klikken daalde van {before} naar {now} ten opzichte van de week ervoor',
    other: 'Het aantal klikken daalde van {before} naar {now} ten opzichte van de week ervoor',
  },
  'search.prompt': 'De zoekopdracht past bij uw prompt {prompt}',
  'search.figure.fanout': {
    one: 'AI zocht naar {query} bij het beantwoorden van {n} van uw prompts, en dat antwoord noemt u niet',
    other:
      'AI zocht naar {query} bij het beantwoorden van {n} van uw prompts, en geen van die antwoorden noemt u',
  },
  'search.rival': {
    one: '{competitor} wordt genoemd in {n} van de {read} recentste antwoorden waarvoor naar {query} werd gezocht',
    other:
      '{competitor} wordt genoemd in {n} van de {read} recentste antwoorden waarvoor naar {query} werd gezocht',
  },
  'search.others': 'Daarna {queries}',
  'queries.more': { one: '{list} en nog {n}', other: '{list} en nog {n}' },
  'search.others.count': {
    one: 'Daarna de andere zoekopdracht',
    other: 'Daarna de {n} andere zoekopdrachten',
  },

  'analyze_gsc_demand.title': 'Bekijk hoe mensen in Google naar {query} zoeken',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'U weet hoe vaak mensen naar {query} zoeken, hoe vaak ze op uw resultaat klikken en welke prompt de zoekopdracht volgt.',

  'analyze_gsc_ctr.title': 'Zoek uit waarom weinig zoekers op uw resultaat voor {query} klikken',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Zoek {query} in Google en lees de titel en beschrijving van uw resultaat',
  'analyze_gsc_ctr.how.compare':
    'Vergelijk ze met de resultaten boven het uwe: wat beloven zij dat het uwe niet belooft?',
  'analyze_gsc_ctr.doneWhen':
    'U weet wat u aan uw titel en beschrijving voor {query} moet veranderen.',

  'map_queries_to_prompts.title': 'Koppel elke zoekopdracht aan de prompt die deze volgt',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} past bij uw prompt {prompt}',
  'map_queries_to_prompts.how.none':
    '{query} heeft nog geen prompt: voeg er een toe die deze vraag stelt',
  'map_queries_to_prompts.how.rest': {
    one: 'Controleer de andere zoekopdracht op dezelfde manier',
    other: 'Controleer de {n} andere zoekopdrachten op dezelfde manier',
  },
  'map_queries_to_prompts.doneWhen':
    'Elke zoekopdracht heeft een prompt die deze in AI-antwoorden volgt.',

  'validate_gsc.title': 'Controleer de Google-klikken op {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Wacht twee weken nadat uw wijzigingen live staan',
  'validate_gsc.how.compare': 'Vergelijk met het moment waarop de actie werd geopend: {figure}',
  'validate_gsc.doneWhen': 'Het aantal klikken op {query} blijft gelijk of groeit.',
  'validate_gsc.doneWhen.back': {
    one: 'Het aantal klikken op {query} is terug op {clicksBefore} per week.',
    other: 'Het aantal klikken op {query} is terug op {clicksBefore} per week.',
  },
  'validate_gsc.doneWhen.ctr': 'Meer dan {ctr}% van de zoekers klikt op uw resultaat voor {query}.',

  'analyze_fanout_gap.title': 'Bekijk wat AI vindt als het naar {query} zoekt',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts':
    'AI voerde deze zoekopdracht uit bij het beantwoorden van {list}',
  'analyze_fanout_gap.how.pages':
    'Open die antwoorden en noteer welke pagina’s de zoekopdracht vond, en of er een van u bij zit',
  'analyze_fanout_gap.doneWhen':
    'U weet welke pagina’s AI vindt voor {query}, en of er een van u bij zit.',

  'prioritize_targets.search.title': 'Begin met de zoekopdracht {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'U hebt de volgorde waarin u de zoekopdrachten aanpakt.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'AI noemt u in {now}% van de antwoorden in {region}, tegenover {before}% in {best}',
  'place.platformGap':
    '{platform} noemt of citeert u bij {now}% van uw prompts, tegenover {before}% bij {best}',
  'place.platformFall':
    '{platform} noemde u de week ervoor in {before}% van de antwoorden, en deze week in {now}%',
  'paid.figure':
    'Uw Google Ads-uitgaven aan de zoektermen van deze prompt stegen de afgelopen 30 dagen van {before} naar {now}',
  'paid.clicks': {
    one: 'Die advertenties kregen {n} klik',
    other: 'Die advertenties kregen {n} klikken',
  },
  'paid.terms': 'De zoektermen: {terms}',
  'analyze_country_gap.title': 'Bekijk waarom AI u minder noemt in {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Begin met de prompts die AI in {region} beantwoordt zonder u te noemen: {list}',
  'analyze_country_gap.how.compare':
    'Vergelijk de antwoorden erop in {region} en {bestRegion}: noteer welke bronnen en merken elk antwoord citeert',
  'analyze_country_gap.how.cited':
    'Noteer de bronnen en merken die de antwoorden in {region} citeren',
  'analyze_country_gap.how.local':
    'Controleer of uw pagina’s aansluiten bij {region}: lokale prijzen, levering, talen en voorbeelden',
  'analyze_country_gap.doneWhen':
    'U weet wat de antwoorden in {region} citeren dat uw pagina’s niet behandelen.',
  'validate_country_visibility.title': 'Controleer of AI u vaker noemt in {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'Wacht twee weken nadat uw wijzigingen live staan',
  'validate_country_visibility.how.compare':
    'Vergelijk met het moment waarop de actie werd geopend: {figure}',
  'validate_country_visibility.doneWhen':
    'AI-antwoorden in {region} noemen u vaker dan toen de actie werd geopend.',
  'validate_country_visibility.doneWhen.more':
    'Meer dan {rateNow}% van de AI-antwoorden in {region} noemt u.',
  'validate_platform_visibility.how.compare':
    'Vergelijk met het moment waarop de actie werd geopend: {figure}',
  'review_paid_overlap.title': 'Bekijk uw Google Ads-uitgaven voor {paidPrompt}',
  'review_paid_overlap.where': 'Advertenties',
  'review_paid_overlap.how.check':
    'AI-antwoorden noemen u hiervoor al bovenaan: controleer of de advertenties verkopen opleveren die deze antwoorden niet opleveren',
  'review_paid_overlap.how.decide':
    'Verlaag de biedingen of pauzeer de zoektermen twee weken, en volg uw verkopen',
  'review_paid_overlap.doneWhen':
    'U hebt besloten de uitgaven voor {paidPrompt} te behouden, te verlagen of te pauzeren.',
  'check_product_prices.title': 'Controleer de prijs van {products}',
  'check_product_prices.where': 'Je winkel en productfeed',
  'check_product_prices.how.product': '{product}: AI toont {shown}, je catalogus zegt {price}',
  'check_product_prices.how.page':
    'Open de productpagina en controleer of de getoonde prijs en die in de gestructureerde data gelijk zijn aan je catalogus',
  'check_product_prices.how.feed':
    'Controleer dezelfde prijs in je productfeed of merchantaccount en laat die opnieuw inlezen als hij oud is',
  'check_product_prices.doneWhen':
    'De productpagina, de gestructureerde data en je feed geven dezelfde prijs voor {products}.',
  'link_in_stock_products.title': 'Link {products} naar producten op voorraad',
  'link_in_stock_products.where': 'De pagina’s van de uitverkochte producten',
  'link_in_stock_products.how.product':
    '{product} (AI-antwoorden in 7 dagen: {n}): voeg een link toe naar een vergelijkbaar product op voorraad',
  'link_in_stock_products.how.link':
    '{product} (AI-antwoorden in 7 dagen: {n}): voeg links toe naar {links}',
  'link_in_stock_products.how.back':
    'Komt een product terug, zet dan op de pagina wanneer en werk je feed bij zodra het op voorraad is',
  'link_in_stock_products.doneWhen':
    'De pagina van {products} linkt naar een product op voorraad, of het product is weer op voorraad.',
};
