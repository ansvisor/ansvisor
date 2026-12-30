/**
 * Concrete tasks' words in Polish (en.js has the keys). A name never takes a
 * case ending: a noun before it ("marka", "strona", "platforma") does, and
 * the subject only follows "na", whose accusative its plural forms fit.
 */
export default {
  'quote.open': '„',
  'quote.close': '”',
  'list.separator': ', ',
  'list.last': ' i ',
  'subject.more': {
    one: '{q} i {n} powiązany Prompt',
    few: '{q} i {n} powiązane Prompty',
    many: '{q} i {n} powiązanych Promptów',
    other: '{q} i {n} powiązanych Promptów',
  },
  'engines.any': 'silniki AI',
  on: ' w {platforms}',
  answers: 'Odpowiedzi AI na {q}{on}',

  'analyze_competitor_visibility.title':
    'Sprawdź, gdzie marka {competitor} pojawia się przed Tobą w odpowiedziach na {subject}',
  'analyze_competitor_visibility.how.open': 'Otwórz odpowiedzi AI na {q}{on}',
  'analyze_competitor_visibility.how.mark':
    'Zaznacz każdą odpowiedź, która wymienia markę {competitor}, a nie Ciebie',
  'analyze_competitor_visibility.how.pages': 'Zanotuj strony cytowane obok marki {competitor}',
  'analyze_competitor_visibility.doneWhen':
    'Potrafisz wskazać odpowiedzi na {q}, które wymieniają markę {competitor}, a nie Ciebie.',

  'analyze_ai_responses.title': 'Przeczytaj, jak {engines} odpowiadają na {subject}',
  'analyze_ai_responses.how.open': 'Otwórz każdą odpowiedź na {q}{on}',
  'analyze_ai_responses.how.brands': 'Zanotuj marki wymieniane w każdej odpowiedzi, po kolei',
  'analyze_ai_responses.how.pages': 'Zanotuj strony cytowane w każdej odpowiedzi',
  'analyze_ai_responses.doneWhen':
    'Wiesz, kogo wymienia każda odpowiedź na {q} i jakie strony cytuje.',

  'analyze_competitor_content.title.rivalPage':
    'Porównaj cytowaną stronę marki {competitor} ({rivalPage}) ze swoją w odpowiedziach na {q}',
  'analyze_competitor_content.title':
    'Porównaj treści marki {competitor} odpowiadające na {q} ze swoją stroną',
  'analyze_competitor_content.how.openRivalPage': 'Otwórz {url}',
  'analyze_competitor_content.how.openCited':
    'Otwórz strony marki {competitor} cytowane przez AI w odpowiedziach na {q}',
  'analyze_competitor_content.how.list':
    'Wypisz, na co odpowiada ta strona, a Twoja nie: fakty, porównania, ceny, FAQ',
  'analyze_competitor_content.how.keep': 'Wybierz trzy punkty, które warto dodać do własnej strony',
  'analyze_competitor_content.doneWhen':
    'Masz trzy punkty, które omawia marka {competitor}, a Twoja strona nie.',

  'analyze_citations.title': 'Wypisz strony cytowane przez AI w odpowiedziach na {subject}{cited}',
  'analyze_citations.how.open': 'Otwórz cytowania w odpowiedziach na {subject}',
  'analyze_citations.how.whose':
    'Zanotuj, które cytowane strony należą do Ciebie, do konkurenta, a które do kogoś trzeciego',
  'analyze_citations.how.top': 'Zanotuj, co omawia najczęściej cytowana strona',
  'analyze_citations.doneWhen':
    'Wiesz, które strony są cytowane, do kogo należą i czy jest wśród nich Twoja.',

  'identify_content_gaps.title.page':
    'Sprawdź, czego brakuje stronie {page}, by odpowiedzieć na {subject}',
  'identify_content_gaps.title':
    'Sprawdź, czego brakuje Twojej witrynie, by odpowiedzieć na {subject}',
  'identify_content_gaps.how.ask':
    'Zadaj pytanie {q} tak, jak zrobiłby to kupujący, i zanotuj kryjące się w nim pytania',
  'identify_content_gaps.how.check.page': 'Sprawdź, na które z nich odpowiada strona {page}',
  'identify_content_gaps.how.check': 'Sprawdź, na które z nich odpowiadają Twoje strony',
  'identify_content_gaps.how.list':
    'Wypisz te, na które nie odpowiada jeszcze żadna strona w Twojej witrynie',
  'identify_content_gaps.doneWhen':
    'Masz krótką listę pytań z {q}, na które Twoja witryna nie odpowiada.',
  // A page action with no prompt mapped to its pages (AC queue 1b; en.js explains the values).
  'identify_content_gaps.pages.title': 'Znajdź pytania, na które nie odpowiadają strony {pages}',
  'identify_content_gaps.pages.how.checks':
    'W wynikach Audytu witryny dla strony {first} przeczytaj, co wykazały te testy: {checks}',
  'identify_content_gaps.pages.how.audit':
    'W wynikach Audytu witryny dla strony {first} przeczytaj, co wykazały testy treści',
  'identify_content_gaps.pages.how.list':
    'Wypisz pytania, na które każda strona powinna odpowiadać, a nie odpowiada, potem zrób to samo z pozostałymi',
  'identify_content_gaps.pages.doneWhen':
    'Masz pytania, na które trzeba odpowiedzieć na każdej ze stron {pages}.',

  'optimize_content.pageOnly.title': 'Zaktualizuj stronę {page}, by AI mogła ją cytować',
  'optimize_content.pageOnly.how.open': 'Otwórz {url}',
  'optimize_content.pageOnly.how.answer':
    'Umieść na górze bezpośrednią, dwuzdaniową odpowiedź na główne pytanie strony',
  'optimize_content.pageOnly.how.faq':
    'Dodaj krótkie FAQ z pytaniami, które kupujący zadają w tej sprawie',
  'optimize_content.pageOnly.how.publish': 'Opublikuj zmianę',
  'optimize_content.pageOnly.doneWhen':
    'Strona {page} zaczyna się od bezpośredniej odpowiedzi, a jej FAQ jest opublikowane.',
  // Several pages and no prompt (AC queue 2).
  'optimize_content.pages.title': 'Zaktualizuj strony {pages}, by AI mogła je cytować',
  'optimize_content.pages.how.first':
    'Otwórz stronę {first} i w pierwszych dwóch zdaniach odpowiedz na pytanie, którego dotyczy',
  'optimize_content.pages.how.others':
    'Zrób to samo na pozostałych stronach, a potem opublikuj zmiany',
  'optimize_content.pages.doneWhen':
    'Każda ze stron {pages} zaczyna się od bezpośredniej odpowiedzi i ma FAQ.',
  'optimize_content.title.page': 'Zaktualizuj stronę {page}, by odpowiadała na {subject}',
  'optimize_content.title': 'Zaktualizuj stronę, która powinna odpowiadać na {subject}',
  'optimize_content.how.answer': 'Dodaj w pierwszym akapicie strony bezpośrednią odpowiedź na {q}',
  'optimize_content.how.faq':
    'Dodaj jako krótkie FAQ fakty, które podają cytowane strony, a których brakuje Twojej',
  'optimize_content.how.compare': 'Napisz wprost, jak wypadasz na tle marki {competitor}',
  'optimize_content.how.publish': 'Opublikuj zmianę',
  'optimize_content.doneWhen.page':
    'Strona {page} odpowiada na {q} w pierwszym akapicie, a zmiana jest opublikowana.',
  'optimize_content.doneWhen':
    'Strona odpowiada na {q} w pierwszym akapicie, a zmiana jest opublikowana.',

  'refresh_content.title.subject': 'Odśwież stronę {page} pod kątem odpowiedzi na {subject}',
  'refresh_content.title': 'Odśwież stronę {page}',
  'refresh_content.how.open': 'Otwórz {url}',
  'refresh_content.how.facts': 'Zaktualizuj nieaktualne fakty, ceny i daty',
  'refresh_content.how.answer': 'Dodaj bezpośrednią odpowiedź na {q}',
  'refresh_content.how.changes': 'Dodaj to, co zmieniło się od czasu jej napisania',
  'refresh_content.how.publish': 'Opublikuj ją z nową datą „zaktualizowano”',
  'refresh_content.doneWhen':
    'Strona {page} zawiera tegoroczne fakty i nową datę „zaktualizowano”.',

  'create_content_brief.title.work': 'Przygotuj brief dla treści {work}',
  'create_content_brief.title': 'Przygotuj brief nowej strony odpowiadającej na {subject}',
  'create_content_brief.how.prompt': 'Najpierw wskaż Prompt, na który odpowiada: {q}',
  'create_content_brief.how.questions':
    'Wypisz pytania, na które musi odpowiedzieć, na podstawie odpowiedzi AI i cytowanych w nich stron',
  'create_content_brief.how.competitor':
    'Zanotuj, co omawiają strony marki {competitor}, by zrobić to lepiej',
  'create_content_brief.how.beat': 'Zanotuj strony, które musi wyprzedzić',
  'create_content_brief.doneWhen':
    'Brief wskazuje Prompt, pytania do omówienia i strony do wyprzedzenia.',

  'create_content_draft.title.work': 'Napisz wersję roboczą treści {work}',
  'create_content_draft.title': 'Napisz wersję roboczą nowej strony odpowiadającej na {subject}',
  'create_content_draft.how.brief': 'Pisz na podstawie briefu',
  'create_content_draft.how.answer': 'Odpowiedz na {q} w pierwszym akapicie',
  'create_content_draft.how.faq': 'Dodaj krótkie FAQ z powiązanymi pytaniami',
  'create_content_draft.doneWhen':
    'Wersja robocza odpowiada na {q} w pierwszym akapicie i jest gotowa do publikacji.',

  'strengthen_entity_content.title':
    'Niech Twoje strony jasno mówią, co oferujesz w odpowiedzi na {subject}',
  'strengthen_entity_content.where': 'Twoje strony „O nas” i strony produktów',
  'strengthen_entity_content.how.check':
    'Sprawdź, jak Twoje strony „O nas” i strony produktów opisują Twoją ofertę w odpowiedzi na {q}',
  'strengthen_entity_content.how.same':
    'Używaj na każdej stronie tej samej nazwy marki, kategorii i deklaracji',
  'strengthen_entity_content.how.facts':
    'Dodaj fakty, które odpowiedzi AI powtarzają o innych, a pomijają o Tobie',
  'strengthen_entity_content.doneWhen':
    'Twoje strony „O nas” i strony produktów opisują Twoją ofertę w odpowiedzi na {q} tymi samymi słowami.',

  'add_internal_links.title': 'Dodaj linki do strony {page} z powiązanych stron',
  'add_internal_links.how.find.subject':
    'Znajdź dwie lub trzy swoje strony odpowiadające na {subject}',
  'add_internal_links.how.find': 'Znajdź dwie lub trzy swoje strony na ten sam temat',
  'add_internal_links.how.link':
    'Dodaj na każdej link do strony {page} ze słowami, które mówią, na co odpowiada',
  'add_internal_links.doneWhen': 'Co najmniej dwie powiązane strony linkują do strony {page}.',
  // Related pages by path, and several pages at once (AC queue 1b; en.js explains the values).
  'add_internal_links.how.from': 'Zacznij od swoich stron na ten sam temat: {from}',
  'add_internal_links.pages.title': 'Dodaj linki do stron {pages} z powiązanych stron',
  'add_internal_links.pages.how.find':
    'Znajdź dwie lub trzy swoje strony na ten sam temat co strona {first}',
  'add_internal_links.pages.how.each': 'Zrób to samo dla każdej z pozostałych stron',
  'add_internal_links.pages.doneWhen':
    'Do każdej ze stron {pages} linkują co najmniej dwie powiązane strony.',

  'publish_content.title.page': 'Opublikuj aktualizację strony {page}',
  'publish_content.title.work': 'Opublikuj treść {work}',
  'publish_content.title': 'Opublikuj stronę odpowiadającą na {subject}',
  'publish_content.how.publish': 'Opublikuj zmianę',
  'publish_content.how.check': 'Otwórz opublikowaną stronę i sprawdź, czy jest na niej nowy tekst',
  'publish_content.doneWhen.page': 'Strona {page} pokazuje nowy tekst na żywo.',
  'publish_content.doneWhen': 'Nowa strona jest opublikowana.',

  'validate_ai_visibility.title':
    'Sprawdź, czy {engines} wymieniają Cię w odpowiedziach na {subject}',
  'validate_ai_visibility.how.open': 'Po kolejnych uruchomieniach otwórz odpowiedzi na {q}',
  'validate_ai_visibility.how.note': 'Zanotuj, na których platformach jesteś teraz wymieniany',
  'validate_ai_visibility.doneWhen':
    'Więcej odpowiedzi na {q} wymienia Cię niż w chwili otwarcia działania.',

  'validate_competitive_gap.title':
    'Sprawdź dystans do marki {competitor} w odpowiedziach na {subject}',
  'validate_competitive_gap.how.open': 'Po kolejnych uruchomieniach otwórz odpowiedzi na {q}',
  'validate_competitive_gap.how.count':
    'Policz odpowiedzi, które wymieniają markę {competitor}, i te, które wymieniają Ciebie',
  'validate_competitive_gap.doneWhen':
    'Jesteś wymieniany w tylu odpowiedziach na {q} co marka {competitor}.',

  'validate_platform_visibility.title.subject':
    'Sprawdź, czy platforma {platform} wymienia Cię w odpowiedziach na {subject}',
  'validate_platform_visibility.title': 'Sprawdź, czy platforma {platform} znów Cię wymienia',
  'validate_platform_visibility.where.subject': 'Odpowiedzi platformy {platform} na {q}',
  'validate_platform_visibility.how.open':
    'Po kolejnych uruchomieniach otwórz odpowiedzi platformy {platform}',
  'validate_platform_visibility.how.note': 'Zanotuj, czy jesteś wymieniany',
  'validate_platform_visibility.doneWhen.subject':
    'Platforma {platform} wymienia Cię w odpowiedziach na {q} tak często jak przed spadkiem.',
  'validate_platform_visibility.doneWhen':
    'Platforma {platform} wymienia Cię tak często jak przed spadkiem.',

  'validate_citations.title': 'Sprawdź, czy AI cytuje stronę {page} w odpowiedziach na {subject}',
  'validate_citations.how.open':
    'Po kolejnych uruchomieniach otwórz cytowania w odpowiedziach na {subject}',
  'validate_citations.how.look': 'Poszukaj strony {page}',
  'validate_citations.doneWhen': 'Co najmniej jedna odpowiedź na {q} cytuje stronę {page}.',

  'validate_mentions.title': 'Sprawdź, czy odpowiedzi na {subject} znów Cię wymieniają',
  'validate_mentions.how.open': 'Po kolejnych uruchomieniach otwórz odpowiedzi na {q}',
  'validate_mentions.how.note': 'Zanotuj, czy jesteś wymieniany',
  'validate_mentions.doneWhen': 'Odpowiedzi na {q} znów Cię wymieniają.',

  'measure_action_outcome.title': 'Zmierz wynik w odpowiedziach na {subject}',
  'measure_action_outcome.how.wait': 'Poczekaj na dwa tygodnie uruchomień po zmianie',
  'measure_action_outcome.how.compare':
    'Porównaj swoją widoczność w tych Promptach z widocznością w chwili otwarcia działania',
  'measure_action_outcome.doneWhen':
    'Twoja widoczność w tych Promptach jest wyższa niż w chwili otwarcia działania.',

  'analyze_prompt_gap.title': 'Sprawdź, dlaczego nie ma Cię w odpowiedziach na {subject}',
  'analyze_prompt_gap.how.open': 'Otwórz odpowiedzi na {q}{on}',
  'analyze_prompt_gap.how.note': 'Zanotuj marki i strony wymieniane zamiast Ciebie',
  'analyze_prompt_gap.doneWhen':
    'Wiesz, kogo odpowiedzi na {q} wymieniają zamiast Ciebie i jakie strony cytują.',

  'map_prompts_to_content.title': 'Wybierz stronę, która ma odpowiadać na {subject}',
  'map_prompts_to_content.how.search': 'Wyszukaj w swojej witrynie strony odpowiadające na {q}',
  'map_prompts_to_content.how.pick': 'Wybierz najbliższą pytaniu albo zanotuj, że żadna nie pasuje',
  'map_prompts_to_content.doneWhen':
    'Wybrano stronę, która odpowie na {q}, albo wiadomo, że potrzebna jest nowa.',

  'analyze_visibility_change.title': 'Sprawdź, co zmieniło się w odpowiedziach na {subject}',
  'analyze_visibility_change.how.compare':
    'Porównaj tegotygodniowe odpowiedzi na {q} z odpowiedziami z zeszłego tygodnia',
  'analyze_visibility_change.how.note':
    'Zanotuj, kto doszedł lub zniknął i które strony są teraz cytowane',
  'analyze_visibility_change.doneWhen':
    'Potrafisz powiedzieć, co zmieniło się w odpowiedziach na {q} i dlaczego.',

  'analyze_mention_context.title':
    'Przeczytaj odpowiedzi na {subject}, które przestały Cię wymieniać',
  'analyze_mention_context.how.open': 'Otwórz odpowiedzi na {q}{on}',
  'analyze_mention_context.how.note':
    'Zanotuj, kto jest wymieniany zamiast Ciebie i jakie strony są cytowane',
  'analyze_mention_context.doneWhen': 'Wiesz, kogo odpowiedzi na {q} wymieniają zamiast Ciebie.',

  'analyze_platform_gap.title.subject':
    'Sprawdź, dlaczego platforma {platform} przestała Cię wymieniać w odpowiedziach na {subject}',
  'analyze_platform_gap.title': 'Sprawdź, gdzie platforma {platform} przestała Cię wymieniać',
  'analyze_platform_gap.where.subject': 'Odpowiedzi platformy {platform} na {q}',
  'analyze_platform_gap.how.open.subject': 'Otwórz odpowiedzi platformy {platform} na {q}',
  'analyze_platform_gap.how.open': 'Otwórz odpowiedzi platformy {platform}',
  'analyze_platform_gap.how.compare':
    'Porównaj je z odpowiedziami innej platformy, która nadal Cię wymienia',
  'analyze_platform_gap.how.pages': 'Zanotuj strony cytowane przez każdą z nich',
  'analyze_platform_gap.doneWhen':
    'Wiesz, które strony cytuje platforma {platform} zamiast Twoich.',

  'identify_target_pages.title.page':
    'Potwierdź, że strona {page} wygrywa w odpowiedziach na {subject}',
  'identify_target_pages.title': 'Znajdź swoją stronę, która wygrywa w odpowiedziach na {subject}',
  'identify_target_pages.how.open': 'Otwórz cytowania w odpowiedziach na {subject}',
  'identify_target_pages.how.find':
    'Sprawdź, która z Twoich stron jest cytowana lub jest najbliżej cytowania',
  'identify_target_pages.doneWhen': 'Masz jedną stronę, którą rozwijasz pod kątem {q}.',

  'analyze_winning_pages.title':
    'Sprawdź, co łączy strony cytowane przez AI w odpowiedziach na {subject}',
  'analyze_winning_pages.how.open': 'Otwórz strony cytowane w odpowiedziach na {subject}',
  'analyze_winning_pages.how.note':
    'Zanotuj, co mają wspólnego: bezpośrednią odpowiedź, listę, tabelę, datę',
  'analyze_winning_pages.doneWhen': 'Masz dwie lub trzy cechy wspólne cytowanych stron.',

  // Named prompts, a new page's address and the proof a page needs (AC maturity plan, PR 2).
  'prompts.more': {
    one: '{list} i jeszcze {n}',
    few: '{list} i jeszcze {n}',
    many: '{list} i jeszcze {n}',
    other: '{list} i jeszcze {n}',
  },
  'path.guides': 'poradniki',
  'path.compare': 'porownanie',
  'path.glossary': 'slownik',
  'path.help': 'pomoc',
  'path.resources': 'zasoby',
  'newPage.where': 'Nowa strona · sugerowany adres {path}',
  'newPage.why': 'Żadna z Twoich stron nie odpowiada jeszcze na te Prompty.',
  'newPage.why.closest':
    'Żadna z Twoich stron nie odpowiada jeszcze na te Prompty. Najbliższa to {closest}: najpierw ją sprawdź.',
  'newPage.why.folder': 'Twoja witryna umieszcza takie strony w folderze {folder}.',

  'analyze_topic_gap.title': 'Sprawdź, w których Promptach z tematu {topic} Cię brakuje',
  'analyze_topic_gap.where': 'Karta Dotyczy tego działania, w temacie {topic}',
  'analyze_topic_gap.how.open':
    'Sprawdź dla każdego Promptu, przez ile dni pojawiasz się na każdej platformie',
  'analyze_topic_gap.how.cited': 'Zanotuj witryny cytowane zamiast Ciebie',
  'analyze_topic_gap.how.mark': 'Zaznacz Prompty, w których nigdy się nie pojawiasz',
  'analyze_topic_gap.doneWhen':
    'Wiesz, w których Promptach z tematu {topic} Cię brakuje i kto jest cytowany zamiast Ciebie.',

  'cluster_prompts.title': 'Pogrupuj {subject} według pytania, które zadają',
  'cluster_prompts.how.group': 'Zbierz razem Prompty, które obejmuje jedna odpowiedź: {list}',
  'cluster_prompts.how.heading': 'Nadaj każdej grupie jeden nagłówek na stronie',
  'cluster_prompts.doneWhen': {
    one: 'Prompt znajduje się pod nagłówkiem.',
    few: 'Każdy z {n} Promptów znajduje się pod jednym nagłówkiem.',
    many: 'Każdy z {n} Promptów znajduje się pod jednym nagłówkiem.',
    other: 'Każdy z {n} Promptów znajduje się pod jednym nagłówkiem.',
  },

  'identify_new_content_need.title': 'Potwierdź, że żadna Twoja strona nie odpowiada na {subject}',
  'identify_new_content_need.how.closest':
    'Otwórz {closestUrl}, najbliższą stronę, jaką masz, i sprawdź, czy odpowiada na {q}',
  'identify_new_content_need.how.search':
    'Wyszukaj w swojej witrynie stronę, która odpowiada na {q}',
  'identify_new_content_need.how.instead':
    'Jeśli taka jest, zaktualizuj ją zamiast pisać nową stronę',
  'identify_new_content_need.doneWhen.path':
    'Nowa strona {path} jest potwierdzona albo zamiast niej wybrano istniejącą stronę.',
  'identify_new_content_need.doneWhen':
    'Nowa strona jest potwierdzona albo zamiast niej wybrano istniejącą stronę.',

  'create_content_brief.title.newPage':
    'Przygotuj brief nowej strony {path} odpowiadającej na {subject}',
  'create_content_brief.how.headings': 'Zrób z każdego Promptu nagłówek: {list}',
  'create_content_brief.how.structure.comparison':
    'Zaplanuj tabelę porównującą opcje, o które pytają te Prompty',
  'create_content_brief.how.structure.best_of':
    'Zaplanuj ranking z jednozdaniowym uzasadnieniem każdego wyboru',
  'create_content_brief.how.structure.guide': 'Zaplanuj kroki po kolei, każdy z własnym nagłówkiem',
  'create_content_brief.how.structure.definition':
    'Zacznij od dwuzdaniowej definicji, potem podaj szczegóły',
  'create_content_brief.how.structure.buying_guide':
    'Zaplanuj, jak wybierać, kryterium po kryterium, z produktami pasującymi do każdego z nich',

  'create_content_draft.how.answerEach':
    'Pod każdym nagłówkiem odpowiedz na jego Prompt w pierwszych 40–60 słowach',
  'create_content_draft.how.proof.ecommerce':
    'Pokaż produkty pasujące do każdego Promptu, z ceną i cechą, która przesądza o wyborze',
  'create_content_draft.how.proof.b2b':
    'Napisz, dla kogo jest każda odpowiedź i ile to kosztuje, oraz podaj jeden przykład klienta',
  'create_content_draft.how.proof.b2c':
    'Napisz, ile to kosztuje, gdzie jest dostępne i jak zarezerwować lub się zarejestrować',
  'create_content_draft.how.proof.app': 'Pokaż każdy krok w swojej aplikacji, ze zrzutem ekranu',
  'create_content_draft.how.proof.none': 'Poprzyj każdą odpowiedź faktem, liczbą lub przykładem',
  'create_content_draft.doneWhen.newPage':
    'Wersja robocza strony {path} odpowiada na {list}, na każdy pod osobnym nagłówkiem.',
  'create_content_draft.doneWhen.list':
    'Wersja robocza odpowiada na {list}, na każdy pod osobnym nagłówkiem, i jest gotowa do publikacji.',

  'add_internal_links.newPage.title': 'Dodaj link ze strony {closest} do nowej strony {path}',
  'add_internal_links.newPage.how.open': 'Otwórz {closestUrl}',
  'add_internal_links.newPage.how.link':
    'Dodaj link do strony {path} na słowach, które nazywają {topic}',
  'add_internal_links.newPage.doneWhen': 'Strona {closest} linkuje do strony {path}.',

  'publish_content.title.newPage': 'Opublikuj stronę {path}',
  'publish_content.how.track': {
    one: 'Śledź dalej Prompt tej strony',
    few: 'Śledź dalej {n} Prompty tej strony',
    many: 'Śledź dalej {n} Promptów tej strony',
    other: 'Śledź dalej {n} Promptów tej strony',
  },
  'publish_content.doneWhen.newPage': 'Strona {path} jest opublikowana i odpowiada na {list}.',

  'optimize_content.how.answerEach':
    'Odpowiedz na {list}, na każdy pod osobnym nagłówkiem, w pierwszych zdaniach sekcji',

  'validate_topic_sov.title': 'Sprawdź ponownie Prompty z tematu {topic} po zmianie',
  'validate_topic_sov.where': 'Karta Dotyczy tego działania, w temacie {topic}',
  'validate_topic_sov.how.wait': 'Poczekaj na dwa tygodnie uruchomień od publikacji strony',
  'validate_topic_sov.how.compare':
    'Porównaj dla każdego Promptu liczbę dni, w których pojawiasz się na każdej platformie, z wynikiem z dziś',
  'validate_topic_sov.doneWhen':
    'Pojawiasz się w Promptach z tematu {topic} częściej niż w chwili otwarcia działania.',

  // The technical and Site Audit tasks (AC queue 1; en.js explains the values).
  'pages.more': {
    one: '{list} i jeszcze {n}',
    few: '{list} i jeszcze {n}',
    many: '{list} i jeszcze {n}',
    other: '{list} i jeszcze {n}',
  },
  'identify_target_pages.pages.title': 'Potwierdź strony, nad którymi pracujesz: {pages}',
  'identify_target_pages.pages.how.open': 'Otwórz strony {pages}',
  'identify_target_pages.pages.how.age': {
    one: 'Najstarsza była ostatnio aktualizowana {n} dzień temu',
    few: 'Najstarsza była ostatnio aktualizowana {n} dni temu',
    many: 'Najstarsza była ostatnio aktualizowana {n} dni temu',
    other: 'Najstarsza była ostatnio aktualizowana {n} dni temu',
  },
  'identify_target_pages.pages.how.drop':
    'Pomiń te, których już nie ma lub które nie mają już znaczenia',
  'identify_target_pages.pages.doneWhen': 'Masz listę stron do zmiany.',

  'analyze_site_audit.title': 'Otwórz wyniki Audytu witryny dla stron {pages}',
  'analyze_site_audit.where': 'Audyt witryny, strona po stronie',
  'analyze_site_audit.how.open':
    'Otwórz najnowszy audyt strony {first}, a potem każdej z pozostałych',
  'analyze_site_audit.how.checks': 'Zanotuj, gdzie nie przechodzi każdy z tych testów: {checks}',
  'analyze_site_audit.how.list': 'Zanotuj każdy nieudany test i stronę, na której nie przechodzi',
  'analyze_site_audit.doneWhen': 'Wiesz, które testy nie przechodzą na każdej ze stron {pages}.',

  'prioritize_targets.pages.title': 'Uporządkuj strony {pages} według ważności, od najważniejszej',
  'prioritize_targets.pages.how.visits':
    'Zacznij od stron, które odpowiedzi AI cytują lub do których kierują ruch',
  'prioritize_targets.pages.how.checks': 'Potem strony, które nie przechodzą najwięcej testów',
  'prioritize_targets.pages.doneWhen': 'Masz kolejność, w jakiej zajmiesz się stronami {pages}.',

  'fix_technical_issue.title': 'Napraw nieudane testy na stronach {pages}',
  'fix_technical_issue.how.checks': 'Napraw, zaczynając od strony {first}: {checks}',
  'fix_technical_issue.how.each':
    'Otwórz audyt każdej strony i napraw to, co nie przechodzi, zaczynając od strony {first}',
  'fix_technical_issue.how.live': 'Opublikuj zmiany',
  'fix_technical_issue.doneWhen': 'Poprawki są opublikowane na stronach {pages}.',

  'fix_crawler_access.title.bots': 'Pozwól botom AI skanować strony {pages}: {bots}',
  'fix_crawler_access.title': 'Udostępnij strony {pages} robotom indeksującym AI',
  'fix_crawler_access.how.robots': 'W pliku {robots} usuń reguły Disallow dla botów: {bots}',
  'fix_crawler_access.how.robotsAny':
    'Sprawdź, czy plik {robots} nie ma reguł, które blokują roboty indeksujące AI',
  'fix_crawler_access.how.firewall':
    'Poproś osobę, która zarządza Twoją zaporą sieciową lub CDN, o wpuszczenie botów: {firewall}',
  'fix_crawler_access.how.check': 'Otwórz stronę {first} bez logowania i sprawdź, czy się wczytuje',
  'fix_crawler_access.doneWhen.bots': 'Boty AI mogą skanować strony {pages}: {bots}.',
  'fix_crawler_access.doneWhen': 'Roboty indeksujące AI mają dostęp do stron {pages}.',

  'fix_structured_data.title': 'Popraw dane strukturalne na stronach {pages}',
  'fix_structured_data.how.types':
    'Zachowaj obecne na stronach znaczniki typu {types} i spraw, by były prawidłowe',
  'fix_structured_data.how.add':
    'Dodaj JSON-LD, który mówi, czym jest każda strona, np. Organization, Product, Article lub FAQPage',
  'fix_structured_data.how.checks': 'Napraw to, co zgłasza Audyt witryny: {checks}',
  'fix_structured_data.how.test': 'Sprawdź stronę {first} w Rich Results Test od Google',
  'fix_structured_data.doneWhen': 'Każda ze stron {pages} ma prawidłowe dane strukturalne.',

  'fix_canonical.title': 'Popraw tag kanoniczny na stronach {pages}',
  'fix_canonical.how.missing':
    'Dodaj na stronie {first} tag kanoniczny wskazujący adres {firstUrl}',
  'fix_canonical.how.invalid':
    'Tag kanoniczny na stronie {first} jest błędnie zapisany: ustaw w nim adres {firstUrl}',
  'fix_canonical.how.other_host':
    'Tag kanoniczny na stronie {first} wskazuje adres {canonical} w innej witrynie: ustaw w nim adres {firstUrl}',
  'fix_canonical.how.redirect.to':
    'Tag kanoniczny na stronie {first} wskazuje przekierowanie: ustaw w nim adres {to}, na którym się ono kończy',
  'fix_canonical.how.redirect':
    'Tag kanoniczny na stronie {first} wskazuje przekierowanie: ustaw w nim stronę, na której się ono kończy',
  'fix_canonical.how.noindex':
    'Tag kanoniczny na stronie {first} wskazuje adres {canonical}, stronę z noindex: ustaw w nim adres {firstUrl}',
  'fix_canonical.how.not_found':
    'Tag kanoniczny na stronie {first} wskazuje adres {canonical}, który nie istnieje: ustaw w nim adres {firstUrl}',
  'fix_canonical.how.error_status':
    'Tag kanoniczny na stronie {first} wskazuje adres {canonical}, który zwraca błąd: ustaw w nim adres {firstUrl}',
  'fix_canonical.how.point': 'Ustaw w tagu kanonicznym na stronie {first} adres {firstUrl}',
  'fix_canonical.how.others': 'Sprawdź w ten sam sposób tag kanoniczny na pozostałych stronach',
  'fix_canonical.doneWhen':
    'Każda ze stron {pages} wskazuje jako kanoniczną siebie lub opublikowaną stronę, do której należy.',

  'fix_broken_target.title': 'Napraw cytowane strony, które się nie wczytują: {pages}',
  'fix_broken_target.how.status': 'Odwiedzający stronę {first} z AI dostają kod {status}',
  'fix_broken_target.how.redirect':
    'Przekieruj stronę {first} na stronę {redirect}, najbliższą działającą',
  'fix_broken_target.how.restore':
    'Przywróć stronę {first} albo przekieruj ją na najbliższą działającą stronę',
  'fix_broken_target.how.others': 'Zrób to samo z pozostałymi stronami',
  'fix_broken_target.doneWhen':
    'Każda ze stron {pages} się wczytuje lub przekierowuje na działającą stronę.',

  'analyze_entity_signals.title': 'Sprawdź, jak Twoja marka jest opisana na stronach {pages}',
  'analyze_entity_signals.how.open': 'Otwórz stronę {first} i przeczytaj, co mówi o Twojej marce',
  'analyze_entity_signals.how.compare': 'Porównaj jej nazwę, opis i linki ze stroną „O nas”',
  'analyze_entity_signals.how.note': 'Zanotuj, czego brakuje lub co mówi coś innego',
  'analyze_entity_signals.doneWhen': 'Masz listę tego, co zmienić na stronach {pages}.',

  'analyze_internal_links.title': 'Policz linki do stron {pages} z Twoich innych stron',
  'analyze_internal_links.how.count': {
    one: 'Strona {first} ma {n} link wewnętrzny',
    few: 'Strona {first} ma {n} linki wewnętrzne',
    many: 'Strona {first} ma {n} linków wewnętrznych',
    other: 'Strona {first} ma {n} linków wewnętrznych',
  },
  'analyze_internal_links.how.find': 'Znajdź powiązane strony, które jeszcze do nich nie linkują',
  'analyze_internal_links.how.from':
    'Sprawdź, czy Twoje strony na ten sam temat linkują do strony {first}: {from}',
  'analyze_internal_links.doneWhen':
    'Wiesz, które strony powinny linkować do każdej ze stron {pages}.',

  'validate_technical_fix.title': 'Uruchom ponownie Audyt witryny dla stron {pages}',
  'validate_technical_fix.where': 'Audyt witryny',
  'validate_technical_fix.how.wait':
    'Gdy zmiany będą opublikowane, ponownie przeprowadź audyt każdej strony',
  'validate_technical_fix.how.checks': 'Sprawdź, czy te testy teraz przechodzą: {checks}',
  'validate_technical_fix.doneWhen':
    'To, co nie przechodziło, przechodzi teraz na stronach {pages}.',

  // The AI traffic tasks (AC queue 2; en.js explains the values).
  'analyze_ai_traffic.title': 'Przeanalizuj wizyty z AI na stronach {pages}',
  'analyze_ai_traffic.where': 'Ruch polecający z AI',
  'analyze_ai_traffic.how.fell': 'Wizyty z AI na stronie {first} spadły z {before} do {now}',
  'analyze_ai_traffic.how.rose': 'Wizyty z AI na stronie {first} wzrosły z {before} do {now}',
  'analyze_ai_traffic.how.visits': {
    one: 'Strona {first} miała w ostatnich dwóch tygodniach {n} wizytę z AI',
    few: 'Strona {first} miała w ostatnich dwóch tygodniach {n} wizyty z AI',
    many: 'Strona {first} miała w ostatnich dwóch tygodniach {n} wizyt z AI',
    other: 'Strona {first} miała w ostatnich dwóch tygodniach {n} wizyt z AI',
  },
  'analyze_ai_traffic.how.sources': 'Większość wizyt przyszła z {sources}',
  'analyze_ai_traffic.how.others': 'Sprawdź, czy pozostałe strony zmieniły się tak samo',
  'analyze_ai_traffic.doneWhen':
    'Wiesz, jak zmieniły się wizyty z AI na stronach {pages} i skąd pochodzą.',

  'analyze_ga4_outcomes.title': 'Zobacz, co odwiedzający z AI robią na stronach {pages}',
  'analyze_ga4_outcomes.where': 'Google Analytics',
  'analyze_ga4_outcomes.how.engaged':
    '{engaged}% wizyt z AI na stronie {first} to sesje z zaangażowaniem, wobec {siteEngaged}% w całej witrynie',
  'analyze_ga4_outcomes.how.key': {
    one: 'Wizyty z AI przyniosły na stronie {first} {n} kluczowe zdarzenie: {keyRate} na 100 wizyt, wobec {siteKeyRate} w całej witrynie',
    few: 'Wizyty z AI przyniosły na stronie {first} {n} kluczowe zdarzenia: {keyRate} na 100 wizyt, wobec {siteKeyRate} w całej witrynie',
    many: 'Wizyty z AI przyniosły na stronie {first} {n} kluczowych zdarzeń: {keyRate} na 100 wizyt, wobec {siteKeyRate} w całej witrynie',
    other:
      'Wizyty z AI przyniosły na stronie {first} {n} kluczowych zdarzeń: {keyRate} na 100 wizyt, wobec {siteKeyRate} w całej witrynie',
  },
  'analyze_ga4_outcomes.how.path':
    'Zanotuj, gdzie odwiedzający z AI wychodzą i co klikają najpierw',
  'analyze_ga4_outcomes.doneWhen':
    'Wiesz, gdzie odwiedzający z AI zatrzymują się na stronach {pages}.',

  'improve_cta_path.title': 'Pokaż odwiedzającym z AI na stronach {pages} jasny następny krok',
  'improve_cta_path.how.top':
    'U góry strony {first} dodaj link do następnego kroku odwiedzającego, np. produktu, cennika lub rejestracji',
  'improve_cta_path.how.rate':
    'Celuj w średnią kluczowych zdarzeń w witrynie, {siteKeyRate} na 100 wizyt: strona {first} ma {keyRate}',
  'improve_cta_path.how.others': 'Zrób to samo na pozostałych stronach',
  'improve_cta_path.doneWhen':
    'Każda ze stron {pages} pokazuje odwiedzającym z AI, dokąd iść dalej.',

  'validate_ai_traffic.title': 'Ponownie sprawdź wizyty z AI na stronach {pages}',
  'validate_ai_traffic.where': 'Ruch polecający z AI',
  'validate_ai_traffic.how.compare': {
    one: 'Porównaj z {n} wizytą z AI, którą strona {first} ma teraz',
    few: 'Porównaj z {n} wizytami z AI, które strona {first} ma teraz',
    many: 'Porównaj z {n} wizytami z AI, które strona {first} ma teraz',
    other: 'Porównaj z {n} wizytami z AI, które strona {first} ma teraz',
  },
  'validate_ai_traffic.how.wait': 'Odczekaj dwa tygodnie od opublikowania zmian',
  'validate_ai_traffic.doneWhen': 'Wizyt z AI na stronach {pages} jest więcej niż teraz.',

  'validate_ga4.title': 'Ponownie sprawdź kluczowe zdarzenia z wizyt z AI na stronach {pages}',
  'validate_ga4.where': 'Google Analytics',
  'validate_ga4.how.compare': {
    one: 'Porównaj z {n} kluczowym zdarzeniem, które strona {first} ma teraz',
    few: 'Porównaj z {n} kluczowymi zdarzeniami, które strona {first} ma teraz',
    many: 'Porównaj z {n} kluczowymi zdarzeniami, które strona {first} ma teraz',
    other: 'Porównaj z {n} kluczowymi zdarzeniami, które strona {first} ma teraz',
  },
  'validate_ga4.how.wait': 'Odczekaj dwa tygodnie od opublikowania zmian',
  'validate_ga4.doneWhen':
    'Kluczowych zdarzeń z wizyt z AI na stronach {pages} jest więcej niż teraz.',

  'review_link_plan.title': 'Przejrzyj sugerowane linki, zaczynając od strony {linkSource}',
  'review_link_plan.how.pair': 'Na stronie {linkSource} dodaj link do strony {linkTarget}',
  'review_link_plan.how.anchor': 'Użyj tekstu linku takiego jak {anchor}',
  'review_link_plan.how.reason.sells': 'Na stronie {linkTarget} odbywa się Twoja sprzedaż',
  'review_link_plan.how.reason.converts':
    'Strona {linkTarget} zamienia wizyty w kluczowe zdarzenia lepiej niż większość Twoich stron',
  'review_link_plan.how.reason.sales_page': 'Strona {linkTarget} sprzedaje, jak np. cennik',
  'review_link_plan.how.reason.new_page':
    'Strona {linkTarget} jest nowa i AI nie kieruje na nią jeszcze ruchu',
  'review_link_plan.how.others': {
    one: 'Sprawdź w ten sam sposób pozostały sugerowany link i pomiń go, jeśli nie pasuje',
    few: 'Sprawdź w ten sam sposób {n} pozostałe sugerowane linki i pomiń te, które nie pasują',
    many: 'Sprawdź w ten sam sposób {n} pozostałych sugerowanych linków i pomiń te, które nie pasują',
    other:
      'Sprawdź w ten sam sposób {n} pozostałych sugerowanych linków i pomiń te, które nie pasują',
  },
  'review_link_plan.doneWhen': 'Pasujące sugerowane linki zostały, a resztę pominięto.',

  // The competitor tasks (AC queue 3; en.js explains the values).
  'rival.figure.mentions': {
    one: 'Marka {competitor} ma {them} wzmiankę w odpowiedziach AI, Ty masz {you}',
    few: 'Marka {competitor} ma {them} wzmianki w odpowiedziach AI, Ty masz {you}',
    many: 'Marka {competitor} ma {them} wzmianek w odpowiedziach AI, Ty masz {you}',
    other: 'Marka {competitor} ma {them} wzmianki w odpowiedziach AI, Ty masz {you}',
  },
  'rival.figure.cited': {
    one: 'Marka {competitor} jest cytowana w {them} odpowiedzi, Ty w {you}',
    few: 'Marka {competitor} jest cytowana w {them} odpowiedziach, Ty w {you}',
    many: 'Marka {competitor} jest cytowana w {them} odpowiedziach, Ty w {you}',
    other: 'Marka {competitor} jest cytowana w {them} odpowiedzi, Ty w {you}',
  },
  'rival.figure.rose': {
    one: 'Liczba wzmianek o marce {competitor} wzrosła z {before} do {now}',
    few: 'Liczba wzmianek o marce {competitor} wzrosła z {before} do {now}',
    many: 'Liczba wzmianek o marce {competitor} wzrosła z {before} do {now}',
    other: 'Liczba wzmianek o marce {competitor} wzrosła z {before} do {now}',
  },
  'rival.figure.surge':
    'Wynik widoczności marki {competitor} wzrósł w ciągu tygodnia z {before} do {now}',
  'rival.figure.crossed':
    'Wynik widoczności marki {competitor} wynosi {them} i jest wyższy niż Twój ({you})',
  'rival.lead':
    'W odpowiedziach na {leadQ}{leadOn} marka {competitor} jest wymieniana średnio na pozycji {them}, Ty na pozycji {you}',
  'rival.lead.absent':
    'W odpowiedziach na {leadQ}{leadOn} marka {competitor} jest wymieniana średnio na pozycji {them}, a Ty nie jesteś wymieniany',
  'rival.sources': {
    one: 'Witryna {sources} jest najczęściej cytowana w odpowiedziach, które wymieniają markę {competitor}, a nie Ciebie',
    few: 'Witryny {sources} są najczęściej cytowane w odpowiedziach, które wymieniają markę {competitor}, a nie Ciebie',
    many: 'Witryny {sources} są najczęściej cytowane w odpowiedziach, które wymieniają markę {competitor}, a nie Ciebie',
    other:
      'Witryny {sources} są najczęściej cytowane w odpowiedziach, które wymieniają markę {competitor}, a nie Ciebie',
  },
  'rival.cited':
    'Strona {rivalPage} marki {competitor} została po raz pierwszy zacytowana w odpowiedziach na Twoje Prompty dnia {day}',
  'rival.changed': 'Marka {competitor} zmieniła stronę {rivalPage} dnia {day}',
  'rival.changed.checks':
    'Marka {competitor} zmieniła stronę {rivalPage} dnia {day}, dodając: {checks}',

  'analyze_competitor_visibility.title.rival':
    'Sprawdź, gdzie marka {competitor} pojawia się przed Tobą',
  'analyze_competitor_visibility.where': 'Konkurencja',
  'analyze_competitor_visibility.how.prompts':
    'Otwórz Prompty, w których marka {competitor} jest wymieniana, a Ty nie',
  'analyze_competitor_visibility.doneWhen.rival':
    'Potrafisz wskazać Prompty, w których marka {competitor} jest wymieniana, a Ty nie.',

  'analyze_competitor_content.title.rival':
    'Przeczytaj strony marki {competitor} cytowane przez AI',
  'analyze_competitor_content.title.rivalPageOnly':
    'Przeczytaj cytowaną stronę {rivalPage} marki {competitor}',
  'analyze_competitor_content.where': 'Konkurencja',
  'analyze_competitor_content.how.openRival': 'Otwórz strony marki {competitor} cytowane przez AI',

  'validate_competitive_gap.title.rival': 'Ponownie sprawdź dystans do marki {competitor}',
  'validate_competitive_gap.where': 'Konkurencja',
  'validate_competitive_gap.how.wait': 'Poczekaj dwa tygodnie od opublikowania zmian',
  'validate_competitive_gap.how.compare':
    'Porównaj z sytuacją w chwili otwarcia działania: {figure}',
  'validate_competitive_gap.doneWhen.rival':
    'Jesteś wymieniany co najmniej tak często jak marka {competitor}.',

  'prioritize_targets.rival.title':
    'Zacznij od Promptu {leadQ}, w którym przewaga marki {competitor} jest największa',
  'prioritize_targets.rival.where': 'Konkurencja',
  'prioritize_targets.rival.how.others': {
    one: 'Potem zajmij się pozostałym Promptem, w którym ta marka prowadzi',
    few: 'Potem zajmij się pozostałymi {n} Promptami, w których ta marka prowadzi, zaczynając od największej przewagi',
    many: 'Potem zajmij się pozostałymi {n} Promptami, w których ta marka prowadzi, zaczynając od największej przewagi',
    other:
      'Potem zajmij się pozostałymi {n} Promptami, w których ta marka prowadzi, zaczynając od największej przewagi',
  },
  'prioritize_targets.rival.doneWhen': 'Masz kolejność, w jakiej zajmiesz się Promptami.',

  'analyze_competitor_citations.title':
    'Sprawdź, które źródła cytują markę {competitor}, a nie Ciebie',
  'analyze_competitor_citations.where': 'Cytowania',
  'analyze_competitor_citations.how.open':
    'Otwórz odpowiedzi na {q}{on}, które wymieniają markę {competitor}, a nie Ciebie',
  'analyze_competitor_citations.how.openRival':
    'Otwórz odpowiedzi, które wymieniają markę {competitor}, a nie Ciebie',
  'analyze_competitor_citations.how.note':
    'Zanotuj, do kogo należą cytowane w nich strony: do serwisu informacyjnego, serwisu z recenzjami, forum czy samej marki {competitor}',
  'analyze_competitor_citations.doneWhen':
    'Wiesz, które źródła cytują markę {competitor}, a nie Ciebie.',

  'identify_citation_gaps.title.sources':
    'Sprawdź, co na stronach {sources} pisze się o marce {competitor}, a nie o Tobie',
  'identify_citation_gaps.title': 'Znajdź źródła, które cytują markę {competitor}, a nigdy Ciebie',
  'identify_citation_gaps.where': 'Cytowania',
  'identify_citation_gaps.how.each':
    'W każdym z nich znajdź strony, które wymieniają markę {competitor}',
  'identify_citation_gaps.how.missing':
    'Zanotuj, co piszą o marce {competitor}, a czego nie piszą o Tobie',
  'identify_citation_gaps.doneWhen':
    'Masz dla każdego źródła stronę, która wymienia markę {competitor}, i wiesz, co na niej jest.',

  'identify_target_sources.title':
    'Wybierz źródła, które chcesz zdobyć najpierw, zaczynając od witryny {source}',
  'identify_target_sources.how.first': {
    one: 'Witryna {source} jest cytowana w {n} z {read} odpowiedzi, które wymieniają markę {competitor}, a nie Ciebie',
    few: 'Witryna {source} jest cytowana w {n} z {read} odpowiedzi, które wymieniają markę {competitor}, a nie Ciebie',
    many: 'Witryna {source} jest cytowana w {n} z {read} odpowiedzi, które wymieniają markę {competitor}, a nie Ciebie',
    other:
      'Witryna {source} jest cytowana w {n} z {read} odpowiedzi, które wymieniają markę {competitor}, a nie Ciebie',
  },
  'identify_target_sources.how.firstAny':
    'Witryna {source} jest najczęściej cytowana w odpowiedziach, które wymieniają markę {competitor}, a nie Ciebie',
  'identify_target_sources.how.others': 'Potem: {others}',
  'identify_target_sources.how.kind':
    'Zanotuj, jakiego rodzaju witryną jest każde z nich: serwisem informacyjnym, serwisem z recenzjami, forum czy źródłem referencyjnym',
  'identify_target_sources.doneWhen': 'Masz źródła, którymi się zajmiesz, w ustalonej kolejności.',

  'strengthen_reference_asset.title.page':
    'Zrób ze strony {page} stronę, którą źródła piszące o {q} mogą cytować',
  'strengthen_reference_asset.title': 'Przygotuj stronę, którą źródła piszące o {q} mogą cytować',
  'strengthen_reference_asset.how.sources':
    'Dodaj fakty i porównania, dla których marka {competitor} jest cytowana na stronach {sources}',
  'strengthen_reference_asset.how.facts':
    'Dodaj fakty, liczby i porównania, które inni mogą cytować',
  'strengthen_reference_asset.how.public':
    'Zadbaj, by była publiczna, aktualna i łatwa do cytowania, a potem ją opublikuj',
  'strengthen_reference_asset.doneWhen.page':
    'Strona {page} zawiera fakty, które źródło piszące o {q} może zacytować.',
  'strengthen_reference_asset.doneWhen':
    'Jedna z Twoich stron zawiera fakty, które źródło piszące o {q} może zacytować.',

  // The third-party source tasks (AC queue 4; en.js explains the values).
  'source.figure.absent': {
    one: 'Witryna {site} jest cytowana w {n} odpowiedzi AI na Twoje Prompty i ta odpowiedź Cię nie wymienia',
    few: 'Witryna {site} jest cytowana w {n} odpowiedziach AI na Twoje Prompty i żadna z nich Cię nie wymienia',
    many: 'Witryna {site} jest cytowana w {n} odpowiedziach AI na Twoje Prompty i żadna z nich Cię nie wymienia',
    other:
      'Witryna {site} jest cytowana w {n} odpowiedzi AI na Twoje Prompty i żadna z nich Cię nie wymienia',
  },
  'source.figure.rival': {
    one: 'Witryna {site} jest cytowana w {n} odpowiedzi AI na Twoje Prompty: ta odpowiedź wymienia konkurenta, a nie Ciebie',
    few: 'Witryna {site} jest cytowana w {n} odpowiedziach AI na Twoje Prompty: żadna z nich nie wymienia Ciebie, a w {rivalOnly} wymieniany jest konkurent',
    many: 'Witryna {site} jest cytowana w {n} odpowiedziach AI na Twoje Prompty: żadna z nich nie wymienia Ciebie, a w {rivalOnly} wymieniany jest konkurent',
    other:
      'Witryna {site} jest cytowana w {n} odpowiedzi AI na Twoje Prompty: żadna z nich nie wymienia Ciebie, a w {rivalOnly} wymieniany jest konkurent',
  },
  'source.figure.rare': {
    one: 'Witryna {site} jest cytowana w {n} odpowiedzi AI na Twoje Prompty, a Ty jesteś wymieniany w {withBrand}',
    few: 'Witryna {site} jest cytowana w {n} odpowiedziach AI na Twoje Prompty, a Ty jesteś wymieniany w {withBrand} z nich',
    many: 'Witryna {site} jest cytowana w {n} odpowiedziach AI na Twoje Prompty, a Ty jesteś wymieniany w {withBrand} z nich',
    other:
      'Witryna {site} jest cytowana w {n} odpowiedzi AI na Twoje Prompty, a Ty jesteś wymieniany w {withBrand} z nich',
  },
  'source.rival': {
    one: 'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi cytujących witrynę {site}',
    few: 'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi cytujących witrynę {site}',
    many: 'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi cytujących witrynę {site}',
    other:
      'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi cytujących witrynę {site}',
  },
  'source.pages': {
    one: 'Strona, którą AI tam cytuje: {sitePages}',
    few: 'Strony, które AI tam najczęściej cytuje: {sitePages}',
    many: 'Strony, które AI tam najczęściej cytuje: {sitePages}',
    other: 'Strony, które AI tam najczęściej cytuje: {sitePages}',
  },

  'analyze_third_party_sources.title': 'Sprawdź, jak odpowiedzi AI korzystają z witryny {site}',
  'analyze_third_party_sources.how.prompts': 'Przeczytaj odpowiedzi na {list}, które ją cytują',
  'analyze_third_party_sources.how.read':
    'Przeczytaj odpowiedzi, które ją cytują, i to, co z niej przytaczają',
  'analyze_third_party_sources.how.others': {
    one: 'Potem zrób to samo dla pozostałej witryny',
    few: 'Potem zrób to samo dla pozostałych {n} witryn',
    many: 'Potem zrób to samo dla pozostałych {n} witryn',
    other: 'Potem zrób to samo dla pozostałych {n} witryn',
  },
  'analyze_third_party_sources.doneWhen':
    'Wiesz, które strony witryny {site} cytuje AI i co na nich jest.',

  'identify_inclusion_path.title': 'Znajdź zgodny z zasadami sposób, by trafić do witryny {site}',
  'identify_inclusion_path.how.role.publication':
    'Poszukaj jej własnych ścieżek: strony dla autorów lub gości, zaproszenia do komentarzy ekspertów albo formularza sprostowań',
  'identify_inclusion_path.how.role.community':
    'Znajdź wątki, które cytują odpowiedzi, i miejsca, gdzie marka może odpowiadać we własnym imieniu',
  'identify_inclusion_path.how.role.social':
    'Znajdź posty i twórców, których AI tam cytuje, i zastanów się, co możesz opublikować na te same tematy',
  'identify_inclusion_path.how.role.review':
    'Sprawdź, czy masz profil w witrynie {site}: przejmij go lub utwórz i poproś klientów o opinie w sposób, na jaki pozwala witryna',
  'identify_inclusion_path.how.role.reference':
    'Przeczytaj, jak decyduje, co uwzględnić: nie możesz dodać się sam, ale pomagają niezależne źródła o Tobie',
  'identify_inclusion_path.how.role.any':
    'Sprawdź, jak marka trafia do tej witryny: przez profil, stronę dla autorów lub stronę porównującą opcje',
  'identify_inclusion_path.how.rules':
    'Zanim zaczniesz, przeczytaj jej zasady dotyczące marek i autopromocji',
  'identify_inclusion_path.doneWhen':
    'Wiesz, jak marka taka jak Twoja trafia do witryny {site}, i znasz jej zasady.',

  'prepare_contribution.title': 'Przygotuj treść, którą chcesz dodać w witrynie {site}',
  'prepare_contribution.how.role.publication':
    'Napisz szkic komentarza eksperckiego lub propozycji tematu, z faktami, które masz tylko Ty',
  'prepare_contribution.how.role.community':
    'Napisz szkic pomocnej odpowiedzi w najważniejszym wątku i powiedz, kim jesteś',
  'prepare_contribution.how.role.social':
    'Napisz szkic posta, który najpierw pomaga, a Twoją markę wymienia wprost',
  'prepare_contribution.how.role.review':
    'Przygotuj swój profil: czym się zajmujesz, dla kogo, ceny i zrzuty ekranu',
  'prepare_contribution.how.role.reference':
    'Zbierz niezależne artykuły i recenzje, które piszą o Twojej marce',
  'prepare_contribution.how.role.any':
    'Napisz szkic tego, co chcesz dodać: przydatny dla czytelników, zanim wspomni o Tobie',
  'prepare_contribution.how.prompt': 'Zadbaj, by odpowiadał na {q}',
  'prepare_contribution.how.page': 'Oprzyj go na swojej stronie {page}',
  'prepare_contribution.doneWhen': 'Masz gotowy szkic dla witryny {site}.',

  'prepare_outreach.title': 'Przygotuj prośbę do witryny {site}',
  'prepare_outreach.how.what': 'Napisz, co chcesz dodać i jak pomoże to jej czytelnikom',
  'prepare_outreach.how.page': 'Wskaż stronę, na której by to pasowało: {sitePage}',
  'prepare_outreach.how.channel':
    'Zaplanuj wysłanie jej przez własną stronę zgłoszeń lub kontaktu tej witryny',
  'prepare_outreach.doneWhen': 'Twoja prośba do witryny {site} jest gotowa do wysłania.',

  'execute_outreach.title': 'Wyślij prośbę do witryny {site}',
  'execute_outreach.how.channel': 'Wyślij ją przez własną stronę zgłoszeń lub kontaktu tej witryny',
  'execute_outreach.how.note': 'Zanotuj datę wysłania i treść prośby',
  'execute_outreach.doneWhen': 'Twoja prośba do witryny {site} została wysłana.',

  'track_third_party_status.title': 'Sprawdź, co dzieje się z prośbą do witryny {site}',
  'track_third_party_status.how.wait': 'Sprawdź ponownie po dwóch tygodniach',
  'track_third_party_status.how.note':
    'Zanotuj, czy Cię dodano, odrzucono, czy poproszono o więcej informacji',
  'track_third_party_status.doneWhen':
    'Wiesz, na jakim etapie jest Twoja prośba do witryny {site}.',

  'validate_third_party_presence.title':
    'Sprawdź, czy odpowiedzi cytujące witrynę {site} teraz Cię wymieniają',
  'validate_third_party_presence.where': 'Cytowania',
  'validate_third_party_presence.how.wait':
    'Poczekaj dwa tygodnie od pojawienia się w witrynie {site}',
  'validate_third_party_presence.how.compare':
    'Porównaj z sytuacją w chwili otwarcia działania: {figure}',
  'validate_third_party_presence.doneWhen':
    'Co najmniej jedna odpowiedź AI cytująca witrynę {site} Cię wymienia.',

  'validate_third_party_citation.title':
    'Sprawdź, czy więcej odpowiedzi cytujących witrynę {site} Cię wymienia',
  'validate_third_party_citation.where': 'Cytowania',
  'validate_third_party_citation.how.wait':
    'Poczekaj dwa tygodnie od wprowadzenia zmian w witrynie {site}',
  'validate_third_party_citation.how.compare':
    'Porównaj z sytuacją w chwili otwarcia działania: {figure}',
  'validate_third_party_citation.doneWhen':
    'Więcej odpowiedzi AI cytujących witrynę {site} Cię wymienia.',
  'validate_third_party_citation.doneWhen.more': {
    one: 'Liczba odpowiedzi AI cytujących witrynę {site}, które Cię wymieniają, przekracza {n}.',
    few: 'Liczba odpowiedzi AI cytujących witrynę {site}, które Cię wymieniają, przekracza {n}.',
    many: 'Liczba odpowiedzi AI cytujących witrynę {site}, które Cię wymieniają, przekracza {n}.',
    other: 'Liczba odpowiedzi AI cytujących witrynę {site}, które Cię wymieniają, przekracza {n}.',
  },

  'identify_target_sources.site.title': 'Wybierz witrynę, od której zaczniesz: {site}',
  'analyze_competitor_content.site.title': 'Sprawdź, co witryna {site} pisze o marce {competitor}',
  'analyze_competitor_content.site.how.openPage':
    'Otwórz stronę {sitePage} i znajdź miejsca, w których wymienia markę {competitor}',
  'analyze_competitor_content.site.how.open':
    'W witrynie {site} znajdź strony, które wymieniają markę {competitor}',
  'analyze_competitor_content.site.how.list':
    'Wypisz, co piszą o marce {competitor}: fakty, porównania, ceny, opinie',
  'analyze_competitor_content.site.how.keep':
    'Zachowaj trzy punkty, w których możesz jej tam dorównać',
  'analyze_competitor_content.site.doneWhen':
    'Masz trzy punkty, które witryna {site} przypisuje marce {competitor}, a Tobie nie.',
  'identify_citation_gaps.site.title': 'Znajdź strony witryny {site}, które Cię pomijają',
  'identify_citation_gaps.site.how.each':
    'Na każdej z nich zanotuj, jakie marki wymienia i co o nich pisze',
  'identify_citation_gaps.site.doneWhen':
    'Wiesz, które strony witryny {site} AI cytuje, choć Cię nie wymieniają, i kogo wymieniają zamiast Ciebie.',
  'strengthen_reference_asset.how.site':
    'Dodaj fakty, liczby i porównania, które witryna {site} może zacytować',

  // The search tasks (AC queue 5; en.js explains the values).
  'search.figure.gsc': {
    one: 'Liczba wyświetleń zapytania {query} w Google w ostatnim tygodniu: {impressions}, liczba kliknięć: {clicks}',
    few: 'Liczba wyświetleń zapytania {query} w Google w ostatnim tygodniu: {impressions}, liczba kliknięć: {clicks}',
    many: 'Liczba wyświetleń zapytania {query} w Google w ostatnim tygodniu: {impressions}, liczba kliknięć: {clicks}',
    other:
      'Liczba wyświetleń zapytania {query} w Google w ostatnim tygodniu: {impressions}, liczba kliknięć: {clicks}',
  },
  'search.position': 'Twój wynik zajmuje średnio pozycję {position}',
  'search.ctr':
    '{ctr}% wyszukujących klika Twój wynik, a na tej pozycji zwykle robi to około {expected}%',
  'search.decline': {
    one: 'Liczba kliknięć spadła z {before} do {now} w porównaniu z poprzednim tygodniem',
    few: 'Liczba kliknięć spadła z {before} do {now} w porównaniu z poprzednim tygodniem',
    many: 'Liczba kliknięć spadła z {before} do {now} w porównaniu z poprzednim tygodniem',
    other: 'Liczba kliknięć spadła z {before} do {now} w porównaniu z poprzednim tygodniem',
  },
  'search.prompt': 'Zapytanie pasuje do Twojego Promptu {prompt}',
  'search.figure.fanout': {
    one: 'Odpowiadając na {n} z Twoich Promptów, AI wyszukała zapytanie {query}, a ta odpowiedź Cię nie wymienia',
    few: 'Odpowiadając na {n} z Twoich Promptów, AI wyszukała zapytanie {query}, a żadna z tych odpowiedzi Cię nie wymienia',
    many: 'Odpowiadając na {n} z Twoich Promptów, AI wyszukała zapytanie {query}, a żadna z tych odpowiedzi Cię nie wymienia',
    other:
      'Odpowiadając na {n} z Twoich Promptów, AI wyszukała zapytanie {query}, a żadna z tych odpowiedzi Cię nie wymienia',
  },
  'search.rival': {
    one: 'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi, w których AI wyszukała zapytanie {query}',
    few: 'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi, w których AI wyszukała zapytanie {query}',
    many: 'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi, w których AI wyszukała zapytanie {query}',
    other:
      'Marka {competitor} jest wymieniana w {n} z {read} najnowszych odpowiedzi, w których AI wyszukała zapytanie {query}',
  },
  'search.others': 'Potem: {queries}',
  'queries.more': {
    one: '{list} i jeszcze {n}',
    few: '{list} i jeszcze {n}',
    many: '{list} i jeszcze {n}',
    other: '{list} i jeszcze {n}',
  },
  'search.others.count': {
    one: 'Potem zajmij się pozostałym zapytaniem',
    few: 'Potem zajmij się pozostałymi {n} zapytaniami',
    many: 'Potem zajmij się pozostałymi {n} zapytaniami',
    other: 'Potem zajmij się pozostałymi {n} zapytaniami',
  },

  'analyze_gsc_demand.title': 'Sprawdź, jak w Google wyszukiwane jest zapytanie {query}',
  'analyze_gsc_demand.where': 'Google Search Console',
  'analyze_gsc_demand.doneWhen':
    'Wiesz, jak często ludzie wyszukują zapytanie {query}, jak często klikają Twój wynik i który Prompt je śledzi.',

  'analyze_gsc_ctr.title':
    'Sprawdź, dlaczego mało wyszukujących klika Twój wynik dla zapytania {query}',
  'analyze_gsc_ctr.where': 'Google Search Console',
  'analyze_gsc_ctr.how.search':
    'Wyszukaj zapytanie {query} w Google i przeczytaj tytuł i opis swojego wyniku',
  'analyze_gsc_ctr.how.compare':
    'Porównaj je z wynikami powyżej Twojego: co obiecują, czego Twój nie obiecuje?',
  'analyze_gsc_ctr.doneWhen': 'Wiesz, co zmienić w tytule i opisie dla zapytania {query}.',

  'map_queries_to_prompts.title': 'Przypisz każde zapytanie do Promptu, który je śledzi',
  'map_queries_to_prompts.where': 'Prompts',
  'map_queries_to_prompts.how.match': 'Zapytanie {query} pasuje do Twojego Promptu {prompt}',
  'map_queries_to_prompts.how.none':
    'Zapytanie {query} nie ma jeszcze Promptu: dodaj taki, który zadaje to pytanie',
  'map_queries_to_prompts.how.rest': {
    one: 'Postąp tak samo z pozostałym zapytaniem',
    few: 'Postąp tak samo z pozostałymi {n} zapytaniami',
    many: 'Postąp tak samo z pozostałymi {n} zapytaniami',
    other: 'Postąp tak samo z pozostałymi {n} zapytaniami',
  },
  'map_queries_to_prompts.doneWhen':
    'Każde zapytanie ma Prompt, który śledzi je w odpowiedziach AI.',

  'validate_gsc.title': 'Sprawdź kliknięcia z Google dla zapytania {query}',
  'validate_gsc.where': 'Google Search Console',
  'validate_gsc.how.wait': 'Poczekaj dwa tygodnie od opublikowania zmian',
  'validate_gsc.how.compare': 'Porównaj z sytuacją w chwili otwarcia działania: {figure}',
  'validate_gsc.doneWhen': 'Liczba kliknięć dla zapytania {query} utrzymuje się lub rośnie.',
  'validate_gsc.doneWhen.back': {
    one: 'Liczba kliknięć dla zapytania {query} wróciła do {clicksBefore} tygodniowo.',
    few: 'Liczba kliknięć dla zapytania {query} wróciła do {clicksBefore} tygodniowo.',
    many: 'Liczba kliknięć dla zapytania {query} wróciła do {clicksBefore} tygodniowo.',
    other: 'Liczba kliknięć dla zapytania {query} wróciła do {clicksBefore} tygodniowo.',
  },
  'validate_gsc.doneWhen.ctr': 'Ponad {ctr}% wyszukujących klika Twój wynik dla zapytania {query}.',

  'analyze_fanout_gap.title': 'Sprawdź, co AI znajduje, gdy wyszukuje zapytanie {query}',
  'analyze_fanout_gap.where': 'Prompts',
  'analyze_fanout_gap.how.prompts': 'AI wykonała to wyszukiwanie, odpowiadając na {list}',
  'analyze_fanout_gap.how.pages':
    'Otwórz te odpowiedzi i zanotuj strony znalezione w tym wyszukiwaniu oraz to, czy jest wśród nich Twoja',
  'analyze_fanout_gap.doneWhen':
    'Wiesz, jakie strony AI znajduje dla zapytania {query} i czy jest wśród nich Twoja.',

  'prioritize_targets.search.title': 'Zacznij od zapytania {query}',
  'prioritize_targets.search.where': 'Google Search Console',
  'prioritize_targets.search.where.fanout': 'Prompts',
  'prioritize_targets.search.doneWhen': 'Masz kolejność, w jakiej zajmiesz się zapytaniami.',

  // The country, platform and paid overlap tasks (AC queue 6; en.js explains the values).
  'place.country':
    'AI wymienia Cię w {now}% odpowiedzi w lokalizacji {region}, wobec {before}% w lokalizacji {best}',
  'place.platformGap':
    'Platforma {platform} wymienia lub cytuje Cię w {now}% Twoich Promptów, a platforma {best} w {before}%',
  'place.platformFall':
    'Platforma {platform} wymieniała Cię w {before}% odpowiedzi w poprzednim tygodniu, a w tym tygodniu w {now}%',
  'paid.figure':
    'Twoje wydatki w Google Ads na wyszukiwane hasła tego Promptu wzrosły w ostatnich 30 dniach z {before} do {now}',
  'paid.clicks': {
    one: 'Te reklamy uzyskały {n} kliknięcie',
    few: 'Te reklamy uzyskały {n} kliknięcia',
    many: 'Te reklamy uzyskały {n} kliknięć',
    other: 'Te reklamy uzyskały {n} kliknięcia',
  },
  'paid.terms': 'Wyszukiwane hasła: {terms}',
  'analyze_country_gap.title': 'Sprawdź, dlaczego AI rzadziej wymienia Cię w lokalizacji {region}',
  'analyze_country_gap.where': 'Prompts',
  'analyze_country_gap.how.prompts':
    'Zacznij od Promptów, na które AI odpowiada w lokalizacji {region}, nie wymieniając Cię: {list}',
  'analyze_country_gap.how.compare':
    'Porównaj odpowiedzi na nie w lokalizacjach {region} i {bestRegion}: zanotuj źródła i marki cytowane w każdej z nich',
  'analyze_country_gap.how.cited':
    'Zanotuj źródła i marki cytowane w odpowiedziach w lokalizacji {region}',
  'analyze_country_gap.how.local':
    'Sprawdź, czy Twoje strony są dopasowane do lokalizacji {region}: lokalne ceny, dostawa, języki i przykłady',
  'analyze_country_gap.doneWhen':
    'Wiesz, co cytują odpowiedzi w lokalizacji {region}, a czego brakuje na Twoich stronach.',
  'validate_country_visibility.title':
    'Sprawdź, czy AI częściej wymienia Cię w lokalizacji {region}',
  'validate_country_visibility.where': 'Prompts',
  'validate_country_visibility.how.wait': 'Poczekaj dwa tygodnie od opublikowania zmian',
  'validate_country_visibility.how.compare':
    'Porównaj z sytuacją w chwili otwarcia działania: {figure}',
  'validate_country_visibility.doneWhen':
    'Odpowiedzi AI w lokalizacji {region} wymieniają Cię częściej niż w chwili otwarcia działania.',
  'validate_country_visibility.doneWhen.more':
    'Ponad {rateNow}% odpowiedzi AI w lokalizacji {region} wymienia Cię.',
  'validate_platform_visibility.how.compare':
    'Porównaj z sytuacją w chwili otwarcia działania: {figure}',
  'review_paid_overlap.title': 'Przejrzyj wydatki w Google Ads na Prompt {paidPrompt}',
  'review_paid_overlap.where': 'Reklamy',
  'review_paid_overlap.how.check':
    'Odpowiedzi AI na ten Prompt już wymieniają Cię wśród pierwszych: sprawdź, czy reklamy przynoszą sprzedaż, której te odpowiedzi nie dają',
  'review_paid_overlap.how.decide':
    'Obniż stawki lub wstrzymaj te hasła na dwa tygodnie i obserwuj sprzedaż',
  'review_paid_overlap.doneWhen':
    'Podjęto decyzję, czy utrzymać, obniżyć, czy wstrzymać wydatki na Prompt {paidPrompt}.',
  'check_product_prices.title': 'Sprawdź cenę: {products}',
  'check_product_prices.where': 'Twój sklep i feed produktowy',
  'check_product_prices.how.product': '{product}: AI pokazuje {shown}, w katalogu jest {price}',
  'check_product_prices.how.page':
    'Otwórz stronę produktu i sprawdź, czy widoczna cena i cena w danych strukturalnych zgadzają się z katalogiem',
  'check_product_prices.how.feed':
    'Sprawdź tę samą cenę w feedzie produktowym lub na koncie sprzedawcy i zleć ponowny odczyt, jeśli jest stara',
  'check_product_prices.doneWhen':
    'Strona produktu, jej dane strukturalne i feed podają tę samą cenę: {products}.',
  'link_in_stock_products.title': 'Podlinkuj dostępne produkty przy {products}',
  'link_in_stock_products.where': 'Strony wyprzedanych produktów',
  'link_in_stock_products.how.product':
    '{product} (odpowiedzi AI w 7 dni: {n}): dodaj link do podobnego dostępnego produktu',
  'link_in_stock_products.how.link':
    '{product} (odpowiedzi AI w 7 dni: {n}): dodaj linki do {links}',
  'link_in_stock_products.how.back':
    'Jeśli produkt wróci, podaj termin na jego stronie i zaktualizuj feed, gdy tylko będzie dostępny',
  'link_in_stock_products.doneWhen':
    'Strona produktu prowadzi do dostępnego produktu albo produkt znów jest dostępny: {products}.',
};
