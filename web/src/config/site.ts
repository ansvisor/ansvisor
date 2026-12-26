export const siteConfig = {
  name: 'Ansvisor',
  description:
    "Monitor, analyze, and optimize your brand's visibility in AI-powered search engines like ChatGPT, Gemini, Google AI, and more.",
  url: 'https://ansvisor.com',
  ogImage: 'https://app.ansvisor.com/opengraph-image',
  /** What the share image says (app/opengraph-image.tsx): ansvisor.com's headline. */
  shareImage: {
    headline: 'Win customers & drive growth from AI answers',
    platforms: 'ChatGPT, Gemini, Google AI, Claude and more',
  },
  links: {
    github: 'https://github.com/ansvisor/ansvisor',
    docs: 'https://docs.ansvisor.com',
    feedback: 'https://www.ansvisor.com/feedback',
    website: 'https://www.ansvisor.com',
  },
  legal: {
    privacy: 'https://www.ansvisor.com/privacy-policy',
    terms: 'https://www.ansvisor.com/terms-of-service',
  },
} as const;

export type SiteConfig = typeof siteConfig;
