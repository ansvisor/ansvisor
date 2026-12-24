import type { SourceCategory } from './classify';

/**
 * Stores among the cited sites, for the Citations Outreach list: a store's,
 * a marketplace's or a company's own site sells its own products and won't
 * list another brand's, so it isn't a site to reach out to. Being named
 * there is a commercial deal, as Action Center's source signals already
 * treat it (00579). This holds for every kind of brand: for a shop, other
 * shops are indirect competitors; for a B2B or app brand, other companies'
 * product pages are.
 *
 * Nothing new is read or paid for. A site is a store when:
 *
 *  1. the role the source signals already read for it says so
 *     (source_site_roles, 00579: read once per site and shared by every
 *     workspace; site-roles.ts reads it), or
 *  2. it has no role yet, or an unknown one, and at least half of its cited
 *     pages read as a store's: a product, listing or category page by its
 *     address, or a title only a store writes ("Modelleri ve Fiyatları",
 *     "Buy online", "Free shipping").
 *
 * A site the domain lists already know (a forum, a social network, a review
 * site, an institution, a publication: classify.ts) or one with another role
 * is never a store.
 *
 * Pure: the caller reads the roles.
 */

/** source_site_roles' role for a business's own site that sells (00579). */
export const STORE_ROLE = 'commerce';

/**
 * A product's page, by its address: the segment shops put before it
 * (/products/…, /urun/…, /produkt/…, Amazon's /dp/…, eBay's /itm/…), a
 * listing's number (Walmart's /ip/…, Etsy's /listing/…, AliExpress's
 * /item/…), or a marketplace's product code at the end of a slug (-p-12345).
 * Not Substack's or Instagram's /p/ posts.
 */
const PRODUCT_PATHS = [
  /\/(?:products?|product-page|urun|urunler|produkte?|produits?|productos?|prodott[oi]|produtos?|dp|gp\/product|itm)\/[^/]+/,
  /\/(?:ip|listing|item)\/(?:[^/]+\/)?\d+/,
  /-p-[a-z0-9]{5,}(?:\.html?)?$/,
];

/**
 * A shop's listing or category page: /collections/…, WooCommerce's
 * /product-category/…, /kategori/…, /shop/…; never in a blog's own section.
 * Not /category/ alone: that is WordPress's archive of a blog's posts.
 */
const LISTING_PATH =
  /^(?!(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:blogs?|news|articles?|posts?|magazine|journal)\/).*\/(?:collections?|product-categor(?:y|ies)|urun-kategori(?:si)?|produkt-kategorie|categorie-produit|kategori(?:ler)?|shop|magaza|catalog)(?:\/|$)/;

/** Text compared without case or accents: "FİYATLARI" and "fiyatları" read alike. */
function plain(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i');
}

/**
 * What only a store writes in a page's title, in the app's languages: a
 * category page's "models and prices", a buy or add-to-cart button, free
 * delivery, an online shop. Never one word a guide or a review also uses
 * ("buy", "kaufen", "comprar", "fiyatı").
 */
const STORE_PHRASES = [
  // Turkish
  'modelleri ve fiyatlari',
  'fiyatlari ve modelleri',
  'modelleri fiyatlari',
  'satin al',
  'sepete ekle',
  'online satis',
  'ucretsiz kargo',
  'uygun fiyatlarla',
  'en uygun fiyat',
  'indirimli fiyat',
  'online magaza',
  'resmi magaza',
  // English
  'buy online',
  'shop online',
  'shop now',
  'add to cart',
  'free shipping',
  'free delivery',
  'online store',
  'online shop',
  'official store',
  // German
  'online kaufen',
  'jetzt kaufen',
  'in den warenkorb',
  'versandkostenfrei',
  'kostenloser versand',
  'onlineshop',
  'online-shop',
  // French
  'acheter en ligne',
  'achat en ligne',
  'ajouter au panier',
  'livraison gratuite',
  'boutique en ligne',
  // Spanish
  'comprar online',
  'comprar en linea',
  'anadir al carrito',
  'envio gratis',
  'tienda online',
  'tienda en linea',
  // Italian
  'acquista online',
  'compra online',
  'aggiungi al carrello',
  'spedizione gratuita',
  'negozio online',
  // Portuguese
  'adicionar ao carrinho',
  'frete gratis',
  'loja online',
  'loja virtual',
  // Dutch
  'online kopen',
  'in winkelwagen',
  'gratis verzending',
  'gratis bezorgd',
  'webshop',
  // Polish
  'kup online',
  'kup teraz',
  'dodaj do koszyka',
  'darmowa dostawa',
  'sklep internetowy',
  'sklep online',
  // Arabic
  'تسوق الآن',
  'اشتري الآن',
  'أضف إلى السلة',
  'شحن مجاني',
  'متجر إلكتروني',
].map(plain);

/** The same in Japanese, Korean and Chinese, which don't split words with spaces. */
const STORE_PHRASES_UNSPACED = [
  // Japanese
  '通販',
  '送料無料',
  'カートに入れる',
  'オンラインショップ',
  'オンラインストア',
  // Korean
  '무료배송',
  '장바구니',
  '구매하기',
  '공식몰',
  '온라인몰',
  // Chinese
  '包邮',
  '旗舰店',
  '加入购物车',
  '立即购买',
  '网上商城',
].map(plain);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A phrase as a whole word: "satın al" in "Satın Al | …", not in "satın alma rehberi". */
const STORE_TITLE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${STORE_PHRASES.map(escape).join('|')})(?![\\p{L}\\p{N}])`,
  'u',
);

/** A page's path, lower case, without its trailing slash; null for an address that isn't one. */
function pathOf(url: string): string | null {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, '');
    try {
      return decodeURIComponent(path).toLowerCase();
    } catch {
      return path.toLowerCase();
    }
  } catch {
    return null;
  }
}

/** Whether a cited page reads as a store's, by its address or its title. */
export function looksLikeStorePage(page: { url: string; title?: string | null }): boolean {
  const path = pathOf(page.url);
  if (path && (PRODUCT_PATHS.some((re) => re.test(path)) || LISTING_PATH.test(path))) {
    return true;
  }
  const title = page.title ? plain(page.title) : '';
  if (!title) return false;
  return STORE_TITLE.test(title) || STORE_PHRASES_UNSPACED.some((p) => title.includes(p));
}

/**
 * Whether a cited site is a store, a marketplace or a company's own site
 * (see the module's comment). `role`: its source_site_roles role, if it has
 * one; `pages`: its pages the answers cite.
 */
export function isStoreSite({
  category,
  role,
  pages,
}: {
  category: SourceCategory;
  role?: string | null;
  pages: readonly { url: string; title?: string | null }[];
}): boolean {
  if (category !== 'other' && category !== 'corporate') return false;
  if (role && role !== 'unknown') return role === STORE_ROLE;
  const telling = pages.filter(looksLikeStorePage).length;
  return telling > 0 && telling * 2 >= pages.length;
}
