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
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title':
    'Encontrar las preguntas que quedan sin responder en {pages}',
  'identify_content_gaps.pages.how.checks':
    'En los resultados de la Auditoría del sitio para {first}, leer lo que encontraron estas comprobaciones: {checks}',
  'identify_content_gaps.pages.how.audit':
    'En los resultados de la Auditoría del sitio para {first}, leer lo que encontraron las comprobaciones de contenido',
  'identify_content_gaps.pages.how.list':
    'Enumerar las preguntas que cada página debería responder y no responde, y luego hacer lo mismo con las demás',
  'identify_content_gaps.pages.doneWhen':
    'Tiene las preguntas que responder en cada una de las páginas {pages}.',

  'optimize_content.pageOnly.title': 'Actualizar {page} para que la IA pueda citarla',
  'optimize_content.pageOnly.how.open': 'Abrir {url}',
  'optimize_content.pageOnly.how.answer':
    'Poner al principio una respuesta directa, de dos frases, a la pregunta principal de la página',
  'optimize_content.pageOnly.how.faq':
    'Añadir unas preguntas frecuentes breves con lo que preguntan los compradores al respecto',
  'optimize_content.pageOnly.how.publish': 'Publicar el cambio',
  'optimize_content.pageOnly.doneWhen':
    '{page} empieza con una respuesta directa y sus preguntas frecuentes están publicadas.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'Actualizar {pages} para que la IA pueda citarlas',
  'optimize_content.pages.how.first':
    'Abrir {first} y responder en sus dos primeras frases a la pregunta que trata',
  'optimize_content.pages.how.others':
    'Hacer lo mismo en las demás páginas y luego publicar los cambios',
  'optimize_content.pages.doneWhen':
    'Cada una de las páginas {pages} empieza con una respuesta directa y tiene preguntas frecuentes.',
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
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Empezar por sus páginas sobre el mismo tema: {from}',
  'add_internal_links.pages.title': 'Enlazar a {pages} desde páginas relacionadas',
  'add_internal_links.pages.how.find':
    'Encontrar dos o tres de sus páginas sobre el mismo tema que {first}',
  'add_internal_links.pages.how.each': 'Hacer lo mismo con cada una de las demás páginas',
  'add_internal_links.pages.doneWhen':
    'Al menos dos páginas relacionadas enlazan a cada una de las páginas {pages}.',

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

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2; en.js explains the values).
  'prompts.more': {
    one: '{list} y {n} más',
    other: '{list} y {n} más',
  },
  'path.guides': 'guias',
  'path.compare': 'comparativa',
  'path.glossary': 'glosario',
  'path.help': 'ayuda',
  'path.resources': 'recursos',
  'newPage.where': 'Página nueva · dirección sugerida {path}',
  'newPage.why': 'Ninguna de sus páginas responde aún a estos Prompts.',
  'newPage.why.closest':
    'Ninguna de sus páginas responde aún a estos Prompts. La más cercana es {closest}: revísela primero.',
  'newPage.why.folder': 'Su sitio guarda las páginas de este tipo en {folder}.',

  'analyze_topic_gap.title': 'Ver qué Prompts de {topic} lo dejan fuera',
  'analyze_topic_gap.where': 'Pestaña Afectados de esta acción, en {topic}',
  'analyze_topic_gap.how.open':
    'Leer, para cada Prompt, en cuántos días se le ve en cada plataforma',
  'analyze_topic_gap.how.cited': 'Anotar los sitios citados en su lugar',
  'analyze_topic_gap.how.mark': 'Marcar los Prompts en los que nunca se le ve',
  'analyze_topic_gap.doneWhen':
    'Sabe qué Prompts de {topic} lo dejan fuera y a quién se cita en su lugar.',

  'cluster_prompts.title': 'Agrupar {subject} según la pregunta que plantean',
  'cluster_prompts.how.group': 'Juntar los Prompts que cubre una misma respuesta: {list}',
  'cluster_prompts.how.heading': 'Dar a cada grupo un encabezado en la página',
  'cluster_prompts.doneWhen': {
    one: 'El Prompt está bajo un encabezado.',
    other: 'Cada uno de los {n} Prompts está bajo un encabezado.',
  },

  'identify_new_content_need.title': 'Confirmar que ninguna de sus páginas responde a {subject}',
  'identify_new_content_need.how.closest':
    'Abrir {closestUrl}, la página más cercana que tiene, y comprobar si responde a {q}',
  'identify_new_content_need.how.search': 'Buscar en su sitio una página que responda a {q}',
  'identify_new_content_need.how.instead':
    'Si alguna lo hace, actualizarla en lugar de escribir una página nueva',
  'identify_new_content_need.doneWhen.path':
    'Se ha confirmado una página nueva en {path}, o se ha elegido una existente en su lugar.',
  'identify_new_content_need.doneWhen':
    'Se ha confirmado una página nueva, o se ha elegido una existente en su lugar.',

  'create_content_brief.title.newPage':
    'Preparar el brief de la página nueva {path} para {subject}',
  'create_content_brief.how.headings': 'Convertir cada Prompt en un encabezado: {list}',
  'create_content_brief.how.structure.comparison':
    'Planificar una tabla que compare las opciones por las que preguntan estos Prompts',
  'create_content_brief.how.structure.best_of':
    'Planificar una lista ordenada, con una razón de una línea para cada elección',
  'create_content_brief.how.structure.guide':
    'Planificar los pasos en orden, con un encabezado para cada uno',
  'create_content_brief.how.structure.definition':
    'Empezar con una definición de dos frases y luego los detalles',
  'create_content_brief.how.structure.buying_guide':
    'Planificar cómo elegir, criterio por criterio, con los productos que encajan en cada uno',

  'create_content_draft.how.answerEach':
    'Bajo cada encabezado, responder a su Prompt en las primeras 40–60 palabras',
  'create_content_draft.how.proof.ecommerce':
    'Mostrar los productos que encajan con cada Prompt, con el precio y la característica decisiva',
  'create_content_draft.how.proof.b2b':
    'Decir para quién es cada respuesta, cuánto cuesta y un ejemplo de cliente',
  'create_content_draft.how.proof.b2c':
    'Decir cuánto cuesta, dónde está disponible y cómo reservar o registrarse',
  'create_content_draft.how.proof.app':
    'Mostrar cada paso en su aplicación, con una captura de pantalla',
  'create_content_draft.how.proof.none':
    'Respaldar cada respuesta con un dato, una cifra o un ejemplo',
  'create_content_draft.doneWhen.newPage':
    'El borrador de {path} responde a {list}, cada uno bajo su propio encabezado.',
  'create_content_draft.doneWhen.list':
    'Un borrador responde a {list}, cada uno bajo su propio encabezado, y está listo para publicarse.',

  'add_internal_links.newPage.title': 'Enlazar desde {closest} a la página nueva {path}',
  'add_internal_links.newPage.how.open': 'Abrir {closestUrl}',
  'add_internal_links.newPage.how.link':
    'Añadir un enlace a {path} en palabras que nombren {topic}',
  'add_internal_links.newPage.doneWhen': '{closest} enlaza a {path}.',

  'publish_content.title.newPage': 'Publicar {path}',
  'publish_content.how.track': {
    one: 'Mantener monitorizado su Prompt',
    other: 'Mantener monitorizados sus {n} Prompts',
  },
  'publish_content.doneWhen.newPage': '{path} está publicada y responde a {list}.',

  'optimize_content.how.answerEach':
    'Responder a {list}, cada uno bajo su propio encabezado, en sus primeras frases',

  'validate_topic_sov.title': 'Volver a comprobar los Prompts de {topic} tras el cambio',
  'validate_topic_sov.where': 'Pestaña Afectados de esta acción, en {topic}',
  'validate_topic_sov.how.wait':
    'Esperar dos semanas de ejecuciones después de que la página esté publicada',
  'validate_topic_sov.how.compare':
    'Comparar con hoy, para cada Prompt, en cuántos días se le ve en cada plataforma',
  'validate_topic_sov.doneWhen':
    'Se le ve más a menudo en los Prompts de {topic} que cuando se abrió la acción.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} y {n} más',
    other: '{list} y {n} más',
  },
  'identify_target_pages.pages.title': 'Confirmar las páginas en las que trabajar: {pages}',
  'identify_target_pages.pages.how.open': 'Abrir {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'La más antigua se actualizó por última vez hace {n} día',
    other: 'La más antigua se actualizó por última vez hace {n} días',
  },
  'identify_target_pages.pages.how.drop': 'Descartar las que ya no existen o ya no importan',
  'identify_target_pages.pages.doneWhen': 'Tiene la lista de páginas que cambiar.',

  'analyze_site_audit.title': 'Abrir los resultados de la Auditoría del sitio para {pages}',
  'analyze_site_audit.where': 'Auditoría del sitio, página por página',
  'analyze_site_audit.how.open':
    'Abrir la última auditoría de {first} y luego la de cada una de las demás',
  'analyze_site_audit.how.checks': 'Anotar dónde falla cada una de estas comprobaciones: {checks}',
  'analyze_site_audit.how.list': 'Anotar cada comprobación que falla y la página en la que falla',
  'analyze_site_audit.doneWhen': 'Sabe qué falla en cada una de las páginas {pages}.',

  'prioritize_targets.pages.title': 'Ordenar {pages} por importancia, la más importante primero',
  'prioritize_targets.pages.how.visits':
    'Empezar por las páginas que las respuestas de IA citan o a las que envían visitas',
  'prioritize_targets.pages.how.checks': 'Después, las páginas que fallan más comprobaciones',
  'prioritize_targets.pages.doneWhen': 'Tiene el orden en el que abordar {pages}.',

  'fix_technical_issue.title': 'Corregir las comprobaciones que fallan en {pages}',
  'fix_technical_issue.how.checks': 'Corregir {checks}, empezando por {first}',
  'fix_technical_issue.how.each':
    'Abrir la auditoría de cada página y corregir lo que falla, empezando por {first}',
  'fix_technical_issue.how.live': 'Publicar los cambios',
  'fix_technical_issue.doneWhen': 'Las correcciones están publicadas en {pages}.',

  'fix_crawler_access.title.bots': 'Permitir a {bots} rastrear {pages}',
  'fix_crawler_access.title': 'Permitir que los rastreadores de IA accedan a {pages}',
  'fix_crawler_access.how.robots': 'En {robots}, eliminar las reglas Disallow para {bots}',
  'fix_crawler_access.how.robotsAny':
    'Revisar en {robots} las reglas que impiden el acceso a los rastreadores de IA',
  'fix_crawler_access.how.firewall':
    'Pedir a quien gestione su firewall o CDN que deje pasar a {firewall}',
  'fix_crawler_access.how.check': 'Abrir {first} sin iniciar sesión y comprobar que carga',
  'fix_crawler_access.doneWhen.bots': 'El rastreo de {pages} está abierto a {bots}.',
  'fix_crawler_access.doneWhen': 'Los rastreadores de IA pueden acceder a {pages}.',

  'fix_structured_data.title': 'Corregir los datos estructurados de {pages}',
  'fix_structured_data.how.types':
    'Conservar el marcado {types} que tienen las páginas y hacerlo válido',
  'fix_structured_data.how.add':
    'Añadir JSON-LD que diga qué es cada página, como Organization, Product, Article o FAQPage',
  'fix_structured_data.how.checks': 'Corregir lo que señala la Auditoría del sitio: {checks}',
  'fix_structured_data.how.test':
    'Probar {first} en la prueba de resultados enriquecidos de Google',
  'fix_structured_data.doneWhen':
    'Cada una de las páginas {pages} tiene datos estructurados válidos.',

  'fix_canonical.title': 'Corregir la etiqueta canónica de {pages}',
  'fix_canonical.how.missing': 'Añadir a {first} una etiqueta canónica que apunte a {firstUrl}',
  'fix_canonical.how.invalid':
    'La etiqueta canónica de {first} está mal formada: hacer que apunte a {firstUrl}',
  'fix_canonical.how.other_host':
    'La etiqueta canónica de {first} apunta a {canonical}, en otro sitio: hacer que apunte a {firstUrl}',
  'fix_canonical.how.redirect.to':
    'La etiqueta canónica de {first} apunta a una redirección: hacer que apunte a {to}, donde termina',
  'fix_canonical.how.redirect':
    'La etiqueta canónica de {first} apunta a una redirección: hacer que apunte a la página en la que termina',
  'fix_canonical.how.noindex':
    'La etiqueta canónica de {first} apunta a {canonical}, una página noindex: hacer que apunte a {firstUrl}',
  'fix_canonical.how.not_found':
    'La etiqueta canónica de {first} apunta a {canonical}, que no existe: hacer que apunte a {firstUrl}',
  'fix_canonical.how.error_status':
    'La etiqueta canónica de {first} apunta a {canonical}, que devuelve un error: hacer que apunte a {firstUrl}',
  'fix_canonical.how.point': 'Hacer que la etiqueta canónica de {first} apunte a {firstUrl}',
  'fix_canonical.how.others': 'Revisar del mismo modo la etiqueta canónica de las demás páginas',
  'fix_canonical.doneWhen':
    'Cada una de las páginas {pages} se indica a sí misma, o a la página publicada a la que pertenece, como canónica.',

  'fix_broken_target.title': 'Arreglar las páginas citadas que no cargan: {pages}',
  'fix_broken_target.how.status': 'Los visitantes de IA de {first} reciben un código {status}',
  'fix_broken_target.how.redirect':
    'Redirigir {first} a {redirect}, la página operativa más cercana',
  'fix_broken_target.how.restore':
    'Recuperar {first} o redirigirla a la página operativa más cercana',
  'fix_broken_target.how.others': 'Hacer lo mismo con las demás páginas',
  'fix_broken_target.doneWhen':
    'Cada una de las páginas {pages} carga o redirige a una página operativa.',

  'analyze_entity_signals.title': 'Comprobar cómo se describe su marca en {pages}',
  'analyze_entity_signals.how.open': 'Abrir {first} y leer lo que dice sobre su marca',
  'analyze_entity_signals.how.compare':
    'Comparar su nombre, descripción y enlaces con su página Acerca de',
  'analyze_entity_signals.how.note': 'Anotar lo que falta o dice algo distinto',
  'analyze_entity_signals.doneWhen': 'Tiene una lista de lo que cambiar en {pages}.',

  'analyze_internal_links.title': 'Contar los enlaces a {pages} desde sus otras páginas',
  'analyze_internal_links.how.count': {
    one: '{first} tiene {n} enlace interno',
    other: '{first} tiene {n} enlaces internos',
  },
  'analyze_internal_links.how.find': 'Encontrar páginas relacionadas que aún no enlazan a ellas',
  'analyze_internal_links.how.from':
    'Comprobar si sus páginas sobre el mismo tema enlazan a {first}: {from}',
  'analyze_internal_links.doneWhen':
    'Sabe qué páginas deberían enlazar a cada una de las páginas {pages}.',

  'validate_technical_fix.title': 'Volver a ejecutar la Auditoría del sitio en {pages}',
  'validate_technical_fix.where': 'Auditoría del sitio',
  'validate_technical_fix.how.wait':
    'Cuando los cambios estén publicados, volver a auditar cada página',
  'validate_technical_fix.how.checks': 'Comprobar que ahora se superan: {checks}',
  'validate_technical_fix.doneWhen': 'Lo que fallaba ya no falla en {pages}.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Revisar las visitas de IA a {pages}',
  'analyze_ai_traffic.where': 'Tráfico de referencia de IA',
  'analyze_ai_traffic.how.fell': 'Las visitas de IA a {first} bajaron de {before} a {now}',
  'analyze_ai_traffic.how.rose': 'Las visitas de IA a {first} subieron de {before} a {now}',
  'analyze_ai_traffic.how.visits': {
    one: '{first} recibió {n} visita de IA en las últimas dos semanas',
    other: '{first} recibió {n} visitas de IA en las últimas dos semanas',
  },
  'analyze_ai_traffic.how.sources': 'La mayoría llegó desde {sources}',
  'analyze_ai_traffic.how.others': 'Comprobar si las demás páginas cambiaron de la misma forma',
  'analyze_ai_traffic.doneWhen':
    'Sabe cómo han cambiado las visitas de IA a {pages} y de dónde vienen.',

  'analyze_ga4_outcomes.title': 'Ver qué hacen los visitantes de IA en {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    'El {engaged}% de las visitas de IA a {first} fueron sesiones con interacción, frente al {siteEngaged}% de todo el sitio',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} tuvo {n} evento clave de visitas de IA: {keyRate} por cada 100 visitas, frente a {siteKeyRate} en todo el sitio',
    other:
      '{first} tuvo {n} eventos clave de visitas de IA: {keyRate} por cada 100 visitas, frente a {siteKeyRate} en todo el sitio',
  },
  'analyze_ga4_outcomes.how.path':
    'Anotar dónde abandonan los visitantes de IA y en qué hacen clic primero',
  'analyze_ga4_outcomes.doneWhen': 'Sabe dónde se detienen los visitantes de IA de {pages}.',

  'improve_cta_path.title': 'Dar a los visitantes de IA de {pages} un siguiente paso claro',
  'improve_cta_path.how.top':
    'Cerca del principio de {first}, enlazar al siguiente paso de un visitante, como un producto, los precios o un registro',
  'improve_cta_path.how.rate':
    'Aspirar a la tasa del sitio, {siteKeyRate} eventos clave por cada 100 visitas: {first} tiene {keyRate}',
  'improve_cta_path.how.others': 'Hacer lo mismo en las demás páginas',
  'improve_cta_path.doneWhen':
    'Cada una de las páginas {pages} muestra a los visitantes de IA adónde ir después.',

  'validate_ai_traffic.title': 'Volver a revisar las visitas de IA a {pages}',
  'validate_ai_traffic.where': 'Tráfico de referencia de IA',
  'validate_ai_traffic.how.compare': {
    one: 'Comparar con {n} visita de IA, la cifra actual de {first}',
    other: 'Comparar con {n} visitas de IA, la cifra actual de {first}',
  },
  'validate_ai_traffic.how.wait': 'Esperar dos semanas después de que los cambios estén publicados',
  'validate_ai_traffic.doneWhen': 'Las visitas de IA a {pages} superan la cifra actual.',

  'validate_ga4.title': 'Volver a revisar los eventos clave de las visitas de IA a {pages}',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Comparar con {n} evento clave, la cifra actual de {first}',
    other: 'Comparar con {n} eventos clave, la cifra actual de {first}',
  },
  'validate_ga4.how.wait': 'Esperar dos semanas después de que los cambios estén publicados',
  'validate_ga4.doneWhen':
    'Los eventos clave de las visitas de IA a {pages} superan la cifra actual.',

  'review_link_plan.title': 'Revisar los enlaces sugeridos, empezando por {linkSource}',
  'review_link_plan.how.pair': 'En {linkSource}, añadir un enlace a {linkTarget}',
  'review_link_plan.how.anchor': 'Usar un texto de enlace como {anchor}',
  'review_link_plan.how.reason.sells': '{linkTarget} es donde se producen sus ventas',
  'review_link_plan.how.reason.converts':
    '{linkTarget} convierte las visitas en eventos clave mejor que la mayoría de sus páginas',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} es una página que vende, como la de precios',
  'review_link_plan.how.reason.new_page': '{linkTarget} es nueva y la IA aún no le envía visitas',
  'review_link_plan.how.others': {
    one: 'Revisar del mismo modo el otro enlace sugerido y descartarlo si no encaja',
    other: 'Revisar del mismo modo los otros {n} enlaces sugeridos y descartar los que no encajen',
  },
  'review_link_plan.doneWhen':
    'Ha conservado los enlaces sugeridos que encajan y descartado el resto.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: '{competitor} tiene {them} mención en respuestas de IA; usted, {you}',
    other: '{competitor} tiene {them} menciones en respuestas de IA; usted, {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} se cita en {them} respuesta; usted, en {you}',
    other: '{competitor} se cita en {them} respuestas; usted, en {you}',
  },
  'rival.figure.rose': {
    one: '{competitor} pasó de {before} a {now} mención',
    other: '{competitor} pasó de {before} a {now} menciones',
  },
  'rival.figure.surge':
    '{competitor} subió su puntuación de visibilidad de {before} a {now} en una semana',
  'rival.figure.crossed':
    '{competitor} tiene una puntuación de visibilidad de {them}, por encima de la suya ({you})',
  'rival.lead':
    'En las respuestas a {leadQ}{leadOn}, se menciona a {competitor} en la posición {them} de media, y a usted en la {you}',
  'rival.lead.absent':
    'En las respuestas a {leadQ}{leadOn}, se menciona a {competitor} en la posición {them} de media, y a usted no se le menciona',
  'rival.sources': {
    one: '{sources} es la fuente más citada en las respuestas que mencionan a {competitor} y no a usted',
    other:
      '{sources} son las fuentes más citadas en las respuestas que mencionan a {competitor} y no a usted',
  },
  'rival.cited':
    'La página {rivalPage} de {competitor} se citó por primera vez en las respuestas a sus Prompts el {day}',
  'rival.changed': '{competitor} cambió {rivalPage} el {day}',
  'rival.changed.checks': '{competitor} cambió {rivalPage} el {day} y añadió {checks}',

  'analyze_competitor_visibility.title.rival':
    'Ver dónde se menciona a {competitor} antes que a usted',
  'analyze_competitor_visibility.where': 'Competidores',
  'analyze_competitor_visibility.how.prompts':
    'Abrir los Prompts en los que se menciona a {competitor} y no a usted',
  'analyze_competitor_visibility.doneWhen.rival':
    'Puede enumerar los Prompts en los que se menciona a {competitor} y no a usted.',

  'analyze_competitor_content.title.rival': 'Leer las páginas que la IA cita para {competitor}',
  'analyze_competitor_content.title.rivalPageOnly':
    'Leer la página citada de {competitor}, {rivalPage}',
  'analyze_competitor_content.where': 'Competidores',
  'analyze_competitor_content.how.openRival': 'Abrir las páginas que la IA cita para {competitor}',

  'validate_competitive_gap.title.rival': 'Volver a comprobar la diferencia con {competitor}',
  'validate_competitive_gap.where': 'Competidores',
  'validate_competitive_gap.how.wait': 'Esperar dos semanas después de publicar los cambios',
  'validate_competitive_gap.how.compare':
    'Comparar con el momento en que se abrió la acción: {figure}',
  'validate_competitive_gap.doneWhen.rival':
    'Se le menciona al menos tantas veces como a {competitor}.',

  'prioritize_targets.rival.title': 'Empezar por {leadQ}, donde {competitor} tiene más ventaja',
  'prioritize_targets.rival.where': 'Competidores',
  'prioritize_targets.rival.how.others': {
    one: 'Después, el otro Prompt en el que va por delante',
    other:
      'Después, los otros {n} Prompts en los que va por delante, empezando por la mayor ventaja',
  },
  'prioritize_targets.rival.doneWhen': 'Tiene el orden en el que abordar los Prompts.',

  'analyze_competitor_citations.title': 'Ver qué fuentes citan a {competitor} y no a usted',
  'analyze_competitor_citations.where': 'Citas',
  'analyze_competitor_citations.how.open':
    'Abrir las respuestas a {q}{on} que mencionan a {competitor} y no a usted',
  'analyze_competitor_citations.how.openRival':
    'Abrir las respuestas que mencionan a {competitor} y no a usted',
  'analyze_competitor_citations.how.note':
    'Anotar de quién son las páginas que citan: una publicación, un sitio de reseñas, un foro o el propio {competitor}',
  'analyze_competitor_citations.doneWhen': 'Sabe qué fuentes citan a {competitor} y no a usted.',

  'identify_citation_gaps.title.sources':
    'Averiguar qué se dice en {sources} sobre {competitor} y no sobre usted',
  'identify_citation_gaps.title': 'Encontrar las fuentes que citan a {competitor} y nunca a usted',
  'identify_citation_gaps.where': 'Citas',
  'identify_citation_gaps.how.each':
    'En cada una, encontrar las páginas que mencionan a {competitor}',
  'identify_citation_gaps.how.missing': 'Anotar lo que dicen de {competitor} y no dicen de usted',
  'identify_citation_gaps.doneWhen':
    'Tiene, para cada fuente, la página que menciona a {competitor} y lo que dice.',

  'identify_target_sources.title': 'Elegir las fuentes que ganar primero, empezando por {source}',
  'identify_target_sources.how.first': {
    one: '{source} se cita en {n} de las {read} respuestas que mencionan a {competitor} y no a usted',
    other:
      '{source} se cita en {n} de las {read} respuestas que mencionan a {competitor} y no a usted',
  },
  'identify_target_sources.how.firstAny':
    '{source} es la fuente más citada en las respuestas que mencionan a {competitor} y no a usted',
  'identify_target_sources.how.others': 'Después, {others}',
  'identify_target_sources.how.kind':
    'Anotar qué tipo de sitio es cada una: una publicación, un sitio de reseñas, un foro o una obra de referencia',
  'identify_target_sources.doneWhen': 'Tiene las fuentes que abordar, en orden.',

  'strengthen_reference_asset.title.page':
    'Convertir {page} en la página que las fuentes puedan citar sobre {q}',
  'strengthen_reference_asset.title': 'Crear una página que las fuentes puedan citar sobre {q}',
  'strengthen_reference_asset.how.sources':
    'Añadir los datos y comparaciones por los que se cita a {competitor} en {sources}',
  'strengthen_reference_asset.how.facts':
    'Añadir datos, cifras y comparaciones que otros puedan citar',
  'strengthen_reference_asset.how.public':
    'Mantenerla pública, actualizada y fácil de citar, y publicarla',
  'strengthen_reference_asset.doneWhen.page':
    '{page} tiene datos que una fuente puede citar sobre {q}.',
  'strengthen_reference_asset.doneWhen':
    'Una de sus páginas tiene datos que una fuente puede citar sobre {q}.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: '{site} se cita en {n} respuesta de IA a sus Prompts, y esa respuesta no lo menciona',
    other: '{site} se cita en {n} respuestas de IA a sus Prompts, y ninguna lo menciona',
  },
  'source.figure.rival': {
    one: '{site} se cita en {n} respuesta de IA a sus Prompts: menciona a un competidor y no a usted',
    other:
      '{site} se cita en {n} respuestas de IA a sus Prompts: ninguna lo menciona, y {rivalOnly} mencionan a un competidor',
  },
  'source.figure.rare': {
    one: '{site} se cita en {n} respuesta de IA a sus Prompts, y se le menciona en {withBrand}',
    other:
      '{site} se cita en {n} respuestas de IA a sus Prompts, y se le menciona en {withBrand} de ellas',
  },
  'source.rival': {
    one: 'Se menciona a {competitor} en {n} de las {read} respuestas más recientes que citan {site}',
    other:
      'Se menciona a {competitor} en {n} de las {read} respuestas más recientes que citan {site}',
  },
  'source.pages': {
    one: 'La página que la IA cita allí: {sitePages}',
    other: 'Las páginas que la IA más cita allí: {sitePages}',
  },

  'analyze_third_party_sources.title': 'Ver cómo usan {site} las respuestas de IA',
  'analyze_third_party_sources.how.prompts': 'Leer las respuestas a {list} que citan este sitio',
  'analyze_third_party_sources.how.read':
    'Leer las respuestas que citan este sitio y lo que toman de él',
  'analyze_third_party_sources.how.others': {
    one: 'Después, hacer lo mismo con el otro sitio',
    other: 'Después, hacer lo mismo con los otros {n} sitios',
  },
  'analyze_third_party_sources.doneWhen': 'Sabe qué páginas de {site} cita la IA y qué dicen.',

  'identify_inclusion_path.title': 'Encontrar una vía legítima para aparecer en {site}',
  'identify_inclusion_path.how.role.publication':
    'Buscar sus propias vías de entrada: una página para colaboradores o artículos invitados, una convocatoria de comentarios de expertos o un formulario de corrección',
  'identify_inclusion_path.how.role.community':
    'Encontrar los hilos que citan las respuestas y dónde una marca puede responder con su propio nombre',
  'identify_inclusion_path.how.role.social':
    'Encontrar las publicaciones y los creadores que la IA cita allí, y qué podría publicar usted sobre los mismos temas',
  'identify_inclusion_path.how.role.review':
    'Comprobar si tiene una ficha en {site}: reclamarla o crearla, y pedir reseñas a sus clientes como el sitio lo permita',
  'identify_inclusion_path.how.role.reference':
    'Leer cómo decide qué incluir: no puede añadirse usted mismo, pero las fuentes independientes sobre usted ayudan',
  'identify_inclusion_path.how.role.any':
    'Buscar cómo llega una marca a aparecer en él: una ficha, una página de colaboradores o una página que compare opciones',
  'identify_inclusion_path.how.rules':
    'Leer sus normas sobre marcas y autopromoción antes de empezar',
  'identify_inclusion_path.doneWhen':
    'Sabe cómo una marca como la suya llega a aparecer en {site} y cuáles son sus normas.',

  'prepare_contribution.title': 'Preparar lo que añadiría a {site}',
  'prepare_contribution.how.role.publication':
    'Redactar un comentario de experto o una propuesta de tema, con datos que solo usted tiene',
  'prepare_contribution.how.role.community':
    'Redactar una respuesta útil al hilo principal, diciendo quién es usted',
  'prepare_contribution.how.role.social':
    'Redactar una publicación que ayude primero y nombre su marca con claridad',
  'prepare_contribution.how.role.review':
    'Preparar su ficha: qué hace, para quién es, precios y capturas de pantalla',
  'prepare_contribution.how.role.reference':
    'Reunir los artículos y reseñas independientes que hablan de su marca',
  'prepare_contribution.how.role.any':
    'Redactar lo que añadiría, útil para sus lectores antes de hablar de usted',
  'prepare_contribution.how.prompt': 'Hacer que responda a {q}',
  'prepare_contribution.how.page': 'Respaldarlo con su página {page}',
  'prepare_contribution.doneWhen': 'Tiene un borrador listo para {site}.',

  'prepare_outreach.title': 'Preparar su solicitud a {site}',
  'prepare_outreach.how.what': 'Decir qué añadiría y cómo ayuda a sus lectores',
  'prepare_outreach.how.page': 'Indicar la página en la que encajaría: {sitePage}',
  'prepare_outreach.how.channel':
    'Planear enviarla a través de la página de envíos o de contacto del propio sitio',
  'prepare_outreach.doneWhen': 'Su solicitud a {site} está lista para enviar.',

  'execute_outreach.title': 'Enviar su solicitud a {site}',
  'execute_outreach.how.channel':
    'Enviarla a través de la página de envíos o de contacto del propio sitio',
  'execute_outreach.how.note': 'Anotar la fecha y lo que envió',
  'execute_outreach.doneWhen': 'Su solicitud a {site} está enviada.',

  'track_third_party_status.title': 'Hacer seguimiento de su solicitud a {site}',
  'track_third_party_status.how.wait': 'Volver a comprobar al cabo de dos semanas',
  'track_third_party_status.how.note':
    'Anotar si lo añadieron, lo rechazaron o le pidieron más información',
  'track_third_party_status.doneWhen': 'Sabe en qué punto está su solicitud a {site}.',

  'validate_third_party_presence.title':
    'Comprobar que ahora se le menciona en las respuestas que citan {site}',
  'validate_third_party_presence.where': 'Citas',
  'validate_third_party_presence.how.wait': 'Esperar dos semanas después de aparecer en {site}',
  'validate_third_party_presence.how.compare':
    'Comparar con el momento en que se abrió la acción: {figure}',
  'validate_third_party_presence.doneWhen':
    'Se le menciona en al menos una respuesta de IA que cita {site}.',

  'validate_third_party_citation.title':
    'Comprobar que se le menciona en más respuestas que citan {site}',
  'validate_third_party_citation.where': 'Citas',
  'validate_third_party_citation.how.wait': 'Esperar dos semanas después de sus cambios en {site}',
  'validate_third_party_citation.how.compare':
    'Comparar con el momento en que se abrió la acción: {figure}',
  'validate_third_party_citation.doneWhen':
    'Se le menciona en más respuestas de IA que citan {site}.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Se le menciona en más de {n} respuesta de IA que cita {site}.',
    other: 'Se le menciona en más de {n} respuestas de IA que citan {site}.',
  },

  'identify_target_sources.site.title': 'Elegir el sitio con el que empezar: {site}',
  'analyze_competitor_content.site.title': 'Ver qué dice {site} sobre {competitor}',
  'analyze_competitor_content.site.how.openPage':
    'Abrir {sitePage} y encontrar dónde menciona a {competitor}',
  'analyze_competitor_content.site.how.open':
    'En {site}, encontrar las páginas que mencionan a {competitor}',
  'analyze_competitor_content.site.how.list':
    'Enumerar lo que dicen sobre {competitor}: datos, comparaciones, precios, reseñas',
  'analyze_competitor_content.site.how.keep':
    'Quedarse con los tres puntos en los que usted podría igualarlo allí',
  'analyze_competitor_content.site.doneWhen':
    'Tiene tres puntos que {site} dice sobre {competitor} y no sobre usted.',
  'identify_citation_gaps.site.title': 'Encontrar las páginas de {site} que lo dejan fuera',
  'identify_citation_gaps.site.how.each':
    'En cada una, anotar qué marcas menciona y qué dice de ellas',
  'identify_citation_gaps.site.doneWhen':
    'Sabe qué páginas de {site} cita la IA sin mencionarlo a usted, y a quién mencionan en su lugar.',
  'strengthen_reference_asset.how.site':
    'Añadir datos, cifras y comparaciones que {site} pueda citar',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: '{query} tuvo {impressions} impresiones y {clicks} clic en Google en la última semana',
    other: '{query} tuvo {impressions} impresiones y {clicks} clics en Google en la última semana',
  },
  'search.position': 'Su resultado está en la posición {position} de media',
  'search.ctr':
    'El {ctr}% de quienes buscan hace clic en su resultado, cuando en esa posición suele hacerlo alrededor del {expected}%',
  'search.decline': {
    one: 'Los clics bajaron de {before} a {now} respecto a la semana anterior',
    other: 'Los clics bajaron de {before} a {now} respecto a la semana anterior',
  },
  'search.prompt': 'La consulta coincide con su Prompt {prompt}',
  'search.figure.fanout': {
    one: 'La IA buscó {query} al responder a {n} de sus Prompts, y esa respuesta no lo menciona',
    other:
      'La IA buscó {query} al responder a {n} de sus Prompts, y ninguna de esas respuestas lo menciona',
  },
  'search.rival': {
    one: 'Se menciona a {competitor} en {n} de las {read} respuestas más recientes en las que se buscó {query}',
    other:
      'Se menciona a {competitor} en {n} de las {read} respuestas más recientes en las que se buscó {query}',
  },
  'search.others': 'Después, {queries}',
  'queries.more': { one: '{list} y {n} más', other: '{list} y {n} más' },
  'search.others.count': {
    one: 'Después, la otra consulta',
    other: 'Después, las otras {n} consultas',
  },

  'analyze_gsc_demand.title': 'Ver cómo se busca {query} en Google',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'Sabe con qué frecuencia se busca {query}, con qué frecuencia se hace clic en su resultado y qué Prompt monitoriza esa consulta.',

  'analyze_gsc_ctr.title':
    'Averiguar por qué pocas personas hacen clic en su resultado para {query}',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Buscar {query} en Google y leer el título y la descripción de su resultado',
  'analyze_gsc_ctr.how.compare':
    'Compararlos con los resultados que están por encima del suyo: ¿qué prometen que el suyo no?',
  'analyze_gsc_ctr.doneWhen': 'Sabe qué cambiar en su título y su descripción para {query}.',

  'map_queries_to_prompts.title': 'Asociar cada consulta con el Prompt que la monitoriza',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} coincide con su Prompt {prompt}',
  'map_queries_to_prompts.how.none':
    '{query} aún no tiene un Prompt: añadir uno que haga esa pregunta',
  'map_queries_to_prompts.how.rest': {
    one: 'Revisar la otra consulta de la misma manera',
    other: 'Revisar las otras {n} consultas de la misma manera',
  },
  'map_queries_to_prompts.doneWhen':
    'Cada consulta tiene un Prompt que la monitoriza en las respuestas de IA.',

  'validate_gsc.title': 'Comprobar los clics de Google en {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Esperar dos semanas después de publicar los cambios',
  'validate_gsc.how.compare': 'Comparar con el momento en que se abrió la acción: {figure}',
  'validate_gsc.doneWhen': 'Los clics en {query} se mantienen o aumentan.',
  'validate_gsc.doneWhen.back': {
    one: 'Los clics en {query} vuelven a ser {clicksBefore} por semana.',
    other: 'Los clics en {query} vuelven a ser {clicksBefore} por semana.',
  },
  'validate_gsc.doneWhen.ctr':
    'Más del {ctr}% de quienes buscan {query} hace clic en su resultado.',

  'analyze_fanout_gap.title': 'Ver qué encuentra la IA cuando busca {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'La IA hizo esta búsqueda al responder a {list}',
  'analyze_fanout_gap.how.pages':
    'Abrir esas respuestas y anotar las páginas que encontró la búsqueda, y si alguna es suya',
  'analyze_fanout_gap.doneWhen':
    'Sabe qué páginas encuentra la IA para {query} y si alguna es suya.',

  'prioritize_targets.search.title': 'Empezar por la consulta {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'Tiene el orden en el que abordar las consultas.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'La IA lo menciona en el {now}% de sus respuestas en {region}, frente al {before}% en {best}',
  'place.platformGap':
    '{platform} lo menciona o lo cita en el {now}% de sus Prompts, frente al {before}% de {best}',
  'place.platformFall':
    '{platform} lo mencionó en el {before}% de sus respuestas la semana anterior, y en el {now}% esta semana',
  'paid.figure':
    'Su gasto en Google Ads en los términos de búsqueda de este Prompt subió de {before} a {now} en los últimos 30 días',
  'paid.clicks': {
    one: 'Esos anuncios obtuvieron {n} clic',
    other: 'Esos anuncios obtuvieron {n} clics',
  },
  'paid.terms': 'Los términos de búsqueda: {terms}',
  'analyze_country_gap.title': 'Ver por qué la IA lo menciona menos en {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Empezar por los Prompts que la IA responde en {region} sin mencionarlo: {list}',
  'analyze_country_gap.how.compare':
    'Comparar sus respuestas en {region} y {bestRegion}: anotar las fuentes y marcas que cita cada una',
  'analyze_country_gap.how.cited':
    'Anotar las fuentes y marcas que citan las respuestas en {region}',
  'analyze_country_gap.how.local':
    'Comprobar que sus páginas se dirigen al público de {region}: precios locales, envío, idiomas y ejemplos',
  'analyze_country_gap.doneWhen':
    'Sabe qué citan las respuestas en {region} que sus páginas no cubren.',
  'validate_country_visibility.title': 'Comprobar que la IA lo menciona más en {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'Esperar dos semanas después de publicar los cambios',
  'validate_country_visibility.how.compare':
    'Comparar con el momento en que se abrió la acción: {figure}',
  'validate_country_visibility.doneWhen':
    'Las respuestas de IA en {region} lo mencionan más a menudo que cuando se abrió la acción.',
  'validate_country_visibility.doneWhen.more':
    'Más del {rateNow}% de las respuestas de IA en {region} lo mencionan.',
  'validate_platform_visibility.how.compare':
    'Comparar con el momento en que se abrió la acción: {figure}',
  'review_paid_overlap.title': 'Revisar su gasto en Google Ads para {paidPrompt}',
  'review_paid_overlap.where': 'Anuncios',
  'review_paid_overlap.how.check':
    'Las respuestas de IA ya lo mencionan entre los primeros para este Prompt: comprobar si los anuncios aportan ventas que esas respuestas no aportan',
  'review_paid_overlap.how.decide':
    'Bajar las pujas o pausar los términos durante dos semanas, y seguir sus ventas',
  'review_paid_overlap.doneWhen':
    'Ha decidido mantener, reducir o pausar el gasto en {paidPrompt}.',
  'check_product_prices.title': 'Revisa el precio de {products}',
  'check_product_prices.where': 'Tu tienda y tu feed de productos',
  'check_product_prices.how.product': '{product}: la IA muestra {shown}, tu catálogo dice {price}',
  'check_product_prices.how.page':
    'Abre la página del producto y comprueba que el precio visible y el de sus datos estructurados son los de tu catálogo',
  'check_product_prices.how.feed':
    'Comprueba el mismo precio en tu feed de productos o cuenta de comerciante, y pide que se lea de nuevo si es antiguo',
  'check_product_prices.doneWhen':
    'La página del producto, sus datos estructurados y tu feed dan el mismo precio para {products}.',
  'link_in_stock_products.title': 'Enlaza {products} con productos en stock',
  'link_in_stock_products.where': 'Las páginas de los productos agotados',
  'link_in_stock_products.how.product':
    '{product} (respuestas de IA en 7 días: {n}): añade un enlace a un producto similar en stock',
  'link_in_stock_products.how.link':
    '{product} (respuestas de IA en 7 días: {n}): añade enlaces a {links}',
  'link_in_stock_products.how.back':
    'Si un producto va a volver, indica cuándo en su página y actualiza tu feed en cuanto esté en stock',
  'link_in_stock_products.doneWhen':
    'La página de {products} enlaza con un producto en stock, o el producto vuelve a estar en stock.',
};
