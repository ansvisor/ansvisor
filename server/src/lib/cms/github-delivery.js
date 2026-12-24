import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { readCmsCredentials } from './credentials.js';
import {
  BRANCH_PREFIX,
  GitHubError,
  branchHead,
  createBranch,
  fileSha,
  openPull,
  pullCommitAuthors,
  pullFiles,
  readPull,
  repositoryOf,
  writeFile,
} from './github.js';
import { githubSettings, liveUrlOf, pageFile, pathOf, pathProblem } from './github-markdown.js';

/**
 * Send to CMS to GitHub (#3473; 00695): a page goes to the brand's
 * repository as a Markdown file, committed on a new branch of Send to CMS's
 * own (`ansvisor/…`), in a pull request into the branch the brand picked.
 * Nothing is merged here: the person reviews and merges it on GitHub.
 *
 * The page's next send, while its pull request is open, adds a commit to
 * it; once that pull request is merged or closed, it opens a new one.
 * Nothing is written over:
 *   - a file already at the page's path that Send to CMS didn't write (no
 *     merged pull request of the page's added it) stops the send;
 *   - a commit someone else added to the page's open pull request stops it
 *     too: they edit it on GitHub, or close it and send again;
 *   - every write names the file's sha as it was read, so GitHub refuses
 *     one made over a change.
 */

/** A branch name of Send to CMS's own for a page: its slug, made safe for git. */
export function branchFor(slug) {
  const safe = String(slug ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 80)
    .replace(/[.-]+$/g, '');
  return `${BRANCH_PREFIX}${safe || 'page'}`;
}

/** Tries a few names for the page's new branch: its slug, then -2 … -5. */
async function newBranch(repo, token, { slug, base, sha, request }) {
  const first = branchFor(slug);
  for (let i = 1; i <= 5; i++) {
    const branch = i === 1 ? first : `${first}-${i}`;
    try {
      await createBranch(repo, token, { branch, base, sha }, { request });
      return branch;
    } catch (err) {
      if (!(err instanceof GitHubError && err.code === 'exists')) throw err;
    }
  }
  throw new GitHubError(
    'exists',
    `Branches ${first} to ${first}-5 are already in the repository. Delete the old ones on GitHub, then send again.`,
  );
}

/** Today, as front matter and file names take it (YYYY-MM-DD, UTC). */
const today = (now = new Date()) => now.toISOString().slice(0, 10);

/** The page's last GitHub send to this repository with a pull request, if any. */
async function lastSend(draftId, fullName, deliveryId) {
  const { data, error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, external_id')
    .eq('draft_id', draftId)
    .eq('target', 'github')
    .eq('target_collection', fullName)
    .not('external_id', 'is', null)
    .neq('id', deliveryId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.external_id ? data : null;
}

/** The token was refused: Settings asks for a new one (only the connection as the send read it). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'github')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[content-delivery] github refusal not kept');
}

/** The pull request's description: where the page came from, and that merging is the person's. */
function pullBody({ path, liveUrl }) {
  return [
    'Sent from Ansvisor’s Content Editor with Send to CMS.',
    '',
    `Adds \`${path}\`. Review it here and merge it to publish: Ansvisor never merges.`,
    liveUrl ? `Once merged, the page counts as published at ${liveUrl}.` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

/**
 * Sends one page to the brand's repository. What went wrong is said in our
 * words; the token never is.
 *
 * @param {{ delivery: { id: string }, page: object, html: string,
 *   connection: { id: string, site_name: string, account: string, field_map: object,
 *   updated_at: string }, request?: Function, now?: Date }} input
 * @returns {Promise<{ taken: boolean, failure?: string, refused?: boolean, externalId?: string,
 *   collectionId?: string, updated?: boolean, link?: string|null }>}
 *   updated: the page's open pull request got a new commit; link: the pull request
 */
export async function sendToGitHub({ delivery, page, html, connection, request, now }) {
  try {
    const repo = repositoryOf(connection.site_name);
    const parsed = githubSettings.safeParse(connection.field_map ?? {});
    if (!parsed.success) {
      return {
        taken: false,
        failure: 'Pick where pages go in Settings › Integrations › GitHub first.',
      };
    }
    const settings = parsed.data;
    const problem = pathProblem(settings);
    if (problem) return { taken: false, failure: problem };
    const credentials = await readCmsCredentials(connection.id);
    const token = credentials?.token;
    if (!token) {
      await markRefused(connection);
      return {
        taken: false,
        failure: 'The GitHub token can’t be read. Connect GitHub again.',
        refused: true,
      };
    }
    const base = settings.branch;
    const mdx = /\.mdx$/i.test(settings.fileName);
    const opts = { request };

    // The page's last pull request here: still open, its branch gets a commit.
    const last = await lastSend(page.draftId, repo.fullName, delivery.id);
    const lastPull = last ? await readPull(repo, token, last.external_id, opts) : null;
    if (lastPull?.state === 'open' && lastPull.head?.startsWith(BRANCH_PREFIX)) {
      const date = (lastPull.createdAt ?? '').slice(0, 10) || today(now);
      const path = pathOf(settings, { slug: page.slug, date });
      const files = await pullFiles(repo, token, lastPull.number, opts);
      if (files.includes(path)) {
        const authors = await pullCommitAuthors(repo, token, lastPull.number, opts);
        if (authors.some((login) => login !== connection.account)) {
          return {
            taken: false,
            failure: `Someone else added commits to pull request #${lastPull.number} after Ansvisor’s send. Edit the page there, or close the pull request and send again.`,
          };
        }
        const sha = await fileSha(repo, token, path, lastPull.head, opts);
        await writeFile(
          repo,
          token,
          {
            path,
            branch: lastPull.head,
            base: lastPull.base ?? base,
            content: pageFile(page, settings, { html, date, mdx }),
            message: `Update ${page.title}`.slice(0, 300),
            sha,
          },
          opts,
        );
        return {
          taken: true,
          externalId: String(lastPull.number),
          collectionId: repo.fullName,
          updated: true,
          link: lastPull.url,
        };
      }
      // Its file name changed (a new slug or folder): a pull request of its own below.
    }

    // A new pull request: the file on base, if there, is written over only when one of the page's merged ones added it.
    const date = today(now);
    const path = pathOf(settings, { slug: page.slug, date });
    const headSha = await branchHead(repo, token, base, opts);
    const existing = await fileSha(repo, token, path, base, opts);
    if (existing) {
      const ours =
        lastPull?.merged && (await pullFiles(repo, token, lastPull.number, opts)).includes(path);
      if (!ours) {
        return {
          taken: false,
          failure: `A file already exists at ${path} that Ansvisor didn’t write. Change the page’s slug, or remove that file, then send again.`,
        };
      }
    }
    const branch = await newBranch(repo, token, {
      slug: page.slug,
      base,
      sha: headSha,
      request,
    });
    await writeFile(
      repo,
      token,
      {
        path,
        branch,
        base,
        content: pageFile(page, settings, { html, date, mdx }),
        message: `${existing ? 'Update' : 'Add'} ${page.title}`.slice(0, 300),
        sha: existing,
      },
      opts,
    );
    let liveUrl = null;
    try {
      liveUrl = liveUrlOf(settings.liveUrl, { slug: page.slug, date });
    } catch {
      liveUrl = null;
    }
    const pull = await openPull(
      repo,
      token,
      {
        branch,
        base,
        title: `${existing ? 'Update' : 'Add'} “${page.title}”`.slice(0, 250),
        body: pullBody({ path, liveUrl }),
      },
      opts,
    );
    return {
      taken: true,
      externalId: String(pull.number),
      collectionId: repo.fullName,
      updated: false,
      link: pull.url,
    };
  } catch (err) {
    if (err instanceof GitHubError) {
      if (err.code === 'auth_failed') {
        await markRefused(connection);
        return { taken: false, failure: err.message, refused: true };
      }
      if (err.code === 'changed') {
        return {
          taken: false,
          failure:
            'The file changed on GitHub since Ansvisor read it, so nothing was written over. Send again, or edit it on GitHub.',
        };
      }
      return { taken: false, failure: err.message };
    }
    logger.warn(
      { err: { name: err?.name }, deliveryId: delivery.id },
      '[content-delivery] github send failed',
    );
    return { taken: false, failure: 'GitHub could not be reached' };
  }
}
