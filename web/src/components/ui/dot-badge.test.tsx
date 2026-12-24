import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DotBadge } from './dot-badge';
import { IMPACT_DOT, STATUS_DOT } from '@/components/content/opportunity-badges';

describe('DotBadge', () => {
  it('is an outline pill whose dot carries the meaning, with no fill colour', () => {
    const html = renderToStaticMarkup(<DotBadge tone="gold">New</DotBadge>);
    expect(html).toContain('data-tone="gold"');
    expect(html).toContain('bg-transparent');
    expect(html).toContain('bg-gold');
    expect(html).toContain('>New</span>');
  });

  it('marks a new content opportunity in gold and keeps red for High impact only', () => {
    expect(STATUS_DOT.new).toBe('gold');
    expect(Object.values(STATUS_DOT)).not.toContain('red');
    expect(IMPACT_DOT.high).toBe('red');
  });
});
