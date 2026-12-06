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

  'optimize_content.pageOnly.title': 'تحديث {page} ليتمكن الذكاء الاصطناعي من الاقتباس منها',
  'optimize_content.pageOnly.how.open': 'افتح {url}',
  'optimize_content.pageOnly.how.answer':
    'ضع في الأعلى إجابة مباشرة من جملتين عن السؤال الرئيسي للصفحة',
  'optimize_content.pageOnly.how.faq': 'أضف أسئلة شائعة قصيرة بما يسأله المشترون عن ذلك',
  'optimize_content.pageOnly.how.publish': 'انشر التغيير',
  'optimize_content.pageOnly.doneWhen': 'تبدأ {page} بإجابة مباشرة، وأسئلتها الشائعة منشورة.',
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
};
