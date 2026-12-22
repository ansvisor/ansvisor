/**
 * The thank-you survey (00613): one question, "How did you hear about us?",
 * that the AI Traffic snippet asks after a conversion on a brand that turned
 * it on. Many people ask an AI assistant first, then search the brand or type
 * its address: their visit doesn't look like it came from AI, and the answer
 * shows that no-click effect.
 *
 * The answer comes as k: "sv", with the conversion it follows (goal, origin,
 * value, currency, page) and, when the browser had an AI first visit the
 * snippet knew of, its source. Never a name, an email or what was typed in a
 * form: the body is untrusted, read with a schema, and a row is made only
 * from what it allows.
 */

import { z } from 'zod';
import { classifyAiSource } from './ai-sources.js';
import { CONVERSION_GOALS, eventUrl } from './traffic-events.js';

/** What a visitor can answer (00613's check), in the card's order before it shuffles. */
export const SURVEY_ANSWERS = [
  'chatgpt',
  'gemini',
  'perplexity',
  'copilot',
  'google',
  'social',
  'recommendation',
  'other',
];

/**
 * Where an answered conversion came from: the site's own call or a form the
 * snippet caught. Shopify's pixel can't show anything on the page, so its
 * orders get no survey.
 */
export const SURVEY_ORIGINS = ['call', 'form'];

/** How long a browser that saw the card isn't asked again. */
export const SURVEY_QUIET_DAYS = 90;

/**
 * The card's words in the site's language (its <html lang>), English when
 * the site's isn't here: the question, the three answers that aren't names
 * (social media, a recommendation, other), Skip, and the close button's
 * label. The 13 languages of the app. They go with the server's yes to the
 * snippet's question (surveyCopy), so t.js carries none of them.
 */
export const SURVEY_COPY = {
  en: ['How did you hear about us?', 'Social media', 'Recommendation', 'Other', 'Skip', 'Close'],
  tr: ['Bizi nereden duydunuz?', 'Sosyal medya', 'Tavsiye', 'Diğer', 'Atla', 'Kapat'],
  de: [
    'Wie haben Sie von uns erfahren?',
    'Soziale Medien',
    'Empfehlung',
    'Sonstiges',
    'Überspringen',
    'Schließen',
  ],
  es: ['¿Cómo nos conociste?', 'Redes sociales', 'Recomendación', 'Otro', 'Omitir', 'Cerrar'],
  fr: [
    'Comment nous avez-vous connus ?',
    'Réseaux sociaux',
    'Recommandation',
    'Autre',
    'Passer',
    'Fermer',
  ],
  it: ['Come ci hai conosciuto?', 'Social media', 'Passaparola', 'Altro', 'Salta', 'Chiudi'],
  nl: [
    'Hoe heeft u over ons gehoord?',
    'Sociale media',
    'Aanbeveling',
    'Anders',
    'Overslaan',
    'Sluiten',
  ],
  pl: [
    'Skąd dowiedzieli się Państwo o nas?',
    'Media społecznościowe',
    'Polecenie',
    'Inne',
    'Pomiń',
    'Zamknij',
  ],
  pt: ['Como você nos conheceu?', 'Redes sociais', 'Indicação', 'Outro', 'Pular', 'Fechar'],
  ja: ['どこで私たちを知りましたか？', 'SNS', '知人の紹介', 'その他', 'スキップ', '閉じる'],
  ko: ['저희를 어떻게 알게 되셨나요?', '소셜 미디어', '추천', '기타', '건너뛰기', '닫기'],
  zh: ['您是如何了解到我们的？', '社交媒体', '他人推荐', '其他', '跳过', '关闭'],
  ar: ['كيف عرفت عنا؟', 'وسائل التواصل الاجتماعي', 'توصية', 'أخرى', 'تخطٍّ', 'إغلاق'],
};

/** The card's words for a page's language ("pt" for pt-BR, as the snippet sends it), else English. */
export function surveyCopy(lang) {
  const code = typeof lang === 'string' ? lang.slice(0, 2).toLowerCase() : '';
  return Object.hasOwn(SURVEY_COPY, code) ? SURVEY_COPY[code] : SURVEY_COPY.en;
}

const answerBody = z.object({
  k: z.literal('sv'),
  id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  // The conversion's page. Long ad and tracking tags are cut off with the
  // query string (eventUrl).
  u: z.string().min(1).max(16384),
  a: z.enum(SURVEY_ANSWERS),
  // The source of the browser's AI first visit (30 days), when it had one.
  s: z.string().min(1).max(255).optional(),
  g: z.enum(CONVERSION_GOALS),
  o: z.enum(SURVEY_ORIGINS),
  val: z.number().finite().min(0).max(1e9).optional(),
  cur: z.string().max(10).optional(),
  // Sent from a test of the Settings card's Test link (00615).
  test: z.literal(1).optional(),
});

/**
 * The row an answer makes for the brand, or null when it makes none: not an
 * answer, malformed, from a conversion it can't follow (Shopify's pixel), or
 * from a test (00615: the card may show in one, its answer isn't kept). A
 * source not on the AI source list is no AI visit.
 */
export function surveyRow(brandId, body) {
  const parsed = answerBody.safeParse(body);
  if (!parsed.success || parsed.data.test === 1) return null;
  const answer = parsed.data;
  const url = eventUrl(answer.u);
  if (!url) return null;
  const source = answer.s ? classifyAiSource(answer.s) : null;
  const currency = typeof answer.cur === 'string' ? answer.cur.trim().toUpperCase() : '';
  return {
    brand_id: brandId,
    visitor_id: answer.id,
    answer: answer.a,
    ai_visit: source !== null,
    ai_source: source,
    goal: answer.g,
    origin: answer.o,
    value: answer.val ?? null,
    // A currency only with an amount, and only a three-letter code, as a conversion's.
    currency: answer.val !== undefined && /^[A-Z]{3}$/.test(currency) ? currency : null,
    url,
  };
}
