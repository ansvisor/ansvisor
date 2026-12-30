import { Router } from 'express';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { getOrgPlan } from '../lib/plan-guard.js';
import { simulationEnabled } from '../lib/simulation/flag.js';
import { runSimulation, startSimulation } from '../lib/simulation/run.js';

/**
 * Customer simulation, in development: not found unless the server's
 * SIMULATION_ENABLED is on.
 *
 *   - POST /api/simulations/:brandId/runs: starts a run in the background
 *     (202 { runId }). 409 `not_set_up` before prompts are chosen, `running`
 *     while one is under way.
 *
 * A demo or stopped brand is refused before it gets here (demo-brand.js).
 * The web reads the run and its predictions itself, by row-level security.
 */

const router = Router();

router.use((req, res, next) =>
  simulationEnabled() ? next() : res.status(404).json({ error: 'Not available', code: 'off' }),
);

router.post('/:brandId/runs', async (req, res) => {
  try {
    const { brand, orgId } = await assertBrandAccess(req.params.brandId, req.user.id);
    await assertRole(
      req.user.id,
      MANAGER_ROLES,
      'Only admins and managers can run a simulation.',
      'prompts',
    );
    await getOrgPlan(orgId);
    const run = await startSimulation({ brandId: brand.id, userId: req.user.id });
    runSimulation(run).catch((err) => req.log.error({ err }, 'simulation run error'));
    return res.status(202).json({ runId: run.id });
  } catch (error) {
    const status = error.statusCode || error.status || 500;
    if (status >= 500) req.log.error({ err: error }, 'simulation start error');
    return res
      .status(status)
      .json({ error: status === 500 ? 'Failed' : error.message, code: error.code });
  }
});

export default router;
