import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, ORG, PERSON, brewline, faqDb } from './__fixtures__/faq-db.js';

let box;
vi.mock('../../config/supabase.js', () => ({
  default: { from: (...a) => box.db.from(...a), rpc: (...a) => box.db.rpc(...a) },
}));
vi.mock('../ai-provider.js', async (real) => ({ ...(await real()), resolveModel: (id) => id }));
vi.mock('../plan-guard.js', async (real) => ({
  ...(await real()),
  getFaqPagesLeft: async () => 4,
}));
const { answerText, keptAnswers, quoted, writeFromFact } = await import('./answer.js');
const { runAnswers } = await import('./answer-run.js');
const { answerFromFact, approveSets, downloadSets, editAnswer, itemById } =
  await import('./store.js');
const { faqBlock, fileName, jsonLdScript } = await import('./render.js');

/**
 * Answers (#3867): only what a source says, else the person is asked; a page
 * counts toward the month by its answers written and by nothing else.
 */

const sources = {
  page: 'The Brewline One makes 45 dB of noise. It comes with a 2-year guarantee.',
  catalog: 'Name: Brewline One\nOption: Black, price 249 USD',
  brand: 'Free returns within 30 days.',
};
const given = (over) => ({
  n: 1,
  answer: 'It makes 45 dB of noise.',
  source: 'page',
  quote: 'makes 45 dB of noise',
  ...over,
});
const kept = (answers, over = {}) =>
  keptAnswers({ answers }, ['How loud is the Brewline One?'], { sources, ...over })[0];

describe('keptAnswers', () => {
  it('keeps an answer whose words are in its source', () => {
    expect(kept([given()])).toEqual({ answer: 'It makes 45 dB of noise.', source: 'page' });
  });

  it.each([
    ['no answer', { answer: null }],
    ['a quote that isn’t there', { quote: 'whisper quiet by design' }],
    ['a quote of another source', { source: 'catalog' }],
    ['a figure no source has', { answer: 'It makes 38 dB of noise.' }],
    ['no quote', { quote: '' }],
  ])('asks the person for %s', (_name, over) => {
    expect(kept([given(over)])).toBeNull();
  });

  it('keeps no banned phrase, nor a health claim the brand didn’t make', () => {
    const sleepy = given({ answer: 'It makes 45 dB of noise and helps you sleep.' });
    expect(kept([sleepy], { guard: { own: [] } })).toBeNull();
    expect(kept([given()], { banned: ['noise'] })).toBeNull();
  });

  it('gives one per question, whatever came back', () => {
    expect(keptAnswers(null, ['a?', 'b?'], { sources })).toEqual([null, null]);
  });
});

describe('quoted', () => {
  it('reads past marks and case, on whole words', () => {
    expect(quoted('2‑year Guarantee', sources.page)).toBe(true);
    expect(quoted('45 dB of noi', sources.page)).toBe(false);
  });
});

describe('writeFromFact', () => {
  const budget = { charge: vi.fn(), keep: vi.fn(), release: vi.fn() };
  const run = (answer) =>
    writeFromFact(
      { question: 'How heavy is it?', fact: '4.2 kg', page: { name: 'One' }, language: 'en' },
      { orgId: ORG, reserve: async () => budget, generate: async () => ({ object: { answer } }) },
    );
  it('uses the person’s own words when the model adds a figure', async () => {
    expect(await run('It weighs 4.2 kg.')).toBe('It weighs 4.2 kg.');
    expect(await run('It weighs 4.2 kg and holds 900 ml.')).toBe('4.2 kg');
  });
});

describe('what goes on the page', () => {
  it('says the same to readers and in the structured data, escaped', () => {
    const html = faqBlock('Questions', [{ question: 'Is it <b>quiet</b>?', answer: 'Yes & no.' }]);
    expect(html).toContain('<h3>Is it &lt;b&gt;quiet&lt;/b&gt;?</h3>');
    expect(html).toContain('"text":"Yes & no."');
    expect(jsonLdScript({ a: '</script>' })).not.toContain('</script></script>');
    expect(answerText('<p>**Yes**</p>')).toBe('Yes');
    expect(fileName('Çift Kişilik Işık / Duo')).toBe('cift-kisilik-isik-duo-faq.html');
  });
});

describe('approved pages', () => {
  const item = (id, set, over = {}) => ({
    id: `00000000-0000-4000-8000-0000000000${id}`,
    set_id: set,
    brand_id: BRAND,
    kind: 'chosen',
    position: Number.parseInt(id, 16) % 10,
    question: `Question ${id}?`,
    answer_state: 'none',
    answer: null,
    ...over,
  });
  const release = vi.fn();
  let read;
  let write;
  beforeEach(() => {
    release.mockReset();
    read = vi.fn().mockResolvedValue({ title: 'One', text: 'words '.repeat(60), html: '' });
    write = vi.fn(async ({ questions }) => ({
      heading: 'Your questions',
      answers: questions.map((_q, i) => (i ? null : { answer: 'Yes.', source: 'page' })),
    }));
    box = faqDb(
      brewline({
        faq_pages: [
          {
            id: 'pg1',
            brand_id: BRAND,
            url: 'https://brewline.example/products/one',
            name: 'One',
            page_type: 'product',
          },
        ],
        faq_sets: [
          {
            id: 's1',
            brand_id: BRAND,
            page_id: 'pg1',
            status: 'approved',
            attempts: 1,
            heading: null,
          },
        ],
        faq_items: [item('a1', 's1'), item('a2', 's1'), item('a3', 's1', { kind: 'spare' })],
      }),
    );
  });
  const run = () => runAnswers(box.rows('faq_sets').slice(), { read, write, release });
  const set = () => box.rows('faq_sets')[0];

  it('writes the chosen ones and asks for what no source says', async () => {
    await run();
    expect(write.mock.calls[0][0].questions).toEqual(['Question a1?', 'Question a2?']);
    expect(set()).toMatchObject({ status: 'ready', heading: 'Your questions' });
    expect(box.rows('faq_items').map((i) => i.answer_state)).toEqual(['ready', 'needed', 'none']);
    expect(release).not.toHaveBeenCalled();
  });

  it('counts a page no more when nothing was answered, or the write failed', async () => {
    write.mockResolvedValue({ heading: '', answers: [null, null] });
    await run();
    expect(set().status).toBe('ready');
    expect(release).toHaveBeenCalledTimes(1);

    Object.assign(set(), { status: 'approved', attempts: 3 });
    write.mockRejectedValue(new Error('down'));
    await run();
    expect(set()).toMatchObject({ status: 'review', error: 'failed' });
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('stops when the AI budget ends: the rest wait for approval, counting no more', async () => {
    const { PlanLimitError } = await import('../plan-guard.js');
    for (let i = 2; i < 12; i += 1) {
      box.rows('faq_sets').push({ ...set(), id: `s${i}` });
      box.rows('faq_items').push(item(`b${i.toString(16)}`, `s${i}`));
    }
    write.mockRejectedValue(new PlanLimitError('No budget left', 429));
    await run();
    expect(
      box.rows('faq_sets').every((s) => s.status === 'review' && s.error === 'ai_budget'),
    ).toBe(true);
    expect(write.mock.calls.length).toBeLessThan(6);
    expect(release).toHaveBeenCalledTimes(11);
  });

  it('doesn’t write a pinned question again', async () => {
    Object.assign(box.rows('faq_items')[0], { answer: 'Kept.', answer_state: 'ready' });
    await run();
    expect(write.mock.calls[0][0].questions).toEqual(['Question a2?']);
    expect(box.rows('faq_items')[0].answer).toBe('Kept.');
  });

  it('downloads only what has an answer, and takes a person’s own', async () => {
    await run();
    const [first, second] = box.rows('faq_items');
    const file = await downloadSets(BRAND, ['s1']);
    expect(file.html).toContain('Question a1?');
    expect(file.html).not.toContain('Question a2?');
    expect(set().downloaded_at).toBeTruthy();

    const made = vi.fn().mockResolvedValue('It weighs 4.2 kg.');
    await answerFromFact(await itemById(second.id), '4.2 kg', { orgId: ORG, write: made });
    expect(second).toMatchObject({ answer: 'It weighs 4.2 kg.', answer_source: 'you' });
    await editAnswer(await itemById(first.id), '  ');
    expect(first).toMatchObject({ answer: null, answer_state: 'needed' });
    set().status = 'review';
    await expect(editAnswer(await itemById(first.id), 'x')).rejects.toMatchObject({
      code: 'not_ready',
    });
  });

  it('says how many pages are left when the allowance isn’t enough', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: -1, error: null });
    const allowance = async () => ({
      limit: 10,
      perContent: 3,
      since: 'x',
      periodEnd: '2027-01-01',
    });
    await expect(
      approveSets(BRAND, ['s1'], { orgId: ORG, userId: PERSON, allowance, db: { rpc } }),
    ).rejects.toMatchObject({ code: 'faq_limit', status: 403, extra: { limit: 10, remaining: 4 } });
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_brand_id: BRAND,
      p_limit: 10,
      p_pages_per_content: 3,
    });
  });
});
