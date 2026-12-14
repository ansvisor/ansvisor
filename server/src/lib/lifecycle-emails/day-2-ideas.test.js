import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ suggestions: [] }));
vi.mock('./reads.js', () => ({ newSuggestions: async () => db.suggestions }));

const { DAY_2_IDEAS, MIN_READY, renderDay2Ideas, topIdeas } = await import('./day-2-ideas.js');

const row = (text, est_volume, topic_name = 'Pricing') => ({
  suggested_text: text,
  est_volume,
  topic_name,
});

beforeEach(() => {
  db.suggestions = [];
});

describe('the day-2 prompt ideas e-mail', () => {
  it('shows the five with the highest estimated volume, highest first', () => {
    const rows = [
      row('a', 10),
      row('b', 2400),
      row('c', null),
      row('d', 880),
      row('e', 1300),
      row('f', 720),
      row('g', 1900),
    ];
    expect(topIdeas(rows).map((r) => r.suggested_text)).toEqual(['b', 'g', 'e', 'd', 'f']);
    // One without an estimate comes after those with one.
    expect(topIdeas([row('x', null), row('y', 0)], 2).map((r) => r.suggested_text)).toEqual([
      'y',
      'x',
    ]);
  });

  it('waits until the brand has a list, then gives its count and top five', async () => {
    const brand = { id: 'b1', name: 'Example Bakery' };
    db.suggestions = Array.from({ length: MIN_READY - 1 }, (_, i) => row(`q${i}`, i));
    expect(await DAY_2_IDEAS.prepare({ brand })).toBeNull();
    db.suggestions = Array.from({ length: 100 }, (_, i) => row(`q${i}`, i));
    const data = await DAY_2_IDEAS.prepare({ brand });
    expect(data.count).toBe(100);
    expect(data.brand).toBe('Example Bakery');
    expect(data.top.map((r) => r.est_volume)).toEqual([99, 98, 97, 96, 95]);
  });

  it('renders the mockup’s copy with the brand’s own ideas', () => {
    const top = [row('Best bread flour for beginners', 2400, 'Best-of')];
    const { subject, html } = renderDay2Ideas({ brand: 'Example Bakery', count: 100, top });
    expect(subject).toBe('Your 100 AI prompt ideas are ready');
    expect(html).toContain('Questions your buyers ask AI. Is Example Bakery in the answer?');
    expect(html).toContain('Best bread flour for beginners');
    expect(html).toContain('Top 1 of 100 · highest demand first');
    // The estimate only picks and orders the ideas: no AI searches are shown.
    expect(html).not.toContain('2.4K');
    expect(html).not.toContain('2,400');
    expect(html).not.toContain('/mo');
    expect(html).not.toMatch(/AI searches/i);
    expect(html).toContain('+ 99 more waiting in your list');
    expect(html).toContain('See all 100 ideas →');
    expect(html).toContain('/dashboard/prompts/suggestions"');
    expect(html).toContain('Refresh the list any time to find new growth opportunities.');
    expect(html).toContain('/email/logo-gold.png');
    expect(html).toContain('/dashboard/settings?tab=notifications');
    expect(html).toContain('Unsubscribe');
    expect(html).toContain('#B8862F');
  });

  it('escapes the brand’s and the ideas’ texts', () => {
    const { html } = renderDay2Ideas({
      brand: '<b>Bakery</b>',
      count: 20,
      top: [row('<script>alert(1)</script> & more', 5, '"quoted"')],
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Bakery</b>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; more');
    expect(html).toContain('&lt;b&gt;Bakery&lt;/b&gt;');
    expect(html).toContain('&quot;quoted&quot;');
  });
});
