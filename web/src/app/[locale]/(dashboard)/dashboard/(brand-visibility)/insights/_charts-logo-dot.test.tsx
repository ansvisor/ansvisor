import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (k: string) => k }));

const { LogoDot } = await import('./_charts');

const dot = (own: boolean) =>
  renderToStaticMarkup(
    <svg>
      <LogoDot
        cx={10}
        cy={10}
        index={3}
        lastIndex={3}
        color="var(--muted-foreground)"
        logoUrl="https://example.com/logo.png"
        entityKey={own ? 'you' : 'rival'}
        own={own}
      />
    </svg>,
  );

describe('the trend line’s end logo', () => {
  it('rings your logo in gold, with a pulse that rests when motion is reduced', () => {
    const html = dot(true);
    expect(html).toContain('data-own-end="true"');
    expect(html).toContain('stroke="var(--gold)"');
    expect(html).toContain('motion-safe:animate-ping');
  });

  it('keeps a competitor’s logo in its grey ring, with no pulse', () => {
    const html = dot(false);
    expect(html).not.toContain('var(--gold)');
    expect(html).not.toContain('animate-ping');
  });
});
