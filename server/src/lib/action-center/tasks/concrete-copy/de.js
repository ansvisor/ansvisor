/** Concrete tasks' words in German (en.js has the keys). */
export default {
  'quote.open': '„',
  'quote.close': '“',
  'list.separator': ', ',
  'list.last': ' und ',
  'subject.more': {
    one: '{q} und {n} verwandter Prompt',
    other: '{q} und {n} verwandte Prompts',
  },
  'engines.any': 'KI-Engines',
  on: ' in {platforms}',
  answers: 'KI-Antworten auf {q}{on}',

  'analyze_competitor_visibility.title':
    'Prüfen, wo {competitor} für {subject} vor Ihnen genannt wird',
  'analyze_competitor_visibility.how.open': 'Die KI-Antworten auf {q}{on} öffnen',
  'analyze_competitor_visibility.how.mark':
    'Jede Antwort markieren, die {competitor} nennt und Sie nicht',
  'analyze_competitor_visibility.how.pages':
    'Die Seiten notieren, die neben {competitor} zitiert werden',
  'analyze_competitor_visibility.doneWhen':
    'Sie können die Antworten auf {q} auflisten, die {competitor} nennen und Sie nicht.',

  'analyze_ai_responses.title': 'Lesen, wie {engines} auf {subject} antworten',
  'analyze_ai_responses.how.open': 'Jede Antwort auf {q}{on} öffnen',
  'analyze_ai_responses.how.brands':
    'Die Marken notieren, die jede Antwort nennt, in ihrer Reihenfolge',
  'analyze_ai_responses.how.pages': 'Die Seiten notieren, die jede Antwort zitiert',
  'analyze_ai_responses.doneWhen':
    'Sie wissen, wen jede Antwort auf {q} nennt und welche Seiten sie zitiert.',

  'analyze_competitor_content.title.rivalPage':
    'Die zitierte Seite {rivalPage} von {competitor} für {q} mit Ihrer vergleichen',
  'analyze_competitor_content.title':
    'Vergleichen, was {competitor} zu {q} veröffentlicht, mit Ihrer Seite',
  'analyze_competitor_content.how.openRivalPage': '{url} öffnen',
  'analyze_competitor_content.how.openCited':
    'Die Seiten öffnen, die KI für {competitor} bei {q} zitiert',
  'analyze_competitor_content.how.list':
    'Auflisten, was sie beantwortet und Ihre Seite nicht: Fakten, Vergleiche, Preise, FAQs',
  'analyze_competitor_content.how.keep':
    'Die drei Punkte festhalten, die es wert sind, auf Ihre eigene Seite zu kommen',
  'analyze_competitor_content.doneWhen':
    'Sie haben drei Punkte, die {competitor} abdeckt und Ihre Seite nicht.',

  'analyze_citations.title': 'Die Seiten auflisten, die KI für {subject} zitiert{cited}',
  'analyze_citations.how.open': 'Die Zitierungen in den Antworten für {subject} öffnen',
  'analyze_citations.how.whose':
    'Notieren, welche zitierten Seiten Ihnen, einem Mitbewerber oder Dritten gehören',
  'analyze_citations.how.top': 'Notieren, was die am häufigsten zitierte Seite abdeckt',
  'analyze_citations.doneWhen':
    'Sie wissen, welche Seiten zitiert werden, wem sie gehören und ob Ihre dabei ist.',

  'identify_content_gaps.title.page': 'Herausfinden, was {page} fehlt, um {subject} zu beantworten',
  'identify_content_gaps.title':
    'Herausfinden, was Ihrer Website fehlt, um {subject} zu beantworten',
  'identify_content_gaps.how.ask':
    '{q} so stellen, wie es ein Käufer tun würde, und die Fragen darin notieren',
  'identify_content_gaps.how.check.page': 'Prüfen, welche davon {page} beantwortet',
  'identify_content_gaps.how.check': 'Prüfen, welche davon Ihre Seiten beantworten',
  'identify_content_gaps.how.list': 'Die auflisten, die noch keine Seite Ihrer Website beantwortet',
  'identify_content_gaps.doneWhen':
    'Sie haben eine kurze Liste der Fragen in {q}, die Ihre Website nicht beantwortet.',
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Die Fragen finden, die auf {pages} unbeantwortet bleiben',
  'identify_content_gaps.pages.how.checks':
    'In den Website-Audit-Ergebnissen für {first} lesen, was diese Prüfungen gefunden haben: {checks}',
  'identify_content_gaps.pages.how.audit':
    'In den Website-Audit-Ergebnissen für {first} lesen, was die Inhaltsprüfungen gefunden haben',
  'identify_content_gaps.pages.how.list':
    'Die Fragen auflisten, die jede Seite beantworten sollte, aber nicht beantwortet, dann mit den anderen genauso verfahren',
  'identify_content_gaps.pages.doneWhen':
    'Sie haben die Fragen, die auf {pages} jeweils zu beantworten sind.',

  'optimize_content.pageOnly.title': '{page} aktualisieren, damit KI die Seite zitieren kann',
  'optimize_content.pageOnly.how.open': '{url} öffnen',
  'optimize_content.pageOnly.how.answer':
    'Oben eine direkte Antwort in zwei Sätzen auf die Hauptfrage der Seite einfügen',
  'optimize_content.pageOnly.how.faq':
    'Eine kurze FAQ mit den Fragen hinzufügen, die Käufer dazu stellen',
  'optimize_content.pageOnly.how.publish': 'Die Änderung veröffentlichen',
  'optimize_content.pageOnly.doneWhen':
    '{page} beginnt mit einer direkten Antwort, und die FAQ ist live.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': '{pages} aktualisieren, damit KI sie zitieren kann',
  'optimize_content.pages.how.first':
    '{first} öffnen und die Frage, um die es dort geht, in den ersten zwei Sätzen beantworten',
  'optimize_content.pages.how.others':
    'Auf den anderen Seiten genauso vorgehen, dann die Änderungen veröffentlichen',
  'optimize_content.pages.doneWhen':
    'Jede der Seiten {pages} beginnt mit einer direkten Antwort und hat eine FAQ.',
  'optimize_content.title.page': '{page} aktualisieren, um {subject} zu beantworten',
  'optimize_content.title': 'Die Seite aktualisieren, die {subject} beantworten soll',
  'optimize_content.how.answer': 'Im ersten Absatz der Seite eine direkte Antwort auf {q} geben',
  'optimize_content.how.faq':
    'Die Fakten, die zitierte Seiten nennen und Ihrer fehlen, als kurze FAQ ergänzen',
  'optimize_content.how.compare': 'Klar sagen, wie Sie im Vergleich zu {competitor} abschneiden',
  'optimize_content.how.publish': 'Die Änderung veröffentlichen',
  'optimize_content.doneWhen.page':
    '{page} beantwortet {q} im ersten Absatz, und die Änderung ist live.',
  'optimize_content.doneWhen':
    'Die Seite beantwortet {q} im ersten Absatz, und die Änderung ist live.',

  'refresh_content.title.subject': '{page} für {subject} auffrischen',
  'refresh_content.title': '{page} auffrischen',
  'refresh_content.how.open': '{url} öffnen',
  'refresh_content.how.facts': 'Veraltete Fakten, Preise und Daten aktualisieren',
  'refresh_content.how.answer': 'Eine direkte Antwort auf {q} ergänzen',
  'refresh_content.how.changes': 'Ergänzen, was sich seit dem Verfassen geändert hat',
  'refresh_content.how.publish': 'Mit einem neuen „Aktualisiert“-Datum veröffentlichen',
  'refresh_content.doneWhen':
    '{page} zeigt die Fakten dieses Jahres und ein neues „Aktualisiert“-Datum.',

  'create_content_brief.title.work': 'Briefing für {work} erstellen',
  'create_content_brief.title': 'Briefing für eine neue Seite erstellen, die {subject} beantwortet',
  'create_content_brief.how.prompt': 'Zuerst den Prompt nennen, den sie beantwortet: {q}',
  'create_content_brief.how.questions':
    'Die Fragen auflisten, die sie beantworten muss, aus den KI-Antworten und den Seiten, die sie zitieren',
  'create_content_brief.how.competitor':
    'Notieren, was die Seiten von {competitor} abdecken, um es besser abzudecken',
  'create_content_brief.how.beat': 'Die Seiten notieren, die sie übertreffen muss',
  'create_content_brief.doneWhen':
    'Das Briefing nennt den Prompt, die zu beantwortenden Fragen und die zu übertreffenden Seiten.',

  'create_content_draft.title.work': 'Entwurf für {work} schreiben',
  'create_content_draft.title': 'Entwurf einer neuen Seite schreiben, die {subject} beantwortet',
  'create_content_draft.how.brief': 'Auf Grundlage des Briefings schreiben',
  'create_content_draft.how.answer': '{q} im ersten Absatz beantworten',
  'create_content_draft.how.faq': 'Eine kurze FAQ zu den verwandten Fragen hinzufügen',
  'create_content_draft.doneWhen':
    'Ein Entwurf beantwortet {q} im ersten Absatz und ist bereit zur Veröffentlichung.',

  'strengthen_entity_content.title': 'Auf Ihren Seiten klar sagen, was Sie für {subject} anbieten',
  'strengthen_entity_content.where': 'Ihre Über-uns- und Produktseiten',
  'strengthen_entity_content.how.check':
    'Prüfen, wie Ihre Über-uns- und Produktseiten beschreiben, was Sie für {q} anbieten',
  'strengthen_entity_content.how.same':
    'Auf jeder Seite denselben Markennamen, dieselbe Kategorie und dieselben Aussagen verwenden',
  'strengthen_entity_content.how.facts':
    'Die Fakten ergänzen, die KI-Antworten über andere wiederholen und über Sie weglassen',
  'strengthen_entity_content.doneWhen':
    'Ihre Über-uns- und Produktseiten nennen mit denselben Worten, was Sie für {q} anbieten.',

  'add_internal_links.title': 'Von verwandten Seiten auf {page} verlinken',
  'add_internal_links.how.find.subject': 'Zwei oder drei Ihrer Seiten über {subject} finden',
  'add_internal_links.how.find': 'Zwei oder drei Ihrer Seiten zum selben Thema finden',
  'add_internal_links.how.link':
    'Auf jeder einen Link zu {page} einfügen, mit Worten, die sagen, was sie beantwortet',
  'add_internal_links.doneWhen': 'Mindestens zwei verwandte Seiten verlinken auf {page}.',
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Mit Ihren Seiten zum selben Thema beginnen: {from}',
  'add_internal_links.pages.title': 'Von verwandten Seiten auf {pages} verlinken',
  'add_internal_links.pages.how.find':
    'Zwei oder drei Ihrer Seiten zum selben Thema wie {first} finden',
  'add_internal_links.pages.how.each': 'Mit jeder der anderen Seiten genauso verfahren',
  'add_internal_links.pages.doneWhen':
    'Auf jede der Seiten {pages} verlinken mindestens zwei verwandte Seiten.',

  'publish_content.title.page': 'Die Aktualisierung von {page} veröffentlichen',
  'publish_content.title.work': '{work} veröffentlichen',
  'publish_content.title': 'Die Seite veröffentlichen, die {subject} beantwortet',
  'publish_content.how.publish': 'Die Änderung veröffentlichen',
  'publish_content.how.check': 'Die Live-Seite öffnen und prüfen, ob der neue Text da ist',
  'publish_content.doneWhen.page': '{page} zeigt den neuen Text live.',
  'publish_content.doneWhen': 'Die neue Seite ist live.',

  'validate_ai_visibility.title': 'Prüfen, ob {engines} Sie für {subject} nennen',
  'validate_ai_visibility.how.open': 'Nach den nächsten Durchläufen die Antworten auf {q} öffnen',
  'validate_ai_visibility.how.note': 'Notieren, auf welchen Plattformen Sie jetzt genannt werden',
  'validate_ai_visibility.doneWhen':
    'Mehr Antworten auf {q} nennen Sie als beim Öffnen der Aktion.',

  'validate_competitive_gap.title': 'Den Abstand zu {competitor} für {subject} prüfen',
  'validate_competitive_gap.how.open': 'Nach den nächsten Durchläufen die Antworten auf {q} öffnen',
  'validate_competitive_gap.how.count':
    'Die Antworten zählen, die {competitor} nennen, und die, die Sie nennen',
  'validate_competitive_gap.doneWhen':
    'Sie werden in ebenso vielen Antworten auf {q} genannt wie {competitor}.',

  'validate_platform_visibility.title.subject': 'Prüfen, ob {platform} Sie für {subject} nennt',
  'validate_platform_visibility.title': 'Prüfen, ob {platform} Sie wieder nennt',
  'validate_platform_visibility.where.subject': 'Antworten von {platform} auf {q}',
  'validate_platform_visibility.how.open':
    'Nach den nächsten Durchläufen die Antworten von {platform} öffnen',
  'validate_platform_visibility.how.note': 'Notieren, ob Sie genannt werden',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} nennt Sie für {q} so oft wie vor dem Rückgang.',
  'validate_platform_visibility.doneWhen': '{platform} nennt Sie so oft wie vor dem Rückgang.',

  'validate_citations.title': 'Prüfen, ob KI {page} für {subject} zitiert',
  'validate_citations.how.open':
    'Nach den nächsten Durchläufen die Zitierungen in den Antworten für {subject} öffnen',
  'validate_citations.how.look': 'Nach {page} suchen',
  'validate_citations.doneWhen': 'Mindestens eine Antwort auf {q} zitiert {page}.',

  'validate_mentions.title': 'Prüfen, ob Antworten für {subject} Sie wieder erwähnen',
  'validate_mentions.how.open': 'Nach den nächsten Durchläufen die Antworten auf {q} öffnen',
  'validate_mentions.how.note': 'Notieren, ob Sie genannt werden',
  'validate_mentions.doneWhen': 'Antworten auf {q} nennen Sie wieder.',

  'measure_action_outcome.title': 'Das Ergebnis für {subject} messen',
  'measure_action_outcome.how.wait': 'Zwei Wochen Durchläufe nach der Änderung abwarten',
  'measure_action_outcome.how.compare':
    'Ihre Sichtbarkeit bei diesen Prompts mit dem Stand beim Öffnen der Aktion vergleichen',
  'measure_action_outcome.doneWhen':
    'Ihre Sichtbarkeit bei diesen Prompts ist höher als beim Öffnen der Aktion.',

  'analyze_prompt_gap.title': 'Herausfinden, warum Sie in Antworten für {subject} fehlen',
  'analyze_prompt_gap.how.open': 'Die Antworten auf {q}{on} öffnen',
  'analyze_prompt_gap.how.note': 'Die Marken und Seiten notieren, die statt Ihnen genannt werden',
  'analyze_prompt_gap.doneWhen':
    'Sie wissen, wen Antworten auf {q} statt Ihnen nennen und welche Seiten sie zitieren.',

  'map_prompts_to_content.title': 'Die Seite wählen, die {subject} beantworten soll',
  'map_prompts_to_content.how.search': 'Ihre Website nach Seiten über {q} durchsuchen',
  'map_prompts_to_content.how.pick':
    'Die Seite wählen, die der Frage am nächsten kommt, oder notieren, dass keine passt',
  'map_prompts_to_content.doneWhen':
    'Eine Seite ist gewählt, um {q} zu beantworten, oder eine neue wird gebraucht.',

  'analyze_visibility_change.title': 'Sehen, was sich in den Antworten für {subject} geändert hat',
  'analyze_visibility_change.how.compare':
    'Die Antworten auf {q} dieser Woche mit denen der letzten Woche vergleichen',
  'analyze_visibility_change.how.note':
    'Notieren, wer hinzugekommen oder weggefallen ist und welche Seiten jetzt zitiert werden',
  'analyze_visibility_change.doneWhen':
    'Sie können sagen, was sich in den Antworten auf {q} geändert hat und warum.',

  'analyze_mention_context.title': 'Die Antworten für {subject} lesen, die Sie nicht mehr nennen',
  'analyze_mention_context.how.open': 'Die Antworten auf {q}{on} öffnen',
  'analyze_mention_context.how.note':
    'Notieren, wer an Ihrer Stelle genannt wird und welche Seiten zitiert werden',
  'analyze_mention_context.doneWhen': 'Sie wissen, wen Antworten auf {q} an Ihrer Stelle nennen.',

  'analyze_platform_gap.title.subject':
    'Herausfinden, warum {platform} Sie für {subject} nicht mehr nennt',
  'analyze_platform_gap.title': 'Herausfinden, wo {platform} Sie nicht mehr nennt',
  'analyze_platform_gap.where.subject': 'Antworten von {platform} auf {q}',
  'analyze_platform_gap.how.open.subject': 'Die Antworten von {platform} auf {q} öffnen',
  'analyze_platform_gap.how.open': 'Die Antworten von {platform} öffnen',
  'analyze_platform_gap.how.compare':
    'Sie mit denen einer anderen Plattform vergleichen, die Sie noch nennt',
  'analyze_platform_gap.how.pages': 'Die Seiten notieren, die jede zitiert',
  'analyze_platform_gap.doneWhen': 'Sie wissen, welche Seiten {platform} statt Ihrer zitiert.',

  'identify_target_pages.title.page':
    'Bestätigen, dass {page} die Seite ist, die für {subject} gewinnt',
  'identify_target_pages.title': 'Ihre Seite finden, die für {subject} gewinnt',
  'identify_target_pages.how.open': 'Die Zitierungen in den Antworten für {subject} öffnen',
  'identify_target_pages.how.find':
    'Herausfinden, welche Ihrer Seiten zitiert wird oder einer Zitierung am nächsten ist',
  'identify_target_pages.doneWhen': 'Sie haben die eine Seite, auf der Sie für {q} aufbauen.',

  'analyze_winning_pages.title':
    'Sehen, was die Seiten gemeinsam haben, die KI für {subject} zitiert',
  'analyze_winning_pages.how.open':
    'Die Seiten öffnen, die in den Antworten für {subject} zitiert werden',
  'analyze_winning_pages.how.note':
    'Notieren, was sie gemeinsam haben: eine direkte Antwort, eine Liste, eine Tabelle, ein Datum',
  'analyze_winning_pages.doneWhen':
    'Sie haben die zwei oder drei Dinge, die die zitierten Seiten gemeinsam haben.',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2; en.js explains the values).
  'prompts.more': {
    one: '{list} und {n} weiterer',
    other: '{list} und {n} weitere',
  },
  'path.guides': 'ratgeber',
  'path.compare': 'vergleich',
  'path.glossary': 'glossar',
  'path.help': 'hilfe',
  'path.resources': 'ressourcen',
  'newPage.where': 'Neue Seite · vorgeschlagene Adresse {path}',
  'newPage.why': 'Noch beantwortet keine Ihrer Seiten diese Prompts.',
  'newPage.why.closest':
    'Noch beantwortet keine Ihrer Seiten diese Prompts. Am nächsten kommt {closest}: Prüfen Sie diese Seite zuerst.',
  'newPage.why.folder': 'Ihre Website legt solche Seiten unter {folder} ab.',

  'analyze_topic_gap.title': 'Sehen, bei welchen Prompts in {topic} Sie fehlen',
  'analyze_topic_gap.where': 'Der Tab „Betroffen“ dieser Aktion, unter {topic}',
  'analyze_topic_gap.how.open':
    'Für jeden Prompt ablesen, an wie vielen Tagen Sie auf jeder Plattform gesehen wurden',
  'analyze_topic_gap.how.cited': 'Die Websites notieren, die an Ihrer Stelle zitiert werden',
  'analyze_topic_gap.how.mark': 'Die Prompts markieren, bei denen Sie nie gesehen werden',
  'analyze_topic_gap.doneWhen':
    'Sie wissen, bei welchen Prompts in {topic} Sie fehlen und wer stattdessen zitiert wird.',

  'cluster_prompts.title': '{subject} nach der Frage gruppieren, die sie stellen',
  'cluster_prompts.how.group':
    'Die Prompts zusammenfassen, die eine einzige Antwort abdeckt: {list}',
  'cluster_prompts.how.heading': 'Jeder Gruppe eine Überschrift auf der Seite geben',
  'cluster_prompts.doneWhen': {
    one: 'Der Prompt steht unter einer Überschrift.',
    other: 'Jeder der {n} Prompts steht unter einer Überschrift.',
  },

  'identify_new_content_need.title': 'Bestätigen, dass keine Ihrer Seiten {subject} beantwortet',
  'identify_new_content_need.how.closest':
    'Ihre thematisch nächste Seite {closestUrl} öffnen und prüfen, ob sie {q} beantwortet',
  'identify_new_content_need.how.search':
    'Ihre Website nach einer Seite durchsuchen, die {q} beantwortet',
  'identify_new_content_need.how.instead':
    'Falls es eine gibt, diese aktualisieren, statt eine neue Seite zu schreiben',
  'identify_new_content_need.doneWhen.path':
    'Eine neue Seite unter {path} ist bestätigt, oder stattdessen ist eine bestehende Seite gewählt.',
  'identify_new_content_need.doneWhen':
    'Eine neue Seite ist bestätigt, oder stattdessen ist eine bestehende Seite gewählt.',

  'create_content_brief.title.newPage':
    'Briefing für die neue Seite {path} erstellen, die {subject} beantwortet',
  'create_content_brief.how.headings': 'Jeden Prompt zu einer Überschrift machen: {list}',
  'create_content_brief.how.structure.comparison':
    'Eine Tabelle planen, die die Optionen vergleicht, nach denen diese Prompts fragen',
  'create_content_brief.how.structure.best_of':
    'Eine Rangliste planen, mit einer einzeiligen Begründung für jede Wahl',
  'create_content_brief.how.structure.guide':
    'Die Schritte der Reihe nach planen, jeden mit einer eigenen Überschrift',
  'create_content_brief.how.structure.definition':
    'Mit einer Definition in zwei Sätzen beginnen, dann die Details',
  'create_content_brief.how.structure.buying_guide':
    'Die Auswahl Kriterium für Kriterium planen, mit den Produkten, die jeweils passen',

  'create_content_draft.how.answerEach':
    'Unter jeder Überschrift deren Prompt in den ersten 40–60 Wörtern beantworten',
  'create_content_draft.how.proof.ecommerce':
    'Die Produkte zeigen, die zu jedem Prompt passen, mit Preis und dem ausschlaggebenden Merkmal',
  'create_content_draft.how.proof.b2b':
    'Sagen, für wen jede Antwort gedacht ist und was es kostet, und ein Kundenbeispiel nennen',
  'create_content_draft.how.proof.b2c':
    'Sagen, was es kostet, wo es verfügbar ist und wie man bucht oder sich anmeldet',
  'create_content_draft.how.proof.app': 'Jeden Schritt in Ihrer App mit einem Screenshot zeigen',
  'create_content_draft.how.proof.none':
    'Jede Antwort mit einem Fakt, einer Zahl oder einem Beispiel belegen',
  'create_content_draft.doneWhen.newPage':
    'Der Entwurf für {path} beantwortet {list}, jeweils unter einer eigenen Überschrift.',
  'create_content_draft.doneWhen.list':
    'Ein Entwurf beantwortet {list}, jeweils unter einer eigenen Überschrift, und ist bereit zur Veröffentlichung.',

  'add_internal_links.newPage.title': 'Von {closest} auf die neue Seite {path} verlinken',
  'add_internal_links.newPage.how.open': '{closestUrl} öffnen',
  'add_internal_links.newPage.how.link':
    'Einen Link zu {path} auf Wörter setzen, die {topic} benennen',
  'add_internal_links.newPage.doneWhen': '{closest} verlinkt auf {path}.',

  'publish_content.title.newPage': '{path} veröffentlichen',
  'publish_content.how.track': {
    one: 'Den zugehörigen Prompt weiter tracken',
    other: 'Die {n} zugehörigen Prompts weiter tracken',
  },
  'publish_content.doneWhen.newPage': '{path} ist live und beantwortet {list}.',

  'optimize_content.how.answerEach':
    '{list} jeweils unter einer eigenen Überschrift in den ersten Sätzen beantworten',

  'validate_topic_sov.title': 'Die Prompts in {topic} nach der Änderung erneut prüfen',
  'validate_topic_sov.where': 'Der Tab „Betroffen“ dieser Aktion, unter {topic}',
  'validate_topic_sov.how.wait': 'Zwei Wochen Durchläufe abwarten, nachdem die Seite live ist',
  'validate_topic_sov.how.compare':
    'Für jeden Prompt die Tage, an denen Sie auf jeder Plattform gesehen wurden, mit heute vergleichen',
  'validate_topic_sov.doneWhen':
    'Sie werden bei den Prompts in {topic} häufiger gesehen als beim Öffnen der Aktion.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} und {n} weitere',
    other: '{list} und {n} weitere',
  },
  'identify_target_pages.pages.title': 'Die zu bearbeitenden Seiten bestätigen: {pages}',
  'identify_target_pages.pages.how.open': '{pages} öffnen',
  'identify_target_pages.pages.how.age': {
    one: 'Die älteste wurde zuletzt vor {n} Tag aktualisiert',
    other: 'Die älteste wurde zuletzt vor {n} Tagen aktualisiert',
  },
  'identify_target_pages.pages.how.drop':
    'Seiten weglassen, die es nicht mehr gibt oder die keine Rolle mehr spielen',
  'identify_target_pages.pages.doneWhen': 'Sie haben die Liste der zu ändernden Seiten.',

  'analyze_site_audit.title': 'Die Website-Audit-Ergebnisse für {pages} öffnen',
  'analyze_site_audit.where': 'Website-Audit, Seite für Seite',
  'analyze_site_audit.how.open':
    'Das letzte Audit von {first} öffnen, dann das jeder weiteren Seite',
  'analyze_site_audit.how.checks': 'Notieren, wo jede dieser Prüfungen fehlschlägt: {checks}',
  'analyze_site_audit.how.list':
    'Jede fehlgeschlagene Prüfung und die Seite notieren, auf der sie fehlschlägt',
  'analyze_site_audit.doneWhen': 'Sie wissen, was auf {pages} jeweils fehlschlägt.',

  'prioritize_targets.pages.title': '{pages} nach Wichtigkeit ordnen, die wichtigste zuerst',
  'prioritize_targets.pages.how.visits':
    'Mit den Seiten beginnen, die KI-Antworten zitieren oder auf die sie Besuche lenken',
  'prioritize_targets.pages.how.checks':
    'Dann die Seiten, die die meisten Prüfungen nicht bestehen',
  'prioritize_targets.pages.doneWhen': 'Sie haben die Reihenfolge, in der Sie {pages} bearbeiten.',

  'fix_technical_issue.title': 'Die fehlgeschlagenen Prüfungen auf {pages} beheben',
  'fix_technical_issue.how.checks': '{checks} beheben, beginnend mit {first}',
  'fix_technical_issue.how.each':
    'Das Audit jeder Seite öffnen und beheben, was fehlschlägt, beginnend mit {first}',
  'fix_technical_issue.how.live': 'Die Änderungen veröffentlichen',
  'fix_technical_issue.doneWhen': 'Die Korrekturen sind auf {pages} live.',

  'fix_crawler_access.title.bots': '{bots} das Crawlen von {pages} erlauben',
  'fix_crawler_access.title': 'KI-Crawlern den Zugriff auf {pages} ermöglichen',
  'fix_crawler_access.how.robots': 'In {robots} die Disallow-Regeln für {bots} entfernen',
  'fix_crawler_access.how.robotsAny': '{robots} auf Regeln prüfen, die KI-Crawler aussperren',
  'fix_crawler_access.how.firewall':
    'Die Verantwortlichen für Ihre Firewall oder Ihr CDN bitten, {firewall} durchzulassen',
  'fix_crawler_access.how.check': '{first} ohne Anmeldung öffnen und prüfen, ob die Seite lädt',
  'fix_crawler_access.doneWhen.bots': 'Für {bots} ist das Crawlen von {pages} möglich.',
  'fix_crawler_access.doneWhen': 'KI-Crawler können {pages} erreichen.',

  'fix_structured_data.title': 'Die strukturierten Daten auf {pages} korrigieren',
  'fix_structured_data.how.types':
    'Das vorhandene Markup für {types} auf den Seiten behalten und gültig machen',
  'fix_structured_data.how.add':
    'JSON-LD hinzufügen, das sagt, was jede Seite ist, etwa Organization, Product, Article oder FAQPage',
  'fix_structured_data.how.checks': 'Beheben, was das Website-Audit meldet: {checks}',
  'fix_structured_data.how.test': '{first} mit Googles Rich-Results-Test prüfen',
  'fix_structured_data.doneWhen': 'Jede der Seiten {pages} hat gültige strukturierte Daten.',

  'fix_canonical.title': 'Das Canonical-Tag auf {pages} korrigieren',
  'fix_canonical.how.missing':
    'Auf {first} ein Canonical-Tag einfügen, das auf {firstUrl} verweist',
  'fix_canonical.how.invalid':
    'Das Canonical-Tag auf {first} ist fehlerhaft: es auf {firstUrl} setzen',
  'fix_canonical.how.other_host':
    'Das Canonical-Tag auf {first} verweist auf {canonical}, eine andere Website: es auf {firstUrl} setzen',
  'fix_canonical.how.redirect.to':
    'Das Canonical-Tag auf {first} verweist auf eine Weiterleitung: es auf {to} setzen, wo sie endet',
  'fix_canonical.how.redirect':
    'Das Canonical-Tag auf {first} verweist auf eine Weiterleitung: es auf die Seite setzen, auf der sie endet',
  'fix_canonical.how.noindex':
    'Das Canonical-Tag auf {first} verweist auf {canonical}, eine noindex-Seite: es auf {firstUrl} setzen',
  'fix_canonical.how.not_found':
    'Das Canonical-Tag auf {first} verweist auf {canonical}, eine Adresse, die es nicht gibt: es auf {firstUrl} setzen',
  'fix_canonical.how.error_status':
    'Das Canonical-Tag auf {first} verweist auf {canonical}, eine Adresse, die einen Fehler liefert: es auf {firstUrl} setzen',
  'fix_canonical.how.point': 'Das Canonical-Tag auf {first} auf {firstUrl} setzen',
  'fix_canonical.how.others': 'Das Canonical-Tag auf den anderen Seiten genauso prüfen',
  'fix_canonical.doneWhen':
    'Jede der Seiten {pages} nennt sich selbst oder die Live-Seite, zu der sie gehört, als Canonical.',

  'fix_broken_target.title': 'Die zitierten Seiten reparieren, die nicht laden: {pages}',
  'fix_broken_target.how.status': 'KI-Besucher von {first} erhalten den Status {status}',
  'fix_broken_target.how.redirect':
    '{first} auf {redirect} weiterleiten, die nächstliegende funktionierende Seite',
  'fix_broken_target.how.restore':
    '{first} wiederherstellen oder auf die nächstliegende funktionierende Seite weiterleiten',
  'fix_broken_target.how.others': 'Mit den anderen Seiten genauso verfahren',
  'fix_broken_target.doneWhen':
    'Jede der Seiten {pages} lädt oder leitet auf eine funktionierende Seite weiter.',

  'analyze_entity_signals.title': 'Prüfen, wie Ihre Marke auf {pages} beschrieben wird',
  'analyze_entity_signals.how.open': '{first} öffnen und lesen, was dort über Ihre Marke steht',
  'analyze_entity_signals.how.compare':
    'Name, Beschreibung und Links mit Ihrer Über-uns-Seite vergleichen',
  'analyze_entity_signals.how.note': 'Notieren, was fehlt oder etwas anderes aussagt',
  'analyze_entity_signals.doneWhen': 'Sie haben eine Liste dessen, was auf {pages} zu ändern ist.',

  'analyze_internal_links.title': 'Die Links von Ihren anderen Seiten auf {pages} zählen',
  'analyze_internal_links.how.count': {
    one: '{first} hat {n} internen Link',
    other: '{first} hat {n} interne Links',
  },
  'analyze_internal_links.how.find': 'Verwandte Seiten finden, die noch nicht auf sie verlinken',
  'analyze_internal_links.how.from':
    'Prüfen, ob Ihre Seiten zum selben Thema auf {first} verlinken: {from}',
  'analyze_internal_links.doneWhen':
    'Sie wissen, welche Seiten auf {pages} jeweils verlinken sollten.',

  'validate_technical_fix.title': 'Das Website-Audit für {pages} erneut ausführen',
  'validate_technical_fix.where': 'Website-Audit',
  'validate_technical_fix.how.wait': 'Sobald die Änderungen live sind, jede Seite erneut prüfen',
  'validate_technical_fix.how.checks': 'Prüfen, ob diese jetzt bestanden werden: {checks}',
  'validate_technical_fix.doneWhen': 'Was fehlgeschlagen ist, ist auf {pages} jetzt erfolgreich.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Die KI-Besuche auf {pages} auswerten',
  'analyze_ai_traffic.where': 'KI-Referral-Traffic',
  'analyze_ai_traffic.how.fell': 'Die KI-Besuche auf {first} sind von {before} auf {now} gesunken',
  'analyze_ai_traffic.how.rose': 'Die KI-Besuche auf {first} sind von {before} auf {now} gestiegen',
  'analyze_ai_traffic.how.visits': {
    one: '{first} hatte in den letzten zwei Wochen {n} KI-Besuch',
    other: '{first} hatte in den letzten zwei Wochen {n} KI-Besuche',
  },
  'analyze_ai_traffic.how.sources': 'Die meisten kamen von {sources}',
  'analyze_ai_traffic.how.others': 'Prüfen, ob sich die anderen Seiten genauso entwickelt haben',
  'analyze_ai_traffic.doneWhen':
    'Sie wissen, wie sich die KI-Besuche auf {pages} verändert haben und woher sie kommen.',

  'analyze_ga4_outcomes.title': 'Sehen, was KI-Besucher auf {pages} tun',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{engaged} % der KI-Besuche auf {first} waren Sitzungen mit Interaktionen, gegenüber {siteEngaged} % auf der ganzen Website',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} hatte {n} Schlüsselereignis aus KI-Besuchen: {keyRate} pro 100 Besuche, gegenüber {siteKeyRate} auf der ganzen Website',
    other:
      '{first} hatte {n} Schlüsselereignisse aus KI-Besuchen: {keyRate} pro 100 Besuche, gegenüber {siteKeyRate} auf der ganzen Website',
  },
  'analyze_ga4_outcomes.how.path':
    'Notieren, wo KI-Besucher abspringen und was sie zuerst anklicken',
  'analyze_ga4_outcomes.doneWhen': 'Sie wissen, wo KI-Besucher auf {pages} aussteigen.',

  'improve_cta_path.title': 'KI-Besuchern auf {pages} einen klaren nächsten Schritt geben',
  'improve_cta_path.how.top':
    'Oben auf {first} auf den nächsten Schritt eines Besuchers verlinken, etwa ein Produkt, die Preise oder eine Anmeldung',
  'improve_cta_path.how.rate':
    'Den Website-Wert von {siteKeyRate} Schlüsselereignissen pro 100 Besuche anstreben: {first} hat {keyRate}',
  'improve_cta_path.how.others': 'Auf den anderen Seiten genauso vorgehen',
  'improve_cta_path.doneWhen':
    'Jede der Seiten {pages} zeigt KI-Besuchern, wohin es als Nächstes geht.',

  'validate_ai_traffic.title': 'Die KI-Besuche auf {pages} erneut prüfen',
  'validate_ai_traffic.where': 'KI-Referral-Traffic',
  'validate_ai_traffic.how.compare': {
    one: 'Mit dem {n} KI-Besuch vergleichen, den {first} jetzt hat',
    other: 'Mit den {n} KI-Besuchen vergleichen, die {first} jetzt hat',
  },
  'validate_ai_traffic.how.wait': 'Nach dem Livegang der Änderungen zwei Wochen abwarten',
  'validate_ai_traffic.doneWhen': 'Die KI-Besuche auf {pages} liegen über dem jetzigen Stand.',

  'validate_ga4.title': 'Die Schlüsselereignisse aus KI-Besuchen auf {pages} erneut prüfen',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Mit dem {n} Schlüsselereignis vergleichen, das {first} jetzt hat',
    other: 'Mit den {n} Schlüsselereignissen vergleichen, die {first} jetzt hat',
  },
  'validate_ga4.how.wait': 'Nach dem Livegang der Änderungen zwei Wochen abwarten',
  'validate_ga4.doneWhen':
    'Die Schlüsselereignisse aus KI-Besuchen auf {pages} liegen über dem jetzigen Stand.',

  'review_link_plan.title': 'Die vorgeschlagenen Links prüfen, beginnend mit {linkSource}',
  'review_link_plan.how.pair': 'Auf {linkSource} einen Link zu {linkTarget} einfügen',
  'review_link_plan.how.anchor': 'Einen Linktext wie {anchor} verwenden',
  'review_link_plan.how.reason.sells': 'Auf {linkTarget} finden Ihre Verkäufe statt',
  'review_link_plan.how.reason.converts':
    '{linkTarget} macht aus Besuchen besser Schlüsselereignisse als die meisten Ihrer Seiten',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} ist eine Seite, die verkauft, etwa die Preisseite',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} ist neu, und KI schickt noch keine Besuche dorthin',
  'review_link_plan.how.others': {
    one: 'Den anderen vorgeschlagenen Link genauso prüfen und weglassen, wenn er nicht passt',
    other:
      'Die {n} anderen vorgeschlagenen Links genauso prüfen und alle weglassen, die nicht passen',
  },
  'review_link_plan.doneWhen':
    'Sie haben die passenden vorgeschlagenen Links behalten und den Rest verworfen.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: '{competitor} hat {them} Erwähnung in KI-Antworten, Sie haben {you}',
    other: '{competitor} hat {them} Erwähnungen in KI-Antworten, Sie haben {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} wird in {them} Antwort zitiert, Sie in {you}',
    other: '{competitor} wird in {them} Antworten zitiert, Sie in {you}',
  },
  'rival.figure.rose': {
    one: 'Die Erwähnungen von {competitor} sind von {before} auf {now} gestiegen',
    other: 'Die Erwähnungen von {competitor} sind von {before} auf {now} gestiegen',
  },
  'rival.figure.surge':
    'Der Sichtbarkeitswert von {competitor} ist in einer Woche von {before} auf {now} gestiegen',
  'rival.figure.crossed':
    'Der Sichtbarkeitswert von {competitor} liegt bei {them} und damit über Ihrem Wert von {you}',
  'rival.lead':
    'In den Antworten auf {leadQ}{leadOn} wird {competitor} im Schnitt an Position {them} genannt, Sie an Position {you}',
  'rival.lead.absent':
    'In den Antworten auf {leadQ}{leadOn} wird {competitor} im Schnitt an Position {them} genannt, Sie werden nicht genannt',
  'rival.sources': {
    one: '{sources} wird in den Antworten, die {competitor} nennen und Sie nicht, am häufigsten zitiert',
    other:
      '{sources} werden in den Antworten, die {competitor} nennen und Sie nicht, am häufigsten zitiert',
  },
  'rival.cited':
    'Die Seite {rivalPage} von {competitor} wurde am {day} erstmals in den Antworten auf Ihre Prompts zitiert',
  'rival.changed': '{competitor} hat {rivalPage} am {day} geändert',
  'rival.changed.checks':
    '{competitor} hat {rivalPage} am {day} geändert und Folgendes ergänzt: {checks}',

  'analyze_competitor_visibility.title.rival': 'Prüfen, wo {competitor} vor Ihnen genannt wird',
  'analyze_competitor_visibility.where': 'Mitbewerber',
  'analyze_competitor_visibility.how.prompts':
    'Die Prompts öffnen, in denen {competitor} genannt wird und Sie nicht',
  'analyze_competitor_visibility.doneWhen.rival':
    'Sie können die Prompts auflisten, in denen {competitor} genannt wird und Sie nicht.',

  'analyze_competitor_content.title.rival': 'Die Seiten lesen, die KI für {competitor} zitiert',
  'analyze_competitor_content.title.rivalPageOnly':
    'Die zitierte Seite {rivalPage} von {competitor} lesen',
  'analyze_competitor_content.where': 'Mitbewerber',
  'analyze_competitor_content.how.openRival': 'Die Seiten öffnen, die KI für {competitor} zitiert',

  'validate_competitive_gap.title.rival': 'Den Abstand zu {competitor} erneut prüfen',
  'validate_competitive_gap.where': 'Mitbewerber',
  'validate_competitive_gap.how.wait': 'Zwei Wochen warten, nachdem Ihre Änderungen live sind',
  'validate_competitive_gap.how.compare':
    'Mit dem Stand beim Öffnen der Aktion vergleichen: {figure}',
  'validate_competitive_gap.doneWhen.rival':
    'Sie werden mindestens so oft genannt wie {competitor}.',

  'prioritize_targets.rival.title':
    'Mit {leadQ} beginnen, wo {competitor} den größten Vorsprung hat',
  'prioritize_targets.rival.where': 'Mitbewerber',
  'prioritize_targets.rival.how.others': {
    one: 'Danach den anderen Prompt, in dem dieser Mitbewerber vorne liegt',
    other:
      'Danach die {n} anderen Prompts, in denen dieser Mitbewerber vorne liegt, den größten Vorsprung zuerst',
  },
  'prioritize_targets.rival.doneWhen':
    'Sie haben die Reihenfolge, in der Sie die Prompts bearbeiten.',

  'analyze_competitor_citations.title':
    'Prüfen, welche Quellen {competitor} zitieren und Sie nicht',
  'analyze_competitor_citations.where': 'Zitierungen',
  'analyze_competitor_citations.how.open':
    'Die Antworten auf {q}{on} öffnen, die {competitor} nennen und Sie nicht',
  'analyze_competitor_citations.how.openRival':
    'Die Antworten öffnen, die {competitor} nennen und Sie nicht',
  'analyze_competitor_citations.how.note':
    'Notieren, wessen Seiten sie zitieren: eine Publikation, ein Bewertungsportal, ein Forum oder die eigenen Seiten von {competitor}',
  'analyze_competitor_citations.doneWhen':
    'Sie wissen, welche Quellen {competitor} zitieren und Sie nicht.',

  'identify_citation_gaps.title.sources':
    'Herausfinden, was in {sources} über {competitor} steht und über Sie nicht',
  'identify_citation_gaps.title': 'Die Quellen finden, die {competitor} zitieren und Sie nie',
  'identify_citation_gaps.where': 'Zitierungen',
  'identify_citation_gaps.how.each': 'In jeder Quelle die Seiten finden, die {competitor} nennen',
  'identify_citation_gaps.how.missing':
    'Notieren, was dort über {competitor} steht und über Sie nicht',
  'identify_citation_gaps.doneWhen':
    'Sie haben für jede Quelle die Seite, die {competitor} nennt, und was sie sagt.',

  'identify_target_sources.title':
    'Die Quellen wählen, die Sie zuerst gewinnen wollen, beginnend mit {source}',
  'identify_target_sources.how.first': {
    one: '{source} wird in {n} der {read} Antworten zitiert, die {competitor} nennen und Sie nicht',
    other:
      '{source} wird in {n} der {read} Antworten zitiert, die {competitor} nennen und Sie nicht',
  },
  'identify_target_sources.how.firstAny':
    '{source} wird in den Antworten, die {competitor} nennen und Sie nicht, am häufigsten zitiert',
  'identify_target_sources.how.others': 'Danach {others}',
  'identify_target_sources.how.kind':
    'Notieren, welche Art von Website jede Quelle ist: eine Publikation, ein Bewertungsportal, ein Forum oder ein Nachschlagewerk',
  'identify_target_sources.doneWhen':
    'Sie haben die Reihenfolge, in der Sie die Quellen bearbeiten.',

  'strengthen_reference_asset.title.page':
    '{page} zur Seite machen, die Quellen zu {q} zitieren können',
  'strengthen_reference_asset.title': 'Eine Seite schaffen, die Quellen zu {q} zitieren können',
  'strengthen_reference_asset.how.sources':
    'Die Fakten und Vergleiche ergänzen, für die {competitor} in {sources} zitiert wird',
  'strengthen_reference_asset.how.facts':
    'Fakten, Zahlen und Vergleiche ergänzen, die andere zitieren können',
  'strengthen_reference_asset.how.public':
    'Die Seite öffentlich, aktuell und leicht zitierbar halten, dann veröffentlichen',
  'strengthen_reference_asset.doneWhen.page':
    '{page} enthält Fakten, die eine Quelle zu {q} zitieren kann.',
  'strengthen_reference_asset.doneWhen':
    'Eine Ihrer Seiten enthält Fakten, die eine Quelle zu {q} zitieren kann.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: '{site} wird in {n} KI-Antwort auf Ihre Prompts zitiert, und diese Antwort nennt Sie nicht',
    other: '{site} wird in {n} KI-Antworten auf Ihre Prompts zitiert, und keine davon nennt Sie',
  },
  'source.figure.rival': {
    one: '{site} wird in {n} KI-Antwort auf Ihre Prompts zitiert; diese Antwort nennt einen Mitbewerber, nicht Sie',
    other:
      '{site} wird in {n} KI-Antworten auf Ihre Prompts zitiert; keine nennt Sie, und {rivalOnly} nennen einen Mitbewerber',
  },
  'source.figure.rare': {
    one: '{site} wird in {n} KI-Antwort auf Ihre Prompts zitiert, und Sie werden in {withBrand} genannt',
    other:
      '{site} wird in {n} KI-Antworten auf Ihre Prompts zitiert, und Sie werden in {withBrand} davon genannt',
  },
  'source.rival': {
    one: '{competitor} wird in {n} der {read} neuesten Antworten genannt, die {site} zitieren',
    other: '{competitor} wird in {n} der {read} neuesten Antworten genannt, die {site} zitieren',
  },
  'source.pages': {
    one: 'Die Seite, die KI dort zitiert: {sitePages}',
    other: 'Die Seiten, die KI dort am häufigsten zitiert: {sitePages}',
  },

  'analyze_third_party_sources.title': 'Prüfen, wie KI-Antworten {site} nutzen',
  'analyze_third_party_sources.how.prompts':
    'Die Antworten auf {list} lesen, die diese Website zitieren',
  'analyze_third_party_sources.how.read':
    'Die Antworten lesen, die diese Website zitieren, und was sie daraus übernehmen',
  'analyze_third_party_sources.how.others': {
    one: 'Danach dasselbe für die andere Website tun',
    other: 'Danach dasselbe für die {n} anderen Websites tun',
  },
  'analyze_third_party_sources.doneWhen':
    'Sie wissen, welche Seiten von {site} KI zitiert und was dort steht.',

  'identify_inclusion_path.title': 'Einen legitimen Weg auf {site} finden',
  'identify_inclusion_path.how.role.publication':
    'Nach den eigenen Zugängen suchen: eine Seite für Gastbeiträge oder Gastautoren, einen Aufruf zu Expertenkommentaren oder ein Korrekturformular',
  'identify_inclusion_path.how.role.community':
    'Die Threads finden, die die Antworten zitieren, und wo eine Marke unter eigenem Namen antworten darf',
  'identify_inclusion_path.how.role.social':
    'Die Beiträge und Creator finden, die KI dort zitiert, und was Sie zu denselben Themen posten könnten',
  'identify_inclusion_path.how.role.review':
    'Prüfen, ob Sie ein Profil auf {site} haben: es beanspruchen oder anlegen und Kunden so um Bewertungen bitten, wie die Website es erlaubt',
  'identify_inclusion_path.how.role.reference':
    'Lesen, wie dort über die Aufnahme entschieden wird: Sie können sich nicht selbst eintragen, aber unabhängige Quellen über Sie helfen',
  'identify_inclusion_path.how.role.any':
    'Herausfinden, wie eine Marke dorthin kommt: über ein Profil, eine Autorenseite oder eine Seite, die Optionen vergleicht',
  'identify_inclusion_path.how.rules':
    'Vor dem Start die Regeln der Website zu Marken und Eigenwerbung lesen',
  'identify_inclusion_path.doneWhen':
    'Sie wissen, wie eine Marke wie Ihre auf {site} kommt und welche Regeln dort gelten.',

  'prepare_contribution.title': 'Vorbereiten, was Sie zu {site} beitragen würden',
  'prepare_contribution.how.role.publication':
    'Einen Expertenkommentar oder einen Themenvorschlag entwerfen, mit Fakten, die nur Sie haben',
  'prepare_contribution.how.role.community':
    'Eine hilfreiche Antwort auf den wichtigsten Thread entwerfen und dabei sagen, wer Sie sind',
  'prepare_contribution.how.role.social':
    'Einen Beitrag entwerfen, der zuerst hilft und Ihre Marke klar nennt',
  'prepare_contribution.how.role.review':
    'Ihr Profil vorbereiten: was Sie tun, für wen es ist, Preise und Screenshots',
  'prepare_contribution.how.role.reference':
    'Die unabhängigen Artikel und Testberichte sammeln, die über Ihre Marke berichten',
  'prepare_contribution.how.role.any':
    'Entwerfen, was Sie beitragen würden: nützlich für die Leser, noch bevor es Sie erwähnt',
  'prepare_contribution.how.prompt': 'Dafür sorgen, dass der Entwurf {q} beantwortet',
  'prepare_contribution.how.page': 'Ihn mit Ihrer Seite {page} untermauern',
  'prepare_contribution.doneWhen': 'Sie haben einen fertigen Entwurf für {site}.',

  'prepare_outreach.title': 'Ihre Anfrage an {site} vorbereiten',
  'prepare_outreach.how.what': 'Sagen, was Sie beitragen würden und wie es den Lesern hilft',
  'prepare_outreach.how.page': 'Die Seite nennen, auf die es passen würde: {sitePage}',
  'prepare_outreach.how.channel':
    'Planen, die Anfrage über die eigene Einreichungs- oder Kontaktseite der Website zu senden',
  'prepare_outreach.doneWhen': 'Ihre Anfrage an {site} ist bereit zum Senden.',

  'execute_outreach.title': 'Ihre Anfrage an {site} senden',
  'execute_outreach.how.channel':
    'Die Anfrage über die eigene Einreichungs- oder Kontaktseite der Website senden',
  'execute_outreach.how.note': 'Datum und Inhalt der Anfrage notieren',
  'execute_outreach.doneWhen': 'Ihre Anfrage an {site} ist gesendet.',

  'track_third_party_status.title': 'Bei {site} zu Ihrer Anfrage nachhaken',
  'track_third_party_status.how.wait': 'Nach zwei Wochen erneut nachsehen',
  'track_third_party_status.how.note':
    'Notieren, ob Sie aufgenommen oder abgelehnt wurden oder ob weitere Angaben gewünscht sind',
  'track_third_party_status.doneWhen': 'Sie wissen, wo Ihre Anfrage an {site} steht.',

  'validate_third_party_presence.title':
    'Prüfen, ob Antworten, die {site} zitieren, Sie jetzt nennen',
  'validate_third_party_presence.where': 'Zitierungen',
  'validate_third_party_presence.how.wait':
    'Zwei Wochen warten, nachdem Sie auf {site} präsent sind',
  'validate_third_party_presence.how.compare':
    'Mit dem Stand beim Öffnen der Aktion vergleichen: {figure}',
  'validate_third_party_presence.doneWhen':
    'Mindestens eine KI-Antwort, die {site} zitiert, nennt Sie.',

  'validate_third_party_citation.title':
    'Prüfen, ob mehr Antworten, die {site} zitieren, Sie nennen',
  'validate_third_party_citation.where': 'Zitierungen',
  'validate_third_party_citation.how.wait': 'Zwei Wochen nach Ihren Änderungen auf {site} warten',
  'validate_third_party_citation.how.compare':
    'Mit dem Stand beim Öffnen der Aktion vergleichen: {figure}',
  'validate_third_party_citation.doneWhen': 'Mehr KI-Antworten, die {site} zitieren, nennen Sie.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Mehr als {n} KI-Antwort, die {site} zitiert, nennt Sie.',
    other: 'Mehr als {n} KI-Antworten, die {site} zitieren, nennen Sie.',
  },

  'identify_target_sources.site.title': 'Die Website wählen, mit der Sie beginnen: {site}',
  'analyze_competitor_content.site.title': 'Prüfen, was {site} über {competitor} sagt',
  'analyze_competitor_content.site.how.openPage':
    '{sitePage} öffnen und die Stellen finden, an denen {competitor} genannt wird',
  'analyze_competitor_content.site.how.open':
    'Auf {site} die Seiten finden, die {competitor} nennen',
  'analyze_competitor_content.site.how.list':
    'Auflisten, was dort über {competitor} steht: Fakten, Vergleiche, Preise, Bewertungen',
  'analyze_competitor_content.site.how.keep':
    'Die drei Punkte festhalten, bei denen Sie dort gleichziehen könnten',
  'analyze_competitor_content.site.doneWhen':
    'Sie haben drei Punkte, die {site} über {competitor} sagt und über Sie nicht.',
  'identify_citation_gaps.site.title': 'Die Seiten auf {site} finden, die Sie auslassen',
  'identify_citation_gaps.site.how.each':
    'Bei jeder notieren, welche Marken sie nennt und was sie über diese Marken sagt',
  'identify_citation_gaps.site.doneWhen':
    'Sie wissen, welche Seiten von {site} KI zitiert, ohne dass sie Sie nennen, und wen sie stattdessen nennen.',
  'strengthen_reference_asset.how.site':
    'Fakten, Zahlen und Vergleiche ergänzen, die {site} zitieren könnte',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: '{query} hatte in der letzten Woche {impressions} Impressionen und {clicks} Klick in Google',
    other:
      '{query} hatte in der letzten Woche {impressions} Impressionen und {clicks} Klicks in Google',
  },
  'search.position': 'Ihr Ergebnis steht im Schnitt auf Position {position}',
  'search.ctr':
    '{ctr} % der Suchenden klicken auf Ihr Ergebnis, auf dieser Position sind es üblicherweise etwa {expected} %',
  'search.decline': {
    one: 'Die Klicks sind gegenüber der Vorwoche von {before} auf {now} gesunken',
    other: 'Die Klicks sind gegenüber der Vorwoche von {before} auf {now} gesunken',
  },
  'search.prompt': 'Die Suchanfrage passt zu Ihrem Prompt {prompt}',
  'search.figure.fanout': {
    one: 'KI hat bei der Antwort auf {n} Ihrer Prompts nach {query} gesucht, und diese Antwort nennt Sie nicht',
    other:
      'KI hat bei den Antworten auf {n} Ihrer Prompts nach {query} gesucht, und keine dieser Antworten nennt Sie',
  },
  'search.rival': {
    one: '{competitor} wird in {n} der {read} neuesten Antworten genannt, für die nach {query} gesucht wurde',
    other:
      '{competitor} wird in {n} der {read} neuesten Antworten genannt, für die nach {query} gesucht wurde',
  },
  'search.others': 'Danach {queries}',
  'queries.more': { one: '{list} und {n} weitere', other: '{list} und {n} weitere' },
  'search.others.count': {
    one: 'Danach die andere Suchanfrage',
    other: 'Danach die {n} anderen Suchanfragen',
  },

  'analyze_gsc_demand.title': 'Prüfen, wie in Google nach {query} gesucht wird',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'Sie wissen, wie oft nach {query} gesucht wird, wie oft auf Ihr Ergebnis geklickt wird und welcher Prompt die Suchanfrage trackt.',

  'analyze_gsc_ctr.title':
    'Herausfinden, warum bei {query} wenige Suchende auf Ihr Ergebnis klicken',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'In Google nach {query} suchen und Titel und Beschreibung Ihres Ergebnisses lesen',
  'analyze_gsc_ctr.how.compare':
    'Mit den Ergebnissen über Ihrem vergleichen: Was versprechen sie, was Ihres nicht verspricht?',
  'analyze_gsc_ctr.doneWhen': 'Sie wissen, was Sie an Titel und Beschreibung für {query} ändern.',

  'map_queries_to_prompts.title': 'Jede Suchanfrage dem Prompt zuordnen, der sie trackt',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} passt zu Ihrem Prompt {prompt}',
  'map_queries_to_prompts.how.none':
    'Für {query} gibt es noch keinen Prompt: einen hinzufügen, der genau das fragt',
  'map_queries_to_prompts.how.rest': {
    one: 'Die andere Suchanfrage genauso prüfen',
    other: 'Die {n} anderen Suchanfragen genauso prüfen',
  },
  'map_queries_to_prompts.doneWhen':
    'Jede Suchanfrage hat einen Prompt, der sie in KI-Antworten trackt.',

  'validate_gsc.title': 'Die Google-Klicks für {query} prüfen',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Zwei Wochen warten, nachdem Ihre Änderungen live sind',
  'validate_gsc.how.compare': 'Mit dem Stand beim Öffnen der Aktion vergleichen: {figure}',
  'validate_gsc.doneWhen': 'Die Klicks für {query} halten sich oder steigen.',
  'validate_gsc.doneWhen.back': {
    one: 'Die Klicks für {query} sind wieder bei {clicksBefore} pro Woche.',
    other: 'Die Klicks für {query} sind wieder bei {clicksBefore} pro Woche.',
  },
  'validate_gsc.doneWhen.ctr':
    'Mehr als {ctr} % der Suchenden klicken bei {query} auf Ihr Ergebnis.',

  'analyze_fanout_gap.title': 'Prüfen, was KI findet, wenn sie nach {query} sucht',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'KI hat diese Suche bei der Antwort auf {list} ausgeführt',
  'analyze_fanout_gap.how.pages':
    'Diese Antworten öffnen und notieren, welche Seiten die Suche gefunden hat und ob eine davon Ihre ist',
  'analyze_fanout_gap.doneWhen':
    'Sie wissen, welche Seiten KI für {query} findet und ob eine davon Ihre ist.',

  'prioritize_targets.search.title': 'Mit der Suchanfrage {query} beginnen',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen':
    'Sie haben die Reihenfolge, in der Sie die Suchanfragen bearbeiten.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'Sie werden in {now} % der KI-Antworten am Standort {region} genannt, gegenüber {before} % am Standort {best}',
  'place.platformGap':
    '{platform} nennt oder zitiert Sie bei {now} % Ihrer Prompts, {best} bei {before} %',
  'place.platformFall':
    '{platform} nannte Sie in der Vorwoche in {before} % der Antworten, diese Woche in {now} %',
  'paid.figure':
    'Ihre Ausgaben in Google Ads für die Suchbegriffe dieses Prompts sind in den letzten 30 Tagen von {before} auf {now} gestiegen',
  'paid.clicks': {
    one: 'Diese Anzeigen erhielten {n} Klick',
    other: 'Diese Anzeigen erhielten {n} Klicks',
  },
  'paid.terms': 'Die Suchbegriffe: {terms}',
  'analyze_country_gap.title': 'Herausfinden, warum KI Sie am Standort {region} seltener nennt',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Mit den Prompts beginnen, die KI am Standort {region} beantwortet, ohne Sie zu nennen: {list}',
  'analyze_country_gap.how.compare':
    'Deren Antworten an den Standorten {region} und {bestRegion} vergleichen: notieren, welche Quellen und Marken jede zitiert',
  'analyze_country_gap.how.cited':
    'Die Quellen und Marken notieren, die die Antworten am Standort {region} zitieren',
  'analyze_country_gap.how.local':
    'Prüfen, ob Ihre Seiten Kunden am Standort {region} ansprechen: lokale Preise, Lieferung, Sprachen und Beispiele',
  'analyze_country_gap.doneWhen':
    'Sie wissen, was die Antworten am Standort {region} zitieren und Ihre Seiten nicht abdecken.',
  'validate_country_visibility.title': 'Prüfen, ob KI Sie am Standort {region} häufiger nennt',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'Zwei Wochen warten, nachdem Ihre Änderungen live sind',
  'validate_country_visibility.how.compare':
    'Mit dem Stand beim Öffnen der Aktion vergleichen: {figure}',
  'validate_country_visibility.doneWhen':
    'KI-Antworten am Standort {region} nennen Sie häufiger als beim Öffnen der Aktion.',
  'validate_country_visibility.doneWhen.more':
    'Mehr als {rateNow} % der KI-Antworten am Standort {region} nennen Sie.',
  'validate_platform_visibility.how.compare':
    'Mit dem Stand beim Öffnen der Aktion vergleichen: {figure}',
  'review_paid_overlap.title': 'Ihre Ausgaben in Google Ads für {paidPrompt} prüfen',
  'review_paid_overlap.where': 'Anzeigen',
  'review_paid_overlap.how.check':
    'KI-Antworten nennen Sie dafür schon weit oben: prüfen, ob die Anzeigen Verkäufe bringen, die diese Antworten nicht bringen',
  'review_paid_overlap.how.decide':
    'Die Gebote senken oder die Suchbegriffe zwei Wochen pausieren und Ihre Verkäufe beobachten',
  'review_paid_overlap.doneWhen':
    'Sie haben entschieden, die Ausgaben für {paidPrompt} beizubehalten, zu senken oder zu pausieren.',
  'check_product_prices.title': 'Den Preis von {products} prüfen',
  'check_product_prices.where': 'Ihr Shop und Produktfeed',
  'check_product_prices.how.product': '{product}: KI zeigt {shown}, Ihr Katalog {price}',
  'check_product_prices.how.page':
    'Öffnen Sie die Produktseite und prüfen Sie, ob der angezeigte Preis und der in den strukturierten Daten dem Katalog entsprechen',
  'check_product_prices.how.feed':
    'Prüfen Sie denselben Preis im Produktfeed oder Händlerkonto und lassen Sie ihn neu einlesen, wenn er veraltet ist',
  'check_product_prices.doneWhen':
    'Produktseite, strukturierte Daten und Feed nennen für {products} denselben Preis.',
  'link_in_stock_products.title': 'Von {products} auf vorrätige Produkte verlinken',
  'link_in_stock_products.where': 'Die Seiten der ausverkauften Produkte',
  'link_in_stock_products.how.product':
    '{product} (KI-Antworten in 7 Tagen: {n}): einen Link zu einem ähnlichen vorrätigen Produkt ergänzen',
  'link_in_stock_products.how.link':
    '{product} (KI-Antworten in 7 Tagen: {n}): Links ergänzen zu {links}',
  'link_in_stock_products.how.back':
    'Kommt ein Produkt wieder, nennen Sie auf der Seite das Datum und aktualisieren Sie den Feed, sobald es auf Lager ist',
  'link_in_stock_products.doneWhen':
    'Die Seite von {products} verlinkt ein vorrätiges Produkt, oder das Produkt ist wieder auf Lager.',
};
