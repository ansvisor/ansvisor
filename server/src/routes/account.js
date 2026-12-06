import { Router } from 'express';
import supabaseAdmin from '../config/supabase.js';
import { deleteWorkspace } from '../lib/workspace-delete.js';

const router = Router();

/**
 * How long the request waits for the delete before answering that it is
 * still running, as Brands › Delete does: the largest workspaces take
 * minutes, and the deletion carries on after the response.
 */
const WAIT_MS = 20_000;

/**
 * DELETE /api/account/workspace
 * Deletes the signed-in person's workspace with all its data, then their
 * account: Settings › Account › Delete account, when they are the
 * workspace's only person. The web checks the typed e-mail and cancels the
 * Stripe subscription first. 200 when it is gone, 202 when it is still
 * being deleted, 409 while anyone else is in the workspace (their account
 * alone is deleted then, by the web).
 */
router.delete('/workspace', async (req, res) => {
  try {
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('id', req.user.id)
      .single();
    if (profileError) throw profileError;
    const orgId = profile?.organization_id;
    if (!orgId) return res.status(404).json({ error: 'No workspace.', code: 'no_workspace' });

    const { count, error: countError } = await supabaseAdmin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId);
    if (countError) throw countError;
    if ((count ?? 0) > 1) {
      return res
        .status(409)
        .json({ error: 'Other people are in this workspace.', code: 'not_alone' });
    }

    const job = deleteWorkspace(orgId, req.user.id);
    const outcome = await Promise.race([
      job.then(() => 'deleted'),
      new Promise((resolve) => setTimeout(() => resolve('pending'), WAIT_MS)),
    ]);
    // A delete that outlives the request must not surface as an unhandled
    // rejection; workspace-delete.js has already logged it.
    job.catch(() => {});

    return outcome === 'deleted'
      ? res.json({ deleted: true })
      : res.status(202).json({ deleted: false, pending: true });
  } catch (error) {
    req.log.error({ err: error }, 'delete workspace error');
    return res.status(500).json({ error: 'Failed to delete the workspace.' });
  }
});

export default router;
