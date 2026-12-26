/**
 * The words the agent readiness rules (agent-readiness.js) know a link, a
 * button or a line of text by, in the interface's languages. A page in
 * another language that matches none is "not checked", never failed.
 */

export const READINESS_LANGUAGES = new Set([
  ...['en', 'tr', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'ja', 'zh', 'ko', 'ar'],
]);

const WORDS = {
  about: [
    'about, about us, our story, who we are, company',
    'hakkımızda, hakkında, biz kimiz, kurumsal, hikayemiz',
    'über uns, ueber uns, unternehmen',
    'à propos, a propos, qui sommes nous, notre histoire',
    'sobre nosotros, quiénes somos, quienes somos, acerca de, nosotros',
    'chi siamo, azienda, la nostra storia',
    'sobre nós, sobre nos, quem somos, sobre',
    'over ons, o nas, o firmie',
    '会社概要, 会社情報, 私たちについて, 关于我们, 公司简介, 회사소개, 회사 소개, من نحن, عن الشركة',
  ],
  offer: [
    'product, products, shop, store, pricing, prices, plans, services, solutions, features, collections, catalog, catalogue',
    'ürün, ürünler, ürünlerimiz, urun, urunler, fiyatlar, fiyatlandırma, hizmetler, hizmetlerimiz, hizmetler, çözümler, mağaza, paketler, özellikler, koleksiyon, kategori',
    'produkte, preise, leistungen, lösungen, kollektion',
    'produits, tarifs, prix, boutique, collection',
    'productos, precios, servicios, tienda, soluciones',
    'prodotti, prezzi, servizi, negozio, soluzioni',
    'produtos, preços, precos, serviços, servicos, loja, planos',
    'producten, prijzen, diensten, winkel, oplossingen',
    'produkty, cennik, usługi, uslugi, sklep, oferta',
    '製品, 商品, 料金, サービス, 価格, 产品, 价格, 服务, 商店, 제품, 상품, 요금, 가격, 서비스, المنتجات, الأسعار, الخدمات, المتجر',
  ],
  contact: [
    'contact, contact us, get in touch, support, help center, iletişim, iletisim, bize ulaşın, kontakt',
    'contacto, contáctanos, contatti, contattaci, contato, fale conosco, nous contacter',
    'お問い合わせ, 联系我们, 문의, 고객센터, اتصل بنا, تواصل معنا',
  ],
  delivery: [
    'shipping, delivery, deliveries, dispatch, ships in, ships within',
    'teslimat, kargo, gönderim, kargoda',
    'versand, lieferung, lieferzeit, livraison, expédition, envío, envíos, envio, envios, entrega',
    'spedizione, spedizioni, consegna, frete, verzending, bezorging, levering, dostawa, wysyłka',
    '配送, 送料, お届け, 发货, 运费, 배송, الشحن, التوصيل',
  ],
  returns: [
    'returns, return policy, returns policy, refund, refunds, refund policy, free return, day return, day returns, money back',
    'iade, iadesi, iadeler, iade koşulları, para iadesi, cayma hakkı',
    'rückgabe, rücksendung, widerruf, widerrufsrecht, retour, retours, remboursement',
    'devolución, devoluciones, reembolso, reso, resi, rimborso, devolução, devoluções, trocas',
    'retourneren, retourbeleid, zwroty, zwrot, 返品, 返金, 退货, 退款, 반품, 환불, الإرجاع, الاسترجاع, استرداد',
  ],
  stock: [
    'in stock, out of stock, sold out, left in stock, back in stock, pre-order, preorder, backorder',
    'stokta, stokta var, stokta yok, tükendi, ön sipariş',
    'auf lager, sofort lieferbar, vorrätig, ausverkauft, nicht verfügbar, en stock, rupture de stock, épuisé',
    'agotado, disponible, en existencia, disponibile, esaurito, non disponibile, em estoque, em stock, esgotado',
    'op voorraad, uitverkocht, w magazynie, dostępny, niedostępny, wyprzedane',
    '在庫あり, 在庫, 売り切れ, 有货, 现货, 缺货, 재고, 품절, متوفر, نفد',
  ],
  cart: [
    'add to cart, add to bag, add to basket, sepete ekle, in den warenkorb, ajouter au panier',
    'añadir al carrito, agregar al carrito, añadir a la cesta, aggiungi al carrello, adicionar ao carrinho',
    'in winkelwagen, in winkelmand, toevoegen aan winkelwagen, dodaj do koszyka',
    'カートに入れる, カートに追加, 加入购物车, 장바구니 담기, 장바구니에 담기, أضف إلى السلة',
  ],
  buy: [
    'buy now, buy it now, checkout, check out, hemen al, satın al, siparişi tamamla',
    'jetzt kaufen, zur kasse, acheter, acheter maintenant, comprar, comprar ahora, comprar agora',
    'acquista ora, acquista, nu kopen, kup teraz',
    '今すぐ買う, 購入する, 立即购买, 바로 구매, 구매하기, اشتر الآن',
  ],
  step: [
    'sign up, get started, start free, start for free, start now, try for free, try it free, free trial, start trial, create account, register, join now, subscribe, get a quote, request a quote, get a demo, book a demo, request a demo, book now, book a call, make an appointment, order now, contact sales',
    'kaydol, kayıt ol, üye ol, ücretsiz deneyin, ücretsiz dene, ücretsiz başla, hemen başla, başlayın, teklif al, teklif iste, demo iste, demo talep et, randevu al, rezervasyon yap, sipariş ver, abone ol',
    'registrieren, kostenlos testen, jetzt starten, angebot anfordern, demo buchen, termin buchen, jetzt buchen',
    "s'inscrire, essai gratuit, commencer, demander un devis, réserver, demander une démo, créer un compte",
    'regístrate, registrarse, prueba gratis, empezar, empieza gratis, pedir presupuesto, solicitar presupuesto, reservar, solicitar demo',
    'registrati, prova gratis, inizia, inizia ora, richiedi un preventivo, prenota, prenota ora, richiedi una demo',
    'cadastre-se, criar conta, teste grátis, começar, comece agora, solicitar orçamento, agendar, agendar demo',
    'aanmelden, registreren, gratis proberen, aan de slag, offerte aanvragen, demo aanvragen, boek nu',
    'zarejestruj się, wypróbuj za darmo, rozpocznij, zapytaj o ofertę, umów demo, zarezerwuj',
    '無料で始める, 無料トライアル, 会員登録, 新規登録, 見積もり, 予約する, 免费试用, 立即开始, 注册, 获取报价, 预约, 무료로 시작하기, 무료 체험, 회원가입, 시작하기, 견적 문의, 예약하기, ابدأ الآن, إنشاء حساب, سجل الآن, جرب مجانا, احجز الآن, اطلب عرض سعر',
  ],
};

// Adding to a cart is a way to buy.
WORDS.buy.push(...WORDS.cart);

/** Text as the words are matched in: lower case with Turkish's i's as one, one space between words. */
export const plainWords = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/[İı]/g, 'i')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Scripts written without spaces between words, or with joined prefixes: matched anywhere. */
const JOINED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}]/u;
const escaped = (phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matcher(lines) {
  const phrases = [...new Set(lines.flatMap((line) => line.split(', ')).map(plainWords))].sort(
    (a, b) => b.length - a.length,
  );
  const joined = phrases.filter((p) => JOINED.test(p)).map(escaped);
  const spaced = phrases.filter((p) => !JOINED.test(p)).map(escaped);
  return new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${spaced.join('|')})(?![\\p{L}\\p{N}])|${joined.join('|') || '(?!)'}`,
    'u',
  );
}

const MATCHERS = Object.fromEntries(
  Object.entries(WORDS).map(([kind, lines]) => [kind, matcher(lines)]),
);

/**
 * Whether a text has one of a kind's words, as whole words.
 * @param {keyof typeof WORDS} kind
 */
export const hasWords = (kind, text) => MATCHERS[kind].test(plainWords(text));

/** An address's path as words: "/pages/about-us" is "pages about us". */
export function pathWords(url) {
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A path that isn't valid percent-encoding is read as written.
  }
  return path.replace(/\.\w{2,5}$/, '').replace(/[/_-]+/g, ' ');
}
