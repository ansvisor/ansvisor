import { describe, expect, it } from 'vitest';
import {
  answerLanguage,
  languageColumns,
  promptLanguage,
  trackedNames,
} from './answer-language.js';

/** An answer and prompts in each of the interface's 13 languages. */
const TEXTS = {
  en: [
    'If you want fresh coffee at home, there are three services worth a look. The first is best for small offices because you can pause it at any time, and the price is fair. The second has more choice, but shipping takes longer.',
    [
      'What is the best coffee subscription for a small office?',
      'best running shoes for flat feet',
    ],
  ],
  tr: [
    'Evde taze kahve içmek istiyorsanız bakmaya değer üç hizmet var. İlki küçük ofisler için en iyi seçenek, çünkü istediğiniz zaman ara verebilirsiniz ve fiyatı uygun. İkincisinde daha çok çeşit var ama kargo daha uzun sürüyor ve bu bazıları için sorun olabilir.',
    ['Küçük bir ofis için en iyi kahve aboneliği hangisi?', 'en iyi koşu ayakkabısı'],
  ],
  de: [
    'Wenn Sie zu Hause frischen Kaffee möchten, sind drei Anbieter einen Blick wert. Der erste ist für kleine Büros am besten, weil man jederzeit pausieren kann und der Preis fair ist. Der zweite hat mehr Auswahl, aber der Versand dauert länger.',
    ['Welche ist die beste Kaffeemaschine für kleine Büros?', 'beste Laufschuhe für Anfänger'],
  ],
  fr: [
    'Si vous voulez du café frais à la maison, trois services méritent un coup d’œil. Le premier est le meilleur pour les petits bureaux, car on peut faire une pause à tout moment et le prix est juste. Le deuxième a plus de choix, mais la livraison est plus longue.',
    [
      'Quel est le meilleur abonnement de café pour un petit bureau ?',
      'meilleures chaussures pour courir',
    ],
  ],
  es: [
    'Si quiere café fresco en casa, hay tres servicios que merecen la pena. El primero es el mejor para las oficinas pequeñas, porque se puede pausar en cualquier momento y el precio es justo. El segundo tiene más variedad, pero el envío tarda más.',
    [
      '¿Cuál es la mejor suscripción de café para una oficina pequeña?',
      'mejores zapatillas para correr',
    ],
  ],
  it: [
    'Se vuole caffè fresco a casa, ci sono tre servizi che meritano uno sguardo. Il primo è il migliore per i piccoli uffici, perché si può sospendere in qualsiasi momento e il prezzo è giusto. Il secondo ha più scelta, ma la spedizione è più lenta.',
    ['Qual è il migliore abbonamento di caffè per un piccolo ufficio?', 'migliori scarpe da corsa'],
  ],
  nl: [
    'Als u thuis verse koffie wilt, zijn er drie diensten die het bekijken waard zijn. De eerste is het beste voor kleine kantoren, omdat je op elk moment kunt pauzeren en de prijs eerlijk is. De tweede heeft meer keuze, maar de verzending duurt langer.',
    [
      'Welke koffie is het beste voor een klein kantoor?',
      'wat zijn goede hardloopschoenen voor het bos',
    ],
  ],
  pl: [
    'Jeśli chcesz mieć świeżą kawę w domu, warto przyjrzeć się trzem usługom. Pierwsza jest najlepsza dla małych biur, bo można ją wstrzymać w każdej chwili, a cena jest uczciwa. Druga ma większy wybór, ale dostawa trwa dłużej i nie jest darmowa.',
    ['Jaka jest najlepsza kawa dla małego biura?', 'najlepsze buty do biegania'],
  ],
  'pt-BR': [
    'Se você quer café fresco em casa, há três serviços que valem a pena. O primeiro é o melhor para escritórios pequenos, porque você pode pausar a qualquer momento e o preço é justo. O segundo tem mais opções, mas a entrega demora mais e não é grátis.',
    [
      'Qual é a melhor assinatura de café para um escritório pequeno?',
      'melhores tênis para corrida',
    ],
  ],
  ja: [
    '自宅で新鮮なコーヒーを楽しみたいなら、検討する価値のあるサービスが三つあります。最初のサービスはいつでも休止でき、価格も手頃なので小さなオフィスに最適です。二つ目は種類が豊富ですが、配送に時間がかかります。',
    ['小さなオフィスに最適なコーヒーの定期便は？', 'おすすめのランニングシューズ'],
  ],
  ko: [
    '집에서 신선한 커피를 즐기고 싶다면 살펴볼 만한 서비스가 세 가지 있습니다. 첫 번째는 언제든지 일시 중지할 수 있고 가격도 합리적이어서 작은 사무실에 가장 좋습니다. 두 번째는 종류가 더 많지만 배송이 더 오래 걸립니다. 세 번째는 가격이 가장 저렴하지만 원두 종류가 적습니다.',
    ['작은 사무실에 가장 좋은 커피 구독 서비스는?', '러닝화 추천'],
  ],
  'zh-CN': [
    '如果您想在家喝到新鲜咖啡，有三家服务值得一看。第一家最适合小型办公室，因为可以随时暂停，而且价格公道。第二家的选择更多，但配送时间更长。第三家价格最低，不过豆子的种类比较少。',
    ['小型办公室最适合的咖啡订阅是哪家？', '跑步鞋推荐'],
  ],
  ar: [
    'إذا كنت تريد قهوة طازجة في المنزل، فهناك ثلاث خدمات تستحق النظر. الأولى هي الأفضل للمكاتب الصغيرة لأنك تستطيع إيقافها في أي وقت وسعرها عادل. أما الثانية ففيها خيارات أكثر، لكن الشحن يستغرق وقتًا أطول من غيرها.',
    ['ما هو أفضل اشتراك قهوة لمكتب صغير؟', 'أفضل أحذية الجري'],
  ],
};

describe('answer language', () => {
  for (const [code, [answer, prompts]] of Object.entries(TEXTS)) {
    it(`reads ${code}, and flags it only for a prompt in another language`, () => {
      expect(answerLanguage(answer)).toBe(code);
      for (const prompt of prompts)
        expect([prompt, promptLanguage(prompt)]).toEqual([prompt, code]);
      for (const [other, [, asked]] of Object.entries(TEXTS)) {
        for (const prompt of asked) {
          expect(languageColumns({ response: answer, prompt })).toEqual({
            answer_language: code,
            language_mismatch: other !== code,
          });
        }
      }
    });
  }

  it('is not moved by brand and product names, links or sources in another language', () => {
    const names = ['The North Face', 'Best for You'];
    const tr =
      '**The North Face** ve Best for You bu konuda öne çıkıyor. The North Face için fiyatlar daha yüksek, ancak kalite çok iyi. Best for You ise yeni başlayanlar için uygun bir marka ve ürünleri size göre olabilir. "The best jacket for the winter" diye anılan model de var.\n\n[The best jackets of the year and how to choose them](https://a.example/x)\n\nSources:\n- [What is the best jacket for you and your family](https://b.example/y)\n- [How to pick the right one for the winter](https://c.example/z)';
    expect(answerLanguage(tr, names)).toBe('tr');
    const ja =
      'おすすめは Acme Trail Runner Pro と Globex Speed Max です。Acme Trail Runner Pro は軽くて走りやすく、初心者にも向いています。Globex Speed Max は価格が手頃で、長い距離でも疲れにくいと評判です。どちらも店頭で試し履きができます。';
    expect(answerLanguage(ja, ['Acme', 'Globex'])).toBe('ja');
  });

  it('takes a name out as a whole word only', () => {
    expect(answerLanguage(TEXTS.en[0], ['On', 'a', 'C++ (Pro)'])).toBe('en');
    expect(
      trackedNames({ brandName: 'Acme', aliases: [] }, [{ name: 'Globex', aliases: ['Initech'] }]),
    ).toEqual(expect.arrayContaining(['Acme', 'Globex', 'Initech']));
  });

  it('says nothing about a text that is short, mixed or mostly names', () => {
    const [en] = TEXTS.en;
    const [tr] = TEXTS.tr;
    expect(answerLanguage('The best one is Acme.')).toBeNull();
    expect(answerLanguage('')).toBeNull();
    expect(answerLanguage(`${en}\n\n${tr}`)).toBeNull();
    expect(answerLanguage(`${TEXTS.ja[0]}\n\n${en} ${en}`)).toBeNull();
    expect(
      answerLanguage(
        Array.from({ length: 12 }, (_, i) => `- Acme Runner ${i} Pro Max Ultra GT`).join('\n'),
      ),
    ).toBeNull();
    expect(languageColumns({ response: 'Acme.', prompt: 'en iyi marka hangisi' })).toEqual({
      answer_language: null,
      language_mismatch: false,
    });
  });

  it('never flags when the prompt’s own language isn’t clear', () => {
    for (const prompt of ['Acme vs Globex', 'crm software', 'iPhone 17 Pro', 'hotel Paris', '']) {
      expect([prompt, promptLanguage(prompt)]).toEqual([prompt, null]);
      expect(languageColumns({ response: TEXTS.en[0], prompt }).language_mismatch).toBe(false);
    }
  });

  it('never flags a prompt that reads as the answer’s language too', () => {
    // Kanji alone is Japanese as well as Chinese; "por", "esta" and "son" are shared.
    for (const [code, prompt] of [
      ['ja', '東京 旅行会社 比較'],
      ['pt-BR', 'por esta marca'],
      ['tr', 'son model telefon'],
      ['it', "l'offerta per l'ufficio"],
    ]) {
      const flagged = languageColumns({ response: TEXTS[code][0], prompt }).language_mismatch;
      expect([prompt, flagged]).toEqual([prompt, false]);
    }
  });

  it('doesn’t take a language it doesn’t know for one it does', () => {
    const other = [
      'Om du vill ha färskt kaffe hemma finns det tre tjänster som är värda att titta på. Den första är bäst för små kontor eftersom du kan pausa när som helst och priset är rimligt. Den andra har ett större utbud men det tar längre tid att få varorna.',
      'Если вы хотите свежий кофе дома, есть три сервиса, на которые стоит обратить внимание. Первый лучше всего подходит для небольших офисов, потому что его можно приостановить в любое время, а цена справедливая и понятная для всех.',
      'اگر قهوه تازه در خانه می‌خواهید، سه سرویس وجود دارد که ارزش بررسی دارند. اولی برای دفترهای کوچک بهترین است چون هر زمان می‌توانید آن را متوقف کنید و قیمت آن هم منصفانه است و پشتیبانی خوبی هم دارد که کمک می‌کند.',
      'Dacă doriți cafea proaspătă acasă, există trei servicii care merită privite. Primul este cel mai bun pentru birouri mici, pentru că se poate opri în orice moment și prețul este corect. Al doilea are mai multe opțiuni, dar livrarea durează mai mult.',
    ];
    for (const text of other) expect(answerLanguage(text)).toBeNull();
  });
});
