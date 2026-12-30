'use client';

import { useTranslations } from 'next-intl';
import { ANSWER_FORMS, type AnswerForm } from '@/lib/answer-forms';
import { OTHER_LANGUAGE, type LanguageChoice } from '@/lib/answer-language';
import { ANSWER_PLACES, type AnswerPlace } from '@/lib/answer-place';
import { AnswerFilter } from './answer-filter';

/** How an answer names you, as the answers lists filter it; empty for any. */
export interface NamingChoice {
  place: AnswerPlace | '';
  form: AnswerForm | '';
  language: LanguageChoice;
}

/** The answers lists' "In the answer" filter, the same on both. */
export function NamingFilter({
  value,
  onChange,
}: {
  value: NamingChoice;
  onChange: (next: Partial<NamingChoice>) => void;
}) {
  const t = useTranslations('mentions.inAnswer');
  return (
    <AnswerFilter
      groups={[
        {
          key: 'place',
          label: t('placeLabel'),
          value: value.place,
          options: ANSWER_PLACES.map((p) => ({ value: p, label: t(`place.${p}`) })),
          onChange: (v) => onChange({ place: v as NamingChoice['place'] }),
        },
        {
          key: 'form',
          label: t('formLabel'),
          value: value.form,
          options: ANSWER_FORMS.map((f) => ({ value: f, label: t(`form.${f}`) })),
          onChange: (v) => onChange({ form: v as NamingChoice['form'] }),
        },
        {
          key: 'language',
          label: t('languageLabel'),
          value: value.language,
          options: [{ value: OTHER_LANGUAGE, label: t('otherLanguage') }],
          onChange: (v) => onChange({ language: v as NamingChoice['language'] }),
        },
      ]}
    />
  );
}
