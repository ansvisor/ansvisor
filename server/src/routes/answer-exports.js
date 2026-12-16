/**
 * GET /api/answer-exports/:id/download?expires=…&signature=… — a ready
 * answer export as one .gz file, or as a .zip of one file per day
 * (00633, scale plan PR 9).
 *
 * The app signs the link (CRON_SECRET, lib/answer-export.js) after checking
 * that the person reaches the export's brand, for ten minutes; this route
 * checks the signature and that the export is still ready, then streams its
 * gzip parts in name order. Joined gzip members are one valid gzip stream,
 * so the file opens as any .csv.gz or .ndjson.gz. An export with no answers
 * is an empty gzip (or the CSV's header alone).
 *
 * "One file per day" (layout daily) zips the same parts as they stream: a
 * day's parts are unpacked into one entry, after the CSV's header, so each
 * day opens alone in a spreadsheet. Nothing new is stored.
 *
 * Mounted in server.js before the authenticated /api routes: the browser
 * opens the link itself, with no session header.
 */

import { Router } from 'express';
import { gunzipSync, gzipSync } from 'node:zlib';
import supabaseAdmin from '../config/supabase.js';
import {
  EXPORT_BUCKET,
  HEADER_PART,
  dayFileName,
  exportFileName,
  exportFolder,
  partsByDay,
  partsInOrder,
  verifyDownload,
} from '../lib/answer-export.js';
import { readyParts } from '../lib/answer-export-worker.js';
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

router.get('/:id/download', async (req, res) => {
  const { id } = req.params;
  const { expires, signature } = req.query;
  if (!UUID.test(id) || !verifyDownload(id, expires, signature, process.env.CRON_SECRET)) {
    return res
      .status(403)
      .json({ success: false, message: 'This link has expired. Open it again from the app.' });
  }

  const { data: job, error } = await supabaseAdmin
    .from('answer_exports')
    .select(
      'id, organization_id, brand_id, day_from, day_to, format, layout, status, ready_at, expires_at',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) {
    req.log.error({ err: error, exportId: id }, 'answer export read failed');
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

  let parts;
  try {
    parts = partsInOrder(await readyParts(job));
  } catch (err) {
    req.log.error({ err, exportId: id }, 'answer export listing failed');
    return res.status(500).json({ success: false, message: 'Could not read the export' });
  }

  const { data: brand } = await supabaseAdmin
    .from('brands')
    .select('slug')
    .eq('id', job.brand_id)
    .eq('organization_id', job.organization_id)
    .maybeSingle();

  const folder = exportFolder(job);
  const readPart = async (name) => {
    const { data, error: downloadError } = await supabaseAdmin.storage
      .from(EXPORT_BUCKET)
      .download(`${folder}/${name}`);
    if (downloadError) throw new Error(`${name}: ${downloadError.message}`);
    return Buffer.from(await data.arrayBuffer());
  };
  const daily = job.layout === 'daily';

  res.status(200);
  res.setHeader('Content-Type', daily ? 'application/zip' : 'application/gzip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${exportFileName(job, brand?.slug)}"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');

  try {
    if (daily) {
      const header = parts.includes(HEADER_PART)
        ? gunzipSync(await readPart(HEADER_PART))
        : Buffer.alloc(0);
      const zip = createZipWriter((chunk) => write(res, chunk), {
        modified: new Date(job.ready_at ?? Date.now()),
      });
      for (const [day, dayParts] of partsByDay(parts)) {
        await zip.addEntry(
          dayFileName(job, brand?.slug, day),
          (async function* () {
            yield header;
            for (const name of dayParts) yield gunzipSync(await readPart(name));
          })(),
        );
      }
      await zip.finish();
    } else {
      if (parts.length === 0) await write(res, gzipSync(Buffer.alloc(0)));
      for (const name of parts) await write(res, await readPart(name));
    }
    res.end();
  } catch (err) {
    req.log.warn({ err, exportId: id }, 'answer export download stopped');
    res.destroy();
  }
});

export default router;
