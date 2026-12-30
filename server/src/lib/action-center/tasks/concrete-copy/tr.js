/**
 * Concrete tasks' words in Turkish (en.js has the keys). A quoted prompt,
 * page or name never takes a suffix: a word after it ("sayfası", "markası",
 * "için") carries the grammar.
 */
export default {
  'quote.open': '“',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' ve ',
  'subject.more': { other: '{q} ve ilgili {n} Prompt' },
  'engines.any': 'AI',
  on: ' ({platforms})',
  answers: '{q} için AI yanıtları{on}',

  'analyze_competitor_visibility.title':
    '{subject} için {competitor} markasının sizden önce anıldığı yanıtları görün',
  'analyze_competitor_visibility.how.open': '{q} için AI yanıtlarını açın{on}',
  'analyze_competitor_visibility.how.mark':
    '{competitor} markasını anıp sizi anmayan her yanıtı işaretleyin',
  'analyze_competitor_visibility.how.pages':
    '{competitor} markasının yanında kaynak gösterilen sayfaları not edin',
  'analyze_competitor_visibility.doneWhen':
    '{q} için {competitor} markasını anıp sizi anmayan yanıtları listeleyebiliyorsunuz.',

  'analyze_ai_responses.title': '{subject} için {engines} yanıtlarını okuyun',
  'analyze_ai_responses.how.open': '{q} için her yanıtı açın{on}',
  'analyze_ai_responses.how.brands': 'Her yanıtın andığı markaları sırasıyla not edin',
  'analyze_ai_responses.how.pages': 'Her yanıtın kaynak gösterdiği sayfaları not edin',
  'analyze_ai_responses.doneWhen':
    '{q} için her yanıtın kimleri andığını ve hangi sayfaları kaynak gösterdiğini biliyorsunuz.',

  'analyze_competitor_content.title.rivalPage':
    '{q} için {competitor} markasının kaynak gösterilen sayfasını ({rivalPage}) kendi sayfanızla karşılaştırın',
  'analyze_competitor_content.title':
    '{competitor} markasının {q} için yayımladıklarını kendi sayfanızla karşılaştırın',
  'analyze_competitor_content.how.openRivalPage': '{url} adresini açın',
  'analyze_competitor_content.how.openCited':
    '{q} için AI yanıtlarında kaynak gösterilen {competitor} sayfalarını açın',
  'analyze_competitor_content.how.list':
    'Sizin sayfanızın yanıtlamayıp onun yanıtladıklarını listeleyin: bilgiler, karşılaştırmalar, fiyatlar, SSS',
  'analyze_competitor_content.how.keep': 'Kendi sayfanıza eklemeye değer üç noktayı seçin',
  'analyze_competitor_content.doneWhen':
    '{competitor} markasının ele alıp sizin sayfanızın ele almadığı üç nokta elinizde.',

  'analyze_citations.title':
    '{subject} için AI yanıtlarında kaynak gösterilen sayfaları listeleyin{cited}',
  'analyze_citations.how.open': '{subject} için yanıtlardaki kaynakları açın',
  'analyze_citations.how.whose':
    'Kaynak gösterilen sayfaların hangilerinin size, bir rakibe ya da üçüncü bir tarafa ait olduğunu not edin',
  'analyze_citations.how.top': 'En çok kaynak gösterilen sayfanın neleri ele aldığını not edin',
  'analyze_citations.doneWhen':
    'Hangi sayfaların kaynak gösterildiğini, kime ait olduklarını ve sizinkinin aralarında olup olmadığını biliyorsunuz.',

  'identify_content_gaps.title.page': '{page} sayfasında {subject} için eksik olanları bulun',
  'identify_content_gaps.title': 'Sitenizde {subject} için eksik olanları bulun',
  'identify_content_gaps.how.ask':
    '{q} sorusunu bir alıcı gibi sorun ve içindeki soruları not edin',
  'identify_content_gaps.how.check.page':
    'Bunlardan hangilerini {page} sayfasının yanıtladığını kontrol edin',
  'identify_content_gaps.how.check':
    'Bunlardan hangilerini sayfalarınızın yanıtladığını kontrol edin',
  'identify_content_gaps.how.list': 'Sitenizde henüz hiçbir sayfanın yanıtlamadıklarını listeleyin',
  'identify_content_gaps.doneWhen':
    '{q} içindeki, sitenizin yanıtlamadığı soruların kısa bir listesi elinizde.',
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Şu sayfaların yanıtsız bıraktığı soruları bulun: {pages}',
  'identify_content_gaps.pages.how.checks':
    '{first} sayfasının Site Denetimi sonuçlarında şu kontrollerin bulduklarını okuyun: {checks}',
  'identify_content_gaps.pages.how.audit':
    '{first} sayfasının Site Denetimi sonuçlarında içerik kontrollerinin bulduklarını okuyun',
  'identify_content_gaps.pages.how.list':
    'Her sayfanın yanıtlaması gerekip yanıtlamadığı soruları listeleyin, ardından diğer sayfalar için de aynısını yapın',
  'identify_content_gaps.pages.doneWhen': '{pages} için her sayfada yanıtlanacak sorular elinizde.',

  'optimize_content.pageOnly.title':
    '{page} sayfasını AI tarafından alıntılanabilecek şekilde güncelleyin',
  'optimize_content.pageOnly.how.open': '{url} adresini açın',
  'optimize_content.pageOnly.how.answer':
    'Sayfanın ana sorusuna iki cümlelik, doğrudan bir yanıtı en üste koyun',
  'optimize_content.pageOnly.how.faq':
    'Alıcıların bu konuda sorduğu sorularla kısa bir SSS ekleyin',
  'optimize_content.pageOnly.how.publish': 'Değişikliği yayınlayın',
  'optimize_content.pageOnly.doneWhen':
    '{page} sayfası doğrudan bir yanıtla açılıyor ve SSS bölümü yayında.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title':
    'Şu sayfaları AI tarafından alıntılanabilecek şekilde güncelleyin: {pages}',
  'optimize_content.pages.how.first':
    '{first} sayfasını açın ve ele aldığı soruyu ilk iki cümlesinde yanıtlayın',
  'optimize_content.pages.how.others':
    'Diğer sayfalarda da aynısını yapın, ardından değişiklikleri yayınlayın',
  'optimize_content.pages.doneWhen':
    '{pages} için her sayfa doğrudan bir yanıtla açılıyor ve bir SSS bölümü içeriyor.',
  'optimize_content.title.page':
    '{page} sayfasını {subject} için yanıt verecek şekilde güncelleyin',
  'optimize_content.title': '{subject} için yanıt vermesi gereken sayfayı güncelleyin',
  'optimize_content.how.answer': 'Sayfanın ilk paragrafına {q} için doğrudan bir yanıt ekleyin',
  'optimize_content.how.faq':
    'Kaynak gösterilen sayfaların verip sizinkinde eksik olan bilgileri kısa bir SSS olarak ekleyin',
  'optimize_content.how.compare': '{competitor} ile nasıl karşılaştırıldığınızı açıkça yazın',
  'optimize_content.how.publish': 'Değişikliği yayınlayın',
  'optimize_content.doneWhen.page':
    '{page} sayfası ilk paragrafında {q} için yanıt veriyor ve değişiklik yayında.',
  'optimize_content.doneWhen':
    'Sayfa ilk paragrafında {q} için yanıt veriyor ve değişiklik yayında.',

  'refresh_content.title.subject': '{page} sayfasını {subject} için yenileyin',
  'refresh_content.title': '{page} sayfasını yenileyin',
  'refresh_content.how.open': '{url} adresini açın',
  'refresh_content.how.facts':
    'Güncelliğini yitirmiş bilgileri, fiyatları ve tarihleri güncelleyin',
  'refresh_content.how.answer': '{q} için doğrudan bir yanıt ekleyin',
  'refresh_content.how.changes': 'Yazıldığından bu yana değişenleri ekleyin',
  'refresh_content.how.publish': 'Yeni bir “güncellendi” tarihiyle yayınlayın',
  'refresh_content.doneWhen':
    '{page} sayfası bu yılın bilgilerini ve yeni bir “güncellendi” tarihini gösteriyor.',

  'create_content_brief.title.work': '{work} için brief hazırlayın',
  'create_content_brief.title':
    '{subject} için yanıt verecek yeni bir sayfanın brief’ini hazırlayın',
  'create_content_brief.how.prompt': "Önce yanıtladığı Prompt'u belirtin: {q}",
  'create_content_brief.how.questions':
    'AI yanıtlarından ve kaynak gösterdikleri sayfalardan yola çıkarak yanıtlaması gereken soruları listeleyin',
  'create_content_brief.how.competitor':
    'Daha iyisini yapmak için {competitor} sayfalarının neleri ele aldığını not edin',
  'create_content_brief.how.beat': 'Geçmesi gereken sayfaları not edin',
  'create_content_brief.doneWhen':
    "Brief; Prompt'u, yanıtlanacak soruları ve geçilmesi gereken sayfaları belirtiyor.",

  'create_content_draft.title.work': '{work} taslağını yazın',
  'create_content_draft.title': '{subject} için yanıt veren yeni bir sayfanın taslağını yazın',
  'create_content_draft.how.brief': 'Brief’ten yola çıkarak yazın',
  'create_content_draft.how.answer': 'İlk paragrafta {q} için yanıt verin',
  'create_content_draft.how.faq': 'İlgili sorular için kısa bir SSS ekleyin',
  'create_content_draft.doneWhen':
    'Taslak ilk paragrafında {q} için yanıt veriyor ve yayınlanmaya hazır.',

  'strengthen_entity_content.title':
    'Sayfalarınızın {subject} için ne sunduğunuzu açıkça söylemesini sağlayın',
  'strengthen_entity_content.where': 'Hakkımızda ve ürün sayfalarınız',
  'strengthen_entity_content.how.check':
    'Hakkımızda ve ürün sayfalarınızın {q} için sunduklarınızı nasıl anlattığını kontrol edin',
  'strengthen_entity_content.how.same':
    'Her sayfada aynı marka adını, kategoriyi ve iddiaları kullanın',
  'strengthen_entity_content.how.facts':
    'AI yanıtlarının başkaları için tekrarlayıp sizin için atladığı bilgileri ekleyin',
  'strengthen_entity_content.doneWhen':
    'Hakkımızda ve ürün sayfalarınız {q} için sunduklarınızı aynı sözcüklerle anlatıyor.',

  'add_internal_links.title': 'İlgili sayfalardan {page} sayfasına bağlantı verin',
  'add_internal_links.how.find.subject': '{subject} ile ilgili iki ya da üç sayfanızı bulun',
  'add_internal_links.how.find': 'Aynı konudaki iki ya da üç sayfanızı bulun',
  'add_internal_links.how.link':
    'Her birine, neyi yanıtladığını anlatan sözcüklerle {page} sayfasına bir bağlantı ekleyin',
  'add_internal_links.doneWhen': 'En az iki ilgili sayfa {page} sayfasına bağlantı veriyor.',
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Aynı konudaki sayfalarınızla başlayın: {from}',
  'add_internal_links.pages.title': 'İlgili sayfalardan şu sayfalara bağlantı verin: {pages}',
  'add_internal_links.pages.how.find':
    '{first} sayfasıyla aynı konudaki iki ya da üç sayfanızı bulun',
  'add_internal_links.pages.how.each': 'Diğer sayfaların her biri için de aynısını yapın',
  'add_internal_links.pages.doneWhen':
    '{pages} için her sayfaya en az iki ilgili sayfa bağlantı veriyor.',

  'publish_content.title.page': '{page} sayfasındaki güncellemeyi yayınlayın',
  'publish_content.title.work': '{work} içeriğini yayınlayın',
  'publish_content.title': '{subject} için yanıt veren sayfayı yayınlayın',
  'publish_content.how.publish': 'Değişikliği yayınlayın',
  'publish_content.how.check': 'Yayındaki sayfayı açın ve yeni metnin orada olduğunu kontrol edin',
  'publish_content.doneWhen.page': '{page} sayfası yeni metni yayında gösteriyor.',
  'publish_content.doneWhen': 'Yeni sayfa yayında.',

  'validate_ai_visibility.title':
    '{subject} için {engines} yanıtlarında adınızın geçtiğini kontrol edin',
  'validate_ai_visibility.how.open': 'Sonraki çalıştırmalardan sonra {q} için yanıtları açın',
  'validate_ai_visibility.how.note': 'Artık hangi platformlarda adınızın geçtiğini not edin',
  'validate_ai_visibility.doneWhen':
    '{q} için adınızı anan yanıt sayısı, aksiyon açıldığındakinden fazla.',

  'validate_competitive_gap.title': '{subject} için {competitor} ile aranızdaki farkı kontrol edin',
  'validate_competitive_gap.how.open': 'Sonraki çalıştırmalardan sonra {q} için yanıtları açın',
  'validate_competitive_gap.how.count':
    '{competitor} markasını anan yanıtları ve sizi anan yanıtları sayın',
  'validate_competitive_gap.doneWhen':
    '{q} için sizi anan yanıt sayısı, {competitor} markasını ananlar kadar.',

  'validate_platform_visibility.title.subject':
    '{subject} için {platform} yanıtlarında adınızın geçtiğini kontrol edin',
  'validate_platform_visibility.title':
    '{platform} yanıtlarında adınızın yeniden geçtiğini kontrol edin',
  'validate_platform_visibility.where.subject': '{q} için {platform} yanıtları',
  'validate_platform_visibility.how.open':
    'Sonraki çalıştırmalardan sonra {platform} yanıtlarını açın',
  'validate_platform_visibility.how.note': 'Adınızın geçip geçmediğini not edin',
  'validate_platform_visibility.doneWhen.subject':
    '{platform} yanıtları {q} için adınızı düşüşten önceki kadar sık anıyor.',
  'validate_platform_visibility.doneWhen':
    '{platform} yanıtları adınızı düşüşten önceki kadar sık anıyor.',

  'validate_citations.title':
    '{subject} için AI yanıtlarının {page} sayfasını kaynak gösterdiğini kontrol edin',
  'validate_citations.how.open':
    'Sonraki çalıştırmalardan sonra {subject} için yanıtlardaki kaynakları açın',
  'validate_citations.how.look': '{page} sayfasını arayın',
  'validate_citations.doneWhen': '{q} için en az bir yanıt {page} sayfasını kaynak gösteriyor.',

  'validate_mentions.title': '{subject} için yanıtlarda adınızın yeniden geçtiğini kontrol edin',
  'validate_mentions.how.open': 'Sonraki çalıştırmalardan sonra {q} için yanıtları açın',
  'validate_mentions.how.note': 'Adınızın geçip geçmediğini not edin',
  'validate_mentions.doneWhen': '{q} için yanıtlar adınızı yeniden anıyor.',

  'measure_action_outcome.title': '{subject} için sonucu ölçün',
  'measure_action_outcome.how.wait': 'Değişiklikten sonra iki haftalık çalıştırmaları bekleyin',
  'measure_action_outcome.how.compare':
    "Bu Prompt'lardaki görünürlüğünüzü aksiyon açıldığındakiyle karşılaştırın",
  'measure_action_outcome.doneWhen':
    "Bu Prompt'lardaki görünürlüğünüz, aksiyon açıldığındakinden yüksek.",

  'analyze_prompt_gap.title': '{subject} için yanıtlarda neden yer almadığınızı görün',
  'analyze_prompt_gap.how.open': '{q} için yanıtları açın{on}',
  'analyze_prompt_gap.how.note': 'Sizin yerinize andıkları markaları ve sayfaları not edin',
  'analyze_prompt_gap.doneWhen':
    '{q} için yanıtların sizin yerinize kimleri andığını ve hangi sayfaları kaynak gösterdiğini biliyorsunuz.',

  'map_prompts_to_content.title': '{subject} için yanıt verecek sayfayı seçin',
  'map_prompts_to_content.how.search': 'Sitenizde {q} ile ilgili sayfaları arayın',
  'map_prompts_to_content.how.pick':
    'Soruya en yakın olanı seçin ya da hiçbirinin uymadığını not edin',
  'map_prompts_to_content.doneWhen':
    '{q} için yanıt verecek bir sayfa seçildi ya da yeni bir sayfa gerektiği belirlendi.',

  'analyze_visibility_change.title': '{subject} için yanıtlarda neyin değiştiğini görün',
  'analyze_visibility_change.how.compare':
    '{q} için bu haftanın yanıtlarını geçen haftanınkilerle karşılaştırın',
  'analyze_visibility_change.how.note':
    'Kimlerin eklendiğini ya da çıktığını ve artık hangi sayfaların kaynak gösterildiğini not edin',
  'analyze_visibility_change.doneWhen':
    '{q} için yanıtlarda neyin ve neden değiştiğini söyleyebiliyorsunuz.',

  'analyze_mention_context.title': '{subject} için artık adınızı anmayan yanıtları okuyun',
  'analyze_mention_context.how.open': '{q} için yanıtları açın{on}',
  'analyze_mention_context.how.note':
    'Sizin yerinize kimin anıldığını ve hangi sayfaların kaynak gösterildiğini not edin',
  'analyze_mention_context.doneWhen':
    '{q} için yanıtların sizin yerinize kimi andığını biliyorsunuz.',

  'analyze_platform_gap.title.subject':
    '{platform} yanıtlarının {subject} için neden artık adınızı anmadığını görün',
  'analyze_platform_gap.title': '{platform} yanıtlarının nerede adınızı anmayı bıraktığını görün',
  'analyze_platform_gap.where.subject': '{q} için {platform} yanıtları',
  'analyze_platform_gap.how.open.subject': '{q} için {platform} yanıtlarını açın',
  'analyze_platform_gap.how.open': '{platform} yanıtlarını açın',
  'analyze_platform_gap.how.compare':
    'Bunları, adınızı hâlâ anan başka bir platformun yanıtlarıyla karşılaştırın',
  'analyze_platform_gap.how.pages': 'Her birinin kaynak gösterdiği sayfaları not edin',
  'analyze_platform_gap.doneWhen':
    '{platform} yanıtlarının sizinki yerine hangi sayfaları kaynak gösterdiğini biliyorsunuz.',

  'identify_target_pages.title.page': '{subject} için kazanan sayfanın {page} olduğunu doğrulayın',
  'identify_target_pages.title': '{subject} için kazanan sayfanızı bulun',
  'identify_target_pages.how.open': '{subject} için yanıtlardaki kaynakları açın',
  'identify_target_pages.how.find':
    'Sayfalarınızdan hangisinin kaynak gösterildiğini ya da buna en yakın olduğunu bulun',
  'identify_target_pages.doneWhen': '{q} için üzerine inşa edeceğiniz tek sayfa belli.',

  'analyze_winning_pages.title':
    '{subject} için AI yanıtlarında kaynak gösterilen sayfaların ortak noktalarını görün',
  'analyze_winning_pages.how.open': '{subject} için yanıtlarda kaynak gösterilen sayfaları açın',
  'analyze_winning_pages.how.note':
    'Ortak yönlerini not edin: doğrudan bir yanıt, bir liste, bir tablo, bir tarih',
  'analyze_winning_pages.doneWhen':
    'Kaynak gösterilen sayfaların paylaştığı iki ya da üç özellik elinizde.',

  // Named prompts, a new page's address and the proof a page needs (AC
  // maturity plan, PR 2; en.js explains the values).
  'prompts.more': { other: '{list} ve {n} Prompt daha' },
  'path.guides': 'rehber',
  'path.compare': 'karsilastirma',
  'path.glossary': 'sozluk',
  'path.help': 'yardim',
  'path.resources': 'kaynaklar',
  'newPage.where': 'Yeni sayfa · önerilen adres {path}',
  'newPage.why': "Sayfalarınızın hiçbiri henüz bu Prompt'lara yanıt vermiyor.",
  'newPage.why.closest':
    "Sayfalarınızın hiçbiri henüz bu Prompt'lara yanıt vermiyor. En yakını {closest} sayfası: önce onu kontrol edin.",
  'newPage.why.folder': 'Siteniz bu tür sayfaları {folder} klasöründe tutuyor.',

  'analyze_topic_gap.title': "{topic} konusunda hangi Prompt'ların sizi dışarıda bıraktığını görün",
  'analyze_topic_gap.where': 'Bu aksiyonun Etkilenen sekmesi, {topic} konusu altında',
  'analyze_topic_gap.how.open': 'Her Prompt için her platformda kaç gün göründüğünüzü okuyun',
  'analyze_topic_gap.how.cited': 'Sizin yerinize kaynak gösterilen siteleri not edin',
  'analyze_topic_gap.how.mark': "Hiç görünmediğiniz Prompt'ları işaretleyin",
  'analyze_topic_gap.doneWhen':
    "{topic} konusunda hangi Prompt'ların sizi dışarıda bıraktığını ve sizin yerinize kimin kaynak gösterildiğini biliyorsunuz.",

  'cluster_prompts.title': "Prompt'ları sordukları soruya göre gruplayın: {subject}",
  'cluster_prompts.how.group': "Tek bir yanıtın karşıladığı Prompt'ları bir araya getirin: {list}",
  'cluster_prompts.how.heading': 'Sayfada her gruba tek bir başlık verin',
  'cluster_prompts.doneWhen': { other: "{n} Prompt'un her biri tek bir başlığın altında." },

  'identify_new_content_need.title':
    '{subject} için yanıt veren bir sayfanız olmadığını doğrulayın',
  'identify_new_content_need.how.closest':
    'Elinizdeki en yakın sayfa olan {closestUrl} adresini açın ve {q} için yanıt verip vermediğini kontrol edin',
  'identify_new_content_need.how.search': 'Sitenizde {q} için yanıt veren bir sayfa arayın',
  'identify_new_content_need.how.instead':
    'Varsa, yeni bir sayfa yazmak yerine o sayfayı güncelleyin',
  'identify_new_content_need.doneWhen.path':
    '{path} adresindeki yeni sayfa onaylandı ya da onun yerine mevcut bir sayfa seçildi.',
  'identify_new_content_need.doneWhen':
    'Yeni bir sayfa onaylandı ya da onun yerine mevcut bir sayfa seçildi.',

  'create_content_brief.title.newPage':
    '{subject} için {path} adresindeki yeni sayfanın brief’ini hazırlayın',
  'create_content_brief.how.headings': "Her Prompt'u bir başlık yapın: {list}",
  'create_content_brief.how.structure.comparison':
    "Bu Prompt'ların sorduğu seçenekleri karşılaştıran bir tablo planlayın",
  'create_content_brief.how.structure.best_of':
    'Her seçim için tek satırlık bir gerekçe içeren sıralı bir liste planlayın',
  'create_content_brief.how.structure.guide':
    'Adımları sırasıyla, her birine bir başlık vererek planlayın',
  'create_content_brief.how.structure.definition':
    'İki cümlelik bir tanımla başlayın, ardından ayrıntılara geçin',
  'create_content_brief.how.structure.buying_guide':
    'Nasıl seçim yapılacağını ölçüt ölçüt, her birine uyan ürünlerle planlayın',

  'create_content_draft.how.answerEach':
    "Her başlığın altında, o başlığın Prompt'una ilk 40–60 kelimede yanıt verin",
  'create_content_draft.how.proof.ecommerce':
    "Her Prompt'a uyan ürünleri fiyatıyla ve seçimi belirleyen özelliğiyle gösterin",
  'create_content_draft.how.proof.b2b':
    'Her yanıtın kimin için olduğunu, maliyetini ve bir müşteri örneğini yazın',
  'create_content_draft.how.proof.b2c':
    'Fiyatını, nerede sunulduğunu ve nasıl rezervasyon ya da kayıt yapılacağını yazın',
  'create_content_draft.how.proof.app': 'Her adımı uygulamanızda, bir ekran görüntüsüyle gösterin',
  'create_content_draft.how.proof.none':
    'Her yanıtı bir bilgi, bir rakam ya da bir örnekle destekleyin',
  'create_content_draft.doneWhen.newPage':
    '{path} adresindeki taslak {list} için, her birine kendi başlığı altında yanıt veriyor.',
  'create_content_draft.doneWhen.list':
    'Bir taslak {list} için, her birine kendi başlığı altında yanıt veriyor ve yayınlanmaya hazır.',

  'add_internal_links.newPage.title':
    '{closest} sayfasından {path} adresindeki yeni sayfaya bağlantı verin',
  'add_internal_links.newPage.how.open': '{closestUrl} adresini açın',
  'add_internal_links.newPage.how.link':
    '{topic} konusunu anan sözcüklere {path} adresine giden bir bağlantı ekleyin',
  'add_internal_links.newPage.doneWhen': '{closest} sayfası {path} adresine bağlantı veriyor.',

  'publish_content.title.newPage': '{path} adresindeki sayfayı yayınlayın',
  'publish_content.how.track': { other: "Sayfanın {n} Prompt'unu takip etmeye devam edin" },
  'publish_content.doneWhen.newPage':
    '{path} adresindeki sayfa yayında ve {list} için yanıt veriyor.',

  'optimize_content.how.answerEach':
    'Şunların her birine kendi başlığı altında, ilk cümlelerde yanıt verin: {list}',

  'validate_topic_sov.title':
    "Değişiklikten sonra {topic} konusundaki Prompt'ları yeniden kontrol edin",
  'validate_topic_sov.where': 'Bu aksiyonun Etkilenen sekmesi, {topic} konusu altında',
  'validate_topic_sov.how.wait':
    'Sayfa yayına girdikten sonra iki haftalık çalıştırmaları bekleyin',
  'validate_topic_sov.how.compare':
    'Her Prompt için her platformda kaç gün göründüğünüzü bugünküyle karşılaştırın',
  'validate_topic_sov.doneWhen':
    "{topic} konusundaki Prompt'larda aksiyon açıldığındakinden daha sık görünüyorsunuz.",

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': { other: '{list} ve {n} sayfa daha' },
  'identify_target_pages.pages.title': 'Üzerinde çalışılacak sayfaları doğrulayın: {pages}',
  'identify_target_pages.pages.how.open': 'Şu sayfaları açın: {pages}',
  'identify_target_pages.pages.how.age': { other: 'En eskisi en son {n} gün önce güncellendi' },
  'identify_target_pages.pages.how.drop':
    'Artık var olmayan ya da önemini yitirmiş olanları listeden çıkarın',
  'identify_target_pages.pages.doneWhen': 'Değiştirilecek sayfaların listesi elinizde.',

  'analyze_site_audit.title': '{pages} için Site Denetimi sonuçlarını açın',
  'analyze_site_audit.where': 'Site Denetimi, sayfa sayfa',
  'analyze_site_audit.how.open':
    'Önce {first} sayfasının son denetimini, ardından diğer sayfalarınkini açın',
  'analyze_site_audit.how.checks':
    'Şu kontrollerin her birinin nerede başarısız olduğunu not edin: {checks}',
  'analyze_site_audit.how.list':
    'Başarısız olan her kontrolü ve hangi sayfada başarısız olduğunu not edin',
  'analyze_site_audit.doneWhen': '{pages} için her sayfada neyin başarısız olduğunu biliyorsunuz.',

  'prioritize_targets.pages.title': 'Şu sayfaları önem sırasına koyun, en önemlisi başta: {pages}',
  'prioritize_targets.pages.how.visits':
    'AI yanıtlarının kaynak gösterdiği ya da ziyaretçi gönderdiği sayfalarla başlayın',
  'prioritize_targets.pages.how.checks': 'Ardından en çok kontrolde başarısız olan sayfalara geçin',
  'prioritize_targets.pages.doneWhen': '{pages} için hangi sırayla çalışacağınız belli.',

  'fix_technical_issue.title': '{pages} üzerinde başarısız olan kontrolleri düzeltin',
  'fix_technical_issue.how.checks': '{first} sayfasından başlayarak şunları düzeltin: {checks}',
  'fix_technical_issue.how.each':
    '{first} sayfasından başlayarak her sayfanın denetimini açın ve başarısız olanları düzeltin',
  'fix_technical_issue.how.live': 'Değişiklikleri yayınlayın',
  'fix_technical_issue.doneWhen': 'Düzeltmeler {pages} üzerinde yayında.',

  'fix_crawler_access.title.bots': '{pages} üzerinde {bots} taramasına izin verin',
  'fix_crawler_access.title': '{pages} için AI tarayıcılarına erişim açın',
  'fix_crawler_access.how.robots': '{robots} dosyasında {bots} için Disallow kurallarını kaldırın',
  'fix_crawler_access.how.robotsAny':
    '{robots} dosyasında AI tarayıcılarını engelleyen kurallar olup olmadığını kontrol edin',
  'fix_crawler_access.how.firewall':
    'Güvenlik duvarınızı ya da CDN hizmetinizi yöneten kişiden {firewall} için erişim açmasını isteyin',
  'fix_crawler_access.how.check':
    '{first} sayfasını oturum açmadan açın ve yüklendiğini kontrol edin',
  'fix_crawler_access.doneWhen.bots': '{pages} artık {bots} tarafından taranabiliyor.',
  'fix_crawler_access.doneWhen': '{pages} artık AI tarayıcılarına açık.',

  'fix_structured_data.title': '{pages} üzerindeki yapılandırılmış verileri düzeltin',
  'fix_structured_data.how.types':
    'Sayfalardaki {types} işaretlemesini koruyun ve geçerli hâle getirin',
  'fix_structured_data.how.add':
    'Her sayfanın ne olduğunu söyleyen JSON-LD ekleyin, örneğin Organization, Product, Article ya da FAQPage',
  'fix_structured_data.how.checks': 'Site Denetimi’nin işaretlediklerini düzeltin: {checks}',
  'fix_structured_data.how.test':
    '{first} sayfasını Google’ın Rich Results Test aracıyla test edin',
  'fix_structured_data.doneWhen': '{pages} için her sayfanın yapılandırılmış verisi geçerli.',

  'fix_canonical.title': '{pages} üzerindeki canonical etiketini düzeltin',
  'fix_canonical.how.missing':
    '{first} sayfasına {firstUrl} adresini gösteren bir canonical etiketi ekleyin',
  'fix_canonical.how.invalid':
    '{first} sayfasındaki canonical etiketi hatalı yazılmış: {firstUrl} adresini göstermesini sağlayın',
  'fix_canonical.how.other_host':
    '{first} sayfasındaki canonical etiketi başka bir sitedeki {canonical} adresini gösteriyor: {firstUrl} adresini göstermesini sağlayın',
  'fix_canonical.how.redirect.to':
    '{first} sayfasındaki canonical etiketi bir yönlendirmeyi gösteriyor: yönlendirmenin bittiği {to} adresini göstermesini sağlayın',
  'fix_canonical.how.redirect':
    '{first} sayfasındaki canonical etiketi bir yönlendirmeyi gösteriyor: yönlendirmenin bittiği sayfayı göstermesini sağlayın',
  'fix_canonical.how.noindex':
    '{first} sayfasındaki canonical etiketi noindex olan {canonical} adresini gösteriyor: {firstUrl} adresini göstermesini sağlayın',
  'fix_canonical.how.not_found':
    '{first} sayfasındaki canonical etiketi var olmayan {canonical} adresini gösteriyor: {firstUrl} adresini göstermesini sağlayın',
  'fix_canonical.how.error_status':
    '{first} sayfasındaki canonical etiketi hata döndüren {canonical} adresini gösteriyor: {firstUrl} adresini göstermesini sağlayın',
  'fix_canonical.how.point':
    '{first} sayfasındaki canonical etiketinin {firstUrl} adresini göstermesini sağlayın',
  'fix_canonical.how.others': 'Diğer sayfalardaki canonical etiketini de aynı şekilde kontrol edin',
  'fix_canonical.doneWhen':
    '{pages} için her sayfa canonical olarak kendisini ya da ait olduğu yayındaki sayfayı gösteriyor.',

  'fix_broken_target.title': 'Kaynak gösterilen ama yüklenmeyen sayfaları düzeltin: {pages}',
  'fix_broken_target.how.status':
    '{first} sayfasına gelen AI ziyaretçileri {status} durum kodu alıyor',
  'fix_broken_target.how.redirect':
    '{first} sayfasını en yakın çalışan sayfa olan {redirect} adresine yönlendirin',
  'fix_broken_target.how.restore':
    '{first} sayfasını geri getirin ya da en yakın çalışan sayfaya yönlendirin',
  'fix_broken_target.how.others': 'Diğer sayfalar için de aynısını yapın',
  'fix_broken_target.doneWhen':
    '{pages} için her sayfa yükleniyor ya da çalışan bir sayfaya yönlendiriyor.',

  'analyze_entity_signals.title': '{pages} üzerinde markanızın nasıl anlatıldığını kontrol edin',
  'analyze_entity_signals.how.open':
    '{first} sayfasını açın ve markanız hakkında ne söylediğini okuyun',
  'analyze_entity_signals.how.compare':
    'Sayfadaki marka adını, açıklamayı ve bağlantıları Hakkımızda sayfanızla karşılaştırın',
  'analyze_entity_signals.how.note': 'Eksik olanları ya da farklı bir şey söyleyenleri not edin',
  'analyze_entity_signals.doneWhen': '{pages} üzerinde neyin değişeceğinin listesi elinizde.',

  'analyze_internal_links.title':
    'Diğer sayfalarınızdan şu sayfalara verilen bağlantıları sayın: {pages}',
  'analyze_internal_links.how.count': { other: '{first} sayfasının {n} dahili bağlantısı var' },
  'analyze_internal_links.how.find': 'Henüz bu sayfalara bağlantı vermeyen ilgili sayfaları bulun',
  'analyze_internal_links.how.from':
    'Aynı konudaki sayfalarınızın {first} sayfasına bağlantı verip vermediğini kontrol edin: {from}',
  'analyze_internal_links.doneWhen':
    '{pages} için her sayfaya hangi sayfaların bağlantı vermesi gerektiğini biliyorsunuz.',

  'validate_technical_fix.title': '{pages} için Site Denetimi’ni yeniden çalıştırın',
  'validate_technical_fix.where': 'Site Denetimi',
  'validate_technical_fix.how.wait':
    'Değişiklikler yayına girdikten sonra her sayfayı yeniden denetleyin',
  'validate_technical_fix.how.checks': 'Şunların artık geçtiğini kontrol edin: {checks}',
  'validate_technical_fix.doneWhen': '{pages} üzerinde başarısız olan kontroller artık geçiyor.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': '{pages} için AI ziyaretlerini inceleyin',
  'analyze_ai_traffic.where': 'AI Yönlendirme Trafiği',
  'analyze_ai_traffic.how.fell':
    '{first} sayfasına gelen AI ziyaretleri {before} iken {now} seviyesine düştü',
  'analyze_ai_traffic.how.rose':
    '{first} sayfasına gelen AI ziyaretleri {before} iken {now} seviyesine çıktı',
  'analyze_ai_traffic.how.visits': {
    other: '{first} sayfası son iki haftada {n} AI ziyareti aldı',
  },
  'analyze_ai_traffic.how.sources': 'Ziyaretlerin çoğu {sources} üzerinden geldi',
  'analyze_ai_traffic.how.others':
    'Diğer sayfaların da aynı yönde değişip değişmediğini kontrol edin',
  'analyze_ai_traffic.doneWhen':
    '{pages} için AI ziyaretlerinin nasıl değiştiğini ve nereden geldiğini biliyorsunuz.',

  'analyze_ga4_outcomes.title': '{pages} üzerinde AI ziyaretçilerinin ne yaptığını görün',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{first} sayfasına gelen AI ziyaretlerinin %{engaged} kadarı etkileşimliydi, site genelinde ise %{siteEngaged}',
  'analyze_ga4_outcomes.how.key': {
    other:
      'AI ziyaretleri {first} sayfasında {n} önemli etkinlik oluşturdu: 100 ziyarette {keyRate}, site genelinde ise {siteKeyRate}',
  },
  'analyze_ga4_outcomes.how.path':
    'AI ziyaretçilerinin nerede ayrıldığını ve ilk olarak neye tıkladığını not edin',
  'analyze_ga4_outcomes.doneWhen':
    '{pages} üzerinde AI ziyaretçilerinin nerede ilerlemeyi bıraktığını biliyorsunuz.',

  'improve_cta_path.title': '{pages} üzerindeki AI ziyaretçilerine net bir sonraki adım sunun',
  'improve_cta_path.how.top':
    '{first} sayfasının üst kısmına, ziyaretçinin atacağı sonraki adıma giden bir bağlantı ekleyin, örneğin bir ürün, fiyatlandırma ya da kayıt sayfası',
  'improve_cta_path.how.rate':
    'Site genelindeki 100 ziyarette {siteKeyRate} önemli etkinlik oranını hedefleyin: {first} sayfasında bu oran {keyRate}',
  'improve_cta_path.how.others': 'Diğer sayfalarda da aynısını yapın',
  'improve_cta_path.doneWhen':
    '{pages} için her sayfa AI ziyaretçilerine sonra nereye gideceklerini gösteriyor.',

  'validate_ai_traffic.title': '{pages} için AI ziyaretlerini yeniden kontrol edin',
  'validate_ai_traffic.where': 'AI Yönlendirme Trafiği',
  'validate_ai_traffic.how.compare': {
    other: '{first} sayfasının şu anki {n} AI ziyaretiyle karşılaştırın',
  },
  'validate_ai_traffic.how.wait': 'Değişiklikler yayına girdikten sonra iki hafta bekleyin',
  'validate_ai_traffic.doneWhen': '{pages} için AI ziyaretleri şimdikinden fazla.',

  'validate_ga4.title':
    '{pages} için AI ziyaretlerinden gelen önemli etkinlikleri yeniden kontrol edin',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    other: '{first} sayfasının şu anki {n} önemli etkinliğiyle karşılaştırın',
  },
  'validate_ga4.how.wait': 'Değişiklikler yayına girdikten sonra iki hafta bekleyin',
  'validate_ga4.doneWhen':
    '{pages} için AI ziyaretlerinden gelen önemli etkinlikler şimdikinden fazla.',

  'review_link_plan.title':
    '{linkSource} sayfasından başlayarak önerilen bağlantıları gözden geçirin',
  'review_link_plan.how.pair': '{linkSource} sayfasından {linkTarget} sayfasına bir bağlantı verin',
  'review_link_plan.how.anchor': '{anchor} gibi bir bağlantı metni kullanın',
  'review_link_plan.how.reason.sells': '{linkTarget} sayfası satışlarınızın gerçekleştiği yer',
  'review_link_plan.how.reason.converts':
    '{linkTarget} sayfası ziyaretleri, sayfalarınızın çoğundan daha iyi önemli etkinliğe dönüştürüyor',
  'review_link_plan.how.reason.sales_page':
    '{linkTarget} sayfası satış yapan bir sayfa, örneğin fiyatlandırma',
  'review_link_plan.how.reason.new_page':
    '{linkTarget} sayfası yeni ve AI henüz bu sayfaya ziyaret göndermiyor',
  'review_link_plan.how.others': {
    other: 'Önerilen diğer {n} bağlantıyı da aynı şekilde kontrol edin, uymayanları çıkarın',
  },
  'review_link_plan.doneWhen': 'Önerilen bağlantılardan uyanları tuttunuz ve gerisini çıkardınız.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    other: 'AI yanıtlarında {competitor} markasından {them} kez bahsediliyor, sizden {you} kez',
  },
  'rival.figure.cited': {
    other: '{competitor} markası {them} yanıtta kaynak gösteriliyor, siz {you} yanıtta',
  },
  'rival.figure.rose': {
    other: '{competitor} markasının bahsedilme sayısı {before} iken {now} oldu',
  },
  'rival.figure.surge':
    '{competitor} markasının görünürlük puanı bir haftada {before} iken {now} oldu',
  'rival.figure.crossed':
    '{competitor} markasının görünürlük puanı {them} ile sizinkinin ({you}) üzerinde',
  'rival.lead':
    '{leadQ} için yanıtlarda{leadOn} {competitor} markasının ortalama konumu {them}; sizinki {you}',
  'rival.lead.absent':
    '{leadQ} için yanıtlarda{leadOn} {competitor} markasının ortalama konumu {them}; siz ise anılmıyorsunuz',
  'rival.sources': {
    other:
      '{competitor} markasını anıp sizi anmayan yanıtlarda en çok {sources} kaynak gösteriliyor',
  },
  'rival.cited':
    "{competitor} markasının {rivalPage} sayfası, Prompt'larınıza verilen yanıtlarda ilk kez {day} tarihinde kaynak gösterildi",
  'rival.changed': '{competitor} markası {rivalPage} sayfasını {day} tarihinde değiştirdi',
  'rival.changed.checks':
    '{competitor} markası {rivalPage} sayfasını {day} tarihinde değiştirdi ve şunları ekledi: {checks}',

  'analyze_competitor_visibility.title.rival':
    '{competitor} markasının sizden önce anıldığı yerleri görün',
  'analyze_competitor_visibility.where': 'Rakipler',
  'analyze_competitor_visibility.how.prompts':
    "{competitor} markasının anılıp sizin anılmadığınız Prompt'ları açın",
  'analyze_competitor_visibility.doneWhen.rival':
    "{competitor} markasının anılıp sizin anılmadığınız Prompt'ları listeleyebiliyorsunuz.",

  'analyze_competitor_content.title.rival':
    'AI yanıtlarında kaynak gösterilen {competitor} sayfalarını okuyun',
  'analyze_competitor_content.title.rivalPageOnly':
    '{competitor} markasının kaynak gösterilen {rivalPage} sayfasını okuyun',
  'analyze_competitor_content.where': 'Rakipler',
  'analyze_competitor_content.how.openRival':
    'AI yanıtlarında kaynak gösterilen {competitor} sayfalarını açın',

  'validate_competitive_gap.title.rival': '{competitor} ile aranızdaki farkı yeniden kontrol edin',
  'validate_competitive_gap.where': 'Rakipler',
  'validate_competitive_gap.how.wait':
    'Değişiklikleriniz yayına girdikten sonra iki hafta bekleyin',
  'validate_competitive_gap.how.compare': 'Aksiyon açıldığındaki durumla karşılaştırın: {figure}',
  'validate_competitive_gap.doneWhen.rival':
    'Adınız en az {competitor} markası kadar sık anılıyor.',

  'prioritize_targets.rival.title':
    '{competitor} markasının en büyük farkla önde olduğu Prompt ile başlayın: {leadQ}',
  'prioritize_targets.rival.where': 'Rakipler',
  'prioritize_targets.rival.how.others': {
    other: "Ardından önde olduğu diğer {n} Prompt'u ele alın, en büyük farktan başlayarak",
  },
  'prioritize_targets.rival.doneWhen': "Üzerinde çalışacağınız Prompt'lar sıralı olarak elinizde.",

  'analyze_competitor_citations.title': '{competitor} markasını anıp sizi anmayan kaynakları görün',
  'analyze_competitor_citations.where': 'Atıflar',
  'analyze_competitor_citations.how.open':
    '{q} için {competitor} markasını anıp sizi anmayan yanıtları açın{on}',
  'analyze_competitor_citations.how.openRival':
    '{competitor} markasını anıp sizi anmayan yanıtları açın',
  'analyze_competitor_citations.how.note':
    'Kaynak gösterdikleri sayfaların kime ait olduğunu not edin: bir yayın, bir inceleme sitesi, bir forum ya da {competitor} markasının kendisi',
  'analyze_competitor_citations.doneWhen':
    '{competitor} markasını anıp sizi anmayan kaynakları biliyorsunuz.',

  'identify_citation_gaps.title.sources':
    'Şu kaynakların {competitor} markası hakkında söyleyip sizin hakkınızda söylemediklerini bulun: {sources}',
  'identify_citation_gaps.title': '{competitor} markasını anıp sizi hiç anmayan kaynakları bulun',
  'identify_citation_gaps.where': 'Atıflar',
  'identify_citation_gaps.how.each': 'Her birinde {competitor} markasını anan sayfaları bulun',
  'identify_citation_gaps.how.missing':
    'Bu sayfaların {competitor} markası hakkında söyleyip sizin hakkınızda söylemediklerini not edin',
  'identify_citation_gaps.doneWhen':
    'Her kaynak için {competitor} markasını anan sayfa ve bu sayfanın ne söylediği elinizde.',

  'identify_target_sources.title':
    'Önce kazanmak istediğiniz kaynakları seçin, {source} sitesinden başlayarak',
  'identify_target_sources.how.first': {
    other:
      '{source} sitesi, {competitor} markasını anıp sizi anmayan {read} yanıtın {n} tanesinde kaynak gösteriliyor',
  },
  'identify_target_sources.how.firstAny':
    '{competitor} markasını anıp sizi anmayan yanıtlarda en çok {source} sitesi kaynak gösteriliyor',
  'identify_target_sources.how.others': 'Ardından şunlara geçin: {others}',
  'identify_target_sources.how.kind':
    'Her birinin ne tür bir site olduğunu not edin: yayın, inceleme sitesi, forum ya da başvuru kaynağı',
  'identify_target_sources.doneWhen': 'Üzerinde çalışacağınız kaynaklar sıralı olarak elinizde.',

  'strengthen_reference_asset.title.page':
    '{page} sayfasını, diğer sitelerin {q} için kaynak gösterebileceği sayfa hâline getirin',
  'strengthen_reference_asset.title':
    'Diğer sitelerin {q} için kaynak gösterebileceği bir sayfa hazırlayın',
  'strengthen_reference_asset.how.sources':
    'Şu kaynakların {competitor} markasını anarken dayandığı bilgileri ve karşılaştırmaları ekleyin: {sources}',
  'strengthen_reference_asset.how.facts':
    'Başkalarının alıntılayabileceği bilgiler, rakamlar ve karşılaştırmalar ekleyin',
  'strengthen_reference_asset.how.public':
    'Sayfayı herkese açık, güncel ve kolay alıntılanabilir tutun, ardından yayımlayın',
  'strengthen_reference_asset.doneWhen.page':
    '{page} sayfasında, bir kaynağın {q} için alıntılayabileceği bilgiler var.',
  'strengthen_reference_asset.doneWhen':
    'Sayfalarınızdan birinde, bir kaynağın {q} için alıntılayabileceği bilgiler var.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    other:
      "{site} sitesi, Prompt'larınıza verilen {n} AI yanıtında kaynak gösteriliyor ve sizi anan yanıt yok",
  },
  'source.figure.rival': {
    other:
      "{site} sitesi, Prompt'larınıza verilen {n} AI yanıtında kaynak gösteriliyor: sizi anan yanıt yok, {rivalOnly} yanıtta ise bir rakip anılıyor",
  },
  'source.figure.rare': {
    other:
      "{site} sitesi, Prompt'larınıza verilen {n} AI yanıtında kaynak gösteriliyor ve bunların {withBrand} tanesinde anılıyorsunuz",
  },
  'source.rival': {
    other:
      '{site} sitesini kaynak gösteren son {read} yanıtın {n} tanesinde {competitor} markası anılıyor',
  },
  'source.pages': {
    other: 'AI yanıtlarında bu sitede en çok kaynak gösterilenler: {sitePages}',
  },

  'analyze_third_party_sources.title': 'AI yanıtlarının {site} sitesini nasıl kullandığını görün',
  'analyze_third_party_sources.how.prompts':
    '{list} için verilen ve bu siteyi kaynak gösteren yanıtları okuyun',
  'analyze_third_party_sources.how.read':
    'Bu siteyi kaynak gösteren yanıtları ve bu yanıtların siteden neleri aktardığını okuyun',
  'analyze_third_party_sources.how.others': {
    other: 'Ardından diğer {n} site için de aynısını yapın',
  },
  'analyze_third_party_sources.doneWhen':
    '{site} sitesinin hangi sayfalarının AI yanıtlarında kaynak gösterildiğini ve bu sayfaların ne söylediğini biliyorsunuz.',

  'identify_inclusion_path.title': '{site} sitesinde yer almanın meşru bir yolunu bulun',
  'identify_inclusion_path.how.role.publication':
    'Sitenin kendi sunduğu yolları arayın: katkı yazarı ya da konuk yazar sayfası, uzman görüşü çağrısı veya düzeltme formu',
  'identify_inclusion_path.how.role.community':
    'AI yanıtlarının kaynak gösterdiği başlıkları ve bir markanın kendi adıyla yanıt verebileceği yerleri bulun',
  'identify_inclusion_path.how.role.social':
    'AI yanıtlarının orada kaynak gösterdiği gönderileri ve içerik üreticilerini bulun; aynı konularda neler paylaşabileceğinizi belirleyin',
  'identify_inclusion_path.how.role.review':
    '{site} sitesinde bir profiliniz olup olmadığını kontrol edin: profili sahiplenin ya da oluşturun ve müşterilerinizden sitenin izin verdiği şekilde yorum isteyin',
  'identify_inclusion_path.how.role.reference':
    'Sitenin neleri içeriğe aldığına nasıl karar verdiğini okuyun: kendinizi ekleyemezsiniz, ama hakkınızdaki bağımsız kaynaklar işe yarar',
  'identify_inclusion_path.how.role.any':
    'Bir markanın bu sitede nasıl yer aldığına bakın: bir profil, bir katkı yazarı sayfası ya da seçenekleri karşılaştıran bir sayfa',
  'identify_inclusion_path.how.rules':
    'Başlamadan önce sitenin markalara ve kendini tanıtmaya dair kurallarını okuyun',
  'identify_inclusion_path.doneWhen':
    'Sizin gibi bir markanın {site} sitesinde nasıl yer aldığını ve sitenin kurallarını biliyorsunuz.',

  'prepare_contribution.title': '{site} sitesine ekleyeceğiniz içeriği hazırlayın',
  'prepare_contribution.how.role.publication':
    'Yalnızca sizde olan bilgilere dayanan bir uzman görüşü ya da konu önerisi taslağı hazırlayın',
  'prepare_contribution.how.role.community':
    'Öne çıkan başlığa, kim olduğunuzu açıkça söyleyen faydalı bir yanıt taslağı hazırlayın',
  'prepare_contribution.how.role.social':
    'Önce işe yarayan ve markanızın adını açıkça anan bir gönderi taslağı hazırlayın',
  'prepare_contribution.how.role.review':
    'Profilinizi hazırlayın: ne yaptığınız, kimin için olduğu, fiyatlar ve ekran görüntüleri',
  'prepare_contribution.how.role.reference':
    'Markanızı ele alan bağımsız makaleleri ve incelemeleri bir araya getirin',
  'prepare_contribution.how.role.any':
    'Ekleyeceğiniz içeriğin taslağını hazırlayın: sizden bahsetmeden önce sitenin okurlarına faydalı olsun',
  'prepare_contribution.how.prompt': 'İçeriğin {q} için yanıt vermesini sağlayın',
  'prepare_contribution.how.page': 'İçeriği {page} sayfanızla destekleyin',
  'prepare_contribution.doneWhen': '{site} sitesi için hazır bir taslağınız var.',

  'prepare_outreach.title': '{site} sitesine göndereceğiniz talebi hazırlayın',
  'prepare_outreach.how.what':
    'Ne eklemek istediğinizi ve bunun sitenin okurlarına nasıl faydalı olacağını yazın',
  'prepare_outreach.how.page': 'Hangi sayfaya uyacağını belirtin: {sitePage}',
  'prepare_outreach.how.channel':
    'Talebi sitenin kendi başvuru ya da iletişim sayfası üzerinden göndermeyi planlayın',
  'prepare_outreach.doneWhen': '{site} sitesine göndereceğiniz talep hazır.',

  'execute_outreach.title': 'Talebinizi {site} sitesine gönderin',
  'execute_outreach.how.channel':
    'Talebi sitenin kendi başvuru ya da iletişim sayfası üzerinden gönderin',
  'execute_outreach.how.note': 'Tarihi ve ne gönderdiğinizi not edin',
  'execute_outreach.doneWhen': 'Talebiniz {site} sitesine gönderildi.',

  'track_third_party_status.title': '{site} sitesine gönderdiğiniz talebi takip edin',
  'track_third_party_status.how.wait': 'İki hafta sonra yeniden kontrol edin',
  'track_third_party_status.how.note':
    'Sonucu not edin: eklendiniz mi, reddedildiniz mi, yoksa sizden ek bilgi mi istendi',
  'track_third_party_status.doneWhen':
    '{site} sitesine gönderdiğiniz talebin ne durumda olduğunu biliyorsunuz.',

  'validate_third_party_presence.title':
    '{site} sitesini kaynak gösteren yanıtların artık sizi andığını kontrol edin',
  'validate_third_party_presence.where': 'Atıflar',
  'validate_third_party_presence.how.wait':
    '{site} sitesinde yer aldıktan sonra iki hafta bekleyin',
  'validate_third_party_presence.how.compare':
    'Aksiyon açıldığındaki durumla karşılaştırın: {figure}',
  'validate_third_party_presence.doneWhen':
    '{site} sitesini kaynak gösteren en az bir AI yanıtı sizi anıyor.',

  'validate_third_party_citation.title':
    '{site} sitesini kaynak gösteren yanıtlardan daha fazlasının sizi andığını kontrol edin',
  'validate_third_party_citation.where': 'Atıflar',
  'validate_third_party_citation.how.wait':
    '{site} sitesindeki değişikliklerinizden sonra iki hafta bekleyin',
  'validate_third_party_citation.how.compare':
    'Aksiyon açıldığındaki durumla karşılaştırın: {figure}',
  'validate_third_party_citation.doneWhen':
    '{site} sitesini kaynak gösteren daha fazla AI yanıtı sizi anıyor.',
  'validate_third_party_citation.doneWhen.more': {
    other: '{site} sitesini kaynak gösteren AI yanıtlarından {n} taneden fazlası sizi anıyor.',
  },

  'identify_target_sources.site.title': 'Başlayacağınız siteyi seçin: {site}',
  'analyze_competitor_content.site.title':
    '{site} sitesinin {competitor} markası hakkında ne söylediğini görün',
  'analyze_competitor_content.site.how.openPage':
    '{sitePage} sayfasını açın ve {competitor} markasının anıldığı yerleri bulun',
  'analyze_competitor_content.site.how.open':
    '{site} sitesinde {competitor} markasını anan sayfaları bulun',
  'analyze_competitor_content.site.how.list':
    'Bu sayfaların {competitor} markası hakkında söylediklerini listeleyin: bilgiler, karşılaştırmalar, fiyatlar, yorumlar',
  'analyze_competitor_content.site.how.keep':
    'Sizin de orada karşılayabileceğiniz üç noktayı not edin',
  'analyze_competitor_content.site.doneWhen':
    '{site} sitesinin {competitor} markası hakkında söyleyip sizin hakkınızda söylemediği üç nokta elinizde.',
  'identify_citation_gaps.site.title': '{site} sitesinde sizi dışarıda bırakan sayfaları bulun',
  'identify_citation_gaps.site.how.each':
    'Her birinde hangi markaların anıldığını ve bu markalar hakkında ne söylendiğini not edin',
  'identify_citation_gaps.site.doneWhen':
    '{site} sitesinin hangi sayfalarının sizi anmadan AI yanıtlarında kaynak gösterildiğini ve bu sayfaların sizin yerinize kimleri andığını biliyorsunuz.',
  'strengthen_reference_asset.how.site':
    '{site} sitesinin alıntılayabileceği bilgiler, rakamlar ve karşılaştırmalar ekleyin',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    other:
      '{query} sorgusu son bir haftada Google’da {impressions} gösterim ve {clicks} tıklama aldı',
  },
  'search.position': 'Sonucunuzun ortalama konumu: {position}',
  'search.ctr':
    'Arama yapanların %{ctr} kadarı sonucunuza tıklıyor; bu konumda bu oran genellikle %{expected} civarında',
  'search.decline': {
    other: 'Tıklamalar bir önceki haftaya göre düştü: {before} iken {now} oldu',
  },
  'search.prompt': "Bu sorgu, {prompt} Prompt'unuzla eşleşiyor",
  'search.figure.fanout': {
    other:
      "AI, Prompt'larınızdan {n} tanesine yanıt verirken {query} sorgusuyla arama yaptı ve sizi anan yanıt yok",
  },
  'search.rival': {
    other:
      '{query} sorgusuyla arama yapılan son {read} yanıtın {n} tanesinde {competitor} markası anılıyor',
  },
  'search.others': 'Ardından şunlara geçin: {queries}',
  'queries.more': { other: '{list} ve {n} sorgu daha' },
  'search.others.count': {
    other: 'Ardından diğer {n} sorguya geçin',
  },

  'analyze_gsc_demand.title': 'Google’da {query} sorgusunun nasıl arandığını görün',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    "{query} sorgusunun ne sıklıkla arandığını, sonucunuza ne sıklıkla tıklandığını ve bu sorguyu hangi Prompt'un takip ettiğini biliyorsunuz.",

  'analyze_gsc_ctr.title': '{query} sorgusunda sonucunuza neden az kişinin tıkladığını bulun',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Google’da {query} araması yapın ve sonucunuzun başlığını ve açıklamasını okuyun',
  'analyze_gsc_ctr.how.compare':
    'Bunları sizinkinin üstündeki sonuçlarla karşılaştırın: onlar, sizin sonucunuzun vaat etmediği neyi vaat ediyor?',
  'analyze_gsc_ctr.doneWhen':
    '{query} için başlığınızda ve açıklamanızda neyi değiştireceğinizi biliyorsunuz.',

  'map_queries_to_prompts.title': 'Her sorguyu, onu takip eden Prompt ile eşleştirin',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': "{query} sorgusu, {prompt} Prompt'unuzla eşleşiyor",
  'map_queries_to_prompts.how.none':
    '{query} sorgusu için henüz bir Prompt yok: bu soruyu soran bir Prompt ekleyin',
  'map_queries_to_prompts.how.rest': {
    other: 'Diğer {n} sorguyu da aynı şekilde kontrol edin',
  },
  'map_queries_to_prompts.doneWhen':
    "Her sorgunun, onu AI yanıtlarında takip eden bir Prompt'u var.",

  'validate_gsc.title': '{query} sorgusundaki Google tıklamalarını kontrol edin',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Değişiklikleriniz yayına girdikten sonra iki hafta bekleyin',
  'validate_gsc.how.compare': 'Aksiyon açıldığındaki durumla karşılaştırın: {figure}',
  'validate_gsc.doneWhen': '{query} sorgusundaki tıklamalar aynı kalıyor ya da artıyor.',
  'validate_gsc.doneWhen.back': {
    other: '{query} sorgusundaki tıklamalar yeniden haftada {clicksBefore} düzeyine döndü.',
  },
  'validate_gsc.doneWhen.ctr':
    '{query} sorgusunda arama yapanların %{ctr} oranından fazlası sonucunuza tıklıyor.',

  'analyze_fanout_gap.title': 'AI {query} sorgusuyla arama yaptığında nelerin çıktığını görün',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'AI bu aramayı {list} için yanıt verirken yaptı',
  'analyze_fanout_gap.how.pages':
    'Bu yanıtları açın; aramada çıkan sayfaları ve aralarında sizin sayfanızın olup olmadığını not edin',
  'analyze_fanout_gap.doneWhen':
    'AI {query} sorgusuyla arama yaptığında hangi sayfaların çıktığını ve aralarında sizin sayfanızın olup olmadığını biliyorsunuz.',

  'prioritize_targets.search.title': '{query} sorgusuyla başlayın',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'Üzerinde çalışacağınız sorgular sıralı olarak elinizde.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    '{region} konumundaki AI yanıtlarının %{now} kadarı sizi anıyor; {best} konumunda bu oran %{before}',
  'place.platformGap':
    "{platform} yanıtları Prompt'larınızın %{now} kadarında sizi anıyor ya da kaynak olarak gösteriyor; {best} yanıtlarında bu oran %{before}",
  'place.platformFall':
    '{platform} yanıtlarının önceki hafta %{before} kadarı sizi anıyordu; bu hafta bu oran %{now}',
  'paid.figure':
    "Bu Prompt'un arama terimlerine yaptığınız Google Ads harcaması son 30 günde arttı: {before} iken {now} oldu",
  'paid.clicks': {
    other: 'Bu reklamlar {n} tıklama aldı',
  },
  'paid.terms': 'Arama terimleri: {terms}',
  'analyze_country_gap.title':
    'AI yanıtlarının {region} konumunda sizi neden daha az andığını görün',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    "{region} konumunda AI yanıtlarının sizi anmadığı Prompt'larla başlayın: {list}",
  'analyze_country_gap.how.compare':
    "Bu Prompt'ların {region} ve {bestRegion} konumlarındaki yanıtlarını karşılaştırın: her birinin atıf yaptığı kaynakları ve andığı markaları not edin",
  'analyze_country_gap.how.cited':
    '{region} konumundaki yanıtların atıf yaptığı kaynakları ve andığı markaları not edin',
  'analyze_country_gap.how.local':
    'Sayfalarınızın {region} konumundaki kitleye hitap ettiğini kontrol edin: yerel fiyatlar, teslimat, diller ve örnekler',
  'analyze_country_gap.doneWhen':
    '{region} konumundaki yanıtların atıf yaptığı ama sayfalarınızın ele almadığı konuları biliyorsunuz.',
  'validate_country_visibility.title':
    'AI yanıtlarının {region} konumunda sizi daha sık andığını kontrol edin',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait':
    'Değişiklikleriniz yayına girdikten sonra iki hafta bekleyin',
  'validate_country_visibility.how.compare':
    'Aksiyon açıldığındaki durumla karşılaştırın: {figure}',
  'validate_country_visibility.doneWhen':
    '{region} konumundaki AI yanıtları sizi aksiyon açıldığındakinden daha sık anıyor.',
  'validate_country_visibility.doneWhen.more':
    '{region} konumundaki AI yanıtlarının %{rateNow} oranından fazlası sizi anıyor.',
  'validate_platform_visibility.how.compare':
    'Aksiyon açıldığındaki durumla karşılaştırın: {figure}',
  'review_paid_overlap.title': '{paidPrompt} için Google Ads harcamanızı gözden geçirin',
  'review_paid_overlap.where': 'Reklamlar',
  'review_paid_overlap.how.check':
    'AI yanıtları bu Prompt için sizi zaten üst sıralarda anıyor: reklamların, bu yanıtların getirmediği satışları getirip getirmediğini kontrol edin',
  'review_paid_overlap.how.decide':
    'Teklifleri düşürün ya da terimleri iki haftalığına duraklatın ve satışlarınızı izleyin',
  'review_paid_overlap.doneWhen':
    '{paidPrompt} için harcamayı sürdürme, düşürme ya da duraklatma kararınızı verdiniz.',
  'check_product_prices.title': '{products} ürününün fiyatını kontrol edin',
  'check_product_prices.where': "Mağazanız ve ürün feed'iniz",
  'check_product_prices.how.product': '{product}: AI {shown} gösteriyor, kataloğunuzda {price}',
  'check_product_prices.how.page':
    'Ürün sayfasını açın; görünen fiyatın ve yapılandırılmış verideki fiyatın kataloğunuzla aynı olduğunu kontrol edin',
  'check_product_prices.how.feed':
    "Aynı fiyatı ürün feed'inizde ya da satıcı hesabınızda kontrol edin, eskiyse yeniden okutun",
  'check_product_prices.doneWhen':
    "Ürün sayfası, yapılandırılmış verisi ve feed'iniz {products} için aynı fiyatı veriyor.",
  'link_in_stock_products.title': '{products} sayfasından stoktaki ürünlere bağlantı verin',
  'link_in_stock_products.where': 'Tükenmiş ürünlerin sayfaları',
  'link_in_stock_products.how.product':
    '{product} (7 günde AI yanıtı: {n}): stokta olan benzer bir ürüne bağlantı ekleyin',
  'link_in_stock_products.how.link':
    '{product} (7 günde AI yanıtı: {n}): şu ürünlere bağlantı ekleyin: {links}',
  'link_in_stock_products.how.back':
    "Ürün yeniden gelecekse sayfasına tarihini yazın ve stoğa girince feed'inizi güncelleyin",
  'link_in_stock_products.doneWhen':
    '{products} sayfası stoktaki bir ürüne bağlantı veriyor ya da ürün yeniden stokta.',
};
