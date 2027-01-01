import type { useTranslations } from 'next-intl';
import type { Sheet } from 'write-excel-file/browser';
import { platformLabel } from '@/config/platform-labels';
import { sourcesText } from './answer-path-file';
import { stateOf, type Journey, type JourneyQuestion } from './journey';
import { orderPlatforms } from './setup';

export type JourneyText = ReturnType<typeof useTranslations<'simulation.journey'>>;

/** Where the brand stands on a question, in one or two words and a count. */
export function stateText(t: JourneyText, question: JourneyQuestion): string {
  const state = stateOf(question);
  return state === 'strong' || state === 'few'
    ? t(`state.${state}`, {
        present: question.standing!.present,
        total: question.standing!.answers,
      })
    : t(`state.${state}`);
}

/** The journey map as a table, in the screen's words: a row for each question. */
export function journeyWorkbook(
  { prompt, questions }: Pick<Journey, 'prompt' | 'questions'>,
  t: JourneyText,
  { rightToLeft = false } = {},
): { sheets: Sheet<Blob>[]; rows: number } {
  const platforms = orderPlatforms([
    ...new Set(questions.flatMap((q) => q.platforms.map((p) => p.id))),
  ]);
  const columns: [string, number, (q: JourneyQuestion) => string | number | null][] = [
    [t('file.prompt'), 48, () => prompt.text],
    [t('file.step'), 20, (q) => t(`steps.${q.step}`)],
    [t('file.question'), 56, (q) => q.text],
    [t('file.source'), 22, (q) => sourcesText(q.sources)],
    [t('file.state'), 24, (q) => stateText(t, q)],
    ...platforms.map((id): (typeof columns)[number] => [
      platformLabel(id),
      18,
      (q) => {
        const on = q.platforms.find((p) => p.id === id);
        return on ? t('of', { count: on.present, total: on.answers }) : null;
      },
    ]),
    [t('file.rival'), 28, (q) => q.standing?.rival ?? null],
    [
      t('file.rivalAnswers'),
      24,
      (q) =>
        q.standing?.rival ? t('of', { count: q.rivalAnswers, total: q.standing.answers }) : null,
    ],
    [t('file.site'), 32, (q) => q.site],
    [t('file.agents'), 24, (q) => q.result && Math.round(q.result.share)],
    [t('file.agentsRival'), 32, (q) => (q.result?.rival ? Math.round(q.result.rival.share) : null)],
  ];
  return {
    rows: questions.length,
    sheets: [
      {
        sheet: t('file.sheet'),
        stickyRowsCount: 1,
        rightToLeft,
        columns: columns.map(([, width]) => ({ width })),
        data: [
          columns.map(([value]) => ({ value, fontWeight: 'bold' as const })),
          ...questions.map((q) => columns.map(([, , cell]) => cell(q))),
        ],
      },
    ] as Sheet<Blob>[],
  };
}
