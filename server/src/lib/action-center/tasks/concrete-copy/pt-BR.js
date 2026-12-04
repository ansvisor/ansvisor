/** Concrete tasks' words in Brazilian Portuguese (en.js has the keys). */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' e ',
  'subject.more': {
    one: '{q} e {n} Prompt relacionado',
    other: '{q} e {n} Prompts relacionados',
  },
  'engines.any': 'os mecanismos de IA',
  on: ' em {platforms}',
  answers: 'Respostas de IA para {q}{on}',

  'analyze_competitor_visibility.title':
    'Ver onde {competitor} é citado antes de você para {subject}',
  'analyze_competitor_visibility.how.open': 'Abrir as respostas de IA para {q}{on}',
  'analyze_competitor_visibility.how.mark': 'Marcar cada resposta que cita {competitor} e não você',
  'analyze_competitor_visibility.how.pages': 'Anotar as páginas citadas ao lado de {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'Você consegue listar as respostas para {q} que citam {competitor} e não você.',

  'analyze_ai_responses.title': 'Ler como {engines} respondem a {subject}',
  'analyze_ai_responses.how.open': 'Abrir cada resposta para {q}{on}',
  'analyze_ai_responses.how.brands': 'Anotar as marcas que cada resposta cita, em ordem',
  'analyze_ai_responses.how.pages': 'Anotar as páginas que cada resposta usa como fonte',
  'analyze_ai_responses.doneWhen':
    'Você sabe quem cada resposta para {q} cita e quais páginas usa como fonte.',

  'analyze_competitor_content.title.rivalPage':
    'Comparar a página citada de {competitor}, {rivalPage}, com a sua para {q}',
  'analyze_competitor_content.title':
    'Comparar o que {competitor} publica sobre {q} com a sua página',
  'analyze_competitor_content.how.openRivalPage': 'Abrir {url}',
  'analyze_competitor_content.how.openCited':
    'Abrir as páginas que a IA cita para {competitor} sobre {q}',
  'analyze_competitor_content.how.list':
    'Listar o que ela responde e a sua página não: fatos, comparações, preços, perguntas frequentes',
  'analyze_competitor_content.how.keep':
    'Ficar com os três pontos que valem a pena adicionar à sua página',
  'analyze_competitor_content.doneWhen':
    'Você tem três pontos que {competitor} aborda e a sua página não.',

  'analyze_citations.title': 'Listar as páginas que a IA cita para {subject}{cited}',
  'analyze_citations.how.open': 'Abrir as citações nas respostas para {subject}',
  'analyze_citations.how.whose':
    'Anotar quais páginas citadas são suas, de um concorrente ou de terceiros',
  'analyze_citations.how.top': 'Anotar o que a página mais citada aborda',
  'analyze_citations.doneWhen':
    'Você sabe quais páginas são citadas, de quem são e se a sua está entre elas.',

  'identify_content_gaps.title.page': 'Descobrir o que falta em {page} para responder a {subject}',
  'identify_content_gaps.title': 'Descobrir o que falta no seu site para responder a {subject}',
  'identify_content_gaps.how.ask':
    'Fazer a pergunta {q} como um comprador faria e anotar as perguntas contidas nela',
  'identify_content_gaps.how.check.page': 'Verificar quais delas {page} responde',
  'identify_content_gaps.how.check': 'Verificar quais delas as suas páginas respondem',
  'identify_content_gaps.how.list': 'Listar as que nenhuma página do seu site responde ainda',
  'identify_content_gaps.doneWhen':
    'Você tem uma lista curta das perguntas em {q} que o seu site não responde.',

  'optimize_content.pageOnly.title': 'Atualizar {page} para que a IA possa citá-la',
  'optimize_content.pageOnly.how.open': 'Abrir {url}',
  'optimize_content.pageOnly.how.answer':
    'Colocar no topo uma resposta direta, de duas frases, à pergunta principal da página',
  'optimize_content.pageOnly.how.faq':
    'Adicionar perguntas frequentes curtas com o que os compradores perguntam sobre o assunto',
  'optimize_content.pageOnly.how.publish': 'Publicar a alteração',
  'optimize_content.pageOnly.doneWhen':
    '{page} começa com uma resposta direta e as perguntas frequentes estão no ar.',
  'optimize_content.title.page': 'Atualizar {page} para responder a {subject}',
  'optimize_content.title': 'Atualizar a página que deve responder a {subject}',
  'optimize_content.how.answer':
    'Adicionar uma resposta direta a {q} no primeiro parágrafo da página',
  'optimize_content.how.faq':
    'Adicionar, como perguntas frequentes curtas, os fatos que as páginas citadas trazem e faltam na sua',
  'optimize_content.how.compare': 'Dizer claramente como você se compara a {competitor}',
  'optimize_content.how.publish': 'Publicar a alteração',
  'optimize_content.doneWhen.page':
    '{page} responde a {q} no primeiro parágrafo, e a alteração está no ar.',
  'optimize_content.doneWhen':
    'A página responde a {q} no primeiro parágrafo, e a alteração está no ar.',

  'refresh_content.title.subject': 'Atualizar {page} para {subject}',
  'refresh_content.title': 'Atualizar {page}',
  'refresh_content.how.open': 'Abrir {url}',
  'refresh_content.how.facts': 'Atualizar fatos, preços e datas desatualizados',
  'refresh_content.how.answer': 'Adicionar uma resposta direta a {q}',
  'refresh_content.how.changes': 'Adicionar o que mudou desde que foi escrita',
  'refresh_content.how.publish': 'Publicá-la com uma nova data de “atualizado”',
  'refresh_content.doneWhen': '{page} mostra os fatos deste ano e uma nova data de “atualizado”.',

  'create_content_brief.title.work': 'Preparar o brief de {work}',
  'create_content_brief.title': 'Preparar o brief de uma nova página que responda a {subject}',
  'create_content_brief.how.prompt': 'Indicar primeiro o Prompt que ela responde: {q}',
  'create_content_brief.how.questions':
    'Listar as perguntas que ela deve responder, a partir das respostas de IA e das páginas que elas citam',
  'create_content_brief.how.competitor':
    'Anotar o que as páginas de {competitor} abordam, para abordar melhor',
  'create_content_brief.how.beat': 'Anotar as páginas que ela precisa superar',
  'create_content_brief.doneWhen':
    'O brief indica o Prompt, as perguntas a responder e as páginas a superar.',

  'create_content_draft.title.work': 'Escrever o rascunho de {work}',
  'create_content_draft.title': 'Escrever o rascunho de uma nova página que responda a {subject}',
  'create_content_draft.how.brief': 'Escrever a partir do brief',
  'create_content_draft.how.answer': 'Responder a {q} no primeiro parágrafo',
  'create_content_draft.how.faq':
    'Adicionar perguntas frequentes curtas sobre as perguntas relacionadas',
  'create_content_draft.doneWhen':
    'Um rascunho responde a {q} no primeiro parágrafo e está pronto para publicar.',

  'strengthen_entity_content.title': 'Fazer suas páginas dizerem o que você oferece para {subject}',
  'strengthen_entity_content.where': 'Suas páginas Sobre e de produto',
  'strengthen_entity_content.how.check':
    'Verificar como suas páginas Sobre e de produto descrevem o que você oferece para {q}',
  'strengthen_entity_content.how.same':
    'Usar o mesmo nome de marca, a mesma categoria e as mesmas afirmações em todas as páginas',
  'strengthen_entity_content.how.facts':
    'Adicionar os fatos que as respostas de IA repetem sobre outros e omitem sobre você',
  'strengthen_entity_content.doneWhen':
    'Suas páginas Sobre e de produto dizem o que você oferece para {q}, com as mesmas palavras.',

  'add_internal_links.title': 'Criar links para {page} a partir de páginas relacionadas',
  'add_internal_links.how.find.subject': 'Encontrar duas ou três das suas páginas sobre {subject}',
  'add_internal_links.how.find': 'Encontrar duas ou três das suas páginas sobre o mesmo assunto',
  'add_internal_links.how.link':
    'Adicionar em cada uma um link para {page}, com palavras que digam o que ela responde',
  'add_internal_links.doneWhen': 'Pelo menos duas páginas relacionadas têm link para {page}.',

  'publish_content.title.page': 'Publicar a atualização de {page}',
  'publish_content.title.work': 'Publicar {work}',
  'publish_content.title': 'Publicar a página que responde a {subject}',
  'publish_content.how.publish': 'Publicar a alteração',
  'publish_content.how.check': 'Abrir a página no ar e verificar se o novo texto está lá',
  'publish_content.doneWhen.page': '{page} mostra o novo texto no ar.',
  'publish_content.doneWhen': 'A nova página está no ar.',

  'validate_ai_visibility.title': 'Verificar se {engines} citam você para {subject}',
  'validate_ai_visibility.how.open': 'Após as próximas execuções, abrir as respostas para {q}',
  'validate_ai_visibility.how.note': 'Anotar em quais plataformas você é citado agora',
  'validate_ai_visibility.doneWhen':
    'Mais respostas para {q} citam você do que quando a ação foi aberta.',

  'validate_competitive_gap.title':
    'Verificar a diferença em relação a {competitor} para {subject}',
  'validate_competitive_gap.how.open': 'Após as próximas execuções, abrir as respostas para {q}',
  'validate_competitive_gap.how.count':
    'Contar as respostas que citam {competitor} e as que citam você',
  'validate_competitive_gap.doneWhen':
    'Você é citado em tantas respostas para {q} quanto {competitor}.',

  'validate_platform_visibility.title.subject': 'Verificar se {platform} cita você para {subject}',
  'validate_platform_visibility.title': 'Verificar se {platform} volta a citar você',
  'validate_platform_visibility.where.subject': 'Respostas de {platform} para {q}',
  'validate_platform_visibility.how.open':
    'Após as próximas execuções, abrir as respostas de {platform}',
  'validate_platform_visibility.how.note': 'Anotar se você é citado',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} cita você para {q} com a mesma frequência de antes da queda.',
  'validate_platform_visibility.doneWhen':
    '{platform} cita você com a mesma frequência de antes da queda.',

  'validate_citations.title': 'Verificar se a IA cita {page} para {subject}',
  'validate_citations.how.open':
    'Após as próximas execuções, abrir as citações nas respostas para {subject}',
  'validate_citations.how.look': 'Procurar {page}',
  'validate_citations.doneWhen': 'Pelo menos uma resposta para {q} cita {page}.',

  'validate_mentions.title': 'Verificar se as respostas para {subject} voltam a citar você',
  'validate_mentions.how.open': 'Após as próximas execuções, abrir as respostas para {q}',
  'validate_mentions.how.note': 'Anotar se você é citado',
  'validate_mentions.doneWhen': 'As respostas para {q} voltam a citar você.',

  'measure_action_outcome.title': 'Medir o resultado para {subject}',
  'measure_action_outcome.how.wait': 'Aguardar duas semanas de execuções após a alteração',
  'measure_action_outcome.how.compare':
    'Comparar sua visibilidade nesses Prompts com a de quando a ação foi aberta',
  'measure_action_outcome.doneWhen':
    'Sua visibilidade nesses Prompts é maior do que quando a ação foi aberta.',

  'analyze_prompt_gap.title': 'Ver por que você não aparece nas respostas para {subject}',
  'analyze_prompt_gap.how.open': 'Abrir as respostas para {q}{on}',
  'analyze_prompt_gap.how.note': 'Anotar as marcas e páginas citadas no seu lugar',
  'analyze_prompt_gap.doneWhen':
    'Você sabe quem as respostas para {q} citam no seu lugar e quais páginas usam como fonte.',

  'map_prompts_to_content.title': 'Escolher a página que deve responder a {subject}',
  'map_prompts_to_content.how.search': 'Procurar no seu site páginas sobre {q}',
  'map_prompts_to_content.how.pick':
    'Escolher a mais próxima da pergunta, ou anotar que nenhuma serve',
  'map_prompts_to_content.doneWhen':
    'Uma página foi escolhida para responder a {q}, ou é preciso criar uma nova.',

  'analyze_visibility_change.title': 'Ver o que mudou nas respostas para {subject}',
  'analyze_visibility_change.how.compare':
    'Comparar as respostas para {q} desta semana com as da semana passada',
  'analyze_visibility_change.how.note':
    'Anotar quem entrou ou saiu e quais páginas são citadas agora',
  'analyze_visibility_change.doneWhen':
    'Você consegue dizer o que mudou nas respostas para {q}, e por quê.',

  'analyze_mention_context.title': 'Ler as respostas para {subject} que deixaram de citar você',
  'analyze_mention_context.how.open': 'Abrir as respostas para {q}{on}',
  'analyze_mention_context.how.note':
    'Anotar quem é citado no seu lugar e quais páginas são usadas como fonte',
  'analyze_mention_context.doneWhen': 'Você sabe quem as respostas para {q} citam no seu lugar.',

  'analyze_platform_gap.title.subject':
    'Ver por que {platform} deixou de citar você para {subject}',
  'analyze_platform_gap.title': 'Ver onde {platform} deixou de citar você',
  'analyze_platform_gap.where.subject': 'Respostas de {platform} para {q}',
  'analyze_platform_gap.how.open.subject': 'Abrir as respostas de {platform} para {q}',
  'analyze_platform_gap.how.open': 'Abrir as respostas de {platform}',
  'analyze_platform_gap.how.compare': 'Compará-las com as de outra plataforma que ainda cita você',
  'analyze_platform_gap.how.pages': 'Anotar as páginas que cada uma usa como fonte',
  'analyze_platform_gap.doneWhen':
    'Você sabe quais páginas {platform} usa como fonte em vez das suas.',

  'identify_target_pages.title.page': 'Confirmar que {page} é a página vencedora para {subject}',
  'identify_target_pages.title': 'Encontrar a sua página vencedora para {subject}',
  'identify_target_pages.how.open': 'Abrir as citações nas respostas para {subject}',
  'identify_target_pages.how.find':
    'Descobrir qual das suas páginas é citada, ou está mais perto de ser',
  'identify_target_pages.doneWhen': 'Você tem a página sobre a qual construir para {q}.',

  'analyze_winning_pages.title': 'Ver o que as páginas que a IA cita para {subject} têm em comum',
  'analyze_winning_pages.how.open': 'Abrir as páginas citadas nas respostas para {subject}',
  'analyze_winning_pages.how.note':
    'Anotar o que elas compartilham: uma resposta direta, uma lista, uma tabela, uma data',
  'analyze_winning_pages.doneWhen':
    'Você tem as duas ou três coisas que as páginas citadas têm em comum.',
};
