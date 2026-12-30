/**
 * Concrete tasks' words in Korean (en.js has the keys). A filled-in value is
 * never followed by a particle that depends on its last sound (을/를, 이/가):
 * a noun after it ("브랜드가", "페이지를") or 에/의 carries the grammar.
 */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' 및 ',
  'subject.more': { other: '{q} 외 관련 Prompt {n}개' },
  'engines.any': 'AI',
  on: ' ({platforms})',
  answers: '{q}에 대한 AI 답변{on}',

  'analyze_competitor_visibility.title':
    '{subject}에서 {competitor} 브랜드가 우리보다 먼저 언급되는 답변 확인하기',
  'analyze_competitor_visibility.how.open': '{q}에 대한 AI 답변{on}을 여세요',
  'analyze_competitor_visibility.how.mark':
    '{competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변에 표시하세요',
  'analyze_competitor_visibility.how.pages':
    '{competitor} 브랜드와 함께 인용된 페이지를 기록하세요',
  'analyze_competitor_visibility.doneWhen':
    '{q}에 대한 답변 중 {competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변을 나열할 수 있습니다.',

  'analyze_ai_responses.title': '{subject}에 대한 {engines} 답변 읽기',
  'analyze_ai_responses.how.open': '{q}에 대한 각 답변{on}을 여세요',
  'analyze_ai_responses.how.brands': '각 답변이 언급하는 브랜드를 순서대로 기록하세요',
  'analyze_ai_responses.how.pages': '각 답변이 인용하는 페이지를 기록하세요',
  'analyze_ai_responses.doneWhen':
    '{q}에 대한 각 답변이 누구를 언급하고 어떤 페이지를 인용하는지 알고 있습니다.',

  'analyze_competitor_content.title.rivalPage':
    '{q}에 대해 인용된 {competitor} 브랜드의 페이지({rivalPage})와 우리 페이지 비교하기',
  'analyze_competitor_content.title':
    '{q}에 대해 {competitor} 브랜드가 게시한 내용과 우리 페이지 비교하기',
  'analyze_competitor_content.how.openRivalPage': '{url} 페이지를 여세요',
  'analyze_competitor_content.how.openCited':
    '{q}에 대해 AI가 인용한 {competitor} 브랜드의 페이지를 여세요',
  'analyze_competitor_content.how.list':
    '그 페이지는 답하지만 우리 페이지는 답하지 않는 내용을 나열하세요: 사실, 비교, 가격, FAQ',
  'analyze_competitor_content.how.keep': '우리 페이지에 추가할 가치가 있는 세 가지를 남기세요',
  'analyze_competitor_content.doneWhen':
    '{competitor} 브랜드는 다루지만 우리 페이지는 다루지 않는 세 가지가 정리되어 있습니다.',

  'analyze_citations.title': '{subject}에 대해 AI가 인용하는 페이지 나열하기{cited}',
  'analyze_citations.how.open': '{subject}에 대한 답변의 인용을 여세요',
  'analyze_citations.how.whose':
    '인용된 페이지가 우리 것인지, 경쟁사 것인지, 제3자 것인지 기록하세요',
  'analyze_citations.how.top': '가장 많이 인용된 페이지가 다루는 내용을 기록하세요',
  'analyze_citations.doneWhen':
    '어떤 페이지가 인용되는지, 누구의 페이지인지, 우리 페이지가 포함되는지 알고 있습니다.',

  'identify_content_gaps.title.page': '{subject}에 답하기 위해 {page} 페이지에 부족한 점 찾기',
  'identify_content_gaps.title': '{subject}에 답하기 위해 사이트에 부족한 점 찾기',
  'identify_content_gaps.how.ask': '구매자처럼 {q}에 대해 질문하고 그 안에 담긴 질문을 기록하세요',
  'identify_content_gaps.how.check.page': '그중 {page} 페이지가 답하는 질문을 확인하세요',
  'identify_content_gaps.how.check': '그중 우리 페이지가 답하는 질문을 확인하세요',
  'identify_content_gaps.how.list': '사이트의 어떤 페이지도 아직 답하지 않는 질문을 나열하세요',
  'identify_content_gaps.doneWhen':
    '{q}에 담긴 질문 중 사이트가 답하지 않는 질문의 짧은 목록이 있습니다.',
  // A page action with no prompt mapped to its pages (AC queue 1b); en.js describes the values.
  'identify_content_gaps.pages.title': '{pages} 페이지가 답하지 않는 질문 찾기',
  'identify_content_gaps.pages.how.checks':
    '{first} 페이지의 사이트 감사 결과에서 다음 검사가 찾은 내용을 읽으세요: {checks}',
  'identify_content_gaps.pages.how.audit':
    '{first} 페이지의 사이트 감사 결과에서 콘텐츠 검사가 찾은 내용을 읽으세요',
  'identify_content_gaps.pages.how.list':
    '각 페이지가 답해야 하지만 답하지 않는 질문을 나열한 다음, 다른 페이지도 같은 방식으로 처리하세요',
  'identify_content_gaps.pages.doneWhen': '{pages} 페이지 각각에서 답해야 할 질문을 알고 있습니다.',

  'optimize_content.pageOnly.title': 'AI가 인용할 수 있도록 {page} 페이지 업데이트하기',
  'optimize_content.pageOnly.how.open': '{url} 페이지를 여세요',
  'optimize_content.pageOnly.how.answer':
    '페이지의 핵심 질문에 대한 두 문장짜리 직접적인 답변을 맨 위에 넣으세요',
  'optimize_content.pageOnly.how.faq': '구매자가 자주 묻는 질문으로 짧은 FAQ를 추가하세요',
  'optimize_content.pageOnly.how.publish': '변경 사항을 게시하세요',
  'optimize_content.pageOnly.doneWhen':
    '{page} 페이지가 직접적인 답변으로 시작하고 FAQ가 게시되어 있습니다.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'AI가 인용할 수 있도록 {pages} 페이지 업데이트하기',
  'optimize_content.pages.how.first':
    '{first} 페이지를 열고 첫 두 문장에서 페이지가 다루는 질문에 답하세요',
  'optimize_content.pages.how.others': '다른 페이지에도 같은 작업을 한 뒤 변경 사항을 게시하세요',
  'optimize_content.pages.doneWhen':
    '{pages} 페이지가 각각 직접적인 답변으로 시작하고 FAQ가 있습니다.',
  'optimize_content.title.page': '{subject}에 답하도록 {page} 페이지 업데이트하기',
  'optimize_content.title': '{subject}에 답해야 할 페이지 업데이트하기',
  'optimize_content.how.answer': '페이지 첫 단락에 {q}에 대한 직접적인 답변을 추가하세요',
  'optimize_content.how.faq':
    '인용된 페이지에는 있고 우리 페이지에는 없는 사실을 짧은 FAQ로 추가하세요',
  'optimize_content.how.compare': '{competitor} 브랜드와 비교한 차이를 분명히 밝히세요',
  'optimize_content.how.publish': '변경 사항을 게시하세요',
  'optimize_content.doneWhen.page':
    '{page} 페이지가 첫 단락에서 {q}에 답하고 있으며 변경 사항이 게시되어 있습니다.',
  'optimize_content.doneWhen':
    '페이지가 첫 단락에서 {q}에 답하고 있으며 변경 사항이 게시되어 있습니다.',

  'refresh_content.title.subject': '{subject}에 맞춰 {page} 페이지 새로 고치기',
  'refresh_content.title': '{page} 페이지 새로 고치기',
  'refresh_content.how.open': '{url} 페이지를 여세요',
  'refresh_content.how.facts': '오래된 사실, 가격, 날짜를 업데이트하세요',
  'refresh_content.how.answer': '{q}에 대한 직접적인 답변을 추가하세요',
  'refresh_content.how.changes': '작성 이후 바뀐 내용을 추가하세요',
  'refresh_content.how.publish': '새 “업데이트” 날짜와 함께 게시하세요',
  'refresh_content.doneWhen':
    '{page} 페이지에 올해의 사실과 새 “업데이트” 날짜가 표시되어 있습니다.',

  'create_content_brief.title.work': '{work} 브리프 작성하기',
  'create_content_brief.title': '{subject}에 답하는 새 페이지의 브리프 작성하기',
  'create_content_brief.how.prompt': '먼저 이 페이지가 답할 Prompt를 적으세요: {q}',
  'create_content_brief.how.questions':
    'AI 답변과 답변이 인용한 페이지를 바탕으로 답해야 할 질문을 나열하세요',
  'create_content_brief.how.competitor':
    '더 잘 다루기 위해 {competitor} 브랜드의 페이지가 다루는 내용을 기록하세요',
  'create_content_brief.how.beat': '앞서야 할 페이지를 기록하세요',
  'create_content_brief.doneWhen':
    '브리프에 Prompt, 답할 질문, 앞서야 할 페이지가 명시되어 있습니다.',

  'create_content_draft.title.work': '{work} 초안 작성하기',
  'create_content_draft.title': '{subject}에 답하는 새 페이지의 초안 작성하기',
  'create_content_draft.how.brief': '브리프를 바탕으로 작성하세요',
  'create_content_draft.how.answer': '첫 단락에서 {q}에 답하세요',
  'create_content_draft.how.faq': '관련 질문에 대한 짧은 FAQ를 추가하세요',
  'create_content_draft.doneWhen':
    '초안이 첫 단락에서 {q}에 답하고 있으며 게시할 준비가 되어 있습니다.',

  'strengthen_entity_content.title': '{subject}에 대해 제공하는 것을 페이지에 분명히 밝히기',
  'strengthen_entity_content.where': '회사 소개 및 제품 페이지',
  'strengthen_entity_content.how.check':
    '회사 소개 및 제품 페이지가 {q}에 대해 제공하는 것을 어떻게 설명하는지 확인하세요',
  'strengthen_entity_content.how.same':
    '모든 페이지에서 같은 브랜드 이름, 카테고리, 주장을 사용하세요',
  'strengthen_entity_content.how.facts':
    'AI 답변이 다른 브랜드에 대해서는 반복하지만 우리에 대해서는 빠뜨리는 사실을 추가하세요',
  'strengthen_entity_content.doneWhen':
    '회사 소개 및 제품 페이지가 {q}에 대해 제공하는 것을 같은 표현으로 밝히고 있습니다.',

  'add_internal_links.title': '관련 페이지에서 {page} 페이지로 링크하기',
  'add_internal_links.how.find.subject': '{subject}에 관한 우리 페이지 두세 개를 찾으세요',
  'add_internal_links.how.find': '같은 주제를 다루는 우리 페이지 두세 개를 찾으세요',
  'add_internal_links.how.link':
    '각 페이지에 {page} 페이지가 무엇에 답하는지 알려 주는 문구로 링크를 추가하세요',
  'add_internal_links.doneWhen': '관련 페이지 두 개 이상이 {page} 페이지로 링크하고 있습니다.',
  // Related pages by path, and several pages at once (AC queue 1b); en.js describes the values.
  'add_internal_links.how.from': '같은 주제를 다루는 우리 페이지부터 시작하세요: {from}',
  'add_internal_links.pages.title': '관련 페이지에서 {pages} 페이지로 링크하기',
  'add_internal_links.pages.how.find':
    '{first} 페이지와 같은 주제를 다루는 우리 페이지 두세 개를 찾으세요',
  'add_internal_links.pages.how.each': '나머지 페이지도 각각 같은 방식으로 처리하세요',
  'add_internal_links.pages.doneWhen':
    '{pages} 페이지 각각으로 관련 페이지 두 개 이상이 링크하고 있습니다.',

  'publish_content.title.page': '{page} 페이지의 업데이트 게시하기',
  'publish_content.title.work': '{work} 게시하기',
  'publish_content.title': '{subject}에 답하는 페이지 게시하기',
  'publish_content.how.publish': '변경 사항을 게시하세요',
  'publish_content.how.check': '게시된 페이지를 열고 새 텍스트가 있는지 확인하세요',
  'publish_content.doneWhen.page': '{page} 페이지에 새 텍스트가 게시되어 있습니다.',
  'publish_content.doneWhen': '새 페이지가 게시되어 있습니다.',

  'validate_ai_visibility.title': '{subject}에 대한 {engines} 답변에서 우리 브랜드 언급 확인하기',
  'validate_ai_visibility.how.open': '다음 실행 후 {q}에 대한 답변을 여세요',
  'validate_ai_visibility.how.note': '현재 어떤 플랫폼에서 우리 브랜드가 언급되는지 기록하세요',
  'validate_ai_visibility.doneWhen':
    '{q}에 대한 답변 중 우리 브랜드를 언급하는 답변이 액션을 시작했을 때보다 많습니다.',

  'validate_competitive_gap.title': '{subject}에서 {competitor} 브랜드와의 격차 확인하기',
  'validate_competitive_gap.how.open': '다음 실행 후 {q}에 대한 답변을 여세요',
  'validate_competitive_gap.how.count':
    '{competitor} 브랜드를 언급하는 답변과 우리 브랜드를 언급하는 답변을 세어 보세요',
  'validate_competitive_gap.doneWhen':
    '{q}에 대한 답변에서 우리 브랜드가 {competitor} 브랜드만큼 언급됩니다.',

  'validate_platform_visibility.title.subject':
    '{subject}에 대한 {platform} 답변에서 우리 브랜드 언급 확인하기',
  'validate_platform_visibility.title':
    '{platform} 답변에서 우리 브랜드가 다시 언급되는지 확인하기',
  'validate_platform_visibility.where.subject': '{q}에 대한 {platform} 답변',
  'validate_platform_visibility.how.open': '다음 실행 후 {platform} 답변을 여세요',
  'validate_platform_visibility.how.note': '우리 브랜드가 언급되는지 기록하세요',
  'validate_platform_visibility.doneWhen.subject':
    '{q}에 대한 {platform} 답변이 하락 전만큼 자주 우리 브랜드를 언급합니다.',
  'validate_platform_visibility.doneWhen':
    '{platform} 답변이 하락 전만큼 자주 우리 브랜드를 언급합니다.',

  'validate_citations.title': '{subject}에 대해 AI가 {page} 페이지를 인용하는지 확인하기',
  'validate_citations.how.open': '다음 실행 후 {subject}에 대한 답변의 인용을 여세요',
  'validate_citations.how.look': '{page} 페이지를 찾아보세요',
  'validate_citations.doneWhen': '{q}에 대한 답변 중 하나 이상이 {page} 페이지를 인용합니다.',

  'validate_mentions.title': '{subject}에 대한 답변에서 우리 브랜드가 다시 언급되는지 확인하기',
  'validate_mentions.how.open': '다음 실행 후 {q}에 대한 답변을 여세요',
  'validate_mentions.how.note': '우리 브랜드가 언급되는지 기록하세요',
  'validate_mentions.doneWhen': '{q}에 대한 답변이 다시 우리 브랜드를 언급합니다.',

  'measure_action_outcome.title': '{subject}에 대한 결과 측정하기',
  'measure_action_outcome.how.wait': '변경 후 2주 동안의 실행을 기다리세요',
  'measure_action_outcome.how.compare': '이 Prompt에서의 가시성을 액션을 시작했을 때와 비교하세요',
  'measure_action_outcome.doneWhen': '이 Prompt에서의 가시성이 액션을 시작했을 때보다 높습니다.',

  'analyze_prompt_gap.title': '{subject}에 대한 답변에서 우리 브랜드가 빠진 이유 확인하기',
  'analyze_prompt_gap.how.open': '{q}에 대한 답변{on}을 여세요',
  'analyze_prompt_gap.how.note': '우리 대신 언급된 브랜드와 페이지를 기록하세요',
  'analyze_prompt_gap.doneWhen':
    '{q}에 대한 답변이 우리 대신 누구를 언급하고 어떤 페이지를 인용하는지 알고 있습니다.',

  'map_prompts_to_content.title': '{subject}에 답할 페이지 고르기',
  'map_prompts_to_content.how.search': '사이트에서 {q}에 관한 페이지를 찾으세요',
  'map_prompts_to_content.how.pick':
    '질문에 가장 가까운 페이지를 고르거나, 맞는 페이지가 없다고 기록하세요',
  'map_prompts_to_content.doneWhen':
    '{q}에 답할 페이지가 하나 정해졌거나, 새 페이지가 필요하다는 것이 확인되었습니다.',

  'analyze_visibility_change.title': '{subject}에 대한 답변에서 달라진 점 확인하기',
  'analyze_visibility_change.how.compare': '{q}에 대한 이번 주 답변을 지난주 답변과 비교하세요',
  'analyze_visibility_change.how.note':
    '새로 추가되거나 빠진 대상과 지금 인용되는 페이지를 기록하세요',
  'analyze_visibility_change.doneWhen':
    '{q}에 대한 답변에서 무엇이 왜 달라졌는지 설명할 수 있습니다.',

  'analyze_mention_context.title':
    '{subject}에 대한 답변 중 더 이상 우리를 언급하지 않는 답변 읽기',
  'analyze_mention_context.how.open': '{q}에 대한 답변{on}을 여세요',
  'analyze_mention_context.how.note': '우리 대신 언급된 대상과 인용된 페이지를 기록하세요',
  'analyze_mention_context.doneWhen':
    '{q}에 대한 답변이 우리 대신 누구를 언급하는지 알고 있습니다.',

  'analyze_platform_gap.title.subject':
    '{subject}에 대한 {platform} 답변에서 더 이상 우리가 언급되지 않는 이유 확인하기',
  'analyze_platform_gap.title': '{platform} 답변에서 우리가 언급되지 않게 된 곳 확인하기',
  'analyze_platform_gap.where.subject': '{q}에 대한 {platform} 답변',
  'analyze_platform_gap.how.open.subject': '{q}에 대한 {platform} 답변을 여세요',
  'analyze_platform_gap.how.open': '{platform} 답변을 여세요',
  'analyze_platform_gap.how.compare': '아직 우리를 언급하는 다른 플랫폼의 답변과 비교하세요',
  'analyze_platform_gap.how.pages': '각 플랫폼이 인용하는 페이지를 기록하세요',
  'analyze_platform_gap.doneWhen':
    '{platform} 답변이 우리 페이지 대신 어떤 페이지를 인용하는지 알고 있습니다.',

  'identify_target_pages.title.page':
    '{subject}에서 앞서고 있는 페이지가 {page} 페이지인지 확인하기',
  'identify_target_pages.title': '{subject}에서 앞서고 있는 우리 페이지 찾기',
  'identify_target_pages.how.open': '{subject}에 대한 답변의 인용을 여세요',
  'identify_target_pages.how.find':
    '우리 페이지 중 인용되었거나 인용에 가장 가까운 페이지를 찾으세요',
  'identify_target_pages.doneWhen': '{q}에 대해 집중적으로 키울 페이지 하나가 정해져 있습니다.',

  'analyze_winning_pages.title': '{subject}에 대해 AI가 인용하는 페이지의 공통점 확인하기',
  'analyze_winning_pages.how.open': '{subject}에 대한 답변에서 인용된 페이지를 여세요',
  'analyze_winning_pages.how.note': '공통점을 기록하세요: 직접적인 답변, 목록, 표, 날짜',
  'analyze_winning_pages.doneWhen': '인용된 페이지의 공통점 두세 가지가 정리되어 있습니다.',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2); en.js describes the values.
  'prompts.more': { other: '{list} 외 {n}개' },
  'path.guides': 'guides',
  'path.compare': 'compare',
  'path.glossary': 'glossary',
  'path.help': 'help',
  'path.resources': 'resources',
  'newPage.where': '새 페이지 · 추천 주소 {path}',
  'newPage.why': '아직 이 Prompt에 답하는 우리 페이지가 없습니다.',
  'newPage.why.closest':
    '아직 이 Prompt에 답하는 우리 페이지가 없습니다. 가장 가까운 페이지는 {closest} 페이지이니 먼저 확인하세요.',
  'newPage.why.folder': '사이트에서는 이런 페이지를 {folder} 폴더 아래에 둡니다.',

  'analyze_topic_gap.title': '{topic}에서 우리 브랜드가 빠진 Prompt 확인하기',
  'analyze_topic_gap.where': '이 액션의 “영향을 받는 항목” 탭, {topic} 아래',
  'analyze_topic_gap.how.open': '각 Prompt에서 우리 브랜드가 플랫폼별로 노출된 일수를 확인하세요',
  'analyze_topic_gap.how.cited': '우리 대신 인용된 사이트를 기록하세요',
  'analyze_topic_gap.how.mark': '우리 브랜드가 한 번도 노출되지 않은 Prompt에 표시하세요',
  'analyze_topic_gap.doneWhen':
    '{topic}에서 우리 브랜드가 빠진 Prompt와 대신 인용되는 곳을 알고 있습니다.',

  'cluster_prompts.title': '묻는 질문에 따라 {subject} 묶기',
  'cluster_prompts.how.group': '하나의 답변으로 다룰 수 있는 Prompt를 함께 묶으세요: {list}',
  'cluster_prompts.how.heading': '각 그룹에 페이지의 소제목을 하나씩 붙이세요',
  'cluster_prompts.doneWhen': { other: 'Prompt {n}개가 각각 하나의 소제목 아래에 있습니다.' },

  'identify_new_content_need.title': '{subject}에 답하는 우리 페이지가 없는지 확인하기',
  'identify_new_content_need.how.closest':
    '가장 가까운 우리 페이지인 {closestUrl} 페이지를 열고 {q}에 답하는지 확인하세요',
  'identify_new_content_need.how.search': '사이트에서 {q}에 답하는 페이지를 찾으세요',
  'identify_new_content_need.how.instead':
    '그런 페이지가 있다면 새 페이지를 쓰는 대신 그 페이지를 업데이트하세요',
  'identify_new_content_need.doneWhen.path':
    '{path} 주소의 새 페이지가 확정되었거나, 대신 기존 페이지가 선택되었습니다.',
  'identify_new_content_need.doneWhen':
    '새 페이지가 확정되었거나, 대신 기존 페이지가 선택되었습니다.',

  'create_content_brief.title.newPage': '{subject}에 답할 새 {path} 페이지의 브리프 작성하기',
  'create_content_brief.how.headings': '각 Prompt를 소제목으로 만드세요: {list}',
  'create_content_brief.how.structure.comparison':
    '이 Prompt들이 묻는 선택지를 비교하는 표를 구성하세요',
  'create_content_brief.how.structure.best_of':
    '순위 목록을 구성하고, 항목마다 고른 이유를 한 줄씩 붙이세요',
  'create_content_brief.how.structure.guide': '단계를 순서대로, 단계마다 소제목 하나씩 구성하세요',
  'create_content_brief.how.structure.definition':
    '두 문장짜리 정의로 시작한 뒤 세부 내용을 이어 가세요',
  'create_content_brief.how.structure.buying_guide':
    '고르는 방법을 기준별로 구성하고, 기준마다 맞는 제품을 넣으세요',

  'create_content_draft.how.answerEach':
    '각 소제목 아래 처음 40~60단어 안에서 해당 Prompt에 답하세요',
  'create_content_draft.how.proof.ecommerce':
    '각 Prompt에 맞는 제품을 가격, 결정적인 특징과 함께 보여 주세요',
  'create_content_draft.how.proof.b2b':
    '각 답변이 누구를 위한 것인지, 비용이 얼마인지 밝히고 고객 사례 하나를 넣으세요',
  'create_content_draft.how.proof.b2c': '비용, 이용 가능한 지역, 예약 또는 가입 방법을 밝히세요',
  'create_content_draft.how.proof.app': '앱의 각 단계를 스크린샷과 함께 보여 주세요',
  'create_content_draft.how.proof.none': '각 답변을 사실, 수치 또는 사례로 뒷받침하세요',
  'create_content_draft.doneWhen.newPage':
    '{path} 초안이 {list}에 각각 별도의 소제목 아래에서 답하고 있습니다.',
  'create_content_draft.doneWhen.list':
    '초안이 {list}에 각각 별도의 소제목 아래에서 답하고 있으며 게시할 준비가 되어 있습니다.',

  'add_internal_links.newPage.title': '{closest} 페이지에서 새 {path} 페이지로 링크하기',
  'add_internal_links.newPage.how.open': '{closestUrl} 페이지를 여세요',
  'add_internal_links.newPage.how.link':
    '{topic}에 해당하는 문구에 {path} 페이지로 가는 링크를 추가하세요',
  'add_internal_links.newPage.doneWhen': '{closest} 페이지가 {path} 페이지로 링크하고 있습니다.',

  'publish_content.title.newPage': '{path} 페이지 게시하기',
  'publish_content.how.track': { other: '이 페이지의 Prompt {n}개를 계속 추적하세요' },
  'publish_content.doneWhen.newPage': '{path} 페이지가 게시되어 {list}에 답하고 있습니다.',

  'optimize_content.how.answerEach': '{list}에 각각 별도의 소제목을 두고, 그 첫 문장에서 답하세요',

  'validate_topic_sov.title': '변경 후 {topic}의 Prompt 다시 확인하기',
  'validate_topic_sov.where': '이 액션의 “영향을 받는 항목” 탭, {topic} 아래',
  'validate_topic_sov.how.wait': '페이지 게시 후 2주 동안의 실행을 기다리세요',
  'validate_topic_sov.how.compare':
    '각 Prompt에서 우리 브랜드가 플랫폼별로 노출된 일수를 오늘과 비교하세요',
  'validate_topic_sov.doneWhen':
    '{topic}의 Prompt에서 우리 브랜드가 액션을 시작했을 때보다 더 자주 노출됩니다.',

  // The technical and Site Audit tasks (AC queue 1); en.js describes the values.
  'pages.more': { other: '{list} 외 {n}개 페이지' },
  'identify_target_pages.pages.title': '작업할 페이지 확정하기: {pages}',
  'identify_target_pages.pages.how.open': '{pages} 페이지를 여세요',
  'identify_target_pages.pages.how.age': {
    other: '가장 오래된 페이지의 마지막 업데이트는 {n}일 전입니다',
  },
  'identify_target_pages.pages.how.drop': '더 이상 없거나 중요하지 않은 페이지는 제외하세요',
  'identify_target_pages.pages.doneWhen': '변경할 페이지 목록이 정리되어 있습니다.',

  'analyze_site_audit.title': '{pages} 페이지의 사이트 감사 결과 열기',
  'analyze_site_audit.where': '사이트 감사, 페이지별',
  'analyze_site_audit.how.open':
    '{first} 페이지의 최신 감사를 연 다음, 나머지 페이지의 감사도 각각 여세요',
  'analyze_site_audit.how.checks': '다음 검사가 각각 어디에서 실패하는지 기록하세요: {checks}',
  'analyze_site_audit.how.list': '실패한 각 검사와 해당 검사가 실패한 페이지를 기록하세요',
  'analyze_site_audit.doneWhen': '{pages} 페이지 각각에서 무엇이 실패하는지 알고 있습니다.',

  'prioritize_targets.pages.title': '{pages} 페이지를 중요한 순서대로 정렬하기',
  'prioritize_targets.pages.how.visits': 'AI 답변이 인용하거나 방문을 보내는 페이지부터 시작하세요',
  'prioritize_targets.pages.how.checks': '그다음 실패한 검사가 가장 많은 페이지를 다루세요',
  'prioritize_targets.pages.doneWhen': '{pages} 페이지를 작업할 순서가 정해져 있습니다.',

  'fix_technical_issue.title': '{pages} 페이지에서 실패한 검사 수정하기',
  'fix_technical_issue.how.checks': '{first} 페이지부터 시작해 다음 항목을 수정하세요: {checks}',
  'fix_technical_issue.how.each':
    '{first} 페이지부터 시작해 각 페이지의 감사를 열고 실패한 항목을 수정하세요',
  'fix_technical_issue.how.live': '변경 사항을 게시하세요',
  'fix_technical_issue.doneWhen': '{pages} 페이지에 수정 사항이 게시되어 있습니다.',

  'fix_crawler_access.title.bots': '{bots} 봇이 {pages} 페이지를 크롤링할 수 있게 하기',
  'fix_crawler_access.title': 'AI 크롤러가 {pages} 페이지에 접근할 수 있게 하기',
  'fix_crawler_access.how.robots': '{robots} 파일에서 {bots} 봇에 대한 Disallow 규칙을 삭제하세요',
  'fix_crawler_access.how.robotsAny': '{robots} 파일에 AI 크롤러를 막는 규칙이 있는지 확인하세요',
  'fix_crawler_access.how.firewall':
    '방화벽 또는 CDN 담당자에게 {firewall} 봇을 허용해 달라고 요청하세요',
  'fix_crawler_access.how.check':
    '로그인하지 않은 상태로 {first} 페이지를 열어 로드되는지 확인하세요',
  'fix_crawler_access.doneWhen.bots': '{bots} 봇이 {pages} 페이지를 크롤링할 수 있습니다.',
  'fix_crawler_access.doneWhen': 'AI 크롤러가 {pages} 페이지에 접근할 수 있습니다.',

  'fix_structured_data.title': '{pages} 페이지의 구조화된 데이터 수정하기',
  'fix_structured_data.how.types': '페이지에 있는 {types} 마크업은 유지하고 유효하게 만드세요',
  'fix_structured_data.how.add':
    '각 페이지가 무엇인지 알려 주는 JSON-LD를 추가하세요(예: Organization, Product, Article, FAQPage)',
  'fix_structured_data.how.checks': '사이트 감사에서 지적한 항목을 수정하세요: {checks}',
  'fix_structured_data.how.test': 'Google의 Rich Results Test로 {first} 페이지를 테스트하세요',
  'fix_structured_data.doneWhen': '{pages} 페이지 모두에 유효한 구조화된 데이터가 있습니다.',

  'fix_canonical.title': '{pages} 페이지의 canonical 태그 수정하기',
  'fix_canonical.how.missing':
    '{first} 페이지에 {firstUrl} 주소를 가리키는 canonical 태그를 추가하세요',
  'fix_canonical.how.invalid':
    '{first} 페이지의 canonical 태그 형식이 잘못되었으니 {firstUrl} 주소를 가리키도록 고치세요',
  'fix_canonical.how.other_host':
    '{first} 페이지의 canonical 태그가 다른 사이트의 {canonical} 주소를 가리키고 있으니 {firstUrl} 주소를 가리키도록 고치세요',
  'fix_canonical.how.redirect.to':
    '{first} 페이지의 canonical 태그가 리디렉션을 가리키고 있으니 리디렉션이 끝나는 {to} 주소를 가리키도록 고치세요',
  'fix_canonical.how.redirect':
    '{first} 페이지의 canonical 태그가 리디렉션을 가리키고 있으니 리디렉션이 끝나는 페이지를 가리키도록 고치세요',
  'fix_canonical.how.noindex':
    '{first} 페이지의 canonical 태그가 noindex 페이지인 {canonical} 주소를 가리키고 있으니 {firstUrl} 주소를 가리키도록 고치세요',
  'fix_canonical.how.not_found':
    '{first} 페이지의 canonical 태그가 존재하지 않는 {canonical} 주소를 가리키고 있으니 {firstUrl} 주소를 가리키도록 고치세요',
  'fix_canonical.how.error_status':
    '{first} 페이지의 canonical 태그가 오류를 반환하는 {canonical} 주소를 가리키고 있으니 {firstUrl} 주소를 가리키도록 고치세요',
  'fix_canonical.how.point':
    '{first} 페이지의 canonical 태그가 {firstUrl} 주소를 가리키도록 하세요',
  'fix_canonical.how.others': '다른 페이지의 canonical 태그도 같은 방식으로 확인하세요',
  'fix_canonical.doneWhen':
    '{pages} 페이지가 각각 자기 자신 또는 자신이 속한 게시된 페이지를 canonical로 지정하고 있습니다.',

  'fix_broken_target.title': '로드되지 않는 인용 페이지 수정하기: {pages}',
  'fix_broken_target.how.status':
    '{first} 페이지를 방문한 AI 방문자는 {status} 상태 코드를 받습니다',
  'fix_broken_target.how.redirect':
    '{first} 페이지를 가장 가까운 정상 페이지인 {redirect} 주소로 리디렉션하세요',
  'fix_broken_target.how.restore':
    '{first} 페이지를 복구하거나 가장 가까운 정상 페이지로 리디렉션하세요',
  'fix_broken_target.how.others': '다른 페이지도 같은 방식으로 처리하세요',
  'fix_broken_target.doneWhen': '{pages} 페이지가 각각 로드되거나 정상 페이지로 리디렉션됩니다.',

  'analyze_entity_signals.title': '{pages} 페이지가 우리 브랜드를 어떻게 설명하는지 확인하기',
  'analyze_entity_signals.how.open':
    '{first} 페이지를 열고 우리 브랜드에 대해 무엇을 말하는지 읽으세요',
  'analyze_entity_signals.how.compare': '브랜드 이름, 설명, 링크를 회사 소개 페이지와 비교하세요',
  'analyze_entity_signals.how.note': '빠진 내용이나 다르게 말하는 내용을 기록하세요',
  'analyze_entity_signals.doneWhen': '{pages} 페이지에서 바꿀 내용의 목록이 있습니다.',

  'analyze_internal_links.title': '다른 페이지에서 {pages} 페이지로 연결되는 링크 수 세기',
  'analyze_internal_links.how.count': { other: '{first} 페이지의 내부 링크는 {n}개입니다' },
  'analyze_internal_links.how.find': '아직 이 페이지들로 링크하지 않는 관련 페이지를 찾으세요',
  'analyze_internal_links.how.from':
    '같은 주제를 다루는 우리 페이지가 {first} 페이지로 링크하는지 확인하세요: {from}',
  'analyze_internal_links.doneWhen': '{pages} 페이지 각각으로 링크해야 할 페이지를 알고 있습니다.',

  'validate_technical_fix.title': '{pages} 페이지에 사이트 감사 다시 실행하기',
  'validate_technical_fix.where': '사이트 감사',
  'validate_technical_fix.how.wait': '변경 사항이 게시되면 각 페이지를 다시 감사하세요',
  'validate_technical_fix.how.checks': '다음 검사를 이제 통과하는지 확인하세요: {checks}',
  'validate_technical_fix.doneWhen': '{pages} 페이지에서 실패했던 항목이 이제 통과합니다.',

  // The AI traffic tasks (AC queue 2); en.js describes the values.
  'analyze_ai_traffic.title': '{pages} 페이지의 AI 방문 살펴보기',
  'analyze_ai_traffic.where': 'AI 추천 트래픽',
  'analyze_ai_traffic.how.fell': '{first} 페이지의 AI 방문이 {before}회에서 {now}회로 줄었습니다',
  'analyze_ai_traffic.how.rose': '{first} 페이지의 AI 방문이 {before}회에서 {now}회로 늘었습니다',
  'analyze_ai_traffic.how.visits': { other: '{first} 페이지의 최근 2주 AI 방문은 {n}회입니다' },
  'analyze_ai_traffic.how.sources': '대부분 {sources} 플랫폼에서 왔습니다',
  'analyze_ai_traffic.how.others': '다른 페이지도 같은 방향으로 움직였는지 확인하세요',
  'analyze_ai_traffic.doneWhen':
    '{pages} 페이지의 AI 방문이 어떻게 바뀌었고 어디서 왔는지 알고 있습니다.',

  'analyze_ga4_outcomes.title': 'AI 방문자가 {pages} 페이지에서 무엇을 하는지 확인하기',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{first} 페이지의 AI 방문 중 참여 세션 비율은 {engaged}%이고, 사이트 전체는 {siteEngaged}%입니다',
  'analyze_ga4_outcomes.how.key': {
    other:
      '{first} 페이지의 AI 방문에서 주요 이벤트가 {n}개 발생했습니다: 방문 100회당 {keyRate}개, 사이트 전체는 {siteKeyRate}개',
  },
  'analyze_ga4_outcomes.how.path':
    'AI 방문자가 어디서 떠나는지, 처음에 무엇을 클릭하는지 기록하세요',
  'analyze_ga4_outcomes.doneWhen': '{pages} 페이지에서 AI 방문자가 어디서 멈추는지 알고 있습니다.',

  'improve_cta_path.title': '{pages} 페이지의 AI 방문자에게 분명한 다음 단계 제시하기',
  'improve_cta_path.how.top':
    '{first} 페이지 상단에 방문자가 다음에 밟을 단계(예: 제품, 가격, 가입)로 가는 링크를 넣으세요',
  'improve_cta_path.how.rate':
    '사이트 전체 수준인 방문 100회당 주요 이벤트 {siteKeyRate}개를 목표로 하세요: {first} 페이지는 {keyRate}개입니다',
  'improve_cta_path.how.others': '다른 페이지에도 같은 작업을 하세요',
  'improve_cta_path.doneWhen': '{pages} 페이지가 각각 AI 방문자에게 다음에 갈 곳을 보여 줍니다.',

  'validate_ai_traffic.title': '{pages} 페이지의 AI 방문 다시 확인하기',
  'validate_ai_traffic.where': 'AI 추천 트래픽',
  'validate_ai_traffic.how.compare': { other: '{first} 페이지의 현재 AI 방문 {n}회와 비교하세요' },
  'validate_ai_traffic.how.wait': '변경 사항이 게시된 뒤 2주를 기다리세요',
  'validate_ai_traffic.doneWhen': '{pages} 페이지의 AI 방문이 지금보다 많습니다.',

  'validate_ga4.title': '{pages} 페이지의 AI 방문에서 발생한 주요 이벤트 다시 확인하기',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': { other: '{first} 페이지의 현재 주요 이벤트 {n}개와 비교하세요' },
  'validate_ga4.how.wait': '변경 사항이 게시된 뒤 2주를 기다리세요',
  'validate_ga4.doneWhen': '{pages} 페이지의 AI 방문에서 발생한 주요 이벤트가 지금보다 많습니다.',

  'review_link_plan.title': '{linkSource} 페이지부터 제안된 링크 검토하기',
  'review_link_plan.how.pair': '{linkSource} 페이지에 {linkTarget} 페이지로 가는 링크를 추가하세요',
  'review_link_plan.how.anchor': '{anchor} 같은 링크 텍스트를 사용하세요',
  'review_link_plan.how.reason.sells': '{linkTarget} 페이지에서 판매가 이루어집니다',
  'review_link_plan.how.reason.converts':
    '{linkTarget} 페이지는 대부분의 다른 페이지보다 방문을 주요 이벤트로 더 잘 전환합니다',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} 페이지는 가격 페이지처럼 판매하는 페이지입니다',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} 페이지는 새 페이지라 아직 AI 방문이 없습니다',
  'review_link_plan.how.others': {
    other: '제안된 나머지 링크 {n}개도 같은 방식으로 확인하고 맞지 않는 링크는 빼세요',
  },
  'review_link_plan.doneWhen': '제안된 링크 중 맞는 링크는 남기고 나머지는 뺐습니다.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    other: 'AI 답변에서 {competitor} 브랜드의 언급 횟수는 {them}회, 우리 브랜드는 {you}회입니다',
  },
  'rival.figure.cited': {
    other: '{competitor} 브랜드는 답변 {them}개에서 인용되고, 우리 브랜드는 {you}개에서 인용됩니다',
  },
  'rival.figure.rose': {
    other: '{competitor} 브랜드의 언급 횟수가 {before}회에서 {now}회로 늘었습니다',
  },
  'rival.figure.surge':
    '{competitor} 브랜드의 가시성 점수가 1주일 만에 {before}점에서 {now}점으로 올랐습니다',
  'rival.figure.crossed':
    '{competitor} 브랜드의 가시성 점수는 {them}점으로, 우리 브랜드의 {you}점보다 높습니다',
  'rival.lead':
    '{leadQ}에 대한 답변{leadOn}에서 {competitor} 브랜드의 평균 순위는 {them}위, 우리 브랜드는 {you}위입니다',
  'rival.lead.absent':
    '{leadQ}에 대한 답변{leadOn}에서 {competitor} 브랜드의 평균 순위는 {them}위이며, 우리 브랜드는 언급되지 않습니다',
  'rival.sources': {
    other:
      '{competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변에서 가장 많이 인용된 사이트는 {sources}입니다',
  },
  'rival.cited':
    '{competitor} 브랜드의 {rivalPage} 페이지가 {day}에 우리 Prompt의 답변에서 처음 인용되었습니다',
  'rival.changed': '{competitor} 브랜드가 {day}에 {rivalPage} 페이지를 변경했습니다',
  'rival.changed.checks':
    '{competitor} 브랜드가 {day}에 {rivalPage} 페이지를 변경하고 다음 항목을 추가했습니다: {checks}',

  'analyze_competitor_visibility.title.rival':
    '{competitor} 브랜드가 우리보다 먼저 언급되는 곳 확인하기',
  'analyze_competitor_visibility.where': '경쟁사',
  'analyze_competitor_visibility.how.prompts':
    '{competitor} 브랜드는 언급되고 우리 브랜드는 언급되지 않는 Prompt를 여세요',
  'analyze_competitor_visibility.doneWhen.rival':
    '{competitor} 브랜드는 언급되고 우리 브랜드는 언급되지 않는 Prompt를 나열할 수 있습니다.',

  'analyze_competitor_content.title.rival': 'AI가 인용한 {competitor} 브랜드의 페이지 읽기',
  'analyze_competitor_content.title.rivalPageOnly':
    '인용된 {competitor} 브랜드의 페이지({rivalPage}) 읽기',
  'analyze_competitor_content.where': '경쟁사',
  'analyze_competitor_content.how.openRival': 'AI가 인용한 {competitor} 브랜드의 페이지를 여세요',

  'validate_competitive_gap.title.rival': '{competitor} 브랜드와의 격차 다시 확인하기',
  'validate_competitive_gap.where': '경쟁사',
  'validate_competitive_gap.how.wait': '변경 사항이 게시된 후 2주를 기다리세요',
  'validate_competitive_gap.how.compare': '액션을 시작했을 때와 비교하세요: {figure}',
  'validate_competitive_gap.doneWhen.rival':
    '우리 브랜드가 적어도 {competitor} 브랜드만큼 자주 언급됩니다.',

  'prioritize_targets.rival.title': '{competitor} 브랜드가 가장 크게 앞서는 {leadQ}부터 시작하기',
  'prioritize_targets.rival.where': '경쟁사',
  'prioritize_targets.rival.how.others': {
    other: '그다음 이 브랜드가 앞서는 나머지 Prompt {n}개를 격차가 큰 순서대로 다루세요',
  },
  'prioritize_targets.rival.doneWhen': '작업할 Prompt의 순서가 정해져 있습니다.',

  'analyze_competitor_citations.title':
    '{competitor} 브랜드는 인용하고 우리 브랜드는 인용하지 않는 출처 확인하기',
  'analyze_competitor_citations.where': '인용',
  'analyze_competitor_citations.how.open':
    '{q}에 대한 답변{on} 중 {competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변을 여세요',
  'analyze_competitor_citations.how.openRival':
    '{competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변을 여세요',
  'analyze_competitor_citations.how.note':
    '인용된 페이지가 누구의 것인지 기록하세요: 언론 매체, 리뷰 사이트, 포럼 또는 {competitor} 브랜드 자체',
  'analyze_competitor_citations.doneWhen':
    '{competitor} 브랜드는 인용하고 우리 브랜드는 인용하지 않는 출처를 알고 있습니다.',

  'identify_citation_gaps.title.sources':
    '{sources} 사이트가 {competitor} 브랜드에 대해서는 말하고 우리 브랜드에 대해서는 말하지 않는 내용 찾기',
  'identify_citation_gaps.title':
    '{competitor} 브랜드는 인용하고 우리 브랜드는 한 번도 인용하지 않는 출처 찾기',
  'identify_citation_gaps.where': '인용',
  'identify_citation_gaps.how.each': '각 출처에서 {competitor} 브랜드를 언급하는 페이지를 찾으세요',
  'identify_citation_gaps.how.missing':
    '그 페이지가 {competitor} 브랜드에 대해서는 말하고 우리 브랜드에 대해서는 말하지 않는 내용을 기록하세요',
  'identify_citation_gaps.doneWhen':
    '출처별로 {competitor} 브랜드를 언급하는 페이지와 그 내용을 알고 있습니다.',

  'identify_target_sources.title': '{source} 사이트부터 시작해 먼저 확보할 출처 고르기',
  'identify_target_sources.how.first': {
    other:
      '{source} 사이트는 {competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변 {read}개 중 {n}개에서 인용됩니다',
  },
  'identify_target_sources.how.firstAny':
    '{source} 사이트는 {competitor} 브랜드만 언급하고 우리 브랜드는 언급하지 않는 답변에서 가장 많이 인용됩니다',
  'identify_target_sources.how.others': '그다음: {others}',
  'identify_target_sources.how.kind':
    '각 사이트의 유형을 기록하세요: 언론 매체, 리뷰 사이트, 포럼 또는 참고 자료',
  'identify_target_sources.doneWhen': '작업할 출처의 순서가 정해져 있습니다.',

  'strengthen_reference_asset.title.page':
    '{page} 페이지를 출처가 {q}에 대해 인용할 수 있는 페이지로 만들기',
  'strengthen_reference_asset.title': '출처가 {q}에 대해 인용할 수 있는 페이지 하나 만들기',
  'strengthen_reference_asset.how.sources':
    '{sources} 사이트가 {competitor} 브랜드를 인용하는 근거가 되는 사실과 비교를 추가하세요',
  'strengthen_reference_asset.how.facts':
    '다른 사이트가 인용할 수 있는 사실, 수치, 비교를 추가하세요',
  'strengthen_reference_asset.how.public':
    '누구나 볼 수 있고 최신이며 인용하기 쉬운 상태로 유지한 다음 게시하세요',
  'strengthen_reference_asset.doneWhen.page':
    '{page} 페이지에 출처가 {q}에 대해 인용할 수 있는 사실이 있습니다.',
  'strengthen_reference_asset.doneWhen':
    '우리 페이지 중 하나에 출처가 {q}에 대해 인용할 수 있는 사실이 있습니다.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    other:
      '{site} 사이트는 우리 Prompt에 대한 AI 답변 {n}개에서 인용되지만, 우리 브랜드를 언급한 답변은 없습니다',
  },
  'source.figure.rival': {
    other:
      '{site} 사이트는 우리 Prompt에 대한 AI 답변 {n}개에서 인용되지만, 우리 브랜드를 언급한 답변은 없고 {rivalOnly}개에서는 경쟁사가 언급됩니다',
  },
  'source.figure.rare': {
    other:
      '{site} 사이트는 우리 Prompt에 대한 AI 답변 {n}개에서 인용되며, 그중 우리 브랜드가 언급된 답변은 {withBrand}개입니다',
  },
  'source.rival': {
    other:
      '{site} 사이트를 인용한 최근 답변 {read}개 중 {n}개에서 {competitor} 브랜드가 언급됩니다',
  },
  'source.pages': { other: 'AI가 이 사이트에서 가장 많이 인용하는 페이지: {sitePages}' },

  'analyze_third_party_sources.title': 'AI 답변이 {site} 사이트를 어떻게 활용하는지 확인하기',
  'analyze_third_party_sources.how.prompts':
    '{list}에 대한 답변 중 이 사이트를 인용한 답변을 읽으세요',
  'analyze_third_party_sources.how.read':
    '이 사이트를 인용한 답변과, 그 답변이 이 사이트에서 가져온 내용을 읽으세요',
  'analyze_third_party_sources.how.others': {
    other: '그다음 나머지 사이트 {n}개에도 같은 작업을 하세요',
  },
  'analyze_third_party_sources.doneWhen':
    'AI가 {site} 사이트의 어떤 페이지를 인용하고 그 페이지에 어떤 내용이 있는지 알고 있습니다.',

  'identify_inclusion_path.title': '{site} 사이트에 정당하게 오를 방법 찾기',
  'identify_inclusion_path.how.role.publication':
    '사이트가 직접 마련한 경로를 찾으세요: 기고 또는 게스트 포스트 페이지, 전문가 코멘트 요청, 정정 요청 양식',
  'identify_inclusion_path.how.role.community':
    '답변이 인용한 스레드와, 브랜드가 자기 이름으로 답할 수 있는 곳을 찾으세요',
  'identify_inclusion_path.how.role.social':
    'AI가 그곳에서 인용하는 게시물과 크리에이터, 그리고 같은 주제로 올릴 수 있는 내용을 찾으세요',
  'identify_inclusion_path.how.role.review':
    '{site} 사이트에 우리 브랜드의 등록 페이지가 있는지 확인하세요: 소유권을 요청하거나 새로 만들고, 사이트가 허용하는 방식으로 고객에게 리뷰를 요청하세요',
  'identify_inclusion_path.how.role.reference':
    '사이트가 무엇을 싣는지 정하는 기준을 읽으세요: 직접 등록할 수는 없지만, 우리 브랜드를 다룬 독립적인 출처가 도움이 됩니다',
  'identify_inclusion_path.how.role.any':
    '브랜드가 이 사이트에 오르는 방법을 찾으세요: 등록 페이지, 기고 페이지 또는 여러 선택지를 비교하는 페이지',
  'identify_inclusion_path.how.rules':
    '시작하기 전에 브랜드와 자기 홍보에 관한 사이트 규칙을 읽으세요',
  'identify_inclusion_path.doneWhen':
    '우리 같은 브랜드가 {site} 사이트에 오르는 방법과 그 규칙을 알고 있습니다.',

  'prepare_contribution.title': '{site} 사이트에 추가할 내용 준비하기',
  'prepare_contribution.how.role.publication':
    '우리만 가진 사실을 담아 전문가 코멘트나 기획 제안의 초안을 작성하세요',
  'prepare_contribution.how.role.community':
    '주요 스레드에 도움이 되는 답변 초안을 작성하고, 우리가 누구인지 밝히세요',
  'prepare_contribution.how.role.social':
    '먼저 도움이 되고 우리 브랜드 이름을 분명히 밝히는 게시물 초안을 작성하세요',
  'prepare_contribution.how.role.review':
    '등록 페이지를 준비하세요: 하는 일, 대상 고객, 가격, 스크린샷',
  'prepare_contribution.how.role.reference': '우리 브랜드를 다룬 독립적인 기사와 리뷰를 모으세요',
  'prepare_contribution.how.role.any':
    '추가할 내용의 초안을 작성하세요: 우리 브랜드를 언급하기 전에 먼저 독자에게 도움이 되어야 합니다',
  'prepare_contribution.how.prompt': '{q}에 답하는 내용으로 만드세요',
  'prepare_contribution.how.page': '우리 {page} 페이지로 뒷받침하세요',
  'prepare_contribution.doneWhen': '{site} 사이트에 낼 초안이 준비되어 있습니다.',

  'prepare_outreach.title': '{site} 사이트에 보낼 요청 준비하기',
  'prepare_outreach.how.what': '무엇을 추가하려는지, 그것이 독자에게 어떻게 도움이 되는지 적으세요',
  'prepare_outreach.how.page': '어울리는 페이지를 밝히세요: {sitePage}',
  'prepare_outreach.how.channel': '사이트 자체의 제출 페이지나 문의 페이지로 보낼 계획을 세우세요',
  'prepare_outreach.doneWhen': '{site} 사이트에 보낼 요청이 준비되어 있습니다.',

  'execute_outreach.title': '{site} 사이트에 요청 보내기',
  'execute_outreach.how.channel': '사이트 자체의 제출 페이지나 문의 페이지로 보내세요',
  'execute_outreach.how.note': '보낸 날짜와 내용을 기록하세요',
  'execute_outreach.doneWhen': '{site} 사이트에 요청을 보냈습니다.',

  'track_third_party_status.title': '{site} 사이트에 보낸 요청 후속 확인하기',
  'track_third_party_status.how.wait': '2주 후에 다시 확인하세요',
  'track_third_party_status.how.note':
    '추가되었는지, 거절되었는지, 추가 정보를 요청받았는지 기록하세요',
  'track_third_party_status.doneWhen': '{site} 사이트에 보낸 요청이 어떤 상태인지 알고 있습니다.',

  'validate_third_party_presence.title':
    '{site} 사이트를 인용하는 답변이 이제 우리 브랜드를 언급하는지 확인하기',
  'validate_third_party_presence.where': '인용',
  'validate_third_party_presence.how.wait': '{site} 사이트에 오른 후 2주를 기다리세요',
  'validate_third_party_presence.how.compare': '액션을 시작했을 때와 비교하세요: {figure}',
  'validate_third_party_presence.doneWhen':
    '{site} 사이트를 인용하는 AI 답변 중 적어도 하나가 우리 브랜드를 언급합니다.',

  'validate_third_party_citation.title':
    '{site} 사이트를 인용하는 답변 중 우리 브랜드를 언급하는 답변이 늘었는지 확인하기',
  'validate_third_party_citation.where': '인용',
  'validate_third_party_citation.how.wait': '{site} 사이트에서 변경한 후 2주를 기다리세요',
  'validate_third_party_citation.how.compare': '액션을 시작했을 때와 비교하세요: {figure}',
  'validate_third_party_citation.doneWhen':
    '{site} 사이트를 인용하는 AI 답변 중 우리 브랜드를 언급하는 답변이 늘었습니다.',
  'validate_third_party_citation.doneWhen.more': {
    other: '{site} 사이트를 인용하는 AI 답변 중 우리 브랜드를 언급하는 답변이 {n}개보다 많습니다.',
  },

  'identify_target_sources.site.title': '먼저 시작할 사이트 고르기: {site}',
  'analyze_competitor_content.site.title':
    '{site} 사이트가 {competitor} 브랜드에 대해 말하는 내용 확인하기',
  'analyze_competitor_content.site.how.openPage':
    '{sitePage} 페이지를 열고 {competitor} 브랜드를 언급하는 부분을 찾으세요',
  'analyze_competitor_content.site.how.open':
    '{site} 사이트에서 {competitor} 브랜드를 언급하는 페이지를 찾으세요',
  'analyze_competitor_content.site.how.list':
    '그 페이지가 {competitor} 브랜드에 대해 말하는 내용을 나열하세요: 사실, 비교, 가격, 리뷰',
  'analyze_competitor_content.site.how.keep': '우리도 그곳에서 따라잡을 수 있는 세 가지를 추리세요',
  'analyze_competitor_content.site.doneWhen':
    '{site} 사이트가 {competitor} 브랜드에 대해서는 말하고 우리 브랜드에 대해서는 말하지 않는 세 가지를 알고 있습니다.',
  'identify_citation_gaps.site.title': '{site} 사이트에서 우리 브랜드를 빠뜨린 페이지 찾기',
  'identify_citation_gaps.site.how.each':
    '각 페이지에서 어떤 브랜드를 언급하고 그 브랜드에 대해 무엇을 말하는지 기록하세요',
  'identify_citation_gaps.site.doneWhen':
    'AI가 인용하는 {site} 사이트의 페이지 중 우리 브랜드를 언급하지 않는 페이지와, 대신 언급되는 브랜드를 알고 있습니다.',
  'strengthen_reference_asset.how.site':
    '{site} 사이트가 인용할 수 있는 사실, 수치, 비교를 추가하세요',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    other:
      '{query} 검색어는 지난 1주일 동안 Google에서 노출수 {impressions}회, 클릭수 {clicks}회를 기록했습니다',
  },
  'search.position': '우리 검색 결과의 평균 순위는 {position}위입니다',
  'search.ctr':
    '검색한 사람 중 {ctr}%가 우리 검색 결과를 클릭하며, 이 순위에서는 보통 약 {expected}%가 클릭합니다',
  'search.decline': { other: '전주 대비 클릭수가 {before}회에서 {now}회로 줄었습니다' },
  'search.prompt': '이 검색어는 우리 Prompt {prompt}에 해당합니다',
  'search.figure.fanout': {
    other:
      'AI가 우리 Prompt {n}개에 답변하면서 {query} 검색어로 검색했지만, 우리 브랜드를 언급한 답변은 없습니다',
  },
  'search.rival': {
    other:
      '{query} 검색어로 검색한 최근 답변 {read}개 중 {n}개에서 {competitor} 브랜드가 언급됩니다',
  },
  'search.others': '그다음: {queries}',
  'queries.more': { other: '{list} 외 {n}개' },
  'search.others.count': { other: '그다음 나머지 검색어 {n}개' },

  'analyze_gsc_demand.title': 'Google에서 {query} 검색어가 어떻게 검색되는지 확인하기',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    '{query} 검색어가 얼마나 자주 검색되고, 우리 검색 결과가 얼마나 자주 클릭되며, 어떤 Prompt가 이 검색어를 추적하는지 알고 있습니다.',

  'analyze_gsc_ctr.title': '{query} 검색어에서 우리 검색 결과를 클릭하는 사람이 적은 이유 찾기',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Google에서 {query} 검색어로 검색하고 우리 검색 결과의 제목과 설명을 읽으세요',
  'analyze_gsc_ctr.how.compare':
    '우리 결과보다 위에 있는 결과와 비교하세요: 그 결과들이 약속하는데 우리 결과는 약속하지 않는 것은 무엇인가요?',
  'analyze_gsc_ctr.doneWhen': '{query} 검색어에 맞춰 제목과 설명에서 무엇을 바꿀지 알고 있습니다.',

  'map_queries_to_prompts.title': '각 검색어를 추적하는 Prompt와 연결하기',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} 검색어는 우리 Prompt {prompt}에 해당합니다',
  'map_queries_to_prompts.how.none':
    '{query} 검색어에는 아직 Prompt가 없습니다: 이 질문을 하는 Prompt를 추가하세요',
  'map_queries_to_prompts.how.rest': { other: '나머지 검색어 {n}개도 같은 방식으로 확인하세요' },
  'map_queries_to_prompts.doneWhen': '모든 검색어에 AI 답변에서 이를 추적하는 Prompt가 있습니다.',

  'validate_gsc.title': '{query} 검색어의 Google 클릭수 확인하기',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': '변경 사항이 게시된 후 2주를 기다리세요',
  'validate_gsc.how.compare': '액션을 시작했을 때와 비교하세요: {figure}',
  'validate_gsc.doneWhen': '{query} 검색어의 클릭수가 유지되거나 늘었습니다.',
  'validate_gsc.doneWhen.back': {
    other: '{query} 검색어의 클릭수가 주당 {clicksBefore}회로 돌아왔습니다.',
  },
  'validate_gsc.doneWhen.ctr':
    '{query} 검색어에서 우리 검색 결과를 클릭하는 사람이 {ctr}%를 넘습니다.',

  'analyze_fanout_gap.title': 'AI가 {query} 검색어로 검색할 때 무엇을 찾는지 확인하기',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'AI는 {list}에 답변하면서 이 검색을 했습니다',
  'analyze_fanout_gap.how.pages':
    '그 답변을 열고 검색에서 찾은 페이지와, 그중 우리 페이지가 있는지 기록하세요',
  'analyze_fanout_gap.doneWhen':
    'AI가 {query} 검색어로 어떤 페이지를 찾는지, 그중 우리 페이지가 있는지 알고 있습니다.',

  'prioritize_targets.search.title': '{query} 검색어부터 시작하기',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': '작업할 검색어의 순서가 정해져 있습니다.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    '{region}에서는 AI 답변의 {now}%가 우리 브랜드를 언급하지만, {best}에서는 {before}%입니다',
  'place.platformGap':
    '{platform} 답변은 우리 Prompt의 {now}%에서 우리 브랜드를 언급하거나 인용하지만, {best} 답변은 {before}%입니다',
  'place.platformFall':
    '{platform} 답변이 우리 브랜드를 언급한 비율은 전주 {before}%, 이번 주 {now}%입니다',
  'paid.figure':
    '이 Prompt의 검색어에 대한 Google Ads 지출이 최근 30일 동안 {before}에서 {now}까지 늘었습니다',
  'paid.clicks': {
    other: '이 광고들의 클릭수는 {n}회입니다',
  },
  'paid.terms': '검색어: {terms}',
  'analyze_country_gap.title': '{region}에서 AI가 우리 브랜드를 덜 언급하는 이유 확인하기',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    '{region}에서 AI가 우리 브랜드를 언급하지 않고 답변하는 Prompt부터 시작하세요: {list}',
  'analyze_country_gap.how.compare':
    '{region} 및 {bestRegion}의 답변을 비교하고, 각 답변이 인용하는 출처와 브랜드를 기록하세요',
  'analyze_country_gap.how.cited': '{region} 답변이 인용하는 출처와 브랜드를 기록하세요',
  'analyze_country_gap.how.local':
    '우리 페이지가 {region}에 맞춰져 있는지 확인하세요: 현지 가격, 배송, 언어, 예시',
  'analyze_country_gap.doneWhen':
    '{region} 답변이 인용하지만 우리 페이지가 다루지 않는 내용을 알고 있습니다.',
  'validate_country_visibility.title':
    '{region}에서 AI가 우리 브랜드를 더 자주 언급하는지 확인하기',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': '변경 사항이 게시된 후 2주를 기다리세요',
  'validate_country_visibility.how.compare': '액션을 시작했을 때와 비교하세요: {figure}',
  'validate_country_visibility.doneWhen':
    '{region}의 AI 답변이 액션을 시작했을 때보다 더 자주 우리 브랜드를 언급합니다.',
  'validate_country_visibility.doneWhen.more':
    '{region}의 AI 답변 중 우리 브랜드를 언급하는 비율이 {rateNow}%를 넘습니다.',
  'validate_platform_visibility.how.compare': '액션을 시작했을 때와 비교하세요: {figure}',
  'review_paid_overlap.title': '{paidPrompt}에 대한 Google Ads 지출 검토하기',
  'review_paid_overlap.where': '광고',
  'review_paid_overlap.how.check':
    'AI 답변은 이미 이 Prompt에서 우리 브랜드를 상위에 언급합니다: 광고가 그 답변으로는 얻지 못하는 판매를 가져오는지 확인하세요',
  'review_paid_overlap.how.decide':
    '입찰가를 낮추거나 2주 동안 검색어를 일시중지하고 판매 추이를 지켜보세요',
  'review_paid_overlap.doneWhen':
    '{paidPrompt}에 대한 지출을 유지할지, 줄일지, 일시중지할지 결정했습니다.',
  'check_product_prices.title': '{products} 가격 확인하기',
  'check_product_prices.where': '스토어와 제품 피드',
  'check_product_prices.how.product': '{product}: AI 표시 {shown}, 카탈로그 {price}',
  'check_product_prices.how.page':
    '제품 페이지를 열어 표시된 가격과 구조화된 데이터의 가격이 카탈로그와 같은지 확인하세요',
  'check_product_prices.how.feed':
    '제품 피드나 판매자 계정에서도 같은 가격인지 확인하고, 오래된 값이면 다시 읽게 하세요',
  'check_product_prices.doneWhen':
    '제품 페이지, 구조화된 데이터, 피드가 {products}에 같은 가격을 제공합니다.',
  'link_in_stock_products.title': '{products}에서 재고 있는 제품으로 연결하기',
  'link_in_stock_products.where': '품절 제품 페이지',
  'link_in_stock_products.how.product':
    '{product} (7일간 AI 답변: {n}): 재고가 있는 비슷한 제품으로 가는 링크를 추가하세요',
  'link_in_stock_products.how.link':
    '{product} (7일간 AI 답변: {n}): 다음 제품으로 가는 링크를 추가하세요: {links}',
  'link_in_stock_products.how.back':
    '재입고 예정이면 제품 페이지에 시기를 적고, 재고가 들어오면 바로 피드를 업데이트하세요',
  'link_in_stock_products.doneWhen':
    '{products} 페이지가 재고 있는 제품으로 연결되거나 제품의 재고가 돌아왔습니다.',
};
