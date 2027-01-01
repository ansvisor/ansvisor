import type { useTranslations } from 'next-intl';
import type { Sheet } from 'write-excel-file/browser';
import type { AnswerPath, SearchPlace, SourceKind } from './answer-path';
import { SOURCE_NAMES, type QuestionSource, type Standing } from './next-questions';
import { shortUrl } from './results';

/** The way into the answers as a table, in the screen's words. */

export type PathText = ReturnType<typeof useTranslations<'simulation.answerPath'>>;

/** How the brand stands in a tracked question's answers. */
export const standingText = (t: PathText, { answers, present, fresh }: Standing) => {
  if (fresh === 'waiting') return t('questions.waitingChip');
  if (!answers) return t('questions.tracked');
  return present ? t('questions.present', { present, total: answers }) : t('questions.absent');
};

/** Where a question was read. */
export const sourcesText = (sources: QuestionSource[]) =>
  sources.map((source) => SOURCE_NAMES[source]).join(' + ');

export const placeText = (t: PathText, place: SearchPlace) => t(`searches.place.${place}`);

export function pathWorkbook(
  path: AnswerPath,
  t: PathText,
  kindText: (kind: SourceKind) => string,
  { rightToLeft = false } = {},
): { sheets: Sheet<Blob>[]; rows: number } {
  const rival = (name: string | null) => (name ? t('rival', { name }) : null);
  const lines: (string | null)[][] = [
    ...path.questions.map(({ text, sources, tracked }) => [
      t('file.types.question'),
      text,
      tracked ? standingText(t, tracked) : t('file.untracked'),
      [sourcesText(sources), rival(tracked?.rival ?? null)].filter(Boolean).join(' · '),
    ]),
    ...path.searches.map(({ query, place, answers, url }) => [
      t('file.types.search'),
      query,
      placeText(t, place),
      [t('searches.count', { count: answers }), ...(url ? [shortUrl(url)] : [])].join(' · '),
    ]),
    ...(path.page
      ? [
          [
            t('file.types.page'),
            shortUrl(path.page.url),
            path.page.says?.missing.length
              ? `${t('contents.missing')}: ${path.page.says.missing.join(', ')}`
              : null,
            path.page.title,
          ],
        ]
      : []),
    ...path.links.map(({ reader, url, title }) => [
      t('file.types.link'),
      shortUrl(url),
      t(`article.reader.${reader}`),
      title,
    ]),
    ...path.sources.map(({ site, kind, answers, named, rival: name }) => [
      t('file.types.source'),
      site,
      named ? t('sources.named', { count: named, total: answers }) : t('sources.unnamed'),
      [kindText(kind), t('sources.count', { count: answers }), rival(name)]
        .filter(Boolean)
        .join(' · '),
    ]),
  ];
  const columns = [
    [t('file.columns.prompt'), 48],
    [t('file.columns.type'), 24],
    [t('file.columns.text'), 56],
    [t('file.columns.standing'), 28],
    [t('file.columns.detail'), 48],
  ] as const;
  return {
    rows: lines.length,
    sheets: [
      {
        sheet: t('file.sheet'),
        stickyRowsCount: 1,
        rightToLeft,
        columns: columns.map(([, width]) => ({ width })),
        data: [
          columns.map(([value]) => ({ value, fontWeight: 'bold' as const })),
          ...lines.map((line) => [path.prompt.text, ...line]),
        ],
      },
    ] as Sheet<Blob>[],
  };
}
