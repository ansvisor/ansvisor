/** Concrete tasks' words in Italian (en.js has the keys). */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' e ',
  'subject.more': {
    one: '{q} e {n} prompt correlato',
    other: '{q} e {n} prompt correlati',
  },
  'engines.any': 'i motori di IA',
  on: ' su {platforms}',
  answers: 'Risposte dell’IA a {q}{on}',

  'analyze_competitor_visibility.title':
    'Scopri dove {competitor} viene citato prima di te per {subject}',
  'analyze_competitor_visibility.how.open': 'Apri le risposte dell’IA a {q}{on}',
  'analyze_competitor_visibility.how.mark': 'Segna ogni risposta che cita {competitor} e non te',
  'analyze_competitor_visibility.how.pages': 'Annota le pagine citate accanto a {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'Sai elencare le risposte a {q} che citano {competitor} e non te.',

  'analyze_ai_responses.title': 'Leggi come {engines} rispondono a {subject}',
  'analyze_ai_responses.how.open': 'Apri ogni risposta a {q}{on}',
  'analyze_ai_responses.how.brands': 'Annota i brand citati da ogni risposta, in ordine',
  'analyze_ai_responses.how.pages': 'Annota le pagine che ogni risposta cita come fonte',
  'analyze_ai_responses.doneWhen':
    'Sai chi cita ogni risposta a {q} e quali pagine usa come fonte.',

  'analyze_competitor_content.title.rivalPage':
    'Confronta la pagina citata di {competitor}, {rivalPage}, con la tua per {q}',
  'analyze_competitor_content.title':
    'Confronta ciò che {competitor} pubblica su {q} con la tua pagina',
  'analyze_competitor_content.how.openRivalPage': 'Apri {url}',
  'analyze_competitor_content.how.openCited':
    'Apri le pagine che l’IA cita per {competitor} su {q}',
  'analyze_competitor_content.how.list':
    'Elenca ciò a cui risponde e la tua pagina no: fatti, confronti, prezzi, FAQ',
  'analyze_competitor_content.how.keep':
    'Tieni i tre punti che vale la pena aggiungere alla tua pagina',
  'analyze_competitor_content.doneWhen': 'Hai tre punti che {competitor} copre e la tua pagina no.',

  'analyze_citations.title': 'Elenca le pagine che l’IA cita per {subject}{cited}',
  'analyze_citations.how.open': 'Apri le citazioni nelle risposte a {subject}',
  'analyze_citations.how.whose':
    'Annota quali pagine citate sono tue, di un concorrente o di terzi',
  'analyze_citations.how.top': 'Annota cosa tratta la pagina più citata',
  'analyze_citations.doneWhen':
    'Sai quali pagine vengono citate, di chi sono e se la tua è tra queste.',

  'identify_content_gaps.title.page': 'Scopri cosa manca a {page} per rispondere a {subject}',
  'identify_content_gaps.title': 'Scopri cosa manca al tuo sito per rispondere a {subject}',
  'identify_content_gaps.how.ask':
    'Poni {q} come farebbe un acquirente e annota le domande che contiene',
  'identify_content_gaps.how.check.page': 'Verifica a quali di queste risponde {page}',
  'identify_content_gaps.how.check': 'Verifica a quali rispondono le tue pagine',
  'identify_content_gaps.how.list':
    'Elenca quelle a cui nessuna pagina del tuo sito risponde ancora',
  'identify_content_gaps.doneWhen':
    'Hai un breve elenco delle domande di {q} a cui il tuo sito non risponde.',
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Trova le domande che restano senza risposta su {pages}',
  'identify_content_gaps.pages.how.checks':
    'Nei risultati dell’Audit del sito per {first}, leggi cosa hanno trovato questi controlli: {checks}',
  'identify_content_gaps.pages.how.audit':
    'Nei risultati dell’Audit del sito per {first}, leggi cosa hanno trovato i controlli sui contenuti',
  'identify_content_gaps.pages.how.list':
    'Elenca le domande a cui ogni pagina dovrebbe rispondere e non risponde, poi fai lo stesso per le altre',
  'identify_content_gaps.pages.doneWhen':
    'Hai le domande a cui rispondere su ciascuna delle pagine {pages}.',

  'optimize_content.pageOnly.title': 'Aggiorna {page} perché l’IA possa citarla',
  'optimize_content.pageOnly.how.open': 'Apri {url}',
  'optimize_content.pageOnly.how.answer':
    'Metti in alto una risposta diretta, in due frasi, alla domanda principale della pagina',
  'optimize_content.pageOnly.how.faq':
    'Aggiungi brevi FAQ con le domande che gli acquirenti fanno al riguardo',
  'optimize_content.pageOnly.how.publish': 'Pubblica la modifica',
  'optimize_content.pageOnly.doneWhen':
    '{page} si apre con una risposta diretta e le sue FAQ sono online.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'Aggiorna {pages} perché l’IA possa citarle',
  'optimize_content.pages.how.first':
    'Apri {first} e rispondi nelle prime due frasi alla domanda di cui tratta',
  'optimize_content.pages.how.others':
    'Fai lo stesso sulle altre pagine, poi pubblica le modifiche',
  'optimize_content.pages.doneWhen':
    'Ciascuna delle pagine {pages} si apre con una risposta diretta e ha le sue FAQ.',
  'optimize_content.title.page': 'Aggiorna {page} per rispondere a {subject}',
  'optimize_content.title': 'Aggiorna la pagina che deve rispondere a {subject}',
  'optimize_content.how.answer':
    'Aggiungi una risposta diretta a {q} nel primo paragrafo della pagina',
  'optimize_content.how.faq':
    'Aggiungi come brevi FAQ i fatti che le pagine citate riportano e alla tua mancano',
  'optimize_content.how.compare': 'Spiega chiaramente come ti confronti con {competitor}',
  'optimize_content.how.publish': 'Pubblica la modifica',
  'optimize_content.doneWhen.page':
    '{page} risponde a {q} nel primo paragrafo e la modifica è online.',
  'optimize_content.doneWhen':
    'La pagina risponde a {q} nel primo paragrafo e la modifica è online.',

  'refresh_content.title.subject': 'Aggiorna {page} per {subject}',
  'refresh_content.title': 'Aggiorna {page}',
  'refresh_content.how.open': 'Apri {url}',
  'refresh_content.how.facts': 'Aggiorna fatti, prezzi e date non più attuali',
  'refresh_content.how.answer': 'Aggiungi una risposta diretta a {q}',
  'refresh_content.how.changes': 'Aggiungi ciò che è cambiato da quando è stata scritta',
  'refresh_content.how.publish': 'Pubblicala con una nuova data di “aggiornamento”',
  'refresh_content.doneWhen':
    '{page} riporta i fatti di quest’anno e una nuova data di “aggiornamento”.',

  'create_content_brief.title.work': 'Prepara il brief di {work}',
  'create_content_brief.title': 'Prepara il brief di una nuova pagina che risponda a {subject}',
  'create_content_brief.how.prompt': 'Indica per primo il prompt a cui risponde: {q}',
  'create_content_brief.how.questions':
    'Elenca le domande a cui deve rispondere, dalle risposte dell’IA e dalle pagine che citano',
  'create_content_brief.how.competitor':
    'Annota cosa trattano le pagine di {competitor}, per trattarlo meglio',
  'create_content_brief.how.beat': 'Annota le pagine che deve superare',
  'create_content_brief.doneWhen':
    'Il brief indica il prompt, le domande a cui rispondere e le pagine da superare.',

  'create_content_draft.title.work': 'Scrivi la bozza di {work}',
  'create_content_draft.title': 'Scrivi la bozza di una nuova pagina che risponda a {subject}',
  'create_content_draft.how.brief': 'Scrivi partendo dal brief',
  'create_content_draft.how.answer': 'Rispondi a {q} nel primo paragrafo',
  'create_content_draft.how.faq': 'Aggiungi brevi FAQ per le domande correlate',
  'create_content_draft.doneWhen':
    'Una bozza risponde a {q} nel primo paragrafo ed è pronta da pubblicare.',

  'strengthen_entity_content.title': 'Fai dire alle tue pagine cosa offri per {subject}',
  'strengthen_entity_content.where': 'Le tue pagine Chi siamo e di prodotto',
  'strengthen_entity_content.how.check':
    'Verifica come le tue pagine Chi siamo e di prodotto descrivono ciò che offri per {q}',
  'strengthen_entity_content.how.same':
    'Usa lo stesso nome del brand, la stessa categoria e gli stessi claim su ogni pagina',
  'strengthen_entity_content.how.facts':
    'Aggiungi i fatti che le risposte dell’IA ripetono sugli altri e omettono su di te',
  'strengthen_entity_content.doneWhen':
    'Le tue pagine Chi siamo e di prodotto dicono cosa offri per {q}, con le stesse parole.',

  'add_internal_links.title': 'Collega {page} da pagine correlate',
  'add_internal_links.how.find.subject': 'Trova due o tre tue pagine su {subject}',
  'add_internal_links.how.find': 'Trova due o tre tue pagine sullo stesso argomento',
  'add_internal_links.how.link':
    'Aggiungi in ognuna un link a {page}, con parole che dicano a cosa risponde',
  'add_internal_links.doneWhen': 'Almeno due pagine correlate rimandano a {page}.',
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Parti dalle tue pagine sullo stesso argomento: {from}',
  'add_internal_links.pages.title': 'Collega {pages} da pagine correlate',
  'add_internal_links.pages.how.find':
    'Trova due o tre tue pagine sullo stesso argomento di {first}',
  'add_internal_links.pages.how.each': 'Fai lo stesso per ciascuna delle altre pagine',
  'add_internal_links.pages.doneWhen':
    'Almeno due pagine correlate rimandano a ciascuna delle pagine {pages}.',

  'publish_content.title.page': 'Pubblica l’aggiornamento di {page}',
  'publish_content.title.work': 'Pubblica {work}',
  'publish_content.title': 'Pubblica la pagina che risponde a {subject}',
  'publish_content.how.publish': 'Pubblica la modifica',
  'publish_content.how.check': 'Apri la pagina online e verifica che il nuovo testo ci sia',
  'publish_content.doneWhen.page': '{page} mostra online il nuovo testo.',
  'publish_content.doneWhen': 'La nuova pagina è online.',

  'validate_ai_visibility.title': 'Verifica che {engines} ti citino per {subject}',
  'validate_ai_visibility.how.open': 'Dopo le prossime esecuzioni, apri le risposte a {q}',
  'validate_ai_visibility.how.note': 'Annota su quali piattaforme vieni citato ora',
  'validate_ai_visibility.doneWhen':
    'Più risposte a {q} ti citano rispetto a quando l’azione è stata aperta.',

  'validate_competitive_gap.title': 'Verifica il divario con {competitor} per {subject}',
  'validate_competitive_gap.how.open': 'Dopo le prossime esecuzioni, apri le risposte a {q}',
  'validate_competitive_gap.how.count':
    'Conta le risposte che citano {competitor} e quelle che citano te',
  'validate_competitive_gap.doneWhen': 'Vieni citato in tante risposte a {q} quante {competitor}.',

  'validate_platform_visibility.title.subject': 'Verifica che {platform} ti citi per {subject}',
  'validate_platform_visibility.title': 'Verifica che {platform} ti citi di nuovo',
  'validate_platform_visibility.where.subject': 'Risposte di {platform} a {q}',
  'validate_platform_visibility.how.open':
    'Dopo le prossime esecuzioni, apri le risposte di {platform}',
  'validate_platform_visibility.how.note': 'Annota se vieni citato',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} ti cita per {q} con la stessa frequenza di prima del calo.',
  'validate_platform_visibility.doneWhen':
    '{platform} ti cita con la stessa frequenza di prima del calo.',

  'validate_citations.title': 'Verifica che l’IA citi {page} per {subject}',
  'validate_citations.how.open':
    'Dopo le prossime esecuzioni, apri le citazioni nelle risposte a {subject}',
  'validate_citations.how.look': 'Cerca {page}',
  'validate_citations.doneWhen': 'Almeno una risposta a {q} cita {page}.',

  'validate_mentions.title': 'Verifica che le risposte a {subject} ti menzionino di nuovo',
  'validate_mentions.how.open': 'Dopo le prossime esecuzioni, apri le risposte a {q}',
  'validate_mentions.how.note': 'Annota se vieni citato',
  'validate_mentions.doneWhen': 'Le risposte a {q} ti citano di nuovo.',

  'measure_action_outcome.title': 'Misura il risultato per {subject}',
  'measure_action_outcome.how.wait': 'Attendi due settimane di esecuzioni dopo la modifica',
  'measure_action_outcome.how.compare':
    'Confronta la tua visibilità su questi prompt con quella all’apertura dell’azione',
  'measure_action_outcome.doneWhen':
    'La tua visibilità su questi prompt è più alta di quando l’azione è stata aperta.',

  'analyze_prompt_gap.title': 'Scopri perché manchi dalle risposte a {subject}',
  'analyze_prompt_gap.how.open': 'Apri le risposte a {q}{on}',
  'analyze_prompt_gap.how.note': 'Annota i brand e le pagine che citano al posto tuo',
  'analyze_prompt_gap.doneWhen':
    'Sai chi citano le risposte a {q} al posto tuo e quali pagine usano come fonte.',

  'map_prompts_to_content.title': 'Scegli la pagina che deve rispondere a {subject}',
  'map_prompts_to_content.how.search': 'Cerca nel tuo sito le pagine su {q}',
  'map_prompts_to_content.how.pick':
    'Scegli quella più vicina alla domanda, o annota che nessuna è adatta',
  'map_prompts_to_content.doneWhen':
    'È stata scelta una pagina per rispondere a {q}, oppure ne serve una nuova.',

  'analyze_visibility_change.title': 'Scopri cosa è cambiato nelle risposte a {subject}',
  'analyze_visibility_change.how.compare':
    'Confronta le risposte a {q} di questa settimana con quelle della settimana scorsa',
  'analyze_visibility_change.how.note':
    'Annota chi è stato aggiunto o è sparito, e quali pagine sono citate ora',
  'analyze_visibility_change.doneWhen': 'Sai dire cosa è cambiato nelle risposte a {q}, e perché.',

  'analyze_mention_context.title': 'Leggi le risposte a {subject} che hanno smesso di citarti',
  'analyze_mention_context.how.open': 'Apri le risposte a {q}{on}',
  'analyze_mention_context.how.note':
    'Annota chi viene citato al posto tuo e quali pagine sono usate come fonte',
  'analyze_mention_context.doneWhen': 'Sai chi citano le risposte a {q} al posto tuo.',

  'analyze_platform_gap.title.subject':
    'Scopri perché {platform} ha smesso di citarti per {subject}',
  'analyze_platform_gap.title': 'Scopri dove {platform} ha smesso di citarti',
  'analyze_platform_gap.where.subject': 'Risposte di {platform} a {q}',
  'analyze_platform_gap.how.open.subject': 'Apri le risposte di {platform} a {q}',
  'analyze_platform_gap.how.open': 'Apri le risposte di {platform}',
  'analyze_platform_gap.how.compare':
    'Confrontale con quelle di un’altra piattaforma che ti cita ancora',
  'analyze_platform_gap.how.pages': 'Annota le pagine che ognuna usa come fonte',
  'analyze_platform_gap.doneWhen': 'Sai quali pagine {platform} usa come fonte al posto delle tue.',

  'identify_target_pages.title.page': 'Conferma che {page} è la pagina vincente per {subject}',
  'identify_target_pages.title': 'Trova la tua pagina vincente per {subject}',
  'identify_target_pages.how.open': 'Apri le citazioni nelle risposte a {subject}',
  'identify_target_pages.how.find':
    'Trova quale delle tue pagine è citata, o la più vicina a esserlo',
  'identify_target_pages.doneWhen': 'Hai l’unica pagina su cui costruire per {q}.',

  'analyze_winning_pages.title':
    'Scopri cosa hanno in comune le pagine che l’IA cita per {subject}',
  'analyze_winning_pages.how.open': 'Apri le pagine citate nelle risposte a {subject}',
  'analyze_winning_pages.how.note':
    'Annota cosa condividono: una risposta diretta, un elenco, una tabella, una data',
  'analyze_winning_pages.doneWhen': 'Hai le due o tre cose che le pagine citate hanno in comune.',

  // Named prompts, a new page's address and the proof a page needs (AC maturity plan, PR 2).
  'prompts.more': {
    one: '{list} e {n} altro',
    other: '{list} e altri {n}',
  },
  'path.guides': 'guide',
  'path.compare': 'confronto',
  'path.glossary': 'glossario',
  'path.help': 'aiuto',
  'path.resources': 'risorse',
  'newPage.where': 'Nuova pagina · indirizzo suggerito {path}',
  'newPage.why': 'Nessuna delle tue pagine risponde ancora a questi prompt.',
  'newPage.why.closest':
    'Nessuna delle tue pagine risponde ancora a questi prompt. La più vicina è {closest}: controllala prima.',
  'newPage.why.folder': 'Il tuo sito tiene le pagine di questo tipo in {folder}.',

  'analyze_topic_gap.title': 'Scopri quali prompt in {topic} ti lasciano fuori',
  'analyze_topic_gap.where': 'Scheda Coinvolti di questa azione, sotto {topic}',
  'analyze_topic_gap.how.open':
    'Leggi per ogni prompt i giorni in cui compari su ciascuna piattaforma',
  'analyze_topic_gap.how.cited': 'Annota i siti citati al posto tuo',
  'analyze_topic_gap.how.mark': 'Segna i prompt in cui non compari mai',
  'analyze_topic_gap.doneWhen':
    'Sai quali prompt in {topic} ti lasciano fuori e chi viene citato al posto tuo.',

  'cluster_prompts.title': 'Raggruppa {subject} in base alla domanda che pongono',
  'cluster_prompts.how.group': 'Riunisci i prompt che una sola risposta può coprire: {list}',
  'cluster_prompts.how.heading': 'Dai a ogni gruppo un titolo nella pagina',
  'cluster_prompts.doneWhen': {
    one: 'Il prompt sta sotto un titolo.',
    other: 'Ognuno dei {n} prompt sta sotto un titolo.',
  },

  'identify_new_content_need.title': 'Conferma che nessuna delle tue pagine risponde a {subject}',
  'identify_new_content_need.how.closest':
    'Apri {closestUrl}, la pagina più vicina che hai, e verifica se risponde a {q}',
  'identify_new_content_need.how.search': 'Cerca nel tuo sito una pagina che risponda a {q}',
  'identify_new_content_need.how.instead':
    'Se c’è, aggiorna quella invece di scrivere una nuova pagina',
  'identify_new_content_need.doneWhen.path':
    'È confermata una nuova pagina in {path}, oppure è stata scelta al suo posto una pagina esistente.',
  'identify_new_content_need.doneWhen':
    'È confermata una nuova pagina, oppure è stata scelta al suo posto una pagina esistente.',

  'create_content_brief.title.newPage': 'Prepara il brief della nuova pagina {path} per {subject}',
  'create_content_brief.how.headings': 'Fai di ogni prompt un titolo: {list}',
  'create_content_brief.how.structure.comparison':
    'Prevedi una tabella che confronti le opzioni su cui vertono questi prompt',
  'create_content_brief.how.structure.best_of':
    'Prevedi una classifica, con una riga di motivazione per ogni scelta',
  'create_content_brief.how.structure.guide': 'Prevedi i passaggi in ordine, ognuno con un titolo',
  'create_content_brief.how.structure.definition':
    'Apri con una definizione di due frasi, poi i dettagli',
  'create_content_brief.how.structure.buying_guide':
    'Prevedi come scegliere, criterio per criterio, con i prodotti adatti a ciascuno',

  'create_content_draft.how.answerEach':
    'Sotto ogni titolo, rispondi al relativo prompt nelle prime 40–60 parole',
  'create_content_draft.how.proof.ecommerce':
    'Mostra i prodotti adatti a ogni prompt, con il prezzo e la caratteristica che fa la differenza',
  'create_content_draft.how.proof.b2b':
    'Indica a chi è rivolta ogni risposta, quanto costa e un esempio di cliente',
  'create_content_draft.how.proof.b2c':
    'Indica quanto costa, dove è disponibile e come prenotare o iscriversi',
  'create_content_draft.how.proof.app': 'Mostra ogni passaggio nella tua app, con uno screenshot',
  'create_content_draft.how.proof.none':
    'Sostieni ogni risposta con un fatto, un numero o un esempio',
  'create_content_draft.doneWhen.newPage':
    'La bozza di {path} risponde a {list}, ognuno sotto il proprio titolo.',
  'create_content_draft.doneWhen.list':
    'Una bozza risponde a {list}, ognuno sotto il proprio titolo, ed è pronta da pubblicare.',

  'add_internal_links.newPage.title': 'Collega {closest} alla nuova pagina {path}',
  'add_internal_links.newPage.how.open': 'Apri {closestUrl}',
  'add_internal_links.newPage.how.link': 'Aggiungi un link a {path} su parole che nominano {topic}',
  'add_internal_links.newPage.doneWhen': '{closest} rimanda a {path}.',

  'publish_content.title.newPage': 'Pubblica {path}',
  'publish_content.how.track': {
    one: 'Mantieni monitorato il suo prompt',
    other: 'Mantieni monitorati i suoi {n} prompt',
  },
  'publish_content.doneWhen.newPage': '{path} è online e risponde a {list}.',

  'optimize_content.how.answerEach':
    'Rispondi a {list}, ognuno sotto il proprio titolo, nelle prime frasi della sezione',

  'validate_topic_sov.title': 'Ricontrolla i prompt in {topic} dopo la modifica',
  'validate_topic_sov.where': 'Scheda Coinvolti di questa azione, sotto {topic}',
  'validate_topic_sov.how.wait': 'Attendi due settimane di esecuzioni dopo che la pagina è online',
  'validate_topic_sov.how.compare':
    'Confronta per ogni prompt i giorni in cui compari su ciascuna piattaforma con quelli di oggi',
  'validate_topic_sov.doneWhen':
    'Compari più spesso sui prompt in {topic} rispetto a quando l’azione è stata aperta.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} e {n} altra',
    other: '{list} e altre {n}',
  },
  'identify_target_pages.pages.title': 'Conferma le pagine su cui lavorare: {pages}',
  'identify_target_pages.pages.how.open': 'Apri {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'La più vecchia è stata aggiornata l’ultima volta {n} giorno fa',
    other: 'La più vecchia è stata aggiornata l’ultima volta {n} giorni fa',
  },
  'identify_target_pages.pages.how.drop': 'Escludi quelle che non esistono più o non contano più',
  'identify_target_pages.pages.doneWhen': 'Hai l’elenco delle pagine da modificare.',

  'analyze_site_audit.title': 'Apri i risultati dell’Audit del sito per {pages}',
  'analyze_site_audit.where': 'Audit del sito, pagina per pagina',
  'analyze_site_audit.how.open':
    'Apri l’ultimo audit di {first}, poi quello di ciascuna delle altre',
  'analyze_site_audit.how.checks': 'Annota dove fallisce ciascuno di questi controlli: {checks}',
  'analyze_site_audit.how.list': 'Annota ogni controllo non superato e la pagina su cui fallisce',
  'analyze_site_audit.doneWhen': 'Sai cosa fallisce su ciascuna delle pagine {pages}.',

  'prioritize_targets.pages.title': 'Metti in ordine {pages}, partendo dalla più importante',
  'prioritize_targets.pages.how.visits':
    'Parti dalle pagine che le risposte dell’IA citano o a cui inviano visite',
  'prioritize_targets.pages.how.checks': 'Poi le pagine che non superano più controlli',
  'prioritize_targets.pages.doneWhen': 'Hai l’ordine in cui lavorare su {pages}.',

  'fix_technical_issue.title': 'Correggi i controlli non superati su {pages}',
  'fix_technical_issue.how.checks': 'Correggi {checks}, partendo da {first}',
  'fix_technical_issue.how.each':
    'Apri l’audit di ogni pagina e correggi ciò che fallisce, partendo da {first}',
  'fix_technical_issue.how.live': 'Pubblica le modifiche',
  'fix_technical_issue.doneWhen': 'Le correzioni sono online su {pages}.',

  'fix_crawler_access.title.bots': 'Consenti a {bots} di scansionare {pages}',
  'fix_crawler_access.title': 'Consenti ai crawler IA di raggiungere {pages}',
  'fix_crawler_access.how.robots': 'In {robots}, rimuovi le regole Disallow per {bots}',
  'fix_crawler_access.how.robotsAny':
    'Controlla in {robots} le regole che tengono fuori i crawler IA',
  'fix_crawler_access.how.firewall':
    'Chiedi a chi gestisce il tuo firewall o CDN di far passare {firewall}',
  'fix_crawler_access.how.check':
    'Apri {first} senza effettuare l’accesso e verifica che si carichi',
  'fix_crawler_access.doneWhen.bots': 'La scansione di {pages} è aperta a {bots}.',
  'fix_crawler_access.doneWhen': 'I crawler IA possono raggiungere {pages}.',

  'fix_structured_data.title': 'Correggi i dati strutturati su {pages}',
  'fix_structured_data.how.types': 'Mantieni il markup {types} delle pagine e rendilo valido',
  'fix_structured_data.how.add':
    'Aggiungi un JSON-LD che dica cos’è ogni pagina, ad esempio Organization, Product, Article o FAQPage',
  'fix_structured_data.how.checks': 'Correggi ciò che segnala l’Audit del sito: {checks}',
  'fix_structured_data.how.test': 'Verifica {first} con il Rich Results Test di Google',
  'fix_structured_data.doneWhen': 'Ciascuna delle pagine {pages} ha dati strutturati validi.',

  'fix_canonical.title': 'Correggi il tag canonical su {pages}',
  'fix_canonical.how.missing': 'Aggiungi a {first} un tag canonical che punti a {firstUrl}',
  'fix_canonical.how.invalid':
    'Il tag canonical di {first} non è scritto correttamente: fallo puntare a {firstUrl}',
  'fix_canonical.how.other_host':
    'Il tag canonical di {first} punta a {canonical}, su un altro sito: fallo puntare a {firstUrl}',
  'fix_canonical.how.redirect.to':
    'Il tag canonical di {first} punta a un redirect: fallo puntare a {to}, dove finisce',
  'fix_canonical.how.redirect':
    'Il tag canonical di {first} punta a un redirect: fallo puntare alla pagina in cui finisce',
  'fix_canonical.how.noindex':
    'Il tag canonical di {first} punta a {canonical}, una pagina noindex: fallo puntare a {firstUrl}',
  'fix_canonical.how.not_found':
    'Il tag canonical di {first} punta a {canonical}, che non esiste: fallo puntare a {firstUrl}',
  'fix_canonical.how.error_status':
    'Il tag canonical di {first} punta a {canonical}, che restituisce un errore: fallo puntare a {firstUrl}',
  'fix_canonical.how.point': 'Fai puntare il tag canonical di {first} a {firstUrl}',
  'fix_canonical.how.others': 'Controlla allo stesso modo il tag canonical delle altre pagine',
  'fix_canonical.doneWhen':
    'Ciascuna delle pagine {pages} indica come canonical sé stessa, o la pagina online a cui appartiene.',

  'fix_broken_target.title': 'Ripara le pagine citate che non si caricano: {pages}',
  'fix_broken_target.how.status': 'I visitatori IA di {first} ricevono un codice {status}',
  'fix_broken_target.how.redirect':
    'Reindirizza {first} a {redirect}, la pagina funzionante più vicina',
  'fix_broken_target.how.restore':
    'Ripristina {first} o reindirizzala alla pagina funzionante più vicina',
  'fix_broken_target.how.others': 'Fai lo stesso per le altre pagine',
  'fix_broken_target.doneWhen':
    'Ciascuna delle pagine {pages} si carica o reindirizza a una pagina funzionante.',

  'analyze_entity_signals.title': 'Verifica come viene descritto il tuo brand su {pages}',
  'analyze_entity_signals.how.open': 'Apri {first} e leggi cosa dice del tuo brand',
  'analyze_entity_signals.how.compare':
    'Confronta nome, descrizione e link con la tua pagina Chi siamo',
  'analyze_entity_signals.how.note': 'Annota ciò che manca o dice qualcosa di diverso',
  'analyze_entity_signals.doneWhen': 'Hai un elenco di cosa cambiare su {pages}.',

  'analyze_internal_links.title': 'Conta i link a {pages} dalle tue altre pagine',
  'analyze_internal_links.how.count': {
    one: '{first} ha {n} link interno',
    other: '{first} ha {n} link interni',
  },
  'analyze_internal_links.how.find': 'Trova le pagine correlate che non rimandano ancora a queste',
  'analyze_internal_links.how.from':
    'Verifica se le tue pagine sullo stesso argomento rimandano a {first}: {from}',
  'analyze_internal_links.doneWhen':
    'Sai quali pagine dovrebbero rimandare a ciascuna delle pagine {pages}.',

  'validate_technical_fix.title': 'Esegui di nuovo l’Audit del sito su {pages}',
  'validate_technical_fix.where': 'Audit del sito',
  'validate_technical_fix.how.wait':
    'Quando le modifiche sono online, esegui di nuovo l’audit di ogni pagina',
  'validate_technical_fix.how.checks': 'Verifica che ora vengano superati: {checks}',
  'validate_technical_fix.doneWhen': 'I controlli che fallivano ora sono superati su {pages}.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Esamina le visite IA su {pages}',
  'analyze_ai_traffic.where': 'Traffico di riferimento IA',
  'analyze_ai_traffic.how.fell': 'Le visite IA su {first} sono scese da {before} a {now}',
  'analyze_ai_traffic.how.rose': 'Le visite IA su {first} sono salite da {before} a {now}',
  'analyze_ai_traffic.how.visits': {
    one: '{first} ha avuto {n} visita IA nelle ultime due settimane',
    other: '{first} ha avuto {n} visite IA nelle ultime due settimane',
  },
  'analyze_ai_traffic.how.sources': 'La maggior parte è arrivata da {sources}',
  'analyze_ai_traffic.how.others': 'Controlla se le altre pagine sono cambiate allo stesso modo',
  'analyze_ai_traffic.doneWhen':
    'Sai come sono cambiate le visite IA su {pages} e da dove arrivano.',

  'analyze_ga4_outcomes.title': 'Scopri cosa fanno i visitatori IA su {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    'Il {engaged}% delle visite IA su {first} sono state sessioni con engagement, contro il {siteEngaged}% sull’intero sito',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} ha avuto {n} evento chiave dalle visite IA: {keyRate} ogni 100 visite, contro {siteKeyRate} sull’intero sito',
    other:
      '{first} ha avuto {n} eventi chiave dalle visite IA: {keyRate} ogni 100 visite, contro {siteKeyRate} sull’intero sito',
  },
  'analyze_ga4_outcomes.how.path':
    'Annota dove escono i visitatori IA e su cosa fanno clic per primo',
  'analyze_ga4_outcomes.doneWhen': 'Sai dove si fermano i visitatori IA di {pages}.',

  'improve_cta_path.title': 'Dai ai visitatori IA di {pages} un passo successivo chiaro',
  'improve_cta_path.how.top':
    'In alto su {first}, inserisci un link al passo successivo di un visitatore, ad esempio un prodotto, i prezzi o una registrazione',
  'improve_cta_path.how.rate':
    'Punta al tasso del sito, {siteKeyRate} eventi chiave ogni 100 visite: {first} ne ha {keyRate}',
  'improve_cta_path.how.others': 'Fai lo stesso sulle altre pagine',
  'improve_cta_path.doneWhen':
    'Ciascuna delle pagine {pages} mostra ai visitatori IA dove andare dopo.',

  'validate_ai_traffic.title': 'Controlla di nuovo le visite IA su {pages}',
  'validate_ai_traffic.where': 'Traffico di riferimento IA',
  'validate_ai_traffic.how.compare': {
    one: 'Confronta con {n} visita IA, il dato attuale di {first}',
    other: 'Confronta con {n} visite IA, il dato attuale di {first}',
  },
  'validate_ai_traffic.how.wait': 'Lascia passare due settimane da quando le modifiche sono online',
  'validate_ai_traffic.doneWhen': 'Le visite IA su {pages} superano il dato attuale.',

  'validate_ga4.title': 'Controlla di nuovo gli eventi chiave dalle visite IA su {pages}',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Confronta con {n} evento chiave, il dato attuale di {first}',
    other: 'Confronta con {n} eventi chiave, il dato attuale di {first}',
  },
  'validate_ga4.how.wait': 'Lascia passare due settimane da quando le modifiche sono online',
  'validate_ga4.doneWhen': 'Gli eventi chiave dalle visite IA su {pages} superano il dato attuale.',

  'review_link_plan.title': 'Rivedi i link suggeriti, partendo da {linkSource}',
  'review_link_plan.how.pair': 'Su {linkSource}, aggiungi un link a {linkTarget}',
  'review_link_plan.how.anchor': 'Usa un testo del link come {anchor}',
  'review_link_plan.how.reason.sells': '{linkTarget} è dove avvengono le tue vendite',
  'review_link_plan.how.reason.converts':
    '{linkTarget} trasforma le visite in eventi chiave meglio della maggior parte delle tue pagine',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} è una pagina che vende, come quella dei prezzi',
  'review_link_plan.how.reason.new_page': '{linkTarget} è nuova e l’IA non vi invia ancora visite',
  'review_link_plan.how.others': {
    one: 'Controlla allo stesso modo l’altro link suggerito e scartalo se non è adatto',
    other: 'Controlla allo stesso modo gli altri {n} link suggeriti e scarta quelli non adatti',
  },
  'review_link_plan.doneWhen': 'Hai tenuto i link suggeriti adatti e scartato gli altri.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: '{competitor} ha {them} menzione nelle risposte dell’IA, tu {you}',
    other: '{competitor} ha {them} menzioni nelle risposte dell’IA, tu {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} è usato come fonte in {them} risposta, tu in {you}',
    other: '{competitor} è usato come fonte in {them} risposte, tu in {you}',
  },
  'rival.figure.rose': {
    one: '{competitor} è passato da {before} a {now} menzione',
    other: '{competitor} è passato da {before} a {now} menzioni',
  },
  'rival.figure.surge':
    '{competitor} ha visto il suo punteggio di visibilità passare da {before} a {now} in una settimana',
  'rival.figure.crossed':
    '{competitor} ha un punteggio di visibilità di {them}, sopra il tuo ({you})',
  'rival.lead':
    'Nelle risposte a {leadQ}{leadOn}, {competitor} è citato in media in posizione {them}, tu in posizione {you}',
  'rival.lead.absent':
    'Nelle risposte a {leadQ}{leadOn}, {competitor} è citato in media in posizione {them}, e tu non sei citato',
  'rival.sources': {
    one: '{sources} è la fonte più usata nelle risposte che citano {competitor} e non te',
    other: '{sources} sono le fonti più usate nelle risposte che citano {competitor} e non te',
  },
  'rival.cited':
    'La pagina {rivalPage} di {competitor} è stata usata come fonte per la prima volta nelle risposte ai tuoi prompt il {day}',
  'rival.changed': '{competitor} ha modificato {rivalPage} il {day}',
  'rival.changed.checks': '{competitor} ha modificato {rivalPage} il {day}, aggiungendo {checks}',

  'analyze_competitor_visibility.title.rival': 'Scopri dove {competitor} viene citato prima di te',
  'analyze_competitor_visibility.where': 'Concorrenti',
  'analyze_competitor_visibility.how.prompts':
    'Apri i prompt in cui viene citato {competitor} e non tu',
  'analyze_competitor_visibility.doneWhen.rival':
    'Sai elencare i prompt in cui viene citato {competitor} e non tu.',

  'analyze_competitor_content.title.rival': 'Leggi le pagine che l’IA cita per {competitor}',
  'analyze_competitor_content.title.rivalPageOnly':
    'Leggi la pagina citata di {competitor}, {rivalPage}',
  'analyze_competitor_content.where': 'Concorrenti',
  'analyze_competitor_content.how.openRival': 'Apri le pagine che l’IA cita per {competitor}',

  'validate_competitive_gap.title.rival': 'Verifica di nuovo il divario con {competitor}',
  'validate_competitive_gap.where': 'Concorrenti',
  'validate_competitive_gap.how.wait': 'Attendi due settimane dopo che le modifiche sono online',
  'validate_competitive_gap.how.compare':
    'Confronta con la situazione all’apertura dell’azione: {figure}',
  'validate_competitive_gap.doneWhen.rival': 'Vieni citato almeno quanto {competitor}.',

  'prioritize_targets.rival.title':
    'Parti da {leadQ}, dove il vantaggio di {competitor} è maggiore',
  'prioritize_targets.rival.where': 'Concorrenti',
  'prioritize_targets.rival.how.others': {
    one: 'Poi l’altro prompt in cui è in vantaggio',
    other: 'Poi gli altri {n} prompt in cui è in vantaggio, partendo dal vantaggio più ampio',
  },
  'prioritize_targets.rival.doneWhen': 'Hai i prompt su cui lavorare, in ordine.',

  'analyze_competitor_citations.title': 'Scopri quali fonti citano {competitor} e non te',
  'analyze_competitor_citations.where': 'Citazioni',
  'analyze_competitor_citations.how.open':
    'Apri le risposte a {q}{on} che citano {competitor} e non te',
  'analyze_competitor_citations.how.openRival': 'Apri le risposte che citano {competitor} e non te',
  'analyze_competitor_citations.how.note':
    'Annota di chi sono le pagine usate come fonte: una testata, un sito di recensioni, un forum o {competitor} stesso',
  'analyze_competitor_citations.doneWhen': 'Sai quali fonti citano {competitor} e non te.',

  'identify_citation_gaps.title.sources':
    'Trova cosa scrivono di {competitor} e non di te su {sources}',
  'identify_citation_gaps.title': 'Trova le fonti che citano {competitor} e mai te',
  'identify_citation_gaps.where': 'Citazioni',
  'identify_citation_gaps.how.each': 'Su ciascuna, trova le pagine che citano {competitor}',
  'identify_citation_gaps.how.missing': 'Annota cosa dicono di {competitor} che non dicono di te',
  'identify_citation_gaps.doneWhen':
    'Hai, per ogni fonte, la pagina che cita {competitor} e cosa dice.',

  'identify_target_sources.title':
    'Scegli le fonti da conquistare per prime, a partire da {source}',
  'identify_target_sources.how.first': {
    one: '{source} è usato come fonte in {n} delle {read} risposte che citano {competitor} e non te',
    other:
      '{source} è usato come fonte in {n} delle {read} risposte che citano {competitor} e non te',
  },
  'identify_target_sources.how.firstAny':
    '{source} è la fonte più usata nelle risposte che citano {competitor} e non te',
  'identify_target_sources.how.others': 'Poi {others}',
  'identify_target_sources.how.kind':
    'Annota che tipo di sito è ciascuna: una testata, un sito di recensioni, un forum o un sito di riferimento',
  'identify_target_sources.doneWhen': 'Hai le fonti su cui lavorare, in ordine.',

  'strengthen_reference_asset.title.page':
    'Rendi {page} la pagina che le fonti possono citare su {q}',
  'strengthen_reference_asset.title': 'Crea una pagina che le fonti possano citare su {q}',
  'strengthen_reference_asset.how.sources':
    'Aggiungi i fatti e i confronti per cui {competitor} viene citato su {sources}',
  'strengthen_reference_asset.how.facts':
    'Aggiungi fatti, dati e confronti che altri possano citare',
  'strengthen_reference_asset.how.public':
    'Mantienila pubblica, aggiornata e facile da citare, poi pubblicala',
  'strengthen_reference_asset.doneWhen.page':
    '{page} contiene fatti che una fonte può citare su {q}.',
  'strengthen_reference_asset.doneWhen':
    'Una tua pagina contiene fatti che una fonte può citare su {q}.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: '{site} è usato come fonte in {n} risposta dell’IA ai tuoi prompt, e quella risposta non ti cita',
    other:
      '{site} è usato come fonte in {n} risposte dell’IA ai tuoi prompt, e nessuna di queste ti cita',
  },
  'source.figure.rival': {
    one: '{site} è usato come fonte in {n} risposta dell’IA ai tuoi prompt: cita un concorrente, non te',
    other:
      '{site} è usato come fonte in {n} risposte dell’IA ai tuoi prompt: nessuna ti cita, e {rivalOnly} citano un concorrente',
  },
  'source.figure.rare': {
    one: '{site} è usato come fonte in {n} risposta dell’IA ai tuoi prompt, e tu sei citato in {withBrand}',
    other:
      '{site} è usato come fonte in {n} risposte dell’IA ai tuoi prompt, e tu sei citato in {withBrand} di queste',
  },
  'source.rival': {
    one: '{competitor} è citato in {n} delle {read} risposte più recenti che usano {site} come fonte',
    other:
      '{competitor} è citato in {n} delle {read} risposte più recenti che usano {site} come fonte',
  },
  'source.pages': {
    one: 'La pagina che l’IA usa come fonte lì: {sitePages}',
    other: 'Le pagine che l’IA usa più spesso come fonte lì: {sitePages}',
  },

  'analyze_third_party_sources.title': 'Scopri come le risposte dell’IA usano {site}',
  'analyze_third_party_sources.how.prompts':
    'Leggi le risposte a {list} che usano questo sito come fonte',
  'analyze_third_party_sources.how.read':
    'Leggi le risposte che usano questo sito come fonte, e cosa ne riprendono',
  'analyze_third_party_sources.how.others': {
    one: 'Poi fai lo stesso per l’altro sito',
    other: 'Poi fai lo stesso per gli altri {n} siti',
  },
  'analyze_third_party_sources.doneWhen':
    'Sai quali pagine di {site} l’IA usa come fonte, e cosa dicono.',

  'identify_inclusion_path.title': 'Trova un modo legittimo per comparire su {site}',
  'identify_inclusion_path.how.role.publication':
    'Cerca i canali previsti dal sito: una pagina per collaboratori o guest post, una richiesta di commenti di esperti o un modulo di rettifica',
  'identify_inclusion_path.how.role.community':
    'Trova le discussioni che le risposte usano come fonte, e dove un brand può rispondere a proprio nome',
  'identify_inclusion_path.how.role.social':
    'Trova i post e i creator che l’IA usa come fonte lì, e cosa potresti pubblicare sugli stessi temi',
  'identify_inclusion_path.how.role.review':
    'Verifica se hai una scheda su {site}: rivendicala o creala, e chiedi recensioni ai clienti nel modo consentito dal sito',
  'identify_inclusion_path.how.role.reference':
    'Leggi come decide cosa includere: non puoi aggiungerti da solo, ma le fonti indipendenti su di te aiutano',
  'identify_inclusion_path.how.role.any':
    'Cerca come un brand ci arriva: una scheda, una pagina per collaboratori o una pagina che confronta le opzioni',
  'identify_inclusion_path.how.rules':
    'Leggi le sue regole su brand e autopromozione prima di iniziare',
  'identify_inclusion_path.doneWhen':
    'Sai come un brand come il tuo arriva su {site}, e quali regole valgono.',

  'prepare_contribution.title': 'Prepara cosa aggiungeresti a {site}',
  'prepare_contribution.how.role.publication':
    'Scrivi la bozza di un commento da esperto o di una proposta, con fatti che solo tu hai',
  'prepare_contribution.how.role.community':
    'Scrivi la bozza di una risposta utile alla discussione principale, dicendo chi sei',
  'prepare_contribution.how.role.social':
    'Scrivi la bozza di un post che prima di tutto aiuti e citi chiaramente il tuo brand',
  'prepare_contribution.how.role.review':
    'Prepara la tua scheda: cosa fai, per chi è, prezzi e screenshot',
  'prepare_contribution.how.role.reference':
    'Raccogli gli articoli e le recensioni indipendenti che parlano del tuo brand',
  'prepare_contribution.how.role.any':
    'Scrivi la bozza di cosa aggiungeresti, utile ai lettori prima ancora di citarti',
  'prepare_contribution.how.prompt': 'Fai in modo che risponda a {q}',
  'prepare_contribution.how.page': 'Sostienila con la tua pagina {page}',
  'prepare_contribution.doneWhen': 'Hai una bozza pronta per {site}.',

  'prepare_outreach.title': 'Prepara la tua richiesta a {site}',
  'prepare_outreach.how.what': 'Spiega cosa aggiungeresti e come aiuta i suoi lettori',
  'prepare_outreach.how.page': 'Indica la pagina in cui starebbe bene: {sitePage}',
  'prepare_outreach.how.channel':
    'Prevedi di inviarla tramite la pagina di invio o di contatto del sito stesso',
  'prepare_outreach.doneWhen': 'La tua richiesta a {site} è pronta da inviare.',

  'execute_outreach.title': 'Invia la tua richiesta a {site}',
  'execute_outreach.how.channel':
    'Inviala tramite la pagina di invio o di contatto del sito stesso',
  'execute_outreach.how.note': 'Annota la data e cosa hai inviato',
  'execute_outreach.doneWhen': 'La tua richiesta a {site} è stata inviata.',

  'track_third_party_status.title': 'Segui la tua richiesta a {site}',
  'track_third_party_status.how.wait': 'Ricontrolla dopo due settimane',
  'track_third_party_status.how.note':
    'Annota se sei stato aggiunto, rifiutato o se ti hanno chiesto altro',
  'track_third_party_status.doneWhen': 'Sai a che punto è la tua richiesta a {site}.',

  'validate_third_party_presence.title':
    'Verifica che le risposte che usano {site} come fonte ora ti citino',
  'validate_third_party_presence.where': 'Citazioni',
  'validate_third_party_presence.how.wait': 'Attendi due settimane dopo essere comparso su {site}',
  'validate_third_party_presence.how.compare':
    'Confronta con la situazione all’apertura dell’azione: {figure}',
  'validate_third_party_presence.doneWhen':
    'Almeno una risposta dell’IA che usa {site} come fonte ti cita.',

  'validate_third_party_citation.title':
    'Verifica che più risposte che usano {site} come fonte ti citino',
  'validate_third_party_citation.where': 'Citazioni',
  'validate_third_party_citation.how.wait': 'Attendi due settimane dopo le tue modifiche su {site}',
  'validate_third_party_citation.how.compare':
    'Confronta con la situazione all’apertura dell’azione: {figure}',
  'validate_third_party_citation.doneWhen':
    'Più risposte dell’IA che usano {site} come fonte ti citano.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Più di {n} risposta dell’IA che usa {site} come fonte ti cita.',
    other: 'Più di {n} risposte dell’IA che usano {site} come fonte ti citano.',
  },

  'identify_target_sources.site.title': 'Scegli il sito da cui partire: {site}',
  'analyze_competitor_content.site.title': 'Scopri cosa dice {site} su {competitor}',
  'analyze_competitor_content.site.how.openPage': 'Apri {sitePage} e trova dove cita {competitor}',
  'analyze_competitor_content.site.how.open': 'Su {site}, trova le pagine che citano {competitor}',
  'analyze_competitor_content.site.how.list':
    'Elenca cosa dicono di {competitor}: fatti, confronti, prezzi, recensioni',
  'analyze_competitor_content.site.how.keep': 'Tieni i tre punti su cui potresti eguagliarlo lì',
  'analyze_competitor_content.site.doneWhen':
    'Hai tre punti che {site} riconosce a {competitor} e non a te.',
  'identify_citation_gaps.site.title': 'Trova le pagine di {site} che ti lasciano fuori',
  'identify_citation_gaps.site.how.each':
    'Su ciascuna, annota quali brand cita e cosa dice di loro',
  'identify_citation_gaps.site.doneWhen':
    'Sai quali pagine di {site} l’IA usa come fonte senza citarti, e chi citano al posto tuo.',
  'strengthen_reference_asset.how.site':
    'Aggiungi fatti, dati e confronti che {site} potrebbe citare',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: '{query} ha avuto {impressions} impressioni e {clicks} clic su Google nell’ultima settimana',
    other:
      '{query} ha avuto {impressions} impressioni e {clicks} clic su Google nell’ultima settimana',
  },
  'search.position': 'Il tuo risultato è in media in posizione {position}',
  'search.ctr':
    '{ctr}% di chi cerca clicca sul tuo risultato, mentre in quella posizione di solito lo fa circa {expected}%',
  'search.decline': {
    one: 'I clic sono scesi da {before} a {now} rispetto alla settimana precedente',
    other: 'I clic sono scesi da {before} a {now} rispetto alla settimana precedente',
  },
  'search.prompt': 'La query corrisponde al tuo prompt {prompt}',
  'search.figure.fanout': {
    one: 'L’IA ha cercato {query} mentre rispondeva a {n} dei tuoi prompt, e quella risposta non ti cita',
    other:
      'L’IA ha cercato {query} mentre rispondeva a {n} dei tuoi prompt, e nessuna di quelle risposte ti cita',
  },
  'search.rival': {
    one: '{competitor} è citato in {n} delle {read} risposte più recenti in cui l’IA ha cercato {query}',
    other:
      '{competitor} è citato in {n} delle {read} risposte più recenti in cui l’IA ha cercato {query}',
  },
  'search.others': 'Poi {queries}',
  'queries.more': { one: '{list} e {n} altra', other: '{list} e altre {n}' },
  'search.others.count': {
    one: 'Poi l’altra query',
    other: 'Poi le altre {n} query',
  },

  'analyze_gsc_demand.title': 'Scopri come le persone cercano {query} su Google',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'Sai quanto spesso le persone cercano {query}, quanto spesso cliccano sul tuo risultato e quale prompt monitora questa query.',

  'analyze_gsc_ctr.title': 'Scopri perché poche persone cliccano sul tuo risultato per {query}',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Cerca {query} su Google e leggi il titolo e la descrizione del tuo risultato',
  'analyze_gsc_ctr.how.compare':
    'Confrontali con i risultati sopra il tuo: cosa promettono che il tuo non promette?',
  'analyze_gsc_ctr.doneWhen': 'Sai cosa cambiare nel titolo e nella descrizione per {query}.',

  'map_queries_to_prompts.title': 'Abbina ogni query al prompt che la monitora',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} corrisponde al tuo prompt {prompt}',
  'map_queries_to_prompts.how.none':
    '{query} non ha ancora un prompt: aggiungine uno che ponga questa domanda',
  'map_queries_to_prompts.how.rest': {
    one: 'Controlla allo stesso modo l’altra query',
    other: 'Controlla allo stesso modo le altre {n} query',
  },
  'map_queries_to_prompts.doneWhen':
    'Ogni query ha un prompt che la monitora nelle risposte dell’IA.',

  'validate_gsc.title': 'Verifica i clic da Google su {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Attendi due settimane dopo che le modifiche sono online',
  'validate_gsc.how.compare': 'Confronta con la situazione all’apertura dell’azione: {figure}',
  'validate_gsc.doneWhen': 'I clic su {query} restano stabili o aumentano.',
  'validate_gsc.doneWhen.back': {
    one: 'I clic su {query} sono tornati a {clicksBefore} a settimana.',
    other: 'I clic su {query} sono tornati a {clicksBefore} a settimana.',
  },
  'validate_gsc.doneWhen.ctr': 'Oltre {ctr}% di chi cerca {query} clicca sul tuo risultato.',

  'analyze_fanout_gap.title': 'Scopri cosa trova l’IA quando cerca {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'L’IA ha fatto questa ricerca mentre rispondeva a {list}',
  'analyze_fanout_gap.how.pages':
    'Apri quelle risposte e annota le pagine trovate dalla ricerca, e se una di queste è tua',
  'analyze_fanout_gap.doneWhen':
    'Sai quali pagine trova l’IA per {query}, e se una di queste è tua.',

  'prioritize_targets.search.title': 'Inizia dalla query {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'Hai le query su cui lavorare, in ordine.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'L’IA ti cita nel {now}% delle risposte nella località {region}, contro il {before}% nella località {best}',
  'place.platformGap':
    '{platform} ti cita o usa le tue pagine come fonte nel {now}% dei tuoi prompt, contro il {before}% di {best}',
  'place.platformFall':
    '{platform} ti ha citato nel {before}% delle sue risposte la settimana precedente e nel {now}% questa settimana',
  'paid.figure':
    'La tua spesa Google Ads sui termini di ricerca di questo prompt è salita da {before} a {now} negli ultimi 30 giorni',
  'paid.clicks': {
    one: 'Quegli annunci hanno ottenuto {n} clic',
    other: 'Quegli annunci hanno ottenuto {n} clic',
  },
  'paid.terms': 'I termini di ricerca: {terms}',
  'analyze_country_gap.title': 'Scopri perché l’IA ti cita meno nella località {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Inizia dai prompt a cui l’IA risponde nella località {region} senza citarti: {list}',
  'analyze_country_gap.how.compare':
    'Confronta le loro risposte nelle località {region} e {bestRegion}: annota le fonti e i brand che ciascuna cita',
  'analyze_country_gap.how.cited':
    'Annota le fonti e i brand citati dalle risposte nella località {region}',
  'analyze_country_gap.how.local':
    'Verifica che le tue pagine parlino al pubblico nella località {region}: prezzi locali, consegna, lingue ed esempi',
  'analyze_country_gap.doneWhen':
    'Sai cosa citano le risposte nella località {region} che le tue pagine non coprono.',
  'validate_country_visibility.title': 'Verifica che l’IA ti citi di più nella località {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'Attendi due settimane dopo che le modifiche sono online',
  'validate_country_visibility.how.compare':
    'Confronta con la situazione all’apertura dell’azione: {figure}',
  'validate_country_visibility.doneWhen':
    'Le risposte dell’IA nella località {region} ti citano più spesso rispetto all’apertura dell’azione.',
  'validate_country_visibility.doneWhen.more':
    'Oltre {rateNow}% delle risposte dell’IA nella località {region} ti citano.',
  'validate_platform_visibility.how.compare':
    'Confronta con la situazione all’apertura dell’azione: {figure}',
  'review_paid_overlap.title': 'Rivedi la tua spesa Google Ads su {paidPrompt}',
  'review_paid_overlap.where': 'Annunci',
  'review_paid_overlap.how.check':
    'Le risposte dell’IA ti citano già tra i primi per questo prompt: verifica se gli annunci portano vendite che quelle risposte non portano',
  'review_paid_overlap.how.decide':
    'Abbassa le offerte o metti in pausa i termini per due settimane, e osserva le tue vendite',
  'review_paid_overlap.doneWhen':
    'Hai deciso se mantenere, ridurre o mettere in pausa la spesa su {paidPrompt}.',
  'check_product_prices.title': 'Controlla il prezzo di {products}',
  'check_product_prices.where': 'Il tuo negozio e il feed prodotti',
  'check_product_prices.how.product':
    '{product}: l’AI mostra {shown}, il tuo catalogo indica {price}',
  'check_product_prices.how.page':
    'Apri la pagina del prodotto e controlla che il prezzo visibile e quello nei dati strutturati siano quelli del catalogo',
  'check_product_prices.how.feed':
    'Controlla lo stesso prezzo nel feed prodotti o nell’account commerciante e fallo rileggere se è vecchio',
  'check_product_prices.doneWhen':
    'La pagina del prodotto, i suoi dati strutturati e il feed danno lo stesso prezzo per {products}.',
  'link_in_stock_products.title': 'Collega {products} a prodotti disponibili',
  'link_in_stock_products.where': 'Le pagine dei prodotti esauriti',
  'link_in_stock_products.how.product':
    '{product} (risposte AI in 7 giorni: {n}): aggiungi un link a un prodotto simile disponibile',
  'link_in_stock_products.how.link':
    '{product} (risposte AI in 7 giorni: {n}): aggiungi link a {links}',
  'link_in_stock_products.how.back':
    'Se un prodotto tornerà, scrivi quando nella sua pagina e aggiorna il feed appena è disponibile',
  'link_in_stock_products.doneWhen':
    'La pagina di {products} rimanda a un prodotto disponibile, o il prodotto è di nuovo disponibile.',
};
