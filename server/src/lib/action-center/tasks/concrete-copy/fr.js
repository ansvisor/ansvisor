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

  'optimize_content.pageOnly.title': 'Mettre à jour {page} pour que l’IA puisse la citer',
  'optimize_content.pageOnly.how.open': 'Ouvrir {url}',
  'optimize_content.pageOnly.how.answer':
    'Placer en haut une réponse directe, en deux phrases, à la question principale de la page',
  'optimize_content.pageOnly.how.faq':
    'Ajouter une courte FAQ avec les questions que les acheteurs se posent à ce sujet',
  'optimize_content.pageOnly.how.publish': 'Publier la modification',
  'optimize_content.pageOnly.doneWhen':
    '{page} commence par une réponse directe et sa FAQ est en ligne.',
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
};
