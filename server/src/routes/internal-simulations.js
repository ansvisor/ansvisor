/**
 * Customer simulation for the MCP tools (CRON_SECRET auth, called by the
 * web's MCP layer, which has a key and no session): the reads and the start
 * of routes/simulations.js, and of its AI agents' routes/simulation-agents.js,
 * as the member X-Member-Id names. The web has checked the key and that its
 * member may use the brand; the route itself checks the member's brands, role,
 * plan and allowance again, as for a session, and its own switch. Nothing else
 * of them can be reached from here: no set-up is saved, no customer or
 * behaviour is changed and no prompt is worded.
 *
 * A demo brand is refused here: the middleware that does it for the signed-in
 * routes never sees this one, which server.js mounts before them.
 */

import { Router } from 'express';
import { z } from 'zod';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';
import { DEMO_BRAND, isDemoBrand } from '../middleware/demo-brand.js';
import simulationAgentsRoutes from './simulation-agents.js';
import simulationRoutes from './simulations.js';

/** These routes for the MCP layer alone: what `reads` matches, after the brand, and the start. */
function internal(routes, reads) {
  const router = Router();

  router.use((req, res, next) => {
    const secret = req.headers.authorization?.replace('Bearer ', '');
    if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const member = z.guid().safeParse(req.headers['x-member-id']);
    if (!member.success) return res.status(400).json({ error: 'X-Member-Id must be a uuid' });
    req.user = { id: member.data };
    return next();
  });

  router.use('/:brandId', async (req, res, next) => {
    const starts = req.method === 'POST' && req.path === '/runs';
    if (!(starts || (req.method === 'GET' && reads.test(req.path)))) {
      return res.status(404).json({ error: 'Not found', code: 'not_found' });
    }
    try {
      if (starts && (await isDemoBrand(req.params.brandId))) {
        return res.status(402).json(DEMO_BRAND);
      }
      return next();
    } catch (err) {
      req.log.error({ err }, 'internal simulation demo check error');
      return res.status(500).json({ error: 'Failed' });
    }
  });

  router.use(routes);
  return router;
}

export const internalSimulationAgents = internal(
  simulationAgentsRoutes,
  /^\/(setup|run|results(\/[\w-]+(\/what-if)?)?)$/,
);

export default internal(simulationRoutes, /^\/(setup|results|history|journey)$/);
