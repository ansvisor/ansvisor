import { ConnectorHttpError, requestJson } from '../../connectors/http.js';

/**
 * GitHub for Send to CMS (#3473; 00695): a brand's repository, reached
 * through GitHub's REST API with a fine-grained access token limited to that
 * one repository (Contents and Pull requests, read and write).
 *
 * A page goes there as a Markdown file on a new branch, in a pull request:
 * the person merges it on GitHub. So this module can call only the endpoints
 * in ALLOWED below. There is no call that merges, closes a pull request,
 * deletes a branch or moves one (force): a write goes to a branch named
 * `ansvisor/…`, never the branch pages go into (assertOwnBranch).
 *
 * Every call goes to api.github.com through the connectors' HTTP client
 * (connectors/http.js): https only, no redirect followed, a POST never sent
 * twice. The token is never put in a message, a log or an answer.
 */

export const API = 'https://api.github.com';

/** The branches Send to CMS writes to: its own, never the one pages go into. */
export const BRANCH_PREFIX = 'ansvisor/';

export class GitHubError extends Error {
  /**
   * @param {'invalid'|'classic_token'|'too_broad'|'no_repo'|'no_write'|'auth_failed'|
   *   'no_branch'|'exists'|'changed'|'not_found'|'unreachable'|'failed'} code
   *   'auth_failed': the token is refused or expired (the person connects again)
   * @param {string} message
   * @param {number} [status] the HTTP status GitHub answered, when it did
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'GitHubError';
    this.code = code;
    this.status = status;
  }
}

/** A repository owner (a user or an organization) and name, as GitHub allows them. */
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * The repository the person typed: `owner/name`, or its GitHub address
 * (with or without `.git`).
 * @returns {{ owner: string, name: string, fullName: string, url: string }}
 */
export function repositoryOf(input) {
  let text = String(input ?? '').trim();
  const address = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i);
  if (address) text = address[1];
  text = text.replace(/\.git$/i, '').replace(/\/+$/, '');
  const [owner, name, ...rest] = text.split('/');
  if (rest.length || !OWNER.test(owner ?? '') || !NAME.test(name ?? '') || /^\.+$/.test(name)) {
    throw new GitHubError(
      'invalid',
      'Enter the repository as owner/name, for example acme/website.',
    );
  }
  const fullName = `${owner}/${name}`;
  return { owner, name, fullName, url: `https://github.com/${fullName}` };
}

/**
 * A fine-grained access token, or why it isn't one: a classic token (and an
 * OAuth or app token) reaches every repository its user can, so it's refused.
 */
export function assertFineGrained(token) {
  const value = String(token ?? '').trim();
  if (/^gh[pousr]_/.test(value)) {
    throw new GitHubError(
      'classic_token',
      'That’s a classic token: it reaches every repository you can. Make a fine-grained token limited to this repository.',
    );
  }
  if (!/^github_pat_[A-Za-z0-9_]{20,250}$/.test(value)) {
    throw new GitHubError(
      'invalid',
      'That isn’t a fine-grained access token: GitHub makes them starting github_pat_.',
    );
  }
  return value;
}

/** A path's segments for a URL, each encoded; the slashes between stay. */
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

/**
 * The calls Send to CMS makes, and no other: a method and the path under
 * /repos/{owner}/{name} (or /user). Merging, closing, deleting and moving
 * refs aren't here, so they can't be made.
 */
const ALLOWED = [
  ['GET', /^\/user$/],
  ['GET', /^\/user\/repos$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+\/branches$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+\/git\/ref\/heads\/.+$/],
  ['POST', /^\/repos\/[^/]+\/[^/]+\/git\/refs$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+\/contents\/.+$/],
  ['PUT', /^\/repos\/[^/]+\/[^/]+\/contents\/.+$/],
  ['POST', /^\/repos\/[^/]+\/[^/]+\/pulls$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/files$/],
  ['GET', /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/commits$/],
];

/** Whether Send to CMS may make this call (tested: nothing that merges or deletes). */
export function allowedCall(method, path) {
  return ALLOWED.some(([m, re]) => m === method && re.test(path));
}

/** GitHub's answer to a call that failed, in our words. */
function gitHubError(err) {
  if (err instanceof GitHubError) return err;
  if (!(err instanceof ConnectorHttpError)) return err;
  const { status } = err;
  switch (err.code) {
    case 'auth':
      return status === 403
        ? new GitHubError(
            'no_write',
            'The token isn’t allowed to do that. Give it Contents and Pull requests “Read and write”.',
            status,
          )
        : new GitHubError(
            'auth_failed',
            'GitHub refused the token, or it has expired. Make a new one and connect again.',
            status,
          );
    case 'timeout':
    case 'unreachable':
    case 'invalid_url':
    case 'blocked':
      return new GitHubError('unreachable', 'GitHub couldn’t be reached.');
    case 'rate_limited':
      return new GitHubError('unreachable', 'GitHub asked to wait. Try again later.', status);
    case 'http_error':
      if (status === 404) return new GitHubError('not_found', 'GitHub has no such thing.', status);
      if (status === 409) {
        return new GitHubError('changed', 'GitHub refused the write: the file changed.', status);
      }
      return new GitHubError('failed', `GitHub answered ${status}.`, status);
    default:
      return new GitHubError('failed', 'GitHub didn’t answer as expected.', status);
  }
}

/**
 * One call to GitHub's API, if it's one Send to CMS may make. `request`
 * replaces the HTTP client in tests.
 * @returns {Promise<{ data: any, headers: object }>}
 */
async function call(path, { token, method = 'GET', query, body, request }) {
  if (!allowedCall(method, path)) {
    throw new GitHubError('failed', 'Send to CMS doesn’t make that call to GitHub.');
  }
  try {
    const res = await (request ?? requestJson)(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'Ansvisor',
      },
      query,
      body,
    });
    return { data: res?.data ?? null, headers: res?.headers ?? {} };
  } catch (err) {
    throw gitHubError(err);
  }
}

const repoPath = (repo) =>
  `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;

/** When the token expires, from GitHub's header ("2027-03-24 10:00:00 UTC"), or null. */
export function expiryOf(headers) {
  const value = headers?.['github-authorization-token-expiration'];
  if (typeof value !== 'string') return null;
  const at = new Date(value.replace(' UTC', 'Z').replace(' ', 'T'));
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/**
 * Checks a repository and a token before they're kept: the token is a
 * fine-grained one, reaches this repository alone, and can write to it.
 *
 * @param {{ owner: string, name: string, fullName: string }} repo from repositoryOf()
 * @returns {Promise<{ account: string, defaultBranch: string, expiresAt: string|null, fullName: string }>}
 */
export async function checkRepository(repo, rawToken, { request } = {}) {
  const token = assertFineGrained(rawToken);
  let found;
  try {
    found = await call(repoPath(repo), { token, request });
  } catch (err) {
    if (err instanceof GitHubError && err.code === 'not_found') {
      throw new GitHubError(
        'no_repo',
        `There’s no repository ${repo.fullName} that this token can see. Check the name, and that the token was given it.`,
        err.status,
      );
    }
    throw err;
  }
  const data = found.data ?? {};
  if (!data.permissions?.push) {
    throw new GitHubError(
      'no_write',
      `The token can’t write to ${repo.fullName}. Give it Contents and Pull requests “Read and write”.`,
    );
  }
  const fullName = typeof data.full_name === 'string' ? data.full_name : repo.fullName;
  // A token given more than this repository is refused: Send to CMS needs this one only.
  const { data: repos } = await call('/user/repos', {
    token,
    query: { per_page: 2, sort: 'full_name' },
    request,
  });
  const others = (Array.isArray(repos) ? repos : []).filter(
    (r) => String(r?.full_name ?? '').toLowerCase() !== fullName.toLowerCase(),
  );
  if (others.length) {
    throw new GitHubError(
      'too_broad',
      `This token reaches other repositories too. Make one limited to ${fullName} alone.`,
    );
  }
  const { data: me } = await call('/user', { token, request });
  if (typeof me?.login !== 'string' || !me.login) {
    throw new GitHubError('failed', 'GitHub didn’t say who the token belongs to.');
  }
  return {
    account: me.login,
    defaultBranch: typeof data.default_branch === 'string' ? data.default_branch : 'main',
    expiresAt: expiryOf(found.headers),
    fullName,
  };
}

/** The repository's branches (up to 100), for picking the one pages go into. */
export async function listBranches(repo, token, { request } = {}) {
  const { data } = await call(`${repoPath(repo)}/branches`, {
    token,
    query: { per_page: 100 },
    request,
  });
  return (Array.isArray(data) ? data : [])
    .map((b) => (typeof b?.name === 'string' ? b.name : null))
    .filter(Boolean);
}

/** The commit a branch is at; 'no_branch' when the repository has no such branch. */
export async function branchHead(repo, token, branch, { request } = {}) {
  try {
    const { data } = await call(`${repoPath(repo)}/git/ref/heads/${encodePath(branch)}`, {
      token,
      request,
    });
    const sha = data?.object?.sha;
    if (typeof sha !== 'string' || data?.ref !== `refs/heads/${branch}`) throw new Error('none');
    return sha;
  } catch (err) {
    if (err instanceof GitHubError && err.code !== 'not_found') throw err;
    throw new GitHubError(
      'no_branch',
      `The branch ${branch} isn’t in ${repo.fullName} any more. Pick another in Settings › Integrations.`,
    );
  }
}

/** Refuses a write anywhere but a branch of Send to CMS's own, apart from the one pages go into. */
export function assertOwnBranch(branch, base) {
  if (
    typeof branch !== 'string' ||
    !branch.startsWith(BRANCH_PREFIX) ||
    branch.length <= BRANCH_PREFIX.length ||
    branch === base
  ) {
    throw new GitHubError('failed', 'Send to CMS writes only to a branch of its own.');
  }
}

/** A new branch at a commit; 'exists' when one has that name already. */
export async function createBranch(repo, token, { branch, base, sha }, { request } = {}) {
  assertOwnBranch(branch, base);
  try {
    await call(`${repoPath(repo)}/git/refs`, {
      token,
      method: 'POST',
      body: { ref: `refs/heads/${branch}`, sha },
      request,
    });
  } catch (err) {
    if (err instanceof GitHubError && err.status === 422) {
      throw new GitHubError('exists', `A branch ${branch} is there already.`, err.status);
    }
    throw err;
  }
}

/** A file's blob sha on a branch, or null when it isn't there. */
export async function fileSha(repo, token, path, ref, { request } = {}) {
  try {
    const { data } = await call(`${repoPath(repo)}/contents/${encodePath(path)}`, {
      token,
      query: { ref },
      request,
    });
    if (Array.isArray(data) || data?.type !== 'file') {
      throw new GitHubError('exists', `${path} is a folder in ${repo.fullName}.`);
    }
    return typeof data.sha === 'string' ? data.sha : null;
  } catch (err) {
    if (err instanceof GitHubError && err.code === 'not_found') return null;
    throw err;
  }
}

/**
 * Writes a file on one of Send to CMS's branches, as one commit. `sha` is the
 * file's as it was read: GitHub refuses the write (409, 'changed') when it
 * changed since, so nothing is written over.
 */
export async function writeFile(
  repo,
  token,
  { path, branch, base, content, message, sha = null },
  { request } = {},
) {
  assertOwnBranch(branch, base);
  try {
    await call(`${repoPath(repo)}/contents/${encodePath(path)}`, {
      token,
      method: 'PUT',
      body: {
        message,
        content: Buffer.from(content, 'utf8').toString('base64'),
        branch,
        ...(sha ? { sha } : {}),
      },
      request,
    });
  } catch (err) {
    if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) {
      throw new GitHubError('changed', 'GitHub refused the write: the file changed.', err.status);
    }
    throw err;
  }
}

/** A pull request as Send to CMS keeps it. */
const pullOf = (data) => ({
  number: Number(data?.number),
  state: data?.state === 'open' ? 'open' : 'closed',
  merged: Boolean(data?.merged_at ?? data?.merged),
  head: typeof data?.head?.ref === 'string' ? data.head.ref : null,
  base: typeof data?.base?.ref === 'string' ? data.base.ref : null,
  url: typeof data?.html_url === 'string' ? data.html_url : null,
  createdAt: typeof data?.created_at === 'string' ? data.created_at : null,
});

/** Opens a pull request from one of Send to CMS's branches. */
export async function openPull(repo, token, { branch, base, title, body }, { request } = {}) {
  assertOwnBranch(branch, base);
  const { data } = await call(`${repoPath(repo)}/pulls`, {
    token,
    method: 'POST',
    body: { title, body, head: branch, base, maintainer_can_modify: true },
    request,
  });
  const pull = pullOf(data);
  if (!Number.isInteger(pull.number) || pull.number <= 0) {
    throw new GitHubError('failed', 'GitHub didn’t say which pull request it opened.');
  }
  return pull;
}

/** A pull request's number as GitHub takes it in a path, or null. */
const pullNumber = (n) => (/^[1-9]\d{0,9}$/.test(String(n)) ? String(n) : null);

/** A pull request as it stands, or null when it's gone. */
export async function readPull(repo, token, number, { request } = {}) {
  const n = pullNumber(number);
  if (!n) return null;
  try {
    const { data } = await call(`${repoPath(repo)}/pulls/${n}`, { token, request });
    return pullOf(data);
  } catch (err) {
    if (err instanceof GitHubError && err.code === 'not_found') return null;
    throw err;
  }
}

/** The files a pull request changes (up to 100), by path. */
export async function pullFiles(repo, token, number, { request } = {}) {
  const n = pullNumber(number);
  if (!n) return [];
  const { data } = await call(`${repoPath(repo)}/pulls/${n}/files`, {
    token,
    query: { per_page: 100 },
    request,
  });
  return (Array.isArray(data) ? data : [])
    .map((f) => (typeof f?.filename === 'string' ? f.filename : null))
    .filter(Boolean);
}

/** Who made a pull request's commits (up to 100): each commit's GitHub login, or null. */
export async function pullCommitAuthors(repo, token, number, { request } = {}) {
  const n = pullNumber(number);
  if (!n) return [];
  const { data } = await call(`${repoPath(repo)}/pulls/${n}/commits`, {
    token,
    query: { per_page: 100 },
    request,
  });
  return (Array.isArray(data) ? data : []).map((c) =>
    typeof c?.author?.login === 'string' ? c.author.login : null,
  );
}
