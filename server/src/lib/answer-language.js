/**
 * The language of an AI answer and of its prompt (#4237), to flag the answers
 * that came in another language than they were asked in. Read from the text
 * alone, for the interface's 13 languages: by script for Japanese, Korean,
 * Chinese and Arabic, by common words and letters for the rest.
 *
 * It says nothing rather than guess: null when a text is short, mixed, mostly
 * names, or close between two languages. Then the answer isn't marked. Brand
 * names, links, code and quotes are left out first, so a Turkish answer full
 * of English product names is still Turkish.
 */
import { withoutAnswerSources } from './answer-sources.js';
import { withoutClosingLinks, wordCount } from './answer-place.js';
import { ownBrandNames } from './brand-aliases.js';
import { stripEntityMarkup } from './entity-markup.js';

/** An answer of fewer words than this is too short to be sure of. */
export const MIN_ANSWER_WORDS = 25;

const words = (list) => list.split(' ');
/**
 * Each language's most common short words. The ones after `other` aren't
 * interface languages: they are here so that Swedish isn't taken for Dutch or
 * Romanian for Italian.
 */
const COMMON = {
  en: words(
    'the and is are of to in for with that this it you your on or as be can from by an have has not but which their they if more most who what when how will at its best',
  ),
  tr: words(
    've bir bu için ile da de en çok daha olarak gibi veya olan ne ya hem her kadar sonra ise değil göre var iyi hangi nasıl nedir ancak son yok şu yerine tarafından arasında size sizin mi mı',
  ),
  de: words(
    'der die das und ist nicht mit für auf ein eine einen einer zu im den von dem sind sich auch als oder wie bei wird werden kann sie es wenn aber aus nach an am ihr ihre deren wo wer um des ich bitte zum zur über welche beste besten',
  ),
  fr: words(
    'le la les et est des du de un une pour dans que qui sur avec pas plus par ce cette sont au aux vous votre ou en il elle mais comme leur non ne depuis son sa ses ces être quel quelle quels quelles meilleur meilleure meilleurs meilleures',
  ),
  es: words(
    'el la los las y es de del que en un una por para con no se su sus como más pero o al lo son este esta estos muy también si cuál cuáles qué mejor mejores entre desde sin ya mi donde cuando nos dos',
  ),
  it: words(
    'il lo la gli le e è di del della dei delle che un una per con non si sono da in nel nella più anche come ma o al alla questo questa se tra quale quali migliore migliori qual molto essere dal dalla i dove quando su qui niente',
  ),
  nl: words(
    'de het een en van is in op te dat die voor met zijn niet aan er ook als bij door of naar maar om uit dan deze dit je wordt worden kan meer welke beste goede heeft uw wie uit wij na waar ten alleen',
  ),
  pl: words(
    'i w na z do się jest nie że to o jak dla po od przez co czy ale lub oraz są który która które przy tym jego ich może także najlepszy najlepsze najlepsza jaki jakie jaka gdzie więcej tej ta ten brak',
  ),
  'pt-BR': words(
    'o a os as e é de do da dos das que em um uma para com não por se no na nos nas mais como mas ou ao são seu sua seus também você entre muito qual quais melhor melhores pela pelo ser esta este desde nesta neste foi já',
  ),
  sv: words('och att det som en är för på av med den till inte ett om har de så kan eller från du'),
  da: words('og at det som en er for på af med den til ikke et om har de kan eller fra du jeg'),
  no: words('og å det som en er for på av med den til ikke et om har de kan eller fra du jeg'),
  fi: words('ja on ei se että hän ovat myös kun tai mutta kuin sekä voi ole joka jotka mitä'),
  ro: words('și de la în cu este pe pentru care nu sunt din mai sau o un ca să cele cea'),
  cs: words('a je se na v že s z do pro jsou nebo ale jako také které který by to při'),
  hu: words('a az és hogy nem is egy van de ez vagy meg mint csak azt már ha amely'),
  id: words(
    'dan yang di untuk dengan ini itu dari pada adalah atau tidak dalam juga ke dapat anda',
  ),
  vi: words('và là của có cho các một không được những trong với này để khi'),
  ca: words('el els les i és de del que en un una per amb no es són més com però o al dels'),
};
const OTHERS = new Set(['sv', 'da', 'no', 'fi', 'ro', 'cs', 'hu', 'id', 'vi', 'ca']);

/** In how many languages each word is common: a shared one says less. */
const WEIGHT = new Map();
for (const list of Object.values(COMMON)) {
  for (const word of new Set(list)) WEIGHT.set(word, (WEIGHT.get(word) ?? 0) + 1);
}
const SETS = Object.entries(COMMON).map(([code, list]) => [code, new Set(list)]);

/** Letters that only one of the languages above uses. */
const LETTERS = {
  tr: /[ğĞıİ]/u,
  de: /ß/u,
  es: /[ñ¿¡]/u,
  pl: /[łżźćńśęąŁŻŹĆŃŚĘĄ]/u,
  'pt-BR': /[ãõÃÕ]/u,
  fr: /[œŒ]/u,
  vi: /[ơưđƠƯĐ]/u,
  ro: /[șțȘȚ]/u,
};
/** Chinese, and not a Japanese line written in kanji alone. */
const CHINESE = /[的是哪个们这么吗什没给买过还为对时说荐]/u;
/** Another language of the Arabic script: Persian or Urdu. */
const PERSIAN = /[پچژگکیٹڈےں]/gu;

const count = (text, re) => (text.match(re) ?? []).length;

/** The text without what says nothing about its language. */
function prose(text, names) {
  let out = withoutClosingLinks(withoutAnswerSources(stripEntityMarkup(String(text ?? ''))))
    .replace(/```[\s\S]*?```|`[^`\n]*`/g, ' ')
    .replace(/!?\[[^\]\n]*\]\([^)\s]*\)/g, ' ')
    .replace(/https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)+\b/g, ' ')
    .replace(/"[^"\n]{1,200}"|“[^”\n]{1,200}”|«[^»\n]{1,200}»|„[^“”\n]{1,200}[“”]/g, ' ');
  for (const name of [...names].filter(Boolean).sort((a, b) => b.length - a.length)) {
    // A whole word only: a brand called "On" leaves "Once" alone.
    const whole = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(
      new RegExp(`(?<![\\p{Script=Latin}\\p{N}])${whole}(?![\\p{Script=Latin}\\p{N}])`, 'giu'),
      ' ',
    );
  }
  return out;
}

/** Every Latin-script language's score in the text, best first. */
function latinScores(text) {
  const tokens = text.toLocaleLowerCase('en').match(/[\p{L}\p{M}]+/gu) ?? [];
  const scores = SETS.map(([code, set]) => {
    let score = 0;
    let hits = 0;
    for (const token of tokens) {
      if (!set.has(token)) continue;
      hits += 1;
      score += 1 / WEIGHT.get(token);
    }
    return { code, score, hits };
  }).sort((a, b) => b.score - a.score);
  return { tokens: tokens.length, scores };
}

/** The language written in a script of its own, or null for a Latin text. */
function byScript(text) {
  const kana = count(text, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const han = count(text, /\p{Script=Han}/gu);
  const hangul = count(text, /\p{Script=Hangul}/gu);
  const arabic = count(text, /\p{Script=Arabic}/gu);
  const latin = count(text, /\p{Script=Latin}/gu);
  const all = count(text, /\p{L}/gu);
  const rest = all - kana - han - hangul - arabic - latin;
  // A letter of these says about as much as two or three Latin ones.
  const east = (kana + han + hangul) * 3;
  const south = arabic * 1.2;
  if (east === 0 && south === 0) return { code: null, latin: latin > rest };
  const total = east + south + latin + rest;
  if (east / total >= 0.6) {
    if (hangul > (kana + han) * 2) return { code: 'ko' };
    // Japanese always has kana among its characters; a Chinese text has none.
    if (kana >= (kana + han) * 0.15 && hangul === 0) return { code: 'ja' };
    if (kana <= han * 0.02 && hangul <= han * 0.02) return { code: 'zh-CN' };
    return { code: null, latin: false };
  }
  if (south / total >= 0.6) {
    return { code: count(text, PERSIAN) > arabic * 0.02 ? null : 'ar', latin: false };
  }
  // Mostly Latin with a name or two in another script is still a Latin text.
  return { code: null, latin: (east + south + rest) / total < 0.15 };
}

/**
 * An answer's language: 'en', 'tr', … or null when it isn't clear.
 *
 * @param {string} text
 * @param {string[]} [names] the brand's and its competitors' names, left out
 */
export function answerLanguage(text, names = []) {
  const body = prose(text, names);
  if (wordCount(body) < MIN_ANSWER_WORDS) return null;
  const script = byScript(body);
  if (script.code || !script.latin) return script.code;
  const { tokens, scores } = latinScores(body);
  const [best, next] = scores;
  // A list of products has few common words, a sentence one in four or so.
  if (best.hits < 6 || best.hits / tokens < 0.12) return null;
  // Close languages share words, so near ones and mixed texts are left alone.
  if (best.score < next.score * 1.6) return null;
  // Part of the answer in another language: words only that one has.
  if (scores.slice(1).some((s) => foreignWords(body, s.code, best.code) >= best.hits * 0.4)) {
    return null;
  }
  return OTHERS.has(best.code) ? null : best.code;
}

/** How many words of `code` the text has that `but` doesn't share. */
function foreignWords(text, code, but) {
  const own = new Set(COMMON[but]);
  const set = new Set(COMMON[code]);
  return (text.toLocaleLowerCase('en').match(/[\p{L}\p{M}]+/gu) ?? []).filter(
    (w) => set.has(w) && !own.has(w),
  ).length;
}

/** A prompt's language: a line is enough, when a letter or a common word tells it. */
export function promptLanguage(text, names = []) {
  const body = prose(text, names);
  const script = byScript(body);
  if (script.code) return count(body, /\p{L}/gu) >= 4 ? script.code : null;
  if (!script.latin) return null;
  const { scores } = latinScores(body);
  const letters = Object.keys(LETTERS).filter((code) => LETTERS[code].test(body));
  if (letters.length > 1) return null;
  const [best, next] = scores;
  if (letters.length === 1) {
    // The letter decides, unless the words clearly say another language.
    const [code] = letters;
    const own = scores.find((s) => s.code === code);
    if (best.code !== code && best.score > own.score + 1) return null;
    return OTHERS.has(code) ? null : code;
  }
  if (best.score < 0.75 || best.score < next.score * 1.6) return null;
  return OTHERS.has(best.code) ? null : best.code;
}

/**
 * Whether an answer's language is surely not its prompt's: not when the prompt
 * could be read as the answer's too. A line has few words to go by, and "por"
 * or "son" are at home in several languages.
 */
function differs(answer, prompt, names) {
  const asked = promptLanguage(prompt, names);
  if (!asked || asked === answer) return false;
  const body = prose(prompt, names);
  if (asked === 'zh-CN' && answer === 'ja') return CHINESE.test(body);
  if (!COMMON[asked] || !COMMON[answer]) return true;
  if (LETTERS[answer]?.test(body)) return false;
  const { scores } = latinScores(body);
  const scoreOf = (code) => scores.find((s) => s.code === code).score;
  return Boolean(LETTERS[asked]?.test(body)) || scoreOf(asked) >= scoreOf(answer) * 3;
}

/** The names left out of an answer before its language is read. */
export const trackedNames = (brandInfo, competitors) => [
  ...(brandInfo ? ownBrandNames(brandInfo) : []),
  ...(competitors ?? []).flatMap((c) => [c.name, ...(c.aliases ?? [])]),
];

/**
 * What an answer's row stores: its language, and whether that is another than
 * its prompt's. False when either isn't clear.
 *
 * @param {{ response: string, prompt: string, names?: string[] }} args
 * @returns {{ answer_language: string | null, language_mismatch: boolean }}
 */
export function languageColumns({ response, prompt, names = [] }) {
  const answer = answerLanguage(response, names);
  return {
    answer_language: answer,
    language_mismatch: answer !== null && differs(answer, prompt, names),
  };
}
