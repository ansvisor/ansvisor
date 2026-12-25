import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { questionsOnPage, readPage } = await import('./page.js');

const ld = (data) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe('questionsOnPage', () => {
  it('reads the FAQPage data, nested too, and the asking headings once', () => {
    const html = `<html><body>${ld({
      '@graph': [
        { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Is it quiet?' }] },
      ],
    })}<h3>Is it quiet?</h3><details><summary>How long is the warranty?</summary></details></body></html>`;
    expect(questionsOnPage(html)).toEqual(['Is it quiet?', 'How long is the warranty?']);
  });

  it('takes no menu, footer or single asking heading for a FAQ', () => {
    expect(
      questionsOnPage(
        '<nav><h3>Where is my order today?</h3></nav><h2>Do you need some help?</h2><footer><h4>Got any question for us?</h4></footer>',
      ),
    ).toEqual([]);
  });

  it('leaves broken data alone', () => {
    expect(questionsOnPage('<script type="application/ld+json">{oops</script>')).toEqual([]);
  });
});

describe('readPage', () => {
  it('gives the page’s words and name, and passes the site check on', async () => {
    const allowUrl = () => true;
    const fetcher = vi.fn().mockResolvedValue({
      status: 200,
      url: 'https://brewline.example/one',
      html: '<html><head><title>Brewline One</title></head><body><h1>Brewline One</h1><p>A quiet machine.</p></body></html>',
    });
    const page = await readPage('https://brewline.example/one', { fetcher, allowUrl });
    expect(page.title).toBe('Brewline One');
    expect(page.text).toContain('A quiet machine.');
    expect(fetcher.mock.calls[0][1].allowUrl).toBe(allowUrl);
  });

  it('is an error for a page that isn’t there', async () => {
    const fetcher = async () => ({ status: 404, html: '', url: 'x' });
    await expect(readPage('https://brewline.example/x', { fetcher })).rejects.toMatchObject({
      code: 'http_error',
    });
  });
});
