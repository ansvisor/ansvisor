import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';

/**
 * A brand's GitHub repository for Send to CMS (#3473; 00695), from the
 * browser through the API's same-origin proxy. The access token goes from
 * here to the API once, which checks it with GitHub and keeps it encrypted:
 * never through a server action, a log or a response.
 */

export const GITHUB_FRAMEWORKS = [
  'astro',
  'hugo',
  'nextjs',
  'docusaurus',
  'jekyll',
  'other',
] as const;
export type GitHubFramework = (typeof GITHUB_FRAMEWORKS)[number];

export const GITHUB_FIELDS = ['title', 'description', 'date', 'author', 'slug'] as const;
export type GitHubField = (typeof GITHUB_FIELDS)[number];

/** Where pages go: the branch pull requests go into, the file's path, its front matter keys. */
export interface GitHubSettings {
  framework: GitHubFramework;
  branch: string;
  folder: string;
  fileName: string;
  liveUrl: string;
  keys: Record<GitHubField, string>;
}

/** What each framework puts where, as the API's own presets (cms/github-markdown.js). */
export const GITHUB_PRESETS: Record<
  GitHubFramework,
  Pick<GitHubSettings, 'folder' | 'fileName' | 'keys'>
> = {
  astro: {
    folder: 'src/content/blog',
    fileName: '{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'pubDate',
      author: 'author',
      slug: '',
    },
  },
  hugo: {
    folder: 'content/posts',
    fileName: '{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'date',
      author: 'author',
      slug: 'slug',
    },
  },
  nextjs: {
    folder: 'content/blog',
    fileName: '{slug}.mdx',
    keys: { title: 'title', description: 'description', date: 'date', author: 'author', slug: '' },
  },
  docusaurus: {
    folder: 'blog',
    fileName: '{date}-{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'date',
      author: 'authors',
      slug: 'slug',
    },
  },
  jekyll: {
    folder: '_posts',
    fileName: '{date}-{slug}.md',
    keys: { title: 'title', description: 'description', date: 'date', author: 'author', slug: '' },
  },
  other: {
    folder: 'content',
    fileName: '{slug}.md',
    keys: {
      title: 'title',
      description: 'description',
      date: 'date',
      author: 'author',
      slug: 'slug',
    },
  },
};

export interface GitHubConnection {
  status: 'connected' | 'auth_failed';
  /** owner/name */
  repository: string;
  repositoryUrl: string;
  /** The GitHub user the token acts as. */
  account: string;
  /** Null until where pages go is saved valid. */
  settings: GitHubSettings | null;
  tokenExpiresAt: string | null;
  connectedAt: string;
  updatedAt: string;
}

export type GitHubError =
  | 'not_configured'
  | 'invalid'
  | 'invalid_path'
  | 'forbidden'
  | 'classic_token'
  | 'too_broad'
  | 'no_repo'
  | 'no_write'
  | 'auth_failed'
  | 'no_branch'
  | 'not_found'
  | 'unreachable'
  | 'session'
  | 'workspace'
  | 'busy'
  /** A read-only workspace (plan not active): the upgrade dialog, not a message. */
  | 'subscription'
  | 'failed';

const KNOWN: readonly GitHubError[] = [
  'not_configured',
  'invalid',
  'invalid_path',
  'forbidden',
  'classic_token',
  'too_broad',
  'no_repo',
  'no_write',
  'auth_failed',
  'no_branch',
  'not_found',
  'unreachable',
];

export type GitHubResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: GitHubError; message?: string };

async function call<T>(
  brandId: string,
  init: RequestInit = {},
  path = '',
): Promise<GitHubResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/cms/brands/${encodeURIComponent(brandId)}/github${path}`,
      {
        ...init,
        headers: {
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
          Authorization: `Bearer ${session.access_token}`,
        },
      },
    );
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const known = KNOWN.find((c) => c === body.code);
      if (known) {
        // A path the API refused says which rule, in its words.
        return known === 'invalid_path' && typeof body.error === 'string'
          ? { ok: false, code: known, message: body.error }
          : { ok: false, code: known };
      }
      const general = apiFailure(res.status, body);
      return {
        ok: false,
        code:
          general === 'session' ||
          general === 'workspace' ||
          general === 'busy' ||
          general === 'subscription'
            ? general
            : 'failed',
      };
    }
    return { ok: true, ...(body as T) };
  } catch (err) {
    console.error('GitHub call failed:', err);
    return { ok: false, code: 'failed' };
  }
}

/** The brand's connection, and whether this server can keep a GitHub token. */
export function readGitHub(brandId: string) {
  return call<{ configured: boolean; connection: GitHubConnection | null }>(brandId, {
    signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
  });
}

/** Connects the brand's repository, or replaces its token: the API checks it with GitHub first. */
export function connectGitHub(brandId: string, input: { repository: string; token: string }) {
  return call<{ connection: GitHubConnection; branches: string[]; kept: boolean }>(brandId, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The repository's branches, to pick the one pull requests go into. */
export function readGitHubBranches(brandId: string) {
  return call<{ branches: string[] }>(brandId, {}, '/branches');
}

/** Saves where pages go. */
export function saveGitHubSettings(brandId: string, settings: GitHubSettings) {
  return call<{ connection: GitHubConnection }>(brandId, {
    method: 'PUT',
    body: JSON.stringify({ settings }),
  });
}

/** Disconnects the brand's repository: its token is deleted here (GitHub keeps it until it's deleted there). */
export function disconnectGitHub(brandId: string) {
  return call<{ success: boolean }>(brandId, { method: 'DELETE' });
}

/** The tokens a file name or address takes, filled in for a preview. */
export function fillGitHubPattern(pattern: string, { slug, date }: { slug: string; date: string }) {
  const [year, month] = date.split('-');
  return pattern
    .replace(/\{slug\}/g, slug)
    .replace(/\{date\}/g, date)
    .replace(/\{year\}/g, year)
    .replace(/\{month\}/g, month);
}

/** The file's path in the repository, for a preview (the API checks it). */
export function githubPathOf(
  settings: Pick<GitHubSettings, 'folder' | 'fileName'>,
  page: { slug: string; date: string },
) {
  const folder = settings.folder.replace(/^\/+|\/+$/g, '');
  return fillGitHubPattern(folder ? `${folder}/${settings.fileName}` : settings.fileName, page);
}

/** A pull request's page on GitHub. */
export function githubPullUrl(repository: string, number: string | number) {
  return `https://github.com/${repository}/pull/${number}`;
}
