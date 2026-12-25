import type { PublicToolSlug } from './tools';

/**
 * Where each tool's words are: its page's (`page`), and what search engines
 * read of it (`search`, under toolSearch): its name, title and description,
 * how it works, and the questions answered under it, in the order shown.
 */
export const TOOL_WORDS = {
  'robots-txt-builder': {
    page: 'robotsTool',
    search: 'robots',
    questions: ['chatgpt', 'kinds', 'follow', 'google', 'private'],
  },
  'agent-readiness': {
    page: 'readinessTool',
    search: 'readiness',
    questions: ['what', 'bots', 'javascript', 'again', 'promise'],
  },
  'compare-agent-readiness': {
    page: 'compareTool',
    search: 'compare',
    questions: ['ahead', 'share', 'rate', 'unread', 'remove'],
  },
  'feed-checker': {
    page: 'feedChecker',
    search: 'feed',
    questions: ['fields', 'merchant', 'prices', 'excel', 'promise'],
  },
  'ai-bot-log-checker': {
    page: 'botLogTool',
    search: 'log',
    questions: ['chatgpt', 'blocked', 'fake', 'none', 'private'],
  },
} as const satisfies Record<
  PublicToolSlug,
  { page: string; search: string; questions: readonly string[] }
>;

export const HOW_STEPS = ['first', 'second', 'third'] as const;
