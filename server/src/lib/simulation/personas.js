import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import supabaseAdmin from '../../config/supabase.js';
import { LEVELS, SPENDS } from './write-audience.js';

/**
 * A brand's invented customers as a person reads and changes them
 * (simulation_audiences, 00813). How closely one reads or how hard it is to
 * convince is one of three words here; the engine's numbers stay on the
 * server. The needs aren't changed: every answer was read for them.
 *
 * Changes count from the next run: a run keeps the customers it started with,
 * and an audience a person changed is never written over (audiences.js).
 *
 * The caller has checked that the person may work on the brand.
 */

export const MAX_PERSONAS = 10;

const COLUMNS = 'id, topic_id, needs, personas, edited_at, updated_at, topics(id, name)';

const LEVEL_FIELDS = { reads: 'readDepth', trusts: 'aiTrust', convinced: 'threshold' };

/** The word whose number is the closest. */
const levelOf = (levels, value) =>
  Object.keys(levels).reduce((best, key) =>
    Math.abs(levels[key] - value) < Math.abs(levels[best] - value) ? key : best,
  );

/** How a persona reads, trusts and decides, in the words of its form. */
export const levelsOf = (persona) =>
  Object.fromEntries(
    Object.entries(LEVEL_FIELDS).map(([key, field]) => [
      key,
      levelOf(LEVELS[field], persona[field]),
    ]),
  );

const word = (field) => z.enum(Object.keys(LEVELS[field]));
const text = (max) => z.string().trim().max(max);

/** One customer as the screen sends it. A new one has no id yet. */
export const personaBody = z.object({
  id: z.string().min(1).max(80).nullable(),
  name: text(60).min(1),
  description: text(200),
  share: z.number().positive().max(100),
  priorities: z.record(z.string().max(80), z.number().min(0).max(10)),
  mustHave: z.string().max(80).nullable(),
  spends: z.enum(Object.keys(SPENDS)).nullable(),
  budget: z.number().positive().max(1e9).nullable(),
  reads: word('readDepth'),
  trusts: word('aiTrust'),
  convinced: word('threshold'),
});

const refusal = (code, status) =>
  Object.assign(new Error('These customers can’t be saved.'), { code, status });

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};

const toScreen = (row) => ({
  id: row.id,
  topic: row.topics ? { id: row.topics.id, name: row.topics.name } : null,
  needs: row.needs.map(({ id, label, kind = null, currency = null, period = null }) => ({
    id,
    label,
    kind,
    currency,
    period,
  })),
  personas: row.personas.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description ?? '',
    share: p.share,
    priorities: p.priorities,
    mustHave: p.mustHave ?? null,
    spends: p.spends ?? null,
    budget: p.budget ?? null,
    ...levelsOf(p),
  })),
  edited: Boolean(row.edited_at),
  version: row.updated_at,
});

/** The brand's customers: its own first, then its topics' by name. */
export async function readCustomers(brandId, { db = supabaseAdmin } = {}) {
  const rows = must(
    await db.from('simulation_audiences').select(COLUMNS).eq('brand_id', brandId),
    'customers read',
  );
  return rows
    .map(toScreen)
    .sort((a, b) =>
      a.topic && b.topic ? a.topic.name.localeCompare(b.topic.name) : a.topic ? 1 : -1,
    );
}

/** The customers as the engine takes them, or null when they don't fit the needs. */
function toStored(personas, needs) {
  const price = needs.find((n) => n.kind === 'price');
  const ids = new Set(needs.map((n) => n.id));
  const seen = new Set();
  const stored = [];
  for (const p of personas) {
    const id = p.id ?? randomUUID();
    const priorities = Object.fromEntries(needs.map((n) => [n.id, p.priorities[n.id] ?? 0]));
    if (seen.has(id) || (p.mustHave && !ids.has(p.mustHave))) return null;
    if (!Object.values(priorities).some(Boolean)) return null;
    seen.add(id);
    stored.push({
      id,
      name: p.name,
      description: p.description,
      share: p.share,
      priorities,
      spends: price ? p.spends : null,
      // An amount means nothing without the currency it is in.
      budget: price?.currency ? p.budget : null,
      mustHave: p.mustHave,
      ...Object.fromEntries(
        Object.entries(LEVEL_FIELDS).map(([key, field]) => [field, LEVELS[field][p[key]]]),
      ),
    });
  }
  return stored;
}

const ofBrand = (query, brandId, id) => query.eq('brand_id', brandId).eq('id', id);

/**
 * Saves one audience's customers in place of the ones before. 404 for one
 * that isn't the brand's, 409 `changed` when it isn't the version the person
 * was looking at any more, 400 `invalid` for customers that don't fit it.
 */
export async function saveCustomers(
  brandId,
  id,
  { personas, version },
  { db = supabaseAdmin, now = Date.now() } = {},
) {
  const row = must(
    await ofBrand(db.from('simulation_audiences').select('id, needs'), brandId, id).maybeSingle(),
    'customers read',
  );
  if (!row) throw refusal('not_found', 404);
  const stored = toStored(personas, row.needs);
  if (!stored) throw refusal('invalid', 400);
  const saved = must(
    await ofBrand(
      db
        .from('simulation_audiences')
        .update({ personas: stored, edited_at: new Date(now).toISOString() }),
      brandId,
      id,
    )
      .eq('updated_at', version)
      .select(COLUMNS),
    'customers saved',
  );
  if (!saved.length) throw refusal('changed', 409);
  return toScreen(saved[0]);
}

/** Forgets one audience: the next run invents it anew. */
export async function forgetCustomers(brandId, id, { db = supabaseAdmin } = {}) {
  const gone = must(
    await ofBrand(db.from('simulation_audiences').delete(), brandId, id).select('id'),
    'customers forgotten',
  );
  if (!gone.length) throw refusal('not_found', 404);
}
