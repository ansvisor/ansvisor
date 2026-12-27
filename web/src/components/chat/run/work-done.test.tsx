import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../../messages/en.json';
import { WorkDone } from './work-done';

const html = (count: number) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages}>
      <WorkDone count={count}>
        <article>A draft</article>
      </WorkDone>
    </NextIntlClientProvider>,
  );

describe('what a run did', () => {
  it('is one card with its count over the rows', () => {
    expect(html(2)).toContain('What I did');
    expect(html(2)).toContain('2 things');
    expect(html(1)).toContain('1 thing<');
    expect(html(1)).toContain('A draft');
  });

  it('is nothing when the run did nothing', () => {
    expect(html(0)).toBe('');
  });
});
