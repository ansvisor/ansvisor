import { describe, expect, it, vi } from 'vitest';

const { FAQ_MINIMUM, enoughFaq, faqExtendPrompt, faqMinimum, faqShort, mergeFaq } =
  await import('./content-faq.js');

const qa = (n) =>
  Array.from({ length: n }, (_, i) => ({ question: `Question ${i}?`, answer: `Answer ${i}.` }));
const page = (n, faqHeading = 'FAQ') => ({
  title: 'T',
  intro: ['i'],
  sections: [{ heading: 'S', paragraphs: ['p'], bullets: [], numbered: false, table: null }],
  faqHeading,
  faq: qa(n),
});

describe('FAQ count', () => {
  it('asks to extend a FAQ below 6, once, and keeps the old questions', async () => {
    const ask = vi.fn(async () => ({
      faqHeading: 'Questions',
      faq: [...qa(3), ...qa(10).slice(7)],
    }));
    const out = await enoughFaq({ page: page(3), ask, questions: ['How?'], products: ['Shirt'] });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toContain('How?');
    expect(ask.mock.calls[0][0]).toContain('Shirt');
    expect(out.faq.length).toBe(6);
    expect(out.faq.slice(0, 3)).toEqual(qa(3));
    expect(out.faqHeading).toBe('FAQ');
  });

  it('asks at 5 questions now, not at 6 or more', async () => {
    const ask = vi.fn(async () => ({ faqHeading: '', faq: qa(8) }));
    expect((await enoughFaq({ page: page(5), ask })).faq.length).toBe(8);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('does not ask when there are 6 or more', async () => {
    const ask = vi.fn();
    const p = page(6);
    expect(await enoughFaq({ page: p, ask })).toBe(p);
    expect(ask).not.toHaveBeenCalled();
  });

  it('keeps what it has when the extension fails', async () => {
    const p = page(2);
    expect(await enoughFaq({ page: p, ask: async () => null })).toBe(p);
  });

  it('takes a heading when the page had none, never repeats, and caps at 8', () => {
    const merged = mergeFaq(page(0, ''), {
      faqHeading: 'FAQ',
      faq: [...qa(9), { question: 'question 1', answer: 'x' }],
    });
    expect(merged.faqHeading).toBe('FAQ');
    expect(merged.faq.length).toBe(8);
    expect(merged.faq.filter((f) => f.question.toLowerCase().startsWith('question 1')).length).toBe(
      1,
    );
  });

  it('is held to a lower number the rules ask for', () => {
    expect(faqMinimum([])).toBe(FAQ_MINIMUM);
    expect(faqMinimum([{ key: 'faq', detail: 'at least 3 questions' }])).toBe(3);
    expect(faqMinimum([{ key: 'faq', detail: 'aim 8' }])).toBe(FAQ_MINIMUM);
    expect(FAQ_MINIMUM).toBe(6);
    expect(faqShort(page(5))).toBe(true);
    expect(faqShort(page(3), 3)).toBe(false);
    expect(faqExtendPrompt({ page: page(4) })).toContain('6 to 8');
  });
});
