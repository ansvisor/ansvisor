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

  'optimize_content.pageOnly.title': 'Werk {page} bij zodat AI de pagina kan citeren',
  'optimize_content.pageOnly.how.open': 'Open {url}',
  'optimize_content.pageOnly.how.answer':
    'Zet bovenaan een direct antwoord van twee zinnen op de hoofdvraag van de pagina',
  'optimize_content.pageOnly.how.faq':
    'Voeg een korte FAQ toe met de vragen die kopers erover stellen',
  'optimize_content.pageOnly.how.publish': 'Publiceer de wijziging',
  'optimize_content.pageOnly.doneWhen':
    '{page} opent met een direct antwoord en de FAQ staat live.',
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
};
