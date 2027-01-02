import { expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { firstPick } from './setup';
import {
  SAMPLE_BRAND,
  SAMPLE_PLATFORMS,
  SAMPLE_PROMPTS,
  sampleHistory,
  sampleJourney,
  sampleJourneyPrompts,
  samplePath,
  samplePathSuggestions,
  samplePrediction,
  sampleResults,
  sampleSetup,
  sampleWhatIf,
  type SampleWords,
} from './sample';

/** The example early access looks through: its numbers must agree with each other. */
const m = messages.simulation.sample;
const w: SampleWords = {
  topic: (k) => m.topics[k],
  prompt: (k) => m.prompts[k],
  waiting: (k) => m.waiting[k],
  question: (k) => m.questions[k],
  search: (k) => m.searches[k],
  need: (k) => m.needs[k],
  persona: (k) => m.personas[k].name,
  about: (k) => m.personas[k].about,
};
const NOW = Date.parse('2027-01-02T10:00:00Z');
const results = sampleResults(w, NOW);
const prompts = Object.keys(SAMPLE_PROMPTS);

it('is the same at every read', () => {
  expect(sampleResults(w, NOW)).toEqual(results);
  expect(results.rows).toHaveLength(prompts.length * SAMPLE_PLATFORMS.length);
});

it('adds every result up from its 100 agents', () => {
  for (const row of results.rows) {
    const one = samplePrediction(row.id, w, NOW)!;
    const { customers, answers } = one.people!;
    expect(customers).toHaveLength(100);
    expect(row.share).toBe(customers.filter((c) => c.kept.includes('own')).length);
    expect(Object.values(one.outcomes).reduce((a, b) => a + b, 0)).toBe(100);
    expect(one.outcomes.own).toBe(row.share);
    expect(one.why!.reasons.reduce((sum, r) => sum + r.count, 0)).toBe(100 - row.share);
    expect(row.low).toBeLessThanOrEqual(row.share);
    expect(row.high).toBeGreaterThanOrEqual(row.share);
    for (const c of customers) {
      const named = answers[c.answer].brands.map((b) => b.id);
      expect(named).toEqual(expect.arrayContaining(c.ranked));
      if (c.reason?.key === 'absent') expect(named).not.toContain('own');
    }
  }
});

it('adds the steps, topics and personas up from the same results', () => {
  for (const stage of results.stages) {
    const rows = results.rows.filter((r) => r.stage === stage.stage);
    expect(stage.own).toBe(rows.reduce((sum, r) => sum + r.share, 0));
    expect(stage.decisions).toBe(rows.length * 100);
    expect(stage.own + stage.missed).toBe(stage.decisions);
  }
  expect(results.stages).toHaveLength(3);
  expect(results.topics).toHaveLength(8);
  expect(results.personas).toHaveLength(12);
});

it('shows where the brand wins and where it loses', () => {
  const shares = results.rows.map((r) => r.share);
  expect(Math.max(...shares)).toBeGreaterThan(40);
  expect(Math.min(...shares)).toBeLessThan(15);
  expect(results.rows.every((r) => r.rival && r.rival.name !== SAMPLE_BRAND)).toBe(true);
});

it('moves the what if with each change, and not without one', () => {
  const [row] = results.rows;
  const still = sampleWhatIf(row.id, { on: [], price: null }, w, NOW)!;
  expect(still.after).toBeNull();
  expect(still.before.share).toBe(row.share);
  const one = sampleWhatIf(row.id, { on: [still.options[0].id], price: null }, w, NOW)!;
  const all = sampleWhatIf(row.id, { on: still.options.map((o) => o.id), price: null }, w, NOW)!;
  expect(one.after!.share).toBe(row.share + still.options[0].effect);
  expect(all.after!.share).toBeGreaterThan(one.after!.share);
  expect(all.after!.share).toBeLessThanOrEqual(100);
  expect(sampleWhatIf('nobody', { on: [], price: null }, w, NOW)).toBeNull();
});

it('finds its history by topic and by words', () => {
  const ask = { search: '', topic: null, before: 0 };
  expect(sampleHistory(ask, w, NOW).total).toBe(prompts.length);
  expect(sampleHistory({ ...ask, topic: 'trail' }, w, NOW).total).toBe(3);
  expect(sampleHistory({ ...ask, search: 'MARATHON' }, w, NOW).total).toBe(2);
});

it('has a map and a way into the answers for every prompt', () => {
  const rows = sampleSetup(w, NOW).prompts.filter((p) => p.done);
  expect(sampleJourneyPrompts(w).map((p) => p.id)).toEqual(rows.map((p) => p.id));
  for (const { id, promptId } of rows) {
    const journey = sampleJourney(id, w, NOW)!;
    expect(journey.averages).toHaveLength(3);
    expect(journey.questions.map((q) => q.prompt?.id)).not.toContain(promptId);
    expect(samplePath(promptId, w)!.questions.length).toBeGreaterThan(2);
  }
  expect(sampleJourney('nobody', w, NOW)).toBeNull();
  const { articles, sites } = samplePathSuggestions(
    rows.map((p) => ({ key: p.id, promptId: p.promptId, region: p.region, read: [] }) as never),
    w,
  );
  expect(articles.length).toBeGreaterThan(0);
  expect(sites.length).toBeGreaterThan(0);
});

it('opens the set-up with prompts to start with', () => {
  const setup = sampleSetup(w, NOW);
  expect(firstPick(setup, SAMPLE_PLATFORMS, false)).toHaveLength(3);
});

it('has no year in its prompts', () => {
  expect(JSON.stringify(m)).not.toMatch(/20\d\d/);
});
