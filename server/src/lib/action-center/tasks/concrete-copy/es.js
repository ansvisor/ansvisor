/** Concrete tasks' words in Spanish (en.js has the keys). */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' y ',
  'subject.more': {
    one: '{q} y {n} Prompt relacionado',
    other: '{q} y {n} Prompts relacionados',
  },
  'engines.any': 'los motores de IA',
  on: ' en {platforms}',
  answers: 'Respuestas de IA a {q}{on}',

  'analyze_competitor_visibility.title':
    'Ver dónde se menciona a {competitor} antes que a usted para {subject}',
  'analyze_competitor_visibility.how.open': 'Abrir las respuestas de IA a {q}{on}',
  'analyze_competitor_visibility.how.mark':
    'Marcar cada respuesta que menciona a {competitor} y no a usted',
  'analyze_competitor_visibility.how.pages': 'Anotar las páginas citadas junto a {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'Puede enumerar las respuestas a {q} que mencionan a {competitor} y no a usted.',

  'analyze_ai_responses.title': 'Leer cómo responden {engines} a {subject}',
  'analyze_ai_responses.how.open': 'Abrir cada respuesta a {q}{on}',
  'analyze_ai_responses.how.brands': 'Anotar las marcas que menciona cada respuesta, en orden',
  'analyze_ai_responses.how.pages': 'Anotar las páginas que cita cada respuesta',
  'analyze_ai_responses.doneWhen': 'Sabe a quién menciona cada respuesta a {q} y qué páginas cita.',

  'analyze_competitor_content.title.rivalPage':
    'Comparar la página citada de {competitor}, {rivalPage}, con la suya para {q}',
  'analyze_competitor_content.title':
    'Comparar lo que {competitor} publica sobre {q} con su página',
  'analyze_competitor_content.how.openRivalPage': 'Abrir {url}',
  'analyze_competitor_content.how.openCited':
    'Abrir las páginas que la IA cita para {competitor} sobre {q}',
  'analyze_competitor_content.how.list':
    'Enumerar lo que responde y su página no: datos, comparaciones, precios, preguntas frecuentes',
  'analyze_competitor_content.how.keep':
    'Quedarse con los tres puntos que vale la pena añadir a su propia página',
  'analyze_competitor_content.doneWhen': 'Tiene tres puntos que {competitor} cubre y su página no.',

  'analyze_citations.title': 'Enumerar las páginas que la IA cita para {subject}{cited}',
  'analyze_citations.how.open': 'Abrir las citas de las respuestas a {subject}',
  'analyze_citations.how.whose':
    'Anotar qué páginas citadas son suyas, de un competidor o de un tercero',
  'analyze_citations.how.top': 'Anotar qué cubre la página más citada',
  'analyze_citations.doneWhen':
    'Sabe qué páginas se citan, de quién son y si la suya está entre ellas.',

  'identify_content_gaps.title.page': 'Descubrir qué le falta a {page} para responder a {subject}',
  'identify_content_gaps.title': 'Descubrir qué le falta a su sitio para responder a {subject}',
  'identify_content_gaps.how.ask':
    'Formular {q} como lo haría un comprador y anotar las preguntas que contiene',
  'identify_content_gaps.how.check.page': 'Comprobar cuáles de ellas responde {page}',
  'identify_content_gaps.how.check': 'Comprobar cuáles responden sus páginas',
  'identify_content_gaps.how.list': 'Enumerar las que aún no responde ninguna página de su sitio',
  'identify_content_gaps.doneWhen':
    'Tiene una lista breve de las preguntas de {q} que su sitio no responde.',

  'optimize_content.pageOnly.title': 'Actualizar {page} para que la IA pueda citarla',
  'optimize_content.pageOnly.how.open': 'Abrir {url}',
  'optimize_content.pageOnly.how.answer':
    'Poner al principio una respuesta directa, de dos frases, a la pregunta principal de la página',
  'optimize_content.pageOnly.how.faq':
    'Añadir unas preguntas frecuentes breves con lo que preguntan los compradores al respecto',
  'optimize_content.pageOnly.how.publish': 'Publicar el cambio',
  'optimize_content.pageOnly.doneWhen':
    '{page} empieza con una respuesta directa y sus preguntas frecuentes están publicadas.',
  'optimize_content.title.page': 'Actualizar {page} para responder a {subject}',
  'optimize_content.title': 'Actualizar la página que debe responder a {subject}',
  'optimize_content.how.answer':
    'Añadir una respuesta directa a {q} en el primer párrafo de la página',
  'optimize_content.how.faq':
    'Añadir, como preguntas frecuentes breves, los datos que dan las páginas citadas y le faltan a la suya',
  'optimize_content.how.compare': 'Decir claramente cómo se compara con {competitor}',
  'optimize_content.how.publish': 'Publicar el cambio',
  'optimize_content.doneWhen.page':
    '{page} responde a {q} en su primer párrafo y el cambio está publicado.',
  'optimize_content.doneWhen':
    'La página responde a {q} en su primer párrafo y el cambio está publicado.',

  'refresh_content.title.subject': 'Actualizar {page} para {subject}',
  'refresh_content.title': 'Actualizar {page}',
  'refresh_content.how.open': 'Abrir {url}',
  'refresh_content.how.facts': 'Actualizar los datos, precios y fechas desactualizados',
  'refresh_content.how.answer': 'Añadir una respuesta directa a {q}',
  'refresh_content.how.changes': 'Añadir lo que ha cambiado desde que se escribió',
  'refresh_content.how.publish': 'Publicarla con una nueva fecha de “actualizado”',
  'refresh_content.doneWhen':
    '{page} muestra los datos de este año y una nueva fecha de “actualizado”.',

  'create_content_brief.title.work': 'Preparar el brief de {work}',
  'create_content_brief.title': 'Preparar el brief de una nueva página que responda a {subject}',
  'create_content_brief.how.prompt': 'Indicar primero el Prompt al que responde: {q}',
  'create_content_brief.how.questions':
    'Enumerar las preguntas que debe responder, a partir de las respuestas de IA y las páginas que citan',
  'create_content_brief.how.competitor':
    'Anotar qué cubren las páginas de {competitor}, para cubrirlo mejor',
  'create_content_brief.how.beat': 'Anotar las páginas que debe superar',
  'create_content_brief.doneWhen':
    'El brief indica el Prompt, las preguntas que responder y las páginas que superar.',

  'create_content_draft.title.work': 'Redactar el borrador de {work}',
  'create_content_draft.title': 'Redactar el borrador de una nueva página que responda a {subject}',
  'create_content_draft.how.brief': 'Redactar a partir del brief',
  'create_content_draft.how.answer': 'Responder a {q} en el primer párrafo',
  'create_content_draft.how.faq':
    'Añadir unas preguntas frecuentes breves sobre las preguntas relacionadas',
  'create_content_draft.doneWhen':
    'Un borrador responde a {q} en su primer párrafo y está listo para publicarse.',

  'strengthen_entity_content.title': 'Hacer que sus páginas digan qué ofrece para {subject}',
  'strengthen_entity_content.where': 'Sus páginas Acerca de y de producto',
  'strengthen_entity_content.how.check':
    'Comprobar cómo describen sus páginas Acerca de y de producto lo que ofrece para {q}',
  'strengthen_entity_content.how.same':
    'Usar el mismo nombre de marca, la misma categoría y las mismas afirmaciones en todas las páginas',
  'strengthen_entity_content.how.facts':
    'Añadir los datos que las respuestas de IA repiten sobre otros y omiten sobre usted',
  'strengthen_entity_content.doneWhen':
    'Sus páginas Acerca de y de producto dicen qué ofrece para {q}, con las mismas palabras.',

  'add_internal_links.title': 'Enlazar a {page} desde páginas relacionadas',
  'add_internal_links.how.find.subject': 'Encontrar dos o tres de sus páginas sobre {subject}',
  'add_internal_links.how.find': 'Encontrar dos o tres de sus páginas sobre el mismo tema',
  'add_internal_links.how.link':
    'Añadir en cada una un enlace a {page}, con palabras que digan qué responde',
  'add_internal_links.doneWhen': 'Al menos dos páginas relacionadas enlazan a {page}.',

  'publish_content.title.page': 'Publicar la actualización de {page}',
  'publish_content.title.work': 'Publicar {work}',
  'publish_content.title': 'Publicar la página que responde a {subject}',
  'publish_content.how.publish': 'Publicar el cambio',
  'publish_content.how.check': 'Abrir la página publicada y comprobar que el nuevo texto está ahí',
  'publish_content.doneWhen.page': '{page} muestra el nuevo texto publicado.',
  'publish_content.doneWhen': 'La nueva página está publicada.',

  'validate_ai_visibility.title': 'Comprobar que {engines} lo mencionan para {subject}',
  'validate_ai_visibility.how.open': 'Tras las próximas ejecuciones, abrir las respuestas a {q}',
  'validate_ai_visibility.how.note': 'Anotar en qué plataformas se le menciona ahora',
  'validate_ai_visibility.doneWhen':
    'Más respuestas a {q} lo mencionan que cuando se abrió la acción.',

  'validate_competitive_gap.title': 'Comprobar la diferencia con {competitor} para {subject}',
  'validate_competitive_gap.how.open': 'Tras las próximas ejecuciones, abrir las respuestas a {q}',
  'validate_competitive_gap.how.count':
    'Contar las respuestas que mencionan a {competitor} y las que lo mencionan a usted',
  'validate_competitive_gap.doneWhen':
    'Se le menciona en tantas respuestas a {q} como a {competitor}.',

  'validate_platform_visibility.title.subject':
    'Comprobar que {platform} lo menciona para {subject}',
  'validate_platform_visibility.title': 'Comprobar que {platform} vuelve a mencionarlo',
  'validate_platform_visibility.where.subject': 'Respuestas de {platform} a {q}',
  'validate_platform_visibility.how.open':
    'Tras las próximas ejecuciones, abrir las respuestas de {platform}',
  'validate_platform_visibility.how.note': 'Anotar si se le menciona',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} lo menciona para {q} tan a menudo como antes de la caída.',
  'validate_platform_visibility.doneWhen':
    '{platform} lo menciona tan a menudo como antes de la caída.',

  'validate_citations.title': 'Comprobar que la IA cita {page} para {subject}',
  'validate_citations.how.open':
    'Tras las próximas ejecuciones, abrir las citas de las respuestas a {subject}',
  'validate_citations.how.look': 'Buscar {page}',
  'validate_citations.doneWhen': 'Al menos una respuesta a {q} cita {page}.',

  'validate_mentions.title': 'Comprobar que las respuestas a {subject} vuelven a mencionarlo',
  'validate_mentions.how.open': 'Tras las próximas ejecuciones, abrir las respuestas a {q}',
  'validate_mentions.how.note': 'Anotar si se le menciona',
  'validate_mentions.doneWhen': 'Las respuestas a {q} vuelven a mencionarlo.',

  'measure_action_outcome.title': 'Medir el resultado para {subject}',
  'measure_action_outcome.how.wait': 'Esperar dos semanas de ejecuciones tras el cambio',
  'measure_action_outcome.how.compare':
    'Comparar su visibilidad en estos Prompts con la que tenía cuando se abrió la acción',
  'measure_action_outcome.doneWhen':
    'Su visibilidad en estos Prompts es mayor que cuando se abrió la acción.',

  'analyze_prompt_gap.title': 'Ver por qué no aparece en las respuestas a {subject}',
  'analyze_prompt_gap.how.open': 'Abrir las respuestas a {q}{on}',
  'analyze_prompt_gap.how.note': 'Anotar las marcas y páginas que mencionan en su lugar',
  'analyze_prompt_gap.doneWhen':
    'Sabe a quién mencionan las respuestas a {q} en su lugar y qué páginas citan.',

  'map_prompts_to_content.title': 'Elegir la página que debe responder a {subject}',
  'map_prompts_to_content.how.search': 'Buscar en su sitio páginas sobre {q}',
  'map_prompts_to_content.how.pick':
    'Elegir la más cercana a la pregunta, o anotar que ninguna encaja',
  'map_prompts_to_content.doneWhen':
    'Se ha elegido una página para responder a {q}, o hace falta una nueva.',

  'analyze_visibility_change.title': 'Ver qué ha cambiado en las respuestas a {subject}',
  'analyze_visibility_change.how.compare':
    'Comparar las respuestas a {q} de esta semana con las de la semana pasada',
  'analyze_visibility_change.how.note':
    'Anotar quién se ha añadido o ha desaparecido, y qué páginas se citan ahora',
  'analyze_visibility_change.doneWhen':
    'Puede explicar qué ha cambiado en las respuestas a {q} y por qué.',

  'analyze_mention_context.title': 'Leer las respuestas a {subject} que dejaron de mencionarlo',
  'analyze_mention_context.how.open': 'Abrir las respuestas a {q}{on}',
  'analyze_mention_context.how.note':
    'Anotar a quién se menciona en su lugar y qué páginas se citan',
  'analyze_mention_context.doneWhen': 'Sabe a quién mencionan las respuestas a {q} en su lugar.',

  'analyze_platform_gap.title.subject': 'Ver por qué {platform} dejó de mencionarlo para {subject}',
  'analyze_platform_gap.title': 'Ver dónde {platform} dejó de mencionarlo',
  'analyze_platform_gap.where.subject': 'Respuestas de {platform} a {q}',
  'analyze_platform_gap.how.open.subject': 'Abrir las respuestas de {platform} a {q}',
  'analyze_platform_gap.how.open': 'Abrir las respuestas de {platform}',
  'analyze_platform_gap.how.compare':
    'Compararlas con las de otra plataforma que todavía lo menciona',
  'analyze_platform_gap.how.pages': 'Anotar las páginas que cita cada una',
  'analyze_platform_gap.doneWhen': 'Sabe qué páginas cita {platform} en lugar de las suyas.',

  'identify_target_pages.title.page': 'Confirmar que {page} es la página ganadora para {subject}',
  'identify_target_pages.title': 'Encontrar su página ganadora para {subject}',
  'identify_target_pages.how.open': 'Abrir las citas de las respuestas a {subject}',
  'identify_target_pages.how.find':
    'Encontrar cuál de sus páginas se cita, o cuál está más cerca de citarse',
  'identify_target_pages.doneWhen': 'Tiene la página sobre la que construir para {q}.',

  'analyze_winning_pages.title':
    'Ver qué tienen en común las páginas que la IA cita para {subject}',
  'analyze_winning_pages.how.open': 'Abrir las páginas citadas en las respuestas a {subject}',
  'analyze_winning_pages.how.note':
    'Anotar lo que comparten: una respuesta directa, una lista, una tabla, una fecha',
  'analyze_winning_pages.doneWhen': 'Tiene las dos o tres cosas que comparten las páginas citadas.',
};
