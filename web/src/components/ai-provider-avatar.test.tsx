import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AIProviderAvatar,
  getAIProviderDisplayName,
  resolveAIProvider,
  type AIProviderKey,
} from './ai-provider-avatar';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactNode) {
  act(() => root.render(node));
  return container.firstElementChild as HTMLElement;
}

const logoOf = (avatar: HTMLElement) => avatar.querySelector<HTMLElement>('[aria-hidden="true"]');

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AIProviderAvatar', () => {
  it.each<[AIProviderKey, string, string]>([
    ['openai', 'ChatGPT', '/platforms/chatgpt.svg'],
    ['anthropic', 'Claude', '/platforms/claude.svg'],
    ['google', 'Gemini', '/platforms/gemini.svg'],
    ['googleAio', 'Google AI Overviews', '/platforms/google.svg'],
    ['googleAiMode', 'Google AI Mode', '/platforms/gemini.svg'],
    ['perplexity', 'Perplexity', '/platforms/perplexity.svg'],
    ['copilot', 'Microsoft Copilot', '/platforms/copilot.svg'],
    ['xai', 'Grok', '/platforms/grok.svg'],
    ['meta', 'Meta AI', '/platforms/meta.svg'],
    ['naver', 'Naver', '/platforms/naver.svg'],
    ['wenxin', 'Wenxin (ERNIE)', '/platforms/wenxin.svg'],
  ])('draws %s as a one-colour mask of its logo', (provider, label, file) => {
    const avatar = render(<AIProviderAvatar provider={provider} />);

    expect(avatar.getAttribute('title')).toBe(label);
    expect(avatar.getAttribute('aria-label')).toBe(label);
    expect(avatar.querySelector('img')).toBeNull();
    const logo = logoOf(avatar)!;
    expect(logo.style.maskImage).toBe(`url(${file})`);
    expect(logo.style.maskSize).toBe('contain');
    expect(logo.style.maskPosition).toBe('center');
    expect(logo.style.maskRepeat).toBe('no-repeat');
    // The mask is filled with the text colour, which follows the theme.
    expect(logo.className).toContain('bg-current');
    expect(avatar.className).toContain('text-foreground');
  });

  it('gives Google AI Mode the Gemini mark and AI Overview the Google G', () => {
    const mode = logoOf(render(<AIProviderAvatar provider="googleAiMode" />))!.style.maskImage;
    const gemini = logoOf(render(<AIProviderAvatar provider="google" />))!.style.maskImage;
    const overview = logoOf(render(<AIProviderAvatar provider="googleAio" />))!.style.maskImage;

    expect(mode).toBe(gemini);
    expect(overview).toBe('url(/platforms/google.svg)');
  });

  it('is an image named after its platform, for screen readers (#3452)', () => {
    const avatar = render(<AIProviderAvatar provider="openai" />);
    expect(avatar.getAttribute('role')).toBe('img');
    expect(avatar.getAttribute('aria-label')).toBe(getAIProviderDisplayName('openai'));
  });

  it('puts the logo at 60% inside a round, bordered badge by default', () => {
    const avatar = render(<AIProviderAvatar provider="openai" />);

    expect(avatar.className).toContain('rounded-full');
    expect(avatar.className).toContain('border');
    expect(avatar.className).toContain('bg-background');
    expect(avatar.className).not.toContain('bg-black');
    expect(logoOf(avatar)!.className).toContain('h-3/5 w-3/5');
  });

  it('fills the whole box with just the logo when plain', () => {
    const avatar = render(<AIProviderAvatar provider="openai" plain className="h-6 w-6" />);

    expect(avatar.className).not.toContain('rounded-full');
    expect(avatar.className).not.toContain('border');
    expect(avatar.className).toContain('h-6 w-6');
    const logo = logoOf(avatar)!;
    expect(logo.className).toContain('h-full w-full');
    expect(logo.className).not.toContain('invert');
  });

  it('lets the caller change the colour', () => {
    const avatar = render(
      <AIProviderAvatar provider="xai" plain className="text-muted-foreground" />,
    );

    expect(avatar.className.split(' ')).toContain('text-muted-foreground');
    expect(avatar.className.split(' ')).not.toContain('text-foreground');
  });

  it.each([false, true])(
    "draws a platform it doesn't know as its name's initial, never as ChatGPT (plain: %s)",
    (plain) => {
      const avatar = render(
        <AIProviderAvatar provider={resolveAIProvider('', 'deepseek-web')} plain={plain} />,
      );

      expect(avatar.textContent).toBe('D');
      expect(avatar.getAttribute('title')).toBe('deepseek-web');
      expect(logoOf(avatar)).toBeNull();
      expect(avatar.className).toContain('rounded-full');
      expect(avatar.className).toContain('border');
      expect(avatar.className).toContain('bg-background');
      expect(avatar.className).toContain('text-foreground');
      expect(avatar.className).not.toMatch(/bg-sky|text-white/);
    },
  );
});

describe('resolveAIProvider', () => {
  it.each<[string, AIProviderKey]>([
    ['naver-web', 'naver'],
    ['naver', 'naver'],
    ['Naver', 'naver'],
    ['wenxin-web', 'wenxin'],
    ['wenxin', 'wenxin'],
    ['ernie', 'wenxin'],
    ['ernie-4.5-turbo', 'wenxin'],
    ['Wenxin (ERNIE)', 'wenxin'],
    ['meta-ai-web', 'meta'],
    ['meta-ai', 'meta'],
    ['claude-web', 'anthropic'],
    ['Claude API', 'anthropic'],
    ['Claude Sonnet 5', 'anthropic'],
    ['gemini-web', 'google'],
    ['Gemini 2.5 Pro', 'google'],
    ['3.1 Flash-Lite', 'google'],
    ['3.5 Flash-Lite', 'google'],
    ['4 Hydrogen', 'google'],
    ['copilot-app', 'copilot'],
    ['Bing AI Mode', 'copilot'],
    ['google-aio', 'googleAio'],
    ['google-aimode', 'googleAiMode'],
    ['perplexity-web', 'perplexity'],
    ['sonar-pro', 'perplexity'],
    ['grok-web', 'xai'],
  ])('reads %s as %s', (id, provider) => {
    expect(resolveAIProvider('', id)).toBe(provider);
  });

  it("keeps ChatGPT's apps and OpenAI's models on ChatGPT", () => {
    for (const id of [
      'chatgpt-web',
      'chatgpt',
      'chatgpt-shopping',
      'chatgpt-ads',
      'ChatGPT with ads',
      'ChatGPT API',
      'gpt-5-chat-latest',
      'gpt-5-5',
      'GPT-5 Mini',
      'o3',
      'o4-mini',
      'openai/gpt-5',
    ]) {
      expect(resolveAIProvider(id), id).toBe('openai');
    }
  });

  it("lets the platform decide, and the model only when there's no platform", () => {
    expect(resolveAIProvider('gpt-5-5', 'naver-web')).toBe('naver');
    expect(resolveAIProvider('claude-sonnet-5', '')).toBe('anthropic');
    expect(resolveAIProvider('gpt-5-5', 'deepseek-web')).toBe('other:deepseek-web');
  });

  it("names a platform it doesn't know by its own name, not ChatGPT's", () => {
    expect(resolveAIProvider('deepseek-web')).toBe('other:deepseek-web');
    expect(getAIProviderDisplayName(resolveAIProvider('deepseek-web'))).toBe('deepseek-web');
    expect(getAIProviderDisplayName(resolveAIProvider('', 'wenxin-web'))).toBe('Wenxin (ERNIE)');
    expect(getAIProviderDisplayName('openai')).toBe('ChatGPT');
  });
});
