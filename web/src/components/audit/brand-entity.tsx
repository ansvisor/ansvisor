'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { languageName } from '@/lib/audit/reading-evidence';
import { cn } from '@/lib/utils';

/** The signal this explains (server lib/audit/external-signals.js). */
export const BRAND_ENTITY_SIGNAL = 'brand-entity';

const WIKIDATA = 'https://www.wikidata.org/wiki/';

type FactStatus = 'ok' | 'differs' | 'missing';

/** One fact of the brand's Wikidata item, beside the page's. */
export interface EntityFact {
  key: string;
  wikidata: string | boolean | null;
  page: string | null;
  status: FactStatus;
}

interface Namesake {
  qid: string;
  label: string | null;
  description: string | null;
}

export type BrandEntityEvidence =
  | {
      match: 'domain';
      name: string;
      domain: string;
      qid: string;
      label: string | null;
      facts: EntityFact[];
      wikipedia: Record<string, boolean>;
      comparedWithPage: boolean;
      differs: number;
      missing: number;
    }
  | {
      match: 'name';
      name: string;
      domain: string;
      qid: string;
      label: string | null;
      website: string;
    }
  | { match: 'none'; name: string; domain: string; namesakes: Namesake[] };

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const count = (v: unknown): number => (Number.isInteger(v) ? (v as number) : 0);
const STATUSES: FactStatus[] = ['ok', 'differs', 'missing'];

/**
 * The check's evidence, or null for an audit from before it matched by
 * domain (#3474): that one shows the rubric's words only.
 */
export function brandEntityEvidence(evidence: Record<string, unknown>): BrandEntityEvidence | null {
  const name = text(evidence.name);
  const domain = text(evidence.domain);
  if (!name || !domain) return null;
  if (evidence.match === 'none') {
    const namesakes = Array.isArray(evidence.namesakes)
      ? evidence.namesakes.flatMap((n) => {
          const r = (n ?? {}) as Record<string, unknown>;
          const qid = text(r.qid);
          return qid ? [{ qid, label: text(r.label), description: text(r.description) }] : [];
        })
      : [];
    return { match: 'none', name, domain, namesakes };
  }
  const qid = text(evidence.qid);
  if (!qid) return null;
  const label = text(evidence.label);
  if (evidence.match === 'name') {
    const website = text(evidence.website);
    return website ? { match: 'name', name, domain, qid, label, website } : null;
  }
  if (evidence.match !== 'domain' || !Array.isArray(evidence.facts)) return null;
  const facts = evidence.facts.flatMap((f) => {
    const r = (f ?? {}) as Record<string, unknown>;
    const key = text(r.key);
    const status = STATUSES.find((s) => s === r.status);
    if (!key || !status) return [];
    const wikidata = typeof r.wikidata === 'boolean' ? r.wikidata : text(r.wikidata);
    return [{ key, wikidata, page: text(r.page), status }];
  });
  const wikipedia =
    evidence.wikipedia && typeof evidence.wikipedia === 'object'
      ? Object.fromEntries(
          Object.entries(evidence.wikipedia as Record<string, unknown>).filter(
            (e): e is [string, boolean] => typeof e[1] === 'boolean',
          ),
        )
      : {};
  return {
    match: 'domain',
    name,
    domain,
    qid,
    label,
    facts,
    wikipedia,
    comparedWithPage: evidence.comparedWithPage === true,
    differs: count(evidence.differs),
    missing: count(evidence.missing),
  };
}

const itemName = (qid: string, label: string | null) => (label ? `${qid} “${label}”` : qid);

/** Accounts written with an @, as their sites show them. */
const AT = new Set(['x', 'instagram', 'tiktok']);
const shown = (key: string, value: string) => (AT.has(key) ? `@${value}` : value);

function ItemLink({ qid, children }: { qid: string; children: React.ReactNode }) {
  return (
    <a
      href={`${WIKIDATA}${qid}`}
      target="_blank"
      rel="noreferrer"
      className="text-foreground underline underline-offset-2"
    >
      {children}
    </a>
  );
}

/** A fact's cell value: Wikidata's, and the page's when they differ or Wikidata lacks it. */
function useFactValue() {
  const t = useTranslations('audit.brandEntity.value');
  return (fact: EntityFact): string => {
    const page = fact.page ? shown(fact.key, fact.page) : null;
    if (fact.status === 'missing') {
      return page ? t('missingPageHas', { page }) : t('missing');
    }
    if (fact.key === 'logo') return t('added');
    const ours = typeof fact.wikidata === 'string' ? shown(fact.key, fact.wikidata) : '';
    return fact.status === 'differs' && page ? t('differs', { wikidata: ours, page }) : ours;
  };
}

/** The Wikipedia cell: the articles there are, and the brand language's missing one. */
function wikipediaValue(
  wikipedia: Record<string, boolean>,
  words: { none: string; lacking: (language: string) => string },
) {
  const entries = Object.entries(wikipedia);
  const has = entries.filter(([, v]) => v).map(([code]) => languageName(code));
  const lacks = entries.filter(([, v]) => !v).map(([code]) => words.lacking(languageName(code)));
  return [has.length > 0 ? has.join(', ') : words.none, ...lacks].join(' · ');
}

/**
 * Brand entity in Wikidata, opened in the report (#3474): the item found by
 * the brand's domain and its facts beside the page's, or the namesakes when
 * no item is the brand's.
 */
export function BrandEntityFinding({ evidence }: { evidence: BrandEntityEvidence }) {
  const t = useTranslations('audit');
  const tb = useTranslations('audit.brandEntity');
  const tv = useTranslations('audit.brandEntity.value');
  const factValue = useFactValue();
  const label = <span className="font-medium text-foreground">{t('finding')}: </span>;

  if (evidence.match === 'none') {
    const items = evidence.namesakes
      .map((n) => (n.description ? `${n.qid} (${n.description})` : n.qid))
      .join(', ');
    return (
      <p data-slot="brand-entity">
        {label}
        {tb('none', { domain: evidence.domain })}
        {evidence.namesakes.length > 0 &&
          ` ${tb('namesakes', { count: evidence.namesakes.length, items })}`}
      </p>
    );
  }
  const item = (chunks: React.ReactNode) => <ItemLink qid={evidence.qid}>{chunks}</ItemLink>;
  const name = itemName(evidence.qid, evidence.label);
  if (evidence.match === 'name') {
    return (
      <p data-slot="brand-entity">
        {label}
        {tb.rich('nameOnly', {
          item,
          name,
          website: evidence.website,
          domain: evidence.domain,
        })}
      </p>
    );
  }

  const { differs, missing } = evidence;
  const summary =
    differs > 0 && missing > 0
      ? tb('gaps.both', { differs, missing })
      : differs > 0
        ? tb('gaps.differs', { differs })
        : missing > 0
          ? tb('gaps.missing', { missing })
          : evidence.comparedWithPage
            ? tb('agree')
            : tb('complete');
  return (
    <div data-slot="brand-entity" className="space-y-2">
      <p>
        {label}
        {tb.rich('found', { item, name, domain: evidence.domain })} {summary}
      </p>
      <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {evidence.facts.map((fact) => (
          <li
            key={fact.key}
            data-status={fact.status}
            className={cn(
              'flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs',
              fact.status === 'differs' && 'border-destructive/30 bg-destructive/10',
              fact.status === 'missing' &&
                'border-amber-500/30 bg-amber-500/10 dark:border-amber-400/30 dark:bg-amber-400/10',
            )}
          >
            <span className="truncate text-foreground">{tb(`fact.${fact.key}`)}</span>
            <span
              className={cn(
                'min-w-0 truncate text-end font-medium',
                fact.status === 'ok' && 'text-green-600 dark:text-green-400',
                fact.status === 'differs' && 'text-destructive',
                fact.status === 'missing' && 'text-amber-700 dark:text-amber-400',
              )}
            >
              {factValue(fact)}
            </span>
          </li>
        ))}
        {Object.keys(evidence.wikipedia).length > 0 && (
          <li className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
            <span className="truncate text-foreground">{tb('fact.wikipedia')}</span>
            <span className="min-w-0 truncate text-end font-medium text-foreground">
              {wikipediaValue(evidence.wikipedia, {
                none: tv('noArticles'),
                lacking: (language) => tv('noArticle', { language }),
              })}
            </span>
          </li>
        )}
      </ul>
      <p className="text-xs">{evidence.comparedWithPage ? tb('note') : tb('noteNoPage')}</p>
    </div>
  );
}

function Links({ links }: { links: { href: string; label: string }[] }) {
  return (
    <p className="text-xs">
      {links.map((link, i) => (
        <span key={link.href}>
          {i > 0 && ' · '}
          <a
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="text-foreground underline underline-offset-2"
          >
            {link.label}
          </a>
        </span>
      ))}
    </p>
  );
}

/**
 * What to do on Wikidata, by case, with Wikidata's own guidelines: create an
 * item, give the namesake the brand's website, or correct and complete the
 * brand's item. Ansvisor never edits Wikidata.
 */
export function BrandEntityFix({ evidence }: { evidence: BrandEntityEvidence }) {
  const t = useTranslations('audit');
  const tb = useTranslations('audit.brandEntity');
  const format = useFormatter();
  const conflict = {
    href: `${WIKIDATA}Wikidata:Conflict_of_interest`,
    label: tb('link.conflict'),
  };
  const editLinks = (qid: string) => [
    { href: `${WIKIDATA}${qid}`, label: tb('link.open', { qid }) },
    { href: `${WIKIDATA}Help:Sources`, label: tb('link.sources') },
    conflict,
  ];

  let fix: string;
  let links: { href: string; label: string }[];
  if (evidence.match === 'none') {
    fix = tb('fix.create', { brand: evidence.name, domain: evidence.domain });
    links = [
      { href: `${WIKIDATA}Wikidata:Notability`, label: tb('link.notability') },
      { href: `${WIKIDATA}Help:Items`, label: tb('link.createItem') },
      conflict,
    ];
  } else if (evidence.match === 'name') {
    fix = tb('fix.nameOnly', { qid: evidence.qid, domain: evidence.domain, brand: evidence.name });
    links = editLinks(evidence.qid);
  } else {
    const differ = evidence.facts.filter((f) => f.status === 'differs');
    const lacking = evidence.facts.filter((f) => f.status === 'missing');
    if (differ.length === 0 && lacking.length === 0) return null;
    const sentences: string[] = [];
    if (differ.length > 0) {
      const facts = differ.map((f) =>
        tb('fix.checkFact', {
          fact: tb(`inSentence.${f.key}`),
          wikidata: typeof f.wikidata === 'string' ? shown(f.key, f.wikidata) : '',
          page: f.page ? shown(f.key, f.page) : '',
        }),
      );
      sentences.push(tb('fix.check', { facts: format.list(facts, { type: 'conjunction' }) }));
    }
    if (lacking.length > 0) {
      const facts = lacking.map((f) => tb(`inSentence.${f.key}`));
      sentences.push(tb('fix.add', { facts: format.list(facts, { type: 'conjunction' }) }));
    }
    sentences.push(tb('fix.sources'));
    fix = sentences.join(' ');
    links = editLinks(evidence.qid);
  }
  return (
    <div data-slot="brand-entity-fix" className="space-y-1">
      <p>
        <span className="font-medium text-foreground">{t('fix')}: </span>
        {fix}
      </p>
      <Links links={links} />
    </div>
  );
}
