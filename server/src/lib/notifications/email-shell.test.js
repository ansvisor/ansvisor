import { afterEach, describe, expect, it } from 'vitest';
import { escapeHtml, tagLinks } from './email-shell.js';

const origin = 'https://app.example.test';
const link = (url) => `<a href="${escapeHtml(url)}">x</a>`;

afterEach(() => {
  delete process.env.PUBLIC_APP_URL;
});

describe('tagLinks', () => {
  it('tags the app’s links with the e-mail and the page they open', () => {
    process.env.PUBLIC_APP_URL = origin;
    expect(tagLinks(link(`${origin}/dashboard/prompts/suggestions`), 'day2_ideas')).toBe(
      `<a href="${origin}/dashboard/prompts/suggestions?utm_source=ansvisor_email&amp;utm_medium=email&amp;utm_campaign=day2_ideas&amp;utm_content=prompts-suggestions">x</a>`,
    );
  });

  it('keeps a link’s own query and hash, and names the home page', () => {
    process.env.PUBLIC_APP_URL = origin;
    const html = tagLinks(link(`${origin}/dashboard/settings?tab=billing#plans`), 'day8_offer');
    expect(html).toContain(
      '/dashboard/settings?tab=billing&amp;utm_source=ansvisor_email&amp;utm_medium=email&amp;utm_campaign=day8_offer&amp;utm_content=settings#plans"',
    );
    expect(tagLinks(link(`${origin}/dashboard`), 'weekly_summary')).toContain('utm_content=home"');
  });

  it('leaves images, other sites and tagged links alone', () => {
    process.env.PUBLIC_APP_URL = origin;
    const html =
      `<img src="${origin}/email/logo-gold.png">` +
      link('https://other.example.test/page') +
      link(`${origin}/dashboard?utm_source=x`);
    expect(tagLinks(html, 'day2_ideas')).toBe(html);
  });
});
