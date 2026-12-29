// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 00775: one read-only function, under the member's own rights, for signed-in people only. */
const RAW = readFileSync(
  fileURLToPath(
    new URL('../../../supabase/migrations/00775_tracking_run_progress.sql', import.meta.url),
  ),
  'utf8',
).replace(/--[^\n]*/g, '');

describe('tracking_run_progress', () => {
  it("reads with the member's rights and changes nothing", () => {
    expect(RAW).toContain('security invoker');
    expect(RAW).not.toContain('security definer');
    expect(RAW).not.toMatch(/\b(?:insert|update|delete|truncate|alter|create table)\b/i);
    expect(RAW).toMatch(/revoke execute on function [^;]* from public, anon;/);
  });

  it('asks what the run asks: the prompts there were, weekly ones on their day', () => {
    expect(RAW).toContain('p.created_at <= p_started_at');
    expect(RAW).toContain('coalesce(p.weekly_day, 1) <> p_weekday');
    expect(RAW).toContain("pl.platform <> 'chatgpt-shopping'");
  });
});
