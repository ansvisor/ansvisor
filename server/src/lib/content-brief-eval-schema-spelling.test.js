import { describe, expect, it, vi } from 'vitest';
import { CASES } from './__fixtures__/brief-eval/cases.js';

/**
 * The brief's prompt version under zod's own spelling. zod writes a nullable
 * field as an `anyOf` of the type and null up to 4.4, and as
 * `"type": ["string", "null"]` from 4.5. promptVersion hashes the brief's
 * schema, so both spellings have to give one version: otherwise a zod upgrade
 * retires every recorded brief eval (recorded.json) though no prompt changed.
 * zod here spells a nullable field the 4.5 way, whatever version is installed.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));

vi.mock('zod', async (importOriginal) => {
  const actual = await importOriginal();
  const asTypeArray = (node) => {
    if (Array.isArray(node)) return node.map(asTypeArray);
    if (node === null || typeof node !== 'object') return node;
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) =>
        key === 'anyOf' && value.every((member) => Object.keys(member).join() === 'type')
          ? ['type', value.map((member) => member.type)]
          : [key, asTypeArray(value)],
      ),
    );
  };
  return {
    ...actual,
    z: new Proxy(actual.z, {
      get: (target, key, self) =>
        key === 'toJSONSchema'
          ? (...args) => asTypeArray(target.toJSONSchema(...args))
          : Reflect.get(target, key, self),
    }),
  };
});

const { z } = await import('zod');
const { briefSchema } = await import('./content-brief.js');
const { promptVersion } = await import('./content-brief-eval.js');

describe('the brief’s prompt version', () => {
  it('reads the schema as zod 4.5 spells a nullable field', () => {
    expect(JSON.stringify(z.toJSONSchema(briefSchema()))).toContain('"type":["string","null"]');
  });

  it('is the version 1 baseline, whichever way zod spells a nullable field', () => {
    expect(promptVersion(CASES, { phase: 0, rules: false })).toBe('245d727b9091');
    expect(promptVersion(CASES, { phase: 2, rules: false })).toBe('bfa5ca4994bf');
  });
});
