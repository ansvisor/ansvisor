/**
 * GET /api/account-exports/:id/download?u=…&expires=…&signature=… — a ready
 * account export as one .zip (00642, scale plan PR 20).
 *
 * The app signs the link (CRON_SECRET, lib/account-export.js) for one person
 * after checking they are the workspace's Admin, for ten minutes; this route
 * checks the signature, that the person is still its Admin and that the
 * export is still ready, then zips its sections as they stream: the README
 * first, then each section's parts unpacked into its file (a CSV's header
 * first), a large section in several files. Nothing new is stored.
 *
 * Mounted in server.js before the authenticated /api routes: the browser
 * opens the link itself, with no session header.
 */

import { Router } from 'express';
import { gunzipSync } from 'node:zlib';
import supabaseAdmin from '../config/supabase.js';
import {
  EXPORT_BUCKET,
  exportFileName,
  exportFolder,
  headerLine,
  partsBySection,
  readmeText,
  sectionEntries,
  verifyDownload,
} from '../lib/account-export.js';
import { readManifest, readyParts } from '../lib/account-export-worker.js';
import { createZipWriter } from '../lib/zip-stream.js';

const router = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Write a chunk and wait while the socket's buffer is full. */
const write = (res, chunk) =>
  new Promise((resolve, reject) => {
    if (res.destroyed) return reject(new Error('client gone'));
    if (res.write(chunk)) return resolve();
    res.once('drain', resolve);
    res.once('close', () => reject(new Error('client gone')));
  });

const expired = (res) =>
  res
    .status(403)
    .json({ success: false, message: 'This link has expired. Open it again from the app.' });

router.get('/:id/download', async (req, res) => {
  const { id } = req.params;
  const { u: userId, expires, signature } = req.query;
  if (
    !UUID.test(id) ||
    typeof userId !== 'string' ||
    !UUID.test(userId) ||
    !verifyDownload(id, userId, expires, signature, process.env.CRON_SECRET)
  ) {
    return expired(res);
  }

  const { data: job, error } = await supabaseAdmin
    .from('account_exports')
    .select(
      'id, organization_id, scope, brand_ids, format, status, created_at, ready_at, expires_at',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) {
    req.log.error({ err: error, exportId: id }, 'account export read failed');
    return res.status(500).json({ success: false, message: 'Could not read the export' });
  }
  if (
    !job ||
    job.status !== 'ready' ||
    !job.expires_at ||
    Date.parse(job.expires_at) < Date.now()
  ) {
    return res.status(410).json({ success: false, message: 'This export is no longer available' });
  }

  // The person the link was signed for is still this workspace's Admin.
  const { data: person } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', userId)
    .eq('organization_id', job.organization_id)
    .maybeSingle();
  if (person?.role !== 'admin') return expired(res);

  let parts;
  let manifest;
  let org;
  try {
    parts = partsBySection(await readyParts(job));
    manifest = await readManifest(job);
    if (!manifest) throw new Error('no manifest');
    ({ data: org } = await supabaseAdmin
      .from('organizations')
      .select('name, slug')
      .eq('id', job.organization_id)
      .maybeSingle());
  } catch (err) {
    req.log.error({ err, exportId: id }, 'account export listing failed');
    return res.status(500).json({ success: false, message: 'Could not read the export' });
  }
  const { brands, sections } = manifest;

  const folder = exportFolder(job);
  const readPart = async (name) => {
    const { data, error: downloadError } = await supabaseAdmin.storage
      .from(EXPORT_BUCKET)
      .download(`${folder}/${name}`);
    if (downloadError) throw new Error(`${name}: ${downloadError.message}`);
    return gunzipSync(Buffer.from(await data.arrayBuffer()));
  };

  res.status(200);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${exportFileName(job, org?.slug)}"`);
  res.setHeader('Cache-Control', 'private, no-store');

  try {
    const zip = createZipWriter((chunk) => write(res, chunk), {
      modified: new Date(job.ready_at ?? Date.now()),
    });
    await zip.addEntry(
      'README.md',
      (async function* () {
        yield Buffer.from(readmeText({ job, orgName: org?.name, brands, sections }), 'utf8');
      })(),
    );
    for (const [index, section] of sections.entries()) {
      const header = Buffer.from(headerLine(section), 'utf8');
      for (const entry of sectionEntries(section, parts.get(index))) {
        await zip.addEntry(
          entry.name,
          (async function* () {
            yield header;
            for (const name of entry.parts) yield await readPart(name);
          })(),
        );
      }
    }
    await zip.finish();
    res.end();
  } catch (err) {
    req.log.warn({ err, exportId: id }, 'account export download stopped');
    res.destroy();
  }
});

export default router;
