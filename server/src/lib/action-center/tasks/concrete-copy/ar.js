/** Concrete tasks' words in Arabic (en.js has the keys). */
export default {
  'quote.open': '«',
  'quote.close': '»',
  'list.separator': '، ',
  'list.last': ' و',
  'subject.more': {
    one: '{q} وPrompt واحد ذو صلة',
    other: '{q} و{n} من الـ Prompts ذات الصلة',
  },
  'engines.any': 'محركات الذكاء الاصطناعي',
  on: ' على {platforms}',
  answers: 'إجابات الذكاء الاصطناعي عن {q}{on}',

  'analyze_competitor_visibility.title': 'معرفة أين يُذكر {competitor} قبلك في {subject}',
  'analyze_competitor_visibility.how.open': 'افتح إجابات الذكاء الاصطناعي عن {q}{on}',
  'analyze_competitor_visibility.how.mark': 'ضع علامة على كل إجابة تذكر {competitor} ولا تذكرك',
  'analyze_competitor_visibility.how.pages': 'دوّن الصفحات المستشهد بها بجانب {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'يمكنك سرد الإجابات عن {q} التي تذكر {competitor} ولا تذكرك.',

  'analyze_ai_responses.title': 'قراءة كيف تجيب {engines} عن {subject}',
  'analyze_ai_responses.how.open': 'افتح كل إجابة عن {q}{on}',
  'analyze_ai_responses.how.brands': 'دوّن العلامات التجارية التي تذكرها كل إجابة، بالترتيب',
  'analyze_ai_responses.how.pages': 'دوّن الصفحات التي تستشهد بها كل إجابة',
  'analyze_ai_responses.doneWhen': 'تعرف من تذكر كل إجابة عن {q} وبأي صفحات تستشهد.',

  'analyze_competitor_content.title.rivalPage':
    'مقارنة صفحة {competitor} المستشهد بها {rivalPage} بصفحتك في {q}',
  'analyze_competitor_content.title': 'مقارنة ما ينشره {competitor} عن {q} بصفحتك',
  'analyze_competitor_content.how.openRivalPage': 'افتح {url}',
  'analyze_competitor_content.how.openCited':
    'افتح الصفحات التي يستشهد بها الذكاء الاصطناعي لـ {competitor} في {q}',
  'analyze_competitor_content.how.list':
    'اذكر ما تجيب عنه ولا تجيب عنه صفحتك: الحقائق والمقارنات والأسعار والأسئلة الشائعة',
  'analyze_competitor_content.how.keep': 'احتفظ بالنقاط الثلاث التي تستحق الإضافة إلى صفحتك',
  'analyze_competitor_content.doneWhen': 'لديك ثلاث نقاط يغطيها {competitor} ولا تغطيها صفحتك.',

  'analyze_citations.title': 'سرد الصفحات التي يستشهد بها الذكاء الاصطناعي في {subject}{cited}',
  'analyze_citations.how.open': 'افتح الاستشهادات في الإجابات عن {subject}',
  'analyze_citations.how.whose': 'دوّن أي الصفحات المستشهد بها لك، وأيها لمنافس، وأيها لطرف ثالث',
  'analyze_citations.how.top': 'دوّن ما تغطيه الصفحة الأكثر استشهادًا',
  'analyze_citations.doneWhen': 'تعرف أي الصفحات يُستشهد بها، ولمن هي، وهل صفحتك من بينها.',

  'identify_content_gaps.title.page': 'معرفة ما ينقص {page} للإجابة عن {subject}',
  'identify_content_gaps.title': 'معرفة ما ينقص موقعك للإجابة عن {subject}',
  'identify_content_gaps.how.ask': 'اطرح {q} كما يطرحه المشتري، ودوّن الأسئلة التي يتضمنها',
  'identify_content_gaps.how.check.page': 'تحقق من الأسئلة التي تجيب عنها {page}',
  'identify_content_gaps.how.check': 'تحقق من الأسئلة التي تجيب عنها صفحاتك',
  'identify_content_gaps.how.list': 'اذكر الأسئلة التي لا تجيب عنها أي صفحة في موقعك بعد',
  'identify_content_gaps.doneWhen': 'لديك قائمة قصيرة بأسئلة {q} التي لا يجيب عنها موقعك.',
  // A page action with no prompt mapped to its pages (AC queue 1b); en.js describes the values.
  'identify_content_gaps.pages.title': 'معرفة الأسئلة التي لا تجيب عنها {pages}',
  'identify_content_gaps.pages.how.checks':
    'في نتائج تدقيق الموقع لـ {first}، اقرأ ما وجدته هذه الفحوصات: {checks}',
  'identify_content_gaps.pages.how.audit':
    'في نتائج تدقيق الموقع لـ {first}، اقرأ ما وجدته فحوصات المحتوى',
  'identify_content_gaps.pages.how.list':
    'اذكر الأسئلة التي ينبغي أن تجيب عنها كل صفحة ولا تجيب، ثم افعل الشيء نفسه مع الصفحات الأخرى',
  'identify_content_gaps.pages.doneWhen':
    'لديك الأسئلة التي ينبغي الإجابة عنها في كل صفحة من {pages}.',

  'optimize_content.pageOnly.title': 'تحديث {page} ليتمكن الذكاء الاصطناعي من الاقتباس منها',
  'optimize_content.pageOnly.how.open': 'افتح {url}',
  'optimize_content.pageOnly.how.answer':
    'ضع في الأعلى إجابة مباشرة من جملتين عن السؤال الرئيسي للصفحة',
  'optimize_content.pageOnly.how.faq': 'أضف أسئلة شائعة قصيرة بما يسأله المشترون عن ذلك',
  'optimize_content.pageOnly.how.publish': 'انشر التغيير',
  'optimize_content.pageOnly.doneWhen': 'تبدأ {page} بإجابة مباشرة، وأسئلتها الشائعة منشورة.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'تحديث {pages} ليتمكن الذكاء الاصطناعي من الاقتباس منها',
  'optimize_content.pages.how.first': 'افتح {first} وأجب في أول جملتين عن السؤال الذي تتناوله',
  'optimize_content.pages.how.others': 'افعل الشيء نفسه في الصفحات الأخرى، ثم انشر التغييرات',
  'optimize_content.pages.doneWhen': 'تبدأ كل صفحة من {pages} بإجابة مباشرة، وفيها أسئلة شائعة.',
  'optimize_content.title.page': 'تحديث {page} للإجابة عن {subject}',
  'optimize_content.title': 'تحديث الصفحة التي ينبغي أن تجيب عن {subject}',
  'optimize_content.how.answer': 'أضف إجابة مباشرة عن {q} في الفقرة الأولى من الصفحة',
  'optimize_content.how.faq':
    'أضف، في شكل أسئلة شائعة قصيرة، الحقائق التي تقدمها الصفحات المستشهد بها وتفتقر إليها صفحتك',
  'optimize_content.how.compare': 'وضّح بصراحة كيف تقارن نفسك بـ {competitor}',
  'optimize_content.how.publish': 'انشر التغيير',
  'optimize_content.doneWhen.page': 'تجيب {page} عن {q} في فقرتها الأولى، والتغيير منشور.',
  'optimize_content.doneWhen': 'تجيب الصفحة عن {q} في فقرتها الأولى، والتغيير منشور.',

  'refresh_content.title.subject': 'تحديث محتوى {page} من أجل {subject}',
  'refresh_content.title': 'تحديث محتوى {page}',
  'refresh_content.how.open': 'افتح {url}',
  'refresh_content.how.facts': 'حدّث الحقائق والأسعار والتواريخ القديمة',
  'refresh_content.how.answer': 'أضف إجابة مباشرة عن {q}',
  'refresh_content.how.changes': 'أضف ما تغيّر منذ كتابتها',
  'refresh_content.how.publish': 'انشرها بتاريخ «تم التحديث» جديد',
  'refresh_content.doneWhen': 'تعرض {page} حقائق هذا العام وتاريخ «تم التحديث» جديدًا.',

  'create_content_brief.title.work': 'إعداد موجز {work}',
  'create_content_brief.title': 'إعداد موجز لصفحة جديدة تجيب عن {subject}',
  'create_content_brief.how.prompt': 'حدّد أولًا الـ Prompt الذي تجيب عنه: {q}',
  'create_content_brief.how.questions':
    'اذكر الأسئلة التي يجب أن تجيب عنها، من إجابات الذكاء الاصطناعي والصفحات التي تستشهد بها',
  'create_content_brief.how.competitor': 'دوّن ما تغطيه صفحات {competitor} لتغطيه بشكل أفضل',
  'create_content_brief.how.beat': 'دوّن الصفحات التي يجب أن تتفوق عليها',
  'create_content_brief.doneWhen':
    'يحدد الموجز الـ Prompt والأسئلة المطلوب الإجابة عنها والصفحات المطلوب التفوق عليها.',

  'create_content_draft.title.work': 'كتابة مسودة {work}',
  'create_content_draft.title': 'كتابة مسودة لصفحة جديدة تجيب عن {subject}',
  'create_content_draft.how.brief': 'اكتب بالاستناد إلى الموجز',
  'create_content_draft.how.answer': 'أجب عن {q} في الفقرة الأولى',
  'create_content_draft.how.faq': 'أضف أسئلة شائعة قصيرة للأسئلة ذات الصلة',
  'create_content_draft.doneWhen': 'تجيب المسودة عن {q} في فقرتها الأولى وهي جاهزة للنشر.',

  'strengthen_entity_content.title': 'جعل صفحاتك توضح ما تقدمه في {subject}',
  'strengthen_entity_content.where': 'صفحة «من نحن» وصفحات المنتجات',
  'strengthen_entity_content.how.check':
    'تحقق من كيفية وصف صفحة «من نحن» وصفحات المنتجات لما تقدمه في {q}',
  'strengthen_entity_content.how.same':
    'استخدم الاسم التجاري نفسه والفئة نفسها والادعاءات نفسها في كل صفحة',
  'strengthen_entity_content.how.facts':
    'أضف الحقائق التي تكررها إجابات الذكاء الاصطناعي عن غيرك وتُغفلها عنك',
  'strengthen_entity_content.doneWhen':
    'توضح صفحة «من نحن» وصفحات المنتجات ما تقدمه في {q} بالكلمات نفسها.',

  'add_internal_links.title': 'إضافة روابط إلى {page} من الصفحات ذات الصلة',
  'add_internal_links.how.find.subject': 'ابحث عن صفحتين أو ثلاث من صفحاتك عن {subject}',
  'add_internal_links.how.find': 'ابحث عن صفحتين أو ثلاث من صفحاتك عن الموضوع نفسه',
  'add_internal_links.how.link': 'أضف في كل منها رابطًا إلى {page} بكلمات توضح ما تجيب عنه',
  'add_internal_links.doneWhen': 'ترتبط صفحتان ذاتا صلة على الأقل بـ {page}.',
  // Related pages by path, and several pages at once (AC queue 1b); en.js describes the values.
  'add_internal_links.how.from': 'ابدأ بصفحاتك عن الموضوع نفسه: {from}',
  'add_internal_links.pages.title': 'إضافة روابط إلى {pages} من الصفحات ذات الصلة',
  'add_internal_links.pages.how.find':
    'ابحث عن صفحتين أو ثلاث من صفحاتك عن الموضوع نفسه الذي تتناوله {first}',
  'add_internal_links.pages.how.each': 'افعل الشيء نفسه مع كل صفحة من الصفحات الأخرى',
  'add_internal_links.pages.doneWhen': 'ترتبط صفحتان ذاتا صلة على الأقل بكل صفحة من {pages}.',

  'publish_content.title.page': 'نشر التحديث على {page}',
  'publish_content.title.work': 'نشر {work}',
  'publish_content.title': 'نشر الصفحة التي تجيب عن {subject}',
  'publish_content.how.publish': 'انشر التغيير',
  'publish_content.how.check': 'افتح الصفحة المنشورة وتحقق من وجود النص الجديد',
  'publish_content.doneWhen.page': 'تعرض {page} النص الجديد منشورًا.',
  'publish_content.doneWhen': 'الصفحة الجديدة منشورة.',

  'validate_ai_visibility.title': 'التحقق من أن {engines} تذكرك في {subject}',
  'validate_ai_visibility.how.open': 'بعد عمليات التشغيل التالية، افتح الإجابات عن {q}',
  'validate_ai_visibility.how.note': 'دوّن المنصات التي تُذكر فيها الآن',
  'validate_ai_visibility.doneWhen': 'عدد الإجابات عن {q} التي تذكرك أكبر مما كان عند فتح الإجراء.',

  'validate_competitive_gap.title': 'التحقق من الفجوة مع {competitor} في {subject}',
  'validate_competitive_gap.how.open': 'بعد عمليات التشغيل التالية، افتح الإجابات عن {q}',
  'validate_competitive_gap.how.count': 'عُدّ الإجابات التي تذكر {competitor} والإجابات التي تذكرك',
  'validate_competitive_gap.doneWhen':
    'تُذكر في عدد من الإجابات عن {q} مساوٍ لما يُذكر فيه {competitor}.',

  'validate_platform_visibility.title.subject': 'التحقق من أن {platform} تذكرك في {subject}',
  'validate_platform_visibility.title': 'التحقق من أن {platform} تذكرك مجددًا',
  'validate_platform_visibility.where.subject': 'إجابات {platform} عن {q}',
  'validate_platform_visibility.how.open': 'بعد عمليات التشغيل التالية، افتح إجابات {platform}',
  'validate_platform_visibility.how.note': 'دوّن ما إذا كنت تُذكر',
  'validate_platform_visibility.doneWhen.subject':
    'تذكرك {platform} في {q} بالقدر نفسه الذي كانت تذكرك به قبل التراجع.',
  'validate_platform_visibility.doneWhen':
    'تذكرك {platform} بالقدر نفسه الذي كانت تذكرك به قبل التراجع.',

  'validate_citations.title': 'التحقق من أن الذكاء الاصطناعي يستشهد بـ {page} في {subject}',
  'validate_citations.how.open':
    'بعد عمليات التشغيل التالية، افتح الاستشهادات في الإجابات عن {subject}',
  'validate_citations.how.look': 'ابحث عن {page}',
  'validate_citations.doneWhen': 'تستشهد إجابة واحدة على الأقل عن {q} بـ {page}.',

  'validate_mentions.title': 'التحقق من أن الإجابات عن {subject} تذكرك مجددًا',
  'validate_mentions.how.open': 'بعد عمليات التشغيل التالية، افتح الإجابات عن {q}',
  'validate_mentions.how.note': 'دوّن ما إذا كنت تُذكر',
  'validate_mentions.doneWhen': 'تذكرك الإجابات عن {q} مجددًا.',

  'measure_action_outcome.title': 'قياس النتيجة في {subject}',
  'measure_action_outcome.how.wait': 'انتظر أسبوعين من عمليات التشغيل بعد التغيير',
  'measure_action_outcome.how.compare':
    'قارن ظهورك في هذه الـ Prompts بما كان عليه عند فتح الإجراء',
  'measure_action_outcome.doneWhen': 'ظهورك في هذه الـ Prompts أعلى مما كان عليه عند فتح الإجراء.',

  'analyze_prompt_gap.title': 'معرفة سبب غيابك عن الإجابات عن {subject}',
  'analyze_prompt_gap.how.open': 'افتح الإجابات عن {q}{on}',
  'analyze_prompt_gap.how.note': 'دوّن العلامات التجارية والصفحات التي تُذكر بدلًا منك',
  'analyze_prompt_gap.doneWhen': 'تعرف من تذكر الإجابات عن {q} بدلًا منك، وبأي صفحات تستشهد.',

  'map_prompts_to_content.title': 'اختيار الصفحة التي ينبغي أن تجيب عن {subject}',
  'map_prompts_to_content.how.search': 'ابحث في موقعك عن صفحات تتناول {q}',
  'map_prompts_to_content.how.pick': 'اختر الأقرب إلى السؤال، أو دوّن أنه لا توجد صفحة مناسبة',
  'map_prompts_to_content.doneWhen':
    'تم اختيار صفحة للإجابة عن {q}، أو تبيّن أن هناك حاجة إلى صفحة جديدة.',

  'analyze_visibility_change.title': 'معرفة ما تغيّر في الإجابات عن {subject}',
  'analyze_visibility_change.how.compare': 'قارن إجابات هذا الأسبوع عن {q} بإجابات الأسبوع الماضي',
  'analyze_visibility_change.how.note': 'دوّن من أُضيف أو حُذف، وأي الصفحات يُستشهد بها الآن',
  'analyze_visibility_change.doneWhen': 'يمكنك توضيح ما تغيّر في الإجابات عن {q} ولماذا.',

  'analyze_mention_context.title': 'قراءة الإجابات عن {subject} التي توقفت عن ذكرك',
  'analyze_mention_context.how.open': 'افتح الإجابات عن {q}{on}',
  'analyze_mention_context.how.note': 'دوّن من يُذكر بدلًا منك وأي الصفحات يُستشهد بها',
  'analyze_mention_context.doneWhen': 'تعرف من تذكر الإجابات عن {q} بدلًا منك.',

  'analyze_platform_gap.title.subject': 'معرفة سبب توقف {platform} عن ذكرك في {subject}',
  'analyze_platform_gap.title': 'معرفة أين توقفت {platform} عن ذكرك',
  'analyze_platform_gap.where.subject': 'إجابات {platform} عن {q}',
  'analyze_platform_gap.how.open.subject': 'افتح إجابات {platform} عن {q}',
  'analyze_platform_gap.how.open': 'افتح إجابات {platform}',
  'analyze_platform_gap.how.compare': 'قارنها بإجابات منصة أخرى لا تزال تذكرك',
  'analyze_platform_gap.how.pages': 'دوّن الصفحات التي تستشهد بها كل منصة',
  'analyze_platform_gap.doneWhen': 'تعرف أي الصفحات تستشهد بها {platform} بدلًا من صفحاتك.',

  'identify_target_pages.title.page': 'التأكد من أن {page} هي الصفحة الرابحة في {subject}',
  'identify_target_pages.title': 'العثور على صفحتك الرابحة في {subject}',
  'identify_target_pages.how.open': 'افتح الاستشهادات في الإجابات عن {subject}',
  'identify_target_pages.how.find': 'ابحث عن صفحتك المستشهد بها، أو الأقرب إلى أن يُستشهد بها',
  'identify_target_pages.doneWhen': 'لديك الصفحة الوحيدة التي ستبني عليها في {q}.',

  'analyze_winning_pages.title':
    'معرفة ما تشترك فيه الصفحات التي يستشهد بها الذكاء الاصطناعي في {subject}',
  'analyze_winning_pages.how.open': 'افتح الصفحات المستشهد بها في الإجابات عن {subject}',
  'analyze_winning_pages.how.note': 'دوّن ما تشترك فيه: إجابة مباشرة، قائمة، جدول، تاريخ',
  'analyze_winning_pages.doneWhen': 'لديك أمران أو ثلاثة تشترك فيها الصفحات المستشهد بها.',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2); en.js describes the values.
  'prompts.more': {
    one: '{list} و{n} آخر',
    other: '{list} و{n} أخرى',
  },
  'path.guides': 'guides',
  'path.compare': 'compare',
  'path.glossary': 'glossary',
  'path.help': 'help',
  'path.resources': 'resources',
  'newPage.where': 'صفحة جديدة · العنوان المقترح {path}',
  'newPage.why': 'لا توجد بعد أي صفحة من صفحاتك تجيب عن هذه الـ Prompts.',
  'newPage.why.closest':
    'لا توجد بعد أي صفحة من صفحاتك تجيب عن هذه الـ Prompts. أقرب صفحة هي {closest}: تحقق منها أولًا.',
  'newPage.why.folder': 'يضع موقعك الصفحات المماثلة ضمن {folder}.',

  'analyze_topic_gap.title': 'معرفة الـ Prompts في {topic} التي لا تذكرك',
  'analyze_topic_gap.where': 'علامة التبويب «المتأثر» في هذا الإجراء، ضمن {topic}',
  'analyze_topic_gap.how.open': 'اقرأ عدد الأيام التي ظهرت فيها في كل Prompt على كل منصة',
  'analyze_topic_gap.how.cited': 'دوّن المواقع المستشهد بها بدلًا منك',
  'analyze_topic_gap.how.mark': 'ضع علامة على الـ Prompts التي لا تظهر فيها أبدًا',
  'analyze_topic_gap.doneWhen':
    'تعرف أي الـ Prompts في {topic} لا تذكرك، ومن يُستشهد به بدلًا منك.',

  'cluster_prompts.title': 'تجميع {subject} حسب السؤال الذي تطرحه',
  'cluster_prompts.how.group': 'اجمع الـ Prompts التي تغطيها إجابة واحدة: {list}',
  'cluster_prompts.how.heading': 'خصّص لكل مجموعة عنوانًا واحدًا في الصفحة',
  'cluster_prompts.doneWhen': {
    one: 'يقع الـ Prompt تحت عنوان.',
    other: 'يقع كل واحد من الـ Prompts البالغ عددها {n} تحت عنوان واحد.',
  },

  'identify_new_content_need.title': 'التأكد من عدم وجود صفحة لديك تجيب عن {subject}',
  'identify_new_content_need.how.closest':
    'افتح {closestUrl}، أقرب صفحة لديك، وتحقق مما إذا كانت تجيب عن {q}',
  'identify_new_content_need.how.search': 'ابحث في موقعك عن صفحة تجيب عن {q}',
  'identify_new_content_need.how.instead': 'إن وُجدت، فحدّثها بدلًا من كتابة صفحة جديدة',
  'identify_new_content_need.doneWhen.path':
    'تم تأكيد صفحة جديدة على {path}، أو اختيار صفحة موجودة بدلًا منها.',
  'identify_new_content_need.doneWhen': 'تم تأكيد صفحة جديدة، أو اختيار صفحة موجودة بدلًا منها.',

  'create_content_brief.title.newPage': 'إعداد موجز للصفحة الجديدة {path} من أجل {subject}',
  'create_content_brief.how.headings': 'اجعل كل Prompt عنوانًا: {list}',
  'create_content_brief.how.structure.comparison':
    'خطّط لجدول يقارن الخيارات التي تسأل عنها هذه الـ Prompts',
  'create_content_brief.how.structure.best_of': 'خطّط لقائمة مرتبة، مع سبب من سطر واحد لكل اختيار',
  'create_content_brief.how.structure.guide': 'خطّط للخطوات بالترتيب، لكل خطوة عنوان',
  'create_content_brief.how.structure.definition': 'ابدأ بتعريف من جملتين، ثم التفاصيل',
  'create_content_brief.how.structure.buying_guide':
    'خطّط لطريقة الاختيار معيارًا تلو الآخر، مع المنتجات التي تناسب كل معيار',

  'create_content_draft.how.answerEach':
    'تحت كل عنوان، أجب عن الـ Prompt الخاص به في أول 40–60 كلمة',
  'create_content_draft.how.proof.ecommerce':
    'اعرض المنتجات التي تناسب كل Prompt، مع السعر والميزة التي تحسم الاختيار',
  'create_content_draft.how.proof.b2b':
    'وضّح لمن كل إجابة، وكم تكلف، وأضف مثالًا واحدًا من أحد العملاء',
  'create_content_draft.how.proof.b2c':
    'وضّح التكلفة، وأين يتوفر ما تقدمه، وطريقة الحجز أو التسجيل',
  'create_content_draft.how.proof.app': 'اعرض كل خطوة في تطبيقك، مع لقطة شاشة',
  'create_content_draft.how.proof.none': 'ادعم كل إجابة بحقيقة أو رقم أو مثال',
  'create_content_draft.doneWhen.newPage': 'تجيب مسودة {path} عن {list}، كلٌّ تحت عنوانه الخاص.',
  'create_content_draft.doneWhen.list':
    'تجيب مسودة عن {list}، كلٌّ تحت عنوانه الخاص، وهي جاهزة للنشر.',

  'add_internal_links.newPage.title': 'إضافة رابط من {closest} إلى الصفحة الجديدة {path}',
  'add_internal_links.newPage.how.open': 'افتح {closestUrl}',
  'add_internal_links.newPage.how.link': 'أضف رابطًا إلى {path} على كلمات تشير إلى {topic}',
  'add_internal_links.newPage.doneWhen': 'تحتوي {closest} على رابط إلى {path}.',

  'publish_content.title.newPage': 'نشر {path}',
  'publish_content.how.track': {
    one: 'أبقِ الـ Prompt الخاص بها قيد التتبع',
    other: 'أبقِ الـ Prompts الخاصة بها، وعددها {n}، قيد التتبع',
  },
  'publish_content.doneWhen.newPage': 'الصفحة {path} منشورة وتجيب عن {list}.',

  'optimize_content.how.answerEach': 'أجب عن كلٍّ من {list} تحت عنوانه الخاص، في جمله الأولى',

  'validate_topic_sov.title': 'التحقق مجددًا من الـ Prompts في {topic} بعد التغيير',
  'validate_topic_sov.where': 'علامة التبويب «المتأثر» في هذا الإجراء، ضمن {topic}',
  'validate_topic_sov.how.wait': 'انتظر أسبوعين من عمليات التشغيل بعد نشر الصفحة',
  'validate_topic_sov.how.compare':
    'قارن عدد الأيام التي ظهرت فيها في كل Prompt على كل منصة بما هو عليه اليوم',
  'validate_topic_sov.doneWhen':
    'تظهر في الـ Prompts ضمن {topic} أكثر مما كنت تظهر عند فتح الإجراء.',

  // The technical and Site Audit tasks (AC queue 1); en.js describes the values.
  'pages.more': {
    one: '{list} و{n} أخرى',
    other: '{list} و{n} أخرى',
  },
  'identify_target_pages.pages.title': 'تأكيد الصفحات التي ستعمل عليها: {pages}',
  'identify_target_pages.pages.how.open': 'افتح {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'عدد الأيام منذ آخر تحديث لأقدم صفحة: {n}',
    other: 'عدد الأيام منذ آخر تحديث لأقدم صفحة: {n}',
  },
  'identify_target_pages.pages.how.drop': 'استبعد الصفحات التي لم تعد موجودة أو لم تعد مهمة',
  'identify_target_pages.pages.doneWhen': 'لديك قائمة الصفحات المطلوب تغييرها.',

  'analyze_site_audit.title': 'فتح نتائج تدقيق الموقع لـ {pages}',
  'analyze_site_audit.where': 'تدقيق الموقع، صفحة بصفحة',
  'analyze_site_audit.how.open': 'افتح أحدث تدقيق لـ {first}، ثم تدقيق كل صفحة من الصفحات الأخرى',
  'analyze_site_audit.how.checks': 'دوّن أين يفشل كل فحص من هذه الفحوصات: {checks}',
  'analyze_site_audit.how.list': 'دوّن كل فحص فاشل والصفحة التي يفشل فيها',
  'analyze_site_audit.doneWhen': 'تعرف ما الذي يفشل في كل صفحة من {pages}.',

  'prioritize_targets.pages.title': 'ترتيب {pages} حسب الأهمية، الأهم أولًا',
  'prioritize_targets.pages.how.visits':
    'ابدأ بالصفحات التي تستشهد بها إجابات الذكاء الاصطناعي أو ترسل إليها الزيارات',
  'prioritize_targets.pages.how.checks': 'ثم الصفحات التي تفشل في أكبر عدد من الفحوصات',
  'prioritize_targets.pages.doneWhen': 'لديك الترتيب الذي ستعمل به على {pages}.',

  'fix_technical_issue.title': 'إصلاح الفحوصات الفاشلة في {pages}',
  'fix_technical_issue.how.checks': 'أصلح {checks}، بدءًا من {first}',
  'fix_technical_issue.how.each': 'افتح تدقيق كل صفحة وأصلح ما يفشل، بدءًا من {first}',
  'fix_technical_issue.how.live': 'انشر التغييرات',
  'fix_technical_issue.doneWhen': 'الإصلاحات منشورة على {pages}.',

  'fix_crawler_access.title.bots': 'السماح لـ {bots} بالزحف إلى {pages}',
  'fix_crawler_access.title': 'السماح لزواحف الذكاء الاصطناعي بالوصول إلى {pages}',
  'fix_crawler_access.how.robots': 'في {robots}، احذف قواعد Disallow الخاصة بـ {bots}',
  'fix_crawler_access.how.robotsAny': 'تحقق من وجود قواعد في {robots} تمنع زواحف الذكاء الاصطناعي',
  'fix_crawler_access.how.firewall':
    'اطلب من المسؤول عن جدار الحماية أو CDN لديك السماح بمرور {firewall}',
  'fix_crawler_access.how.check': 'افتح {first} دون تسجيل الدخول وتحقق من أنها تُحمَّل',
  'fix_crawler_access.doneWhen.bots': 'يمكن لـ {bots} الزحف إلى {pages}.',
  'fix_crawler_access.doneWhen': 'يمكن لزواحف الذكاء الاصطناعي الوصول إلى {pages}.',

  'fix_structured_data.title': 'إصلاح البيانات المنظمة في {pages}',
  'fix_structured_data.how.types': 'احتفظ بترميز {types} الموجود في الصفحات واجعله صالحًا',
  'fix_structured_data.how.add':
    'أضف JSON-LD يوضح ماهية كل صفحة، مثل Organization أو Product أو Article أو FAQPage',
  'fix_structured_data.how.checks': 'أصلح ما يشير إليه تدقيق الموقع: {checks}',
  'fix_structured_data.how.test':
    'اختبر {first} في اختبار النتائج المميزة (Rich Results Test) من Google',
  'fix_structured_data.doneWhen': 'تحتوي كل صفحة من {pages} على بيانات منظمة صالحة.',

  'fix_canonical.title': 'إصلاح وسم canonical في {pages}',
  'fix_canonical.how.missing': 'أضف إلى {first} وسم canonical يشير إلى {firstUrl}',
  'fix_canonical.how.invalid':
    'وسم canonical في {first} مكتوب بصيغة غير صحيحة: اجعله يشير إلى {firstUrl}',
  'fix_canonical.how.other_host':
    'وسم canonical في {first} يشير إلى {canonical} على موقع آخر: اجعله يشير إلى {firstUrl}',
  'fix_canonical.how.redirect.to':
    'وسم canonical في {first} يشير إلى إعادة توجيه: اجعله يشير إلى {to}، حيث تنتهي',
  'fix_canonical.how.redirect':
    'وسم canonical في {first} يشير إلى إعادة توجيه: اجعله يشير إلى الصفحة التي تنتهي عندها',
  'fix_canonical.how.noindex':
    'وسم canonical في {first} يشير إلى {canonical}، وهي صفحة noindex: اجعله يشير إلى {firstUrl}',
  'fix_canonical.how.not_found':
    'وسم canonical في {first} يشير إلى {canonical}، وهي غير موجودة: اجعله يشير إلى {firstUrl}',
  'fix_canonical.how.error_status':
    'وسم canonical في {first} يشير إلى {canonical}، التي تُرجع خطأ: اجعله يشير إلى {firstUrl}',
  'fix_canonical.how.point': 'اجعل وسم canonical في {first} يشير إلى {firstUrl}',
  'fix_canonical.how.others': 'تحقق من وسم canonical في الصفحات الأخرى بالطريقة نفسها',
  'fix_canonical.doneWhen':
    'تحدد كل صفحة من {pages} نفسها، أو الصفحة المنشورة التي تنتمي إليها، بوصفها canonical.',

  'fix_broken_target.title': 'إصلاح الصفحات المستشهد بها التي لا تُحمَّل: {pages}',
  'fix_broken_target.how.status': 'يتلقى زوار الذكاء الاصطناعي لـ {first} الرمز {status}',
  'fix_broken_target.how.redirect': 'أعد توجيه {first} إلى {redirect}، أقرب صفحة تعمل',
  'fix_broken_target.how.restore': 'أعد {first}، أو أعد توجيهها إلى أقرب صفحة تعمل',
  'fix_broken_target.how.others': 'افعل الشيء نفسه مع الصفحات الأخرى',
  'fix_broken_target.doneWhen': 'تُحمَّل كل صفحة من {pages}، أو تُعيد التوجيه إلى صفحة تعمل.',

  'analyze_entity_signals.title': 'التحقق من كيفية وصف {pages} لعلامتك التجارية',
  'analyze_entity_signals.how.open': 'افتح {first} واقرأ ما تقوله عن علامتك التجارية',
  'analyze_entity_signals.how.compare': 'قارن الاسم والوصف والروابط فيها بصفحة «من نحن»',
  'analyze_entity_signals.how.note': 'دوّن ما ينقص أو ما يقول شيئًا مختلفًا',
  'analyze_entity_signals.doneWhen': 'لديك قائمة بما يجب تغييره في {pages}.',

  'analyze_internal_links.title': 'إحصاء الروابط إلى {pages} من صفحاتك الأخرى',
  'analyze_internal_links.how.count': {
    one: 'عدد الروابط الداخلية لـ {first}: {n}',
    other: 'عدد الروابط الداخلية لـ {first}: {n}',
  },
  'analyze_internal_links.how.find': 'ابحث عن الصفحات ذات الصلة التي لا ترتبط بها بعد',
  'analyze_internal_links.how.from':
    'تحقق مما إذا كانت صفحاتك عن الموضوع نفسه ترتبط بـ {first}: {from}',
  'analyze_internal_links.doneWhen': 'لديك الصفحات التي ينبغي أن ترتبط بكل صفحة من {pages}.',

  'validate_technical_fix.title': 'تشغيل تدقيق الموقع مجددًا على {pages}',
  'validate_technical_fix.where': 'تدقيق الموقع',
  'validate_technical_fix.how.wait': 'بعد نشر التغييرات، دقّق كل صفحة مجددًا',
  'validate_technical_fix.how.checks': 'تحقق من أن هذه الفحوصات تنجح الآن: {checks}',
  'validate_technical_fix.doneWhen': 'ما كان يفشل ينجح الآن في {pages}.',

  // The AI traffic tasks (AC queue 2); en.js describes the values.
  'analyze_ai_traffic.title': 'قراءة زيارات الذكاء الاصطناعي إلى {pages}',
  'analyze_ai_traffic.where': 'إحالات زيارات AI',
  'analyze_ai_traffic.how.fell': 'انخفضت زيارات الذكاء الاصطناعي إلى {first} من {before} إلى {now}',
  'analyze_ai_traffic.how.rose': 'ارتفعت زيارات الذكاء الاصطناعي إلى {first} من {before} إلى {now}',
  'analyze_ai_traffic.how.visits': {
    one: 'زيارات الذكاء الاصطناعي إلى {first} في الأسبوعين الماضيين: {n}',
    other: 'زيارات الذكاء الاصطناعي إلى {first} في الأسبوعين الماضيين: {n}',
  },
  'analyze_ai_traffic.how.sources': 'جاء معظمها من {sources}',
  'analyze_ai_traffic.how.others': 'تحقق مما إذا كانت الصفحات الأخرى قد تغيرت بالطريقة نفسها',
  'analyze_ai_traffic.doneWhen':
    'تعرف كيف تغيرت زيارات الذكاء الاصطناعي إلى {pages}، ومن أين تأتي.',

  'analyze_ga4_outcomes.title': 'معرفة ما يفعله زوار الذكاء الاصطناعي في {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    'كانت {engaged}% من زيارات الذكاء الاصطناعي إلى {first} جلسات متفاعلة، مقابل {siteEngaged}% على مستوى الموقع',
  'analyze_ga4_outcomes.how.key': {
    one: 'الأحداث الرئيسية من زيارات الذكاء الاصطناعي إلى {first}: {n}، أي {keyRate} لكل 100 زيارة، مقابل {siteKeyRate} على مستوى الموقع',
    other:
      'الأحداث الرئيسية من زيارات الذكاء الاصطناعي إلى {first}: {n}، أي {keyRate} لكل 100 زيارة، مقابل {siteKeyRate} على مستوى الموقع',
  },
  'analyze_ga4_outcomes.how.path': 'دوّن أين يغادر زوار الذكاء الاصطناعي، وعلى ماذا ينقرون أولًا',
  'analyze_ga4_outcomes.doneWhen': 'تعرف أين يتوقف زوار الذكاء الاصطناعي في {pages}.',

  'improve_cta_path.title': 'منح زوار الذكاء الاصطناعي في {pages} خطوة تالية واضحة',
  'improve_cta_path.how.top':
    'قرب أعلى {first}، أضف رابطًا إلى الخطوة التالية التي يتخذها الزائر، مثل منتج أو الأسعار أو التسجيل',
  'improve_cta_path.how.rate':
    'استهدف معدل الموقع من الأحداث الرئيسية، أي {siteKeyRate} لكل 100 زيارة: معدل {first} هو {keyRate}',
  'improve_cta_path.how.others': 'افعل الشيء نفسه في الصفحات الأخرى',
  'improve_cta_path.doneWhen':
    'تُظهر كل صفحة من {pages} لزوار الذكاء الاصطناعي إلى أين يتجهون بعد ذلك.',

  'validate_ai_traffic.title': 'التحقق مجددًا من زيارات الذكاء الاصطناعي إلى {pages}',
  'validate_ai_traffic.where': 'إحالات زيارات AI',
  'validate_ai_traffic.how.compare': {
    one: 'قارن بالعدد الحالي لزيارات الذكاء الاصطناعي إلى {first}: {n}',
    other: 'قارن بالعدد الحالي لزيارات الذكاء الاصطناعي إلى {first}: {n}',
  },
  'validate_ai_traffic.how.wait': 'انتظر أسبوعين بعد نشر التغييرات',
  'validate_ai_traffic.doneWhen': 'زيارات الذكاء الاصطناعي إلى {pages} أكثر مما هي عليه الآن.',

  'validate_ga4.title': 'التحقق مجددًا من الأحداث الرئيسية من زيارات الذكاء الاصطناعي إلى {pages}',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'قارن بالعدد الحالي للأحداث الرئيسية في {first}: {n}',
    other: 'قارن بالعدد الحالي للأحداث الرئيسية في {first}: {n}',
  },
  'validate_ga4.how.wait': 'انتظر أسبوعين بعد نشر التغييرات',
  'validate_ga4.doneWhen':
    'الأحداث الرئيسية من زيارات الذكاء الاصطناعي إلى {pages} أكثر مما هي عليه الآن.',

  'review_link_plan.title': 'مراجعة الروابط المقترحة، بدءًا من {linkSource}',
  'review_link_plan.how.pair': 'في {linkSource}، أضف رابطًا إلى {linkTarget}',
  'review_link_plan.how.anchor': 'استخدم نص رابط مثل {anchor}',
  'review_link_plan.how.reason.sells': '{linkTarget} هي الصفحة التي تتم فيها مبيعاتك',
  'review_link_plan.how.reason.converts':
    'تحوّل {linkTarget} الزيارات إلى أحداث رئيسية أفضل من معظم صفحاتك',
  'review_link_plan.how.reason.sales_page': '{linkTarget} صفحة تبيع، مثل صفحة الأسعار',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} صفحة جديدة، ولا يرسل إليها الذكاء الاصطناعي زيارات بعد',
  'review_link_plan.how.others': {
    one: 'تحقق من الرابط المقترح الآخر بالطريقة نفسها، واستبعده إن لم يكن مناسبًا',
    other: 'تحقق بالطريقة نفسها من الروابط المقترحة الأخرى ({n})، واستبعد ما لا يناسب منها',
  },
  'review_link_plan.doneWhen': 'احتفظت بالروابط المقترحة المناسبة، واستبعدت الباقي.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: 'عدد الإشارات إلى {competitor} في إجابات الذكاء الاصطناعي {them}، وعدد الإشارات إليك {you}',
    other:
      'عدد الإشارات إلى {competitor} في إجابات الذكاء الاصطناعي {them}، وعدد الإشارات إليك {you}',
  },
  'rival.figure.cited': {
    one: 'عدد الإجابات التي يُستشهد فيها بـ {competitor}: {them}، وبك: {you}',
    other: 'عدد الإجابات التي يُستشهد فيها بـ {competitor}: {them}، وبك: {you}',
  },
  'rival.figure.rose': {
    one: 'ارتفع عدد الإشارات إلى {competitor} من {before} إلى {now}',
    other: 'ارتفع عدد الإشارات إلى {competitor} من {before} إلى {now}',
  },
  'rival.figure.surge': 'ارتفعت درجة الظهور لـ {competitor} من {before} إلى {now} خلال أسبوع',
  'rival.figure.crossed': 'درجة الظهور لـ {competitor} هي {them}، وهي أعلى من درجتك البالغة {you}',
  'rival.lead':
    'في الإجابات عن {leadQ}{leadOn}، متوسط ترتيب {competitor} هو {them}، ومتوسط ترتيبك {you}',
  'rival.lead.absent':
    'في الإجابات عن {leadQ}{leadOn}، متوسط ترتيب {competitor} هو {them}، ولا تُذكر أنت',
  'rival.sources': {
    one: 'المصدر الأكثر استشهادًا به في الإجابات التي تذكر {competitor} ولا تذكرك هو {sources}',
    other: 'المصادر الأكثر استشهادًا بها في الإجابات التي تذكر {competitor} ولا تذكرك هي {sources}',
  },
  'rival.cited':
    'استُشهد بالصفحة {rivalPage} من موقع {competitor} لأول مرة في الإجابات عن الـ Prompts الخاصة بك في {day}',
  'rival.changed': 'غيّر {competitor} الصفحة {rivalPage} في {day}',
  'rival.changed.checks': 'غيّر {competitor} الصفحة {rivalPage} في {day}، وأضاف: {checks}',

  'analyze_competitor_visibility.title.rival': 'معرفة أين يُذكر {competitor} قبلك',
  'analyze_competitor_visibility.where': 'المنافسون',
  'analyze_competitor_visibility.how.prompts':
    'افتح الـ Prompts التي يُذكر فيها {competitor} ولا تُذكر فيها أنت',
  'analyze_competitor_visibility.doneWhen.rival':
    'يمكنك سرد الـ Prompts التي يُذكر فيها {competitor} ولا تُذكر فيها أنت.',

  'analyze_competitor_content.title.rival':
    'قراءة الصفحات التي يستشهد بها الذكاء الاصطناعي لـ {competitor}',
  'analyze_competitor_content.title.rivalPageOnly':
    'قراءة صفحة {competitor} المستشهد بها {rivalPage}',
  'analyze_competitor_content.where': 'المنافسون',
  'analyze_competitor_content.how.openRival':
    'افتح الصفحات التي يستشهد بها الذكاء الاصطناعي لـ {competitor}',

  'validate_competitive_gap.title.rival': 'التحقق من الفجوة مع {competitor} مجددًا',
  'validate_competitive_gap.where': 'المنافسون',
  'validate_competitive_gap.how.wait': 'انتظر أسبوعين بعد نشر تغييراتك',
  'validate_competitive_gap.how.compare': 'قارن بما كان عليه الوضع عند فتح الإجراء: {figure}',
  'validate_competitive_gap.doneWhen.rival': 'تُذكر على الأقل بقدر ما يُذكر {competitor}.',

  'prioritize_targets.rival.title': 'البدء بـ {leadQ}، حيث يتقدم {competitor} بأكبر فارق',
  'prioritize_targets.rival.where': 'المنافسون',
  'prioritize_targets.rival.how.others': {
    one: 'ثم الـ Prompt الآخر الذي يتقدم فيه',
    other: 'ثم الـ Prompts الأخرى التي يتقدم فيها، وعددها {n}، بدءًا من أكبر فارق',
  },
  'prioritize_targets.rival.doneWhen': 'لديك الـ Prompts التي ستعمل عليها مرتبة.',

  'analyze_competitor_citations.title': 'معرفة المصادر التي تستشهد بـ {competitor} ولا تستشهد بك',
  'analyze_competitor_citations.where': 'الاستشهادات',
  'analyze_competitor_citations.how.open':
    'افتح الإجابات عن {q}{on} التي تذكر {competitor} ولا تذكرك',
  'analyze_competitor_citations.how.openRival': 'افتح الإجابات التي تذكر {competitor} ولا تذكرك',
  'analyze_competitor_citations.how.note':
    'دوّن لمن تعود الصفحات التي تستشهد بها: منشور إعلامي، أو موقع مراجعات، أو منتدى، أو {competitor} نفسه',
  'analyze_competitor_citations.doneWhen':
    'تعرف المصادر التي تستشهد بـ {competitor} ولا تستشهد بك.',

  'identify_citation_gaps.title.sources': 'معرفة ما تقوله {sources} عن {competitor} ولا تقوله عنك',
  'identify_citation_gaps.title':
    'العثور على المصادر التي تستشهد بـ {competitor} ولا تستشهد بك أبدًا',
  'identify_citation_gaps.where': 'الاستشهادات',
  'identify_citation_gaps.how.each': 'في كل مصدر، ابحث عن الصفحات التي تذكر {competitor}',
  'identify_citation_gaps.how.missing': 'دوّن ما تقوله هذه الصفحات عن {competitor} ولا تقوله عنك',
  'identify_citation_gaps.doneWhen': 'لديك لكل مصدر الصفحة التي تذكر {competitor} وما تقوله.',

  'identify_target_sources.title': 'اختيار المصادر التي ستكسبها أولًا، بدءًا من {source}',
  'identify_target_sources.how.first': {
    one: 'يُستشهد بـ {source} في {n} من الإجابات التي تذكر {competitor} ولا تذكرك، وعددها {read}',
    other: 'يُستشهد بـ {source} في {n} من الإجابات التي تذكر {competitor} ولا تذكرك، وعددها {read}',
  },
  'identify_target_sources.how.firstAny':
    '{source} هو المصدر الأكثر استشهادًا به في الإجابات التي تذكر {competitor} ولا تذكرك',
  'identify_target_sources.how.others': 'ثم {others}',
  'identify_target_sources.how.kind':
    'دوّن نوع كل موقع: منشور إعلامي، أو موقع مراجعات، أو منتدى، أو مرجع',
  'identify_target_sources.doneWhen': 'لديك المصادر التي ستعمل عليها مرتبة.',

  'strengthen_reference_asset.title.page':
    'جعل {page} الصفحة التي يمكن للمصادر الاستشهاد بها في {q}',
  'strengthen_reference_asset.title': 'إنشاء صفحة يمكن للمصادر الاستشهاد بها في {q}',
  'strengthen_reference_asset.how.sources':
    'أضف الحقائق والمقارنات التي يُستشهد فيها بـ {competitor} على {sources}',
  'strengthen_reference_asset.how.facts': 'أضف حقائق وأرقامًا ومقارنات يمكن للآخرين اقتباسها',
  'strengthen_reference_asset.how.public': 'اجعلها عامة وحديثة وسهلة الاقتباس، ثم انشرها',
  'strengthen_reference_asset.doneWhen.page': 'تحتوي {page} على حقائق يمكن لمصدر اقتباسها في {q}.',
  'strengthen_reference_asset.doneWhen': 'تحتوي إحدى صفحاتك على حقائق يمكن لمصدر اقتباسها في {q}.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: 'يُستشهد بـ {site} في {n} من إجابات الذكاء الاصطناعي عن الـ Prompts الخاصة بك، وهي لا تذكرك',
    other:
      'يُستشهد بـ {site} في {n} من إجابات الذكاء الاصطناعي عن الـ Prompts الخاصة بك، ولا تذكرك أي منها',
  },
  'source.figure.rival': {
    one: 'يُستشهد بـ {site} في {n} من إجابات الذكاء الاصطناعي عن الـ Prompts الخاصة بك، وهي تذكر منافسًا ولا تذكرك',
    other:
      'يُستشهد بـ {site} في {n} من إجابات الذكاء الاصطناعي عن الـ Prompts الخاصة بك: لا تذكرك أي منها، ويُذكر منافس في {rivalOnly} منها',
  },
  'source.figure.rare': {
    one: 'يُستشهد بـ {site} في {n} من إجابات الذكاء الاصطناعي عن الـ Prompts الخاصة بك، وتُذكر أنت في {withBrand}',
    other:
      'يُستشهد بـ {site} في {n} من إجابات الذكاء الاصطناعي عن الـ Prompts الخاصة بك، وتُذكر أنت في {withBrand} منها',
  },
  'source.rival': {
    one: 'يُذكر {competitor} في {n} من أحدث الإجابات التي تستشهد بـ {site}، وعددها {read}',
    other: 'يُذكر {competitor} في {n} من أحدث الإجابات التي تستشهد بـ {site}، وعددها {read}',
  },
  'source.pages': {
    one: 'الصفحة التي يستشهد بها الذكاء الاصطناعي هناك: {sitePages}',
    other: 'الصفحات التي يستشهد بها الذكاء الاصطناعي هناك أكثر من غيرها: {sitePages}',
  },

  'analyze_third_party_sources.title': 'معرفة كيف تستخدم إجابات الذكاء الاصطناعي {site}',
  'analyze_third_party_sources.how.prompts': 'اقرأ الإجابات عن {list} التي تستشهد بهذا الموقع',
  'analyze_third_party_sources.how.read': 'اقرأ الإجابات التي تستشهد بهذا الموقع، وما تقتبسه منه',
  'analyze_third_party_sources.how.others': {
    one: 'ثم افعل الشيء نفسه مع الموقع الآخر',
    other: 'ثم افعل الشيء نفسه مع المواقع الأخرى، وعددها {n}',
  },
  'analyze_third_party_sources.doneWhen':
    'تعرف أي صفحات {site} يستشهد بها الذكاء الاصطناعي، وماذا تقول.',

  'identify_inclusion_path.title': 'إيجاد طريقة مشروعة للظهور على {site}',
  'identify_inclusion_path.how.role.publication':
    'ابحث عن قنواته الخاصة: صفحة للكتّاب المساهمين أو المقالات الضيفة، أو دعوة لتعليقات الخبراء، أو نموذج تصحيح',
  'identify_inclusion_path.how.role.community':
    'اعثر على المواضيع التي تستشهد بها الإجابات، وعلى الأماكن التي يمكن لعلامة تجارية أن تجيب فيها باسمها',
  'identify_inclusion_path.how.role.social':
    'اعثر على المنشورات وصنّاع المحتوى الذين يستشهد بهم الذكاء الاصطناعي هناك، وما يمكنك نشره في الموضوعات نفسها',
  'identify_inclusion_path.how.role.review':
    'تحقق مما إذا كانت لديك صفحة على {site}: اطلب ملكيتها أو أنشئها، واطلب من عملائك تقييمات بالطريقة التي يسمح بها الموقع',
  'identify_inclusion_path.how.role.reference':
    'اقرأ كيف يقرر ما يُدرج فيه: لا يمكنك إضافة نفسك، لكن المصادر المستقلة التي تتناولك تساعد',
  'identify_inclusion_path.how.role.any':
    'ابحث عن طريقة ظهور العلامات التجارية عليه: صفحة تعريفية، أو صفحة للمساهمين، أو صفحة تقارن بين الخيارات',
  'identify_inclusion_path.how.rules':
    'اقرأ قواعده بشأن العلامات التجارية والترويج الذاتي قبل أن تبدأ',
  'identify_inclusion_path.doneWhen':
    'تعرف كيف تظهر علامة تجارية مثل علامتك على {site}، وما قواعده.',

  'prepare_contribution.title': 'إعداد ما ستضيفه إلى {site}',
  'prepare_contribution.how.role.publication':
    'اكتب مسودة تعليق خبير أو مقترح موضوع، بحقائق لا يملكها غيرك',
  'prepare_contribution.how.role.community':
    'اكتب مسودة إجابة مفيدة على الموضوع الأبرز، مع التعريف بنفسك',
  'prepare_contribution.how.role.social': 'اكتب مسودة منشور يفيد أولًا ويذكر علامتك التجارية بوضوح',
  'prepare_contribution.how.role.review': 'جهّز صفحتك: ما تقدمه، ولمن، والأسعار، ولقطات الشاشة',
  'prepare_contribution.how.role.reference':
    'اجمع المقالات والمراجعات المستقلة التي تتناول علامتك التجارية',
  'prepare_contribution.how.role.any': 'اكتب مسودة ما ستضيفه، بحيث يفيد القرّاء قبل أن يذكرك',
  'prepare_contribution.how.prompt': 'اجعله يجيب عن {q}',
  'prepare_contribution.how.page': 'ادعمه بصفحتك {page}',
  'prepare_contribution.doneWhen': 'لديك مسودة جاهزة لـ {site}.',

  'prepare_outreach.title': 'إعداد طلبك إلى {site}',
  'prepare_outreach.how.what': 'اذكر ما ستضيفه، وكيف يفيد قرّاءه',
  'prepare_outreach.how.page': 'حدّد الصفحة التي يناسبها: {sitePage}',
  'prepare_outreach.how.channel':
    'خطّط لإرساله عبر صفحة الإرسال أو صفحة التواصل الخاصة بالموقع نفسه',
  'prepare_outreach.doneWhen': 'طلبك إلى {site} جاهز للإرسال.',

  'execute_outreach.title': 'إرسال طلبك إلى {site}',
  'execute_outreach.how.channel': 'أرسله عبر صفحة الإرسال أو صفحة التواصل الخاصة بالموقع نفسه',
  'execute_outreach.how.note': 'دوّن التاريخ وما أرسلته',
  'execute_outreach.doneWhen': 'تم إرسال طلبك إلى {site}.',

  'track_third_party_status.title': 'متابعة طلبك إلى {site}',
  'track_third_party_status.how.wait': 'عُد للتحقق بعد أسبوعين',
  'track_third_party_status.how.note':
    'دوّن ما إذا أُضفت، أو رُفض طلبك، أو طُلب منك المزيد من المعلومات',
  'track_third_party_status.doneWhen': 'تعرف ما آل إليه طلبك إلى {site}.',

  'validate_third_party_presence.title': 'التحقق من أن الإجابات التي تستشهد بـ {site} تذكرك الآن',
  'validate_third_party_presence.where': 'الاستشهادات',
  'validate_third_party_presence.how.wait': 'انتظر أسبوعين بعد ظهورك على {site}',
  'validate_third_party_presence.how.compare': 'قارن بما كان عليه الوضع عند فتح الإجراء: {figure}',
  'validate_third_party_presence.doneWhen':
    'تذكرك إجابة واحدة على الأقل من إجابات الذكاء الاصطناعي التي تستشهد بـ {site}.',

  'validate_third_party_citation.title':
    'التحقق من أن عددًا أكبر من الإجابات التي تستشهد بـ {site} يذكرك',
  'validate_third_party_citation.where': 'الاستشهادات',
  'validate_third_party_citation.how.wait': 'انتظر أسبوعين بعد تغييراتك على {site}',
  'validate_third_party_citation.how.compare': 'قارن بما كان عليه الوضع عند فتح الإجراء: {figure}',
  'validate_third_party_citation.doneWhen':
    'يذكرك عدد أكبر من إجابات الذكاء الاصطناعي التي تستشهد بـ {site}.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'يذكرك أكثر من {n} من إجابات الذكاء الاصطناعي التي تستشهد بـ {site}.',
    other: 'يذكرك أكثر من {n} من إجابات الذكاء الاصطناعي التي تستشهد بـ {site}.',
  },

  'identify_target_sources.site.title': 'اختيار الموقع الذي تبدأ به: {site}',
  'analyze_competitor_content.site.title': 'معرفة ما يقوله {site} عن {competitor}',
  'analyze_competitor_content.site.how.openPage':
    'افتح {sitePage} وابحث عن المواضع التي يُذكر فيها {competitor}',
  'analyze_competitor_content.site.how.open': 'ابحث في {site} عن الصفحات التي تذكر {competitor}',
  'analyze_competitor_content.site.how.list':
    'دوّن ما تقوله عن {competitor}: حقائق، ومقارنات، وأسعار، ومراجعات',
  'analyze_competitor_content.site.how.keep': 'احتفظ بالنقاط الثلاث التي يمكنك أن تضاهيه فيها هناك',
  'analyze_competitor_content.site.doneWhen':
    'لديك ثلاث نقاط يذكرها {site} عن {competitor} ولا يذكرها عنك.',
  'identify_citation_gaps.site.title': 'العثور على صفحات {site} التي تتجاهلك',
  'identify_citation_gaps.site.how.each':
    'في كل صفحة، دوّن العلامات التجارية التي تذكرها وما تقوله عنها',
  'identify_citation_gaps.site.doneWhen':
    'تعرف أي صفحات {site} يستشهد بها الذكاء الاصطناعي دون أن تذكرك، ومن تذكر بدلًا منك.',
  'strengthen_reference_asset.how.site': 'أضف حقائق وأرقامًا ومقارنات يمكن لـ {site} اقتباسها',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: 'حصل الاستعلام {query} في Google خلال الأسبوع الماضي على {impressions} من مرات الظهور و{clicks} نقرة',
    other:
      'حصل الاستعلام {query} في Google خلال الأسبوع الماضي على {impressions} من مرات الظهور و{clicks} من النقرات',
  },
  'search.position': 'متوسط ترتيب نتيجتك {position}',
  'search.ctr':
    'ينقر {ctr}% من الباحثين على نتيجتك، بينما ينقر عادةً نحو {expected}% في هذا الترتيب',
  'search.decline': {
    one: 'انخفضت النقرات من {before} إلى {now} مقارنةً بالأسبوع السابق',
    other: 'انخفضت النقرات من {before} إلى {now} مقارنةً بالأسبوع السابق',
  },
  'search.prompt': 'يطابق هذا الاستعلام الـ Prompt الخاص بك: {prompt}',
  'search.figure.fanout': {
    one: 'بحث الذكاء الاصطناعي عن {query} أثناء الإجابة عن {n} من الـ Prompts الخاصة بك، ولا تذكرك تلك الإجابة',
    other:
      'بحث الذكاء الاصطناعي عن {query} أثناء الإجابة عن {n} من الـ Prompts الخاصة بك، ولا تذكرك أي من تلك الإجابات',
  },
  'search.rival': {
    one: 'يُذكر {competitor} في {n} من أحدث الإجابات التي بُحث فيها عن {query}، وعددها {read}',
    other: 'يُذكر {competitor} في {n} من أحدث الإجابات التي بُحث فيها عن {query}، وعددها {read}',
  },
  'search.others': 'ثم {queries}',
  'queries.more': { one: '{list} و{n} آخر', other: '{list} و{n} أخرى' },
  'search.others.count': {
    one: 'ثم الاستعلام الآخر',
    other: 'ثم الاستعلامات الأخرى، وعددها {n}',
  },

  'analyze_gsc_demand.title': 'معرفة كيف يبحث الناس عن {query} في Google',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'تعرف كم مرة يُبحث عن {query}، وكم مرة يُنقر على نتيجتك، وأي Prompt يتتبع هذا الاستعلام.',

  'analyze_gsc_ctr.title': 'معرفة لماذا ينقر قليل من الباحثين عن {query} على نتيجتك',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search': 'ابحث عن {query} في Google واقرأ عنوان نتيجتك ووصفها',
  'analyze_gsc_ctr.how.compare':
    'قارنهما بالنتائج التي تظهر فوق نتيجتك: ما الذي تَعِد به ولا تَعِد به نتيجتك؟',
  'analyze_gsc_ctr.doneWhen': 'تعرف ما الذي ستغيّره في العنوان والوصف من أجل {query}.',

  'map_queries_to_prompts.title': 'ربط كل استعلام بالـ Prompt الذي يتتبعه',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': 'يطابق {query} الـ Prompt الخاص بك: {prompt}',
  'map_queries_to_prompts.how.none': 'لا يوجد Prompt لـ {query} بعد: أضف Prompt يطرح هذا السؤال',
  'map_queries_to_prompts.how.rest': {
    one: 'تحقق من الاستعلام الآخر بالطريقة نفسها',
    other: 'تحقق من الاستعلامات الأخرى بالطريقة نفسها، وعددها {n}',
  },
  'map_queries_to_prompts.doneWhen': 'لكل استعلام Prompt يتتبعه في إجابات الذكاء الاصطناعي.',

  'validate_gsc.title': 'التحقق من نقرات Google على {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'انتظر أسبوعين بعد نشر تغييراتك',
  'validate_gsc.how.compare': 'قارن بما كان عليه الوضع عند فتح الإجراء: {figure}',
  'validate_gsc.doneWhen': 'تبقى النقرات على {query} كما هي أو تزداد.',
  'validate_gsc.doneWhen.back': {
    one: 'عادت النقرات على {query} إلى {clicksBefore} في الأسبوع.',
    other: 'عادت النقرات على {query} إلى {clicksBefore} في الأسبوع.',
  },
  'validate_gsc.doneWhen.ctr': 'ينقر أكثر من {ctr}% من الباحثين عن {query} على نتيجتك.',

  'analyze_fanout_gap.title': 'معرفة ما يجده الذكاء الاصطناعي عندما يبحث عن {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'أجرى الذكاء الاصطناعي هذا البحث أثناء الإجابة عن {list}',
  'analyze_fanout_gap.how.pages':
    'افتح تلك الإجابات ودوّن الصفحات التي وجدها البحث، وما إذا كانت إحداها صفحتك',
  'analyze_fanout_gap.doneWhen':
    'تعرف الصفحات التي يجدها الذكاء الاصطناعي لـ {query}، وما إذا كانت إحداها صفحتك.',

  'prioritize_targets.search.title': 'البدء بالاستعلام {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'لديك الاستعلامات التي ستعمل عليها مرتبة.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country': 'تذكرك {now}% من إجابات الذكاء الاصطناعي في {region}، مقابل {before}% في {best}',
  'place.platformGap':
    'تذكرك {platform} أو تستشهد بك في {now}% من الـ Prompts الخاصة بك، مقابل {before}% على {best}',
  'place.platformFall':
    'ذكرتك {platform} في {before}% من إجاباتها في الأسبوع السابق، وفي {now}% هذا الأسبوع',
  'paid.figure':
    'ارتفع إنفاقك على Google Ads على عبارات البحث الخاصة بهذا الـ Prompt من {before} إلى {now} خلال آخر 30 يومًا',
  'paid.clicks': {
    one: 'حصلت تلك الإعلانات على نقرة واحدة',
    other: 'حصلت تلك الإعلانات على {n} من النقرات',
  },
  'paid.terms': 'عبارات البحث: {terms}',
  'analyze_country_gap.title': 'معرفة لماذا يذكرك الذكاء الاصطناعي أقل في {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'ابدأ بالـ Prompts التي يجيب عنها الذكاء الاصطناعي في {region} دون أن يذكرك: {list}',
  'analyze_country_gap.how.compare':
    'قارن إجاباتها في {region} و{bestRegion}: دوّن المصادر والعلامات التجارية التي تستشهد بها كل إجابة',
  'analyze_country_gap.how.cited':
    'دوّن المصادر والعلامات التجارية التي تستشهد بها الإجابات في {region}',
  'analyze_country_gap.how.local':
    'تحقق من أن صفحاتك تخاطب جمهور {region}: الأسعار المحلية والتوصيل واللغات والأمثلة',
  'analyze_country_gap.doneWhen': 'تعرف ما تستشهد به الإجابات في {region} ولا تغطيه صفحاتك.',
  'validate_country_visibility.title': 'التحقق من أن الذكاء الاصطناعي يذكرك أكثر في {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'انتظر أسبوعين بعد نشر تغييراتك',
  'validate_country_visibility.how.compare': 'قارن بما كان عليه الوضع عند فتح الإجراء: {figure}',
  'validate_country_visibility.doneWhen':
    'تذكرك إجابات الذكاء الاصطناعي في {region} أكثر مما كانت تذكرك عند فتح الإجراء.',
  'validate_country_visibility.doneWhen.more':
    'تذكرك أكثر من {rateNow}% من إجابات الذكاء الاصطناعي في {region}.',
  'validate_platform_visibility.how.compare': 'قارن بما كان عليه الوضع عند فتح الإجراء: {figure}',
  'review_paid_overlap.title': 'مراجعة إنفاقك على Google Ads لـ {paidPrompt}',
  'review_paid_overlap.where': 'الإعلانات',
  'review_paid_overlap.how.check':
    'تذكرك إجابات الذكاء الاصطناعي بالفعل في المراتب الأولى لهذا الـ Prompt: تحقق مما إذا كانت الإعلانات تجلب مبيعات لا تجلبها تلك الإجابات',
  'review_paid_overlap.how.decide':
    'اخفض عروض الأسعار أو أوقف العبارات مؤقتًا لمدة أسبوعين، وراقب مبيعاتك',
  'review_paid_overlap.doneWhen':
    'قررت الإبقاء على الإنفاق على {paidPrompt} أو خفضه أو إيقافه مؤقتًا.',
  'check_product_prices.title': 'تحقق من سعر {products}',
  'check_product_prices.where': 'متجرك وملف المنتجات',
  'check_product_prices.how.product':
    '{product}: يعرض الذكاء الاصطناعي {shown}، وفي الكتالوج {price}',
  'check_product_prices.how.page':
    'افتح صفحة المنتج وتأكد أن السعر الظاهر والسعر في البيانات المنظمة هما سعر الكتالوج',
  'check_product_prices.how.feed':
    'تحقق من السعر نفسه في ملف المنتجات أو حساب التاجر، واطلب قراءته من جديد إن كان قديمًا',
  'check_product_prices.doneWhen':
    'تعطي صفحة المنتج وبياناتها المنظمة وملف المنتجات السعر نفسه لـ {products}.',
  'link_in_stock_products.title': 'اربط {products} بمنتجات متوفرة',
  'link_in_stock_products.where': 'صفحات المنتجات النافدة',
  'link_in_stock_products.how.product':
    '{product} (إجابات الذكاء الاصطناعي في 7 أيام: {n}): أضف رابطًا إلى منتج مشابه متوفر',
  'link_in_stock_products.how.link':
    '{product} (إجابات الذكاء الاصطناعي في 7 أيام: {n}): أضف روابط إلى {links}',
  'link_in_stock_products.how.back':
    'إن كان المنتج سيعود، فاذكر الموعد في صفحته وحدّث ملف المنتجات فور توفره',
  'link_in_stock_products.doneWhen':
    'ترتبط صفحة {products} بمنتج متوفر، أو عاد المنتج إلى المخزون.',
};
