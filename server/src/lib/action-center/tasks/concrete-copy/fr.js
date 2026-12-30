/** Concrete tasks' words in French (en.js has the keys). */
export default {
  'quote.open': '« ',
  'quote.close': ' »',
  'list.separator': ', ',
  'list.last': ' et ',
  'subject.more': {
    one: '{q} et {n} Prompt associé',
    other: '{q} et {n} Prompts associés',
  },
  'engines.any': 'les moteurs d’IA',
  on: ' sur {platforms}',
  answers: 'Réponses de l’IA à {q}{on}',

  'analyze_competitor_visibility.title':
    'Voir où {competitor} est mentionné avant vous pour {subject}',
  'analyze_competitor_visibility.how.open': 'Ouvrir les réponses de l’IA à {q}{on}',
  'analyze_competitor_visibility.how.mark':
    'Marquer chaque réponse qui mentionne {competitor} et pas vous',
  'analyze_competitor_visibility.how.pages': 'Noter les pages citées à côté de {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'Vous pouvez lister les réponses à {q} qui mentionnent {competitor} et pas vous.',

  'analyze_ai_responses.title': 'Lire comment {engines} répondent à {subject}',
  'analyze_ai_responses.how.open': 'Ouvrir chaque réponse à {q}{on}',
  'analyze_ai_responses.how.brands': 'Noter les marques que chaque réponse mentionne, dans l’ordre',
  'analyze_ai_responses.how.pages': 'Noter les pages que chaque réponse cite',
  'analyze_ai_responses.doneWhen':
    'Vous savez qui chaque réponse à {q} mentionne et quelles pages elle cite.',

  'analyze_competitor_content.title.rivalPage':
    'Comparer la page citée de {competitor}, {rivalPage}, à la vôtre pour {q}',
  'analyze_competitor_content.title': 'Comparer ce que {competitor} publie sur {q} avec votre page',
  'analyze_competitor_content.how.openRivalPage': 'Ouvrir {url}',
  'analyze_competitor_content.how.openCited':
    'Ouvrir les pages que l’IA cite pour {competitor} sur {q}',
  'analyze_competitor_content.how.list':
    'Lister ce à quoi elle répond et pas votre page : faits, comparaisons, prix, FAQ',
  'analyze_competitor_content.how.keep':
    'Retenir les trois points qui valent la peine d’être ajoutés à votre page',
  'analyze_competitor_content.doneWhen':
    'Vous avez trois points que {competitor} couvre et pas votre page.',

  'analyze_citations.title': 'Lister les pages que l’IA cite pour {subject}{cited}',
  'analyze_citations.how.open': 'Ouvrir les citations des réponses à {subject}',
  'analyze_citations.how.whose':
    'Noter quelles pages citées sont les vôtres, celles d’un concurrent ou d’un tiers',
  'analyze_citations.how.top': 'Noter ce que couvre la page la plus citée',
  'analyze_citations.doneWhen':
    'Vous savez quelles pages sont citées, à qui elles appartiennent et si la vôtre en fait partie.',

  'identify_content_gaps.title.page': 'Trouver ce qui manque à {page} pour répondre à {subject}',
  'identify_content_gaps.title': 'Trouver ce qui manque à votre site pour répondre à {subject}',
  'identify_content_gaps.how.ask':
    'Poser {q} comme le ferait un acheteur, et noter les questions qu’elle contient',
  'identify_content_gaps.how.check.page': 'Vérifier auxquelles {page} répond',
  'identify_content_gaps.how.check': 'Vérifier auxquelles vos pages répondent',
  'identify_content_gaps.how.list':
    'Lister celles auxquelles aucune page de votre site ne répond encore',
  'identify_content_gaps.doneWhen':
    'Vous avez une courte liste des questions de {q} auxquelles votre site ne répond pas.',
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Trouver les questions laissées sans réponse sur {pages}',
  'identify_content_gaps.pages.how.checks':
    'Dans les résultats de l’Audit du site pour {first}, lire ce que ces vérifications ont trouvé : {checks}',
  'identify_content_gaps.pages.how.audit':
    'Dans les résultats de l’Audit du site pour {first}, lire ce que les vérifications de contenu ont trouvé',
  'identify_content_gaps.pages.how.list':
    'Lister les questions auxquelles chaque page devrait répondre et ne répond pas, puis faire de même pour les autres',
  'identify_content_gaps.pages.doneWhen':
    'Vous avez les questions auxquelles répondre sur chacune des pages {pages}.',

  'optimize_content.pageOnly.title': 'Mettre à jour {page} pour que l’IA puisse la citer',
  'optimize_content.pageOnly.how.open': 'Ouvrir {url}',
  'optimize_content.pageOnly.how.answer':
    'Placer en haut une réponse directe, en deux phrases, à la question principale de la page',
  'optimize_content.pageOnly.how.faq':
    'Ajouter une courte FAQ avec les questions que les acheteurs se posent à ce sujet',
  'optimize_content.pageOnly.how.publish': 'Publier la modification',
  'optimize_content.pageOnly.doneWhen':
    '{page} commence par une réponse directe et sa FAQ est en ligne.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'Mettre à jour {pages} pour que l’IA puisse les citer',
  'optimize_content.pages.how.first':
    'Ouvrir {first} et répondre dès ses deux premières phrases à la question qu’elle traite',
  'optimize_content.pages.how.others':
    'Faire de même sur les autres pages, puis publier les modifications',
  'optimize_content.pages.doneWhen':
    'Chacune des pages {pages} commence par une réponse directe et a une FAQ.',
  'optimize_content.title.page': 'Mettre à jour {page} pour répondre à {subject}',
  'optimize_content.title': 'Mettre à jour la page qui doit répondre à {subject}',
  'optimize_content.how.answer':
    'Ajouter une réponse directe à {q} dans le premier paragraphe de la page',
  'optimize_content.how.faq':
    'Ajouter, sous forme de courte FAQ, les faits que donnent les pages citées et qui manquent à la vôtre',
  'optimize_content.how.compare':
    'Dire clairement comment vous vous situez par rapport à {competitor}',
  'optimize_content.how.publish': 'Publier la modification',
  'optimize_content.doneWhen.page':
    '{page} répond à {q} dès son premier paragraphe, et la modification est en ligne.',
  'optimize_content.doneWhen':
    'La page répond à {q} dès son premier paragraphe, et la modification est en ligne.',

  'refresh_content.title.subject': 'Actualiser {page} pour {subject}',
  'refresh_content.title': 'Actualiser {page}',
  'refresh_content.how.open': 'Ouvrir {url}',
  'refresh_content.how.facts': 'Mettre à jour les faits, prix et dates obsolètes',
  'refresh_content.how.answer': 'Ajouter une réponse directe à {q}',
  'refresh_content.how.changes': 'Ajouter ce qui a changé depuis sa rédaction',
  'refresh_content.how.publish': 'La publier avec une nouvelle date de « mise à jour »',
  'refresh_content.doneWhen':
    '{page} affiche les faits de cette année et une nouvelle date de « mise à jour ».',

  'create_content_brief.title.work': 'Rédiger le brief de {work}',
  'create_content_brief.title': 'Rédiger le brief d’une nouvelle page qui répond à {subject}',
  'create_content_brief.how.prompt': 'Nommer d’abord le Prompt auquel elle répond : {q}',
  'create_content_brief.how.questions':
    'Lister les questions auxquelles elle doit répondre, d’après les réponses de l’IA et les pages qu’elles citent',
  'create_content_brief.how.competitor':
    'Noter ce que couvrent les pages de {competitor}, pour mieux le couvrir',
  'create_content_brief.how.beat': 'Noter les pages qu’elle doit dépasser',
  'create_content_brief.doneWhen':
    'Le brief nomme le Prompt, les questions à traiter et les pages à dépasser.',

  'create_content_draft.title.work': 'Rédiger le brouillon de {work}',
  'create_content_draft.title': 'Rédiger le brouillon d’une nouvelle page qui répond à {subject}',
  'create_content_draft.how.brief': 'Rédiger à partir du brief',
  'create_content_draft.how.answer': 'Répondre à {q} dans le premier paragraphe',
  'create_content_draft.how.faq': 'Ajouter une courte FAQ pour les questions associées',
  'create_content_draft.doneWhen':
    'Un brouillon répond à {q} dès le premier paragraphe et est prêt à être publié.',

  'strengthen_entity_content.title': 'Faire dire à vos pages ce que vous proposez pour {subject}',
  'strengthen_entity_content.where': 'Vos pages À propos et produits',
  'strengthen_entity_content.how.check':
    'Vérifier comment vos pages À propos et produits décrivent ce que vous proposez pour {q}',
  'strengthen_entity_content.how.same':
    'Utiliser le même nom de marque, la même catégorie et les mêmes arguments sur chaque page',
  'strengthen_entity_content.how.facts':
    'Ajouter les faits que les réponses de l’IA répètent sur les autres et omettent sur vous',
  'strengthen_entity_content.doneWhen':
    'Vos pages À propos et produits disent ce que vous proposez pour {q}, avec les mêmes mots.',

  'add_internal_links.title': 'Créer des liens vers {page} depuis des pages associées',
  'add_internal_links.how.find.subject': 'Trouver deux ou trois de vos pages sur {subject}',
  'add_internal_links.how.find': 'Trouver deux ou trois de vos pages sur le même sujet',
  'add_internal_links.how.link':
    'Ajouter sur chacune un lien vers {page}, avec des mots qui disent à quoi elle répond',
  'add_internal_links.doneWhen': 'Au moins deux pages associées renvoient vers {page}.',
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Commencer par vos pages sur le même sujet : {from}',
  'add_internal_links.pages.title': 'Créer des liens vers {pages} depuis des pages associées',
  'add_internal_links.pages.how.find':
    'Trouver deux ou trois de vos pages sur le même sujet que {first}',
  'add_internal_links.pages.how.each': 'Faire de même pour chacune des autres pages',
  'add_internal_links.pages.doneWhen':
    'Au moins deux pages associées renvoient vers chacune des pages {pages}.',

  'publish_content.title.page': 'Publier la mise à jour de {page}',
  'publish_content.title.work': 'Publier {work}',
  'publish_content.title': 'Publier la page qui répond à {subject}',
  'publish_content.how.publish': 'Publier la modification',
  'publish_content.how.check': 'Ouvrir la page en ligne et vérifier que le nouveau texte y figure',
  'publish_content.doneWhen.page': '{page} affiche le nouveau texte en ligne.',
  'publish_content.doneWhen': 'La nouvelle page est en ligne.',

  'validate_ai_visibility.title': 'Vérifier que {engines} vous mentionnent pour {subject}',
  'validate_ai_visibility.how.open': 'Après les prochaines exécutions, ouvrir les réponses à {q}',
  'validate_ai_visibility.how.note': 'Noter sur quelles plateformes vous êtes désormais mentionné',
  'validate_ai_visibility.doneWhen':
    'Plus de réponses à {q} vous mentionnent qu’à l’ouverture de l’action.',

  'validate_competitive_gap.title': 'Vérifier l’écart avec {competitor} pour {subject}',
  'validate_competitive_gap.how.open': 'Après les prochaines exécutions, ouvrir les réponses à {q}',
  'validate_competitive_gap.how.count':
    'Compter les réponses qui mentionnent {competitor} et celles qui vous mentionnent',
  'validate_competitive_gap.doneWhen':
    'Vous êtes mentionné dans autant de réponses à {q} que {competitor}.',

  'validate_platform_visibility.title.subject':
    'Vérifier que {platform} vous mentionne pour {subject}',
  'validate_platform_visibility.title': 'Vérifier que {platform} vous mentionne à nouveau',
  'validate_platform_visibility.where.subject': 'Réponses de {platform} à {q}',
  'validate_platform_visibility.how.open':
    'Après les prochaines exécutions, ouvrir les réponses de {platform}',
  'validate_platform_visibility.how.note': 'Noter si vous êtes mentionné',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} vous mentionne pour {q} aussi souvent qu’avant la baisse.',
  'validate_platform_visibility.doneWhen':
    '{platform} vous mentionne aussi souvent qu’avant la baisse.',

  'validate_citations.title': 'Vérifier que l’IA cite {page} pour {subject}',
  'validate_citations.how.open':
    'Après les prochaines exécutions, ouvrir les citations des réponses à {subject}',
  'validate_citations.how.look': 'Chercher {page}',
  'validate_citations.doneWhen': 'Au moins une réponse à {q} cite {page}.',

  'validate_mentions.title': 'Vérifier que les réponses à {subject} vous mentionnent à nouveau',
  'validate_mentions.how.open': 'Après les prochaines exécutions, ouvrir les réponses à {q}',
  'validate_mentions.how.note': 'Noter si vous êtes mentionné',
  'validate_mentions.doneWhen': 'Les réponses à {q} vous mentionnent à nouveau.',

  'measure_action_outcome.title': 'Mesurer le résultat pour {subject}',
  'measure_action_outcome.how.wait': 'Attendre deux semaines d’exécutions après la modification',
  'measure_action_outcome.how.compare':
    'Comparer votre visibilité sur ces Prompts avec celle à l’ouverture de l’action',
  'measure_action_outcome.doneWhen':
    'Votre visibilité sur ces Prompts est supérieure à celle à l’ouverture de l’action.',

  'analyze_prompt_gap.title': 'Comprendre pourquoi vous êtes absent des réponses à {subject}',
  'analyze_prompt_gap.how.open': 'Ouvrir les réponses à {q}{on}',
  'analyze_prompt_gap.how.note': 'Noter les marques et les pages citées à votre place',
  'analyze_prompt_gap.doneWhen':
    'Vous savez qui les réponses à {q} mentionnent à votre place, et quelles pages elles citent.',

  'map_prompts_to_content.title': 'Choisir la page qui doit répondre à {subject}',
  'map_prompts_to_content.how.search': 'Chercher sur votre site les pages qui traitent de {q}',
  'map_prompts_to_content.how.pick':
    'Choisir celle qui est la plus proche de la question, ou noter qu’aucune ne convient',
  'map_prompts_to_content.doneWhen':
    'Une page est choisie pour répondre à {q}, ou il en faut une nouvelle.',

  'analyze_visibility_change.title': 'Voir ce qui a changé dans les réponses à {subject}',
  'analyze_visibility_change.how.compare':
    'Comparer les réponses à {q} de cette semaine avec celles de la semaine dernière',
  'analyze_visibility_change.how.note':
    'Noter qui a été ajouté ou retiré, et quelles pages sont désormais citées',
  'analyze_visibility_change.doneWhen':
    'Vous pouvez dire ce qui a changé dans les réponses à {q}, et pourquoi.',

  'analyze_mention_context.title': 'Lire les réponses à {subject} qui ne vous mentionnent plus',
  'analyze_mention_context.how.open': 'Ouvrir les réponses à {q}{on}',
  'analyze_mention_context.how.note':
    'Noter qui est mentionné à votre place et quelles pages sont citées',
  'analyze_mention_context.doneWhen':
    'Vous savez qui les réponses à {q} mentionnent à votre place.',

  'analyze_platform_gap.title.subject':
    'Comprendre pourquoi {platform} ne vous mentionne plus pour {subject}',
  'analyze_platform_gap.title': 'Voir où {platform} a cessé de vous mentionner',
  'analyze_platform_gap.where.subject': 'Réponses de {platform} à {q}',
  'analyze_platform_gap.how.open.subject': 'Ouvrir les réponses de {platform} à {q}',
  'analyze_platform_gap.how.open': 'Ouvrir les réponses de {platform}',
  'analyze_platform_gap.how.compare':
    'Les comparer avec celles d’une autre plateforme qui vous mentionne encore',
  'analyze_platform_gap.how.pages': 'Noter les pages que chacune cite',
  'analyze_platform_gap.doneWhen':
    'Vous savez quelles pages {platform} cite à la place des vôtres.',

  'identify_target_pages.title.page': 'Confirmer que {page} est la page gagnante pour {subject}',
  'identify_target_pages.title': 'Trouver votre page gagnante pour {subject}',
  'identify_target_pages.how.open': 'Ouvrir les citations des réponses à {subject}',
  'identify_target_pages.how.find':
    'Trouver laquelle de vos pages est citée, ou la plus proche de l’être',
  'identify_target_pages.doneWhen': 'Vous avez la page sur laquelle construire pour {q}.',

  'analyze_winning_pages.title':
    'Voir ce que les pages citées par l’IA pour {subject} ont en commun',
  'analyze_winning_pages.how.open': 'Ouvrir les pages citées dans les réponses à {subject}',
  'analyze_winning_pages.how.note':
    'Noter ce qu’elles partagent : une réponse directe, une liste, un tableau, une date',
  'analyze_winning_pages.doneWhen': 'Vous avez les deux ou trois points communs des pages citées.',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2; en.js explains the values).
  'prompts.more': {
    one: '{list} et {n} autre',
    other: '{list} et {n} autres',
  },
  'path.guides': 'guides',
  'path.compare': 'comparatif',
  'path.glossary': 'glossaire',
  'path.help': 'aide',
  'path.resources': 'ressources',
  'newPage.where': 'Nouvelle page · adresse suggérée {path}',
  'newPage.why': 'Aucune de vos pages ne répond encore à ces Prompts.',
  'newPage.why.closest':
    'Aucune de vos pages ne répond encore à ces Prompts. La plus proche est {closest} : vérifiez-la d’abord.',
  'newPage.why.folder': 'Votre site range ce type de pages sous {folder}.',

  'analyze_topic_gap.title': 'Voir quels Prompts de {topic} vous laissent de côté',
  'analyze_topic_gap.where': 'L’onglet Affecté de cette action, sous {topic}',
  'analyze_topic_gap.how.open':
    'Lire, pour chaque Prompt, le nombre de jours où vous êtes vu sur chaque plateforme',
  'analyze_topic_gap.how.cited': 'Noter les sites cités à votre place',
  'analyze_topic_gap.how.mark': 'Marquer les Prompts où vous n’êtes jamais vu',
  'analyze_topic_gap.doneWhen':
    'Vous savez quels Prompts de {topic} vous laissent de côté, et qui est cité à votre place.',

  'cluster_prompts.title': 'Regrouper {subject} selon la question qu’ils posent',
  'cluster_prompts.how.group': 'Rassembler les Prompts qu’une seule réponse couvre : {list}',
  'cluster_prompts.how.heading': 'Donner à chaque groupe un titre sur la page',
  'cluster_prompts.doneWhen': {
    one: 'Le Prompt figure sous un titre.',
    other: 'Chacun des {n} Prompts figure sous un titre.',
  },

  'identify_new_content_need.title': 'Confirmer qu’aucune de vos pages ne répond à {subject}',
  'identify_new_content_need.how.closest':
    'Ouvrir {closestUrl}, votre page la plus proche, et vérifier si elle répond à {q}',
  'identify_new_content_need.how.search': 'Chercher sur votre site une page qui répond à {q}',
  'identify_new_content_need.how.instead':
    'Si c’est le cas, la mettre à jour plutôt que d’écrire une nouvelle page',
  'identify_new_content_need.doneWhen.path':
    'Une nouvelle page à l’adresse {path} est confirmée, ou une page existante est choisie à la place.',
  'identify_new_content_need.doneWhen':
    'Une nouvelle page est confirmée, ou une page existante est choisie à la place.',

  'create_content_brief.title.newPage':
    'Rédiger le brief de la nouvelle page {path} pour {subject}',
  'create_content_brief.how.headings': 'Faire de chaque Prompt un titre : {list}',
  'create_content_brief.how.structure.comparison':
    'Prévoir un tableau qui compare les options sur lesquelles portent ces Prompts',
  'create_content_brief.how.structure.best_of':
    'Prévoir une liste classée, avec une raison d’une ligne pour chaque choix',
  'create_content_brief.how.structure.guide':
    'Prévoir les étapes dans l’ordre, avec un titre pour chacune',
  'create_content_brief.how.structure.definition':
    'Commencer par une définition en deux phrases, puis les détails',
  'create_content_brief.how.structure.buying_guide':
    'Prévoir comment choisir, critère par critère, avec les produits adaptés à chacun',

  'create_content_draft.how.answerEach':
    'Sous chaque titre, répondre à son Prompt dans les 40–60 premiers mots',
  'create_content_draft.how.proof.ecommerce':
    'Montrer les produits adaptés à chaque Prompt, avec le prix et la caractéristique décisive',
  'create_content_draft.how.proof.b2b':
    'Dire à qui s’adresse chaque réponse, ce qu’elle coûte, et donner un exemple client',
  'create_content_draft.how.proof.b2c':
    'Dire ce que cela coûte, où c’est disponible et comment réserver ou s’inscrire',
  'create_content_draft.how.proof.app':
    'Montrer chaque étape dans votre application, avec une capture d’écran',
  'create_content_draft.how.proof.none':
    'Appuyer chaque réponse sur un fait, un chiffre ou un exemple',
  'create_content_draft.doneWhen.newPage':
    'Le brouillon de {path} répond à {list}, chacun sous son propre titre.',
  'create_content_draft.doneWhen.list':
    'Un brouillon répond à {list}, chacun sous son propre titre, et est prêt à être publié.',

  'add_internal_links.newPage.title': 'Créer un lien de {closest} vers la nouvelle page {path}',
  'add_internal_links.newPage.how.open': 'Ouvrir {closestUrl}',
  'add_internal_links.newPage.how.link':
    'Ajouter un lien vers {path} sur des mots qui désignent {topic}',
  'add_internal_links.newPage.doneWhen': '{closest} renvoie vers {path}.',

  'publish_content.title.newPage': 'Publier {path}',
  'publish_content.how.track': {
    one: 'Continuer à suivre son Prompt',
    other: 'Continuer à suivre ses {n} Prompts',
  },
  'publish_content.doneWhen.newPage': '{path} est en ligne et répond à {list}.',

  'optimize_content.how.answerEach':
    'Répondre à {list}, chacun sous son propre titre, dès les premières phrases',

  'validate_topic_sov.title': 'Vérifier à nouveau les Prompts de {topic} après la modification',
  'validate_topic_sov.where': 'L’onglet Affecté de cette action, sous {topic}',
  'validate_topic_sov.how.wait':
    'Attendre deux semaines d’exécutions après la mise en ligne de la page',
  'validate_topic_sov.how.compare':
    'Comparer avec aujourd’hui, pour chaque Prompt, le nombre de jours où vous êtes vu sur chaque plateforme',
  'validate_topic_sov.doneWhen':
    'Vous êtes vu plus souvent sur les Prompts de {topic} qu’à l’ouverture de l’action.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} et {n} autre',
    other: '{list} et {n} autres',
  },
  'identify_target_pages.pages.title': 'Confirmer les pages à traiter : {pages}',
  'identify_target_pages.pages.how.open': 'Ouvrir {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'La plus ancienne a été mise à jour il y a {n} jour',
    other: 'La plus ancienne a été mise à jour il y a {n} jours',
  },
  'identify_target_pages.pages.how.drop': 'Écarter celles qui n’existent plus ou ne comptent plus',
  'identify_target_pages.pages.doneWhen': 'Vous avez la liste des pages à modifier.',

  'analyze_site_audit.title': 'Ouvrir les résultats de l’Audit du site pour {pages}',
  'analyze_site_audit.where': 'Audit du site, page par page',
  'analyze_site_audit.how.open':
    'Ouvrir le dernier audit de {first}, puis celui de chacune des autres',
  'analyze_site_audit.how.checks': 'Noter où chacune de ces vérifications échoue : {checks}',
  'analyze_site_audit.how.list': 'Noter chaque vérification qui échoue et la page concernée',
  'analyze_site_audit.doneWhen': 'Vous savez ce qui échoue sur chacune des pages {pages}.',

  'prioritize_targets.pages.title': 'Classer {pages} par importance, la plus importante d’abord',
  'prioritize_targets.pages.how.visits':
    'Commencer par les pages que les réponses de l’IA citent ou vers lesquelles elles envoient des visites',
  'prioritize_targets.pages.how.checks':
    'Puis les pages qui échouent au plus grand nombre de vérifications',
  'prioritize_targets.pages.doneWhen': 'Vous avez l’ordre dans lequel traiter {pages}.',

  'fix_technical_issue.title': 'Corriger les vérifications qui échouent sur {pages}',
  'fix_technical_issue.how.checks': 'Corriger {checks}, en commençant par {first}',
  'fix_technical_issue.how.each':
    'Ouvrir l’audit de chaque page et corriger ce qui échoue, en commençant par {first}',
  'fix_technical_issue.how.live': 'Publier les modifications',
  'fix_technical_issue.doneWhen': 'Les corrections sont en ligne sur {pages}.',

  'fix_crawler_access.title.bots': 'Autoriser {bots} à explorer {pages}',
  'fix_crawler_access.title': 'Permettre aux robots d’exploration IA d’accéder à {pages}',
  'fix_crawler_access.how.robots': 'Dans {robots}, supprimer les règles Disallow pour {bots}',
  'fix_crawler_access.how.robotsAny':
    'Chercher dans {robots} les règles qui bloquent les robots d’exploration IA',
  'fix_crawler_access.how.firewall':
    'Demander à la personne qui gère votre pare-feu ou votre CDN de laisser passer {firewall}',
  'fix_crawler_access.how.check':
    'Ouvrir {first} sans être connecté et vérifier que la page se charge',
  'fix_crawler_access.doneWhen.bots': 'L’exploration de {pages} est ouverte à {bots}.',
  'fix_crawler_access.doneWhen': 'Les robots d’exploration IA peuvent accéder à {pages}.',

  'fix_structured_data.title': 'Corriger les données structurées sur {pages}',
  'fix_structured_data.how.types': 'Conserver le balisage {types} des pages et le rendre valide',
  'fix_structured_data.how.add':
    'Ajouter du JSON-LD qui indique ce qu’est chaque page, par exemple Organization, Product, Article ou FAQPage',
  'fix_structured_data.how.checks': 'Corriger ce que l’Audit du site signale : {checks}',
  'fix_structured_data.how.test': 'Tester {first} dans le test des résultats enrichis de Google',
  'fix_structured_data.doneWhen': 'Chacune des pages {pages} a des données structurées valides.',

  'fix_canonical.title': 'Corriger la balise canonique sur {pages}',
  'fix_canonical.how.missing': 'Ajouter à {first} une balise canonique qui pointe vers {firstUrl}',
  'fix_canonical.how.invalid':
    'La balise canonique de {first} est mal formée : la faire pointer vers {firstUrl}',
  'fix_canonical.how.other_host':
    'La balise canonique de {first} pointe vers {canonical}, sur un autre site : la faire pointer vers {firstUrl}',
  'fix_canonical.how.redirect.to':
    'La balise canonique de {first} pointe vers une redirection : la faire pointer vers {to}, où elle aboutit',
  'fix_canonical.how.redirect':
    'La balise canonique de {first} pointe vers une redirection : la faire pointer vers la page où elle aboutit',
  'fix_canonical.how.noindex':
    'La balise canonique de {first} pointe vers {canonical}, une page noindex : la faire pointer vers {firstUrl}',
  'fix_canonical.how.not_found':
    'La balise canonique de {first} pointe vers {canonical}, qui n’existe pas : la faire pointer vers {firstUrl}',
  'fix_canonical.how.error_status':
    'La balise canonique de {first} pointe vers {canonical}, qui renvoie une erreur : la faire pointer vers {firstUrl}',
  'fix_canonical.how.point': 'Faire pointer la balise canonique de {first} vers {firstUrl}',
  'fix_canonical.how.others': 'Vérifier de la même façon la balise canonique des autres pages',
  'fix_canonical.doneWhen':
    'Chacune des pages {pages} se désigne elle-même comme canonique, ou désigne la page en ligne à laquelle elle appartient.',

  'fix_broken_target.title': 'Réparer les pages citées qui ne se chargent pas : {pages}',
  'fix_broken_target.how.status': 'Les visiteurs IA de {first} reçoivent un code {status}',
  'fix_broken_target.how.redirect':
    'Rediriger {first} vers {redirect}, la page fonctionnelle la plus proche',
  'fix_broken_target.how.restore':
    'Rétablir {first}, ou la rediriger vers la page fonctionnelle la plus proche',
  'fix_broken_target.how.others': 'Faire de même pour les autres pages',
  'fix_broken_target.doneWhen':
    'Chacune des pages {pages} se charge, ou redirige vers une page fonctionnelle.',

  'analyze_entity_signals.title': 'Vérifier comment votre marque est décrite sur {pages}',
  'analyze_entity_signals.how.open': 'Ouvrir {first} et lire ce que la page dit de votre marque',
  'analyze_entity_signals.how.compare':
    'Comparer son nom, sa description et ses liens avec votre page À propos',
  'analyze_entity_signals.how.note': 'Noter ce qui manque ou dit autre chose',
  'analyze_entity_signals.doneWhen': 'Vous avez la liste de ce qu’il faut changer sur {pages}.',

  'analyze_internal_links.title': 'Compter les liens vers {pages} depuis vos autres pages',
  'analyze_internal_links.how.count': {
    one: '{first} a {n} lien interne',
    other: '{first} a {n} liens internes',
  },
  'analyze_internal_links.how.find':
    'Trouver les pages associées qui ne renvoient pas encore vers elles',
  'analyze_internal_links.how.from':
    'Vérifier si vos pages sur le même sujet renvoient vers {first} : {from}',
  'analyze_internal_links.doneWhen':
    'Vous savez quelles pages doivent renvoyer vers chacune des pages {pages}.',

  'validate_technical_fix.title': 'Relancer l’Audit du site sur {pages}',
  'validate_technical_fix.where': 'Audit du site',
  'validate_technical_fix.how.wait':
    'Une fois les modifications en ligne, auditer à nouveau chaque page',
  'validate_technical_fix.how.checks': 'Vérifier que celles-ci réussissent désormais : {checks}',
  'validate_technical_fix.doneWhen': 'Ce qui échouait réussit désormais sur {pages}.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Examiner les visites IA sur {pages}',
  'analyze_ai_traffic.where': 'Trafic référent IA',
  'analyze_ai_traffic.how.fell': 'Les visites IA sur {first} ont baissé de {before} à {now}',
  'analyze_ai_traffic.how.rose': 'Les visites IA sur {first} ont augmenté de {before} à {now}',
  'analyze_ai_traffic.how.visits': {
    one: '{first} a reçu {n} visite IA au cours des deux dernières semaines',
    other: '{first} a reçu {n} visites IA au cours des deux dernières semaines',
  },
  'analyze_ai_traffic.how.sources': 'La plupart venaient de {sources}',
  'analyze_ai_traffic.how.others': 'Vérifier si les autres pages ont évolué de la même façon',
  'analyze_ai_traffic.doneWhen':
    'Vous savez comment les visites IA sur {pages} ont évolué, et d’où elles viennent.',

  'analyze_ga4_outcomes.title': 'Voir ce que font les visiteurs IA sur {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{engaged} % des visites IA sur {first} ont été des sessions avec engagement, contre {siteEngaged} % sur l’ensemble du site',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} a enregistré {n} événement clé issu des visites IA : {keyRate} pour 100 visites, contre {siteKeyRate} sur l’ensemble du site',
    other:
      '{first} a enregistré {n} événements clés issus des visites IA : {keyRate} pour 100 visites, contre {siteKeyRate} sur l’ensemble du site',
  },
  'analyze_ga4_outcomes.how.path':
    'Noter où les visiteurs IA partent, et sur quoi ils cliquent en premier',
  'analyze_ga4_outcomes.doneWhen': 'Vous savez où les visiteurs IA de {pages} s’arrêtent.',

  'improve_cta_path.title': 'Donner aux visiteurs IA de {pages} une prochaine étape claire',
  'improve_cta_path.how.top':
    'En haut de {first}, ajouter un lien vers la prochaine étape d’un visiteur, par exemple un produit, les tarifs ou une inscription',
  'improve_cta_path.how.rate':
    'Viser le taux du site, {siteKeyRate} événements clés pour 100 visites : {first} en a {keyRate}',
  'improve_cta_path.how.others': 'Faire de même sur les autres pages',
  'improve_cta_path.doneWhen':
    'Chacune des pages {pages} montre aux visiteurs IA où aller ensuite.',

  'validate_ai_traffic.title': 'Vérifier à nouveau les visites IA sur {pages}',
  'validate_ai_traffic.where': 'Trafic référent IA',
  'validate_ai_traffic.how.compare': {
    one: 'Comparer avec {n} visite IA, le chiffre actuel de {first}',
    other: 'Comparer avec {n} visites IA, le chiffre actuel de {first}',
  },
  'validate_ai_traffic.how.wait': 'Attendre deux semaines après la mise en ligne des modifications',
  'validate_ai_traffic.doneWhen': 'Les visites IA sur {pages} dépassent leur niveau actuel.',

  'validate_ga4.title': 'Vérifier à nouveau les événements clés issus des visites IA sur {pages}',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Comparer avec {n} événement clé, le chiffre actuel de {first}',
    other: 'Comparer avec {n} événements clés, le chiffre actuel de {first}',
  },
  'validate_ga4.how.wait': 'Attendre deux semaines après la mise en ligne des modifications',
  'validate_ga4.doneWhen':
    'Les événements clés issus des visites IA sur {pages} dépassent leur niveau actuel.',

  'review_link_plan.title': 'Examiner les liens suggérés, en commençant par {linkSource}',
  'review_link_plan.how.pair': 'Sur {linkSource}, ajouter un lien vers {linkTarget}',
  'review_link_plan.how.anchor': 'Utiliser un texte de lien comme {anchor}',
  'review_link_plan.how.reason.sells': '{linkTarget} est la page où se font vos ventes',
  'review_link_plan.how.reason.converts':
    '{linkTarget} transforme les visites en événements clés mieux que la plupart de vos pages',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} est une page qui vend, comme la page des tarifs',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} est nouvelle, et l’IA n’y envoie pas encore de visites',
  'review_link_plan.how.others': {
    one: 'Examiner de la même façon l’autre lien suggéré, et l’écarter s’il ne convient pas',
    other:
      'Examiner de la même façon les {n} autres liens suggérés, et écarter ceux qui ne conviennent pas',
  },
  'review_link_plan.doneWhen':
    'Vous avez gardé les liens suggérés qui conviennent, et écarté les autres.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: '{competitor} a {them} mention dans les réponses de l’IA, vous {you}',
    other: '{competitor} a {them} mentions dans les réponses de l’IA, vous {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} est cité dans {them} réponse, vous dans {you}',
    other: '{competitor} est cité dans {them} réponses, vous dans {you}',
  },
  'rival.figure.rose': {
    one: '{competitor} est passé de {before} à {now} mention',
    other: '{competitor} est passé de {before} à {now} mentions',
  },
  'rival.figure.surge':
    '{competitor} a vu son score de visibilité passer de {before} à {now} en une semaine',
  'rival.figure.crossed':
    '{competitor} a un score de visibilité de {them}, au-dessus du vôtre ({you})',
  'rival.lead':
    'Dans les réponses à {leadQ}{leadOn}, {competitor} est mentionné en position {them} en moyenne, vous en position {you}',
  'rival.lead.absent':
    'Dans les réponses à {leadQ}{leadOn}, {competitor} est mentionné en position {them} en moyenne, et vous n’êtes pas mentionné',
  'rival.sources': {
    one: '{sources} est le plus cité dans les réponses qui mentionnent {competitor} et pas vous',
    other:
      '{sources} sont les plus cités dans les réponses qui mentionnent {competitor} et pas vous',
  },
  'rival.cited':
    'La page {rivalPage} de {competitor} a été citée pour la première fois dans les réponses à vos Prompts le {day}',
  'rival.changed': '{competitor} a modifié {rivalPage} le {day}',
  'rival.changed.checks': '{competitor} a modifié {rivalPage} le {day}, en ajoutant {checks}',

  'analyze_competitor_visibility.title.rival': 'Voir où {competitor} est mentionné avant vous',
  'analyze_competitor_visibility.where': 'Concurrents',
  'analyze_competitor_visibility.how.prompts':
    'Ouvrir les Prompts où {competitor} est mentionné et pas vous',
  'analyze_competitor_visibility.doneWhen.rival':
    'Vous pouvez lister les Prompts où {competitor} est mentionné et pas vous.',

  'analyze_competitor_content.title.rival': 'Lire les pages que l’IA cite pour {competitor}',
  'analyze_competitor_content.title.rivalPageOnly':
    'Lire la page citée de {competitor}, {rivalPage}',
  'analyze_competitor_content.where': 'Concurrents',
  'analyze_competitor_content.how.openRival': 'Ouvrir les pages que l’IA cite pour {competitor}',

  'validate_competitive_gap.title.rival': 'Vérifier à nouveau l’écart avec {competitor}',
  'validate_competitive_gap.where': 'Concurrents',
  'validate_competitive_gap.how.wait':
    'Attendre deux semaines après la mise en ligne de vos modifications',
  'validate_competitive_gap.how.compare':
    'Comparer avec la situation à l’ouverture de l’action : {figure}',
  'validate_competitive_gap.doneWhen.rival':
    'Vous êtes mentionné au moins aussi souvent que {competitor}.',

  'prioritize_targets.rival.title':
    'Commencer par {leadQ}, où l’avance de {competitor} est la plus grande',
  'prioritize_targets.rival.where': 'Concurrents',
  'prioritize_targets.rival.how.others': {
    one: 'Puis l’autre Prompt où il est en tête',
    other: 'Puis les {n} autres Prompts où il est en tête, la plus grande avance d’abord',
  },
  'prioritize_targets.rival.doneWhen': 'Vous avez l’ordre dans lequel traiter les Prompts.',

  'analyze_competitor_citations.title': 'Voir quelles sources citent {competitor} et pas vous',
  'analyze_competitor_citations.where': 'Citations',
  'analyze_competitor_citations.how.open':
    'Ouvrir les réponses à {q}{on} qui mentionnent {competitor} et pas vous',
  'analyze_competitor_citations.how.openRival':
    'Ouvrir les réponses qui mentionnent {competitor} et pas vous',
  'analyze_competitor_citations.how.note':
    'Noter à qui appartiennent les pages qu’elles citent : une publication, un site d’avis, un forum ou {competitor} lui-même',
  'analyze_competitor_citations.doneWhen':
    'Vous savez quelles sources citent {competitor} et pas vous.',

  'identify_citation_gaps.title.sources':
    'Trouver ce qui est dit de {competitor} et pas de vous sur {sources}',
  'identify_citation_gaps.title': 'Trouver les sources qui citent {competitor} et jamais vous',
  'identify_citation_gaps.where': 'Citations',
  'identify_citation_gaps.how.each': 'Sur chacune, trouver les pages qui mentionnent {competitor}',
  'identify_citation_gaps.how.missing': 'Noter ce qu’elles disent de {competitor} et pas de vous',
  'identify_citation_gaps.doneWhen':
    'Vous avez, pour chaque source, la page qui mentionne {competitor} et ce qu’elle en dit.',

  'identify_target_sources.title':
    'Choisir les sources à gagner en premier, en commençant par {source}',
  'identify_target_sources.how.first': {
    one: '{source} est cité dans {n} des {read} réponses qui mentionnent {competitor} et pas vous',
    other:
      '{source} est cité dans {n} des {read} réponses qui mentionnent {competitor} et pas vous',
  },
  'identify_target_sources.how.firstAny':
    '{source} est le plus cité dans les réponses qui mentionnent {competitor} et pas vous',
  'identify_target_sources.how.others': 'Puis {others}',
  'identify_target_sources.how.kind':
    'Noter le type de chaque site : une publication, un site d’avis, un forum ou un ouvrage de référence',
  'identify_target_sources.doneWhen': 'Vous avez les sources à traiter, dans l’ordre.',

  'strengthen_reference_asset.title.page':
    'Faire de {page} la page que les sources peuvent citer sur {q}',
  'strengthen_reference_asset.title': 'Créer une page que les sources peuvent citer sur {q}',
  'strengthen_reference_asset.how.sources':
    'Ajouter les faits et comparaisons pour lesquels {competitor} est cité sur {sources}',
  'strengthen_reference_asset.how.facts':
    'Ajouter des faits, des chiffres et des comparaisons que d’autres peuvent reprendre',
  'strengthen_reference_asset.how.public':
    'La garder publique, à jour et facile à citer, puis la publier',
  'strengthen_reference_asset.doneWhen.page':
    '{page} contient des faits qu’une source peut citer sur {q}.',
  'strengthen_reference_asset.doneWhen':
    'Une de vos pages contient des faits qu’une source peut citer sur {q}.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: '{site} est cité dans {n} réponse de l’IA à vos Prompts, et cette réponse ne vous mentionne pas',
    other: '{site} est cité dans {n} réponses de l’IA à vos Prompts, et aucune ne vous mentionne',
  },
  'source.figure.rival': {
    one: '{site} est cité dans {n} réponse de l’IA à vos Prompts : elle mentionne un concurrent, pas vous',
    other:
      '{site} est cité dans {n} réponses de l’IA à vos Prompts : aucune ne vous mentionne, et {rivalOnly} mentionnent un concurrent',
  },
  'source.figure.rare': {
    one: '{site} est cité dans {n} réponse de l’IA à vos Prompts, et vous êtes mentionné dans {withBrand}',
    other:
      '{site} est cité dans {n} réponses de l’IA à vos Prompts, et vous êtes mentionné dans {withBrand} d’entre elles',
  },
  'source.rival': {
    one: '{competitor} est mentionné dans {n} des {read} dernières réponses qui citent {site}',
    other: '{competitor} est mentionné dans {n} des {read} dernières réponses qui citent {site}',
  },
  'source.pages': {
    one: 'La page que l’IA y cite : {sitePages}',
    other: 'Les pages que l’IA y cite le plus : {sitePages}',
  },

  'analyze_third_party_sources.title': 'Voir comment les réponses de l’IA utilisent {site}',
  'analyze_third_party_sources.how.prompts': 'Lire les réponses à {list} qui citent ce site',
  'analyze_third_party_sources.how.read':
    'Lire les réponses qui citent ce site, et ce qu’elles en reprennent',
  'analyze_third_party_sources.how.others': {
    one: 'Puis faire de même pour l’autre site',
    other: 'Puis faire de même pour les {n} autres sites',
  },
  'analyze_third_party_sources.doneWhen':
    'Vous savez quelles pages de {site} l’IA cite, et ce qu’elles disent.',

  'identify_inclusion_path.title': 'Trouver un moyen légitime de figurer sur {site}',
  'identify_inclusion_path.how.role.publication':
    'Chercher ses propres portes d’entrée : une page pour contributeurs ou articles invités, un appel à commentaires d’experts ou un formulaire de correction',
  'identify_inclusion_path.how.role.community':
    'Trouver les fils de discussion que citent les réponses, et où une marque peut répondre en son propre nom',
  'identify_inclusion_path.how.role.social':
    'Trouver les publications et les créateurs que l’IA y cite, et ce que vous pourriez publier sur les mêmes sujets',
  'identify_inclusion_path.how.role.review':
    'Vérifier si vous avez une fiche sur {site} : la revendiquer ou la créer, et demander des avis à vos clients comme le site le permet',
  'identify_inclusion_path.how.role.reference':
    'Lire comment il décide de ce qu’il inclut : vous ne pouvez pas vous y ajouter vous-même, mais des sources indépendantes sur vous aident',
  'identify_inclusion_path.how.role.any':
    'Chercher comment une marque y figure : une fiche, une page contributeur ou une page qui compare les options',
  'identify_inclusion_path.how.rules':
    'Lire ses règles sur les marques et l’autopromotion avant de commencer',
  'identify_inclusion_path.doneWhen':
    'Vous savez comment une marque comme la vôtre figure sur {site}, et quelles sont ses règles.',

  'prepare_contribution.title': 'Préparer ce que vous ajouteriez à {site}',
  'prepare_contribution.how.role.publication':
    'Rédiger un commentaire d’expert ou une proposition de sujet, avec des faits que vous seul avez',
  'prepare_contribution.how.role.community':
    'Rédiger une réponse utile au fil principal, en disant qui vous êtes',
  'prepare_contribution.how.role.social':
    'Rédiger une publication qui aide d’abord et nomme clairement votre marque',
  'prepare_contribution.how.role.review':
    'Préparer votre fiche : ce que vous faites, pour qui, les prix et des captures d’écran',
  'prepare_contribution.how.role.reference':
    'Rassembler les articles et avis indépendants qui parlent de votre marque',
  'prepare_contribution.how.role.any':
    'Rédiger ce que vous ajouteriez, utile à ses lecteurs avant de parler de vous',
  'prepare_contribution.how.prompt': 'Faire en sorte que le texte réponde à {q}',
  'prepare_contribution.how.page': 'L’appuyer sur votre page {page}',
  'prepare_contribution.doneWhen': 'Vous avez un brouillon prêt pour {site}.',

  'prepare_outreach.title': 'Préparer votre demande à {site}',
  'prepare_outreach.how.what': 'Dire ce que vous ajouteriez, et en quoi cela aide ses lecteurs',
  'prepare_outreach.how.page': 'Indiquer la page où cela aurait sa place : {sitePage}',
  'prepare_outreach.how.channel':
    'Prévoir de l’envoyer via la page de soumission ou de contact du site lui-même',
  'prepare_outreach.doneWhen': 'Votre demande à {site} est prête à être envoyée.',

  'execute_outreach.title': 'Envoyer votre demande à {site}',
  'execute_outreach.how.channel':
    'L’envoyer via la page de soumission ou de contact du site lui-même',
  'execute_outreach.how.note': 'Noter la date et ce que vous avez envoyé',
  'execute_outreach.doneWhen': 'Votre demande à {site} est envoyée.',

  'track_third_party_status.title': 'Suivre votre demande à {site}',
  'track_third_party_status.how.wait': 'Revenir vérifier au bout de deux semaines',
  'track_third_party_status.how.note':
    'Noter si vous avez été ajouté, refusé, ou si l’on vous demande plus d’informations',
  'track_third_party_status.doneWhen': 'Vous savez où en est votre demande à {site}.',

  'validate_third_party_presence.title':
    'Vérifier que les réponses qui citent {site} vous mentionnent désormais',
  'validate_third_party_presence.where': 'Citations',
  'validate_third_party_presence.how.wait': 'Attendre deux semaines après votre arrivée sur {site}',
  'validate_third_party_presence.how.compare':
    'Comparer avec la situation à l’ouverture de l’action : {figure}',
  'validate_third_party_presence.doneWhen':
    'Au moins une réponse de l’IA qui cite {site} vous mentionne.',

  'validate_third_party_citation.title':
    'Vérifier que davantage de réponses qui citent {site} vous mentionnent',
  'validate_third_party_citation.where': 'Citations',
  'validate_third_party_citation.how.wait':
    'Attendre deux semaines après vos modifications sur {site}',
  'validate_third_party_citation.how.compare':
    'Comparer avec la situation à l’ouverture de l’action : {figure}',
  'validate_third_party_citation.doneWhen':
    'Davantage de réponses de l’IA qui citent {site} vous mentionnent.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Plus de {n} réponse de l’IA qui cite {site} vous mentionne.',
    other: 'Plus de {n} réponses de l’IA qui citent {site} vous mentionnent.',
  },

  'identify_target_sources.site.title': 'Choisir le site par lequel commencer : {site}',
  'analyze_competitor_content.site.title': 'Voir ce que {site} dit de {competitor}',
  'analyze_competitor_content.site.how.openPage':
    'Ouvrir {sitePage} et trouver où {competitor} est mentionné',
  'analyze_competitor_content.site.how.open':
    'Sur {site}, trouver les pages qui mentionnent {competitor}',
  'analyze_competitor_content.site.how.list':
    'Lister ce qu’elles disent de {competitor} : faits, comparaisons, prix, avis',
  'analyze_competitor_content.site.how.keep':
    'Retenir les trois points sur lesquels vous pourriez l’égaler',
  'analyze_competitor_content.site.doneWhen':
    'Vous avez trois points que {site} attribue à {competitor} et pas à vous.',
  'identify_citation_gaps.site.title': 'Trouver les pages de {site} qui vous laissent de côté',
  'identify_citation_gaps.site.how.each':
    'Sur chacune, noter quelles marques elle mentionne et ce qu’elle en dit',
  'identify_citation_gaps.site.doneWhen':
    'Vous savez quelles pages de {site} l’IA cite sans vous mentionner, et qui elles mentionnent à votre place.',
  'strengthen_reference_asset.how.site':
    'Ajouter des faits, des chiffres et des comparaisons que {site} pourrait citer',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: '{query} a obtenu {impressions} impressions et {clicks} clic dans Google sur la dernière semaine',
    other:
      '{query} a obtenu {impressions} impressions et {clicks} clics dans Google sur la dernière semaine',
  },
  'search.position': 'Votre résultat est en position {position} en moyenne',
  'search.ctr':
    '{ctr} % des internautes cliquent sur votre résultat, alors qu’environ {expected} % le font habituellement à cette position',
  'search.decline': {
    one: 'Les clics sont passés de {before} à {now} par rapport à la semaine précédente',
    other: 'Les clics sont passés de {before} à {now} par rapport à la semaine précédente',
  },
  'search.prompt': 'La requête correspond à votre Prompt {prompt}',
  'search.figure.fanout': {
    one: 'L’IA a recherché {query} en répondant à {n} de vos Prompts, et cette réponse ne vous mentionne pas',
    other:
      'L’IA a recherché {query} en répondant à {n} de vos Prompts, et aucune de ces réponses ne vous mentionne',
  },
  'search.rival': {
    one: '{competitor} est mentionné dans {n} des {read} dernières réponses pour lesquelles l’IA a recherché {query}',
    other:
      '{competitor} est mentionné dans {n} des {read} dernières réponses pour lesquelles l’IA a recherché {query}',
  },
  'search.others': 'Puis {queries}',
  'queries.more': { one: '{list} et {n} autre', other: '{list} et {n} autres' },
  'search.others.count': {
    one: 'Puis l’autre requête',
    other: 'Puis les {n} autres requêtes',
  },

  'analyze_gsc_demand.title': 'Voir comment les internautes recherchent {query} dans Google',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'Vous savez combien de fois on recherche {query}, combien de fois on clique sur votre résultat, et quel Prompt suit cette requête.',

  'analyze_gsc_ctr.title':
    'Trouver pourquoi peu d’internautes cliquent sur votre résultat pour {query}',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Rechercher {query} dans Google et lire le titre et la description de votre résultat',
  'analyze_gsc_ctr.how.compare':
    'Les comparer aux résultats placés au-dessus du vôtre : que promettent-ils que le vôtre ne promet pas ?',
  'analyze_gsc_ctr.doneWhen':
    'Vous savez quoi changer dans votre titre et votre description pour {query}.',

  'map_queries_to_prompts.title': 'Associer chaque requête au Prompt qui la suit',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} correspond à votre Prompt {prompt}',
  'map_queries_to_prompts.how.none':
    '{query} n’a pas encore de Prompt : en ajouter un qui pose cette question',
  'map_queries_to_prompts.how.rest': {
    one: 'Vérifier l’autre requête de la même façon',
    other: 'Vérifier les {n} autres requêtes de la même façon',
  },
  'map_queries_to_prompts.doneWhen':
    'Chaque requête a un Prompt qui la suit dans les réponses de l’IA.',

  'validate_gsc.title': 'Vérifier les clics Google sur {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Attendre deux semaines après la mise en ligne de vos modifications',
  'validate_gsc.how.compare': 'Comparer avec la situation à l’ouverture de l’action : {figure}',
  'validate_gsc.doneWhen': 'Les clics sur {query} se maintiennent ou augmentent.',
  'validate_gsc.doneWhen.back': {
    one: 'Les clics sur {query} sont revenus à {clicksBefore} par semaine.',
    other: 'Les clics sur {query} sont revenus à {clicksBefore} par semaine.',
  },
  'validate_gsc.doneWhen.ctr':
    'Plus de {ctr} % des internautes cliquent sur votre résultat pour {query}.',

  'analyze_fanout_gap.title': 'Voir ce que l’IA trouve quand elle recherche {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'L’IA a lancé cette recherche en répondant à {list}',
  'analyze_fanout_gap.how.pages':
    'Ouvrir ces réponses et noter les pages que la recherche a trouvées, et si l’une d’elles est la vôtre',
  'analyze_fanout_gap.doneWhen':
    'Vous savez quelles pages l’IA trouve pour {query}, et si l’une d’elles est la vôtre.',

  'prioritize_targets.search.title': 'Commencer par la requête {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'Vous avez les requêtes à traiter, dans l’ordre.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'L’IA vous mentionne dans {now} % de ses réponses pour la zone {region}, contre {before} % pour la zone {best}',
  'place.platformGap':
    '{platform} vous mentionne ou vous cite sur {now} % de vos Prompts, contre {before} % pour {best}',
  'place.platformFall':
    '{platform} vous mentionnait dans {before} % de ses réponses la semaine précédente, et dans {now} % cette semaine',
  'paid.figure':
    'Vos dépenses Google Ads sur les termes de recherche de ce Prompt sont passées de {before} à {now} sur les 30 derniers jours',
  'paid.clicks': {
    one: 'Ces annonces ont obtenu {n} clic',
    other: 'Ces annonces ont obtenu {n} clics',
  },
  'paid.terms': 'Les termes de recherche : {terms}',
  'analyze_country_gap.title': 'Voir pourquoi l’IA vous mentionne moins dans la zone {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Commencer par les Prompts auxquels l’IA répond dans la zone {region} sans vous mentionner : {list}',
  'analyze_country_gap.how.compare':
    'Comparer leurs réponses dans les zones {region} et {bestRegion} : noter les sources et les marques que chacune cite',
  'analyze_country_gap.how.cited':
    'Noter les sources et les marques que citent les réponses dans la zone {region}',
  'analyze_country_gap.how.local':
    'Vérifier que vos pages s’adressent au public de la zone {region} : prix locaux, livraison, langues et exemples',
  'analyze_country_gap.doneWhen':
    'Vous savez ce que citent les réponses dans la zone {region} et que vos pages ne couvrent pas.',
  'validate_country_visibility.title':
    'Vérifier que l’IA vous mentionne davantage dans la zone {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait':
    'Attendre deux semaines après la mise en ligne de vos modifications',
  'validate_country_visibility.how.compare':
    'Comparer avec la situation à l’ouverture de l’action : {figure}',
  'validate_country_visibility.doneWhen':
    'Les réponses de l’IA dans la zone {region} vous mentionnent plus souvent qu’à l’ouverture de l’action.',
  'validate_country_visibility.doneWhen.more':
    'Plus de {rateNow} % des réponses de l’IA dans la zone {region} vous mentionnent.',
  'validate_platform_visibility.how.compare':
    'Comparer avec la situation à l’ouverture de l’action : {figure}',
  'review_paid_overlap.title': 'Revoir vos dépenses Google Ads sur {paidPrompt}',
  'review_paid_overlap.where': 'Annonces',
  'review_paid_overlap.how.check':
    'Les réponses de l’IA vous mentionnent déjà parmi les premiers pour ce Prompt : vérifier si les annonces apportent des ventes que ces réponses n’apportent pas',
  'review_paid_overlap.how.decide':
    'Baisser les enchères ou mettre les termes en pause pendant deux semaines, et suivre vos ventes',
  'review_paid_overlap.doneWhen':
    'Vous avez décidé de maintenir, de réduire ou de suspendre les dépenses sur {paidPrompt}.',
  'check_product_prices.title': 'Vérifier le prix de {products}',
  'check_product_prices.where': 'Votre boutique et votre flux produits',
  'check_product_prices.how.product':
    '{product} : l’IA affiche {shown}, votre catalogue indique {price}',
  'check_product_prices.how.page':
    'Ouvrez la page produit et vérifiez que le prix affiché et celui des données structurées sont ceux de votre catalogue',
  'check_product_prices.how.feed':
    'Vérifiez le même prix dans votre flux produits ou compte marchand, et faites-le relire s’il est ancien',
  'check_product_prices.doneWhen':
    'La page produit, ses données structurées et votre flux donnent le même prix pour {products}.',
  'link_in_stock_products.title': 'Relier {products} à des produits en stock',
  'link_in_stock_products.where': 'Les pages des produits épuisés',
  'link_in_stock_products.how.product':
    '{product} (réponses d’IA en 7 jours : {n}) : ajoutez un lien vers un produit similaire en stock',
  'link_in_stock_products.how.link':
    '{product} (réponses d’IA en 7 jours : {n}) : ajoutez des liens vers {links}',
  'link_in_stock_products.how.back':
    'Si un produit revient, indiquez la date sur sa page et mettez votre flux à jour dès qu’il est en stock',
  'link_in_stock_products.doneWhen':
    'La page de {products} renvoie vers un produit en stock, ou le produit est de nouveau en stock.',
};
