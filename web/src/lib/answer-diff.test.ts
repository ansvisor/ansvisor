import { describe, expect, it } from 'vitest';
import {
  answerPlainLines,
  brandChanges,
  diffAnswerText,
  diffWords,
  foldUnchanged,
  sourceChanges,
  sourceKey,
  wordCounts,
  type ComparableAnswer,
  type DiffBlock,
} from './answer-diff';

/**
 * The words a side of the diff reads: `after` keeps equal + added, `before`
 * equal + removed (spacing aside: equal words carry the new answer's spaces).
 */
function side(blocks: DiffBlock[], which: 'before' | 'after'): string[] {
  const drop = which === 'after' ? 'removed' : 'added';
  return blocks.map((b) =>
    (b.kind === 'equal'
      ? b.text
      : b.segments
          .filter((s) => s.type !== drop)
          .map((s) => s.text)
          .join('')
    )
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

describe('diffAnswerText', () => {
  it('finds nothing in identical answers', () => {
    const text = 'Northwind is a good pick.\n\nContoso is cheaper.';
    const blocks = diffAnswerText(text, text);
    expect(blocks.every((b) => b.kind === 'equal')).toBe(true);
    expect(wordCounts(blocks)).toEqual({ added: 0, removed: 0 });
  });

  it('treats only whitespace changes as the same text', () => {
    const blocks = diffAnswerText('Northwind  is good.\n', 'Northwind is good.');
    expect(wordCounts(blocks)).toEqual({ added: 0, removed: 0 });
  });

  it('marks everything as added when the previous answer was empty', () => {
    const blocks = diffAnswerText('', 'A brand new answer.');
    expect(blocks).toEqual([
      { kind: 'changed', segments: [{ type: 'added', text: 'A brand new answer.' }] },
    ]);
    expect(wordCounts(blocks)).toEqual({ added: 4, removed: 0 });
  });

  it('marks all of an answer that shares no words as replaced', () => {
    const blocks = diffAnswerText('Old words here.', 'Fresh text now.');
    expect(wordCounts(blocks)).toEqual({ added: 3, removed: 3 });
    expect(side(blocks, 'before')).toEqual(['Old words here.']);
    expect(side(blocks, 'after')).toEqual(['Fresh text now.']);
  });

  it('shows reordered sentences as moved text, and both sides still read back whole', () => {
    const before = 'Northwind is fast. Contoso is cheap.';
    const after = 'Contoso is cheap. Northwind is fast.';
    const blocks = diffAnswerText(before, after);
    expect(side(blocks, 'before')).toEqual([before]);
    expect(side(blocks, 'after')).toEqual([after]);
    const counts = wordCounts(blocks);
    expect(counts.added).toBe(3);
    expect(counts.removed).toBe(3);
  });

  it('keeps reordered paragraphs whole and marks the moved one', () => {
    const blocks = diffAnswerText('First.\n\nSecond.\n\nThird.', 'Second.\n\nThird.\n\nFirst.');
    expect(blocks).toEqual([
      { kind: 'changed', segments: [{ type: 'removed', text: 'First.' }] },
      { kind: 'equal', text: 'Second.' },
      { kind: 'equal', text: 'Third.' },
      { kind: 'changed', segments: [{ type: 'added', text: 'First.' }] },
    ]);
  });

  it('compares Markdown lists item by item, without the Markdown marks', () => {
    const before =
      '## Picks\n\n1. **Northwind** – simple boards\n2. **Fabrikam** – for agencies\n- [Guide](https://x.io)';
    const after =
      '## Picks\n\n1. **Northwind** – simple boards and a free plan\n2. **Tailspin** – for agencies\n- [Guide](https://x.io)';
    const blocks = diffAnswerText(before, after);
    expect(blocks[0]).toEqual({ kind: 'equal', text: 'Picks' });
    expect(blocks[1]).toEqual({
      kind: 'changed',
      segments: [
        { type: 'equal', text: '1. Northwind – simple boards ' },
        { type: 'added', text: 'and a free plan' },
      ],
    });
    expect(blocks[2]).toEqual({
      kind: 'changed',
      segments: [
        { type: 'equal', text: '2. ' },
        { type: 'removed', text: 'Fabrikam ' },
        { type: 'added', text: 'Tailspin ' },
        { type: 'equal', text: '– for agencies' },
      ],
    });
    expect(blocks[3]).toEqual({ kind: 'equal', text: '• Guide' });
  });
});

describe('diffWords', () => {
  it('keeps punctuation apart, so a word before a full stop still matches', () => {
    expect(
      diffWords('built-in time tracking and a steep price.', 'built-in time tracking.'),
    ).toEqual([
      { type: 'equal', text: 'built-in time tracking' },
      { type: 'removed', text: ' and a steep price' },
      { type: 'equal', text: '.' },
    ]);
  });

  it('splits words in any script', () => {
    expect(diffWords('Northwind çok iyi.', 'Northwind daha iyi.')).toEqual([
      { type: 'equal', text: 'Northwind ' },
      { type: 'removed', text: 'çok ' },
      { type: 'added', text: 'daha ' },
      { type: 'equal', text: 'iyi.' },
    ]);
  });

  it('keeps the spaces of the side each piece comes from', () => {
    expect(diffWords('a b c', 'a x c')).toEqual([
      { type: 'equal', text: 'a ' },
      { type: 'removed', text: 'b ' },
      { type: 'added', text: 'x ' },
      { type: 'equal', text: 'c' },
    ]);
  });

  it('replaces a very long changed stretch whole instead of comparing every word', () => {
    const before = Array.from({ length: 800 }, (_, i) => `a${i}`).join(' ');
    const after = Array.from({ length: 800 }, (_, i) => `b${i}`).join(' ');
    const segments = diffWords(before, after);
    expect(segments.map((s) => s.type)).toEqual(['removed', 'added']);
  });
});

describe('answerPlainLines', () => {
  it('drops headings, emphasis, links and rules, and keeps bullets as •', () => {
    expect(
      answerPlainLines('# Title\n\n**Bold** and `code`\n\n---\n* item\n> quote\n![alt](x.png)'),
    ).toEqual(['Title', 'Bold and code', '• item', 'quote', 'alt']);
  });
});

describe('foldUnchanged', () => {
  const eq = (text: string): DiffBlock => ({ kind: 'equal', text });
  const ch: DiffBlock = { kind: 'changed', segments: [{ type: 'added', text: 'new' }] };

  it('folds a long unchanged run, keeping one paragraph beside each change', () => {
    const items = foldUnchanged([ch, eq('1'), eq('2'), eq('3'), eq('4'), ch]);
    expect(items).toEqual([ch, eq('1'), { kind: 'fold', blocks: ['2', '3'] }, eq('4'), ch]);
  });

  it('folds a run at the start and the end up to the paragraph beside the change', () => {
    expect(foldUnchanged([eq('1'), eq('2'), eq('3'), ch, eq('4'), eq('5'), eq('6')])).toEqual([
      { kind: 'fold', blocks: ['1', '2'] },
      eq('3'),
      ch,
      eq('4'),
      { kind: 'fold', blocks: ['5', '6'] },
    ]);
  });

  it('never folds a single paragraph', () => {
    expect(foldUnchanged([ch, eq('1'), eq('2'), eq('3'), ch])).toEqual([
      ch,
      eq('1'),
      eq('2'),
      eq('3'),
      ch,
    ]);
  });
});

function answer(over: Partial<ComparableAnswer>): ComparableAnswer {
  return {
    response: '',
    citations: [],
    mentionCount: 0,
    sentiment: 'neutral',
    visibilityScore: 0,
    competitorMentions: [],
    ...over,
  };
}

const competitor = (id: string, name: string, mentions: number, position: number | null) => ({
  competitor_id: id,
  name,
  domain: `${name.toLowerCase()}.com`,
  mention_count: mentions,
  citation_count: 0,
  visibility_score: 0,
  mention_position: position,
});

describe('brandChanges', () => {
  it('lists brands that entered, then left, then moved; your brand first', () => {
    const before = answer({
      mentionCount: 2,
      mentionPosition: 3,
      competitorMentions: [
        competitor('c1', 'Contoso', 1, 1),
        competitor('c2', 'Fabrikam', 1, 2),
        competitor('c3', 'Tailspin', 0, null),
      ],
    });
    const after = answer({
      mentionCount: 1,
      mentionPosition: 1,
      competitorMentions: [
        competitor('c1', 'Contoso', 2, 2),
        competitor('c2', 'Fabrikam', 0, null),
        competitor('c3', 'Tailspin', 1, 3),
      ],
    });
    expect(brandChanges(before, after, 'Northwind')).toEqual([
      { name: 'Tailspin', own: false, change: 'entered', before: null, after: 3 },
      { name: 'Fabrikam', own: false, change: 'left', before: 2, after: null },
      { name: 'Northwind', own: true, change: 'stayed', before: 3, after: 1 },
      { name: 'Contoso', own: false, change: 'stayed', before: 1, after: 2 },
    ]);
  });

  it('works for answers stored before positions were kept', () => {
    const changes = brandChanges(answer({}), answer({ mentionCount: 1 }), 'Northwind');
    expect(changes).toEqual([
      { name: 'Northwind', own: true, change: 'entered', before: null, after: null },
    ]);
  });

  it('is empty when neither answer names a tracked brand', () => {
    expect(brandChanges(answer({}), answer({}), 'Northwind')).toEqual([]);
  });
});

describe('sourceChanges', () => {
  const cite = (url: string, title = '') => ({ url, title, startIndex: 0, endIndex: 0 });

  it('matches the same page across www, a trailing slash and tracking tags', () => {
    expect(sourceKey('https://www.Example.com/a/?utm_source=chatgpt.com')).toBe('example.com/a');
    expect(sourceKey('https://example.com/a?page=2&utm_medium=x')).toBe('example.com/a?page=2');
  });

  it('lists added, removed and unchanged sources once each', () => {
    const changes = sourceChanges(
      [cite('https://a.com/x'), cite('https://b.com/'), cite('https://b.com')],
      [cite('https://www.a.com/x/?utm_source=chatgpt.com'), cite('https://c.com/new')],
    );
    expect(changes.added.map((s) => s.key)).toEqual(['c.com/new']);
    expect(changes.removed.map((s) => s.key)).toEqual(['b.com']);
    expect(changes.unchanged.map((s) => s.key)).toEqual(['a.com/x']);
  });

  it('skips a citation without an address', () => {
    const changes = sourceChanges([], [cite(''), cite('not a url')]);
    expect(changes.added.map((s) => s.key)).toEqual(['not a url']);
  });
});
