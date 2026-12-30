/** Concrete tasks' words in Japanese (en.js has the keys). */
export default {
  'quote.open': '「',
  'quote.close': '」',
  'list.separator': '、',
  'list.last': 'と',
  'subject.more': { other: '{q}と関連Prompt {n}件' },
  'engines.any': 'AI',
  on: '（{platforms}）',
  answers: '{q}に対するAIの回答{on}',

  'analyze_competitor_visibility.title':
    '{subject}で{competitor}が自社より先に挙げられている回答を確認する',
  'analyze_competitor_visibility.how.open': '{q}に対するAIの回答{on}を開く',
  'analyze_competitor_visibility.how.mark':
    '{competitor}が挙げられ、自社が挙げられていない回答に印を付ける',
  'analyze_competitor_visibility.how.pages': '{competitor}と並んで引用されているページをメモする',
  'analyze_competitor_visibility.doneWhen':
    '{q}に対する回答のうち、{competitor}が挙げられ自社が挙げられていないものを一覧にできる。',

  'analyze_ai_responses.title': '{subject}に対する{engines}の回答を読む',
  'analyze_ai_responses.how.open': '{q}に対する各回答{on}を開く',
  'analyze_ai_responses.how.brands': '各回答が挙げているブランドを順番どおりにメモする',
  'analyze_ai_responses.how.pages': '各回答が引用しているページをメモする',
  'analyze_ai_responses.doneWhen':
    '{q}に対する各回答が誰を挙げ、どのページを引用しているかを把握している。',

  'analyze_competitor_content.title.rivalPage':
    '{q}について、{competitor}の引用されたページ{rivalPage}と自社のページを比較する',
  'analyze_competitor_content.title':
    '{competitor}が{q}について公開している内容と自社のページを比較する',
  'analyze_competitor_content.how.openRivalPage': '{url}を開く',
  'analyze_competitor_content.how.openCited':
    '{q}でAIが{competitor}について引用しているページを開く',
  'analyze_competitor_content.how.list':
    'そのページが答えていて自社のページが答えていない内容を書き出す（事実、比較、価格、FAQ）',
  'analyze_competitor_content.how.keep': '自社のページに加える価値のある3つのポイントを残す',
  'analyze_competitor_content.doneWhen':
    '{competitor}が扱っていて自社のページが扱っていないポイントが3つ揃っている。',

  'analyze_citations.title': '{subject}でAIが引用しているページを一覧にする{cited}',
  'analyze_citations.how.open': '{subject}に対する回答の引用元を開く',
  'analyze_citations.how.whose':
    '引用されたページが自社のものか、競合のものか、第三者のものかをメモする',
  'analyze_citations.how.top': '最も多く引用されているページの内容をメモする',
  'analyze_citations.doneWhen':
    'どのページが引用され、誰のものか、自社のページが含まれているかを把握している。',

  'identify_content_gaps.title.page': '{subject}に答えるために{page}に足りないものを見つける',
  'identify_content_gaps.title': '{subject}に答えるためにサイトに足りないものを見つける',
  'identify_content_gaps.how.ask': '購入者の立場で{q}を問い、その中に含まれる疑問をメモする',
  'identify_content_gaps.how.check.page': 'そのうち{page}が答えているものを確認する',
  'identify_content_gaps.how.check': 'そのうち自社のページが答えているものを確認する',
  'identify_content_gaps.how.list': 'サイト内のどのページもまだ答えていないものを書き出す',
  'identify_content_gaps.doneWhen':
    '{q}に含まれる疑問のうち、サイトが答えていないものの短いリストがある。',
  // A page action with no prompt mapped to its pages (AC queue 1b); en.js describes the values.
  'identify_content_gaps.pages.title': '{pages}で答えられていない疑問を見つける',
  'identify_content_gaps.pages.how.checks':
    '{first}のサイト監査結果で、次のチェックが見つけた内容を読む：{checks}',
  'identify_content_gaps.pages.how.audit':
    '{first}のサイト監査結果で、コンテンツのチェックが見つけた内容を読む',
  'identify_content_gaps.pages.how.list':
    '各ページが答えるべきなのに答えていない疑問を書き出し、他のページにも同じ対応をする',
  'identify_content_gaps.pages.doneWhen': '{pages}のそれぞれで答えるべき疑問がわかっている。',

  'optimize_content.pageOnly.title': 'AIが引用できるように{page}を更新する',
  'optimize_content.pageOnly.how.open': '{url}を開く',
  'optimize_content.pageOnly.how.answer': 'ページの主な問いに対する2文の直接的な回答を冒頭に置く',
  'optimize_content.pageOnly.how.faq': '購入者がよく尋ねる質問で短いFAQを追加する',
  'optimize_content.pageOnly.how.publish': '変更を公開する',
  'optimize_content.pageOnly.doneWhen': '{page}が直接的な回答で始まり、FAQが公開されている。',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'AIが引用できるように{pages}を更新する',
  'optimize_content.pages.how.first': '{first}を開き、そのページが扱う問いに最初の2文で答える',
  'optimize_content.pages.how.others': '他のページにも同じ対応をしてから、変更を公開する',
  'optimize_content.pages.doneWhen': '{pages}のそれぞれが直接的な回答で始まり、FAQがある。',
  'optimize_content.title.page': '{subject}に答えるよう{page}を更新する',
  'optimize_content.title': '{subject}に答えるべきページを更新する',
  'optimize_content.how.answer': 'ページの最初の段落に{q}への直接的な回答を追加する',
  'optimize_content.how.faq':
    '引用されているページにあり自社のページにない事実を、短いFAQとして追加する',
  'optimize_content.how.compare': '{competitor}と比べた自社の違いをはっきり書く',
  'optimize_content.how.publish': '変更を公開する',
  'optimize_content.doneWhen.page': '{page}が最初の段落で{q}に答えており、変更が公開されている。',
  'optimize_content.doneWhen': 'ページが最初の段落で{q}に答えており、変更が公開されている。',

  'refresh_content.title.subject': '{subject}に向けて{page}を刷新する',
  'refresh_content.title': '{page}を刷新する',
  'refresh_content.how.open': '{url}を開く',
  'refresh_content.how.facts': '古くなった事実、価格、日付を更新する',
  'refresh_content.how.answer': '{q}への直接的な回答を追加する',
  'refresh_content.how.changes': '公開後に変わった点を追加する',
  'refresh_content.how.publish': '新しい「更新日」を付けて公開する',
  'refresh_content.doneWhen': '{page}に今年の事実と新しい「更新日」が表示されている。',

  'create_content_brief.title.work': '{work}の構成案を作る',
  'create_content_brief.title': '{subject}に答える新しいページの構成案を作る',
  'create_content_brief.how.prompt': '最初に、答えるPromptを明記する：{q}',
  'create_content_brief.how.questions':
    'AIの回答と引用されているページから、答えるべき質問を書き出す',
  'create_content_brief.how.competitor':
    '{competitor}のページが扱っている内容をメモし、それ以上に充実させる',
  'create_content_brief.how.beat': '上回るべきページをメモする',
  'create_content_brief.doneWhen':
    '構成案に、Prompt、答えるべき質問、上回るべきページが明記されている。',

  'create_content_draft.title.work': '{work}の下書きを書く',
  'create_content_draft.title': '{subject}に答える新しいページの下書きを書く',
  'create_content_draft.how.brief': '構成案に沿って書く',
  'create_content_draft.how.answer': '最初の段落で{q}に答える',
  'create_content_draft.how.faq': '関連する質問について短いFAQを追加する',
  'create_content_draft.doneWhen':
    '下書きが最初の段落で{q}に答えており、公開できる状態になっている。',

  'strengthen_entity_content.title': '{subject}で提供しているものをページで明確に伝える',
  'strengthen_entity_content.where': '会社概要ページと製品ページ',
  'strengthen_entity_content.how.check':
    '会社概要ページと製品ページが、{q}で提供しているものをどう説明しているか確認する',
  'strengthen_entity_content.how.same': 'すべてのページで同じブランド名、カテゴリー、主張を使う',
  'strengthen_entity_content.how.facts':
    'AIの回答が他社について繰り返し、自社については省いている事実を追加する',
  'strengthen_entity_content.doneWhen':
    '会社概要ページと製品ページが、{q}で提供しているものを同じ言葉で示している。',

  'add_internal_links.title': '関連ページから{page}へリンクする',
  'add_internal_links.how.find.subject': '{subject}に関する自社ページを2〜3件見つける',
  'add_internal_links.how.find': '同じテーマの自社ページを2〜3件見つける',
  'add_internal_links.how.link':
    'それぞれに、何に答えるページかがわかる言葉で{page}へのリンクを追加する',
  'add_internal_links.doneWhen': '少なくとも2つの関連ページが{page}にリンクしている。',
  // Related pages by path, and several pages at once (AC queue 1b); en.js describes the values.
  'add_internal_links.how.from': '同じテーマの自社ページから始める：{from}',
  'add_internal_links.pages.title': '関連ページから{pages}へリンクする',
  'add_internal_links.pages.how.find': '{first}と同じテーマの自社ページを2〜3件見つける',
  'add_internal_links.pages.how.each': '他の各ページにも同じ対応をする',
  'add_internal_links.pages.doneWhen':
    '{pages}のそれぞれに、少なくとも2つの関連ページがリンクしている。',

  'publish_content.title.page': '{page}の更新を公開する',
  'publish_content.title.work': '{work}を公開する',
  'publish_content.title': '{subject}に答えるページを公開する',
  'publish_content.how.publish': '変更を公開する',
  'publish_content.how.check': '公開中のページを開き、新しいテキストがあることを確認する',
  'publish_content.doneWhen.page': '{page}に新しいテキストが公開されている。',
  'publish_content.doneWhen': '新しいページが公開されている。',

  'validate_ai_visibility.title': '{subject}で{engines}が自社を挙げているか確認する',
  'validate_ai_visibility.how.open': '次回以降の実行後に、{q}に対する回答を開く',
  'validate_ai_visibility.how.note': '現在どのプラットフォームで自社が挙げられているかメモする',
  'validate_ai_visibility.doneWhen':
    '{q}に対して自社を挙げる回答が、アクション開始時より増えている。',

  'validate_competitive_gap.title': '{subject}での{competitor}との差を確認する',
  'validate_competitive_gap.how.open': '次回以降の実行後に、{q}に対する回答を開く',
  'validate_competitive_gap.how.count':
    '{competitor}を挙げている回答と、自社を挙げている回答を数える',
  'validate_competitive_gap.doneWhen':
    '{q}に対する回答で、自社が{competitor}と同じ数だけ挙げられている。',

  'validate_platform_visibility.title.subject': '{subject}で{platform}が自社を挙げているか確認する',
  'validate_platform_visibility.title': '{platform}が再び自社を挙げているか確認する',
  'validate_platform_visibility.where.subject': '{q}に対する{platform}の回答',
  'validate_platform_visibility.how.open': '次回以降の実行後に、{platform}の回答を開く',
  'validate_platform_visibility.how.note': '自社が挙げられているかメモする',
  'validate_platform_visibility.doneWhen.subject':
    '{platform}が{q}で、低下前と同じ頻度で自社を挙げている。',
  'validate_platform_visibility.doneWhen': '{platform}が低下前と同じ頻度で自社を挙げている。',

  'validate_citations.title': '{subject}でAIが{page}を引用しているか確認する',
  'validate_citations.how.open': '次回以降の実行後に、{subject}に対する回答の引用元を開く',
  'validate_citations.how.look': '{page}を探す',
  'validate_citations.doneWhen': '{q}に対する回答の少なくとも1つが{page}を引用している。',

  'validate_mentions.title': '{subject}に対する回答で再び自社が挙げられているか確認する',
  'validate_mentions.how.open': '次回以降の実行後に、{q}に対する回答を開く',
  'validate_mentions.how.note': '自社が挙げられているかメモする',
  'validate_mentions.doneWhen': '{q}に対する回答で再び自社が挙げられている。',

  'measure_action_outcome.title': '{subject}での成果を測定する',
  'measure_action_outcome.how.wait': '変更後、2週間分の実行を待つ',
  'measure_action_outcome.how.compare': 'これらのPromptでの可視性を、アクション開始時と比較する',
  'measure_action_outcome.doneWhen': 'これらのPromptでの可視性が、アクション開始時より高い。',

  'analyze_prompt_gap.title': '{subject}に対する回答に自社が出てこない理由を確認する',
  'analyze_prompt_gap.how.open': '{q}に対する回答{on}を開く',
  'analyze_prompt_gap.how.note': '自社の代わりに挙げられているブランドとページをメモする',
  'analyze_prompt_gap.doneWhen':
    '{q}に対する回答が自社の代わりに誰を挙げ、どのページを引用しているかを把握している。',

  'map_prompts_to_content.title': '{subject}に答えるページを選ぶ',
  'map_prompts_to_content.how.search': '{q}に関するページをサイト内で探す',
  'map_prompts_to_content.how.pick': '質問に最も近いページを選ぶか、合うページがないことをメモする',
  'map_prompts_to_content.doneWhen':
    '{q}に答えるページが1つ選ばれているか、新しいページが必要だとわかっている。',

  'analyze_visibility_change.title': '{subject}に対する回答で何が変わったかを確認する',
  'analyze_visibility_change.how.compare': '{q}に対する今週の回答を先週の回答と比較する',
  'analyze_visibility_change.how.note':
    '追加されたもの・外れたもの、現在引用されているページをメモする',
  'analyze_visibility_change.doneWhen': '{q}に対する回答で何が、なぜ変わったかを説明できる。',

  'analyze_mention_context.title': '{subject}に対する回答のうち、自社を挙げなくなったものを読む',
  'analyze_mention_context.how.open': '{q}に対する回答{on}を開く',
  'analyze_mention_context.how.note':
    '自社の代わりに挙げられている相手と、引用されているページをメモする',
  'analyze_mention_context.doneWhen':
    '{q}に対する回答が自社の代わりに誰を挙げているかを把握している。',

  'analyze_platform_gap.title.subject': '{subject}で{platform}が自社を挙げなくなった理由を確認する',
  'analyze_platform_gap.title': '{platform}が自社を挙げなくなった箇所を確認する',
  'analyze_platform_gap.where.subject': '{q}に対する{platform}の回答',
  'analyze_platform_gap.how.open.subject': '{q}に対する{platform}の回答を開く',
  'analyze_platform_gap.how.open': '{platform}の回答を開く',
  'analyze_platform_gap.how.compare': 'まだ自社を挙げている別のプラットフォームの回答と比較する',
  'analyze_platform_gap.how.pages': 'それぞれが引用しているページをメモする',
  'analyze_platform_gap.doneWhen':
    '{platform}が自社のページの代わりにどのページを引用しているかを把握している。',

  'identify_target_pages.title.page': '{subject}で勝っているページが{page}であることを確認する',
  'identify_target_pages.title': '{subject}で勝っている自社ページを見つける',
  'identify_target_pages.how.open': '{subject}に対する回答の引用元を開く',
  'identify_target_pages.how.find':
    '自社ページのうち引用されているもの、または引用に最も近いものを見つける',
  'identify_target_pages.doneWhen': '{q}に向けて強化する1ページが決まっている。',

  'analyze_winning_pages.title': '{subject}でAIが引用しているページの共通点を確認する',
  'analyze_winning_pages.how.open': '{subject}に対する回答で引用されているページを開く',
  'analyze_winning_pages.how.note': '共通点をメモする（直接的な回答、リスト、表、日付など）',
  'analyze_winning_pages.doneWhen': '引用されているページに共通する2〜3の要素がわかっている。',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2); en.js describes the values.
  'prompts.more': { other: '{list}ほか{n}件' },
  'path.guides': 'guides',
  'path.compare': 'compare',
  'path.glossary': 'glossary',
  'path.help': 'help',
  'path.resources': 'resources',
  'newPage.where': '新しいページ · 推奨URL {path}',
  'newPage.why': 'これらのPromptに答える自社ページは、まだない。',
  'newPage.why.closest':
    'これらのPromptに答える自社ページは、まだない。最も近いのは{closest}なので、まずそれを確認する。',
  'newPage.why.folder': 'サイトでは、このようなページを{folder}以下に置いている。',

  'analyze_topic_gap.title': '{topic}のPromptのうち、自社が挙げられていないものを確認する',
  'analyze_topic_gap.where': 'このアクションの「影響対象」タブ内の{topic}',
  'analyze_topic_gap.how.open':
    '各Promptについて、プラットフォームごとに自社が表示された日数を見る',
  'analyze_topic_gap.how.cited': '自社の代わりに引用されているサイトをメモする',
  'analyze_topic_gap.how.mark': '自社が一度も表示されていないPromptに印を付ける',
  'analyze_topic_gap.doneWhen':
    '{topic}のPromptのうち自社が挙げられていないものと、代わりに引用されている相手を把握している。',

  'cluster_prompts.title': '{subject}を、問われている質問ごとにまとめる',
  'cluster_prompts.how.group': '1つの回答でカバーできるPromptをまとめる：{list}',
  'cluster_prompts.how.heading': 'グループごとに、ページ上の見出しを1つ付ける',
  'cluster_prompts.doneWhen': { other: '{n}件のPromptが、それぞれ1つの見出しの下に収まっている。' },

  'identify_new_content_need.title': '{subject}に答える自社ページがないことを確認する',
  'identify_new_content_need.how.closest':
    '最も近い自社ページである{closestUrl}を開き、{q}に答えているか確認する',
  'identify_new_content_need.how.search': '{q}に答えるページをサイト内で探す',
  'identify_new_content_need.how.instead':
    '答えているページがあれば、新しいページを書く代わりにそのページを更新する',
  'identify_new_content_need.doneWhen.path':
    '{path}に新しいページを作ることが確定しているか、代わりに既存のページが選ばれている。',
  'identify_new_content_need.doneWhen':
    '新しいページを作ることが確定しているか、代わりに既存のページが選ばれている。',

  'create_content_brief.title.newPage': '{subject}に向けて、新しいページ{path}の構成案を作る',
  'create_content_brief.how.headings': '各Promptを見出しにする：{list}',
  'create_content_brief.how.structure.comparison':
    'これらのPromptが尋ねている選択肢を比較する表を計画する',
  'create_content_brief.how.structure.best_of':
    '順位付きのリストを計画し、それぞれに選んだ理由を1行添える',
  'create_content_brief.how.structure.guide': '手順を順番どおりに、1手順につき見出し1つで計画する',
  'create_content_brief.how.structure.definition': '冒頭に2文の定義を置き、その後に詳細を続ける',
  'create_content_brief.how.structure.buying_guide':
    '選び方を基準ごとに計画し、基準ごとに合う製品を挙げる',

  'create_content_draft.how.answerEach': '各見出しの下で、冒頭の80〜120字でそのPromptに答える',
  'create_content_draft.how.proof.ecommerce':
    '各Promptに合う製品を、価格と決め手になる特徴とともに示す',
  'create_content_draft.how.proof.b2b':
    '各回答が誰向けか、費用はどのくらいかを書き、顧客事例を1つ添える',
  'create_content_draft.how.proof.b2c': '費用、利用できる場所、予約または申し込みの方法を書く',
  'create_content_draft.how.proof.app': 'アプリ内の各手順を、スクリーンショット付きで示す',
  'create_content_draft.how.proof.none': '各回答を、事実、数字、または例で裏付ける',
  'create_content_draft.doneWhen.newPage':
    '{path}の下書きが、{list}にそれぞれ専用の見出しの下で答えている。',
  'create_content_draft.doneWhen.list':
    '下書きが{list}にそれぞれ専用の見出しの下で答えており、公開できる状態になっている。',

  'add_internal_links.newPage.title': '{closest}から新しいページ{path}へリンクする',
  'add_internal_links.newPage.how.open': '{closestUrl}を開く',
  'add_internal_links.newPage.how.link': '{topic}を表す言葉に、{path}へのリンクを追加する',
  'add_internal_links.newPage.doneWhen': '{closest}が{path}にリンクしている。',

  'publish_content.title.newPage': '{path}を公開する',
  'publish_content.how.track': { other: 'このページの{n}件のPromptの追跡を続ける' },
  'publish_content.doneWhen.newPage': '{path}が公開され、{list}に答えている。',

  'optimize_content.how.answerEach': '{list}のそれぞれに専用の見出しを立て、その冒頭の文で答える',

  'validate_topic_sov.title': '変更後に、{topic}のPromptを再確認する',
  'validate_topic_sov.where': 'このアクションの「影響対象」タブ内の{topic}',
  'validate_topic_sov.how.wait': 'ページの公開後、2週間分の実行を待つ',
  'validate_topic_sov.how.compare':
    '各Promptについて、プラットフォームごとに自社が表示された日数を現在と比較する',
  'validate_topic_sov.doneWhen':
    '{topic}のPromptで自社が表示される頻度が、アクション開始時より高くなっている。',

  // The technical and Site Audit tasks (AC queue 1); en.js describes the values.
  'pages.more': { other: '{list}ほか{n}ページ' },
  'identify_target_pages.pages.title': '対象ページを確定する：{pages}',
  'identify_target_pages.pages.how.open': '{pages}を開く',
  'identify_target_pages.pages.how.age': { other: '最も古いページの最終更新は{n}日前' },
  'identify_target_pages.pages.how.drop':
    'すでに存在しないページや、重要でなくなったページを除外する',
  'identify_target_pages.pages.doneWhen': '変更するページのリストがある。',

  'analyze_site_audit.title': '{pages}のサイト監査結果を開く',
  'analyze_site_audit.where': 'サイト監査（ページごと）',
  'analyze_site_audit.how.open': '{first}の最新の監査を開き、続けて他の各ページの監査を開く',
  'analyze_site_audit.how.checks': '次の各チェックがどこで不合格になっているかをメモする：{checks}',
  'analyze_site_audit.how.list': '不合格の各チェックと、それが不合格になっているページをメモする',
  'analyze_site_audit.doneWhen': '{pages}のそれぞれで何が不合格かを把握している。',

  'prioritize_targets.pages.title': '{pages}を重要な順に並べる',
  'prioritize_targets.pages.how.visits':
    'AIの回答が引用している、または訪問を送っているページから始める',
  'prioritize_targets.pages.how.checks': '次に、不合格のチェックが最も多いページに取り組む',
  'prioritize_targets.pages.doneWhen': '{pages}に取り組む順番が決まっている。',

  'fix_technical_issue.title': '{pages}で不合格のチェックを修正する',
  'fix_technical_issue.how.checks': '{first}から始めて、{checks}を修正する',
  'fix_technical_issue.how.each': '{first}から始めて、各ページの監査を開き、不合格の項目を修正する',
  'fix_technical_issue.how.live': '変更を公開する',
  'fix_technical_issue.doneWhen': '{pages}で修正が公開されている。',

  'fix_crawler_access.title.bots': '{bots}が{pages}をクロールできるようにする',
  'fix_crawler_access.title': 'AIクローラーが{pages}にアクセスできるようにする',
  'fix_crawler_access.how.robots': '{robots}で、{bots}に対するDisallowルールを削除する',
  'fix_crawler_access.how.robotsAny': '{robots}にAIクローラーを締め出すルールがないか確認する',
  'fix_crawler_access.how.firewall':
    'ファイアウォールまたはCDNの管理者に、{firewall}を通すよう依頼する',
  'fix_crawler_access.how.check': 'ログインせずに{first}を開き、読み込まれることを確認する',
  'fix_crawler_access.doneWhen.bots': '{bots}が{pages}をクロールできる。',
  'fix_crawler_access.doneWhen': 'AIクローラーが{pages}にアクセスできる。',

  'fix_structured_data.title': '{pages}の構造化データを修正する',
  'fix_structured_data.how.types': 'ページにある{types}のマークアップを残し、有効な状態にする',
  'fix_structured_data.how.add':
    '各ページが何かを示すJSON-LDを追加する（Organization、Product、Article、FAQPageなど）',
  'fix_structured_data.how.checks': 'サイト監査が指摘している項目を修正する：{checks}',
  'fix_structured_data.how.test': 'Google のリッチリザルト テストで{first}をテストする',
  'fix_structured_data.doneWhen': '{pages}のすべてに有効な構造化データがある。',

  'fix_canonical.title': '{pages}のcanonicalタグを修正する',
  'fix_canonical.how.missing': '{first}に、{firstUrl}を指すcanonicalタグを追加する',
  'fix_canonical.how.invalid':
    '{first}のcanonicalタグの形式が正しくない：{firstUrl}を指すようにする',
  'fix_canonical.how.other_host':
    '{first}のcanonicalタグが別サイトの{canonical}を指している：{firstUrl}を指すようにする',
  'fix_canonical.how.redirect.to':
    '{first}のcanonicalタグがリダイレクトを指している：最終的なリダイレクト先の{to}を指すようにする',
  'fix_canonical.how.redirect':
    '{first}のcanonicalタグがリダイレクトを指している：最終的なリダイレクト先のページを指すようにする',
  'fix_canonical.how.noindex':
    '{first}のcanonicalタグがnoindexのページ{canonical}を指している：{firstUrl}を指すようにする',
  'fix_canonical.how.not_found':
    '{first}のcanonicalタグが存在しない{canonical}を指している：{firstUrl}を指すようにする',
  'fix_canonical.how.error_status':
    '{first}のcanonicalタグがエラーを返す{canonical}を指している：{firstUrl}を指すようにする',
  'fix_canonical.how.point': '{first}のcanonicalタグが{firstUrl}を指すようにする',
  'fix_canonical.how.others': '他のページのcanonicalタグも同じように確認する',
  'fix_canonical.doneWhen':
    '{pages}のそれぞれが、自身または所属する公開中のページをcanonicalとして指定している。',

  'fix_broken_target.title': '読み込めない引用ページを修正する：{pages}',
  'fix_broken_target.how.status': '{first}にアクセスしたAIの訪問者には{status}が返されている',
  'fix_broken_target.how.redirect':
    '{first}を、最も近い正常なページである{redirect}にリダイレクトする',
  'fix_broken_target.how.restore': '{first}を復元するか、最も近い正常なページにリダイレクトする',
  'fix_broken_target.how.others': '他のページにも同じ対応をする',
  'fix_broken_target.doneWhen':
    '{pages}のそれぞれが読み込めるか、正常なページにリダイレクトされる。',

  'analyze_entity_signals.title': '{pages}が自社ブランドをどう説明しているか確認する',
  'analyze_entity_signals.how.open': '{first}を開き、自社ブランドについて書かれている内容を読む',
  'analyze_entity_signals.how.compare': 'ブランド名、説明、リンクを会社概要ページと比較する',
  'analyze_entity_signals.how.note': '欠けている点や、異なる内容をメモする',
  'analyze_entity_signals.doneWhen': '{pages}で変更すべき点のリストがある。',

  'analyze_internal_links.title': '他の自社ページから{pages}へのリンク数を数える',
  'analyze_internal_links.how.count': { other: '{first}の内部リンクは{n}件' },
  'analyze_internal_links.how.find': 'まだこれらのページにリンクしていない関連ページを見つける',
  'analyze_internal_links.how.from':
    '同じテーマの自社ページが{first}にリンクしているかを確認する：{from}',
  'analyze_internal_links.doneWhen': '{pages}のそれぞれにリンクすべきページがわかっている。',

  'validate_technical_fix.title': '{pages}でサイト監査を再実行する',
  'validate_technical_fix.where': 'サイト監査',
  'validate_technical_fix.how.wait': '変更が公開されたら、各ページを再度監査する',
  'validate_technical_fix.how.checks': '次のチェックに合格するようになったか確認する：{checks}',
  'validate_technical_fix.doneWhen': '{pages}で、不合格だった項目が合格している。',

  // The AI traffic tasks (AC queue 2); en.js describes the values.
  'analyze_ai_traffic.title': '{pages}へのAI経由の訪問を確認する',
  'analyze_ai_traffic.where': 'AIリファラルトラフィック',
  'analyze_ai_traffic.how.fell': '{first}へのAI経由の訪問が{before}件から{now}件に減った',
  'analyze_ai_traffic.how.rose': '{first}へのAI経由の訪問が{before}件から{now}件に増えた',
  'analyze_ai_traffic.how.visits': { other: '{first}への直近2週間のAI経由の訪問は{n}件' },
  'analyze_ai_traffic.how.sources': '大半は{sources}からの訪問',
  'analyze_ai_traffic.how.others': '他のページも同じように推移したか確認する',
  'analyze_ai_traffic.doneWhen':
    '{pages}へのAI経由の訪問がどう変化し、どこから来ているかを把握している。',

  'analyze_ga4_outcomes.title': 'AI経由の訪問者が{pages}で何をしているかを確認する',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{first}へのAI経由の訪問のうち、エンゲージメントのあったセッションは{engaged}%（サイト全体では{siteEngaged}%）',
  'analyze_ga4_outcomes.how.key': {
    other:
      '{first}ではAI経由の訪問からキーイベントが{n}件発生：100訪問あたり{keyRate}件（サイト全体では{siteKeyRate}件）',
  },
  'analyze_ga4_outcomes.how.path':
    'AI経由の訪問者がどこで離脱し、最初に何をクリックしているかをメモする',
  'analyze_ga4_outcomes.doneWhen': '{pages}でAI経由の訪問者がどこで止まっているかを把握している。',

  'improve_cta_path.title': 'AI経由の訪問者に{pages}で明確な次のステップを示す',
  'improve_cta_path.how.top':
    '{first}の上部に、訪問者の次のステップ（商品、料金、登録など）へのリンクを置く',
  'improve_cta_path.how.rate':
    'サイト全体の100訪問あたり{siteKeyRate}件のキーイベントを目標にする：{first}は{keyRate}件',
  'improve_cta_path.how.others': '他のページにも同じ対応をする',
  'improve_cta_path.doneWhen': '{pages}のそれぞれが、AI経由の訪問者に次に進む先を示している。',

  'validate_ai_traffic.title': '{pages}へのAI経由の訪問を再確認する',
  'validate_ai_traffic.where': 'AIリファラルトラフィック',
  'validate_ai_traffic.how.compare': { other: '{first}の現在のAI経由の訪問数（{n}件）と比較する' },
  'validate_ai_traffic.how.wait': '変更が公開されてから2週間待つ',
  'validate_ai_traffic.doneWhen': '{pages}へのAI経由の訪問が現在より増えている。',

  'validate_ga4.title': '{pages}へのAI経由の訪問によるキーイベントを再確認する',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': { other: '{first}の現在のキーイベント数（{n}件）と比較する' },
  'validate_ga4.how.wait': '変更が公開されてから2週間待つ',
  'validate_ga4.doneWhen': '{pages}へのAI経由の訪問によるキーイベントが現在より増えている。',

  'review_link_plan.title': '{linkSource}から始めて、提案されたリンクを確認する',
  'review_link_plan.how.pair': '{linkSource}に{linkTarget}へのリンクを追加する',
  'review_link_plan.how.anchor': '{anchor}のようなリンクテキストを使う',
  'review_link_plan.how.reason.sells': '{linkTarget}は売上が発生するページ',
  'review_link_plan.how.reason.converts':
    '{linkTarget}は、ほとんどの自社ページより訪問をキーイベントにつなげている',
  'review_link_plan.how.reason.sales_page': '{linkTarget}は料金ページなど、販売につながるページ',
  'review_link_plan.how.reason.new_page': '{linkTarget}は新しいページで、AIからの訪問はまだない',
  'review_link_plan.how.others': {
    other: '他に提案された{n}件のリンクも同じように確認し、合わないものは外す',
  },
  'review_link_plan.doneWhen': '提案されたリンクのうち合うものを残し、残りを外している。',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    other: 'AIの回答での言及数は{competitor}が{them}件、自社が{you}件',
  },
  'rival.figure.cited': { other: '{competitor}は{them}件の回答で引用され、自社は{you}件' },
  'rival.figure.rose': { other: '{competitor}の言及数が{before}件から{now}件に増えた' },
  'rival.figure.surge': '{competitor}の可視性スコアが1週間で{before}から{now}に上がった',
  'rival.figure.crossed': '{competitor}の可視性スコアは{them}で、自社の{you}を上回っている',
  'rival.lead': '{leadQ}に対する回答{leadOn}では、{competitor}の平均掲載順位は{them}、自社は{you}',
  'rival.lead.absent':
    '{leadQ}に対する回答{leadOn}では、{competitor}の平均掲載順位は{them}で、自社は挙げられていない',
  'rival.sources': {
    other: '{competitor}が挙げられ自社が挙げられていない回答で最も多く引用されているのは{sources}',
  },
  'rival.cited':
    '{competitor}のページ{rivalPage}が、{day}に自社のPromptに対する回答で初めて引用された',
  'rival.changed': '{competitor}が{day}に{rivalPage}を変更した',
  'rival.changed.checks': '{competitor}が{day}に{rivalPage}を変更し、次を追加した：{checks}',

  'analyze_competitor_visibility.title.rival':
    '{competitor}が自社より先に挙げられている箇所を確認する',
  'analyze_competitor_visibility.where': '競合他社',
  'analyze_competitor_visibility.how.prompts':
    '{competitor}が挙げられ、自社が挙げられていないPromptを開く',
  'analyze_competitor_visibility.doneWhen.rival':
    '{competitor}が挙げられ、自社が挙げられていないPromptを一覧にできる。',

  'analyze_competitor_content.title.rival': 'AIが{competitor}について引用しているページを読む',
  'analyze_competitor_content.title.rivalPageOnly':
    '{competitor}の引用されたページ{rivalPage}を読む',
  'analyze_competitor_content.where': '競合他社',
  'analyze_competitor_content.how.openRival': 'AIが{competitor}について引用しているページを開く',

  'validate_competitive_gap.title.rival': '{competitor}との差をもう一度確認する',
  'validate_competitive_gap.where': '競合他社',
  'validate_competitive_gap.how.wait': '変更が公開されてから2週間待つ',
  'validate_competitive_gap.how.compare': 'アクション開始時と比較する：{figure}',
  'validate_competitive_gap.doneWhen.rival':
    '自社が{competitor}と同じかそれ以上の頻度で挙げられている。',

  'prioritize_targets.rival.title': '{competitor}のリードが最も大きい{leadQ}から始める',
  'prioritize_targets.rival.where': '競合他社',
  'prioritize_targets.rival.how.others': {
    other: '続いて、この競合がリードしている残り{n}件のPromptに、リードの大きい順に取り組む',
  },
  'prioritize_targets.rival.doneWhen': '取り組むPromptの順番が決まっている。',

  'analyze_competitor_citations.title':
    '{competitor}を引用し、自社を引用していない情報源を確認する',
  'analyze_competitor_citations.where': '引用',
  'analyze_competitor_citations.how.open':
    '{q}に対する回答{on}のうち、{competitor}が挙げられ自社が挙げられていないものを開く',
  'analyze_competitor_citations.how.openRival':
    '{competitor}が挙げられ、自社が挙げられていない回答を開く',
  'analyze_competitor_citations.how.note':
    '引用されているページが誰のものかをメモする：メディア、レビューサイト、フォーラム、または{competitor}自身',
  'analyze_competitor_citations.doneWhen':
    '{competitor}を引用し、自社を引用していない情報源を把握している。',

  'identify_citation_gaps.title.sources':
    '{sources}が{competitor}について述べていて、自社については述べていないことを見つける',
  'identify_citation_gaps.title':
    '{competitor}を引用し、自社を一度も引用していない情報源を見つける',
  'identify_citation_gaps.where': '引用',
  'identify_citation_gaps.how.each': 'それぞれで、{competitor}を挙げているページを見つける',
  'identify_citation_gaps.how.missing':
    'それらのページが{competitor}について述べていて、自社については述べていないことをメモする',
  'identify_citation_gaps.doneWhen':
    '情報源ごとに、{competitor}を挙げているページとその内容を把握している。',

  'identify_target_sources.title': '最初に獲得する情報源を、{source}から順に選ぶ',
  'identify_target_sources.how.first': {
    other:
      '{source}は、{competitor}が挙げられ自社が挙げられていない{read}件の回答のうち{n}件で引用されている',
  },
  'identify_target_sources.how.firstAny':
    '{competitor}が挙げられ自社が挙げられていない回答で最も多く引用されているのは{source}',
  'identify_target_sources.how.others': '続いて{others}',
  'identify_target_sources.how.kind':
    '各サイトの種類をメモする：メディア、レビューサイト、フォーラム、またはリファレンス',
  'identify_target_sources.doneWhen': '取り組む情報源の順番が決まっている。',

  'strengthen_reference_asset.title.page': '{page}を、情報源が{q}について引用できるページにする',
  'strengthen_reference_asset.title': '情報源が{q}について引用できるページを1つ作る',
  'strengthen_reference_asset.how.sources':
    '{sources}が{competitor}を引用する根拠になっている事実や比較を追加する',
  'strengthen_reference_asset.how.facts': '他者が引用できる事実、数値、比較を追加する',
  'strengthen_reference_asset.how.public': '誰でも閲覧でき、最新で、引用しやすい状態にして公開する',
  'strengthen_reference_asset.doneWhen.page': '{page}に、情報源が{q}について引用できる事実がある。',
  'strengthen_reference_asset.doneWhen':
    '自社のページの1つに、情報源が{q}について引用できる事実がある。',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    other:
      '{site}は自社のPromptに対するAIの回答{n}件で引用されているが、自社を挙げている回答はない',
  },
  'source.figure.rival': {
    other:
      '{site}は自社のPromptに対するAIの回答{n}件で引用されているが、自社を挙げている回答はなく、{rivalOnly}件では競合が挙げられている',
  },
  'source.figure.rare': {
    other:
      '{site}は自社のPromptに対するAIの回答{n}件で引用されており、そのうち自社が挙げられているのは{withBrand}件',
  },
  'source.rival': {
    other: '{site}を引用している最新の回答{read}件のうち、{n}件で{competitor}が挙げられている',
  },
  'source.pages': { other: 'AIがこのサイトで最も多く引用しているページ：{sitePages}' },

  'analyze_third_party_sources.title': 'AIの回答が{site}をどう使っているかを確認する',
  'analyze_third_party_sources.how.prompts':
    '{list}に対する回答のうち、このサイトを引用しているものを読む',
  'analyze_third_party_sources.how.read':
    'このサイトを引用している回答と、そこから引用されている内容を読む',
  'analyze_third_party_sources.how.others': {
    other: '続いて、残り{n}件のサイトでも同じことをする',
  },
  'analyze_third_party_sources.doneWhen':
    'AIが{site}のどのページを引用し、そこに何が書かれているかを把握している。',

  'identify_inclusion_path.title': '{site}に掲載される正当な方法を見つける',
  'identify_inclusion_path.how.role.publication':
    'サイト自身の窓口を探す：寄稿・ゲスト投稿のページ、専門家コメントの募集、訂正フォームなど',
  'identify_inclusion_path.how.role.community':
    '回答が引用しているスレッドと、ブランドが自社名で回答できる場所を見つける',
  'identify_inclusion_path.how.role.social':
    'AIがそこで引用している投稿とクリエイター、そして同じテーマで自社が投稿できる内容を見つける',
  'identify_inclusion_path.how.role.review':
    '{site}に自社の掲載ページがあるか確認する：あれば管理権を申請し、なければ作成して、サイトが認める方法で顧客にレビューを依頼する',
  'identify_inclusion_path.how.role.reference':
    '掲載の基準を読む：自社で追加することはできないが、自社に関する独立した情報源が役に立つ',
  'identify_inclusion_path.how.role.any':
    'ブランドが掲載される方法を探す：掲載ページ、寄稿ページ、選択肢を比較するページなど',
  'identify_inclusion_path.how.rules': '始める前に、ブランドと自己宣伝に関するサイトのルールを読む',
  'identify_inclusion_path.doneWhen':
    '自社のようなブランドが{site}に掲載される方法と、そのルールを把握している。',

  'prepare_contribution.title': '{site}に追加する内容を準備する',
  'prepare_contribution.how.role.publication':
    '自社だけが持つ事実を使って、専門家コメントや企画提案の下書きを作る',
  'prepare_contribution.how.role.community':
    '最も重要なスレッドへの役立つ回答の下書きを、自社名を明かして作る',
  'prepare_contribution.how.role.social':
    'まず役に立ち、自社ブランド名をはっきり示す投稿の下書きを作る',
  'prepare_contribution.how.role.review':
    '掲載ページの内容を準備する：事業内容、対象顧客、価格、スクリーンショット',
  'prepare_contribution.how.role.reference':
    '自社ブランドを取り上げた独立した記事やレビューを集める',
  'prepare_contribution.how.role.any':
    '追加する内容の下書きを作る：自社に触れる前に、まず読者の役に立つものにする',
  'prepare_contribution.how.prompt': '{q}に答える内容にする',
  'prepare_contribution.how.page': '自社のページ{page}で裏付ける',
  'prepare_contribution.doneWhen': '{site}向けの下書きが準備できている。',

  'prepare_outreach.title': '{site}への依頼を準備する',
  'prepare_outreach.how.what': '何を追加したいのか、それが読者にどう役立つのかを書く',
  'prepare_outreach.how.page': '掲載先として合うページを示す：{sitePage}',
  'prepare_outreach.how.channel':
    'サイト自身の投稿フォームまたは問い合わせページから送る準備をする',
  'prepare_outreach.doneWhen': '{site}への依頼を送る準備ができている。',

  'execute_outreach.title': '{site}に依頼を送る',
  'execute_outreach.how.channel': 'サイト自身の投稿フォームまたは問い合わせページから送る',
  'execute_outreach.how.note': '送った日付と内容をメモする',
  'execute_outreach.doneWhen': '{site}への依頼を送った。',

  'track_third_party_status.title': '{site}への依頼の状況を確認する',
  'track_third_party_status.how.wait': '2週間後にもう一度確認する',
  'track_third_party_status.how.note': '掲載されたか、断られたか、追加情報を求められたかをメモする',
  'track_third_party_status.doneWhen': '{site}への依頼がどうなっているかを把握している。',

  'validate_third_party_presence.title':
    '{site}を引用する回答で自社が挙げられるようになったか確認する',
  'validate_third_party_presence.where': '引用',
  'validate_third_party_presence.how.wait': '{site}に掲載されてから2週間待つ',
  'validate_third_party_presence.how.compare': 'アクション開始時と比較する：{figure}',
  'validate_third_party_presence.doneWhen':
    '{site}を引用するAIの回答の少なくとも1件で自社が挙げられている。',

  'validate_third_party_citation.title':
    '{site}を引用する回答で自社が挙げられる件数が増えたか確認する',
  'validate_third_party_citation.where': '引用',
  'validate_third_party_citation.how.wait': '{site}での変更から2週間待つ',
  'validate_third_party_citation.how.compare': 'アクション開始時と比較する：{figure}',
  'validate_third_party_citation.doneWhen':
    '{site}を引用するAIの回答で自社が挙げられる件数が増えている。',
  'validate_third_party_citation.doneWhen.more': {
    other: '{site}を引用するAIの回答のうち、自社が挙げられているものが{n}件を超えている。',
  },

  'identify_target_sources.site.title': '最初に取り組むサイトを選ぶ：{site}',
  'analyze_competitor_content.site.title': '{site}が{competitor}について何を書いているかを確認する',
  'analyze_competitor_content.site.how.openPage':
    '{sitePage}を開き、{competitor}が挙げられている箇所を見つける',
  'analyze_competitor_content.site.how.open': '{site}で{competitor}を挙げているページを見つける',
  'analyze_competitor_content.site.how.list':
    'それらが{competitor}について書いていることを一覧にする：事実、比較、価格、レビュー',
  'analyze_competitor_content.site.how.keep': 'そこで自社も同じように示せるポイントを3つ選ぶ',
  'analyze_competitor_content.site.doneWhen':
    '{site}が{competitor}について書いていて、自社については書いていない3つのポイントを把握している。',
  'identify_citation_gaps.site.title': '{site}で自社を取り上げていないページを見つける',
  'identify_citation_gaps.site.how.each':
    '各ページで、どのブランドが挙げられ、それぞれについて何が書かれているかをメモする',
  'identify_citation_gaps.site.doneWhen':
    'AIが引用している{site}のページのうち、自社を挙げていないものと、代わりに挙げられているブランドを把握している。',
  'strengthen_reference_asset.how.site': '{site}が引用できる事実、数値、比較を追加する',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    other: '{query}の直近1週間のGoogleでの表示回数は{impressions}回、クリック数は{clicks}回',
  },
  'search.position': '自社の検索結果の平均掲載順位は{position}',
  'search.ctr':
    '検索した人のうち自社の結果をクリックしたのは{ctr}%で、この掲載順位では通常{expected}%程度がクリックする',
  'search.decline': { other: 'クリック数が前週の{before}回から{now}回に減った' },
  'search.prompt': 'このクエリは自社のPrompt{prompt}に対応している',
  'search.figure.fanout': {
    other: 'AIは自社のPrompt {n}件に回答する際に{query}を検索したが、自社を挙げている回答はない',
  },
  'search.rival': {
    other: '{query}を検索した最新の回答{read}件のうち、{n}件で{competitor}が挙げられている',
  },
  'search.others': '続いて{queries}',
  'queries.more': { other: '{list}ほか{n}件' },
  'search.others.count': { other: '続いて残り{n}件のクエリ' },

  'analyze_gsc_demand.title': 'Googleで{query}がどう検索されているかを確認する',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    '{query}がどのくらい検索され、自社の結果がどのくらいクリックされ、どのPromptで追跡しているかを把握している。',

  'analyze_gsc_ctr.title': '{query}で自社の結果をクリックする人が少ない理由を見つける',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search': 'Googleで{query}を検索し、自社の結果のタイトルと説明文を読む',
  'analyze_gsc_ctr.how.compare':
    '自社より上に表示される結果と比べる：それらが約束していて、自社の結果が約束していないことは何か',
  'analyze_gsc_ctr.doneWhen': '{query}に向けてタイトルと説明文の何を変えるかを把握している。',

  'map_queries_to_prompts.title': '各クエリを、それを追跡するPromptと対応づける',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': '{query}は自社のPrompt{prompt}に対応している',
  'map_queries_to_prompts.how.none': '{query}にはまだPromptがない：この質問をするPromptを追加する',
  'map_queries_to_prompts.how.rest': { other: '残り{n}件のクエリも同じように確認する' },
  'map_queries_to_prompts.doneWhen': '各クエリに、AIの回答でそれを追跡するPromptがある。',

  'validate_gsc.title': '{query}のGoogleでのクリック数を確認する',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': '変更が公開されてから2週間待つ',
  'validate_gsc.how.compare': 'アクション開始時と比較する：{figure}',
  'validate_gsc.doneWhen': '{query}のクリック数が維持されているか、増えている。',
  'validate_gsc.doneWhen.back': { other: '{query}のクリック数が週{clicksBefore}回に戻っている。' },
  'validate_gsc.doneWhen.ctr': '{query}で自社の結果をクリックする人の割合が{ctr}%を超えている。',

  'analyze_fanout_gap.title': 'AIが{query}を検索したときに何が見つかるかを確認する',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'AIは{list}に回答する際にこの検索を行った',
  'analyze_fanout_gap.how.pages':
    'それらの回答を開き、検索で見つかったページと、その中に自社のページがあるかをメモする',
  'analyze_fanout_gap.doneWhen':
    'AIが{query}で見つけるページと、その中に自社のページがあるかを把握している。',

  'prioritize_targets.search.title': 'クエリ{query}から始める',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': '取り組むクエリの順番が決まっている。',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    '{region}のAIの回答のうち、自社が挙げられているのは{now}%で、{best}では{before}%',
  'place.platformGap':
    '{platform}が自社を挙げるか引用しているのは自社のPromptの{now}%で、{best}では{before}%',
  'place.platformFall':
    '{platform}の回答で自社が挙げられた割合は、前週の{before}%から今週は{now}%になった',
  'paid.figure':
    'このPromptの検索語句に対するGoogle Ads費用は、直近30日間で{before}から{now}に増えた',
  'paid.clicks': {
    other: 'これらの広告のクリック数は{n}回',
  },
  'paid.terms': '検索語句：{terms}',
  'analyze_country_gap.title': '{region}でAIが自社を挙げる頻度が低い理由を確認する',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    '{region}でAIが自社を挙げずに回答しているPromptから始める：{list}',
  'analyze_country_gap.how.compare':
    '{region}と{bestRegion}での回答を比較し、それぞれが引用している情報源とブランドをメモする',
  'analyze_country_gap.how.cited': '{region}の回答が引用している情報源とブランドをメモする',
  'analyze_country_gap.how.local':
    '自社のページが{region}向けになっているか確認する：現地の価格、配送、言語、事例',
  'analyze_country_gap.doneWhen':
    '{region}の回答が引用していて、自社のページが扱っていない内容を把握している。',
  'validate_country_visibility.title': '{region}でAIが自社を挙げる頻度が上がったか確認する',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': '変更が公開されてから2週間待つ',
  'validate_country_visibility.how.compare': 'アクション開始時と比較する：{figure}',
  'validate_country_visibility.doneWhen':
    '{region}のAIの回答が、アクション開始時よりも頻繁に自社を挙げている。',
  'validate_country_visibility.doneWhen.more':
    '{region}のAIの回答のうち、自社を挙げている割合が{rateNow}%を超えている。',
  'validate_platform_visibility.how.compare': 'アクション開始時と比較する：{figure}',
  'review_paid_overlap.title': '{paidPrompt}に対するGoogle Ads費用を見直す',
  'review_paid_overlap.where': '広告',
  'review_paid_overlap.how.check':
    'このPromptでは、AIの回答がすでに自社を上位で挙げている：それらの回答ではもたらされない売上を広告がもたらしているか確認する',
  'review_paid_overlap.how.decide': '入札単価を下げるか、検索語句を2週間停止して、売上の推移を見る',
  'review_paid_overlap.doneWhen':
    '{paidPrompt}への費用を維持するか、減らすか、停止するかを決めている。',
  'check_product_prices.title': '{products}の価格を確認する',
  'check_product_prices.where': 'ストアと商品フィード',
  'check_product_prices.how.product': '{product}：AIの表示は{shown}、カタログは{price}',
  'check_product_prices.how.page':
    '商品ページを開き、表示価格と構造化データの価格がカタログと同じか確認する',
  'check_product_prices.how.feed':
    '商品フィードまたは販売者アカウントでも同じ価格か確認し、古ければ再読み込みさせる',
  'check_product_prices.doneWhen':
    '商品ページ、構造化データ、フィードで{products}の価格が一致している。',
  'link_in_stock_products.title': '{products}から在庫のある商品へリンクする',
  'link_in_stock_products.where': '売り切れ商品のページ',
  'link_in_stock_products.how.product':
    '{product}（7日間のAI回答：{n}）：在庫のある類似商品へのリンクを追加する',
  'link_in_stock_products.how.link':
    '{product}（7日間のAI回答：{n}）：次の商品へのリンクを追加する：{links}',
  'link_in_stock_products.how.back':
    '再入荷の予定があれば商品ページに時期を書き、入荷したらすぐにフィードを更新する',
  'link_in_stock_products.doneWhen':
    '{products}のページが在庫のある商品へリンクしている、または在庫が戻っている。',
};
