/**
 * Stream to your SIEM (00681, #3488): what Settings › Activity log asks of
 * this server, after the app has checked the person is the workspace's Admin
 * on a plan with `log_stream` (web lib/actions/log-stream.ts). Server to
 * server, CRON_SECRET auth, as the other internal endpoints. The workspace
 * is the app's, from the person's session; the stream is that workspace's
 * own row, never one named by the caller.
 *
 * The token passes through here only: it is sealed for the row
 * (log-stream-worker.js sealToken) and never answered or logged.
 *
 * POST /save { organizationId, actorId, stream, token?, sources }
 *   → 200 { success, ok: true, streamId, created } | { success, ok: false, error }
 *   Makes or changes the workspace's stream. A new token is needed for a new
 *   stream and whenever the place it goes changes (log-stream.js
 *   tokenNeeded): 'token_required'. 'not_configured' when this server has no
 *   key to seal it with.
 * POST /test { organizationId, stream?, token? }
 *   → 200 { success, ok, status, error, ms }
 *   One test event to the stream as typed (with the token typed, or the
 *   saved one when the place is unchanged), or to the saved stream.
 * POST /run { organizationId } → 202
 *   A pass over the workspace's stream now (after a save or "Try again now").
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { logger } from '../lib/logger.js';
import {
  SourcesInput,
  StreamInput,
  TokenInput,
  streamTarget,
  tokenNeeded,
  last4,
} from '../lib/log-stream.js';
import {
  credentialsConfigured,
  openToken,
  runLogStreams,
  sealToken,
  sendTestEvent,
} from '../lib/log-stream-worker.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

router.use((req, res, next) => {
  const auth = req.headers.authorization;
  const secret = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return next();
});

/** The workspace's stream, or null. */
async function streamOf(organizationId) {
  const { data, error } = await supabaseAdmin
    .from('log_streams')
    .select('*')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(`log_streams: ${error.message}`);
  return data ?? null;
}

const SaveBody = z.object({
  organizationId: z.guid(),
  actorId: z.guid().nullable(),
  stream: StreamInput,
  token: TokenInput.optional(),
  sources: SourcesInput,
});

router.post('/save', async (req, res) => {
  const parsed = SaveBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid request' });
  const { organizationId, actorId, token, sources } = parsed.data;
  const target = streamTarget(parsed.data.stream);
  try {
    const saved = await streamOf(organizationId);
    if (!token && tokenNeeded(saved, target)) {
      return res.json({ success: true, ok: false, error: 'token_required' });
    }
    if (token && !credentialsConfigured()) {
      return res.json({ success: true, ok: false, error: 'not_configured' });
    }
    const now = new Date().toISOString();
    const id = saved?.id ?? randomUUID();
    const secret = token
      ? {
          secret: sealToken(id, token),
          secret_last4: last4(token),
          secret_set_at: now,
          secret_set_by: actorId,
        }
      : {};
    if (saved) {
      const { error } = await supabaseAdmin
        .from('log_streams')
        .update({
          ...target,
          ...secret,
          sources,
          // A changed place starts over: tried at once, its failures forgotten.
          ...(token ? { failures: 0, next_attempt_at: now } : {}),
          updated_at: now,
        })
        .eq('id', saved.id)
        .eq('organization_id', organizationId);
      if (error) throw new Error(`log_streams update: ${error.message}`);
    } else {
      const { error } = await supabaseAdmin.from('log_streams').insert({
        id,
        organization_id: organizationId,
        ...target,
        ...secret,
        sources,
        created_by: actorId,
      });
      if (error) throw new Error(`log_streams insert: ${error.message}`);
    }
    return res.json({ success: true, ok: true, streamId: id, created: !saved });
  } catch (err) {
    logger.error({ err, organizationId }, '[log-stream] save failed');
    return res.status(500).json({ success: false, message: 'Save failed' });
  }
});

const TestBody = z.object({
  organizationId: z.guid(),
  stream: StreamInput.optional(),
  token: TokenInput.optional(),
});

router.post('/test', async (req, res) => {
  const parsed = TestBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid request' });
  const { organizationId } = parsed.data;
  try {
    const saved = await streamOf(organizationId);
    const target = parsed.data.stream ? streamTarget(parsed.data.stream) : saved;
    if (!target) return res.json({ success: true, ok: false, error: 'token_required' });
    let token = parsed.data.token ?? null;
    const usesSaved = !token;
    if (usesSaved) {
      if (tokenNeeded(saved, target)) {
        return res.json({ success: true, ok: false, error: 'token_required' });
      }
      if (!credentialsConfigured()) {
        return res.json({ success: true, ok: false, error: 'not_configured' });
      }
      token = openToken(saved);
      if (!token) return res.json({ success: true, ok: false, error: 'token_unreadable' });
    }
    const result = await sendTestEvent({
      organizationId,
      stream: target,
      token,
      saved: usesSaved ? saved : null,
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    logger.error({ err, organizationId }, '[log-stream] test failed');
    return res.status(500).json({ success: false, message: 'Test failed' });
  }
});

const RunBody = z.object({ organizationId: z.guid() });

router.post('/run', (req, res) => {
  const parsed = RunBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid request' });
  void runLogStreams({ organizationId: parsed.data.organizationId }).catch((err) =>
    logger.error({ err }, '[log-stream] asked pass crashed'),
  );
  return res.status(202).json({ success: true });
});

export default router;
