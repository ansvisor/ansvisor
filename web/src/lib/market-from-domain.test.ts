import { describe, expect, it } from 'vitest';

import { LANGUAGES, REGIONS } from '@/config/prompt-options';
import {
  DEFAULT_MARKET,
  languageForRegion,
  mainLanguageOf,
  marketFromDomain,
  marketFromLanguage,
  regionFromDomain,
} from './market-from-domain';

describe('the target market a website names', () => {
  it("is its country ending's region and that region's language", () => {
    expect(marketFromDomain('www.lacoste.com.tr')).toEqual({ region: 'TR', language: 'tr' });
    expect(marketFromDomain('example.de')).toEqual({ region: 'DE', language: 'de' });
    expect(marketFromDomain('example.fr')).toEqual({ region: 'FR', language: 'fr' });
    expect(marketFromDomain('shop.example.co.uk')).toEqual({ region: 'GB', language: 'en' });
    expect(marketFromDomain('example.com.br')).toEqual({ region: 'BR', language: 'pt' });
    expect(marketFromDomain('example.co.jp')).toEqual({ region: 'JP', language: 'ja' });
    expect(marketFromDomain('example.com.mx')).toEqual({ region: 'MX', language: 'es' });
  });

  it('reads the host of whatever was typed', () => {
    expect(regionFromDomain('https://www.lacoste.com.tr/tr/erkek')).toBe('TR');
    expect(regionFromDomain('  WWW.Example.DE  ')).toBe('DE');
    expect(regionFromDomain('example.nl:8080/path')).toBe('NL');
    expect(regionFromDomain('example.se.')).toBe('SE');
    expect(regionFromDomain('example.it?ref=1')).toBe('IT');
  });

  it('is nothing for a generic ending, or a region the step does not offer', () => {
    expect(marketFromDomain('example.com')).toBeNull();
    expect(marketFromDomain('example.io')).toBeNull();
    expect(marketFromDomain('example.ai')).toBeNull();
    expect(marketFromDomain('example.at')).toBeNull();
    expect(marketFromDomain('localhost')).toBeNull();
    expect(marketFromDomain('')).toBeNull();
  });

  it('starts on the United States and English otherwise', () => {
    expect(DEFAULT_MARKET).toEqual({ region: 'US', language: 'en' });
  });

  it('has a language the step offers for every region it offers', () => {
    const languages = LANGUAGES.map((l) => l.code as string);
    for (const { code } of REGIONS) {
      expect(languages).toContain(languageForRegion(code));
    }
  });

  it('knows the main language of the countries the step only lists', () => {
    expect(['BR', 'IN', 'PT', 'PL', 'AR', 'AT', 'VN'].map(mainLanguageOf)).toEqual([
      'pt',
      'en',
      'pt',
      'pl',
      'es',
      'de',
      'vi',
    ]);
    expect(mainLanguageOf('nowhere')).toBe('en');
  });

  it("reads a site's own language as the country it is most spoken in, and plain English as nothing", () => {
    expect(marketFromLanguage('tr')).toEqual({ region: 'TR', language: 'tr' });
    expect(marketFromLanguage('tr-TR')).toEqual({ region: 'TR', language: 'tr' });
    expect(marketFromLanguage('pt-BR')).toEqual({ region: 'BR', language: 'pt' });
    expect(marketFromLanguage('de-AT')).toEqual({ region: 'AT', language: 'de' });
    expect(marketFromLanguage('en-GB')).toEqual({ region: 'GB', language: 'en' });
    for (const tag of ['en', 'en-US', 'x', '{{lang}}', null]) {
      expect(marketFromLanguage(tag)).toBeNull();
    }
  });
});
