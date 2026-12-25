/**
 * The free agent readiness check's answers (server
 * lib/public-readiness/check.js), through our own /api/public/ route.
 */
export type ReadinessLevelKey = 'reachable' | 'findable' | 'readable' | 'usable' | 'buyable';

/** What a check found to fix, as a code the page words, and on which page. */
export interface ReadinessFix {
  code: string;
  params: Record<string, string | number>;
  page: string;
}

export interface SiteReadiness {
  level: number;
  of: number;
  levels: { key: ReadinessLevelKey; status: 'done' | 'open' | 'na' }[];
  /** Up to three; `holds`: it keeps the site from a level. */
  fixes: (ReadinessFix & { holds: boolean })[];
  more: number;
  pages: string[];
}

export type ReadinessAnswer =
  | { code: 'ready'; domain: string; result: SiteReadiness }
  | { code: 'unreadable'; domain: string; reason: string; to?: string }
  | { code: 'visitor_limit'; retryAfter: number }
  | { code: 'invalid' | 'daily_limit' | 'busy' | 'error' };

const CODES = ['ready', 'unreadable', 'visitor_limit', 'invalid', 'daily_limit', 'busy'];

export async function checkAgentReadiness(domain: string): Promise<ReadinessAnswer> {
  try {
    const res = await fetch('/api/public/agent-readiness', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({ domain }),
    });
    const answer = (await res.json()) as ReadinessAnswer;
    return CODES.includes(answer?.code) ? answer : { code: 'error' };
  } catch {
    return { code: 'error' };
  }
}
