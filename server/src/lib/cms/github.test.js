import { describe, expect, it, vi } from 'vitest';
import { ConnectorHttpError } from '../../connectors/http.js';
import {
  GitHubError,
  allowedCall,
  assertFineGrained,
  assertOwnBranch,
  branchHead,
  checkRepository,
  createBranch,
  expiryOf,
  fileSha,
  openPull,
  readPull,
  repositoryOf,
  writeFile,
} from './github.js';

/**
 * GitHub for Send to CMS (#3473), against recorded answers: only
 * api.github.com, only the calls it may make, and never a write to the
 * branch pages go into.
 */

const TOKEN = `github_pat_${'A'.repeat(40)}`;
const repo = repositoryOf('acme/website');

/** A fake of GitHub's API: answers by "METHOD /path", records each call. */
function fake(routes) {
  const calls = [];
  const request = vi.fn(async (url, opts) => {
    const { pathname } = new URL(url);
    calls.push({ url, method: opts.method ?? 'GET', path: pathname, ...opts });
    const answer = routes[`${opts.method ?? 'GET'} ${pathname}`];
    if (!answer) throw new ConnectorHttpError('http_error', 'not found', { status: 404 });
    const res = typeof answer === 'function' ? answer(opts) : answer;
    if (res instanceof Error) throw res;
    return { status: 200, headers: res.headers ?? {}, data: res.data ?? null };
  });
  return { request, calls };
}

const httpError = (status) =>
  new ConnectorHttpError(status === 401 || status === 403 ? 'auth' : 'http_error', 'x', { status });

describe('repositoryOf', () => {
  it('takes owner/name or the GitHub address', () => {
    expect(repositoryOf('acme/website').fullName).toBe('acme/website');
    expect(repositoryOf('https://github.com/acme/website.git').fullName).toBe('acme/website');
    expect(repositoryOf(' github.com/acme/web.site/ ').url).toBe(
      'https://github.com/acme/web.site',
    );
  });

  it('refuses anything else', () => {
    for (const bad of [
      'acme',
      'acme/website/tree',
      '../x',
      'acme/..',
      '-acme/x',
      'https://gitlab.com/a/b',
    ]) {
      expect(() => repositoryOf(bad)).toThrow(GitHubError);
    }
  });
});

describe('assertFineGrained', () => {
  it('refuses classic, OAuth and app tokens', () => {
    for (const t of ['ghp_abc', 'gho_abc', 'ghu_abc', 'ghs_abc', 'ghr_abc']) {
      expect(() => assertFineGrained(t)).toThrow(
        expect.objectContaining({ code: 'classic_token' }),
      );
    }
    expect(() => assertFineGrained('hello')).toThrow(expect.objectContaining({ code: 'invalid' }));
    expect(assertFineGrained(` ${TOKEN} `)).toBe(TOKEN);
  });
});

describe('allowedCall', () => {
  it('has no call that merges, closes, deletes or moves a branch', () => {
    expect(allowedCall('PUT', '/repos/a/b/pulls/1/merge')).toBe(false);
    expect(allowedCall('PATCH', '/repos/a/b/pulls/1')).toBe(false);
    expect(allowedCall('PATCH', '/repos/a/b/git/refs/heads/main')).toBe(false);
    expect(allowedCall('DELETE', '/repos/a/b/git/refs/heads/x')).toBe(false);
    expect(allowedCall('DELETE', '/repos/a/b/contents/x.md')).toBe(false);
    expect(allowedCall('POST', '/repos/a/b/merges')).toBe(false);
    expect(allowedCall('PUT', '/repos/a/b/contents/x.md')).toBe(true);
  });
});

describe('assertOwnBranch', () => {
  it('lets a write go to an ansvisor/ branch only, never the base', () => {
    expect(() => assertOwnBranch('main', 'main')).toThrow();
    expect(() => assertOwnBranch('feature/x', 'main')).toThrow();
    expect(() => assertOwnBranch('ansvisor/', 'main')).toThrow();
    expect(() => assertOwnBranch('ansvisor/x', 'ansvisor/x')).toThrow();
    expect(() => assertOwnBranch('ansvisor/x', 'main')).not.toThrow();
  });

  it('is checked before any write is sent', async () => {
    const { request } = fake({});
    await expect(
      writeFile(
        repo,
        TOKEN,
        { path: 'a.md', branch: 'main', base: 'main', content: 'x', message: 'm' },
        { request },
      ),
    ).rejects.toThrow(GitHubError);
    await expect(
      createBranch(repo, TOKEN, { branch: 'main', base: 'develop', sha: 'abc' }, { request }),
    ).rejects.toThrow(GitHubError);
    await expect(
      openPull(repo, TOKEN, { branch: 'main', base: 'main', title: 't', body: 'b' }, { request }),
    ).rejects.toThrow(GitHubError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('checkRepository', () => {
  const ok = {
    'GET /repos/acme/website': {
      data: { full_name: 'acme/website', default_branch: 'trunk', permissions: { push: true } },
      headers: { 'github-authorization-token-expiration': '2027-03-24 10:00:00 UTC' },
    },
    'GET /user/repos': { data: [{ full_name: 'acme/website' }] },
    'GET /user': { data: { login: 'acme-content' } },
  };

  it('answers who the token is, the default branch and when it expires', async () => {
    const { request, calls } = fake(ok);
    expect(await checkRepository(repo, TOKEN, { request })).toEqual({
      account: 'acme-content',
      defaultBranch: 'trunk',
      expiresAt: '2027-03-24T10:00:00.000Z',
      fullName: 'acme/website',
    });
    // Only GitHub's API, with the token in a header, never in the address.
    for (const call of calls) {
      expect(call.url.startsWith('https://api.github.com/')).toBe(true);
      expect(call.url).not.toContain(TOKEN);
      expect(call.headers.authorization).toBe(`Bearer ${TOKEN}`);
    }
  });

  it('refuses a token that reaches other repositories', async () => {
    const { request } = fake({
      ...ok,
      'GET /user/repos': { data: [{ full_name: 'acme/website' }, { full_name: 'acme/app' }] },
    });
    await expect(checkRepository(repo, TOKEN, { request })).rejects.toMatchObject({
      code: 'too_broad',
    });
  });

  it('refuses a token that can’t write', async () => {
    const { request } = fake({
      ...ok,
      'GET /repos/acme/website': {
        data: { full_name: 'acme/website', permissions: { push: false } },
      },
    });
    await expect(checkRepository(repo, TOKEN, { request })).rejects.toMatchObject({
      code: 'no_write',
    });
  });

  it('says when the repository isn’t there, or the token is refused', async () => {
    await expect(checkRepository(repo, TOKEN, fake({}))).rejects.toMatchObject({ code: 'no_repo' });
    const refused = fake({ 'GET /repos/acme/website': () => httpError(401) });
    await expect(checkRepository(repo, TOKEN, refused)).rejects.toMatchObject({
      code: 'auth_failed',
    });
  });

  it('never sends a classic token', async () => {
    const { request } = fake(ok);
    await expect(checkRepository(repo, 'ghp_abcdef', { request })).rejects.toMatchObject({
      code: 'classic_token',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('never puts the token in an error', async () => {
    const { request } = fake({ 'GET /repos/acme/website': () => httpError(500) });
    const err = await checkRepository(repo, TOKEN, { request }).catch((e) => e);
    expect(String(err.message)).not.toContain(TOKEN);
  });
});

describe('branches, files and pull requests', () => {
  it('reads a branch head, or says it is gone', async () => {
    const { request } = fake({
      'GET /repos/acme/website/git/ref/heads/main': {
        data: { ref: 'refs/heads/main', object: { sha: 'abc' } },
      },
    });
    expect(await branchHead(repo, TOKEN, 'main', { request })).toBe('abc');
    await expect(branchHead(repo, TOKEN, 'gone', { request })).rejects.toMatchObject({
      code: 'no_branch',
    });
  });

  it('a branch with that name already is "exists"', async () => {
    const { request } = fake({ 'POST /repos/acme/website/git/refs': () => httpError(422) });
    await expect(
      createBranch(repo, TOKEN, { branch: 'ansvisor/x', base: 'main', sha: 'abc' }, { request }),
    ).rejects.toMatchObject({ code: 'exists' });
  });

  it('reads a file’s sha, null when it isn’t there', async () => {
    const { request, calls } = fake({
      'GET /repos/acme/website/contents/src/a%20b.md': { data: { type: 'file', sha: 's1' } },
    });
    expect(await fileSha(repo, TOKEN, 'src/a b.md', 'main', { request })).toBe('s1');
    expect(calls[0].query).toEqual({ ref: 'main' });
    expect(await fileSha(repo, TOKEN, 'src/none.md', 'main', { request })).toBeNull();
  });

  it('writes on its own branch with the sha it read, and refuses over a change', async () => {
    const { request, calls } = fake({ 'PUT /repos/acme/website/contents/a.md': { data: {} } });
    await writeFile(
      repo,
      TOKEN,
      {
        path: 'a.md',
        branch: 'ansvisor/a',
        base: 'main',
        content: 'héllo',
        message: 'Add a',
        sha: 's1',
      },
      { request },
    );
    expect(calls[0].body).toEqual({
      message: 'Add a',
      content: Buffer.from('héllo').toString('base64'),
      branch: 'ansvisor/a',
      sha: 's1',
    });
    const conflict = fake({ 'PUT /repos/acme/website/contents/a.md': () => httpError(409) });
    await expect(
      writeFile(
        repo,
        TOKEN,
        { path: 'a.md', branch: 'ansvisor/a', base: 'main', content: 'x', message: 'm' },
        conflict,
      ),
    ).rejects.toMatchObject({ code: 'changed' });
  });

  it('opens a pull request and reads one back', async () => {
    const pull = {
      number: 42,
      state: 'closed',
      merged_at: '2027-01-13T00:00:00Z',
      head: { ref: 'ansvisor/a' },
      base: { ref: 'main' },
      html_url: 'https://github.com/acme/website/pull/42',
      created_at: '2027-01-12T09:00:00Z',
    };
    const { request, calls } = fake({
      'POST /repos/acme/website/pulls': { data: pull },
      'GET /repos/acme/website/pulls/42': { data: pull },
    });
    expect(
      (
        await openPull(
          repo,
          TOKEN,
          { branch: 'ansvisor/a', base: 'main', title: 't', body: 'b' },
          { request },
        )
      ).number,
    ).toBe(42);
    expect(calls[0].body).toMatchObject({ head: 'ansvisor/a', base: 'main' });
    expect(await readPull(repo, TOKEN, '42', { request })).toEqual({
      number: 42,
      state: 'closed',
      merged: true,
      head: 'ansvisor/a',
      base: 'main',
      url: 'https://github.com/acme/website/pull/42',
      createdAt: '2027-01-12T09:00:00Z',
    });
    expect(await readPull(repo, TOKEN, '7', { request })).toBeNull();
    expect(await readPull(repo, TOKEN, '../x', { request })).toBeNull();
  });
});

describe('expiryOf', () => {
  it('reads GitHub’s header, or null', () => {
    expect(expiryOf({ 'github-authorization-token-expiration': '2027-03-24 10:00:00 UTC' })).toBe(
      '2027-03-24T10:00:00.000Z',
    );
    expect(expiryOf({})).toBeNull();
    expect(expiryOf({ 'github-authorization-token-expiration': 'soon' })).toBeNull();
  });
});
