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
};
