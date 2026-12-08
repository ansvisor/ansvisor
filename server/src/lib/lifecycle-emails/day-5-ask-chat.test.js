import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const { DAY_5_ASK_CHAT, renderDay5AskChat } = await import('./day-5-ask-chat.js');

const org = { id: 'o1' };
const brand = { id: 'b1', name: 'Example Bakery' };

beforeEach(() => {
  process.env.PUBLIC_APP_URL = 'https://app.example.test';
  process.env.CHAT_AGENTIC = 'true';
});

afterEach(() => {
  delete process.env.PUBLIC_APP_URL;
  delete process.env.CHAT_AGENTIC;
  delete process.env.CHAT_AGENTIC_ORGS;
});

const srcs = (html) => [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
const hrefs = (html) => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);

describe('the day-5 Ask Chat e-mail', () => {
  it('goes with the brand while Chat is on for the workspace, never while it is off', () => {
    expect(DAY_5_ASK_CHAT.prepare({ org, brand })).toEqual({ brand: 'Example Bakery' });
    process.env.CHAT_AGENTIC_ORGS = 'other-org';
    expect(DAY_5_ASK_CHAT.prepare({ org, brand })).toBeNull();
    delete process.env.CHAT_AGENTIC_ORGS;
    delete process.env.CHAT_AGENTIC;
    expect(DAY_5_ASK_CHAT.prepare({ org, brand })).toBeNull();
  });

  it('renders the mockup’s copy', () => {
    const { subject, html } = renderDay5AskChat({ brand: 'Example Bakery' });
    expect(subject).toBe('Ask Ansvisor anything, on any page');
    for (const text of [
      'Chat opens on every page: set up, understand, act.',
      'Tip · Ask Chat',
      'Ask Ansvisor anything, on any page',
      'Chat opens on the side of every page. Ask in your own words and it answers from your data.',
      'Get set up',
      '“Help me pick prompts for my market.”',
      'Understand',
      '“Why did my visibility drop this week?”',
      'Act',
      '“Write a comparison page and add it to my actions.”',
      'Ask Chat →',
      'Prefer to work only in Chat?',
      '<b>Chat</b></a> next to the logo, at the top of the left menu.',
      'Or use Ansvisor from your own AI',
      'Connect with MCP and ask Claude, ChatGPT and others about your brand.',
      'How to connect →',
      'Claude',
      'ChatGPT',
      'Others',
      'Unsubscribe',
    ]) {
      expect(html).toContain(text);
    }
  });

  it('shows only PNG or JPG images from the app, each with a size and alt', () => {
    const { html } = renderDay5AskChat({ brand: 'Example Bakery' });
    expect(srcs(html)).toEqual([
      'https://app.example.test/email/logo-gold.png',
      'https://app.example.test/email/chat-side.jpg',
      'https://app.example.test/email/chat-menu.jpg',
      'https://app.example.test/email/logo-claude.png',
      'https://app.example.test/email/logo-chatgpt.png',
    ]);
    expect(html).not.toMatch(/\.svg/);
    for (const tag of html.match(/<img [^>]*>/g)) {
      expect(tag).toMatch(/ width="\d+"/);
      expect(tag).toMatch(/ height="\d+"/);
      expect(tag).toMatch(/ alt="[^"]*"/);
    }
    // The two MCP logos are the same size.
    expect(html.match(/logo-c(laude|hatgpt)\.png" width="22" height="22"/g)).toHaveLength(2);
  });

  it('links Ask Chat to the app, Chat to its own page and MCP to its settings', () => {
    const { html } = renderDay5AskChat({ brand: 'Example Bakery' });
    expect(hrefs(html)).toEqual([
      'https://app.example.test/dashboard',
      'https://app.example.test/dashboard/chat',
      'https://app.example.test/dashboard/chat',
      'https://app.example.test/dashboard/settings/api-keys',
      'https://app.example.test/dashboard/settings?tab=notifications',
      'https://app.example.test/dashboard/settings?tab=notifications',
    ]);
  });

  it('never puts the brand in the HTML unescaped', () => {
    const { subject, html } = renderDay5AskChat({ brand: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>');
    expect(subject).not.toContain('<script>');
  });
});
