/**
 * Every country (ISO 3166-1 alpha-2) and the currencies prices are written in
 * there (ISO 4217), its own first. Used by the feed's country rules
 * (feed-countries.ts): a code that isn't here isn't a country, and a price
 * in a currency not listed for its country is something to check.
 *
 * A list of its own, not the browser's: Intl.DisplayNames also names "UK" and
 * codes that aren't assigned. Where a second currency is legal tender or
 * shops commonly price in it, it is listed too, so it isn't flagged.
 */
// prettier-ignore
export const COUNTRY_CURRENCIES: Readonly<Record<string, readonly string[]>> = {
  AD: ['EUR'], AE: ['AED'], AF: ['AFN'], AG: ['XCD'], AI: ['XCD'], AL: ['ALL', 'EUR'],
  AM: ['AMD'], AO: ['AOA'], AQ: [], AR: ['ARS', 'USD'], AS: ['USD'], AT: ['EUR'],
  AU: ['AUD'], AW: ['AWG', 'USD'], AX: ['EUR'], AZ: ['AZN'],
  BA: ['BAM', 'EUR'], BB: ['BBD', 'USD'], BD: ['BDT'], BE: ['EUR'], BF: ['XOF'], BG: ['EUR', 'BGN'],
  BH: ['BHD'], BI: ['BIF'], BJ: ['XOF'], BL: ['EUR'], BM: ['BMD', 'USD'], BN: ['BND', 'SGD'],
  BO: ['BOB'], BQ: ['USD'], BR: ['BRL'], BS: ['BSD', 'USD'], BT: ['BTN', 'INR'], BV: ['NOK'],
  BW: ['BWP'], BY: ['BYN'], BZ: ['BZD', 'USD'],
  CA: ['CAD'], CC: ['AUD'], CD: ['CDF', 'USD'], CF: ['XAF'], CG: ['XAF'], CH: ['CHF'],
  CI: ['XOF'], CK: ['NZD'], CL: ['CLP'], CM: ['XAF'], CN: ['CNY'], CO: ['COP'],
  CR: ['CRC', 'USD'], CU: ['CUP', 'USD'], CV: ['CVE'], CW: ['XCG', 'ANG', 'USD'], CX: ['AUD'], CY: ['EUR'],
  CZ: ['CZK'],
  DE: ['EUR'], DJ: ['DJF'], DK: ['DKK'], DM: ['XCD'], DO: ['DOP', 'USD'], DZ: ['DZD'],
  EC: ['USD'], EE: ['EUR'], EG: ['EGP'], EH: ['MAD'], ER: ['ERN'], ES: ['EUR'], ET: ['ETB'],
  FI: ['EUR'], FJ: ['FJD'], FK: ['FKP', 'GBP'], FM: ['USD'], FO: ['DKK'], FR: ['EUR'],
  GA: ['XAF'], GB: ['GBP'], GD: ['XCD'], GE: ['GEL'], GF: ['EUR'], GG: ['GBP'], GH: ['GHS'],
  GI: ['GIP', 'GBP'], GL: ['DKK'], GM: ['GMD'], GN: ['GNF'], GP: ['EUR'], GQ: ['XAF'], GR: ['EUR'],
  GS: ['GBP'], GT: ['GTQ', 'USD'], GU: ['USD'], GW: ['XOF'], GY: ['GYD'],
  HK: ['HKD'], HM: ['AUD'], HN: ['HNL', 'USD'], HR: ['EUR'], HT: ['HTG', 'USD'], HU: ['HUF'],
  ID: ['IDR'], IE: ['EUR'], IL: ['ILS'], IM: ['GBP'], IN: ['INR'], IO: ['USD', 'GBP'], IQ: ['IQD', 'USD'],
  IR: ['IRR'], IS: ['ISK'], IT: ['EUR'],
  JE: ['GBP'], JM: ['JMD', 'USD'], JO: ['JOD'], JP: ['JPY'],
  KE: ['KES'], KG: ['KGS'], KH: ['KHR', 'USD'], KI: ['AUD'], KM: ['KMF'], KN: ['XCD'], KP: ['KPW'],
  KR: ['KRW'], KW: ['KWD'], KY: ['KYD', 'USD'], KZ: ['KZT'],
  LA: ['LAK'], LB: ['LBP', 'USD'], LC: ['XCD'], LI: ['CHF'], LK: ['LKR'], LR: ['LRD', 'USD'],
  LS: ['LSL', 'ZAR'], LT: ['EUR'], LU: ['EUR'], LV: ['EUR'], LY: ['LYD'],
  MA: ['MAD'], MC: ['EUR'], MD: ['MDL'], ME: ['EUR'], MF: ['EUR'], MG: ['MGA'], MH: ['USD'],
  MK: ['MKD', 'EUR'], ML: ['XOF'], MM: ['MMK'], MN: ['MNT'], MO: ['MOP', 'HKD'], MP: ['USD'], MQ: ['EUR'],
  MR: ['MRU'], MS: ['XCD'], MT: ['EUR'], MU: ['MUR'], MV: ['MVR', 'USD'], MW: ['MWK'], MX: ['MXN'],
  MY: ['MYR'], MZ: ['MZN'],
  NA: ['NAD', 'ZAR'], NC: ['XPF'], NE: ['XOF'], NF: ['AUD'], NG: ['NGN'], NI: ['NIO', 'USD'], NL: ['EUR'],
  NO: ['NOK'], NP: ['NPR'], NR: ['AUD'], NU: ['NZD'], NZ: ['NZD'],
  OM: ['OMR'],
  PA: ['PAB', 'USD'], PE: ['PEN', 'USD'], PF: ['XPF'], PG: ['PGK'], PH: ['PHP'], PK: ['PKR'], PL: ['PLN'],
  PM: ['EUR'], PN: ['NZD'], PR: ['USD'], PS: ['ILS', 'JOD', 'USD'], PT: ['EUR'], PW: ['USD'], PY: ['PYG', 'USD'],
  QA: ['QAR'],
  RE: ['EUR'], RO: ['RON'], RS: ['RSD'], RU: ['RUB'], RW: ['RWF'],
  SA: ['SAR'], SB: ['SBD'], SC: ['SCR'], SD: ['SDG'], SE: ['SEK'], SG: ['SGD'], SH: ['SHP', 'GBP'],
  SI: ['EUR'], SJ: ['NOK'], SK: ['EUR'], SL: ['SLE'], SM: ['EUR'], SN: ['XOF'], SO: ['SOS', 'USD'], SR: ['SRD'],
  SS: ['SSP', 'USD'], ST: ['STN'], SV: ['USD'], SX: ['XCG', 'ANG', 'USD'], SY: ['SYP'], SZ: ['SZL', 'ZAR'],
  TC: ['USD'], TD: ['XAF'], TF: ['EUR'], TG: ['XOF'], TH: ['THB'], TJ: ['TJS'], TK: ['NZD'], TL: ['USD'],
  TM: ['TMT'], TN: ['TND'], TO: ['TOP'], TR: ['TRY'], TT: ['TTD'], TV: ['AUD'], TW: ['TWD'], TZ: ['TZS'],
  UA: ['UAH'], UG: ['UGX'], UM: ['USD'], US: ['USD'], UY: ['UYU', 'USD'], UZ: ['UZS'],
  VA: ['EUR'], VC: ['XCD'], VE: ['VES', 'USD'], VG: ['USD'], VI: ['USD'], VN: ['VND'], VU: ['VUV'],
  WF: ['XPF'], WS: ['WST'],
  YE: ['YER'], YT: ['EUR'],
  ZA: ['ZAR'], ZM: ['ZMW'], ZW: ['ZWG', 'USD'],
};
