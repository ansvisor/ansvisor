/**
 * Concrete tasks' words by locale (tasks/language.js has the list). English
 * is complete; a locale missing a key falls back to it (concrete.js).
 */

import ar from './ar.js';
import de from './de.js';
import en from './en.js';
import es from './es.js';
import fr from './fr.js';
import it from './it.js';
import ja from './ja.js';
import ko from './ko.js';
import nl from './nl.js';
import pl from './pl.js';
import ptBR from './pt-BR.js';
import tr from './tr.js';
import zhCN from './zh-CN.js';

export const COPY = Object.freeze({
  en,
  tr,
  de,
  fr,
  es,
  it,
  nl,
  pl,
  'pt-BR': ptBR,
  ja,
  ko,
  'zh-CN': zhCN,
  ar,
});
