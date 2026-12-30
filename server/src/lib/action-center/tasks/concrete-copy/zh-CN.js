/** Concrete tasks' words in Simplified Chinese (en.js has the keys). */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': '、',
  'list.last': '和',
  'subject.more': { other: '{q} 及 {n} 个相关 Prompt' },
  'engines.any': 'AI',
  on: '（{platforms}）',
  answers: '{q} 的 AI 回答{on}',

  'analyze_competitor_visibility.title': '查看在 {subject} 上 {competitor} 排在您前面被提及的位置',
  'analyze_competitor_visibility.how.open': '打开 {q} 的 AI 回答{on}',
  'analyze_competitor_visibility.how.mark': '标记每条提及 {competitor} 却未提及您的回答',
  'analyze_competitor_visibility.how.pages': '记下与 {competitor} 一同被引用的页面',
  'analyze_competitor_visibility.doneWhen':
    '您能列出 {q} 的回答中提及 {competitor} 却未提及您的回答。',

  'analyze_ai_responses.title': '阅读 {engines} 对 {subject} 的回答',
  'analyze_ai_responses.how.open': '打开 {q} 的每条回答{on}',
  'analyze_ai_responses.how.brands': '按顺序记下每条回答提及的品牌',
  'analyze_ai_responses.how.pages': '记下每条回答引用的页面',
  'analyze_ai_responses.doneWhen': '您清楚 {q} 的每条回答提及了谁、引用了哪些页面。',

  'analyze_competitor_content.title.rivalPage':
    '针对 {q}，将 {competitor} 被引用的页面 {rivalPage} 与您的页面对比',
  'analyze_competitor_content.title': '将 {competitor} 关于 {q} 发布的内容与您的页面对比',
  'analyze_competitor_content.how.openRivalPage': '打开 {url}',
  'analyze_competitor_content.how.openCited': '打开 AI 在 {q} 上为 {competitor} 引用的页面',
  'analyze_competitor_content.how.list':
    '列出它回答了而您的页面没有回答的内容：事实、对比、价格、常见问题',
  'analyze_competitor_content.how.keep': '保留三个值得加入您页面的要点',
  'analyze_competitor_content.doneWhen': '您已整理出 {competitor} 涵盖而您的页面未涵盖的三个要点。',

  'analyze_citations.title': '列出 AI 为 {subject} 引用的页面{cited}',
  'analyze_citations.how.open': '打开 {subject} 的回答中的引用',
  'analyze_citations.how.whose': '记下哪些被引用页面属于您、竞争对手或第三方',
  'analyze_citations.how.top': '记下被引用最多的页面涵盖了哪些内容',
  'analyze_citations.doneWhen': '您清楚哪些页面被引用、它们属于谁，以及您的页面是否在其中。',

  'identify_content_gaps.title.page': '找出 {page} 要回答 {subject} 还缺少什么',
  'identify_content_gaps.title': '找出您的网站要回答 {subject} 还缺少什么',
  'identify_content_gaps.how.ask': '像买家一样提出 {q}，并记下其中包含的问题',
  'identify_content_gaps.how.check.page': '检查 {page} 回答了其中哪些问题',
  'identify_content_gaps.how.check': '检查您的页面回答了其中哪些问题',
  'identify_content_gaps.how.list': '列出您网站上尚无页面回答的问题',
  'identify_content_gaps.doneWhen': '您已有一份简短清单，列出 {q} 中您的网站未回答的问题。',
  // A page action with no prompt mapped to its pages (AC queue 1b); en.js describes the values.
  'identify_content_gaps.pages.title': '找出 {pages} 未回答的问题',
  'identify_content_gaps.pages.how.checks':
    '在 {first} 的网站审计结果中，查看以下检查发现了什么：{checks}',
  'identify_content_gaps.pages.how.audit': '在 {first} 的网站审计结果中，查看内容检查发现了什么',
  'identify_content_gaps.pages.how.list':
    '列出每个页面应回答却未回答的问题，再对其他页面执行同样的操作',
  'identify_content_gaps.pages.doneWhen': '您已清楚 {pages} 中每个页面需要回答的问题。',

  'optimize_content.pageOnly.title': '更新 {page}，让 AI 能够引用它',
  'optimize_content.pageOnly.how.open': '打开 {url}',
  'optimize_content.pageOnly.how.answer': '在页面顶部用两句话直接回答页面的核心问题',
  'optimize_content.pageOnly.how.faq': '添加一个简短的常见问题，收录买家对此常问的问题',
  'optimize_content.pageOnly.how.publish': '发布更改',
  'optimize_content.pageOnly.doneWhen': '{page} 以直接回答开头，且常见问题已上线。',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': '更新 {pages}，让 AI 能够引用它们',
  'optimize_content.pages.how.first': '打开 {first}，在前两句话中回答该页面所讲的问题',
  'optimize_content.pages.how.others': '对其他页面执行同样的操作，然后发布更改',
  'optimize_content.pages.doneWhen': '{pages} 中的每个页面都以直接回答开头，并有常见问题。',
  'optimize_content.title.page': '更新 {page} 以回答 {subject}',
  'optimize_content.title': '更新应回答 {subject} 的页面',
  'optimize_content.how.answer': '在页面第一段加入对 {q} 的直接回答',
  'optimize_content.how.faq': '将被引用页面提供而您的页面缺少的事实，以简短常见问题的形式加入',
  'optimize_content.how.compare': '清楚说明您与 {competitor} 相比如何',
  'optimize_content.how.publish': '发布更改',
  'optimize_content.doneWhen.page': '{page} 在第一段回答了 {q}，且更改已上线。',
  'optimize_content.doneWhen': '该页面在第一段回答了 {q}，且更改已上线。',

  'refresh_content.title.subject': '针对 {subject} 更新 {page}',
  'refresh_content.title': '更新 {page}',
  'refresh_content.how.open': '打开 {url}',
  'refresh_content.how.facts': '更新过时的事实、价格和日期',
  'refresh_content.how.answer': '加入对 {q} 的直接回答',
  'refresh_content.how.changes': '补充撰写以来发生的变化',
  'refresh_content.how.publish': '以新的“更新于”日期发布',
  'refresh_content.doneWhen': '{page} 显示今年的事实和新的“更新于”日期。',

  'create_content_brief.title.work': '为 {work} 撰写简报',
  'create_content_brief.title': '为回答 {subject} 的新页面撰写简报',
  'create_content_brief.how.prompt': '先写明它要回答的 Prompt：{q}',
  'create_content_brief.how.questions': '根据 AI 回答及其引用的页面，列出它必须回答的问题',
  'create_content_brief.how.competitor': '记下 {competitor} 的页面涵盖了什么，以便做得更好',
  'create_content_brief.how.beat': '记下它需要超越的页面',
  'create_content_brief.doneWhen': '简报写明了 Prompt、要回答的问题和要超越的页面。',

  'create_content_draft.title.work': '撰写 {work} 的草稿',
  'create_content_draft.title': '为回答 {subject} 的新页面撰写草稿',
  'create_content_draft.how.brief': '依据简报撰写',
  'create_content_draft.how.answer': '在第一段回答 {q}',
  'create_content_draft.how.faq': '为相关问题添加简短的常见问题',
  'create_content_draft.doneWhen': '草稿在第一段回答了 {q}，且已可发布。',

  'strengthen_entity_content.title': '让您的页面说清您在 {subject} 方面提供什么',
  'strengthen_entity_content.where': '您的“关于我们”页面和产品页面',
  'strengthen_entity_content.how.check':
    '检查您的“关于我们”页面和产品页面如何描述您在 {q} 方面提供的内容',
  'strengthen_entity_content.how.same': '在每个页面上使用相同的品牌名称、类别和主张',
  'strengthen_entity_content.how.facts': '补充 AI 回答反复提到其他品牌、却漏掉您的事实',
  'strengthen_entity_content.doneWhen':
    '您的“关于我们”页面和产品页面用一致的措辞写明了您在 {q} 方面提供的内容。',

  'add_internal_links.title': '从相关页面链接到 {page}',
  'add_internal_links.how.find.subject': '找到两三个关于 {subject} 的您的页面',
  'add_internal_links.how.find': '找到两三个同一主题的您的页面',
  'add_internal_links.how.link': '在每个页面上添加指向 {page} 的链接，并用文字说明它回答什么',
  'add_internal_links.doneWhen': '至少有两个相关页面链接到 {page}。',
  // Related pages by path, and several pages at once (AC queue 1b); en.js describes the values.
  'add_internal_links.how.from': '从同一主题的您的页面开始：{from}',
  'add_internal_links.pages.title': '从相关页面链接到 {pages}',
  'add_internal_links.pages.how.find': '找到两三个与 {first} 同一主题的您的页面',
  'add_internal_links.pages.how.each': '对其他每个页面执行同样的操作',
  'add_internal_links.pages.doneWhen': '{pages} 中的每个页面都至少有两个相关页面链接到它。',

  'publish_content.title.page': '发布 {page} 的更新',
  'publish_content.title.work': '发布 {work}',
  'publish_content.title': '发布回答 {subject} 的页面',
  'publish_content.how.publish': '发布更改',
  'publish_content.how.check': '打开线上页面，确认新文本已在其中',
  'publish_content.doneWhen.page': '{page} 已在线上显示新文本。',
  'publish_content.doneWhen': '新页面已上线。',

  'validate_ai_visibility.title': '检查 {engines} 是否在 {subject} 上提及您',
  'validate_ai_visibility.how.open': '在接下来的运行之后，打开 {q} 的回答',
  'validate_ai_visibility.how.note': '记下您现在在哪些平台上被提及',
  'validate_ai_visibility.doneWhen': '提及您的 {q} 回答比行动开启时更多。',

  'validate_competitive_gap.title': '检查在 {subject} 上与 {competitor} 的差距',
  'validate_competitive_gap.how.open': '在接下来的运行之后，打开 {q} 的回答',
  'validate_competitive_gap.how.count': '统计提及 {competitor} 的回答和提及您的回答',
  'validate_competitive_gap.doneWhen': '在 {q} 的回答中，您被提及的次数与 {competitor} 一样多。',

  'validate_platform_visibility.title.subject': '检查 {platform} 是否在 {subject} 上提及您',
  'validate_platform_visibility.title': '检查 {platform} 是否再次提及您',
  'validate_platform_visibility.where.subject': '{platform} 对 {q} 的回答',
  'validate_platform_visibility.how.open': '在接下来的运行之后，打开 {platform} 的回答',
  'validate_platform_visibility.how.note': '记下您是否被提及',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} 在 {q} 上提及您的频率已恢复到下降之前。',
  'validate_platform_visibility.doneWhen': '{platform} 提及您的频率已恢复到下降之前。',

  'validate_citations.title': '检查 AI 是否为 {subject} 引用 {page}',
  'validate_citations.how.open': '在接下来的运行之后，打开 {subject} 的回答中的引用',
  'validate_citations.how.look': '查找 {page}',
  'validate_citations.doneWhen': '{q} 的回答中至少有一条引用了 {page}。',

  'validate_mentions.title': '检查 {subject} 的回答是否再次提及您',
  'validate_mentions.how.open': '在接下来的运行之后，打开 {q} 的回答',
  'validate_mentions.how.note': '记下您是否被提及',
  'validate_mentions.doneWhen': '{q} 的回答再次提及您。',

  'measure_action_outcome.title': '衡量 {subject} 上的结果',
  'measure_action_outcome.how.wait': '更改后等待两周的运行数据',
  'measure_action_outcome.how.compare': '将您在这些 Prompt 上的可见度与行动开启时进行对比',
  'measure_action_outcome.doneWhen': '您在这些 Prompt 上的可见度高于行动开启时。',

  'analyze_prompt_gap.title': '查看您为何未出现在 {subject} 的回答中',
  'analyze_prompt_gap.how.open': '打开 {q} 的回答{on}',
  'analyze_prompt_gap.how.note': '记下取代您被提及的品牌和页面',
  'analyze_prompt_gap.doneWhen': '您清楚 {q} 的回答提及了谁来取代您，以及引用了哪些页面。',

  'map_prompts_to_content.title': '选出应回答 {subject} 的页面',
  'map_prompts_to_content.how.search': '在您的网站上搜索关于 {q} 的页面',
  'map_prompts_to_content.how.pick': '选出最贴近该问题的页面，或记下没有合适的页面',
  'map_prompts_to_content.doneWhen': '已选定一个页面来回答 {q}，或确认需要新建页面。',

  'analyze_visibility_change.title': '查看 {subject} 的回答发生了哪些变化',
  'analyze_visibility_change.how.compare': '将本周 {q} 的回答与上周的进行对比',
  'analyze_visibility_change.how.note': '记下新增或消失了谁，以及现在引用了哪些页面',
  'analyze_visibility_change.doneWhen': '您能说明 {q} 的回答发生了什么变化以及原因。',

  'analyze_mention_context.title': '阅读 {subject} 中不再提及您的回答',
  'analyze_mention_context.how.open': '打开 {q} 的回答{on}',
  'analyze_mention_context.how.note': '记下取代您被提及的是谁，以及引用了哪些页面',
  'analyze_mention_context.doneWhen': '您清楚 {q} 的回答提及了谁来取代您。',

  'analyze_platform_gap.title.subject': '查看 {platform} 为何不再在 {subject} 上提及您',
  'analyze_platform_gap.title': '查看 {platform} 在哪些地方不再提及您',
  'analyze_platform_gap.where.subject': '{platform} 对 {q} 的回答',
  'analyze_platform_gap.how.open.subject': '打开 {platform} 对 {q} 的回答',
  'analyze_platform_gap.how.open': '打开 {platform} 的回答',
  'analyze_platform_gap.how.compare': '将其与仍提及您的另一个平台的回答进行对比',
  'analyze_platform_gap.how.pages': '记下各平台引用的页面',
  'analyze_platform_gap.doneWhen': '您清楚 {platform} 引用了哪些页面来取代您的页面。',

  'identify_target_pages.title.page': '确认 {page} 是在 {subject} 上胜出的页面',
  'identify_target_pages.title': '找到您在 {subject} 上胜出的页面',
  'identify_target_pages.how.open': '打开 {subject} 的回答中的引用',
  'identify_target_pages.how.find': '找出您被引用的页面，或最接近被引用的页面',
  'identify_target_pages.doneWhen': '您已确定针对 {q} 重点打造的那一个页面。',

  'analyze_winning_pages.title': '查看 AI 为 {subject} 引用的页面有哪些共同点',
  'analyze_winning_pages.how.open': '打开 {subject} 的回答中被引用的页面',
  'analyze_winning_pages.how.note': '记下它们的共同点：直接回答、列表、表格、日期',
  'analyze_winning_pages.doneWhen': '您已找出被引用页面共有的两三个特点。',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2); en.js describes the values.
  'prompts.more': { other: '{list} 及另外 {n} 个' },
  'path.guides': 'guides',
  'path.compare': 'compare',
  'path.glossary': 'glossary',
  'path.help': 'help',
  'path.resources': 'resources',
  'newPage.where': '新页面 · 建议地址 {path}',
  'newPage.why': '您还没有页面回答这些 Prompt。',
  'newPage.why.closest': '您还没有页面回答这些 Prompt。最接近的是 {closest}：请先检查它。',
  'newPage.why.folder': '您的网站将此类页面放在 {folder} 下。',

  'analyze_topic_gap.title': '查看 {topic} 中哪些 Prompt 没有提及您',
  'analyze_topic_gap.where': '此行动的“受影响项”标签页中的 {topic}',
  'analyze_topic_gap.how.open': '查看您在每个 Prompt、每个平台上出现的天数',
  'analyze_topic_gap.how.cited': '记下取代您被引用的网站',
  'analyze_topic_gap.how.mark': '标记您从未出现过的 Prompt',
  'analyze_topic_gap.doneWhen':
    '您清楚 {topic} 中哪些 Prompt 没有提及您，以及取而代之被引用的是谁。',

  'cluster_prompts.title': '按所问的问题对 {subject} 分组',
  'cluster_prompts.how.group': '把一个回答就能覆盖的 Prompt 放在一起：{list}',
  'cluster_prompts.how.heading': '在页面上为每组设一个标题',
  'cluster_prompts.doneWhen': { other: '{n} 个 Prompt 都已各自归入一个标题下。' },

  'identify_new_content_need.title': '确认您没有页面回答 {subject}',
  'identify_new_content_need.how.closest': '打开您最接近的页面 {closestUrl}，检查它是否回答了 {q}',
  'identify_new_content_need.how.search': '在您的网站上搜索回答 {q} 的页面',
  'identify_new_content_need.how.instead': '如果有，就更新该页面，而不是新写一个页面',
  'identify_new_content_need.doneWhen.path': '已确认在 {path} 新建页面，或已改选一个现有页面。',
  'identify_new_content_need.doneWhen': '已确认要新建页面，或已改选一个现有页面。',

  'create_content_brief.title.newPage': '为回答 {subject} 的新页面 {path} 撰写简报',
  'create_content_brief.how.headings': '把每个 Prompt 设为一个标题：{list}',
  'create_content_brief.how.structure.comparison': '规划一张表格，对比这些 Prompt 所问的选项',
  'create_content_brief.how.structure.best_of': '规划一个排名列表，每项附一句入选理由',
  'create_content_brief.how.structure.guide': '按顺序规划步骤，每步一个标题',
  'create_content_brief.how.structure.definition': '以两句话的定义开头，再展开细节',
  'create_content_brief.how.structure.buying_guide':
    '按标准逐条规划如何选择，并列出符合每条标准的产品',

  'create_content_draft.how.answerEach': '在每个标题下，用开头 60–100 字回答对应的 Prompt',
  'create_content_draft.how.proof.ecommerce':
    '展示符合每个 Prompt 的产品，附上价格和起决定作用的特点',
  'create_content_draft.how.proof.b2b': '说明每个回答适合谁、费用多少，并给出一个客户案例',
  'create_content_draft.how.proof.b2c': '说明费用、适用地区，以及如何预约或注册',
  'create_content_draft.how.proof.app': '用截图展示您应用中的每个步骤',
  'create_content_draft.how.proof.none': '用事实、数字或示例支撑每个回答',
  'create_content_draft.doneWhen.newPage': '{path} 的草稿回答了 {list}，每个都在各自的标题下。',
  'create_content_draft.doneWhen.list': '草稿回答了 {list}，每个都在各自的标题下，且已可发布。',

  'add_internal_links.newPage.title': '从 {closest} 链接到新页面 {path}',
  'add_internal_links.newPage.how.open': '打开 {closestUrl}',
  'add_internal_links.newPage.how.link': '在指代 {topic} 的文字上添加指向 {path} 的链接',
  'add_internal_links.newPage.doneWhen': '{closest} 已链接到 {path}。',

  'publish_content.title.newPage': '发布 {path}',
  'publish_content.how.track': { other: '继续跟踪它的 {n} 个 Prompt' },
  'publish_content.doneWhen.newPage': '{path} 已上线，并回答了 {list}。',

  'optimize_content.how.answerEach': '为 {list} 各设一个标题，并在其开头几句中作答',

  'validate_topic_sov.title': '更改后再次检查 {topic} 中的 Prompt',
  'validate_topic_sov.where': '此行动的“受影响项”标签页中的 {topic}',
  'validate_topic_sov.how.wait': '页面上线后，等待两周的运行数据',
  'validate_topic_sov.how.compare': '将您在每个 Prompt、每个平台上出现的天数与今天对比',
  'validate_topic_sov.doneWhen': '您在 {topic} 中的 Prompt 上出现的频率高于行动开启时。',

  // The technical and Site Audit tasks (AC queue 1); en.js describes the values.
  'pages.more': { other: '{list} 及另外 {n} 个页面' },
  'identify_target_pages.pages.title': '确认要处理的页面：{pages}',
  'identify_target_pages.pages.how.open': '打开 {pages}',
  'identify_target_pages.pages.how.age': { other: '其中最旧的页面上次更新于 {n} 天前' },
  'identify_target_pages.pages.how.drop': '剔除已不存在或不再重要的页面',
  'identify_target_pages.pages.doneWhen': '您已有一份要修改的页面清单。',

  'analyze_site_audit.title': '打开 {pages} 的网站审计结果',
  'analyze_site_audit.where': '网站审计，逐页查看',
  'analyze_site_audit.how.open': '先打开 {first} 的最新审计，再逐一打开其他页面的审计',
  'analyze_site_audit.how.checks': '记下以下每项检查在哪些页面未通过：{checks}',
  'analyze_site_audit.how.list': '记下每项未通过的检查及其所在页面',
  'analyze_site_audit.doneWhen': '您清楚 {pages} 中每个页面有哪些检查未通过。',

  'prioritize_targets.pages.title': '按重要性为 {pages} 排序，最重要的在前',
  'prioritize_targets.pages.how.visits': '先处理被 AI 回答引用或从 AI 回答获得访问的页面',
  'prioritize_targets.pages.how.checks': '再处理未通过检查最多的页面',
  'prioritize_targets.pages.doneWhen': '您已确定处理 {pages} 的顺序。',

  'fix_technical_issue.title': '修复 {pages} 上未通过的检查',
  'fix_technical_issue.how.checks': '从 {first} 开始，修复 {checks}',
  'fix_technical_issue.how.each': '从 {first} 开始，打开每个页面的审计并修复未通过的项目',
  'fix_technical_issue.how.live': '发布更改',
  'fix_technical_issue.doneWhen': '{pages} 上的修复已上线。',

  'fix_crawler_access.title.bots': '允许 {bots} 抓取 {pages}',
  'fix_crawler_access.title': '让 AI 爬虫能够访问 {pages}',
  'fix_crawler_access.how.robots': '在 {robots} 中删除针对 {bots} 的 Disallow 规则',
  'fix_crawler_access.how.robotsAny': '检查 {robots} 中是否有阻止 AI 爬虫的规则',
  'fix_crawler_access.how.firewall': '请负责您防火墙或 CDN 的人员放行 {firewall}',
  'fix_crawler_access.how.check': '在未登录的状态下打开 {first}，确认页面能正常加载',
  'fix_crawler_access.doneWhen.bots': '{bots} 能够抓取 {pages}。',
  'fix_crawler_access.doneWhen': 'AI 爬虫能够访问 {pages}。',

  'fix_structured_data.title': '修复 {pages} 上的结构化数据',
  'fix_structured_data.how.types': '保留页面现有的 {types} 标记，并使其有效',
  'fix_structured_data.how.add':
    '添加说明每个页面是什么的 JSON-LD，例如 Organization、Product、Article 或 FAQPage',
  'fix_structured_data.how.checks': '修复网站审计标出的问题：{checks}',
  'fix_structured_data.how.test': '用 Google 的富媒体搜索结果测试检查 {first}',
  'fix_structured_data.doneWhen': '{pages} 中的每个页面都有有效的结构化数据。',

  'fix_canonical.title': '修复 {pages} 上的 canonical 标签',
  'fix_canonical.how.missing': '为 {first} 添加指向 {firstUrl} 的 canonical 标签',
  'fix_canonical.how.invalid': '{first} 上的 canonical 标签格式有误：将其指向 {firstUrl}',
  'fix_canonical.how.other_host':
    '{first} 上的 canonical 标签指向其他网站的 {canonical}：将其指向 {firstUrl}',
  'fix_canonical.how.redirect.to':
    '{first} 上的 canonical 标签指向一个重定向：将其指向重定向的最终地址 {to}',
  'fix_canonical.how.redirect':
    '{first} 上的 canonical 标签指向一个重定向：将其指向重定向最终到达的页面',
  'fix_canonical.how.noindex':
    '{first} 上的 canonical 标签指向 noindex 页面 {canonical}：将其指向 {firstUrl}',
  'fix_canonical.how.not_found':
    '{first} 上的 canonical 标签指向不存在的 {canonical}：将其指向 {firstUrl}',
  'fix_canonical.how.error_status':
    '{first} 上的 canonical 标签指向返回错误的 {canonical}：将其指向 {firstUrl}',
  'fix_canonical.how.point': '将 {first} 上的 canonical 标签指向 {firstUrl}',
  'fix_canonical.how.others': '用同样的方法检查其他页面的 canonical 标签',
  'fix_canonical.doneWhen': '{pages} 中的每个页面都将自身或其所属的已上线页面设为 canonical。',

  'fix_broken_target.title': '修复无法加载的被引用页面：{pages}',
  'fix_broken_target.how.status': '访问 {first} 的 AI 访客收到的是 {status}',
  'fix_broken_target.how.redirect': '将 {first} 重定向到最接近的可用页面 {redirect}',
  'fix_broken_target.how.restore': '恢复 {first}，或将其重定向到最接近的可用页面',
  'fix_broken_target.how.others': '对其他页面执行同样的操作',
  'fix_broken_target.doneWhen': '{pages} 中的每个页面都能加载，或重定向到可用页面。',

  'analyze_entity_signals.title': '检查 {pages} 如何描述您的品牌',
  'analyze_entity_signals.how.open': '打开 {first}，阅读其中关于您品牌的内容',
  'analyze_entity_signals.how.compare': '将其中的名称、描述和链接与您的“关于我们”页面对比',
  'analyze_entity_signals.how.note': '记下缺失或说法不一致的内容',
  'analyze_entity_signals.doneWhen': '您已有一份 {pages} 上需要修改的内容清单。',

  'analyze_internal_links.title': '统计您其他页面指向 {pages} 的链接',
  'analyze_internal_links.how.count': { other: '{first} 有 {n} 个内部链接' },
  'analyze_internal_links.how.find': '找出尚未链接到这些页面的相关页面',
  'analyze_internal_links.how.from': '检查您同一主题的页面是否链接到 {first}：{from}',
  'analyze_internal_links.doneWhen': '您清楚哪些页面应链接到 {pages} 中的每个页面。',

  'validate_technical_fix.title': '对 {pages} 重新运行网站审计',
  'validate_technical_fix.where': '网站审计',
  'validate_technical_fix.how.wait': '更改上线后，重新审计每个页面',
  'validate_technical_fix.how.checks': '确认以下检查现已通过：{checks}',
  'validate_technical_fix.doneWhen': '{pages} 上之前未通过的检查现已通过。',

  // The AI traffic tasks (AC queue 2); en.js describes the values.
  'analyze_ai_traffic.title': '查看 {pages} 的 AI 访问',
  'analyze_ai_traffic.where': 'AI 引荐流量',
  'analyze_ai_traffic.how.fell': '{first} 的 AI 访问从 {before} 次降至 {now} 次',
  'analyze_ai_traffic.how.rose': '{first} 的 AI 访问从 {before} 次增至 {now} 次',
  'analyze_ai_traffic.how.visits': { other: '{first} 在过去两周有 {n} 次 AI 访问' },
  'analyze_ai_traffic.how.sources': '大部分来自 {sources}',
  'analyze_ai_traffic.how.others': '检查其他页面是否有同样的变化',
  'analyze_ai_traffic.doneWhen': '您清楚 {pages} 的 AI 访问如何变化，以及来自哪里。',

  'analyze_ga4_outcomes.title': '查看 AI 访客在 {pages} 上做了什么',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{first} 的 AI 访问中有 {engaged}% 为互动会话，全站为 {siteEngaged}%',
  'analyze_ga4_outcomes.how.key': {
    other:
      '{first} 从 AI 访问中获得 {n} 个关键事件：每 100 次访问 {keyRate} 个，全站为 {siteKeyRate} 个',
  },
  'analyze_ga4_outcomes.how.path': '记下 AI 访客在哪里离开，以及他们首先点击了什么',
  'analyze_ga4_outcomes.doneWhen': '您清楚 AI 访客在 {pages} 上止步于何处。',

  'improve_cta_path.title': '为 {pages} 上的 AI 访客提供清晰的下一步',
  'improve_cta_path.how.top': '在 {first} 顶部附近，添加指向访客下一步的链接，例如产品、价格或注册',
  'improve_cta_path.how.rate':
    '以全站每 100 次访问 {siteKeyRate} 个关键事件为目标：{first} 目前为 {keyRate} 个',
  'improve_cta_path.how.others': '对其他页面执行同样的操作',
  'improve_cta_path.doneWhen': '{pages} 中的每个页面都向 AI 访客指明了下一步去向。',

  'validate_ai_traffic.title': '再次检查 {pages} 的 AI 访问',
  'validate_ai_traffic.where': 'AI 引荐流量',
  'validate_ai_traffic.how.compare': { other: '与 {first} 目前的 {n} 次 AI 访问进行对比' },
  'validate_ai_traffic.how.wait': '更改上线后等待两周',
  'validate_ai_traffic.doneWhen': '{pages} 的 AI 访问多于现在。',

  'validate_ga4.title': '再次检查 {pages} 来自 AI 访问的关键事件',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': { other: '与 {first} 目前的 {n} 个关键事件进行对比' },
  'validate_ga4.how.wait': '更改上线后等待两周',
  'validate_ga4.doneWhen': '{pages} 来自 AI 访问的关键事件多于现在。',

  'review_link_plan.title': '从 {linkSource} 开始，审核建议的链接',
  'review_link_plan.how.pair': '在 {linkSource} 上添加指向 {linkTarget} 的链接',
  'review_link_plan.how.anchor': '使用类似 {anchor} 的链接文字',
  'review_link_plan.how.reason.sells': '{linkTarget} 是您产生销售的页面',
  'review_link_plan.how.reason.converts':
    '{linkTarget} 将访问转化为关键事件的效果优于您的大多数页面',
  'review_link_plan.how.reason.sales_page': '{linkTarget} 是带来销售的页面，例如价格页',
  'review_link_plan.how.reason.new_page': '{linkTarget} 是新页面，AI 还没有为其带来访问',
  'review_link_plan.how.others': { other: '用同样的方法检查其余 {n} 个建议链接，不合适的就删掉' },
  'review_link_plan.doneWhen': '您已保留合适的建议链接，并删掉了其余链接。',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': { other: '{competitor} 在 AI 回答中的提及次数为 {them}，您为 {you}' },
  'rival.figure.cited': { other: '{competitor} 在 {them} 条回答中被引用，您在 {you} 条中被引用' },
  'rival.figure.rose': { other: '{competitor} 的提及次数从 {before} 增至 {now}' },
  'rival.figure.surge': '{competitor} 的可见度得分在一周内从 {before} 升至 {now}',
  'rival.figure.crossed': '{competitor} 的可见度得分为 {them}，高于您的 {you}',
  'rival.lead': '在 {leadQ} 的回答{leadOn}中，{competitor} 的平均排名为 {them}，您为 {you}',
  'rival.lead.absent':
    '在 {leadQ} 的回答{leadOn}中，{competitor} 的平均排名为 {them}，而您未被提及',
  'rival.sources': { other: '在提及 {competitor} 却未提及您的回答中，被引用最多的是 {sources}' },
  'rival.cited': '{competitor} 的页面 {rivalPage} 于 {day} 首次在您的 Prompt 回答中被引用',
  'rival.changed': '{competitor} 于 {day} 修改了 {rivalPage}',
  'rival.changed.checks': '{competitor} 于 {day} 修改了 {rivalPage}，新增了 {checks}',

  'analyze_competitor_visibility.title.rival': '查看 {competitor} 在哪些地方排在您前面被提及',
  'analyze_competitor_visibility.where': '竞争对手',
  'analyze_competitor_visibility.how.prompts': '打开 {competitor} 被提及而您未被提及的 Prompt',
  'analyze_competitor_visibility.doneWhen.rival':
    '您能列出 {competitor} 被提及而您未被提及的 Prompt。',

  'analyze_competitor_content.title.rival': '阅读 AI 为 {competitor} 引用的页面',
  'analyze_competitor_content.title.rivalPageOnly': '阅读 {competitor} 被引用的页面 {rivalPage}',
  'analyze_competitor_content.where': '竞争对手',
  'analyze_competitor_content.how.openRival': '打开 AI 为 {competitor} 引用的页面',

  'validate_competitive_gap.title.rival': '再次检查与 {competitor} 的差距',
  'validate_competitive_gap.where': '竞争对手',
  'validate_competitive_gap.how.wait': '更改上线后等待两周',
  'validate_competitive_gap.how.compare': '与行动开启时进行对比：{figure}',
  'validate_competitive_gap.doneWhen.rival': '您被提及的频率至少与 {competitor} 一样高。',

  'prioritize_targets.rival.title': '从 {competitor} 领先最多的 {leadQ} 开始',
  'prioritize_targets.rival.where': '竞争对手',
  'prioritize_targets.rival.how.others': {
    other: '然后处理它领先的其余 {n} 个 Prompt，领先幅度最大的优先',
  },
  'prioritize_targets.rival.doneWhen': '您已确定要处理的 Prompt 及其顺序。',

  'analyze_competitor_citations.title': '查看哪些来源引用了 {competitor} 却未引用您',
  'analyze_competitor_citations.where': '引用',
  'analyze_competitor_citations.how.open':
    '打开 {q} 的回答{on}中提及 {competitor} 却未提及您的回答',
  'analyze_competitor_citations.how.openRival': '打开提及 {competitor} 却未提及您的回答',
  'analyze_competitor_citations.how.note':
    '记下它们引用的页面属于谁：媒体、评测网站、论坛，还是 {competitor} 自己',
  'analyze_competitor_citations.doneWhen': '您知道哪些来源引用了 {competitor} 却未引用您。',

  'identify_citation_gaps.title.sources': '找出 {sources} 提到 {competitor} 而未提到您的内容',
  'identify_citation_gaps.title': '找出引用 {competitor} 却从未引用您的来源',
  'identify_citation_gaps.where': '引用',
  'identify_citation_gaps.how.each': '在每个来源上，找到提及 {competitor} 的页面',
  'identify_citation_gaps.how.missing': '记下它们对 {competitor} 说了什么、而对您没有说的内容',
  'identify_citation_gaps.doneWhen': '对每个来源，您都掌握了提及 {competitor} 的页面及其内容。',

  'identify_target_sources.title': '选出要优先争取的来源，从 {source} 开始',
  'identify_target_sources.how.first': {
    other: '在提及 {competitor} 却未提及您的 {read} 条回答中，有 {n} 条引用了 {source}',
  },
  'identify_target_sources.how.firstAny':
    '在提及 {competitor} 却未提及您的回答中，{source} 被引用最多',
  'identify_target_sources.how.others': '然后是 {others}',
  'identify_target_sources.how.kind': '记下每个网站的类型：媒体、评测网站、论坛或参考资料',
  'identify_target_sources.doneWhen': '您已确定要处理的来源及其顺序。',

  'strengthen_reference_asset.title.page': '让 {page} 成为来源在 {q} 上可以引用的页面',
  'strengthen_reference_asset.title': '打造一个来源在 {q} 上可以引用的页面',
  'strengthen_reference_asset.how.sources': '补充 {sources} 引用 {competitor} 时所依据的事实和对比',
  'strengthen_reference_asset.how.facts': '补充他人可以引用的事实、数据和对比',
  'strengthen_reference_asset.how.public': '保持页面公开、及时更新且易于引用，然后发布',
  'strengthen_reference_asset.doneWhen.page': '{page} 上有来源可在 {q} 上引用的事实。',
  'strengthen_reference_asset.doneWhen': '您有一个页面包含来源可在 {q} 上引用的事实。',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    other: '在您的 Prompt 的 AI 回答中，有 {n} 条引用了 {site}，但没有一条提及您',
  },
  'source.figure.rival': {
    other:
      '在您的 Prompt 的 AI 回答中，有 {n} 条引用了 {site}：没有一条提及您，其中 {rivalOnly} 条提及了竞争对手',
  },
  'source.figure.rare': {
    other: '在您的 Prompt 的 AI 回答中，有 {n} 条引用了 {site}，其中 {withBrand} 条提及了您',
  },
  'source.rival': { other: '在引用 {site} 的最近 {read} 条回答中，有 {n} 条提及了 {competitor}' },
  'source.pages': { other: 'AI 在该网站引用最多的页面：{sitePages}' },

  'analyze_third_party_sources.title': '查看 AI 回答如何使用 {site}',
  'analyze_third_party_sources.how.prompts': '在 {list} 的回答中，阅读引用了该网站的回答',
  'analyze_third_party_sources.how.read': '阅读引用该网站的回答，以及它们从中引用了什么',
  'analyze_third_party_sources.how.others': { other: '然后对其余 {n} 个网站做同样的事' },
  'analyze_third_party_sources.doneWhen':
    '您知道 AI 引用了 {site} 的哪些页面，以及这些页面说了什么。',

  'identify_inclusion_path.title': '找到登上 {site} 的正当途径',
  'identify_inclusion_path.how.role.publication':
    '寻找该网站自己的渠道：投稿或客座文章页面、专家评论征集，或更正表单',
  'identify_inclusion_path.how.role.community':
    '找到回答所引用的帖子，以及品牌可以以自身名义回答的地方',
  'identify_inclusion_path.how.role.social':
    '找到 AI 在该平台引用的帖子和创作者，以及您可以就相同主题发布的内容',
  'identify_inclusion_path.how.role.review':
    '检查您在 {site} 上是否有品牌页面：认领或创建该页面，并按网站允许的方式请客户撰写评价',
  'identify_inclusion_path.how.role.reference':
    '了解它如何决定收录内容：您无法自行添加，但关于您的独立来源会有帮助',
  'identify_inclusion_path.how.role.any':
    '了解品牌如何登上该网站：品牌页面、投稿页面，或比较各种选择的页面',
  'identify_inclusion_path.how.rules': '开始之前，先阅读该网站关于品牌和自我推广的规则',
  'identify_inclusion_path.doneWhen': '您知道像您这样的品牌如何登上 {site}，以及它的规则。',

  'prepare_contribution.title': '准备要在 {site} 上添加的内容',
  'prepare_contribution.how.role.publication': '撰写专家评论或选题提案的草稿，加入只有您掌握的事实',
  'prepare_contribution.how.role.community': '为最重要的帖子撰写一条有帮助的回答草稿，并说明您是谁',
  'prepare_contribution.how.role.social': '撰写一篇先提供帮助、并清楚写出您品牌名称的帖子草稿',
  'prepare_contribution.how.role.review': '准备您的品牌页面：您做什么、面向谁、价格和截图',
  'prepare_contribution.how.role.reference': '收集报道您品牌的独立文章和评测',
  'prepare_contribution.how.role.any': '撰写您要添加的内容草稿，先让它对读者有用，再提及您',
  'prepare_contribution.how.prompt': '让它回答 {q}',
  'prepare_contribution.how.page': '用您的页面 {page} 作为支撑',
  'prepare_contribution.doneWhen': '您已为 {site} 准备好草稿。',

  'prepare_outreach.title': '准备您给 {site} 的请求',
  'prepare_outreach.how.what': '说明您要添加什么，以及它如何帮助该网站的读者',
  'prepare_outreach.how.page': '指出适合放入的页面：{sitePage}',
  'prepare_outreach.how.channel': '计划通过该网站自己的投稿页面或联系页面发送',
  'prepare_outreach.doneWhen': '您给 {site} 的请求已准备好发送。',

  'execute_outreach.title': '向 {site} 发送您的请求',
  'execute_outreach.how.channel': '通过该网站自己的投稿页面或联系页面发送',
  'execute_outreach.how.note': '记下发送日期和内容',
  'execute_outreach.doneWhen': '您给 {site} 的请求已发送。',

  'track_third_party_status.title': '跟进您给 {site} 的请求',
  'track_third_party_status.how.wait': '两周后再查看',
  'track_third_party_status.how.note': '记下您是被添加、被拒绝，还是被要求提供更多信息',
  'track_third_party_status.doneWhen': '您知道给 {site} 的请求进展如何。',

  'validate_third_party_presence.title': '检查引用 {site} 的回答现在是否提及您',
  'validate_third_party_presence.where': '引用',
  'validate_third_party_presence.how.wait': '登上 {site} 后等待两周',
  'validate_third_party_presence.how.compare': '与行动开启时进行对比：{figure}',
  'validate_third_party_presence.doneWhen': '至少有一条引用 {site} 的 AI 回答提及您。',

  'validate_third_party_citation.title': '检查引用 {site} 并提及您的回答是否变多',
  'validate_third_party_citation.where': '引用',
  'validate_third_party_citation.how.wait': '在 {site} 上做出更改后等待两周',
  'validate_third_party_citation.how.compare': '与行动开启时进行对比：{figure}',
  'validate_third_party_citation.doneWhen': '引用 {site} 并提及您的 AI 回答变多了。',
  'validate_third_party_citation.doneWhen.more': {
    other: '引用 {site} 并提及您的 AI 回答超过 {n} 条。',
  },

  'identify_target_sources.site.title': '选择要先处理的网站：{site}',
  'analyze_competitor_content.site.title': '查看 {site} 对 {competitor} 说了什么',
  'analyze_competitor_content.site.how.openPage': '打开 {sitePage}，找到提及 {competitor} 的位置',
  'analyze_competitor_content.site.how.open': '在 {site} 上找到提及 {competitor} 的页面',
  'analyze_competitor_content.site.how.list':
    '列出它们对 {competitor} 的描述：事实、对比、价格、评价',
  'analyze_competitor_content.site.how.keep': '留下您在那里也能做到的三点',
  'analyze_competitor_content.site.doneWhen':
    '您掌握了 {site} 对 {competitor} 说了、却没有对您说的三点内容。',
  'identify_citation_gaps.site.title': '找出 {site} 上遗漏您的页面',
  'identify_citation_gaps.site.how.each': '在每个页面上，记下它提及了哪些品牌，以及对它们说了什么',
  'identify_citation_gaps.site.doneWhen':
    '您知道 AI 引用了 {site} 的哪些页面却未提及您，以及这些页面提及了谁。',
  'strengthen_reference_asset.how.site': '补充 {site} 可以引用的事实、数据和对比',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    other: '{query} 在过去一周的 Google 搜索中获得 {impressions} 次展示和 {clicks} 次点击',
  },
  'search.position': '您的搜索结果平均排名为 {position}',
  'search.ctr': '搜索者中有 {ctr}% 点击了您的结果，而在这一排名通常约有 {expected}% 会点击',
  'search.decline': { other: '与前一周相比，点击次数从 {before} 次降至 {now} 次' },
  'search.prompt': '该查询对应您的 Prompt {prompt}',
  'search.figure.fanout': {
    other: 'AI 在回答您的 {n} 个 Prompt 时搜索了 {query}，但没有一条回答提及您',
  },
  'search.rival': {
    other: '在搜索过 {query} 的最近 {read} 条回答中，有 {n} 条提及了 {competitor}',
  },
  'search.others': '然后是 {queries}',
  'queries.more': { other: '{list} 及另外 {n} 个' },
  'search.others.count': { other: '然后是其余 {n} 个查询' },

  'analyze_gsc_demand.title': '查看用户在 Google 上如何搜索 {query}',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    '您知道 {query} 的搜索频率、您的结果被点击的频率，以及哪个 Prompt 在跟踪这个查询。',

  'analyze_gsc_ctr.title': '找出搜索 {query} 的用户很少点击您结果的原因',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search': '在 Google 上搜索 {query}，阅读您的结果的标题和描述',
  'analyze_gsc_ctr.how.compare':
    '将它们与排在您前面的结果进行对比：它们承诺了什么，而您的结果没有？',
  'analyze_gsc_ctr.doneWhen': '您知道要为 {query} 修改标题和描述中的哪些内容。',

  'map_queries_to_prompts.title': '将每个查询与跟踪它的 Prompt 对应起来',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query} 对应您的 Prompt {prompt}',
  'map_queries_to_prompts.how.none': '{query} 还没有对应的 Prompt：添加一个提出这个问题的 Prompt',
  'map_queries_to_prompts.how.rest': { other: '用同样的方式检查其余 {n} 个查询' },
  'map_queries_to_prompts.doneWhen': '每个查询都有一个在 AI 回答中跟踪它的 Prompt。',

  'validate_gsc.title': '检查 {query} 的 Google 点击次数',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': '更改上线后等待两周',
  'validate_gsc.how.compare': '与行动开启时进行对比：{figure}',
  'validate_gsc.doneWhen': '{query} 的点击次数保持不变或有所增长。',
  'validate_gsc.doneWhen.back': { other: '{query} 的点击次数恢复到每周 {clicksBefore} 次。' },
  'validate_gsc.doneWhen.ctr': '搜索 {query} 时点击您结果的用户超过 {ctr}%。',

  'analyze_fanout_gap.title': '查看 AI 搜索 {query} 时找到了什么',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'AI 在回答 {list} 时进行了这次搜索',
  'analyze_fanout_gap.how.pages': '打开这些回答，记下搜索找到的页面，以及其中是否有您的页面',
  'analyze_fanout_gap.doneWhen': '您知道 AI 为 {query} 找到了哪些页面，以及其中是否有您的页面。',

  'prioritize_targets.search.title': '从查询 {query} 开始',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': '您已确定要处理的查询及其顺序。',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country': '在 {region}，{now}% 的 AI 回答提及了您，而在 {best} 这一比例为 {before}%',
  'place.platformGap': '{platform} 在您 {now}% 的 Prompt 中提及或引用了您，而 {best} 为 {before}%',
  'place.platformFall': '{platform} 上周在 {before}% 的回答中提及了您，本周为 {now}%',
  'paid.figure': '您在该 Prompt 搜索字词上的 Google Ads 支出在过去 30 天内从 {before} 增至 {now}',
  'paid.clicks': {
    other: '这些广告获得了 {n} 次点击',
  },
  'paid.terms': '搜索字词：{terms}',
  'analyze_country_gap.title': '查看 AI 为何在 {region} 较少提及您',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts': '从 AI 在 {region} 回答时未提及您的 Prompt 开始：{list}',
  'analyze_country_gap.how.compare':
    '对比这些 Prompt 在 {region} 和 {bestRegion} 的回答：记下每条回答引用的来源和品牌',
  'analyze_country_gap.how.cited': '记下 {region} 的回答引用的来源和品牌',
  'analyze_country_gap.how.local': '检查您的页面是否面向 {region}：当地价格、配送、语言和示例',
  'analyze_country_gap.doneWhen': '您清楚 {region} 的回答引用了哪些您的页面未涵盖的内容。',
  'validate_country_visibility.title': '检查 AI 在 {region} 是否更常提及您',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': '更改上线后等待两周',
  'validate_country_visibility.how.compare': '与行动开启时进行对比：{figure}',
  'validate_country_visibility.doneWhen': '{region} 的 AI 回答提及您的频率高于行动开启时。',
  'validate_country_visibility.doneWhen.more': '{region} 的 AI 回答中提及您的比例超过 {rateNow}%。',
  'validate_platform_visibility.how.compare': '与行动开启时进行对比：{figure}',
  'review_paid_overlap.title': '审查您在 {paidPrompt} 上的 Google Ads 支出',
  'review_paid_overlap.where': '广告',
  'review_paid_overlap.how.check':
    'AI 回答已将您列在该 Prompt 的前列：检查广告是否带来了这些回答带不来的销售',
  'review_paid_overlap.how.decide': '降低出价或将这些字词暂停两周，并观察您的销售情况',
  'review_paid_overlap.doneWhen': '您已决定对 {paidPrompt} 的支出是保持、降低还是暂停。',
  'check_product_prices.title': '核对 {products} 的价格',
  'check_product_prices.where': '您的商店和产品 Feed',
  'check_product_prices.how.product': '{product}：AI 显示 {shown}，您的目录为 {price}',
  'check_product_prices.how.page': '打开产品页面，检查显示的价格和结构化数据中的价格是否与目录一致',
  'check_product_prices.how.feed': '在产品 Feed 或商家账户中核对同一价格，如已过时请重新读取',
  'check_product_prices.doneWhen': '产品页面、结构化数据和 Feed 为 {products} 给出相同价格。',
  'link_in_stock_products.title': '将 {products} 链接到有库存的产品',
  'link_in_stock_products.where': '售罄产品的页面',
  'link_in_stock_products.how.product':
    '{product}（7 天内 AI 回答：{n}）：添加指向有库存类似产品的链接',
  'link_in_stock_products.how.link':
    '{product}（7 天内 AI 回答：{n}）：添加指向以下产品的链接：{links}',
  'link_in_stock_products.how.back': '如果产品会补货，请在页面上注明时间，并在到货后立即更新 Feed',
  'link_in_stock_products.doneWhen': '{products} 的页面链接到有库存的产品，或该产品已恢复库存。',
};
