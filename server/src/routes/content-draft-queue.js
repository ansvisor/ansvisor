import { Router } from 'express';
import { z } from 'zod';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import {
  MAX_QUEUED,
  cancelQueued,
  failQueuedDraft,
  queueDrafts,
  readQueue,
  setQueuedDraft,
  wakeDraftQueue,
} from '../lib/content-queue.js';
import { writeDraftInput } from '../lib/content-writer.js';

/**
 * Content › Plan's bulk Create (lib/content-queue.js, 00763): the drafts of
 * the rows a person picked, written one after another in the background.
 * Members read where they stand; admins and managers ask and cancel.
 *
 *   - GET  /api/content-drafts/queue?brandId: each opportunity's place;
 *   - POST /api/content-drafts/queue { brandId, opportunityIds }: put in the
 *     queue, in order; answers those taken, each once however often asked;
 *   - POST /api/content-drafts/queue/ready { brandId, items }: their drafts,
 *     made by the web with what the agent is given, wait for their turn. An
 *     item without a draft failed. Answers the ids taken: another's was
 *     cancelled meanwhile;
 *   - POST /api/content-drafts/queue/cancel { brandId, ids? }: what hasn't
 *     started, all of it without ids. The one being written goes on.
 */

const router = Router();
const brandId = z.guid();

/** A route: its input checked, the person's brand and role too, its errors answered. */
function handle(schema, from, what, run) {
  return async (req, res) => {
    const parsed = schema.safeParse(req[from] ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    try {
      await assertBrandAccess(parsed.data.brandId, req.user.id);
      if (req.method !== 'GET') {
        await assertRole(
          req.user.id,
          MANAGER_ROLES,
          'Only admins and managers can create several drafts at once.',
          'drafts',
        );
      }
      return res.json(await run(parsed.data, req));
    } catch (err) {
      if (err?.status === 403 || err?.status === 404) {
        return res.status(err.status).json({
          error: err.message,
          code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
        });
      }
      req.log.error({ err }, `content draft queue ${what} error`);
      return res.status(500).json({ error: 'The queue could not be changed', code: 'failed' });
    }
  };
}

router.get(
  '/',
  handle(z.object({ brandId }), 'query', 'read', async (input) => ({
    items: await readQueue(input.brandId),
  })),
);

router.post(
  '/',
  handle(
    z.object({ brandId, opportunityIds: z.array(z.guid()).min(1).max(MAX_QUEUED) }),
    'body',
    'ask',
    async (input, req) => ({ items: await queueDrafts({ ...input, userId: req.user.id }) }),
  ),
);

const readyItem = z.union([
  z.object({ id: z.guid(), draftId: z.guid(), input: writeDraftInput }),
  z.object({ id: z.guid(), failed: z.literal(true) }),
]);

router.post(
  '/ready',
  handle(
    z.object({ brandId, items: z.array(readyItem).min(1).max(MAX_QUEUED) }),
    'body',
    'ready',
    async (input) => {
      const taken = [];
      for (const item of input.items) {
        const entry = { ...item, brandId: input.brandId };
        const ok = 'failed' in item ? await failQueuedDraft(entry) : await setQueuedDraft(entry);
        if (ok) taken.push(item.id);
      }
      wakeDraftQueue();
      return { taken };
    },
  ),
);

router.post(
  '/cancel',
  handle(
    z.object({ brandId, ids: z.array(z.guid()).min(1).max(500).optional() }),
    'body',
    'cancel',
    async (input) => {
      const cancelled = await cancelQueued(input);
      // One left being made may have held up the ones after it.
      wakeDraftQueue();
      return { cancelled };
    },
  ),
);

export default router;
