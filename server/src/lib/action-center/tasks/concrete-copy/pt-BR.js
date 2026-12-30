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
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Encontrar as perguntas que ficam sem resposta em {pages}',
  'identify_content_gaps.pages.how.checks':
    'Nos resultados da Auditoria do site para {first}, ler o que estas verificações encontraram: {checks}',
  'identify_content_gaps.pages.how.audit':
    'Nos resultados da Auditoria do site para {first}, ler o que as verificações de conteúdo encontraram',
  'identify_content_gaps.pages.how.list':
    'Listar as perguntas que cada página deveria responder e não responde, e depois fazer o mesmo com as outras',
  'identify_content_gaps.pages.doneWhen':
    'Você tem as perguntas a responder em cada uma das páginas {pages}.',

  'optimize_content.pageOnly.title': 'Atualizar {page} para que a IA possa citá-la',
  'optimize_content.pageOnly.how.open': 'Abrir {url}',
  'optimize_content.pageOnly.how.answer':
    'Colocar no topo uma resposta direta, de duas frases, à pergunta principal da página',
  'optimize_content.pageOnly.how.faq':
    'Adicionar perguntas frequentes curtas com o que os compradores perguntam sobre o assunto',
  'optimize_content.pageOnly.how.publish': 'Publicar a alteração',
  'optimize_content.pageOnly.doneWhen':
    '{page} começa com uma resposta direta e as perguntas frequentes estão no ar.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'Atualizar {pages} para que a IA possa citá-las',
  'optimize_content.pages.how.first':
    'Abrir {first} e responder nas duas primeiras frases à pergunta de que ela trata',
  'optimize_content.pages.how.others':
    'Fazer o mesmo nas outras páginas e depois publicar as alterações',
  'optimize_content.pages.doneWhen':
    'Cada uma das páginas {pages} começa com uma resposta direta e tem perguntas frequentes.',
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
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Começar pelas suas páginas sobre o mesmo assunto: {from}',
  'add_internal_links.pages.title': 'Criar links para {pages} a partir de páginas relacionadas',
  'add_internal_links.pages.how.find':
    'Encontrar duas ou três das suas páginas sobre o mesmo assunto que {first}',
  'add_internal_links.pages.how.each': 'Fazer o mesmo com cada uma das outras páginas',
  'add_internal_links.pages.doneWhen':
    'Pelo menos duas páginas relacionadas têm link para cada uma das páginas {pages}.',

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

  // Named prompts, a new page's address and the proof a page needs (AC maturity plan, PR 2).
  'prompts.more': {
    one: '{list} e mais {n}',
    other: '{list} e mais {n}',
  },
  'path.guides': 'guias',
  'path.compare': 'comparativo',
  'path.glossary': 'glossario',
  'path.help': 'ajuda',
  'path.resources': 'recursos',
  'newPage.where': 'Nova página · endereço sugerido {path}',
  'newPage.why': 'Nenhuma das suas páginas responde a esses Prompts ainda.',
  'newPage.why.closest':
    'Nenhuma das suas páginas responde a esses Prompts ainda. A mais próxima é {closest}: verifique-a primeiro.',
  'newPage.why.folder': 'Seu site guarda páginas como esta em {folder}.',

  'analyze_topic_gap.title': 'Ver quais Prompts em {topic} deixam você de fora',
  'analyze_topic_gap.where': 'Aba Afetados desta ação, em {topic}',
  'analyze_topic_gap.how.open':
    'Ler, para cada Prompt, os dias em que você aparece em cada plataforma',
  'analyze_topic_gap.how.cited': 'Anotar os sites citados no seu lugar',
  'analyze_topic_gap.how.mark': 'Marcar os Prompts em que você nunca aparece',
  'analyze_topic_gap.doneWhen':
    'Você sabe quais Prompts em {topic} deixam você de fora e quem é citado no seu lugar.',

  'cluster_prompts.title': 'Agrupar {subject} pela pergunta que fazem',
  'cluster_prompts.how.group': 'Juntar os Prompts que uma mesma resposta cobre: {list}',
  'cluster_prompts.how.heading': 'Dar a cada grupo um título na página',
  'cluster_prompts.doneWhen': {
    one: 'O Prompt está sob um título.',
    other: 'Cada um dos {n} Prompts está sob um título.',
  },

  'identify_new_content_need.title': 'Confirmar que nenhuma página sua responde a {subject}',
  'identify_new_content_need.how.closest':
    'Abrir {closestUrl}, a página mais próxima que você tem, e verificar se ela responde a {q}',
  'identify_new_content_need.how.search': 'Procurar no seu site uma página que responda a {q}',
  'identify_new_content_need.how.instead':
    'Se houver, atualizá-la em vez de escrever uma nova página',
  'identify_new_content_need.doneWhen.path':
    'Uma nova página em {path} está confirmada, ou uma página existente foi escolhida no lugar.',
  'identify_new_content_need.doneWhen':
    'Uma nova página está confirmada, ou uma página existente foi escolhida no lugar.',

  'create_content_brief.title.newPage': 'Preparar o brief da nova página {path} para {subject}',
  'create_content_brief.how.headings': 'Transformar cada Prompt em um título: {list}',
  'create_content_brief.how.structure.comparison':
    'Planejar uma tabela que compare as opções sobre as quais esses Prompts perguntam',
  'create_content_brief.how.structure.best_of':
    'Planejar uma lista ranqueada, com um motivo de uma linha para cada escolha',
  'create_content_brief.how.structure.guide': 'Planejar os passos em ordem, um título para cada',
  'create_content_brief.how.structure.definition':
    'Abrir com uma definição de duas frases e depois os detalhes',
  'create_content_brief.how.structure.buying_guide':
    'Planejar como escolher, critério por critério, com os produtos que atendem a cada um',

  'create_content_draft.how.answerEach':
    'Sob cada título, responder ao seu Prompt nas primeiras 40–60 palavras',
  'create_content_draft.how.proof.ecommerce':
    'Mostrar os produtos que atendem a cada Prompt, com o preço e a característica decisiva',
  'create_content_draft.how.proof.b2b':
    'Dizer para quem é cada resposta, quanto custa e um exemplo de cliente',
  'create_content_draft.how.proof.b2c':
    'Dizer quanto custa, onde está disponível e como agendar ou se cadastrar',
  'create_content_draft.how.proof.app': 'Mostrar cada passo no seu app, com uma captura de tela',
  'create_content_draft.how.proof.none':
    'Sustentar cada resposta com um fato, um número ou um exemplo',
  'create_content_draft.doneWhen.newPage':
    'O rascunho de {path} responde a {list}, cada um sob seu próprio título.',
  'create_content_draft.doneWhen.list':
    'Um rascunho responde a {list}, cada um sob seu próprio título, e está pronto para publicar.',

  'add_internal_links.newPage.title': 'Criar um link de {closest} para a nova página {path}',
  'add_internal_links.newPage.how.open': 'Abrir {closestUrl}',
  'add_internal_links.newPage.how.link':
    'Adicionar um link para {path} em palavras que mencionem {topic}',
  'add_internal_links.newPage.doneWhen': '{closest} tem link para {path}.',

  'publish_content.title.newPage': 'Publicar {path}',
  'publish_content.how.track': {
    one: 'Continuar monitorando o Prompt da página',
    other: 'Continuar monitorando os {n} Prompts da página',
  },
  'publish_content.doneWhen.newPage': '{path} está no ar e responde a {list}.',

  'optimize_content.how.answerEach':
    'Responder a {list}, cada um sob seu próprio título, nas primeiras frases da seção',

  'validate_topic_sov.title': 'Verificar de novo os Prompts em {topic} após a alteração',
  'validate_topic_sov.where': 'Aba Afetados desta ação, em {topic}',
  'validate_topic_sov.how.wait':
    'Aguardar duas semanas de execuções depois que a página estiver no ar',
  'validate_topic_sov.how.compare':
    'Comparar, para cada Prompt, os dias em que você aparece em cada plataforma com os de hoje',
  'validate_topic_sov.doneWhen':
    'Você aparece com mais frequência nos Prompts em {topic} do que quando a ação foi aberta.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} e mais {n}',
    other: '{list} e mais {n}',
  },
  'identify_target_pages.pages.title': 'Confirmar as páginas em que trabalhar: {pages}',
  'identify_target_pages.pages.how.open': 'Abrir {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'A mais antiga foi atualizada pela última vez há {n} dia',
    other: 'A mais antiga foi atualizada pela última vez há {n} dias',
  },
  'identify_target_pages.pages.how.drop':
    'Deixar de fora as que não existem mais ou não importam mais',
  'identify_target_pages.pages.doneWhen': 'Você tem a lista de páginas a alterar.',

  'analyze_site_audit.title': 'Abrir os resultados da Auditoria do site para {pages}',
  'analyze_site_audit.where': 'Auditoria do site, página por página',
  'analyze_site_audit.how.open':
    'Abrir a auditoria mais recente de {first} e depois a de cada uma das outras',
  'analyze_site_audit.how.checks': 'Anotar onde cada uma destas verificações falha: {checks}',
  'analyze_site_audit.how.list': 'Anotar cada verificação com falha e a página em que ela falha',
  'analyze_site_audit.doneWhen': 'Você sabe o que falha em cada uma das páginas {pages}.',

  'prioritize_targets.pages.title': 'Colocar {pages} em ordem, a mais importante primeiro',
  'prioritize_targets.pages.how.visits':
    'Começar pelas páginas que as respostas de IA citam ou para as quais enviam visitas',
  'prioritize_targets.pages.how.checks': 'Depois, as páginas que falham em mais verificações',
  'prioritize_targets.pages.doneWhen': 'Você tem a ordem em que trabalhar em {pages}.',

  'fix_technical_issue.title': 'Corrigir as verificações com falha em {pages}',
  'fix_technical_issue.how.checks': 'Corrigir {checks}, começando por {first}',
  'fix_technical_issue.how.each':
    'Abrir a auditoria de cada página e corrigir o que falha, começando por {first}',
  'fix_technical_issue.how.live': 'Publicar as alterações',
  'fix_technical_issue.doneWhen': 'As correções estão no ar em {pages}.',

  'fix_crawler_access.title.bots': 'Liberar {pages} para o rastreamento de {bots}',
  'fix_crawler_access.title': 'Permitir que os rastreadores de IA acessem {pages}',
  'fix_crawler_access.how.robots': 'Em {robots}, remover as regras Disallow para {bots}',
  'fix_crawler_access.how.robotsAny':
    'Verificar em {robots} se há regras que bloqueiam os rastreadores de IA',
  'fix_crawler_access.how.firewall':
    'Pedir a quem cuida do seu firewall ou CDN que libere {firewall}',
  'fix_crawler_access.how.check': 'Abrir {first} sem fazer login e verificar se a página carrega',
  'fix_crawler_access.doneWhen.bots': 'O rastreamento de {pages} está liberado para {bots}.',
  'fix_crawler_access.doneWhen': 'Os rastreadores de IA conseguem acessar {pages}.',

  'fix_structured_data.title': 'Corrigir os dados estruturados em {pages}',
  'fix_structured_data.how.types': 'Manter a marcação {types} que as páginas têm e torná-la válida',
  'fix_structured_data.how.add':
    'Adicionar JSON-LD que diga o que cada página é, como Organization, Product, Article ou FAQPage',
  'fix_structured_data.how.checks': 'Corrigir o que a Auditoria do site aponta: {checks}',
  'fix_structured_data.how.test': 'Testar {first} no Teste de Resultados Aprimorados do Google',
  'fix_structured_data.doneWhen': 'Cada uma das páginas {pages} tem dados estruturados válidos.',

  'fix_canonical.title': 'Corrigir a tag canônica em {pages}',
  'fix_canonical.how.missing': 'Adicionar a {first} uma tag canônica que aponte para {firstUrl}',
  'fix_canonical.how.invalid':
    'A tag canônica de {first} está malformada: apontá-la para {firstUrl}',
  'fix_canonical.how.other_host':
    'A tag canônica de {first} aponta para {canonical}, em outro site: apontá-la para {firstUrl}',
  'fix_canonical.how.redirect.to':
    'A tag canônica de {first} aponta para um redirecionamento: apontá-la para {to}, onde ele termina',
  'fix_canonical.how.redirect':
    'A tag canônica de {first} aponta para um redirecionamento: apontá-la para a página em que ele termina',
  'fix_canonical.how.noindex':
    'A tag canônica de {first} aponta para {canonical}, uma página noindex: apontá-la para {firstUrl}',
  'fix_canonical.how.not_found':
    'A tag canônica de {first} aponta para {canonical}, que não existe: apontá-la para {firstUrl}',
  'fix_canonical.how.error_status':
    'A tag canônica de {first} aponta para {canonical}, que retorna um erro: apontá-la para {firstUrl}',
  'fix_canonical.how.point': 'Apontar a tag canônica de {first} para {firstUrl}',
  'fix_canonical.how.others': 'Verificar da mesma forma a tag canônica das outras páginas',
  'fix_canonical.doneWhen':
    'Cada uma das páginas {pages} indica a si mesma, ou a página no ar a que pertence, como canônica.',

  'fix_broken_target.title': 'Corrigir as páginas citadas que não carregam: {pages}',
  'fix_broken_target.how.status': 'Visitantes de IA em {first} recebem um código {status}',
  'fix_broken_target.how.redirect':
    'Redirecionar {first} para {redirect}, a página funcional mais próxima',
  'fix_broken_target.how.restore':
    'Restaurar {first} ou redirecioná-la para a página funcional mais próxima',
  'fix_broken_target.how.others': 'Fazer o mesmo com as outras páginas',
  'fix_broken_target.doneWhen':
    'Cada uma das páginas {pages} carrega ou redireciona para uma página funcional.',

  'analyze_entity_signals.title': 'Verificar como a sua marca é descrita em {pages}',
  'analyze_entity_signals.how.open': 'Abrir {first} e ler o que ela diz sobre a sua marca',
  'analyze_entity_signals.how.compare': 'Comparar nome, descrição e links com a sua página Sobre',
  'analyze_entity_signals.how.note': 'Anotar o que falta ou diz algo diferente',
  'analyze_entity_signals.doneWhen': 'Você tem uma lista do que mudar em {pages}.',

  'analyze_internal_links.title': 'Contar os links para {pages} a partir das suas outras páginas',
  'analyze_internal_links.how.count': {
    one: '{first} tem {n} link interno',
    other: '{first} tem {n} links internos',
  },
  'analyze_internal_links.how.find':
    'Encontrar páginas relacionadas que ainda não têm link para elas',
  'analyze_internal_links.how.from':
    'Verificar se as suas páginas sobre o mesmo assunto têm link para {first}: {from}',
  'analyze_internal_links.doneWhen':
    'Você sabe quais páginas devem ter link para cada uma das páginas {pages}.',

  'validate_technical_fix.title': 'Executar de novo a Auditoria do site em {pages}',
  'validate_technical_fix.where': 'Auditoria do site',
  'validate_technical_fix.how.wait':
    'Quando as alterações estiverem no ar, auditar cada página de novo',
  'validate_technical_fix.how.checks': 'Verificar se estas agora passam: {checks}',
  'validate_technical_fix.doneWhen': 'O que falhava agora passa em {pages}.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Analisar as visitas de IA em {pages}',
  'analyze_ai_traffic.where': 'Tráfego de referência de IA',
  'analyze_ai_traffic.how.fell': 'As visitas de IA em {first} caíram de {before} para {now}',
  'analyze_ai_traffic.how.rose': 'As visitas de IA em {first} subiram de {before} para {now}',
  'analyze_ai_traffic.how.visits': {
    one: '{first} teve {n} visita de IA nas últimas duas semanas',
    other: '{first} teve {n} visitas de IA nas últimas duas semanas',
  },
  'analyze_ai_traffic.how.sources': 'A maioria veio de {sources}',
  'analyze_ai_traffic.how.others': 'Verificar se as outras páginas mudaram da mesma forma',
  'analyze_ai_traffic.doneWhen':
    'Você sabe como as visitas de IA em {pages} mudaram, e de onde vêm.',

  'analyze_ga4_outcomes.title': 'Ver o que os visitantes de IA fazem em {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{engaged}% das visitas de IA em {first} foram sessões engajadas, contra {siteEngaged}% no site todo',
  'analyze_ga4_outcomes.how.key': {
    one: '{first} teve {n} evento principal vindo de visitas de IA: {keyRate} a cada 100 visitas, contra {siteKeyRate} no site todo',
    other:
      '{first} teve {n} eventos principais vindos de visitas de IA: {keyRate} a cada 100 visitas, contra {siteKeyRate} no site todo',
  },
  'analyze_ga4_outcomes.how.path': 'Anotar onde os visitantes de IA saem e no que clicam primeiro',
  'analyze_ga4_outcomes.doneWhen': 'Você sabe onde os visitantes de IA de {pages} param.',

  'improve_cta_path.title': 'Dar aos visitantes de IA de {pages} um próximo passo claro',
  'improve_cta_path.how.top':
    'Perto do topo de {first}, colocar um link para o próximo passo de um visitante, como um produto, os preços ou um cadastro',
  'improve_cta_path.how.rate':
    'Buscar a taxa do site, {siteKeyRate} eventos principais a cada 100 visitas: {first} tem {keyRate}',
  'improve_cta_path.how.others': 'Fazer o mesmo nas outras páginas',
  'improve_cta_path.doneWhen':
    'Cada uma das páginas {pages} mostra aos visitantes de IA para onde ir em seguida.',

  'validate_ai_traffic.title': 'Verificar de novo as visitas de IA em {pages}',
  'validate_ai_traffic.where': 'Tráfego de referência de IA',
  'validate_ai_traffic.how.compare': {
    one: 'Comparar com {n} visita de IA, o número atual de {first}',
    other: 'Comparar com {n} visitas de IA, o número atual de {first}',
  },
  'validate_ai_traffic.how.wait': 'Aguardar duas semanas depois que as alterações estiverem no ar',
  'validate_ai_traffic.doneWhen': 'As visitas de IA em {pages} superam o número atual.',

  'validate_ga4.title':
    'Verificar de novo os eventos principais vindos de visitas de IA em {pages}',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Comparar com {n} evento principal, o número atual de {first}',
    other: 'Comparar com {n} eventos principais, o número atual de {first}',
  },
  'validate_ga4.how.wait': 'Aguardar duas semanas depois que as alterações estiverem no ar',
  'validate_ga4.doneWhen':
    'Os eventos principais vindos de visitas de IA em {pages} superam o número atual.',

  'review_link_plan.title': 'Revisar os links sugeridos, começando por {linkSource}',
  'review_link_plan.how.pair': 'Em {linkSource}, adicionar um link para {linkTarget}',
  'review_link_plan.how.anchor': 'Usar um texto de link como {anchor}',
  'review_link_plan.how.reason.sells': '{linkTarget} é onde suas vendas acontecem',
  'review_link_plan.how.reason.converts':
    '{linkTarget} transforma visitas em eventos principais melhor do que a maioria das suas páginas',
  'review_link_plan.how.reason.sales_page': '{linkTarget} é uma página que vende, como a de preços',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} é nova, e a IA ainda não envia visitas para ela',
  'review_link_plan.how.others': {
    one: 'Verificar da mesma forma o outro link sugerido e descartá-lo se não servir',
    other: 'Verificar da mesma forma os outros {n} links sugeridos e descartar os que não servirem',
  },
  'review_link_plan.doneWhen': 'Você manteve os links sugeridos que servem e descartou o resto.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: '{competitor} tem {them} menção nas respostas de IA; você tem {you}',
    other: '{competitor} tem {them} menções nas respostas de IA; você tem {you}',
  },
  'rival.figure.cited': {
    one: '{competitor} é usado como fonte em {them} resposta; você, em {you}',
    other: '{competitor} é usado como fonte em {them} respostas; você, em {you}',
  },
  'rival.figure.rose': {
    one: '{competitor} passou de {before} para {now} menção',
    other: '{competitor} passou de {before} para {now} menções',
  },
  'rival.figure.surge':
    '{competitor} subiu a pontuação de visibilidade de {before} para {now} em uma semana',
  'rival.figure.crossed':
    '{competitor} tem pontuação de visibilidade de {them}, acima da sua ({you})',
  'rival.lead':
    'Nas respostas para {leadQ}{leadOn}, {competitor} é citado em média na posição {them}, e você na posição {you}',
  'rival.lead.absent':
    'Nas respostas para {leadQ}{leadOn}, {competitor} é citado em média na posição {them}, e você não é citado',
  'rival.sources': {
    one: '{sources} é a fonte mais usada nas respostas que citam {competitor} e não você',
    other: '{sources} são as fontes mais usadas nas respostas que citam {competitor} e não você',
  },
  'rival.cited':
    'A página {rivalPage} de {competitor} foi usada como fonte pela primeira vez nas respostas aos seus Prompts em {day}',
  'rival.changed': '{competitor} alterou {rivalPage} em {day}',
  'rival.changed.checks': '{competitor} alterou {rivalPage} em {day} e adicionou {checks}',

  'analyze_competitor_visibility.title.rival': 'Ver onde {competitor} é citado antes de você',
  'analyze_competitor_visibility.where': 'Concorrentes',
  'analyze_competitor_visibility.how.prompts':
    'Abrir os Prompts em que {competitor} é citado e você não',
  'analyze_competitor_visibility.doneWhen.rival':
    'Você consegue listar os Prompts em que {competitor} é citado e você não.',

  'analyze_competitor_content.title.rival': 'Ler as páginas que a IA cita para {competitor}',
  'analyze_competitor_content.title.rivalPageOnly':
    'Ler a página citada de {competitor}, {rivalPage}',
  'analyze_competitor_content.where': 'Concorrentes',
  'analyze_competitor_content.how.openRival': 'Abrir as páginas que a IA cita para {competitor}',

  'validate_competitive_gap.title.rival': 'Verificar de novo a diferença em relação a {competitor}',
  'validate_competitive_gap.where': 'Concorrentes',
  'validate_competitive_gap.how.wait':
    'Aguardar duas semanas depois que as alterações estiverem no ar',
  'validate_competitive_gap.how.compare':
    'Comparar com o momento em que a ação foi aberta: {figure}',
  'validate_competitive_gap.doneWhen.rival':
    'Você é citado pelo menos tantas vezes quanto {competitor}.',

  'prioritize_targets.rival.title': 'Começar por {leadQ}, onde {competitor} tem a maior vantagem',
  'prioritize_targets.rival.where': 'Concorrentes',
  'prioritize_targets.rival.how.others': {
    one: 'Depois, o outro Prompt em que ele está na frente',
    other: 'Depois, os outros {n} Prompts em que ele está na frente, começando pela maior vantagem',
  },
  'prioritize_targets.rival.doneWhen': 'Você tem a ordem em que trabalhar nos Prompts.',

  'analyze_competitor_citations.title': 'Ver quais fontes citam {competitor} e não você',
  'analyze_competitor_citations.where': 'Citações',
  'analyze_competitor_citations.how.open':
    'Abrir as respostas para {q}{on} que citam {competitor} e não você',
  'analyze_competitor_citations.how.openRival':
    'Abrir as respostas que citam {competitor} e não você',
  'analyze_competitor_citations.how.note':
    'Anotar de quem são as páginas usadas como fonte: uma publicação, um site de avaliações, um fórum ou o próprio {competitor}',
  'analyze_competitor_citations.doneWhen': 'Você sabe quais fontes citam {competitor} e não você.',

  'identify_citation_gaps.title.sources':
    'Descobrir o que se diz em {sources} sobre {competitor} e não sobre você',
  'identify_citation_gaps.title': 'Encontrar as fontes que citam {competitor} e nunca você',
  'identify_citation_gaps.where': 'Citações',
  'identify_citation_gaps.how.each': 'Em cada uma, encontrar as páginas que citam {competitor}',
  'identify_citation_gaps.how.missing':
    'Anotar o que elas dizem sobre {competitor} e não dizem sobre você',
  'identify_citation_gaps.doneWhen':
    'Você tem, para cada fonte, a página que cita {competitor} e o que ela diz.',

  'identify_target_sources.title':
    'Escolher as fontes a conquistar primeiro, começando por {source}',
  'identify_target_sources.how.first': {
    one: '{source} é usado como fonte em {n} das {read} respostas que citam {competitor} e não você',
    other:
      '{source} é usado como fonte em {n} das {read} respostas que citam {competitor} e não você',
  },
  'identify_target_sources.how.firstAny':
    '{source} é a fonte mais usada nas respostas que citam {competitor} e não você',
  'identify_target_sources.how.others': 'Depois, {others}',
  'identify_target_sources.how.kind':
    'Anotar que tipo de site é cada uma: uma publicação, um site de avaliações, um fórum ou uma obra de referência',
  'identify_target_sources.doneWhen': 'Você tem as fontes em que trabalhar, em ordem.',

  'strengthen_reference_asset.title.page':
    'Fazer de {page} a página que as fontes podem citar sobre {q}',
  'strengthen_reference_asset.title': 'Criar uma página que as fontes possam citar sobre {q}',
  'strengthen_reference_asset.how.sources':
    'Adicionar os fatos e comparações pelos quais {competitor} é citado em {sources}',
  'strengthen_reference_asset.how.facts':
    'Adicionar fatos, números e comparações que outros possam citar',
  'strengthen_reference_asset.how.public':
    'Mantê-la pública, atualizada e fácil de citar, e depois publicá-la',
  'strengthen_reference_asset.doneWhen.page':
    '{page} tem fatos que uma fonte pode citar sobre {q}.',
  'strengthen_reference_asset.doneWhen':
    'Uma das suas páginas tem fatos que uma fonte pode citar sobre {q}.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: '{site} é usado como fonte em {n} resposta de IA aos seus Prompts, e ela não cita você',
    other:
      '{site} é usado como fonte em {n} respostas de IA aos seus Prompts, e nenhuma delas cita você',
  },
  'source.figure.rival': {
    one: '{site} é usado como fonte em {n} resposta de IA aos seus Prompts: ela cita um concorrente, não você',
    other:
      '{site} é usado como fonte em {n} respostas de IA aos seus Prompts: nenhuma cita você, e {rivalOnly} citam um concorrente',
  },
  'source.figure.rare': {
    one: '{site} é usado como fonte em {n} resposta de IA aos seus Prompts, e você é citado em {withBrand}',
    other:
      '{site} é usado como fonte em {n} respostas de IA aos seus Prompts, e você é citado em {withBrand} delas',
  },
  'source.rival': {
    one: '{competitor} é citado em {n} das {read} respostas mais recentes que usam {site} como fonte',
    other:
      '{competitor} é citado em {n} das {read} respostas mais recentes que usam {site} como fonte',
  },
  'source.pages': {
    one: 'A página que a IA usa como fonte ali: {sitePages}',
    other: 'As páginas que a IA mais usa como fonte ali: {sitePages}',
  },

  'analyze_third_party_sources.title': 'Ver como as respostas de IA usam {site}',
  'analyze_third_party_sources.how.prompts':
    'Ler as respostas para {list} que usam este site como fonte',
  'analyze_third_party_sources.how.read':
    'Ler as respostas que usam este site como fonte, e o que elas tiram dele',
  'analyze_third_party_sources.how.others': {
    one: 'Depois, fazer o mesmo com o outro site',
    other: 'Depois, fazer o mesmo com os outros {n} sites',
  },
  'analyze_third_party_sources.doneWhen':
    'Você sabe quais páginas de {site} a IA usa como fonte, e o que elas dizem.',

  'identify_inclusion_path.title': 'Encontrar um caminho legítimo para entrar em {site}',
  'identify_inclusion_path.how.role.publication':
    'Procurar os canais do próprio site: uma página para colaboradores ou posts de convidados, uma chamada para comentários de especialistas ou um formulário de correção',
  'identify_inclusion_path.how.role.community':
    'Encontrar as discussões que as respostas usam como fonte, e onde uma marca pode responder em seu próprio nome',
  'identify_inclusion_path.how.role.social':
    'Encontrar as publicações e os criadores que a IA usa como fonte ali, e o que você poderia publicar sobre os mesmos temas',
  'identify_inclusion_path.how.role.review':
    'Verificar se você tem um perfil em {site}: reivindicá-lo ou criá-lo, e pedir avaliações aos clientes da forma que o site permite',
  'identify_inclusion_path.how.role.reference':
    'Ler como ele decide o que incluir: você não pode se adicionar, mas fontes independentes sobre você ajudam',
  'identify_inclusion_path.how.role.any':
    'Procurar como uma marca entra nele: um perfil, uma página de colaboradores ou uma página que compara opções',
  'identify_inclusion_path.how.rules':
    'Ler as regras do site sobre marcas e autopromoção antes de começar',
  'identify_inclusion_path.doneWhen':
    'Você sabe como uma marca como a sua entra em {site}, e quais são as regras.',

  'prepare_contribution.title': 'Preparar o que você adicionaria a {site}',
  'prepare_contribution.how.role.publication':
    'Rascunhar um comentário de especialista ou uma proposta de pauta, com fatos que só você tem',
  'prepare_contribution.how.role.community':
    'Rascunhar uma resposta útil para a discussão principal, dizendo quem você é',
  'prepare_contribution.how.role.social':
    'Rascunhar uma publicação que ajude primeiro e cite sua marca com clareza',
  'prepare_contribution.how.role.review':
    'Preparar seu perfil: o que você faz, para quem é, preços e capturas de tela',
  'prepare_contribution.how.role.reference':
    'Reunir os artigos e avaliações independentes que falam da sua marca',
  'prepare_contribution.how.role.any':
    'Rascunhar o que você adicionaria, útil para os leitores antes de falar de você',
  'prepare_contribution.how.prompt': 'Fazer com que responda a {q}',
  'prepare_contribution.how.page': 'Apoiá-lo com a sua página {page}',
  'prepare_contribution.doneWhen': 'Você tem um rascunho pronto para {site}.',

  'prepare_outreach.title': 'Preparar sua solicitação para {site}',
  'prepare_outreach.how.what': 'Dizer o que você adicionaria e como isso ajuda os leitores',
  'prepare_outreach.how.page': 'Indicar a página em que se encaixaria: {sitePage}',
  'prepare_outreach.how.channel':
    'Planejar o envio pela página de envio ou de contato do próprio site',
  'prepare_outreach.doneWhen': 'Sua solicitação para {site} está pronta para envio.',

  'execute_outreach.title': 'Enviar sua solicitação para {site}',
  'execute_outreach.how.channel': 'Enviá-la pela página de envio ou de contato do próprio site',
  'execute_outreach.how.note': 'Anotar a data e o que você enviou',
  'execute_outreach.doneWhen': 'Sua solicitação para {site} foi enviada.',

  'track_third_party_status.title': 'Acompanhar sua solicitação para {site}',
  'track_third_party_status.how.wait': 'Verificar de novo depois de duas semanas',
  'track_third_party_status.how.note':
    'Anotar se você foi incluído, recusado ou se pediram mais informações',
  'track_third_party_status.doneWhen': 'Você sabe em que pé está sua solicitação para {site}.',

  'validate_third_party_presence.title':
    'Verificar se as respostas que usam {site} como fonte agora citam você',
  'validate_third_party_presence.where': 'Citações',
  'validate_third_party_presence.how.wait': 'Aguardar duas semanas depois de entrar em {site}',
  'validate_third_party_presence.how.compare':
    'Comparar com o momento em que a ação foi aberta: {figure}',
  'validate_third_party_presence.doneWhen':
    'Pelo menos uma resposta de IA que usa {site} como fonte cita você.',

  'validate_third_party_citation.title':
    'Verificar se mais respostas que usam {site} como fonte citam você',
  'validate_third_party_citation.where': 'Citações',
  'validate_third_party_citation.how.wait':
    'Aguardar duas semanas depois das suas alterações em {site}',
  'validate_third_party_citation.how.compare':
    'Comparar com o momento em que a ação foi aberta: {figure}',
  'validate_third_party_citation.doneWhen':
    'Mais respostas de IA que usam {site} como fonte citam você.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Mais de {n} resposta de IA que usa {site} como fonte cita você.',
    other: 'Mais de {n} respostas de IA que usam {site} como fonte citam você.',
  },

  'identify_target_sources.site.title': 'Escolher o site por onde começar: {site}',
  'analyze_competitor_content.site.title': 'Ver o que {site} diz sobre {competitor}',
  'analyze_competitor_content.site.how.openPage':
    'Abrir {sitePage} e encontrar onde {competitor} é citado',
  'analyze_competitor_content.site.how.open':
    'Em {site}, encontrar as páginas que citam {competitor}',
  'analyze_competitor_content.site.how.list':
    'Listar o que dizem sobre {competitor}: fatos, comparações, preços, avaliações',
  'analyze_competitor_content.site.how.keep':
    'Ficar com os três pontos em que você poderia se igualar a ele ali',
  'analyze_competitor_content.site.doneWhen':
    'Você tem três pontos que {site} diz sobre {competitor} e não diz sobre você.',
  'identify_citation_gaps.site.title': 'Encontrar as páginas de {site} que deixam você de fora',
  'identify_citation_gaps.site.how.each':
    'Em cada uma, anotar quais marcas ela cita e o que diz sobre elas',
  'identify_citation_gaps.site.doneWhen':
    'Você sabe quais páginas de {site} a IA usa como fonte sem citar você, e quem elas citam no seu lugar.',
  'strengthen_reference_asset.how.site':
    'Adicionar fatos, números e comparações que {site} possa citar',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: '{query} teve {impressions} impressões e {clicks} clique no Google na última semana',
    other: '{query} teve {impressions} impressões e {clicks} cliques no Google na última semana',
  },
  'search.position': 'Seu resultado fica na posição {position}, em média',
  'search.ctr':
    '{ctr}% de quem pesquisa clica no seu resultado, enquanto nessa posição cerca de {expected}% costumam clicar',
  'search.decline': {
    one: 'Os cliques caíram de {before} para {now} em relação à semana anterior',
    other: 'Os cliques caíram de {before} para {now} em relação à semana anterior',
  },
  'search.prompt': 'A consulta corresponde ao seu Prompt {prompt}',
  'search.figure.fanout': {
    one: 'A IA pesquisou {query} ao responder a {n} dos seus Prompts, e essa resposta não cita você',
    other:
      'A IA pesquisou {query} ao responder a {n} dos seus Prompts, e nenhuma dessas respostas cita você',
  },
  'search.rival': {
    one: '{competitor} é citado em {n} das {read} respostas mais recentes em que a IA pesquisou {query}',
    other:
      '{competitor} é citado em {n} das {read} respostas mais recentes em que a IA pesquisou {query}',
  },
  'search.others': 'Depois, {queries}',
  'queries.more': { one: '{list} e mais {n}', other: '{list} e mais {n}' },
  'search.others.count': {
    one: 'Depois, a outra consulta',
    other: 'Depois, as outras {n} consultas',
  },

  'analyze_gsc_demand.title': 'Ver como as pessoas pesquisam {query} no Google',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'Você sabe com que frequência as pessoas pesquisam {query}, com que frequência clicam no seu resultado e qual Prompt monitora essa consulta.',

  'analyze_gsc_ctr.title': 'Descobrir por que poucas pessoas clicam no seu resultado para {query}',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Pesquisar {query} no Google e ler o título e a descrição do seu resultado',
  'analyze_gsc_ctr.how.compare':
    'Compará-los com os resultados acima do seu: o que eles prometem que o seu não promete?',
  'analyze_gsc_ctr.doneWhen': 'Você sabe o que mudar no título e na descrição para {query}.',

  'map_queries_to_prompts.title': 'Associar cada consulta ao Prompt que a monitora',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} corresponde ao seu Prompt {prompt}',
  'map_queries_to_prompts.how.none':
    '{query} ainda não tem um Prompt: adicionar um que faça essa pergunta',
  'map_queries_to_prompts.how.rest': {
    one: 'Verificar a outra consulta da mesma forma',
    other: 'Verificar as outras {n} consultas da mesma forma',
  },
  'map_queries_to_prompts.doneWhen':
    'Cada consulta tem um Prompt que a monitora nas respostas de IA.',

  'validate_gsc.title': 'Verificar os cliques do Google em {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Aguardar duas semanas depois que as alterações estiverem no ar',
  'validate_gsc.how.compare': 'Comparar com o momento em que a ação foi aberta: {figure}',
  'validate_gsc.doneWhen': 'Os cliques em {query} se mantêm ou aumentam.',
  'validate_gsc.doneWhen.back': {
    one: 'Os cliques em {query} voltaram a {clicksBefore} por semana.',
    other: 'Os cliques em {query} voltaram a {clicksBefore} por semana.',
  },
  'validate_gsc.doneWhen.ctr': 'Mais de {ctr}% de quem pesquisa {query} clica no seu resultado.',

  'analyze_fanout_gap.title': 'Ver o que a IA encontra quando pesquisa {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'A IA fez essa pesquisa ao responder a {list}',
  'analyze_fanout_gap.how.pages':
    'Abrir essas respostas e anotar as páginas que a pesquisa encontrou, e se alguma é sua',
  'analyze_fanout_gap.doneWhen':
    'Você sabe quais páginas a IA encontra para {query}, e se alguma é sua.',

  'prioritize_targets.search.title': 'Começar pela consulta {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'Você tem a ordem em que trabalhar nas consultas.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'A IA cita você em {now}% das respostas na localização {region}, contra {before}% na localização {best}',
  'place.platformGap':
    '{platform} cita você ou usa suas páginas como fonte em {now}% dos seus Prompts, contra {before}% em {best}',
  'place.platformFall':
    '{platform} citou você em {before}% das respostas na semana anterior e em {now}% nesta semana',
  'paid.figure':
    'Seu gasto no Google Ads com os termos de pesquisa deste Prompt subiu de {before} para {now} nos últimos 30 dias',
  'paid.clicks': {
    one: 'Esses anúncios tiveram {n} clique',
    other: 'Esses anúncios tiveram {n} cliques',
  },
  'paid.terms': 'Os termos de pesquisa: {terms}',
  'analyze_country_gap.title': 'Ver por que a IA cita você menos na localização {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Começar pelos Prompts que a IA responde na localização {region} sem citar você: {list}',
  'analyze_country_gap.how.compare':
    'Comparar as respostas a eles nas localizações {region} e {bestRegion}: anotar as fontes e marcas que cada uma cita',
  'analyze_country_gap.how.cited':
    'Anotar as fontes e marcas que as respostas na localização {region} citam',
  'analyze_country_gap.how.local':
    'Verificar se suas páginas falam com o público da localização {region}: preços locais, entrega, idiomas e exemplos',
  'analyze_country_gap.doneWhen':
    'Você sabe o que as respostas na localização {region} citam e suas páginas não cobrem.',
  'validate_country_visibility.title': 'Verificar se a IA cita você mais na localização {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait':
    'Aguardar duas semanas depois que as alterações estiverem no ar',
  'validate_country_visibility.how.compare':
    'Comparar com o momento em que a ação foi aberta: {figure}',
  'validate_country_visibility.doneWhen':
    'As respostas de IA na localização {region} citam você com mais frequência do que quando a ação foi aberta.',
  'validate_country_visibility.doneWhen.more':
    'Mais de {rateNow}% das respostas de IA na localização {region} citam você.',
  'validate_platform_visibility.how.compare':
    'Comparar com o momento em que a ação foi aberta: {figure}',
  'review_paid_overlap.title': 'Revisar seu gasto no Google Ads com {paidPrompt}',
  'review_paid_overlap.where': 'Anúncios',
  'review_paid_overlap.how.check':
    'As respostas de IA já citam você entre os primeiros para este Prompt: verificar se os anúncios trazem vendas que essas respostas não trazem',
  'review_paid_overlap.how.decide':
    'Reduzir os lances ou pausar os termos por duas semanas e acompanhar suas vendas',
  'review_paid_overlap.doneWhen':
    'Você decidiu manter, reduzir ou pausar o gasto com {paidPrompt}.',
  'check_product_prices.title': 'Confira o preço de {products}',
  'check_product_prices.where': 'Sua loja e seu feed de produtos',
  'check_product_prices.how.product': '{product}: a IA mostra {shown}, seu catálogo diz {price}',
  'check_product_prices.how.page':
    'Abra a página do produto e confira se o preço exibido e o dos dados estruturados são os do seu catálogo',
  'check_product_prices.how.feed':
    'Confira o mesmo preço no feed de produtos ou na conta de lojista e peça nova leitura se estiver antigo',
  'check_product_prices.doneWhen':
    'A página do produto, os dados estruturados e o seu feed dão o mesmo preço para {products}.',
  'link_in_stock_products.title': 'Ligue {products} a produtos em estoque',
  'link_in_stock_products.where': 'As páginas dos produtos esgotados',
  'link_in_stock_products.how.product':
    '{product} (respostas de IA em 7 dias: {n}): adicione um link para um produto parecido em estoque',
  'link_in_stock_products.how.link':
    '{product} (respostas de IA em 7 dias: {n}): adicione links para {links}',
  'link_in_stock_products.how.back':
    'Se um produto vai voltar, diga quando na página dele e atualize o feed assim que estiver em estoque',
  'link_in_stock_products.doneWhen':
    'A página de {products} leva a um produto em estoque, ou o produto voltou ao estoque.',
};
